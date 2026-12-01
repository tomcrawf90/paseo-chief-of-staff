/**
 * Paseo's own dictation, run for the board: the stream the app's composer
 * uses (`dictation_stream_*` session messages), over the plugin's channel to
 * the daemon (`./daemon-session`), since the SDK has no call for it.
 *
 * The daemon answers only the session that started a stream, so the replies
 * come back here and nowhere else. A stream is started and acknowledged
 * (`ackSeq: -1`); its audio arrives a second at a time, numbered, from the
 * app's RPCs, and is passed straight on (the daemon puts chunks back in
 * order); it is finished with the last chunk's number and answered with the
 * whole transcript, or with an error the daemon words itself ("Dictation is
 * off. Turn it on in Settings > Voice."). An error can also arrive mid-stream;
 * it is kept and given to the next call.
 *
 * Every call has to answer inside the daemon's 30 seconds for a plugin RPC, so
 * each wait here is shorter. A stream nobody has touched for a minute (the
 * app gone mid-recording) is cancelled, and a plugin stop cancels them all.
 *
 * The message shapes are the same in Paseo 0.16.0 and 0.18.2. Each is sent
 * exactly as the protocol declares it, nothing more, since a malformed frame
 * closes the plugin's socket.
 */
import { randomUUID } from "node:crypto";

import { DICTATION_FORMAT } from "../shared/dictation";
import type { DaemonChannel, SessionMessage } from "./daemon-session";

export interface DictationTimeouts {
  /** For the daemon to accept a stream. */
  startMs: number;
  /** For the transcript after the finish. */
  finishMs: number;
  /** A stream with no call for this long is abandoned. */
  idleMs: number;
}

/** Each under the daemon's 30 seconds for a plugin RPC, so the caller hears why rather than a bare timeout. */
const DEFAULT_TIMEOUTS: DictationTimeouts = { startMs: 20_000, finishMs: 25_000, idleMs: 60_000 };

interface Waiter {
  resolve(payload: Record<string, unknown>): void;
  reject(error: Error): void;
}

interface Stream {
  /** Set by the daemon's error; every later call is refused with it. */
  failure: Error | null;
  /** The call waiting on the daemon: the start's ack, or the finish's transcript. */
  waiter: { expects: "start" | "final"; settle: Waiter } | null;
  idle: ReturnType<typeof setTimeout> | undefined;
}

function daemonError(payload: Record<string, unknown>): Error {
  const text = typeof payload.error === "string" && payload.error.trim() !== "" ? payload.error.trim() : null;
  return new Error(text ?? "Paseo's dictation failed without saying why.");
}

const ENDED = "This dictation has ended. Press the microphone to start again.";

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

  async start(): Promise<string> {
    const channel = this.channel();
    this.listen(channel);
    const dictationId = this.newId();
    const stream: Stream = { failure: null, waiter: null, idle: undefined };
    this.streams.set(dictationId, stream);
    const accepted = this.wait(dictationId, stream, "start", this.timeouts.startMs, "start");
    try {
      channel.send({ type: "dictation_stream_start", dictationId, format: DICTATION_FORMAT });
    } catch (error) {
      // Nobody will wait on it now.
      accepted.catch(() => undefined);
      this.drop(dictationId, false);
      throw error;
    }
    await accepted;
    this.touch(dictationId);
    return dictationId;
  }

  chunk(dictationId: string, seq: number, audio: string): void {
    this.open(dictationId);
    this.touch(dictationId);
    try {
      this.channel().send({ type: "dictation_stream_chunk", dictationId, seq, audio, format: DICTATION_FORMAT });
    } catch (error) {
      this.drop(dictationId, false);
      throw error;
    }
  }

  async finish(dictationId: string, finalSeq: number): Promise<string> {
    const stream = this.open(dictationId);
    this.touch(dictationId);
    const final = this.wait(dictationId, stream, "final", this.timeouts.finishMs, "finish");
    try {
      this.channel().send({ type: "dictation_stream_finish", dictationId, finalSeq });
    } catch (error) {
      final.catch(() => undefined);
      this.drop(dictationId, false);
      throw error;
    }
    const payload = await final;
    this.drop(dictationId, false);
    return typeof payload.text === "string" ? payload.text.trim() : "";
  }

  cancel(dictationId: string): void {
    if (this.streams.has(dictationId)) this.drop(dictationId, true);
  }

  /** Cancels every open stream; the plugin is stopping. */
  close(): void {
    [...this.streams.keys()].forEach((dictationId) => this.drop(dictationId, true));
    this.stopListening?.();
    this.stopListening = null;
  }

  private open(dictationId: string): Stream {
    const stream = this.streams.get(dictationId);
    if (stream === undefined) throw new Error(ENDED);
    if (stream.failure !== null) {
      const failure = stream.failure;
      this.drop(dictationId, false);
      throw failure;
    }
    return stream;
  }

  private listen(channel: DaemonChannel): void {
    if (this.stopListening !== null) return;
    this.stopListening = channel.listen((message) => this.onMessage(message));
  }

  private onMessage(message: SessionMessage): void {
    const payload = message.payload;
    const dictationId = payload?.dictationId;
    if (payload === undefined || typeof dictationId !== "string") return;
    const stream = this.streams.get(dictationId);
    if (stream === undefined) return;
    const waiter = stream.waiter;
    switch (message.type) {
      case "dictation_stream_error": {
        const error = daemonError(payload);
        if (waiter !== null) {
          stream.waiter = null;
          waiter.settle.reject(error);
        } else {
          stream.failure = error;
        }
        return;
      }
      case "dictation_stream_ack":
        if (waiter?.expects === "start" && payload.ackSeq === -1) {
          stream.waiter = null;
          waiter.settle.resolve(payload);
        }
        return;
      case "dictation_stream_final":
        if (waiter?.expects === "final") {
          stream.waiter = null;
          waiter.settle.resolve(payload);
        }
        return;
    }
  }

  private wait(
    dictationId: string,
    stream: Stream,
    expects: "start" | "final",
    ms: number,
    what: string,
  ): Promise<Record<string, unknown>> {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (stream.waiter?.settle !== settle) return;
        stream.waiter = null;
        this.drop(dictationId, true);
        reject(new Error(`Paseo's dictation did not ${what} within ${Math.round(ms / 1000)} seconds.`));
      }, ms);
      const settle: Waiter = {
        resolve: (payload) => {
          clearTimeout(timer);
          resolve(payload);
        },
        reject: (error) => {
          clearTimeout(timer);
          // The daemon has given up on the stream already.
          this.drop(dictationId, false);
          reject(error);
        },
      };
      stream.waiter = { expects, settle };
    });
  }

  private touch(dictationId: string): void {
    const stream = this.streams.get(dictationId);
    if (stream === undefined) return;
    clearTimeout(stream.idle);
    stream.idle = setTimeout(() => this.drop(dictationId, true), this.timeouts.idleMs);
  }

  /** Forgets a stream, telling the daemon to drop it too unless it already has. */
  private drop(dictationId: string, cancel: boolean): void {
    const stream = this.streams.get(dictationId);
    if (stream === undefined) return;
    this.streams.delete(dictationId);
    clearTimeout(stream.idle);
    const waiter = stream.waiter;
    stream.waiter = null;
    if (cancel) {
      try {
        this.channel().send({ type: "dictation_stream_cancel", dictationId });
      } catch {
        // No channel, no stream.
      }
    }
    waiter?.settle.reject(new Error(ENDED));
  }
}
