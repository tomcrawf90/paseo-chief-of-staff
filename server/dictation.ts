/**
 * Paseo's own dictation, run for the board: the stream the app's composer
 * uses (`dictation_stream_*` session messages), over the plugin's channel to
 * the daemon (`./daemon-session`), since the SDK has no call for it.
 *
 * The daemon answers only the session that started a stream, so the replies
 * come back here and nowhere else. A stream is started, and acknowledged
 * (`ackSeq: -1`) once Paseo's speech-to-text is ready, which can take half a
 * minute when its worker has gone to sleep; chunks that arrive before that
 * wait here, in order, since the daemon drops audio for a stream it has not
 * set up. Then each chunk is passed straight on (the daemon puts them back in
 * order by number), the stream is finished with the last chunk's number, and
 * the daemon answers with the whole transcript or an error in its own words
 * ("Dictation is off. Turn it on in Settings > Voice.").
 *
 * No call waits on the daemon for longer than a plugin RPC may (30 seconds):
 * `start` answers at once, a failure is kept and given to the next call, and
 * `finish` answers `pending` when the transcript is not in yet, to be asked
 * again. The stream itself waits as long as the daemon says it needs
 * (`dictation_stream_finish_accepted`), up to its own deadlines. A stream
 * nobody has asked about for a minute (the app gone mid-recording) is
 * cancelled, and a plugin stop cancels them all.
 *
 * The message shapes are the same in Paseo 0.16.0 and 0.18.2. Each is sent
 * exactly as the protocol declares it, nothing more, since a malformed frame
 * closes the plugin's socket.
 */
import { randomUUID } from "node:crypto";

import { DICTATION_FORMAT } from "../shared/dictation";
import type { DaemonChannel, SessionMessage } from "./daemon-session";

export interface DictationTimeouts {
  /** For the daemon to accept a stream. Its speech worker is given 30 seconds to wake. */
  startMs: number;
  /** For the transcript after the finish, until the daemon says how long it expects to take. */
  finishMs: number;
  /** Added to the daemon's own estimate. */
  graceMs: number;
  /** The longest one `finish` call waits before answering `pending`; under the RPC's 30 seconds. */
  pollMs: number;
  /** A stream nobody has asked about for this long is abandoned. */
  idleMs: number;
}

const DEFAULT_TIMEOUTS: DictationTimeouts = {
  startMs: 60_000,
  finishMs: 60_000,
  graceMs: 10_000,
  pollMs: 20_000,
  idleMs: 60_000,
};

export interface DictationFailure {
  error: string;
  retryable: boolean;
}

export type FinishOutcome =
  | { status: "done"; text: string }
  | { status: "pending" }
  | ({ status: "failed" } & DictationFailure);

export type ChunkOutcome = { ok: true } | ({ ok: false } & DictationFailure);

type Outgoing = { type: string } & Record<string, unknown>;

interface Stream {
  accepted: boolean;
  /** Messages held until the daemon accepts the stream. */
  held: Outgoing[];
  finishSent: boolean;
  text: string | null;
  failure: DictationFailure | null;
  /** The `finish` call waiting for the transcript, woken when it or a failure arrives. */
  wake: (() => void) | null;
  deadline: ReturnType<typeof setTimeout> | undefined;
  idle: ReturnType<typeof setTimeout> | undefined;
}

/** What a call about a stream this side no longer has is told: send the audio again. */
const ENDED: DictationFailure = { error: "This dictation was dropped before it finished.", retryable: true };

function daemonFailure(payload: Record<string, unknown>): DictationFailure {
  const text = typeof payload.error === "string" && payload.error.trim() !== "" ? payload.error.trim() : null;
  return { error: text ?? "Paseo's dictation failed without saying why.", retryable: payload.retryable !== false };
}

export class DictationStreams {
  private readonly streams = new Map<string, Stream>();
  private readonly timeouts: DictationTimeouts;
  private stopListening: (() => void) | null = null;

  constructor(
    /** The channel to the daemon, looked up per call; it throws when there is none. */
    private readonly channel: () => DaemonChannel,
    timeouts: Partial<DictationTimeouts> = {},
    private readonly newId: () => string = () => `chief-of-staff-${randomUUID()}`,
  ) {
    this.timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
  }

  /** Streams still open, for the tests. */
  get size(): number {
    return this.streams.size;
  }

  start(): string {
    const channel = this.channel();
    if (this.stopListening === null) this.stopListening = channel.listen((message) => this.onMessage(message));
    const dictationId = this.newId();
    const stream: Stream = {
      accepted: false,
      held: [],
      finishSent: false,
      text: null,
      failure: null,
      wake: null,
      deadline: undefined,
      idle: undefined,
    };
    channel.send({ type: "dictation_stream_start", dictationId, format: DICTATION_FORMAT });
    this.streams.set(dictationId, stream);
    this.deadline(dictationId, stream, this.timeouts.startMs, "start");
    this.touch(dictationId, stream);
    return dictationId;
  }

  chunk(dictationId: string, seq: number, audio: string): ChunkOutcome {
    const stream = this.streams.get(dictationId);
    if (stream === undefined) return { ok: false, ...ENDED };
    if (stream.failure !== null) return { ok: false, ...this.take(dictationId, stream) };
    this.touch(dictationId, stream);
    this.send(stream, { type: "dictation_stream_chunk", dictationId, seq, audio, format: DICTATION_FORMAT });
    return stream.failure === null ? { ok: true } : { ok: false, ...this.take(dictationId, stream) };
  }

