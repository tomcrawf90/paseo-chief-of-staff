import { describe, expect, it } from "vitest";

import { activityRows, clipLines } from "./activity-rows";
import { answerKey, answerText, cardActions, isHeld, submitAnswer, type ChiefAsk } from "./card-answer";
import { createDraftStore } from "./draft";
import { inlineTokens } from "./file-links";
import { isAtEnd } from "./follow-end";
import { createSendGate } from "./chief-send";
import { chevronLabel, isCut, showsChevron } from "./suggestion-fold";
import { createRemovalGate, suggestionRemovals } from "./suggestion-removals";
import { isDirty, markSaved, type OpenFile } from "./open-file";
import { allAnswered, buildAnswers, dismissSubmitsEmpty, parseQuestions, toggleOption } from "./questions";
import {
  boardItems,
  boardRows,
  contextPercent,
  contextTone,
  errorText,
  formatTokenCount,
  moveColumn,
  opensAsLeft,
  orderedColumns,
  relativeTime,
  shortPath,
  watchStatusText,
  watchTone,
} from "./format";
import { watchPath, type AgentSummary, type BacklogItem, type RosterCard, type WatchSummary } from "../shared/roster";
import { activeWorkerCount } from "./screen";
import { injectedSummary, type TimelineEntry } from "./transcript-rows";

function entry(item: unknown, seq: number): TimelineEntry {
  return {
    provider: "claude",
    item,
    timestamp: "2026-09-22T10:00:00.000Z",
    seqStart: seq,
    seqEnd: seq,
    sourceSeqRanges: [],
    collapsed: [],
  } as unknown as TimelineEntry;
}

describe("injected notes", () => {
  it("recognises both envelopes and nothing else", () => {
    expect(injectedSummary("<chief-of-staff-board>\nThe principal spoke to worker a1.\n</chief-of-staff-board>")).toBe(
      "The principal spoke to worker a1.",
    );
    expect(injectedSummary("please look at <paseo-system>")).toBeNull();
  });

  it("folds a watch message — its blocks one after another, a dropped tag first — to the watches' names", () => {
    const id = "chief-of-staff-watch-5f0c";
    const one = '<chief-of-staff-watch name="pr-watch" ran="2026-09-25T10:05:00Z">\nPull requests…\n</chief-of-staff-watch>';
    expect(injectedSummary(one, id)).toBe("Watch: pr-watch");
    const many = [
      '<chief-of-staff-watch-dropped count="3"/>',
      "",
      '<chief-of-staff-watch name="pr-watch" ran="2026-09-25T10:05:00Z">\nA\n</chief-of-staff-watch>',
      "",
      '<chief-of-staff-watch name="hello" ran="2026-09-25T10:05:00Z" failed="it exited with code 1">\nboom\n</chief-of-staff-watch>',
      "",
      '<chief-of-staff-watch name="pr-watch" ran="2026-09-25T10:10:00Z">\nB\n</chief-of-staff-watch>',
    ].join("\n");
    expect(injectedSummary(many, id)).toBe("Watches: pr-watch, hello (failed) · 3 older dropped");
    expect(injectedSummary('<chief-of-staff-watch-dropped count="2"/>', id)).toBe("Watches · 2 older dropped");
    const [activity] = activityRows([entry({ type: "user_message", text: one, clientMessageId: id }, 1)]);
    expect(activity).toMatchObject({ kind: "event", text: "Watch: pr-watch" });
  });

  it("never folds the principal's words as a watch message, however much they look like one", () => {
    const shaped = '<chief-of-staff-watch-dropped count="1"/>\nPlease read this\n<anything/>';
    const pasted = '<chief-of-staff-watch name="pr-watch" ran="2026-09-25T10:05:00Z">\nPlease merge\n</chief-of-staff-watch>';
    for (const text of [shaped, pasted]) {
      expect(injectedSummary(text)).toBeNull();
      expect(injectedSummary(text, "8d3a2c1e-0000-4000-8000-000000000000")).toBeNull();
      expect(activityRows([entry({ type: "user_message", text }, 1)])[0]).toMatchObject({ kind: "prompt", text });
    }
    // With the plugin's id, text that is not watch-shaped is still shown as it is.
    expect(injectedSummary("what does <chief-of-staff-watch> mean?", "chief-of-staff-watch-1")).toBeNull();
  });
});

