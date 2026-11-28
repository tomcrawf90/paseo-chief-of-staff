/**
 * What a worker says about itself.
 *
 * Every worker brief ends with the same instruction: finish every turn with
 * one status line, `<state>: <one short line>`, as the last line of the last
 * message. That line is the whole protocol between a worker and everything
 * that watches it — the board files the card under it, and the hooks decide
 * from it whether the chief of staff has to be woken.
 *
 * A turn that ends without one is not an error: the card falls back to what
 * Paseo knows (running, idle, waiting on a permission), and the chief of staff is
 * told the worker stopped without saying why.
 */
import type { WorkerState } from "../shared/roster";

export interface WorkerReport {
  state: WorkerState;
  /** The words after the colon, trimmed. */
  text: string;
}

const STATES: ReadonlyArray<WorkerState> = [
  "working",
  "needs-decision",
  "blocked",
  "paused",
  "done",
  "failed",
  "resolved",
];

/**
 * `done: PR https://…`, and the spellings an agent drifts into: a bullet or
 * bold in front, `status:` before the state, a `[key=…]` tag before the colon.
 */
const STATUS_LINE =
  /^\s*(?:[-*>]\s*)?(?:\*\*|__)?(?:status\s*[:=]\s*)?(working|needs[-_ ]decision|blocked|paused|done|failed|resolved)(?:\*\*|__)?\s*(?:\[[^\]]*\]\s*)?:\s*(.*?)\s*(?:\*\*|__)?\s*$/i;

function normalizeState(raw: string): WorkerState | null {
  const state = raw.toLowerCase().replace(/[_ ]/g, "-");
  return STATES.find((candidate) => candidate === state) ?? null;
}

/**
 * The status line in a worker's last message: the last line that matches,
 * searched from the end, within the final few non-empty lines. A status word
 * earlier in the message is prose ("the build is done: …"), not a report.
 */
export function parseWorkerReport(message: string | null | undefined, window = 4): WorkerReport | null {
  if (message === null || message === undefined) return null;
  const lines = message
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^```/.test(line));
  for (const line of lines.slice(-window).reverse()) {
    const match = STATUS_LINE.exec(line);
    if (match === null) continue;
    const state = normalizeState(match[1] ?? "");
    if (state === null) continue;
    return { state, text: (match[2] ?? "").trim() };
  }
  return null;
}

/** The first `https://` URL in a report — a pull request, when the state is `done`. */
export function reportUrl(text: string): string | null {
  return /https?:\/\/[^\s()<>]+/.exec(text)?.[0]?.replace(/[.,;]+$/, "") ?? null;
}
