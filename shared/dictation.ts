/**
 * Dictation to the chief of staff, through Paseo's own speech-to-text.
 *
 * The app records (`client/dictation.tsx`, on the web renderer) and streams
 * the audio here a second at a time while the principal speaks; the daemon
 * transcribes it with whatever Settings › Voice says dictation uses: Paseo's
 * local model by default, OpenAI only if the principal chose it there. The
 * plugin adds no speech service of its own.
 *
 * Streamed, not sent whole at the end, because the daemon gives a plugin RPC
 * 30 seconds: Paseo transcribes as the audio arrives, so Stop waits only for
 * the last few seconds whatever the length of the recording.
 */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** What Paseo's dictation takes: raw 16-bit little-endian mono PCM. */
export const DICTATION_SAMPLE_RATE = 16_000;
export const DICTATION_FORMAT = `audio/pcm;rate=${DICTATION_SAMPLE_RATE};bits=16`;

/** A recording stops itself here: a message, not a meeting. */
export const MAX_DICTATION_SECONDS = 180;

/** Base64 of one second of audio is 42,668 characters; a chunk may be a little longer. */
const MAX_CHUNK_BASE64 = 64 * 1024;

const DictationId = z.string().min(1).max(200);

/** Opens a stream; the daemon has accepted it once this answers. */
export const startDictation = defineRpc({
  name: "chief-of-staff.dictation.start",
  input: z.object({}),
  output: z.object({ dictationId: DictationId }),
});

/** One chunk of the recording, numbered from 0, as base64 of `DICTATION_FORMAT` audio. */
export const sendDictationChunk = defineRpc({
  name: "chief-of-staff.dictation.chunk",
  input: z.object({ dictationId: DictationId, seq: z.number().int().nonnegative(), audio: z.string().min(1).max(MAX_CHUNK_BASE64) }),
  output: z.object({}),
});

/** Ends the stream after chunk `finalSeq` and answers with the whole transcript, trimmed; empty when no speech was heard. */
export const finishDictation = defineRpc({
  name: "chief-of-staff.dictation.finish",
  input: z.object({ dictationId: DictationId, finalSeq: z.number().int().nonnegative() }),
  output: z.object({ text: z.string() }),
});

/** Drops a stream and everything heard on it. */
export const cancelDictation = defineRpc({
  name: "chief-of-staff.dictation.cancel",
  input: z.object({ dictationId: DictationId }),
  output: z.object({}),
});
