/**
 * What the microphone button does, apart from drawing it: the recording, the
 * stream it feeds, the transcription, and what happens on every way each can
 * end. Pure apart from what its host gives it (the RPCs, the microphone, the
 * screen's state), so the tests drive every path; `./dictation` is the host.
 *
 * Phases: idle → starting (asking for the microphone) → recording →
 * transcribing → idle, with the words handed to `heard`; or → failed, holding
 * the recording for Retry, when sending it again could help. A failure while
 * recording (the daemon refused, the connection dropped) stops the recording
 * at once rather than letting the principal talk on into nothing.
 *
 * A failed recording is kept in a store the host gives, on `globalThis`, so it
 * outlasts the screen and a dropped connection like a draft does. A
 * transcription takes it out of the store while it runs and puts it back only
 * if it fails, and every controller on screen follows the store, so a board
 * left and come back to shows one Retry, and the one a board that has gone
 * left behind. A recording in progress belongs to the screen: `dispose` ends
 * it.
 */
import {
  DictationError,
  DictationStream,
  NOTHING_RECORDED,
  asDictationError,
  replayDictation,
  type DictationRpcs,
} from "./dictation-stream";
import { microphoneErrorText, type KeptRecording } from "./dictation-draft";
import { errorText } from "./format";

export type DictationPhase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "recording"; startedAt: number }
  | { kind: "transcribing" }
  /** The transcription failed; what was said is kept, to send again. */
  | { kind: "failed"; chunks: readonly Uint8Array[] };

export interface Microphone {
  stop(): void;
}

export interface DictationHost {
  rpcs: DictationRpcs;
  startRecording(options: {
    maxSeconds: number;
    onSamples: (samples: Float32Array, sampleRate: number) => void;
    onLimit: () => void;
  }): Promise<Microphone>;
  maxSeconds: number;
  now(): number;
  setPhase(phase: DictationPhase): void;
  /** Words came back; empty when no speech was heard. */
  heard(text: string): void;
  notify(message: string, tone: "info" | "error"): void;
  /** The microphone could not be had: the box, and the keyboard's dictation, are the way in. */
  fallBack(): void;
  /** Where a failed recording waits for Retry. */
  kept: KeptRecording;
}

export class DictationController {
  private phase: DictationPhase;
  private microphone: Microphone | null = null;
  private stream: DictationStream | null = null;
  private disposed = true;
  private unsubscribe: (() => void) | null = null;

  /** `host` is read on every use, so it can carry the latest render's callbacks. */
  constructor(private readonly host: () => DictationHost) {
    const kept = host().kept.get();
    this.phase = kept !== null ? { kind: "failed", chunks: kept } : { kind: "idle" };
  }

  /** The screen is on: follow the kept recording. Called on every mount, so a remount revives a disposed controller. */
  attach(): void {
    this.disposed = false;
    this.unsubscribe?.();
    this.unsubscribe = this.host().kept.subscribe(() => this.follow());
    this.follow();
  }

  /** A board that has gone left a failed recording, or one was discarded: show it, or stop showing it. */
  private follow(): void {
    const kept = this.host().kept.get();
    if (this.phase.kind === "idle" && kept !== null) this.set({ kind: "failed", chunks: kept });
    else if (this.phase.kind === "failed" && kept === null) this.set({ kind: "idle" });
    else if (this.phase.kind === "failed" && kept !== null && kept !== this.phase.chunks) this.set({ kind: "failed", chunks: kept });
  }

  get current(): DictationPhase {
    return this.phase;
  }

  /** Starts or stops a recording, or retries a failed one. */
  press(): void {
    switch (this.phase.kind) {
      case "idle":
        this.begin();
        return;
      case "recording":
        this.stop();
        return;
      case "failed":
        this.retry(this.phase.chunks);
        return;
      default:
        return;
    }
  }

  /** Forgets a failed recording. */
  discard(): void {
    if (this.phase.kind !== "failed") return;
    this.host().kept.set(null);
    this.set({ kind: "idle" });
  }

  /** The screen is going: the microphone is released and a recording in progress is dropped. A transcription already under way still lands. */
  dispose(): void {
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.microphone?.stop();
    this.microphone = null;
    this.stream?.cancel();
    this.stream = null;
  }

  private set(phase: DictationPhase): void {
    this.phase = phase;
    if (!this.disposed) this.host().setPhase(phase);
  }

  private begin(): void {
    this.set({ kind: "starting" });
    const host = this.host();
    host
      .startRecording({
        maxSeconds: host.maxSeconds,
        onSamples: (samples, sampleRate) => this.stream?.push(samples, sampleRate),
        onLimit: () => {
          if (this.phase.kind !== "recording") return;
          this.host().notify(`Stopped at ${Math.round(this.host().maxSeconds / 60)} minutes.`, "info");
          this.stop();
        },
      })
      .then(
        (microphone) => {
          // The screen went, or this was superseded, while the browser asked for the microphone.
          if (this.disposed || this.phase.kind !== "starting") {
            microphone.stop();
            return;
          }
          this.microphone = microphone;
          // The stream starts once the microphone is live, so a permission prompt left open costs the daemon nothing.
          const stream: DictationStream = new DictationStream(this.host().rpcs, (error) => this.failedWhileRecording(stream, error));
          this.stream = stream;
          this.set({ kind: "recording", startedAt: this.host().now() });
        },
        (caught: unknown) => {
          if (this.disposed) return;
          this.set({ kind: "idle" });
          this.host().notify(microphoneErrorText(caught), "error");
          this.host().fallBack();
        },
      );
  }

  /** Stops the microphone and turns what it heard into text. */
  private stop(): void {
    const stream = this.stream;
    this.microphone?.stop();
    this.microphone = null;
    this.stream = null;
    if (stream === null) return;
    this.transcribe(stream.finish(), stream.kept);
  }

  private failedWhileRecording(stream: DictationStream, error: DictationError): void {
    if (this.stream !== stream) return;
    this.microphone?.stop();
    this.microphone = null;
    this.stream = null;
    stream.keepPending();
    stream.cancel();
    this.transcribe(Promise.reject(error), stream.kept);
  }

  private retry(chunks: readonly Uint8Array[]): void {
    this.transcribe(replayDictation(this.host().rpcs, chunks), chunks);
  }

  private transcribe(job: Promise<string>, chunks: readonly Uint8Array[]): void {
    this.set({ kind: "transcribing" });
    // Out of the store while it runs, so no other board offers it again meanwhile.
    this.host().kept.set(null);
    job.then(
      (text) => {
        this.set({ kind: "idle" });
        if (text === "") this.host().notify("No speech was heard.", "info");
        else this.host().heard(text);
      },
      (caught: unknown) => {
        const error = asDictationError(caught);
        const message = errorText(error);
        if (error.message === NOTHING_RECORDED) {
          this.set({ kind: "idle" });
          this.host().notify(message, "info");
          return;
        }
        if (error.retryable && chunks.length > 0) {
          this.set({ kind: "failed", chunks });
          this.host().kept.set(chunks);
          this.host().notify(`${message} What you said is kept: press Retry to send it again.`, "error");
          return;
        }
        this.set({ kind: "idle" });
        this.host().notify(message, "error");
      },
    );
  }
}