  async finish(dictationId: string, finalSeq: number): Promise<FinishOutcome> {
    const stream = this.streams.get(dictationId);
    if (stream === undefined) return { status: "failed", ...ENDED };
    this.touch(dictationId, stream);
    if (!stream.finishSent && stream.failure === null) {
      stream.finishSent = true;
      this.send(stream, { type: "dictation_stream_finish", dictationId, finalSeq });
      if (stream.accepted) this.deadline(dictationId, stream, this.timeouts.finishMs, "finish");
    }
    if (stream.text === null && stream.failure === null) {
      // One call waits at a time; an earlier one still waiting answers `pending` now.
      stream.wake?.();
      const waiting = stream;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, this.timeouts.pollMs);
        function done(): void {
          clearTimeout(timer);
          if (waiting.wake === done) waiting.wake = null;
          resolve();
        }
        waiting.wake = done;
      });
      // Waiting was the client's call too: a long wait is not idleness.
      this.touch(dictationId, stream);
    }
    if (stream.failure !== null) return { status: "failed", ...this.take(dictationId, stream) };
    if (stream.text !== null) {
      const text = stream.text;
      this.forget(dictationId, stream);
      return { status: "done", text };
    }
    return { status: "pending" };
  }

  cancel(dictationId: string): void {
    const stream = this.streams.get(dictationId);
    if (stream !== undefined) this.drop(dictationId, stream);
  }

  /** Cancels every open stream; the plugin is stopping. */
  close(): void {
    [...this.streams.entries()].forEach(([dictationId, stream]) => this.drop(dictationId, stream));
    this.stopListening?.();
    this.stopListening = null;
  }

  private onMessage(message: SessionMessage): void {
    const payload = message.payload;
    const dictationId = payload?.dictationId;
    if (payload === undefined || typeof dictationId !== "string") return;
    const stream = this.streams.get(dictationId);
    if (stream === undefined || stream.failure !== null || stream.text !== null) return;
    switch (message.type) {
      case "dictation_stream_error":
        // The daemon has dropped the stream already; nothing to cancel.
        this.fail(stream, daemonFailure(payload));
        return;
      case "dictation_stream_ack":
        if (!stream.accepted && payload.ackSeq === -1) this.accept(dictationId, stream);
        return;
      case "dictation_stream_finish_accepted":
        if (typeof payload.timeoutMs === "number" && payload.timeoutMs > 0) {
          this.deadline(dictationId, stream, payload.timeoutMs + this.timeouts.graceMs, "finish");
        }
        return;
      case "dictation_stream_final":
        clearTimeout(stream.deadline);
        stream.text = typeof payload.text === "string" ? payload.text.trim() : "";
        stream.wake?.();
        return;
    }
  }

  private accept(dictationId: string, stream: Stream): void {
    stream.accepted = true;
    clearTimeout(stream.deadline);
    const held = stream.held;
    stream.held = [];
    held.forEach((message) => this.send(stream, message));
    if (stream.finishSent) this.deadline(dictationId, stream, this.timeouts.finishMs, "finish");
  }

  /** Sends now, or holds until the daemon has accepted the stream. A channel that fails fails the stream. */
  private send(stream: Stream, message: Outgoing): void {
    if (stream.failure !== null) return;
    if (!stream.accepted) {
      stream.held.push(message);
      return;
    }
    try {
      this.channel().send(message);
    } catch (error) {
      this.fail(stream, { error: error instanceof Error ? error.message : String(error), retryable: true });
    }
  }

  private fail(stream: Stream, failure: DictationFailure): void {
    if (stream.failure !== null) return;
    stream.failure = failure;
    stream.held = [];
    clearTimeout(stream.deadline);
    stream.wake?.();
  }

  /** The failure, told once: the stream is forgotten with it. */
  private take(dictationId: string, stream: Stream): DictationFailure {
    const failure = stream.failure ?? ENDED;
    this.forget(dictationId, stream);
    return failure;
  }

  private deadline(dictationId: string, stream: Stream, ms: number, what: string): void {
    clearTimeout(stream.deadline);
    stream.deadline = setTimeout(() => {
      this.cancelOnDaemon(dictationId);
      this.fail(stream, { error: `Paseo's dictation did not ${what} within ${Math.round(ms / 1000)} seconds.`, retryable: true });
    }, ms);
  }

  private touch(dictationId: string, stream: Stream): void {
    clearTimeout(stream.idle);
    stream.idle = setTimeout(() => this.drop(dictationId, stream), this.timeouts.idleMs);
  }

  private forget(dictationId: string, stream: Stream): void {
    clearTimeout(stream.deadline);
    clearTimeout(stream.idle);
    if (this.streams.get(dictationId) === stream) this.streams.delete(dictationId);
  }

  /** Forgets a stream and tells the daemon to drop it, unless it has finished one way or the other. */
  private drop(dictationId: string, stream: Stream): void {
    this.forget(dictationId, stream);
    if (stream.failure === null && stream.text === null) {
      this.cancelOnDaemon(dictationId);
      stream.failure = ENDED;
    }
    stream.wake?.();
  }

  private cancelOnDaemon(dictationId: string): void {
    try {
      this.channel().send({ type: "dictation_stream_cancel", dictationId });
    } catch {
      // No channel, no stream.
    }
  }
}
