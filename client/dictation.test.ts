import { describe, expect, it } from "vitest";

import { DictationController, type DictationHost, type DictationPhase } from "./dictation-controller";
import { afterSend, appendTranscript, dictationKey, elapsedLabel, keptRecording, microphoneErrorText, type KeptRecording } from "./dictation-draft";
import { type DictationError, DictationStream, NOTHING_RECORDED, replayDictation, type DictationRpcs } from "./dictation-stream";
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

describe("afterSend", () => {
  it("empties the box when what went was all of it", () => {
    expect(afterSend("Ship it.", "Ship it.")).toBe("");
    expect(afterSend("  Ship it.  ", "  Ship it.  ")).toBe("");
  });

  it("keeps a take that landed while the message was on its way", () => {
    expect(afterSend("Ship it. And tell Sam.", "Ship it.")).toBe("And tell Sam.");
  });

  it("keeps a take that landed after a box ending in spaces, which the take trims", () => {
    expect(afterSend(appendTranscript("Ship it.  ", "And tell Sam."), "Ship it.  ")).toBe("And tell Sam.");
  });

  it("keeps a box that no longer starts with what went", () => {
    expect(afterSend("Something else", "Ship it.")).toBe("Something else");
  });
});

describe("keptRecording", () => {
  it("is one slot per root, found again by a fresh evaluation, and tells its listeners", () => {
    const root = {};
    let heard = 0;
    keptRecording(root).subscribe(() => (heard += 1));
    keptRecording(root).set([new Uint8Array(2)]);
    expect(keptRecording(root).get()).toHaveLength(1);
    expect(heard).toBe(1);
    expect(keptRecording({}).get()).toBeNull();
  });

  it("holds nothing rather than an empty recording", () => {
    const kept = keptRecording({});
    kept.set([]);
    expect(kept.get()).toBeNull();
  });
});

