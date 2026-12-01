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
 * sending, so anything new was added after the text that went. Compared
 * trimmed, as the message itself was sent and as a new take joins the box.
 */
export function afterSend(current: string, sent: string): string {
  const body = sent.trim();
  const start = current.trimStart();
  if (body !== "" && start.startsWith(body)) return start.slice(body.length).trim();
  return current;
}

export interface KeptRecording {
  get(): readonly Uint8Array[] | null;
  set(chunks: readonly Uint8Array[] | null): void;
  /** Called after every `set`, so a board on screen hears what one that has gone left behind. */
  subscribe(listener: () => void): () => void;
}

/**
 * The one failed recording waiting for Retry, on `root` so it outlasts the
 * screen and a re-evaluated bundle. One for the board, not one per chief of
 * staff, so a restart does not strand it.
 */
export function keptRecording(root: object): KeptRecording {
  const slot = Symbol.for("paseo.chief-of-staff.dictation-kept");
  let state = Reflect.get(root, slot) as { chunks: readonly Uint8Array[] | null; listeners: Set<() => void> } | undefined;
  if (state === undefined || !(state.listeners instanceof Set)) {
    state = { chunks: null, listeners: new Set() };
    Reflect.set(root, slot, state);
  }
  const shared = state;
  return {
    get: () => shared.chunks,
    set: (chunks) => {
      shared.chunks = chunks !== null && chunks.length > 0 ? chunks : null;
      shared.listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      shared.listeners.add(listener);
      return () => shared.listeners.delete(listener);
    },
  };
}