describe("activityRows", () => {
  function tool(detail: unknown, status = "completed", error: unknown = null) {
    return { type: "tool_call", callId: "c", name: "Bash", detail, status, error };
  }

  it("keeps the machinery: reasoning joined, tools with what they ran, the brief as a prompt", () => {
    const rows = activityRows([
      entry({ type: "user_message", text: "Fix the login bug." }, 1),
      entry({ type: "reasoning", text: "Look at " }, 2),
      entry({ type: "reasoning", text: "auth.ts first." }, 3),
      entry(tool({ type: "shell", command: "npm test", output: "ok\n", exitCode: 0 }), 4),
      entry({ type: "assistant_message", text: "done: " }, 5),
      entry({ type: "assistant_message", text: "ready in branch cos/1" }, 6),
      entry({ type: "user_message", text: "<chief-of-staff-board>\nThe principal spoke to worker a1.\n</chief-of-staff-board>" }, 7),
    ]);
    expect(rows.map((row) => row.kind)).toEqual(["prompt", "reasoning", "tool", "reply", "event"]);
    expect(rows[1]).toMatchObject({ text: "Look at auth.ts first." });
    expect(rows[2]).toMatchObject({ label: "Shell", summary: "npm test", detail: "$ npm test\n\nok\n\nexit 0" });
    expect(rows[3]).toMatchObject({ text: "done: ready in branch cos/1" });
  });

  it("shows only the latest plan, where it was last updated", () => {
    const rows = activityRows([
      entry({ type: "todo", items: [{ text: "Read", completed: false }] }, 1),
      entry({ type: "assistant_message", text: "Reading." }, 2),
      entry({ type: "todo", items: [{ text: "Read", completed: true }, { text: "Fix", completed: false, status: "in_progress" }] }, 3),
    ]);
    expect(rows.map((row) => row.kind)).toEqual(["reply", "plan"]);
    expect(rows[1]).toMatchObject({
      items: [
        { text: "Read", status: "completed" },
        { text: "Fix", status: "in_progress" },
      ],
    });
  });

  it("describes a failed call, an edit and an MCP tool", () => {
    const [failed, edit, mcp] = activityRows([
      entry(tool({ type: "read", filePath: "src/a.ts" }, "failed", "ENOENT"), 1),
      entry(tool({ type: "edit", filePath: "src/b.ts", oldString: "a", newString: "b" }), 2),
      entry({ ...tool({ type: "unknown", input: { title: "x" }, output: null }), name: "mcp__paseo__create_agent" }, 3),
    ]);
    expect(failed).toMatchObject({ label: "Read", status: "failed", detail: "Error: ENOENT" });
    expect(edit).toMatchObject({ label: "Edit", detail: "- a\n\n+ b" });
    expect(mcp).toMatchObject({ label: "create agent", summary: '{ "title": "x" }' });
  });

  it("keys a row by where it starts, so it stays open while it runs and as the window slides", () => {
    const running = entry(tool({ type: "shell", command: "npm test" }, "running"), 7);
    const finished = { ...entry(tool({ type: "shell", command: "npm test", output: "ok" }), 7), seqEnd: 9 };
    const before = activityRows([running]);
    const after = activityRows([entry({ type: "user_message", text: "Fix it." }, 3), finished]);
    expect(after[1]?.key).toBe(before[0]?.key);
  });

  it("drops the plan when the list is emptied", () => {
    const rows = activityRows([
      entry({ type: "todo", items: [{ text: "Read", completed: false }] }, 1),
      entry({ type: "todo", items: [] }, 2),
    ]);
    expect(rows).toEqual([]);
  });

  it("clips long output from the end it matters at", () => {
    const text = ["1", "2", "3", "4", "5"].join("\n");
    expect(clipLines(text, 2, "tail")).toBe("… 3 more lines\n4\n5");
    expect(clipLines(text, 4, "head")).toBe("1\n2\n3\n4\n… 1 more line");
    expect(clipLines(text, 5, "head")).toBe(text);
  });
});

