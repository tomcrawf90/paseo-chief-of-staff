import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { defaultHome, readChiefOfStaffConfig, updateChiefOfStaffConfig } from "./config";
import { pluginDir } from "./data-dir";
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
  it("defaults to plugin-data", () => {
    expect(defaultHome()).toBe(join(paseoHome, "plugin-data", "chief-of-staff", "home"));
  });
});
