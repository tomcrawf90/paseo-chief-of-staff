import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WORKER_LABELS } from "../shared/roster";
import { readChiefOfStaffConfig, resolveHome, updateChiefOfStaffConfig } from "./config";
import type { PaseoApi } from "./host-types";
import { adoptChief, askChief, commandText, compactChief, isAdoptable, launchChief, releaseChief, restartChief, restartNote } from "./chief";
import { prepareHome, readSuggestions } from "./home";
import { TEMPLATES, readTemplate, withoutNotes } from "./templates";

let paseoHome = "";
const previousHome = process.env.PASEO_HOME;

beforeEach(async () => {
  paseoHome = await mkdtemp(join(tmpdir(), "chief-of-staff-chief-"));
  process.env.PASEO_HOME = paseoHome;
});

afterEach(async () => {
  if (previousHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousHome;
  await rm(paseoHome, { recursive: true, force: true });
});

interface Snapshot {
  id: string;
  provider: string;
  model: string | null;
  status: string;
  currentModeId: string | null;
  thinkingOptionId?: string | null;
  archivedAt: string | null;
}

/** Just enough of Paseo for the chief of staff's lifecycle, recording what was asked of it in order. */
function fakePaseo(agents: Record<string, Snapshot>) {
  const calls: string[] = [];
  const sent: Array<{ agentId: string; text: string; options?: Record<string, unknown> | undefined }> = [];
  const created: Array<{ config: Record<string, unknown>; title?: string; labels?: Record<string, string>; prompt?: string }> = [];
  const paseo = {
    agents: {
      ref(id: string) {
        return {
          async refresh() {
            const agent = agents[id];
            if (agent === undefined) throw new Error(`Agent not found: ${id}`);
            return { agent };
          },
          async archive() {
            calls.push(`archive ${id}`);
            const agent = agents[id];
            if (agent !== undefined) agent.archivedAt = "2026-09-23T12:00:00.000Z";
          },
          async send(text: string, options?: Record<string, unknown>) {
            calls.push(`send ${id} ${text}`);
            sent.push({ agentId: id, text, options });
          },
        };
      },
    },
    workspaces: {
      // Naming the home's workspace is `home-name.test.ts`'s business; here it finds nothing to name.
      ref() {
        return { refresh: async () => null };
      },
      async open(cwd: string) {
        calls.push(`open ${cwd}`);
        return {
          id: "wks_home",
          agents: {
            async create(input: (typeof created)[number]) {
              calls.push("create");
              created.push(input);
              agents["new-chief"] = { ...oldChief, id: "new-chief", status: "idle" };
              return { id: "new-chief" };
            },
          },
        };
      },
    },
  } as unknown as PaseoApi;
  return { paseo, calls, created, sent };
}

const oldChief: Snapshot = {
  id: "old-chief",
  provider: "claude",
  model: "claude-opus-5-5",
  status: "running",
  currentModeId: "bypassPermissions",
  thinkingOptionId: "high",
  archivedAt: null,
};

describe("restartChief", () => {
  it("archives the old chief of staff before starting one set up the same way", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief", chiefProvider: "claude/claude-sonnet-5", chiefModeId: "" });
    const { paseo, calls, created } = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });

    await expect(restartChief(paseo)).resolves.toEqual({ agentId: "new-chief", workspaceId: "wks_home" });

    expect(calls[0]).toBe("archive old-chief");
    expect(calls.at(-1)).toBe("create");
    // The live agent's setup wins over the config's: it may have been changed in its own tab.
    expect(created[0]).toMatchObject({
      config: { provider: "claude/claude-opus-5-5", modeId: "bypassPermissions", thinkingOptionId: "high" },
      labels: { [WORKER_LABELS.role]: WORKER_LABELS.chiefRole },
      prompt: `${withoutNotes(await readTemplate(TEMPLATES.opening))}\n\n${await restartNote()}`,
    });
    expect(await readChiefOfStaffConfig()).toMatchObject({
      chiefAgentId: "new-chief",
      chiefProvider: "claude/claude-opus-5-5",
      chiefModeId: "bypassPermissions",
    });
  });

  it("refuses a chief of staff in the middle of a turn, and touches nothing", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const { paseo, calls } = fakePaseo({ "old-chief": { ...oldChief, status: "running" } });
    await expect(restartChief(paseo)).rejects.toThrow("in the middle of a turn");
    expect(calls).toEqual([]);
    expect((await readChiefOfStaffConfig()).chiefAgentId).toBe("old-chief");
  });

  it("says so when there is no chief of staff to restart", async () => {
    const { paseo, calls } = fakePaseo({});
    await expect(restartChief(paseo)).rejects.toThrow("There is no chief of staff yet");
    expect(calls).toEqual([]);
  });
});

