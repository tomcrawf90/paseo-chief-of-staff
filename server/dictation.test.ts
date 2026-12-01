import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DICTATION_FORMAT } from "../shared/dictation";
import type { DaemonChannel, SessionMessage } from "./daemon-session";
import { DictationStreams } from "./dictation";

/** A daemon stand-in: records what is sent, and lets a test answer. */
function fakeDaemon() {
  const sent: Array<Record<string, unknown>> = [];
  const listeners = new Set<(message: SessionMessage) => void>();
  const channel: DaemonChannel = {
    send: (message) => {
      sent.push(message);
    },
    listen: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    channel,
    sent,
    listeners,
    reply: (type: string, payload: Record<string, unknown>) => listeners.forEach((listener) => listener({ type, payload })),
  };
}

const ID = "chief-of-staff-test";

function setup(timeouts: ConstructorParameters<typeof DictationStreams>[1] = {}) {
  const daemon = fakeDaemon();
  const streams = new DictationStreams(() => daemon.channel, timeouts, () => ID);
  return { daemon, streams };
}

async function started(timeouts: ConstructorParameters<typeof DictationStreams>[1] = {}) {
  const { daemon, streams } = setup(timeouts);
  const id = streams.start();
  daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: -1 });
  await expect(id).resolves.toBe(ID);
  daemon.sent.length = 0;
  return { daemon, streams };
}