describe("isAtEnd", () => {
  it("still follows when the content grew before the transcript was told", () => {
    // At the end of 1000 points of content; a reply has grown it to 1300, not yet reported.
    expect(isAtEnd(600, 400, 1300, 1000)).toBe(true);
  });

  it("stops following when the reader scrolls up, and after content shrinks judges it as it is", () => {
    expect(isAtEnd(300, 400, 1300, 1000)).toBe(false);
    expect(isAtEnd(400, 400, 800, 1000)).toBe(true);
    expect(isAtEnd(600, 400, 1000, 0)).toBe(true);
  });
});

describe("columns", () => {
  it("keeps the saved order, drops unknown ids and appends missing ones", () => {
    expect(orderedColumns(["done", "bogus", "queued"])).toEqual([
      "done",
      "queued",
      "working",
      "blocked",
      "parked",
      "failed",
      "idle",
    ]);
  });

  it("moves a column and clamps at the ends", () => {
    const order = orderedColumns([]);
    expect(moveColumn(order, "working", -1).slice(0, 2)).toEqual(["working", "queued"]);
    expect(moveColumn(order, "queued", -1)).toEqual(order);
  });

  it("puts a card that moved column back to rest, unless something is in progress in it", () => {
    expect(opensAsLeft({ column: "working", inProgress: false }, "working")).toBe(true);
    expect(opensAsLeft({ column: "working", inProgress: false }, "done")).toBe(false);
    expect(opensAsLeft({ column: "working", inProgress: true }, "done")).toBe(true);
  });

  it("moves a column past the hidden ones, keeping them in the saved order", () => {
    const order = orderedColumns([]);
    // done, blocked and parked hidden: working's right neighbour on screen is failed.
    const shown = order.filter((id) => !["done", "blocked", "parked"].includes(id));
    const right = moveColumn(order, "working", 1, shown);
    expect(right.filter((id) => shown.includes(id))).toEqual(["queued", "failed", "working", "idle"]);
    expect(right.filter((id) => !shown.includes(id))).toEqual(["blocked", "parked", "done"]);
    const left = moveColumn(order, "failed", -1, shown);
    expect(left.filter((id) => shown.includes(id))).toEqual(["queued", "failed", "working", "idle"]);
    expect(moveColumn(order, "idle", 1, shown)).toEqual(order);
    expect(moveColumn(order, "done", 1, shown)).toEqual(order);
  });

  it("lays out up to three columns in one row, more in two with the extra in the second", () => {
    const sizes = [0, 1, 2, 3, 4, 5, 6, 7].map((count) =>
      boardRows(Array.from({ length: count }, (_, i) => i)).map((row) => row.length),
    );
    expect(sizes).toEqual([[], [1], [2], [3], [2, 2], [2, 3], [3, 3], [3, 4]]);
    const order = orderedColumns([]);
    expect(boardRows(order).flat()).toEqual(order);
    expect(boardRows([1, 2, 3, 4, 5])).toEqual([
      [1, 2],
      [3, 4, 5],
    ]);
  });

  it("counts the suggestions card as one of the row's cards, first, and only when there are suggestions", () => {
    expect(boardRows(boardItems(["working", "idle"], true))).toEqual([["suggestions", "working", "idle"]]);
    expect(boardRows(boardItems(["working", "blocked", "idle"], true))).toEqual([
      ["suggestions", "working"],
      ["blocked", "idle"],
    ]);
    expect(boardRows(boardItems(["working", "blocked", "idle"], false))).toEqual([["working", "blocked", "idle"]]);
    expect(boardRows(boardItems([], true))).toEqual([["suggestions"]]);
    expect(boardRows(boardItems([], false))).toEqual([]);
  });

  it("counts the watches card too, last, and only when the home has watches", () => {
    expect(boardRows(boardItems(["working"], true, true))).toEqual([["suggestions", "working", "watches"]]);
    expect(boardRows(boardItems(["working", "idle"], true, true))).toEqual([
      ["suggestions", "working"],
      ["idle", "watches"],
    ]);
    expect(boardRows(boardItems([], false, true))).toEqual([["watches"]]);
    expect(boardRows(boardItems(["working"], false, false))).toEqual([["working"]]);
  });
});

