import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DICTATION_FORMAT } from "../shared/dictation";
import type { DaemonChannel, SessionMessage } from "./daemon-session";
import { DictationStreams, type DictationTimeouts } from "./dictation";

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
const chunkMessage = (seq: number, audio: string) => ({ type: "dictation_stream_chunk", dictationId: ID, seq, audio, format: DICTATION_FORMAT });
const cancelMessage = { type: "dictation_stream_cancel", dictationId: ID };

function setup(timeouts: Partial<DictationTimeouts> = {}) {
  const daemon = fakeDaemon();
  const streams = new DictationStreams(() => daemon.channel, timeouts, () => ID);
  return { daemon, streams };
}

/** A stream the daemon has accepted, with what was sent so far cleared. */
function accepted(timeouts: Partial<DictationTimeouts> = {}) {
  const { daemon, streams } = setup(timeouts);
  streams.start();
  daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: -1 });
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

  it("starts in exactly the protocol's shape and answers at once", () => {
    const { daemon, streams } = setup();
    expect(streams.start()).toBe(ID);
    // A stray key is a malformed frame, and the daemon closes the socket every call rides on.
    expect(daemon.sent).toEqual([{ type: "dictation_stream_start", dictationId: ID, format: DICTATION_FORMAT }]);
    expect(streams.size).toBe(1);
  });

  it("holds chunks and the finish until the daemon accepts the stream, then sends them in order", async () => {
    const { daemon, streams } = setup();
    streams.start();
    expect(streams.chunk(ID, 0, "AAAA")).toEqual({ ok: true });
    expect(streams.chunk(ID, 1, "BBBB")).toEqual({ ok: true });
    const text = streams.finish(ID, 1);
    expect(daemon.sent).toHaveLength(1);
    // Not the start's ack, and not ours: ignored.
    daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: 0 });
    daemon.reply("dictation_stream_ack", { dictationId: "someone-else", ackSeq: -1 });
    expect(daemon.sent).toHaveLength(1);
    daemon.reply("dictation_stream_ack", { dictationId: ID, ackSeq: -1 });
    expect(daemon.sent.slice(1)).toEqual([
      chunkMessage(0, "AAAA"),
      chunkMessage(1, "BBBB"),
      { type: "dictation_stream_finish", dictationId: ID, finalSeq: 1 },
    ]);
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "  Ship it.  " });
    await expect(text).resolves.toEqual({ status: "done", text: "Ship it." });
    expect(streams.size).toBe(0);
  });

  it("passes chunks straight on once accepted", () => {
    const { daemon, streams } = accepted();
    streams.chunk(ID, 1, "AAAA");
    streams.chunk(ID, 0, "BBBB");
    expect(daemon.sent).toEqual([chunkMessage(1, "AAAA"), chunkMessage(0, "BBBB")]);
  });

  it("gives a refusal to the next call, in the daemon's words, and says it cannot be retried", () => {
    const { daemon, streams } = setup();
    streams.start();
    daemon.reply("dictation_stream_error", {
      dictationId: ID,
      error: "Dictation is off. Turn it on in Settings > Voice.",
      retryable: false,
      reasonCode: "disabled",
    });
    expect(streams.chunk(ID, 0, "AAAA")).toEqual({
      ok: false,
      error: "Dictation is off. Turn it on in Settings > Voice.",
      retryable: false,
    });
    expect(streams.size).toBe(0);
    // Nothing more went to the daemon: it has dropped the stream itself.
    expect(daemon.sent).toHaveLength(1);
  });

  it("counts an error the daemon does not call final as worth retrying, and names a wordless one", () => {
    const { daemon, streams } = accepted();
    daemon.reply("dictation_stream_error", { dictationId: ID, error: "" });
    expect(streams.chunk(ID, 0, "AAAA")).toEqual({ ok: false, error: "Paseo's dictation failed without saying why.", retryable: true });
  });

  it("waits for a sleeping speech worker longer than an RPC could, then gives up and cancels", async () => {
    const { daemon, streams } = setup({ startMs: 45_000 });
    streams.start();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(streams.chunk(ID, 0, "AAAA")).toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(daemon.sent.at(-1)).toEqual(cancelMessage);
    expect(streams.chunk(ID, 1, "BBBB")).toEqual({ ok: false, error: "Paseo's dictation did not start within 45 seconds.", retryable: true });
  });

  it("answers pending inside the RPC's limit, sends the finish only once, and answers done when the text comes", async () => {
    const { daemon, streams } = accepted({ pollMs: 1_000 });
    const first = streams.finish(ID, 3);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).resolves.toEqual({ status: "pending" });
    const second = streams.finish(ID, 3);
    expect(daemon.sent.filter((message) => message.type === "dictation_stream_finish")).toHaveLength(1);
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "" });
    await expect(second).resolves.toEqual({ status: "done", text: "" });
  });

  it("waits as long as the daemon says it will take, past its own finish deadline", async () => {
    const { daemon, streams } = accepted({ finishMs: 2_000, graceMs: 500, pollMs: 10_000 });
    const answer = streams.finish(ID, 0);
    daemon.reply("dictation_stream_finish_accepted", { dictationId: ID, timeoutMs: 8_000 });
    await vi.advanceTimersByTimeAsync(8_000);
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "slow but here" });
    await expect(answer).resolves.toEqual({ status: "done", text: "slow but here" });
  });

  it("gives up on a transcript that never comes, and cancels the stream", async () => {
    const { daemon, streams } = accepted({ finishMs: 2_000, pollMs: 10_000 });
    const answer = streams.finish(ID, 0);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(answer).resolves.toEqual({ status: "failed", error: "Paseo's dictation did not finish within 2 seconds.", retryable: true });
    expect(daemon.sent.at(-1)).toEqual(cancelMessage);
    expect(streams.size).toBe(0);
  });

  it("answers an earlier finish still waiting with pending when another asks", async () => {
    const { streams } = accepted({ pollMs: 10_000 });
    const first = streams.finish(ID, 0);
    const second = streams.finish(ID, 0);
    await expect(first).resolves.toEqual({ status: "pending" });
    streams.cancel(ID);
    await expect(second).resolves.toMatchObject({ status: "failed", retryable: true });
  });

  it("cancels a stream nobody asks about, and tells a late caller to send it again", async () => {
    const { daemon, streams } = accepted({ idleMs: 5_000 });
    await vi.advanceTimersByTimeAsync(4_000);
    streams.chunk(ID, 0, "AAAA");
    await vi.advanceTimersByTimeAsync(4_000);
    expect(streams.size).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(streams.size).toBe(0);
    expect(daemon.sent.at(-1)).toEqual(cancelMessage);
    expect(streams.chunk(ID, 1, "BBBB")).toEqual({ ok: false, error: "This dictation was dropped before it finished.", retryable: true });
    await expect(streams.finish(ID, 1)).resolves.toMatchObject({ status: "failed", retryable: true });
  });

  it("does not count a long wait for the transcript as idleness", async () => {
    const { daemon, streams } = accepted({ idleMs: 5_000, pollMs: 4_000, finishMs: 60_000 });
    const first = streams.finish(ID, 0);
    daemon.reply("dictation_stream_finish_accepted", { dictationId: ID, timeoutMs: 30_000 });
    await vi.advanceTimersByTimeAsync(4_000);
    await expect(first).resolves.toEqual({ status: "pending" });
    const second = streams.finish(ID, 0);
    await vi.advanceTimersByTimeAsync(4_000);
    await expect(second).resolves.toEqual({ status: "pending" });
    expect(streams.size).toBe(1);
  });

  it("cancels on request, and only a stream it has", () => {
    const { daemon, streams } = accepted();
    streams.cancel("nobody");
    expect(daemon.sent).toEqual([]);
    streams.cancel(ID);
    expect(daemon.sent).toEqual([cancelMessage]);
    expect(streams.size).toBe(0);
  });

  it("ignores what the daemon says about a stream it has dropped", () => {
    const { daemon, streams } = accepted();
    streams.cancel(ID);
    daemon.reply("dictation_stream_final", { dictationId: ID, text: "late" });
    daemon.reply("dictation_stream_error", { dictationId: ID, error: "late" });
    expect(streams.size).toBe(0);
  });

  it("cancels every stream when the plugin stops, answering a call still waiting", async () => {
    const { daemon, streams } = accepted({ pollMs: 10_000 });
    const answer = streams.finish(ID, 0);
    streams.close();
    await expect(answer).resolves.toMatchObject({ status: "failed", retryable: true });
    expect(daemon.sent.at(-1)).toEqual(cancelMessage);
    expect(daemon.listeners.size).toBe(0);
  });

  it("reports a channel that fails, without keeping the stream", () => {
    const daemon = fakeDaemon();
    daemon.channel.send = () => {
      throw new Error("channel closed");
    };
    const streams = new DictationStreams(() => daemon.channel, {}, () => ID);
    expect(() => streams.start()).toThrow("channel closed");
    expect(streams.size).toBe(0);
  });

  it("fails the stream, retryably, when a chunk cannot be sent", () => {
    const { daemon, streams } = accepted();
    daemon.channel.send = () => {
      throw new Error("channel closed");
    };
    expect(streams.chunk(ID, 0, "AAAA")).toEqual({ ok: false, error: "channel closed", retryable: true });
  });

  it("reports no channel at all", () => {
    const streams = new DictationStreams(() => {
      throw new Error("This process has no channel to the daemon; it is not running as a Paseo plugin.");
    });
    expect(() => streams.start()).toThrow(/no channel/);
  });
});
