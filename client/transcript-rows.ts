/**
 * What the timeline views share: the timeline's types, and the one line the
 * notes Paseo and the board inject into an agent's inbox fold to, rather than
 * the raw envelope. Watch (`./activity-rows`) draws a worker's timeline with
 * these.
 */
import type { usePaseo } from "@getpaseo/plugin/client";

import { isWatchMessageId } from "../shared/roster";

type PaseoApi = ReturnType<typeof usePaseo>;
export type TimelinePage = Awaited<ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["refetch"]>>;
export type TimelineEntry = TimelinePage["entries"][number];

/** Envelopes a message is wrapped in when it did not come from the principal. */
const ENVELOPES = ["paseo-system", "chief-of-staff-board"] as const;

/**
 * A watch message — `<chief-of-staff-watch name=… ran=…>` blocks one after another, a
 * `<chief-of-staff-watch-dropped count="N"/>` first when older ones were dropped — as one line naming the
 * watches: "Watch: pr-watch", "Watches: pr-watch, hello (failed) · 3 older dropped". Null for anything
 * else. Called only for a message the plugin sent as one (`isWatchMessageId`); a script cannot write a
 * tag into its own output (the runner escapes them), so every one found is the plugin's.
 */
export function watchSummary(trimmed: string): string | null {
  if (!/^<chief-of-staff-watch(-dropped)?[\s>/]/.test(trimmed)) return null;
  if (!/(<\/chief-of-staff-watch>|\/>)$/.test(trimmed)) return null;
  const blocks = [...trimmed.matchAll(/<chief-of-staff-watch name="([^"]*)"([^>]*)>/g)].map((match) => ({
    name: match[1] ?? "",
    failed: (match[2] ?? "").includes("failed="),
  }));
  const names = [...new Set(blocks.map((block) => block.name))].map((name) =>
    blocks.some((block) => block.name === name && block.failed) ? `${name} (failed)` : name,
  );
  const dropped = /<chief-of-staff-watch-dropped count="(\d+)"\/>/.exec(trimmed)?.[1];
  const head = names.length === 0 ? "Watches" : `${names.length === 1 ? "Watch" : "Watches"}: ${names.join(", ")}`;
  return dropped === undefined ? head : `${head} · ${dropped} older dropped`;
}

/**
 * The first line inside an injected note — "Agent 3f2a… (Fix login) finished." — or null for the principal's
 * own words. `clientMessageId` is the timeline item's: only a message the plugin sent as a watch message
 * is folded as one, so the principal's words stay visible even when they look like a watch note.
 */
export function injectedSummary(text: string, clientMessageId?: string): string | null {
  const trimmed = text.trim();
  if (isWatchMessageId(clientMessageId)) {
    const watch = watchSummary(trimmed);
    if (watch !== null) return watch;
  }
  for (const tag of ENVELOPES) {
    if (!trimmed.startsWith(`<${tag}>`)) continue;
    const body = trimmed.slice(tag.length + 2).replace(new RegExp(`</${tag}>\\s*$`), "");
    const first = body
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line !== "" && !line.startsWith("<"));
    return first ?? tag;
  }
  return null;
}

/** One line, at most `max` characters. */
export function clip(text: string, max = 120): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`;
}

/** MCP tools arrive as `mcp__paseo__create_agent`; the server name is noise. */
export function toolDisplayName(name: string): string {
  return name.replace(/^mcp__[^_]+__/, "").replace(/_/g, " ");
}

const COMPACTING = "Compacting context…";

/**
 * Adds a compaction's line to `rows`. A compaction arrives as two entries, one
 * as it starts and one as it ends, and the second takes the first's place, so
 * a finished compaction is one line rather than two.
 */
export function pushCompaction<Row extends { kind: string; text?: string; key: string }>(
  rows: Row[],
  key: string,
  status: "loading" | "completed",
  make: (key: string, text: string) => Row,
): void {
  const last = rows[rows.length - 1];
  if (status === "completed" && last !== undefined && last.kind === "event" && last.text === COMPACTING) {
    rows[rows.length - 1] = make(last.key, "Context compacted");
    return;
  }
  rows.push(make(key, status === "loading" ? COMPACTING : "Context compacted"));
}

/**
 * A row's key: where its entry starts in the timeline. The end moves while a
 * reply streams or a tool call runs, and a position in the page shifts once
 * the tail is full, so neither is in it — a key that changes remounts the row
 * and forgets that it was open.
 */
export function rowKey(entry: TimelineEntry): string {
  return String(entry.seqStart);
}