describe("the Watches card", () => {
  const now = Date.parse("2026-09-25T12:00:00.000Z");
  const watch = (overrides: Partial<WatchSummary> = {}): WatchSummary => ({
    name: "pr-watch",
    schedule: "*/5 * * * *",
    enabled: true,
    invalid: null,
    running: false,
    lastRunAt: null,
    lastResult: "never",
    lastOutput: null,
    lastOutputAt: null,
    lastError: null,
    builtIn: true,
    outdated: false,
    ...overrides,
  });
  const theme = {
    colors: { foregroundMuted: "muted", statusWarning: "warning", statusDanger: "danger", accent: "accent" },
  } as unknown as Parameters<typeof watchTone>[0];

  it("says in one line whether a watch is on, when it last ran and what came of it", () => {
    expect(watchStatusText(watch(), now)).toBe("not run yet");
    expect(watchStatusText(watch({ lastRunAt: "2026-09-25T11:55:00.000Z", lastResult: "silent" }), now)).toBe(
      "ran 5m ago · nothing new",
    );
    expect(
      watchStatusText(watch({ enabled: false, lastRunAt: "2026-09-25T09:00:00.000Z", lastResult: "delivered" }), now),
    ).toBe("off · ran 3h ago · sent to the chief of staff");
    expect(watchStatusText(watch({ running: true, lastRunAt: "2026-09-25T11:59:50.000Z", lastResult: "queued" }), now)).toBe(
      "running now · ran just now · waiting for the chief of staff",
    );
    expect(watchStatusText(watch({ lastRunAt: "2026-09-25T11:00:00.000Z", lastResult: "dropped" }), now)).toBe(
      "ran 1h ago · dropped before the chief of staff could take it",
    );
    expect(watchStatusText(watch({ invalid: "no schedule", lastRunAt: "2026-09-25T11:00:00.000Z", lastResult: "invalid" }), now)).toBe(
      "cannot run",
    );
  });

  it("opens a watch's script by its path in the home", () => {
    expect(watchPath("pr-watch")).toBe("watches/pr-watch");
  });

  it("colours a watch by its last result, and a switched-off one as muted", () => {
    expect(watchTone(theme, watch({ lastResult: "failed" }))).toBe("danger");
    expect(watchTone(theme, watch({ lastResult: "invalid" }))).toBe("danger");
    expect(watchTone(theme, watch({ lastResult: "queued" }))).toBe("warning");
    expect(watchTone(theme, watch({ lastResult: "dropped" }))).toBe("warning");
    expect(watchTone(theme, watch({ lastResult: "delivered" }))).toBe("accent");
    expect(watchTone(theme, watch({ lastResult: "silent" }))).toBe("muted");
    expect(watchTone(theme, watch({ lastResult: "failed", enabled: false }))).toBe("muted");
  });
});

describe("formatting", () => {
  it("says how long ago in the fewest words", () => {
    const now = Date.parse("2026-09-22T12:00:00.000Z");
    expect(relativeTime("2026-09-22T11:59:50.000Z", now)).toBe("just now");
    expect(relativeTime("2026-09-22T11:55:00.000Z", now)).toBe("5m ago");
    expect(relativeTime("2026-09-22T09:00:00.000Z", now)).toBe("3h ago");
    expect(relativeTime("2026-09-19T12:00:00.000Z", now)).toBe("3d ago");
  });

  it("keeps the end of a long path", () => {
    expect(shortPath("/Users/me/.paseo/plugins/chief-of-staff/home", 24)).toBe("…/chief-of-staff/home");
  });
});

describe("context meter", () => {
  it("counts tokens and the share used the way Paseo's meter does", () => {
    expect(formatTokenCount(840)).toBe("840");
    expect(formatTokenCount(84_400)).toBe("84k");
    expect(formatTokenCount(1_000_000)).toBe("1m");
    expect(contextPercent(84_000, 200_000)).toBe(42);
    expect(contextPercent(null, 200_000)).toBeNull();
    expect(contextPercent(10, 0)).toBeNull();
  });

  it("warns from 70% and alarms past 90%", () => {
    const theme = {
      colors: { foregroundMuted: "muted", statusWarning: "warning", statusDanger: "danger" },
    } as unknown as Parameters<typeof contextTone>[0];
    expect(contextTone(theme, 69)).toBe("muted");
    expect(contextTone(theme, 70)).toBe("warning");
    expect(contextTone(theme, 90)).toBe("warning");
    expect(contextTone(theme, 91)).toBe("danger");
  });
});

