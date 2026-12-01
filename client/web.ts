/**
 * The microphone, on the web renderer only: Paseo's desktop app and browsers.
 *
 * This is the one module that touches browser globals (see "Browser globals
 * live only in `client/web.ts`" in `docs/paseo-plugin-constraints.md`). Each
 * global is declared here in the narrow shape used, and every export checks
 * `Platform.OS` first. iOS and Android have no microphone a plugin can reach:
 * the app records through its own native module, which is not a host module,
 * so there `canRecord()` is false and the board offers the keyboard's own
 * dictation instead.
 *
 * Capture is a `ScriptProcessorNode`, as in Paseo's own web dictation
 * (`use-dictation-audio-source.web.ts`): deprecated, but everywhere, and an
 * `AudioWorklet` would need a module URL the plugin cannot serve. Samples are
 * handed over at the device's rate as they come (`./dictation-stream`
 * converts them).
 */
import { Platform } from "react-native";

interface MediaTrack {
  stop(): void;
}
interface MediaStreamLike {
  getTracks(): MediaTrack[];
}
interface AudioNodeLike {
  connect(destination: AudioNodeLike): void;
  disconnect(): void;
}
interface ProcessorNode extends AudioNodeLike {
  onaudioprocess: ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void) | null;
}
interface AudioContextLike {
  readonly sampleRate: number;
  readonly destination: AudioNodeLike;
  readonly state: string;
  resume(): Promise<void>;
  close(): Promise<void>;
  createMediaStreamSource(stream: MediaStreamLike): AudioNodeLike;
  createScriptProcessor(bufferSize: number, inputChannels: number, outputChannels: number): ProcessorNode;
}
interface BrowserGlobals {
  navigator?: { mediaDevices?: { getUserMedia?(constraints: { audio: Record<string, unknown> }): Promise<MediaStreamLike> } };
  AudioContext?: new () => AudioContextLike;
  webkitAudioContext?: new () => AudioContextLike;
}

const browser = globalThis as BrowserGlobals;

function audioContextClass(): (new () => AudioContextLike) | undefined {
  return browser.AudioContext ?? browser.webkitAudioContext;
}

/**
 * Whether this renderer can record. False on iOS and Android, and in a
 * browser that withholds the microphone, as every browser does from a page
 * served over plain http from anywhere but localhost.
 */
export function canRecord(): boolean {
  if (Platform.OS !== "web") return false;
  return typeof browser.navigator?.mediaDevices?.getUserMedia === "function" && audioContextClass() !== undefined;
}

export interface Recording {
  /** Ends the recording and releases the microphone. No samples come after it. Safe to call more than once. */
  stop(): void;
}

/**
 * Starts recording, after the browser's permission prompt the first time, and
 * hands each buffer of samples to `onSamples` as it comes. Rejects when the
 * microphone is refused or absent. `onLimit` is called once `maxSeconds` of
 * audio is in, and nothing is handed over after it; the caller stops then.
 */
export async function startRecording(options: {
  maxSeconds: number;
  onSamples: (samples: Float32Array, sampleRate: number) => void;
  onLimit: () => void;
}): Promise<Recording> {
  const getUserMedia = browser.navigator?.mediaDevices?.getUserMedia?.bind(browser.navigator.mediaDevices);
  const Context = audioContextClass();
  if (Platform.OS !== "web" || getUserMedia === undefined || Context === undefined) {
    throw new Error("This app cannot reach a microphone.");
  }
  const stream = await getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  let context: AudioContextLike;
  try {
    context = new Context();
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const limit = Math.round(options.maxSeconds * context.sampleRate);
  let received = 0;
  let open = true;
  const source = context.createMediaStreamSource(stream);
  const processor = context.createScriptProcessor(4096, 1, 1);
  processor.onaudioprocess = (event) => {
    if (!open || received >= limit) return;
    const samples = new Float32Array(event.inputBuffer.getChannelData(0)).subarray(0, limit - received);
    received += samples.length;
    options.onSamples(samples, context.sampleRate);
    if (received >= limit) options.onLimit();
  };
  function release(): void {
    if (!open) return;
    open = false;
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
    } catch {
      // Already disconnected.
    }
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => undefined);
  }
  try {
    source.connect(processor);
    // A processor that leads nowhere is never called in Chromium; it writes nothing, so this plays silence.
    processor.connect(context.destination);
    // Not awaited, as in Paseo's own recorder: a resume that never settles must not hold the microphone open with no way to stop it.
    if (context.state === "suspended") void context.resume().catch(() => undefined);
  } catch (error) {
    release();
    throw error;
  }
  return { stop: release };
}
