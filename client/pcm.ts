/**
 * A recording's samples into what Paseo's dictation takes: 16-bit
 * little-endian mono PCM at 16 kHz, base64-encoded for the RPC. Pure, so it
 * runs the same on every renderer and in the tests.
 */

/** One buffer of all of `chunks`, in order. */
export function joinSamples(chunks: readonly Float32Array[]): Float32Array {
  let length = 0;
  for (let i = 0; i < chunks.length; i += 1) length += chunks[i]!.length;
  const joined = new Float32Array(length);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    joined.set(chunks[i]!, offset);
    offset += chunks[i]!.length;
  }
  return joined;
}

function toInt16(sample: number): number {
  const clamped = sample > 1 ? 1 : sample < -1 ? -1 : Number.isNaN(sample) ? 0 : sample;
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

/**
 * `samples` at `inputRate` as 16-bit PCM at `outputRate`. Going down (a
 * microphone's 44.1 or 48 kHz to 16 kHz), each output sample is the mean of
 * the input samples it spans, which keeps the worst of the aliasing out of
 * speech; going up, it is interpolated between its two neighbours.
 */
export function toPcm16(samples: Float32Array, inputRate: number, outputRate: number): Uint8Array {
  if (!(inputRate > 0) || !(outputRate > 0)) throw new Error(`Bad sample rates: ${inputRate} → ${outputRate}`);
  const ratio = inputRate / outputRate;
  const count = Math.floor(samples.length / ratio);
  const bytes = new Uint8Array(count * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < count; i += 1) {
    let value: number;
    if (ratio >= 1) {
      const from = Math.floor(i * ratio);
      const to = Math.max(from + 1, Math.min(samples.length, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = from; j < to; j += 1) sum += samples[j]!;
      value = sum / (to - from);
    } else {
      const at = i * ratio;
      const left = Math.floor(at);
      const right = Math.min(left + 1, samples.length - 1);
      const weight = at - left;
      value = samples[left]! * (1 - weight) + samples[right]! * weight;
    }
    view.setInt16(i * 2, toInt16(value), true);
  }
  return bytes;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Standard base64 with padding. Written out because `btoa` is a browser global and wants a string. */
export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let line = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    line +=
      ALPHABET[a >> 2]! +
      ALPHABET[((a & 3) << 4) | (b >> 4)]! +
      (i + 1 < bytes.length ? ALPHABET[((b & 15) << 2) | (c >> 6)]! : "=") +
      (i + 2 < bytes.length ? ALPHABET[c & 63]! : "=");
    // Strings built a few characters at a time are cheap; one built from millions is not.
    if (line.length >= 8192) {
      parts.push(line);
      line = "";
    }
  }
  parts.push(line);
  return parts.join("");
}