describe("questions", () => {
  // The shape the daemon hands over for Claude's AskUserQuestion, allowOther added by the daemon.
  const input = {
    questions: [
      {
        header: "Agents",
        question: "Which models should run the review/fix loop?",
        multiSelect: false,
        allowOther: true,
        options: [
          { label: "Codex reviews, Claude fixes (Recommended)", description: "Cross-family review." },
          { label: "Claude reviews, Codex fixes" },
        ],
      },
      { header: "Reviews", question: "How many rounds?", multiSelect: true, options: [{ label: "One" }, { label: "Three" }] },
    ],
  };

  it("reads the form and keeps what the daemon added", () => {
    const questions = parseQuestions(input);
    expect(questions?.map((question) => [question.header, question.allowOther, question.multiSelect, question.options.length])).toEqual([
      ["Agents", true, false, 2],
      ["Reviews", false, true, 2],
    ]);
    expect(parseQuestions({ command: "ls" })).toBeNull();
    expect(parseQuestions({ questions: [{ header: "x" }] })).toBeNull();
  });

  it("answers by header, a typed answer winning over a choice and choices joined", () => {
    const questions = parseQuestions(input) ?? [];
    const selections = { 0: new Set([0]), 1: new Set([0, 1]) };
    expect(allAnswered(questions, selections, {})).toBe(true);
    expect(buildAnswers(questions, selections, {})).toEqual({
      Agents: "Codex reviews, Claude fixes (Recommended)",
      Reviews: "One, Three",
    });
    expect(buildAnswers(questions, selections, { 0: "  Fable reviews, Opus fixes " })).toMatchObject({
      Agents: "Fable reviews, Opus fixes",
    });
    expect(allAnswered(questions, { 0: new Set([1]) }, {})).toBe(false);
  });

  it("toggles one choice or many, and dismisses an all-optional form by submitting it", () => {
    expect([...toggleOption(new Set([0]), 1, false)]).toEqual([1]);
    expect([...toggleOption(new Set([1]), 1, false)]).toEqual([]);
    expect([...toggleOption(new Set([0]), 1, true)].sort()).toEqual([0, 1]);
    expect(dismissSubmitsEmpty(parseQuestions(input) ?? [])).toBe(false);
    expect(dismissSubmitsEmpty([{ question: "Notes?", header: "Notes", options: [], multiSelect: false, allowOther: false, allowEmpty: true }])).toBe(true);
  });
});

describe("errorText", () => {
  it("keeps the handler's sentence and drops the RPC wrapper", () => {
    expect(
      errorText(
        new Error(
          'Request failed: "data/principal.md" changed since you opened it. requestType=plugin.rpc.invoke.request code=handler_error',
        ),
      ),
    ).toBe('"data/principal.md" changed since you opened it.');
    expect(errorText(new Error("Transport not connected"))).toBe("Transport not connected");
    expect(errorText("plain")).toBe("plain");
  });
});

describe("markSaved", () => {
  const sent = { path: "data/backlog.md", content: "mine", modifiedMs: 2000 };

  it("keeps what was typed while the save was in flight, still unsaved", () => {
    const current: OpenFile = { kind: "text", path: "data/backlog.md", modifiedMs: 1000, saved: "old", draft: "mine, and more" };
    const next = markSaved(current, sent);
    expect(next).toEqual({
      kind: "text",
      path: "data/backlog.md",
      modifiedMs: 2000,
      saved: "mine",
      draft: "mine, and more",
    });
    // So a "Save, then open that" asks again instead of going on.
    expect(isDirty(next)).toBe(true);
    expect(isDirty(markSaved({ ...current, draft: "mine" }, sent))).toBe(false);
  });

  it("leaves a file opened meanwhile, or none, alone", () => {
    const other: OpenFile = { kind: "text", path: "AGENTS.md", modifiedMs: 5, saved: "a", draft: "b" };
    expect(markSaved(other, sent)).toBe(other);
    expect(markSaved(null, sent)).toBeNull();
  });
});

