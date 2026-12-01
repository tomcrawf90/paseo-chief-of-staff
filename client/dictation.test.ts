import { describe, expect, it } from "vitest";

import { appendTranscript, dictationKey, elapsedLabel, microphoneErrorText } from "./dictation-draft";
import { DictationStream, NOTHING_RECORDED, replayDictation, type DictationRpcs } from "./dictation-stream";
import { joinSamples, toBase64, toPcm16 } from "./pcm";

function int16s(bytes: Uint8Array): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true));
}

describe("joinSamples", () => {
  it("joins chunks in order", () => {
    expect(Array.from(joinSamples([new Float32Array([0.5, 0.25]), new Float32Array([]), new Float32Array([-1])]))).toEqual([
      0.5, 0.25, -1,
    ]);
  });
});

describe("toPcm16", () => {
  it("writes little-endian 16-bit samples at the same rate", () => {
    const bytes = toPcm16(new Float32Array([0, 1, -1, 0.5]), 16_000, 16_000);
    expect(bytes.length).toBe(8);
    expect(int16s(bytes)).toEqual([0, 32767, -32768, 16384]);
    // Little-endian: 32767 is ff 7f.
    expect(Array.from(bytes.slice(2, 4))).toEqual([0xff, 0x7f]);
  });

  it("averages each window going down from 48 kHz", () => {
    const samples = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6, 0.9]);
    // Two whole windows of three; the seventh sample makes no window of its own.
    expect(int16s(toPcm16(samples, 48_000, 16_000))).toEqual([Math.round(0.3 * 32767), Math.round(-0.6 * 32768)]);
  });

  it("handles a ratio that is not whole (44.1 kHz)", () => {
    const second = new Float32Array(44_100).fill(0.25);
    const out = int16s(toPcm16(second, 44_100, 16_000));
    expect(out.length).toBe(16_000);
    expect(new Set(out)).toEqual(new Set([Math.round(0.25 * 32767)]));
  });

  it("interpolates going up", () => {
    expect(int16s(toPcm16(new Float32Array([0, 0.5]), 8_000, 16_000))).toEqual([0, Math.round(0.25 * 32767), 16384, 16384]);
  });

  it("clamps what is out of range and silences NaN", () => {
    expect(int16s(toPcm16(new Float32Array([2, -3, Number.NaN]), 16_000, 16_000))).toEqual([32767, -32768, 0]);
  });

  it("refuses nonsense rates", () => {
    expect(() => toPcm16(new Float32Array(4), 0, 16_000)).toThrow(/rates/);
  });
});

describe("toBase64", () => {
  it("matches Node's encoder at every padding length", () => {
    [0, 1, 2, 3, 4, 5, 6, 7, 255, 256, 9000].forEach((length) => {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + 11) % 256);
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
    });
  });
});

describe("appendTranscript", () => {
  it("fills an empty box", () => {
    expect(appendTranscript("", "  ship it  ")).toBe("ship it");
  });

  it("adds a second take after a space", () => {
    expect(appendTranscript("First thought.  ", "Second thought.")).toBe("First thought. Second thought.");
  });

  it("starts a new line where the box ends with one", () => {
    expect(appendTranscript("A list:\n", "one")).toBe("A list:\none");
  });

  it("leaves the box alone when nothing was heard", () => {
    expect(appendTranscript("kept", "   ")).toBe("kept");
  });
});

describe("elapsedLabel", () => {
  it("counts minutes and seconds", () => {
    expect(elapsedLabel(0)).toBe("0:00");
    expect(elapsedLabel(7_900)).toBe("0:07");
    expect(elapsedLabel(150_000)).toBe("2:30");
    expect(elapsedLabel(-5)).toBe("0:00");
  });
});

describe("microphoneErrorText", () => {
  it("names a refusal and says where to allow it", () => {
    expect(microphoneErrorText({ name: "NotAllowedError", message: "Permission denied" })).toMatch(/refused.*Privacy/);
  });

  it("names a missing or busy microphone", () => {
    expect(microphoneErrorText({ name: "NotFoundError" })).toMatch(/No microphone/);
    expect(microphoneErrorText({ name: "NotReadableError" })).toMatch(/in use/);
  });

  it("falls back to the error's own message", () => {
    expect(microphoneErrorText(new Error("This app cannot reach a microphone."))).toBe("This app cannot reach a microphone.");
    expect(microphoneErrorText("??")).toBe("The microphone could not be started.");
  });
});

