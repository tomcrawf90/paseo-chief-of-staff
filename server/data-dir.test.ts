import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { dataPath, pluginDir, PLUGIN_ID } from "./data-dir";

let paseoHome = "";
const previousHome = process.env.PASEO_HOME;

beforeEach(async () => {
  paseoHome = await mkdtemp(join(tmpdir(), `${PLUGIN_ID}-data-dir-`));
  process.env.PASEO_HOME = paseoHome;
});

afterEach(async () => {
  if (previousHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousHome;
  await rm(paseoHome, { recursive: true, force: true });
});

describe("the data directory", () => {
  it("is under plugin-data, not under Paseo's install root", () => {
    expect(pluginDir()).toBe(join(paseoHome, "plugin-data", PLUGIN_ID));
    expect(dataPath("config.json")).toBe(join(pluginDir(), "config.json"));
  });
});