/** RPCs that answer as told: `startFails`, `chunkFailsAt`, and `finishes` (answers in turn; the last repeats). */
function fakeRpcs(
  options: {
    startFails?: Error;
    chunkFailsAt?: { seq: number; retryable: boolean };
    finishes?: Array<Awaited<ReturnType<DictationRpcs["finish"]>>>;
    hold?: boolean;
  } = {},
) {
  let streams = 0;
  const calls: string[] = [];
  const chunks: Array<{ dictationId: string; seq: number; bytes: number }> = [];
  let release: () => void = () => undefined;
  const gate = options.hold ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve();
  const finishes = options.finishes ?? [{ status: "done", text: "heard" }];
  let finishCalls = 0;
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
      chunks.push({ dictationId, seq, bytes: Buffer.from(audio, "base64").length });
      if (options.chunkFailsAt?.seq === seq && dictationId === "d1") {
        return { ok: false, error: "Model went away", retryable: options.chunkFailsAt.retryable };
      }
      return { ok: true };
    },
    finish: async ({ dictationId, finalSeq }) => {
      calls.push(`finish ${dictationId} ${finalSeq}`);
      const answer = finishes[Math.min(finishCalls, finishes.length - 1)]!;
      finishCalls += 1;
      return answer;
    },
    cancel: async ({ dictationId }) => {
      calls.push(`cancel ${dictationId}`);
      return {};
    },
  };
  return { rpcs, calls, chunks, release };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("DictationStream", () => {
  it("sends whole seconds as 16 kHz chunks in order, waiting for the start, and the rest on finish", async () => {
    const daemon = fakeRpcs({ hold: true });
    const stream = new DictationStream(daemon.rpcs);
    // 2.5 seconds at 48 kHz, in uneven buffers.
    [4096, 50_000, 30_000, 35_904].forEach((length) => stream.push(new Float32Array(length).fill(0.1), 48_000));
    await settle();
    expect(daemon.chunks).toEqual([]);
    daemon.release();
    await expect(stream.finish()).resolves.toBe("heard");
    expect(daemon.chunks).toEqual([
      { dictationId: "d1", seq: 0, bytes: 32_000 },
      { dictationId: "d1", seq: 1, bytes: 32_000 },
      { dictationId: "d1", seq: 2, bytes: 16_000 },
    ]);
    expect(daemon.calls).toEqual(["start d1", "finish d1 2"]);
  });

  it("cuts exact 16 kHz seconds out of 44.1 kHz audio in the microphone's 4096-sample buffers", async () => {
    const daemon = fakeRpcs();
    const stream = new DictationStream(daemon.rpcs);
    Array.from({ length: 33 }, () => new Float32Array(4096).fill(0.3)).forEach((buffer) => stream.push(buffer, 44_100));
    await stream.finish();
    // 135,168 samples: three whole seconds, and 2,868 samples (1,040 at 16 kHz) left for the finish.
    expect(daemon.chunks.map((chunk) => chunk.bytes)).toEqual([32_000, 32_000, 32_000, 2_080]);
  });

  it("asks again while the transcript is pending", async () => {
    const daemon = fakeRpcs({ finishes: [{ status: "pending" }, { status: "pending" }, { status: "done", text: "at last" }] });
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(16_000), 16_000);
    await expect(stream.finish()).resolves.toBe("at last");
    expect(daemon.calls.filter((call) => call.startsWith("finish"))).toHaveLength(3);
  });

  it("calls a tap that is too short nothing, sends no audio, and cancels the stream", async () => {
    const daemon = fakeRpcs();
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(4_800), 48_000);
    await expect(stream.finish()).rejects.toThrow(NOTHING_RECORDED);
    await settle();
    expect(daemon.chunks).toEqual([]);
    expect(daemon.calls).toEqual(["start d1", "cancel d1"]);
  });

  it("reports a failed start at once, and from finish", async () => {
    const daemon = fakeRpcs({ startFails: new Error("connection lost") });
    const failures: DictationError[] = [];
    const stream = new DictationStream(daemon.rpcs, (error) => failures.push(error));
    await settle();
    expect(failures.map((error) => [error.message, error.retryable])).toEqual([["connection lost", true]]);
    stream.push(new Float32Array(16_000), 16_000);
    await expect(stream.finish()).rejects.toThrow("connection lost");
  });

  it("reports a failed chunk at once, stops sending, keeps every chunk, and a retry sends them all as a new stream", async () => {
    const daemon = fakeRpcs({ chunkFailsAt: { seq: 1, retryable: true } });
    const failures: string[] = [];
    const stream = new DictationStream(daemon.rpcs, (error) => failures.push(error.message));
    stream.push(new Float32Array(16_000 * 2).fill(0.2), 16_000);
    await settle();
    expect(failures).toEqual(["Model went away"]);
    stream.push(new Float32Array(16_000).fill(0.2), 16_000);
    await settle();
    expect(daemon.chunks.map((chunk) => chunk.seq)).toEqual([0, 1]);
    expect(stream.kept).toHaveLength(3);
    await expect(stream.finish()).rejects.toMatchObject({ message: "Model went away", retryable: true });
    await expect(replayDictation(daemon.rpcs, stream.kept)).resolves.toBe("heard");
    expect(daemon.chunks.filter((chunk) => chunk.dictationId === "d2").map((chunk) => chunk.seq)).toEqual([0, 1, 2]);
    expect(daemon.calls).toContain("cancel d1");
    expect(daemon.calls.at(-1)).toBe("finish d2 2");
  });

  it("passes on whether a failed finish is worth retrying", async () => {
    const daemon = fakeRpcs({ finishes: [{ status: "failed", error: "Dictation is off.", retryable: false }] });
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(16_000), 16_000);
    await expect(stream.finish()).rejects.toMatchObject({ message: "Dictation is off.", retryable: false });
  });

  it("refuses a second finish", async () => {
    const daemon = fakeRpcs();
    const stream = new DictationStream(daemon.rpcs);
    stream.push(new Float32Array(16_000), 16_000);
    await stream.finish();
    await expect(stream.finish()).rejects.toThrow(/has ended/);
  });
});