describe("DictationStreams", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts a stream in exactly the protocol's shape and answers once the daemon acknowledges it", async () => {
    const { daemon, streams } = setup();
    const id = streams.start();
    // A stray key is a malformed frame, and the daemon closes the socket every call rides on.
    expect(daemon.sent).toEqual([{ type: "dictation_stream_start", dictationId: ID, format: DICTATION_FORMAT }]);
    daemon.reply("dictation_stream_ack", { dictationId: "someone-else", ackSeq: -1 });
    daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: 0 });
    let answered = false;
    void id.then(() => (answered = true));
    await Promise.resolve();
    expect(answered).toBe(false);
    daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: -1 });
    await expect(id).resolves.toBe(ID);
    expect(streams.size).toBe(1);
  });

  it("passes on the daemon's own words when it refuses a start, and forgets the stream", async () => {
    const { daemon, streams } = setup();
    const id = streams.start();
    daemon.reply("dictation_stream_error", {
      dictationId: ID,
      error: "Dictation is off. Turn it on in Settings > Voice.",
      retryable: false,
      reasonCode: "disabled",
    });
    await expect(id).rejects.toThrow("Dictation is off. Turn it on in Settings > Voice.");
    expect(streams.size).toBe(0);
    expect(daemon.sent).toHaveLength(1);
  });

  it("gives up on a start nobody answers, inside the RPC's 30 seconds, and cancels it", async () => {
    const { daemon, streams } = setup({ startMs: 1_000 });
    const id = streams.start();
    const failed = expect(id).rejects.toThrow("Paseo's dictation did not start within 1 seconds.");
    await vi.advanceTimersByTimeAsync(1_000);
    await failed;
    expect(daemon.sent.at(-1)).toEqual({ type: "dictation_stream_cancel", dictationId: ID });
    expect(streams.size).toBe(0);
  });

  it("passes chunks straight on, in the protocol's shape", async () => {
    const { daemon, streams } = await started();
    streams.chunk(ID, 1, "AAAA");
    streams.chunk(ID, 0, "BBBB");
    expect(daemon.sent).toEqual([
      { type: "dictation_stream_chunk", dictationId: ID, seq: 1, audio: "AAAA", format: DICTATION_FORMAT },
      { type: "dictation_stream_chunk", dictationId: ID, seq: 0, audio: "BBBB", format: DICTATION_FORMAT },
    ]);
  });

  it("refuses a chunk for a stream it does not have", () => {
    const { streams } = setup();
    expect(() => streams.chunk("nobody", 0, "AAAA")).toThrow(/has ended/);
  });

  it("keeps an error that arrives mid-stream for the next call", async () => {
    const { daemon, streams } = await started();
    daemon.reply("dictation_stream_error", { dictationId: ID, error: "Model went away" });
    expect(() => streams.chunk(ID, 0, "AAAA")).toThrow("Model went away");
    expect(streams.size).toBe(0);
    expect(daemon.sent).toEqual([]);
  });

  it("finishes after the last chunk and answers with the trimmed transcript", async () => {
    const { daemon, streams } = await started();
    const text = streams.finish(ID, 4);
    expect(daemon.sent).toEqual([{ type: "dictation_stream_finish", dictationId: ID, finalSeq: 4 }]);
    daemon.reply("dictation_stream_finish_accepted", { dictationId: ID, timeoutMs: 10_000 });
    daemon.reply("dictation_stream_partial", { dictationId: ID, text: "Ship" });
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "  Ship it.  " });
    await expect(text).resolves.toBe("Ship it.");
    expect(streams.size).toBe(0);
  });

  it("answers an empty transcript when no speech was heard", async () => {
    const { daemon, streams } = await started();
    const text = streams.finish(ID, 0);
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "" });
    await expect(text).resolves.toBe("");
  });

  it("passes on an error that ends the finish", async () => {
    const { daemon, streams } = await started();
    const text = streams.finish(ID, 0);
    daemon.reply("dictation_stream_error", { dictationId: ID, error: "" });
    await expect(text).rejects.toThrow(/without saying why/);
    expect(daemon.sent).toHaveLength(1);
  });

  it("gives up on a transcript that never comes, and cancels the stream", async () => {
    const { daemon, streams } = await started({ finishMs: 2_000 });
    const text = streams.finish(ID, 0);
    const failed = expect(text).rejects.toThrow("did not finish within 2 seconds");
    await vi.advanceTimersByTimeAsync(2_000);
    await failed;
    expect(daemon.sent.at(-1)).toEqual({ type: "dictation_stream_cancel", dictationId: ID });
    expect(streams.size).toBe(0);
  });

  it("cancels a stream the app has abandoned", async () => {
    const { daemon, streams } = await started({ idleMs: 5_000 });
    await vi.advanceTimersByTimeAsync(4_000);
    streams.chunk(ID, 0, "AAAA");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(streams.size).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(streams.size).toBe(0);
    expect(daemon.sent.at(-1)).toEqual({ type: "dictation_stream_cancel", dictationId: ID });
  });

  it("cancels on request, and only a stream it has", async () => {
    const { daemon, streams } = await started();
    streams.cancel("nobody");
    expect(daemon.sent).toEqual([]);
    streams.cancel(ID);
    expect(daemon.sent).toEqual([{ type: "dictation_stream_cancel", dictationId: ID }]);
    expect(streams.size).toBe(0);
  });

  it("cancels every stream when the plugin stops, answering a call still waiting", async () => {
    const { daemon, streams } = await started();
    const text = streams.finish(ID, 0);
    streams.close();
    await expect(text).rejects.toThrow(/has ended/);
    expect(daemon.sent.at(-1)).toEqual({ type: "dictation_stream_cancel", dictationId: ID });
    expect(daemon.listeners.size).toBe(0);
  });

  it("reports a channel that fails to send, without keeping the stream", async () => {
    const daemon = fakeDaemon();
    daemon.channel.send = () => {
      throw new Error("channel closed");
    };
    const streams = new DictationStreams(() => daemon.channel, {}, () => ID);
    await expect(streams.start()).rejects.toThrow("channel closed");
    expect(streams.size).toBe(0);
  });

  it("reports no channel at all", async () => {
    const streams = new DictationStreams(() => {
      throw new Error("This process has no channel to the daemon; it is not running as a Paseo plugin.");
    });
    await expect(streams.start()).rejects.toThrow(/no channel/);
  });
});
