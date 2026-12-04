/**
 * One dictation, from the microphone's samples to the transcript: started on
 * the daemon once the microphone is live, fed a second of 16 kHz PCM at a time
 * while the principal speaks, and finished on Stop (`shared/dictation.ts` says
 * why it is streamed). Pure apart from the RPCs it is given, so the tests
 * drive it.
 *
 * Every chunk recorded is kept until the transcript arrives, sent or not. When
 * a dictation fails (the daemon's error, a dropped connection, a timeout) the
 * failure is reported at once, so the recording can stop rather than carry on
 * into nothing, and the chunks can be sent again whole as a new stream
 * (`replayDictation`): the principal does not lose what they said.
 */
import { DICTATION_SAMPLE_RATE } from "../shared/dictation";
import { joinSamples, toBase64, toPcm16 } from "./pcm";

type Failure = { error: string; retryable: boolean };

export interface DictationRpcs {
  start(input: Record<string, never>): Promise<{ dictationId: string }>;
  chunk(input: { dictationId: string; seq: number; audio: string }): Promise<{ ok: true } | ({ ok: false } & Failure)>;
  finish(input: {
    dictationId: string;
    finalSeq: number;
  }): Promise<{ status: "done"; text: string } | { status: "pending" } | ({ status: "failed" } & Failure)>;
  cancel(input: { dictationId: string }): Promise<unknown>;
}

/** Why a dictation stopped. `retryable` is false only when sending the same audio again cannot help. */
export class DictationError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** An RPC that failed outright (a dropped connection, the RPC's own timeout) is worth another try. */
export function asDictationError(caught: unknown): DictationError {
  if (caught instanceof DictationError) return caught;
  return new DictationError(caught instanceof Error ? caught.message : String(caught), true);
}

/** Shorter than this is a slip of the finger, not something said. */
export const MIN_DICTATION_SECONDS = 0.3;

export const NOTHING_RECORDED = "Nothing was recorded. Press the microphone, speak, then press Stop.";

/** `finish` answers within 20 seconds each time; this many answers of `pending` is far past any of the daemon's deadlines. */
const MAX_FINISH_POLLS = 30;

export class DictationStream {
  /** Every chunk recorded, in order, whether or not it reached the daemon: what a retry sends again. */
  readonly kept: Uint8Array[] = [];
  private readonly id: Promise<string>;
  private queue: Promise<void>;
  private failure: DictationError | null = null;
  private pending: Float32Array[] = [];
  private pendingLength = 0;
  private sampleRate = 0;
  private recordedSeconds = 0;
  private ended = false;

  constructor(
    private readonly rpcs: DictationRpcs,
    /** Called once, with the first failure, as soon as it is known. */
    private readonly onFailure: (error: DictationError) => void = () => undefined,
  ) {
    this.id = rpcs.start({}).then(({ dictationId }) => dictationId);
    // The queue never rejects: a failure is recorded, and `finishSent` reports it.
    this.queue = this.id.then(
      () => undefined,
      (caught: unknown) => this.fail(asDictationError(caught)),
    );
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
    if (this.ended) return Promise.reject(new DictationError("This dictation has ended.", false));
    if (this.recordedSeconds < MIN_DICTATION_SECONDS) {
      this.cancel();
      return Promise.reject(new DictationError(NOTHING_RECORDED, false));
    }
    this.flush();
    return this.finishSent();
  }

  /** Ends the stream with what has been recorded, and resolves with the transcript. */
  async finishSent(): Promise<string> {
    if (this.ended) throw new DictationError("This dictation has ended.", false);
    if (this.kept.length === 0) {
      this.cancel();
      throw new DictationError(NOTHING_RECORDED, false);
    }
    this.ended = true;
    await this.queue;
    if (this.failure !== null) {
      this.cancelOnDaemon();
      throw this.failure;
    }
    const dictationId = await this.id;
    for (let poll = 0; poll < MAX_FINISH_POLLS; poll += 1) {
      let answer: Awaited<ReturnType<DictationRpcs["finish"]>>;
      try {
        answer = await this.rpcs.finish({ dictationId, finalSeq: this.kept.length - 1 });
      } catch (caught) {
        this.cancelOnDaemon();
        throw asDictationError(caught);
      }
      if (answer.status === "done") return answer.text;
      if (answer.status === "failed") throw new DictationError(answer.error, answer.retryable);
    }
    this.cancelOnDaemon();
    throw new DictationError("Paseo's dictation took too long to finish.", true);
  }

  /** Keeps what the microphone handed over since the last whole second, for a retry; nothing more is sent. */
  keepPending(): void {
    this.ended = true;
    if (this.pendingLength > 0 && this.sampleRate > 0) {
      this.kept.push(toPcm16(joinSamples(this.pending), this.sampleRate, DICTATION_SAMPLE_RATE));
    }
    this.pending = [];
    this.pendingLength = 0;
  }

  /** Drops the stream on the daemon; nothing more is sent. */
  cancel(): void {
    this.ended = true;
    this.cancelOnDaemon();
  }

  /** Keeps one chunk and queues it behind the ones before it, so they reach the daemon in order. */
  send(pcm: Uint8Array): void {
    if (pcm.length === 0) return;
    const seq = this.kept.length;
    this.kept.push(pcm);
    if (this.failure !== null) return;
    this.queue = this.queue.then(async () => {
      if (this.failure !== null) return;
      try {
        const dictationId = await this.id;
        const answer = await this.rpcs.chunk({ dictationId, seq, audio: toBase64(pcm) });
        if (!answer.ok) this.fail(new DictationError(answer.error, answer.retryable));
      } catch (caught) {
        this.fail(asDictationError(caught));
      }
    });
  }

  private fail(error: DictationError): void {
    if (this.failure !== null) return;
    this.failure = error;
    this.onFailure(error);
  }

  private cancelOnDaemon(): void {
    this.id.then((dictationId) => this.rpcs.cancel({ dictationId })).catch(() => undefined);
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