describe("dictationKey", () => {
  it("never shares a slot with a card's answer", () => {
    expect(dictationKey("chief-1")).toBe("dictation:chief-1");
    expect(dictationKey("chief-1").startsWith("answer:")).toBe(false);
  });
});

describe("DictationStream", () => {
  function fakeRpcs(options: { startFails?: Error; chunkFailsAt?: number } = {}) {
    let streams = 0;
    const calls: string[] = [];
    const chunks: Array<{ dictationId: string; seq: number; bytes: number }> = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const rpcs: DictationRpcs = {
      start: async () => {
        streams += 1;
        const dictationId = `d${streams}`;
        calls.push(`start ${dictationId}`);
        if (options.startFails) throw options.startFails;
        await gate;
        return { dictationId };
      },
      chunk: async ({ dictationId, seq, audio }) => {
        if (options.chunkFailsAt === seq && dictationId === "d1") throw new Error("connection dropped");
        chunks.push({ dictationId, seq, bytes: Buffer.from(audio, "base64").length });
        return {};
      },
      finish: async ({ dictationId, finalSeq }) => {
        calls.push(`finish ${dictationId} ${finalSeq}`);
        return { text: "heard" };
      },
      cancel: async ({ dictationId }) => {
        calls.push(`cancel ${dictationId}`);
        return {};
      },
    };
    return { rpcs, calls, chunks, release };
  }

  it("sends whole seconds as 16 kHz chunks in order, waiting for the start, and the rest on finish", async () => {
    const daemon = fakeRpcs();
    const stream = new DictationStream(daemon.rpcs);
    // 2.5 seconds at 48 kHz, in uneven buffers.
    [4096, 50_000, 30_000, 35_904].forEach((length) => stream.push(new Float32Array(length).fill(0.1), 48_000));
    await Promise.resolve();
    expect(daemon.chunks).toEqual([]);
    daemon.release();
    const text = await stream.finish();
    expect(text).toBe("heard");
    expect(daemon.chunks).toEqual([
      { dictationId: "d1", seq: 0, bytes: 32_000 },
      { dictationId: "d1", seq: 1, bytes: 32_000 },
      { dictationId: "d1", seq: 2, bytes: 16_000 },
    ]);
    expect(daemon.calls).toEqual(["start d1", "finish d1 2"]);
    expect(stream.sent.map((chunk) => chunk.length)).toEqual([32_000, 32_000, 16_000]);
  });

  it("calls a tap that is too short nothing, and cancels the stream", async () => {
    const daemon = fakeRpcs();
    daemon.release();
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(4_800), 48_000);
    await expect(stream.finish()).rejects.toThrow(NOTHING_RECORDED);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(daemon.calls).toEqual(["start d1", "cancel d1"]);
  });

  it("gives the daemon's refusal from ready and from finish", async () => {
    const daemon = fakeRpcs({ startFails: new Error("Dictation is off. Turn it on in Settings > Voice.") });
    const stream = new DictationStream(daemon.rpcs);
    await expect(stream.ready).rejects.toThrow("Dictation is off");
    stream.push(new Float32Array(16_000), 16_000);
    await expect(stream.finish()).rejects.toThrow("Dictation is off");
  });

  it("keeps every chunk when one fails, and a retry sends them all again as a new stream", async () => {
    const daemon = fakeRpcs({ chunkFailsAt: 1 });
    daemon.release();
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(16_000 * 3).fill(0.2), 16_000);
    await expect(stream.finish()).rejects.toThrow("connection dropped");
    expect(stream.sent).toHaveLength(3);
    await expect(replayDictation(daemon.rpcs, stream.sent)).resolves.toBe("heard");
    expect(daemon.chunks.filter((chunk) => chunk.dictationId === "d2").map((chunk) => chunk.seq)).toEqual([0, 1, 2]);
    expect(daemon.calls.at(-1)).toBe("finish d2 2");
  });

  it("refuses a second finish", async () => {
    const daemon = fakeRpcs();
    daemon.release();
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(16_000), 16_000);
    await stream.finish();
    await expect(stream.finish()).rejects.toThrow(/has ended/);
  });
});
