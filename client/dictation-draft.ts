/**
 * The dictation box's text and the words around it. Pure.
 */

/** The draft store's slot for one chief of staff's dictation box; `answer:` slots are the cards'. */
export function dictationKey(chiefId: string): string {
  return `dictation:${chiefId}`;
}

/** `heard` after what the box already holds, so a second take adds to the first. */
export function appendTranscript(draft: string, heard: string): string {
  const words = heard.trim();
  if (words === "") return draft;
  const before = draft.replace(/[ \t]+$/, "");
  if (before === "") return words;
  return before.endsWith("\n") ? `${before}${words}` : `${before} ${words}`;
}

/** A recording's length as the Stop button shows it: `0:07`, `2:30`. */
export function elapsedLabel(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What to say when the microphone cannot be had: the browser's error names, in words. */
export function microphoneErrorText(error: unknown): string {
  const name = error !== null && typeof error === "object" && "name" in error ? String((error as { name: unknown }).name) : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "The microphone was refused. Allow Paseo to use it (on a Mac: System Settings › Privacy & Security › Microphone), or type instead.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Type instead.";
  if (name === "NotReadableError") return "The microphone is in use by something else. Type instead.";
  return error instanceof Error && error.message !== "" ? error.message : "The microphone could not be started.";
}

/**
 * The box once `sent` has gone: what was added while it was on its way (a take
 * that landed mid-send) stays. The box cannot be edited while a message is
 * sending, so anything new was added after the text that went.
 */
export function afterSend(current: string, sent: string): string {
  if (current.startsWith(sent)) return current.slice(sent.length).trim();
  return current === sent.trim() ? "" : current;
}

/** Failed recordings waiting for Retry, by chief of staff, on `root` so they outlast a re-evaluated bundle. */
export function keptRecordings(root: object): Map<string, readonly Uint8Array[]> {
  const slot = Symbol.for("paseo.chief-of-staff.dictation-kept");
  let kept = Reflect.get(root, slot) as Map<string, readonly Uint8Array[]> | undefined;
  if (!(kept instanceof Map)) {
    kept = new Map();
    Reflect.set(root, slot, kept);
  }
  return kept;
}
