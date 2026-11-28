import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { WORKER_LABELS, ChiefOfStaffConfigSchema } from "../shared/roster";
import { parseBacklog } from "./backlog";
import { renderCharter } from "./charter";
import { isHomeReady, parseProjects, prepareHome, readBacklog, readOpening } from "./home";
import { TEMPLATES, readTemplate, withoutNotes } from "./templates";

const HOME_ICON_FILE = TEMPLATES.icon;
const defaultOpening = async () => withoutNotes(await readTemplate(TEMPLATES.opening));

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempHome(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "chief-of-staff-home-"));
  tempDirs.push(dir);
  return dir;
}

describe("prepareHome", () => {
  it("writes the charter and every record, and a relaunch rewrites only the charter", async () => {
    const home = await tempHome();
    expect(await isHomeReady(home)).toBe(false);

    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    expect(await isHomeReady(home)).toBe(true);
    expect(await readBacklog(home)).toEqual([]);

    await writeFile(join(home, "data", "principal.md"), "- Always use pnpm.\n", "utf8");
    await writeFile(join(home, "AGENTS.md"), "stale", "utf8");
    await prepareHome(home, ChiefOfStaffConfigSchema.parse({ workerProvider: "codex/gpt-5.5" }));

    expect(await readFile(join(home, "data", "principal.md"), "utf8")).toBe("- Always use pnpm.\n");
    const charter = await readFile(join(home, "AGENTS.md"), "utf8");
    expect(charter).toContain("`codex/gpt-5.5`");
    expect(charter).toContain(home);
  });

  it("puts an icon where Paseo looks for one, and keeps one the principal replaced it with", async () => {
    const home = await tempHome();
    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    const icon = await readFile(join(home, HOME_ICON_FILE), "utf8");
    // What Paseo takes from a project's folder: 32 KB at most, square — an SVG is taken as square.
    expect(Buffer.byteLength(icon)).toBeLessThan(32 * 1024);
    expect(icon).toContain('viewBox="0 0 128 128"');

    await writeFile(join(home, HOME_ICON_FILE), "<svg/>", "utf8");
    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    expect(await readFile(join(home, HOME_ICON_FILE), "utf8")).toBe("<svg/>");
  });
});

describe("readOpening", () => {
  it("starts as the plugin's own opening, and keeps the principal's once written", async () => {
    const home = await tempHome();
    expect(await readOpening(home)).toBe(await defaultOpening());

    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    const written = await readFile(join(home, "data", "opening.md"), "utf8");
    expect(written).toMatch(/^<!--/);
    expect(await readOpening(home)).toBe(await defaultOpening());

    await writeFile(join(home, "data", "opening.md"), "Hello!\n<!-- in Portuguese next time -->\nTake stock.\n", "utf8");
    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    expect(await readOpening(home)).toBe("Hello!\n\nTake stock.");
  });

  it("falls back to the plugin's own opening when the file says nothing but notes", async () => {
    const home = await tempHome();
    await prepareHome(home, ChiefOfStaffConfigSchema.parse({}));
    await writeFile(join(home, "data", "opening.md"), "<!-- nothing to say -->\n\n", "utf8");
    expect(await readOpening(home)).toBe(await defaultOpening());
  });
});

describe("renderCharter", () => {
  it("fills every placeholder and names the labels the board reads", async () => {
    for (const workerProvider of ["", "claude/sonnet"]) {
      const charter = await renderCharter({ home: "/h", workerProvider, workerModeId: workerProvider === "" ? "" : "acceptEdits" });
      expect(charter).not.toMatch(/\{\{[a-zA-Z]+\}\}/);
      for (const key of [WORKER_LABELS.role, WORKER_LABELS.task, WORKER_LABELS.kind, WORKER_LABELS.project]) {
        expect(charter).toContain(key);
      }
      expect(charter).toContain(`"${WORKER_LABELS.role}": "${WORKER_LABELS.workerRole}"`);
      // It is told where the principal's world lives, and how to look the team up past list_agents' window.
      expect(charter).toContain("paseo project ls --json");
      expect(charter).toContain(`paseo ls -g --label ${WORKER_LABELS.role}=${WORKER_LABELS.workerRole} --json`);
    }
  });

  it("gives every hold the principal's likely answers as actions, and its examples parse", async () => {
    const charter = await renderCharter({ home: "/h", workerProvider: "", workerModeId: "" });
    const rule = charter.indexOf("**Every `(hold: …)` carries `(actions: …)`**");
    expect(rule).toBeGreaterThan(-1);
    const text = charter.slice(rule, charter.indexOf("**Suggestions**", rule));
    for (const words of [
      "stands alone",
      "full `https://` URLs",
      "Most likely first, about four at most",
      "rewrite them when the next steps change",
      "drop them when the hold comes off",
    ]) {
      expect(text).toContain(words);
    }
    // The escapes it teaches are the parser's.
    expect(text).toContain("`\\|` for a pipe");
    expect(text).toContain("`\\(` or `\\)` for a lone parenthesis");
    // What the Answer box sends (`answerText` in client/card-answer.ts), as the charter quotes it.
    expect(text).toContain("`<id> — <title>: <their words>`");

    const examples = /```\n([\s\S]*?)```/.exec(text)?.[1]?.trim().split("\n") ?? [];
    expect(examples).toHaveLength(2);
    const items = parseBacklog(`## Queued\n${examples.map((line, index) => `- [ ] t${index} - Title ${line}`).join("\n")}`);
    expect(items.map((item) => item.actions.map((action) => action.label))).toEqual([
      ["Merge", "Hold"],
      ["Postgres", "SQLite"],
    ]);
    expect(items[0]?.actions[0]?.prompt).toBe("Merge https://github.com/you/web/pull/42");
    expect(items[1]?.actions[0]?.prompt).toBe("Use Postgres for the web project's database (pick-db)");
    expect(items.map((item) => [item.title, item.url])).toEqual([
      ["Title", null],
      ["Title", null],
    ]);
  });

  it("puts (actions: …) beside the hold in the backlog line format", async () => {
    const charter = await renderCharter({ home: "/h", workerProvider: "", workerModeId: "" });
    expect(charter).toContain("(hold: <what you need>) (actions: <label> => <prompt> | …)");
    expect(charter).toContain("(kind: decision) (hold: <the options, in a few words>) (actions: <label> => <prompt> | …)");
  });
});

describe("parseProjects", () => {
  it("reads the registry lines and skips the prose around them", () => {
    const projects = parseProjects(`# Projects

One line per project: \`- <name> [<mode> +yolo] - <path or clone URL> - <description>\`.

- web [direct-PR +yolo] - /Users/me/code/web - The storefront
- api [local-only] - /Users/me/code/api
- docs - https://github.com/me/docs - Written by hand
- site - ~/src/site - see [the docs](https://x) [WIP]
- One line of prose that is not a project.
`);
    expect(projects).toEqual([
      { name: "web", mode: "direct-PR", yolo: true, location: "/Users/me/code/web", description: "The storefront" },
      { name: "api", mode: "local-only", yolo: false, location: "/Users/me/code/api", description: null },
      { name: "docs", mode: null, yolo: false, location: "https://github.com/me/docs", description: "Written by hand" },
      { name: "site", mode: null, yolo: false, location: "~/src/site", description: "see [the docs](https://x) [WIP]" },
    ]);
  });
});
