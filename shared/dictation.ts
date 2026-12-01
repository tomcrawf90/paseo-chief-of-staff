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
 * 30 seconds: Paseo transcribes as the audio arrives (in segments of about 15
 * seconds), so Stop waits for the last segment rather than the whole
 * recording; and no call here waits on Paseo for longer than an RPC may.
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

/**
 * Why a dictation stopped, in the daemon's words where it gave any. `retryable` is false only when
 * sending the same audio again cannot help ("Dictation is off…"); a timeout or a dropped stream can.
 */
const Failure = { error: z.string(), retryable: z.boolean() };

/**
 * Opens a stream and answers at once; chunks sent before the daemon has accepted it wait on the
 * server. Paseo's speech worker can take half a minute to wake, longer than an RPC may wait.
 */
export const startDictation = defineRpc({
  name: "chief-of-staff.dictation.start",
  input: z.object({}),
  output: z.object({ dictationId: DictationId }),
});

/** One chunk of the recording, numbered from 0, as base64 of `DICTATION_FORMAT` audio. */
export const sendDictationChunk = defineRpc({
  name: "chief-of-staff.dictation.chunk",
  input: z.object({ dictationId: DictationId, seq: z.number().int().nonnegative(), audio: z.string().min(1).max(MAX_CHUNK_BASE64) }),
  output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), ...Failure })]),
});

/**
 * Ends the stream after chunk `finalSeq`, and answers with the transcript (trimmed; empty when no
 * speech was heard), or `pending` when it is not in yet. Asking again only waits again: the end is
 * sent once. Each answer comes inside an RPC's 30 seconds, however long Paseo needs.
 */
export const finishDictation = defineRpc({
  name: "chief-of-staff.dictation.finish",
  input: z.object({ dictationId: DictationId, finalSeq: z.number().int().nonnegative() }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("done"), text: z.string() }),
    z.object({ status: z.literal("pending") }),
    z.object({ status: z.literal("failed"), ...Failure }),
  ]),
});

/** Drops a stream and everything heard on it. */
export const cancelDictation = defineRpc({
  name: "chief-of-staff.dictation.cancel",
  input: z.object({ dictationId: DictationId }),
  output: z.object({}),
});