describe("changing the chief of staff", () => {
  const other: Snapshot = { ...oldChief, id: "other", status: "idle" };

  it("refuses an adoption that lands while a launch is starting a chief of staff", async () => {
    const { paseo, created } = fakePaseo({ other: { ...other } });
    const results = await Promise.allSettled([
      launchChief(paseo, { provider: "claude/claude-sonnet-5", modeId: "" }),
      adoptChief(paseo, "other"),
    ]);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(String((results[1] as PromiseRejectedResult).reason)).toMatch(/already a chief of staff/);
    expect(created).toHaveLength(1);
    expect((await readChiefOfStaffConfig()).chiefAgentId).toBe("new-chief");
  });

  it("applies a release that lands during a restart after it, not before", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const { paseo } = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });
    await Promise.all([restartChief(paseo), releaseChief()]);
    expect((await readChiefOfStaffConfig()).chiefAgentId).toBe("");
  });

  it("adopts an agent when the configured chief of staff is gone", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const { paseo } = fakePaseo({ other: { ...other } });
    await expect(adoptChief(paseo, "other")).resolves.toMatchObject({ chiefAgentId: "other" });
  });
});

/** Writes the principal's own `data/opening.md` into the home the next launch uses. */
async function writeOpening(markdown: string): Promise<void> {
  const data = join(resolveHome(await readChiefOfStaffConfig()), "data");
  await mkdir(data, { recursive: true });
  await writeFile(join(data, "opening.md"), markdown, "utf8");
}

describe("the opening", () => {
  it("launches with the principal's opening, leaving out its notes", async () => {
    await writeOpening("<!-- A note to myself. -->\n\nHello, chief of staff. Read AGENTS.md and take stock.\n");
    const { paseo, created } = fakePaseo({});
    await launchChief(paseo, { provider: "claude/claude-sonnet-5", modeId: "" });
    expect(created[0]?.prompt).toBe("Hello, chief of staff. Read AGENTS.md and take stock.");
  });

  it("restarts with the principal's opening and then the note about the chief of staff before", async () => {
    await writeOpening("Olá, imediato. Leia o AGENTS.md e assuma o leme.");
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const { paseo, created } = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });
    await restartChief(paseo);
    expect(created[0]?.prompt).toBe(`Olá, imediato. Leia o AGENTS.md e assuma o leme.\n\n${await restartNote()}`);
  });
});

describe("commandText", () => {
  it("words Status and Recap as plain requests, with what followed the command", async () => {
    expect(await commandText("status", "")).toBe("Status, please.");
    expect(await commandText("status", " file include PRs ")).toBe("Status, please — file include PRs.");
    expect(await commandText("recap", "  ")).toBe("Recap, please.");
    expect(await commandText("recap", "and the deploy?")).toBe("Recap, please — and the deploy?.");
  });
});

describe("compactChief", () => {
  it("sends /compact to an idle chief of staff and refuses one mid-turn", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const idle = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });
    await expect(compactChief(idle.paseo)).resolves.toBe("old-chief");
    expect(idle.calls).toEqual(["send old-chief /compact"]);

    const busy = fakePaseo({ "old-chief": { ...oldChief, status: "running" } });
    await expect(compactChief(busy.paseo)).rejects.toThrow("in the middle of a turn");
    expect(busy.calls).toEqual([]);
  });
});

describe("askChief", () => {
  it("sends the words, without interrupting", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const { paseo, sent } = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });
    await expect(askChief(paseo, { text: "  fix the login  " })).resolves.toBe("old-chief");
    expect(sent).toEqual([{ agentId: "old-chief", text: "fix the login", options: { activeTurnBehavior: "steer" } }]);
  });

  it("leaves a pressed suggestion on the list and out of the dismissed ones", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "old-chief" });
    const config = await readChiefOfStaffConfig();
    const home = resolveHome(config);
    await prepareHome(home, config);
    await writeFile(join(home, TEMPLATES.suggestions), "- Land :: Merge it\n");
    const dismissed = await readFile(join(home, TEMPLATES.suggestionsDismissed), "utf8");

    // A suggestion's press sends its prompt as the principal's message.
    const { paseo, sent } = fakePaseo({ "old-chief": { ...oldChief, status: "idle" } });
    await askChief(paseo, { text: "Merge it" });

    expect(sent.map((message) => message.text)).toEqual(["Merge it"]);
    expect(await readSuggestions(home)).toEqual([{ label: "Land", prompt: "Merge it" }]);
    expect(await readFile(join(home, TEMPLATES.suggestionsDismissed), "utf8")).toBe(dismissed);
  });

  it("sends nothing when there is no chief of staff to send to", async () => {
    const { paseo, sent } = fakePaseo({});
    await expect(askChief(paseo, { text: "hi" })).rejects.toThrow();
    expect(sent).toEqual([]);
  });
});

describe("isAdoptable", () => {
  it("offers a plain agent or a released chief of staff, never a worker or another plugin's agent", () => {
    expect(isAdoptable({})).toBe(true);
    expect(isAdoptable({ "chief-of-staff.role": "chief-of-staff" })).toBe(true);
    expect(isAdoptable({ "chief-of-staff.role": "worker" })).toBe(false);
    expect(isAdoptable({ "other-plugin.role": "coordinator" })).toBe(false);
    expect(isAdoptable({ "paseo.parent-agent-id": "a1" })).toBe(true);
  });
});