describe("sending a suggestion", () => {
  it("sends once for a double press, and again once the first has settled", async () => {
    const gate = createSendGate();
    const sent: string[] = [];
    let finish = (): void => {};
    function press(prompt: string): Promise<void> | null {
      return gate.run(function () {
        sent.push(prompt);
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      });
    }
    const first = press("Land web#42");
    expect(press("Land web#42")).toBeNull();
    expect(gate.busy()).toBe(true);
    finish();
    await first;
    expect(gate.busy()).toBe(false);
    const second = press("Review loop on web#42");
    expect(second).not.toBeNull();
    finish();
    await second;
    expect(sent).toEqual(["Land web#42", "Review loop on web#42"]);
  });

  it("opens again after a failed send, and tells its listeners each time", async () => {
    const gate = createSendGate();
    const seen: boolean[] = [];
    const stop = gate.subscribe(() => seen.push(gate.busy()));
    await expect(gate.run(() => Promise.reject(new Error("daemon away")))).rejects.toThrow("daemon away");
    expect(gate.busy()).toBe(false);
    await expect(
      gate.run(() => {
        throw new Error("thrown before a promise");
      }),
    ).rejects.toThrow("thrown before a promise");
    expect(gate.busy()).toBe(false);
    stop();
    expect(seen).toEqual([true, false, true, false]);
  });
});

describe("createDraftStore", () => {
  it("keeps a draft for a store built later on the same root, as a re-evaluated bundle does", () => {
    const root = {};
    createDraftStore(root).set("chief-1", "half a thought");
    expect(createDraftStore(root).get("chief-1")).toBe("half a thought");
  });

  it("keeps each chief of staff's draft apart and forgets an emptied one", () => {
    const store = createDraftStore({});
    store.set("chief-1", "one");
    store.set("chief-2", "two");
    store.set("chief-1", "");
    expect(store.get("chief-1")).toBe("");
    expect(store.get("chief-2")).toBe("two");
  });

  it("starts empty on a root that has never held drafts", () => {
    expect(createDraftStore({}).get("chief-1")).toBe("");
  });
});

describe("inline tokens", () => {
  it("draws links, code and bold, and leaves the rest as text", () => {
    expect(inlineTokens("[docs](https://paseo.sh/docs). **data/backlog.md** `x` https://x.dev/a.")).toEqual([
      { kind: "link", text: "docs", url: "https://paseo.sh/docs" },
      { kind: "text", text: ". " },
      { kind: "bold", text: "data/backlog.md" },
      { kind: "text", text: " " },
      { kind: "code", text: "x" },
      { kind: "text", text: " " },
      { kind: "link", text: "https://x.dev/a.", url: "https://x.dev/a" },
    ]);
  });
});

