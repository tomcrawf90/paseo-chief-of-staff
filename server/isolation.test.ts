/**
 * Chief of Staff runs on the same daemon as FirstMate, the plugin it was forked from, and must never
 * read, move or write FirstMate's files. Both keep data under `$PASEO_HOME`, so this pins every path
 * this plugin derives — its data directory, the legacy directory it migrates from, its default home and
 * its config — away from FirstMate's, and checks that a start's migration and a config write leave a
 * FirstMate tree exactly as it was.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { defaultHome, migrateLegacyFiles, readChiefOfStaffConfig, resolveHome, updateChiefOfStaffConfig } from "./config";
import { PLUGIN_ID, legacyPluginDir, pluginDir } from "./data-dir";

let home = "";

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "cos-isolation-"));
  process.env.PASEO_HOME = home;
  for (const dir of [join(home, "plugins", "firstmate", "home", "data"), join(home, "plugin-data", "firstmate", "home")]) {
    await mkdir(dir, { recursive: true });
  }
  await writeFile(join(home, "plugins", "firstmate", "config.json"), '{"mateAgentId":"fm-agent"}');
  await writeFile(join(home, "plugins", "firstmate", "home", "data", "backlog.md"), "- [ ] a - A\n");
  await writeFile(join(home, "plugin-data", "firstmate", "config.json"), '{"mateAgentId":"fm-agent"}');
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    out[path] = await readFile(path, "utf8");
  }
  return out;
}

describe("isolation from FirstMate", () => {
  it("derives every path from its own id, never FirstMate's", () => {
    expect(PLUGIN_ID).toBe("chief-of-staff");
    expect(pluginDir()).toBe(join(home, "plugin-data", "chief-of-staff"));
    expect(legacyPluginDir()).toBe(join(home, "plugins", "chief-of-staff"));
    expect(defaultHome()).toBe(join(home, "plugin-data", "chief-of-staff", "home"));
  });

  it("leaves FirstMate's files alone through a start, a config read and a config write", async () => {
    const before = await tree(home);
    migrateLegacyFiles();
    const config = await readChiefOfStaffConfig();
    expect(resolveHome(config)).toBe(join(home, "plugin-data", "chief-of-staff", "home"));
    await updateChiefOfStaffConfig({ workerModeId: "auto" });
    const after = await tree(home);
    for (const [path, text] of Object.entries(before)) expect(after[path]).toBe(text);
    const added = Object.keys(after).filter((path) => !(path in before));
    expect(added.every((path) => path.startsWith(join(home, "plugin-data", "chief-of-staff")))).toBe(true);
  });
});
