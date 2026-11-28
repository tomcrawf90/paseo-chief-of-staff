import * as fs from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultHome, migrateLegacyFiles, readChiefOfStaffConfig, resolveHome, updateChiefOfStaffConfig } from "./config";
import { legacyPluginDir, pluginDir } from "./data-dir";
import { ChiefOfStaffConfigSchema, writeConfig } from "../shared/roster";

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});

let paseoHome = "";
const previousHome = process.env.PASEO_HOME;

beforeEach(async () => {
  paseoHome = await mkdtemp(join(tmpdir(), "chief-of-staff-config-"));
  process.env.PASEO_HOME = paseoHome;
});

afterEach(async () => {
  if (previousHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousHome;
  await rm(paseoHome, { recursive: true, force: true });
});

describe("the config.write contract", () => {
  it("carries only the fields a save names, so the rest keep their saved values", async () => {
    expect(writeConfig.input.parse({ workerProvider: "codex/gpt-5.5" })).toEqual({ workerProvider: "codex/gpt-5.5" });
    // Every field of the config can be written, and nothing else.
    expect(Object.keys(writeConfig.input.shape).sort()).toEqual(Object.keys(ChiefOfStaffConfigSchema.shape).sort());

    await updateChiefOfStaffConfig({ chiefAgentId: "chief-1", disabledWatches: ["pr-watch"] });
    const saved = await updateChiefOfStaffConfig(writeConfig.input.parse({ workerProvider: "codex/gpt-5.5" }));
    expect(saved).toMatchObject({ chiefAgentId: "chief-1", disabledWatches: ["pr-watch"], workerProvider: "codex/gpt-5.5" });
  });
});

describe("updateChiefOfStaffConfig", () => {
  it("keeps every field when updates overlap, and leaves no temporary file behind", async () => {
    // A launch recording its chief of staff while a settings save lands.
    await Promise.all([
      updateChiefOfStaffConfig({ chiefAgentId: "chief" }),
      updateChiefOfStaffConfig({ chiefProvider: "claude/claude-sonnet-5" }),
      updateChiefOfStaffConfig({ chiefModeId: "plan" }),
    ]);
    expect(await readChiefOfStaffConfig()).toMatchObject({
      chiefAgentId: "chief",
      chiefProvider: "claude/claude-sonnet-5",
      chiefModeId: "plan",
    });
    expect(await readdir(pluginDir())).toEqual(["config.json"]);
  });

  it("still applies an update queued behind one that failed", async () => {
    await updateChiefOfStaffConfig({ chiefAgentId: "chief" });
    const results = await Promise.allSettled([
      updateChiefOfStaffConfig({ home: "/somewhere/else" }),
      updateChiefOfStaffConfig({ chiefProvider: "codex/gpt-5" }),
    ]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
    expect(await readChiefOfStaffConfig()).toMatchObject({ chiefAgentId: "chief", chiefProvider: "codex/gpt-5" });
  });
});

describe("the chief of staff's home", () => {
  async function legacyConfig(config: Record<string, string>): Promise<void> {
    await mkdir(legacyPluginDir(), { recursive: true });
    await writeFile(join(legacyPluginDir(), "config.json"), JSON.stringify(config), "utf8");
  }

  async function legacyHome(...files: string[]): Promise<string> {
    const home = join(legacyPluginDir(), "home");
    await mkdir(join(home, "data"), { recursive: true });
    await writeFile(join(home, "AGENTS.md"), "charter", "utf8");
    await Promise.all(
      files.map(async (file) => {
        await mkdir(join(home, file, ".."), { recursive: true });
        await writeFile(join(home, file), "x", "utf8");
      }),
    );
    return home;
  }

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to plugin-data when there is nothing to migrate", () => {
    migrateLegacyFiles();
    expect(defaultHome()).toBe(join(paseoHome, "plugin-data", "chief-of-staff", "home"));
  });

  it("moves the config and a home no chief of staff is running in", async () => {
    await legacyConfig({ chiefProvider: "claude/claude-sonnet-5" });
    await legacyHome("data/backlog.md");

    migrateLegacyFiles();

    expect(await readChiefOfStaffConfig()).toMatchObject({ chiefProvider: "claude/claude-sonnet-5" });
    expect(resolveHome(await readChiefOfStaffConfig())).toBe(join(pluginDir(), "home"));
    expect(await readFile(join(pluginDir(), "home", "data", "backlog.md"), "utf8")).toBe("x");
    expect(await readdir(legacyPluginDir())).toEqual([]);
  });

  it("leaves the home where it is while a chief of staff is running in it, and keeps using it", async () => {
    await legacyConfig({ chiefAgentId: "chief" });
    const home = await legacyHome();

    migrateLegacyFiles();

    expect(await readChiefOfStaffConfig()).toMatchObject({ chiefAgentId: "chief" });
    expect(resolveHome(await readChiefOfStaffConfig())).toBe(home);
    expect(await readFile(join(home, "AGENTS.md"), "utf8")).toBe("charter");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("a chief of staff is running in it"));

    // Released: the next start carries it over.
    await updateChiefOfStaffConfig({ chiefAgentId: "" });
    migrateLegacyFiles();
    expect(resolveHome(await readChiefOfStaffConfig())).toBe(join(pluginDir(), "home"));
    expect(await readFile(join(pluginDir(), "home", "AGENTS.md"), "utf8")).toBe("charter");
  });

  it("leaves a home holding clones where it is, since Paseo knows them by path", async () => {
    const home = await legacyHome("projects/shop/README.md");

    migrateLegacyFiles();

    expect(defaultHome()).toBe(home);
    expect(await readFile(join(home, "projects", "shop", "README.md"), "utf8")).toBe("x");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("shop"));
  });

  it("leaves a configured home alone, and still moves the old default one out", async () => {
    await legacyConfig({ home: "/Users/principal/chief-of-staff", chiefAgentId: "chief" });
    await legacyHome();

    migrateLegacyFiles();

    expect(resolveHome(await readChiefOfStaffConfig())).toBe("/Users/principal/chief-of-staff");
    expect(await readFile(join(pluginDir(), "home", "AGENTS.md"), "utf8")).toBe("charter");
  });

  it("leaves a home the settings name by its legacy path where it is, chief of staff and all", async () => {
    const home = join(legacyPluginDir(), "home");
    await legacyConfig({ home, chiefAgentId: "chief" });
    await legacyHome();

    migrateLegacyFiles();

    expect(resolveHome(await readChiefOfStaffConfig())).toBe(home);
    expect(await readFile(join(home, "AGENTS.md"), "utf8")).toBe("charter");
    expect(fs.existsSync(join(pluginDir(), "home"))).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("the settings name it"));
  });

  it("keeps using a home whose move failed where it is, and moves it on the next start", async () => {
    await legacyConfig({ chiefProvider: "claude/claude-sonnet-5" });
    const home = await legacyHome();
    vi.mocked(fs.renameSync).mockImplementationOnce(() => {
      throw Object.assign(new Error("permission denied"), { code: "EACCES" });
    });

    migrateLegacyFiles();

    expect(await readChiefOfStaffConfig()).toMatchObject({ chiefProvider: "claude/claude-sonnet-5" });
    expect(resolveHome(await readChiefOfStaffConfig())).toBe(home);

    migrateLegacyFiles();
    expect(resolveHome(await readChiefOfStaffConfig())).toBe(join(pluginDir(), "home"));
    expect(await readFile(join(pluginDir(), "home", "AGENTS.md"), "utf8")).toBe("charter");
  });

  it("prefers a home already in plugin-data, and leaves the old one untouched", async () => {
    const old = await legacyHome();
    await mkdir(join(pluginDir(), "home"), { recursive: true });

    migrateLegacyFiles();

    expect(defaultHome()).toBe(join(pluginDir(), "home"));
    expect(await readFile(join(old, "AGENTS.md"), "utf8")).toBe("charter");
  });
});