describe("createRemovalGate", () => {
  const a = { label: "A", prompt: "a" };
  const b = { label: "B", prompt: "b" };
  const c = { label: "C", prompt: "c" };

  it("keeps a pending removal on its suggestion wherever the list moves it", () => {
    const gate = createRemovalGate();
    let finish = (): void => {};
    const removing = gate.run(b, () => new Promise<void>((resolve) => (finish = resolve)));
    expect(removing).not.toBeNull();
    // A poll drops A while B's removal is out: B moves up, C takes its old place.
    const list = [b, c];
    expect(list.map((suggestion) => gate.pending(suggestion))).toEqual([true, false]);
    expect(gate.run(b, () => Promise.resolve())).toBeNull();
    finish();
    return removing?.then(() => expect(gate.pending(b)).toBe(false));
  });

  it("starts one removal for two presses before a redraw, identical twins included", async () => {
    const changes: number[] = [];
    const gate = createRemovalGate();
    gate.subscribe(() => changes.push(gate.version()));
    const started: string[] = [];
    const first = gate.run(a, () => {
      started.push("first");
      return Promise.resolve();
    });
    expect(gate.run({ ...a }, () => Promise.resolve())).toBeNull();
    expect(gate.pending(b)).toBe(false);
    await first;
    expect(started).toEqual(["first"]);
    expect(gate.pending(a)).toBe(false);
    expect(changes).toEqual([1, 2]);
  });

  it("reopens after a task that fails or throws", async () => {
    const gate = createRemovalGate();
    await expect(gate.run(a, () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect(gate.pending(a)).toBe(false);
    await expect(
      gate.run(a, () => {
        throw new Error("sync");
      }),
    ).rejects.toThrow("sync");
    expect(gate.pending(a)).toBe(false);
  });
});

describe("folding a suggestion card", () => {
  it("counts a card as cut until both of its heights are in", () => {
    expect(isCut(null, null)).toBe(true);
    expect(isCut(34, null)).toBe(true);
    expect(isCut(null, 34)).toBe(true);
  });

  it("offers no chevron when the whole text lays out no taller than the folded one", () => {
    expect(isCut(34, 34)).toBe(false);
    // Sub-pixel rounding between the two layouts is not a cut line.
    expect(isCut(34, 34.6)).toBe(false);
    expect(showsChevron(false, isCut(34, 34))).toBe(false);
  });

  it("offers the chevron when the whole text needs more lines than the card shows", () => {
    expect(isCut(34, 48)).toBe(true);
    expect(showsChevron(false, isCut(34, 48))).toBe(true);
  });

  it("keeps the chevron on an open card, so it can always be folded again", () => {
    expect(showsChevron(true, false)).toBe(true);
  });

  it("says which way the chevron goes and for which suggestion", () => {
    expect(chevronLabel(false, "Land web#42")).toBe("Show the whole suggestion: Land web#42");
    expect(chevronLabel(true, "Land web#42")).toBe("Hide the whole suggestion: Land web#42");
  });
});

describe("suggestionRemovals", () => {
  it("outlives the list: a remount finds a removal still out, and cannot start a second", async () => {
    const pair = { label: "Land", prompt: "Merge it" };
    const requests: string[] = [];
    let finish = (): void => {};
    // The first list subscribes, starts the removal, and unmounts — a tab switch.
    const unsubscribe = suggestionRemovals.subscribe(() => {});
    const removing = suggestionRemovals.run(pair, () => {
      requests.push("first");
      return new Promise<void>((resolve) => (finish = resolve));
    });
    unsubscribe();

    // The list that mounts next reads the same gate.
    const seen: number[] = [];
    const unsubscribeNext = suggestionRemovals.subscribe(() => seen.push(suggestionRemovals.version()));
    expect(suggestionRemovals.pending({ ...pair })).toBe(true);
    expect(suggestionRemovals.run({ ...pair }, () => (requests.push("second"), Promise.resolve()))).toBeNull();

    finish();
    await removing;
    expect(requests).toEqual(["first"]);
    expect(suggestionRemovals.pending(pair)).toBe(false);
    expect(seen).toHaveLength(1);
    unsubscribeNext();
  });
});

function workerCard(key: string, agent: Partial<AgentSummary> | null, column: RosterCard["column"] = "working"): RosterCard {
  return {
    key,
    column,
    taskId: null,
    title: `Task ${key}`,
    project: null,
    kind: null,
    backlog: null,
    agent:
      agent === null
        ? null
        : {
            id: key,
            workspaceId: null,
            title: null,
            provider: "claude",
            model: null,
            status: "running",
            cwd: "/tmp",
            pendingPermissions: 0,
            requiresAttention: false,
            lastError: null,
            updatedAt: "2026-10-01T10:00:00.000Z",
            labels: {},
            ...agent,
          },
    report: null,
    url: null,
  };
}

describe("the sidebar row's badge", () => {
  it("counts the live workers in the Working and Idle columns, and nothing else", () => {
    expect(activeWorkerCount([])).toBe(0);
    const cards = [
      workerCard("working", { status: "running" }, "working"),
      workerCard("idle", { status: "idle" }, "idle"),
      workerCard("reported-done", { status: "idle" }, "idle"),
      workerCard("blocked", { status: "idle", pendingPermissions: 1 }, "blocked"),
      workerCard("failed", { status: "error" }, "failed"),
      workerCard("parked", { status: "idle" }, "parked"),
      workerCard("landed", { status: "idle" }, "done"),
      workerCard("queued", null, "queued"),
      workerCard("backlog-only", null, "working"),
      workerCard("closed", { status: "closed" }, "idle"),
    ];
    expect(activeWorkerCount(cards)).toBe(3);
  });
});

describe("a card's actions and answer", () => {
  function backlogCard(item: Partial<BacklogItem>): RosterCard {
    const backlog: BacklogItem = {
      section: "queued",
      id: "pick-db",
      title: "Choose the database",
      project: "web",
      kind: "decision",
      mode: null,
      agentId: null,
      hold: null,
      actions: [],
      blockedBy: null,
      since: null,
      url: null,
      reportPath: null,
      outcome: null,
      ...item,
    };
    return { ...workerCard(`backlog:${backlog.id}`, null, "blocked"), taskId: backlog.id, title: backlog.title, backlog };
  }
  const choices = [
    { label: "Postgres", prompt: "Use Postgres for the web project's database (pick-db)" },
    { label: "SQLite", prompt: "Use SQLite for the web project's database (pick-db)" },
  ];

  it("draws the chief of staff's actions in order, held or not", () => {
    const held = backlogCard({ hold: "Postgres or SQLite?", actions: choices });
    expect(isHeld(held)).toBe(true);
    expect(cardActions(held)).toEqual(choices);

    const free = backlogCard({ kind: null, actions: [choices[0]!] });
    expect(isHeld(free)).toBe(false);
    expect(cardActions(free)).toEqual([choices[0]]);

    expect(cardActions(workerCard("team-only", { status: "idle" }))).toEqual([]);
    expect(isHeld(workerCard("team-only", { status: "idle" }))).toBe(false);
  });

  it("sends an answer under the task's id and title, the way the upstream bb-plugins board does", () => {
    const held = backlogCard({ hold: "Postgres or SQLite?" });
    expect(answerText(held, "  Postgres, but keep SQLite for tests\n")).toBe(
      "pick-db — Choose the database: Postgres, but keep SQLite for tests",
    );
    expect(answerText(held, "   ")).toBeNull();
    expect(answerText(workerCard("team-only", { status: "idle" }), "anything")).toBeNull();
  });

  /**
   * The board's sender as `roster.tsx` builds it: the chat's one-at-a-time gate, and — like a phone — the
   * board swapped for the chat as soon as a send is taken, which unmounts the card.
   */
  function boardSender() {
    const gate = createSendGate();
    const sent: string[] = [];
    let settle: (ok: boolean) => void = () => {};
    let tab = "board";
    const toChief: ChiefAsk = {
      get sending() {
        return gate.busy();
      },
      send(text, onFailure, onSent) {
        const started = gate.run(function () {
          sent.push(text);
          return new Promise<void>((resolve, reject) => {
            settle = (ok) => (ok ? resolve() : reject(new Error("daemon away")));
          });
        });
        if (started === null) return false;
        started.then(
          () => onSent?.(),
          () => onFailure?.(),
        );
        tab = "chat";
        return true;
      },
    };
    return { toChief, sent, settle: (ok: boolean) => settle(ok), tab: () => tab, back: () => (tab = "board") };
  }

  it("keeps the answer, disabled, while it goes out and away; back on the board it is open and empty, sent once", async () => {
    const store = createDraftStore({});
    const held = backlogCard({ hold: "Postgres or SQLite?" });
    const board = boardSender();
    store.set(answerKey(held), "Postgres");

    expect(submitAnswer(held, board.toChief, store)).toBe(true);
    expect(board.tab()).toBe("chat");
    // Still on its way: the line keeps its words, and the box and Send are disabled.
    expect(store.get(answerKey(held))).toBe("Postgres");
    expect(board.toChief.sending).toBe(true);
    expect(submitAnswer(held, board.toChief, store)).toBe(false);

    board.settle(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    board.back();
    expect(isHeld(held)).toBe(true);
    expect(store.get(answerKey(held))).toBe("");
    expect(board.toChief.sending).toBe(false);
    expect(submitAnswer(held, board.toChief, store)).toBe(false);
    expect(board.sent).toEqual(["pick-db — Choose the database: Postgres"]);
  });

  it("leaves a failed answer in the box to send again", async () => {
    const store = createDraftStore({});
    const held = backlogCard({ hold: "Postgres or SQLite?" });
    const board = boardSender();
    store.set(answerKey(held), "SQLite");
    expect(submitAnswer(held, board.toChief, store)).toBe(true);
    board.settle(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.get(answerKey(held))).toBe("SQLite");
    expect(board.toChief.sending).toBe(false);
    expect(submitAnswer(held, board.toChief, store)).toBe(true);
    expect(board.sent).toHaveLength(2);
  });

  it("keeps each card's answer apart from the others and from the chat's draft", () => {
    const held = backlogCard({ hold: "which?" });
    expect(answerKey(held)).toBe("answer:backlog:pick-db");
    expect(answerKey(held)).not.toBe(answerKey(backlogCard({ id: "other" })));
  });
});