describe("DictationController", () => {
  function harness(
    options: Parameters<typeof fakeRpcs>[0] & { microphone?: "refused" | "held"; kept?: Uint8Array[]; store?: KeptRecording } = {},
  ) {
    const daemon = fakeRpcs(options);
    const phases: DictationPhase["kind"][] = [];
    const notices: string[] = [];
    const heard: string[] = [];
    let fellBack = 0;
    let micStops = 0;
    let feed: ((samples: Float32Array, rate: number) => void) | null = null;
    let limit: (() => void) | null = null;
    let grant: () => void = () => undefined;
    const store = options.store ?? keptRecording({});
    if (options.kept) store.set(options.kept);
    const host: DictationHost = {
      rpcs: daemon.rpcs,
      startRecording: (recording) => {
        feed = recording.onSamples;
        limit = recording.onLimit;
        const microphone = { stop: () => void (micStops += 1) };
        if (options.microphone === "refused") return Promise.reject(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
        if (options.microphone === "held") return new Promise((resolve) => (grant = () => resolve(microphone)));
        return Promise.resolve(microphone);
      },
      maxSeconds: 180,
      now: () => 0,
      setPhase: (phase) => phases.push(phase.kind),
      heard: (text) => heard.push(text),
      notify: (message) => notices.push(message),
      fallBack: () => void (fellBack += 1),
      kept: store,
    };
    const controller = new DictationController(() => host);
    controller.attach();
    return {
      controller,
      daemon,
      phases,
      notices,
      heard,
      store,
      speak: (seconds: number) => feed?.(new Float32Array(16_000 * seconds).fill(0.2), 16_000),
      hitLimit: () => limit?.(),
      grant: () => grant(),
      fellBack: () => fellBack,
      micStops: () => micStops,
    };
  }

  it("records, stops, and hands the words over", async () => {
    const h = harness();
    h.controller.press();
    await settle();
    expect(h.controller.current.kind).toBe("recording");
    h.speak(2);
    h.controller.press();
    await settle();
    expect(h.heard).toEqual(["heard"]);
    expect(h.phases).toEqual(["starting", "recording", "transcribing", "idle"]);
    expect(h.micStops()).toBe(1);
  });

  it("starts the daemon's stream only once the microphone is live", async () => {
    const h = harness({ microphone: "held" });
    h.controller.press();
    await settle();
    expect(h.daemon.calls).toEqual([]);
    h.grant();
    await settle();
    expect(h.daemon.calls).toEqual(["start d1"]);
  });

  it("ignores presses while it is asking for the microphone", async () => {
    const h = harness({ microphone: "held" });
    h.controller.press();
    h.controller.press();
    h.grant();
    await settle();
    expect(h.phases).toEqual(["starting", "recording"]);
  });

  it("falls back to the box when the microphone is refused", async () => {
    const h = harness({ microphone: "refused" });
    h.controller.press();
    await settle();
    expect(h.controller.current.kind).toBe("idle");
    expect(h.notices[0]).toMatch(/refused/);
    expect(h.fellBack()).toBe(1);
  });

  it("releases a microphone granted after the screen has gone, and starts nothing", async () => {
    const h = harness({ microphone: "held" });
    h.controller.press();
    h.controller.dispose();
    h.grant();
    await settle();
    expect(h.micStops()).toBe(1);
    expect(h.daemon.calls).toEqual([]);
  });

  it("drops a recording in progress when the screen goes", async () => {
    const h = harness();
    h.controller.press();
    await settle();
    h.speak(1);
    h.controller.dispose();
    await settle();
    expect(h.micStops()).toBe(1);
    expect(h.daemon.calls).toContain("cancel d1");
    expect(h.heard).toEqual([]);
  });

  it("stops by itself at the limit", async () => {
    const h = harness();
    h.controller.press();
    await settle();
    h.speak(1);
    h.hitLimit();
    await settle();
    expect(h.notices[0]).toMatch(/Stopped at 3 minutes/);
    expect(h.heard).toEqual(["heard"]);
  });

  it("stops recording the moment the stream fails, keeps what was said, and Retry recovers it", async () => {
    const h = harness({ chunkFailsAt: { seq: 0, retryable: true } });
    h.controller.press();
    await settle();
    h.speak(2);
    await settle();
    expect(h.controller.current.kind).toBe("failed");
    expect(h.micStops()).toBe(1);
    expect(h.notices.at(-1)).toMatch(/Model went away.*Retry/);
    expect(h.store.get()).toHaveLength(2);
    h.controller.press();
    await settle();
    expect(h.heard).toEqual(["heard"]);
    expect(h.controller.current.kind).toBe("idle");
    expect(h.store.get()).toBeNull();
  });

  it("does not offer Retry for a failure that retrying cannot fix", async () => {
    const h = harness({ chunkFailsAt: { seq: 0, retryable: false } });
    h.controller.press();
    await settle();
    h.speak(1);
    await settle();
    expect(h.controller.current.kind).toBe("idle");
    expect(h.store.get()).toBeNull();
  });

  it("keeps the part second spoken before a failure, for Retry", async () => {
    const h = harness({ chunkFailsAt: { seq: 0, retryable: true } });
    h.controller.press();
    await settle();
    h.speak(1.5);
    await settle();
    expect(h.store.get()?.map((chunk) => chunk.length)).toEqual([32_000, 16_000]);
  });

  it("shows a failure that a board which has gone leaves behind", async () => {
    const store = keptRecording({});
    const gone = harness({ store, finishes: [{ status: "pending" }, { status: "failed", error: "Too slow.", retryable: true }] });
    gone.controller.press();
    await settle();
    gone.speak(1);
    gone.controller.press();
    gone.controller.dispose();
    const here = harness({ store });
    expect(here.controller.current.kind).toBe("idle");
    await settle();
    expect(here.controller.current.kind).toBe("failed");
  });

  it("does not offer a recording again while a retry of it runs", async () => {
    const store = keptRecording({});
    const first = harness({ store, kept: [new Uint8Array(4)], finishes: [{ status: "pending" }, { status: "done", text: "once" }] });
    first.controller.press();
    expect(first.controller.current.kind).toBe("transcribing");
    const second = harness({ store });
    expect(second.controller.current.kind).toBe("idle");
    await settle();
    expect(first.heard).toEqual(["once"]);
    expect(second.controller.current.kind).toBe("idle");
  });

  it("comes back to life when a screen remounts it", async () => {
    const h = harness();
    h.controller.dispose();
    h.controller.attach();
    h.controller.press();
    await settle();
    expect(h.phases).toEqual(["starting", "recording"]);
  });

  it("comes back to a failed recording left from before, and can discard it", () => {
    const h = harness({ kept: [new Uint8Array(4)] });
    expect(h.controller.current.kind).toBe("failed");
    h.controller.discard();
    expect(h.controller.current.kind).toBe("idle");
    expect(h.store.get()).toBeNull();
  });

  it("says when no speech was heard, or nothing was recorded", async () => {
    const quiet = harness({ finishes: [{ status: "done", text: "" }] });
    quiet.controller.press();
    await settle();
    quiet.speak(1);
    quiet.controller.press();
    await settle();
    expect(quiet.notices).toEqual(["No speech was heard."]);
    const tap = harness();
    tap.controller.press();
    await settle();
    tap.controller.press();
    await settle();
    expect(tap.notices).toEqual([NOTHING_RECORDED]);
    expect(tap.controller.current.kind).toBe("idle");
  });

  it("does not report phases to a screen that has gone, but still hands over words already on their way", async () => {
    const h = harness({ finishes: [{ status: "pending" }, { status: "done", text: "late" }] });
    h.controller.press();
    await settle();
    h.speak(1);
    h.controller.press();
    h.controller.dispose();
    const before = h.phases.length;
    await settle();
    expect(h.heard).toEqual(["late"]);
    expect(h.phases.length).toBe(before);
  });
});
