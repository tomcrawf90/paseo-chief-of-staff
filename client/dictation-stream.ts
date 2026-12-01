/**
 * One dictation, from the microphone's samples to the transcript: started on
 * the daemon at once, fed a second of 16 kHz PCM at a time while the
 * principal speaks, and finished on Stop (`shared/dictation.ts` says why it is
 * streamed). Pure apart from the RPCs it is given, so the tests drive it.
 *
 * Every chunk sent is kept until the transcript arrives. A dictation that fails
 * (the daemon's error, a dropped connection, a timeout) can then be sent again
 * whole as a new stream (`replayDictation`), and the principal does not lose
 * what they said.
 */
import { DICTATION_SAMPLE_RATE } from "../shared/dictation";
import { joinSamples, toBase64, toPcm16 } from "./pcm";

export interface DictationRpcs {
  start(input: Record<string, never>): Promise<{ dictationId: string }>;
  chunk(input: { dictationId: string; seq: number; audio: string }): Promise<unknown>;
  finish(input: { dictationId: string; finalSeq: number }): Promise<{ text: string }>;
  cancel(input: { dictationId: string }): Promise<unknown>;
}

/** Shorter than this is a slip of the finger, not something said. */
export const MIN_DICTATION_SECONDS = 0.3;

export const NOTHING_RECORDED = "Nothing was recorded. Press the microphone, speak, then press Stop.";

export class DictationStream {
  /** Every chunk handed to the daemon, in order: what a retry sends again. */
  readonly sent: Uint8Array[] = [];
  /** The daemon's id for the stream, once it has accepted it; rejects with its refusal ("Dictation is off…"). */
  readonly ready: Promise<string>;
  private queue: Promise<void>;
  private pending: Float32Array[] = [];
  private pendingLength = 0;
  private sampleRate = 0;
  private recordedSeconds = 0;
  private ended = false;

  constructor(private readonly rpcs: DictationRpcs) {
    this.ready = rpcs.start({}).then(({ dictationId }) => dictationId);
    this.queue = this.ready.then(() => undefined);
    // Seen by `finish`; not an unhandled rejection meanwhile.
    this.queue.catch(() => undefined);
  }

  /** Samples at the device's rate, as the microphone hands them over. */
  push(samples: Float32Array, sampleRate: number): void {
    if (this.ended || samples.length === 0) return;
    if (this.sampleRate !== 0 && sampleRate !== this.sampleRate) this.flush();
    this.sampleRate = sampleRate;
    this.recordedSeconds += samples.length / sampleRate;
    this.pending.push(samples);
    this.pendingLength += samples.length;
    // Whole seconds at the device's rate are whole seconds at 16 kHz, with no sample split between chunks.
    while (this.pendingLength >= sampleRate) {
      const joined = joinSamples(this.pending);
      this.send(toPcm16(joined.subarray(0, sampleRate), sampleRate, DICTATION_SAMPLE_RATE));
      const rest = joined.subarray(sampleRate);
      this.pending = rest.length > 0 ? [rest] : [];
      this.pendingLength = rest.length;
    }
  }

  /** Sends what is left, ends the stream, and resolves with the transcript. */
  finish(): Promise<string> {
    if (this.ended) return Promise.reject(new Error("This dictation has ended."));
    this.flush();
    if (this.recordedSeconds < MIN_DICTATION_SECONDS) {
      this.cancel();
      return Promise.reject(new Error(NOTHING_RECORDED));
    }
    return this.finishSent();
  }

  /** Ends the stream with what has been sent, and resolves with the transcript. */
  async finishSent(): Promise<string> {
    if (this.ended) throw new Error("This dictation has ended.");
    if (this.sent.length === 0) {
      this.cancel();
      throw new Error(NOTHING_RECORDED);
    }
    this.ended = true;
    await this.queue;
    const dictationId = await this.ready;
    const { text } = await this.rpcs.finish({ dictationId, finalSeq: this.sent.length - 1 });
    return text;
  }

  /** Drops the stream on the daemon; nothing more is sent. */
  cancel(): void {
    this.ended = true;
    this.ready.then((dictationId) => this.rpcs.cancel({ dictationId })).catch(() => undefined);
  }

  /** Queues one chunk behind the ones before it, so they reach the daemon in order. */
  send(pcm: Uint8Array): void {
    if (pcm.length === 0) return;
    const seq = this.sent.length;
    this.sent.push(pcm);
    this.queue = this.queue.then(async () => {
      const dictationId = await this.ready;
      await this.rpcs.chunk({ dictationId, seq, audio: toBase64(pcm) });
    });
    this.queue.catch(() => undefined);
  }

  private flush(): void {
    if (this.pendingLength > 0 && this.sampleRate > 0) {
      this.send(toPcm16(joinSamples(this.pending), this.sampleRate, DICTATION_SAMPLE_RATE));
    }
    this.pending = [];
    this.pendingLength = 0;
  }
}

/** The chunks of a dictation that failed, sent again as a new one, and its transcript. */
export function replayDictation(rpcs: DictationRpcs, chunks: readonly Uint8Array[]): Promise<string> {
  const stream = new DictationStream(rpcs);
  chunks.forEach((chunk) => stream.send(chunk));
  return stream.finishSent();
}
