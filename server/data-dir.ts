/**
 * Where this plugin keeps its own files: `$PASEO_HOME/plugin-data/chief-of-staff/`.
 *
 * Never `$PASEO_HOME/plugins/<id>/`: that is where Paseo installs an npm or Git
 * plugin, and `paseo plugin remove` deletes it whole. Paseo never touches
 * `plugin-data/`.
 *
 * The upstream plugin this was forked from moved its files here from
 * `plugins/<id>/` on start. This fork never stored anything there, so it has
 * no such move, and nothing here reads or writes outside its own directory.
 */
import { homedir } from "node:os";
import { join } from "node:path";

export const PLUGIN_ID = "chief-of-staff";

export function paseoHome(): string {
  return process.env.PASEO_HOME ?? join(homedir(), ".paseo");
}

export function pluginDir(): string {
  return join(paseoHome(), "plugin-data", PLUGIN_ID);
}

/** Where one of the plugin's own entries is read and written. */
export function dataPath(entry: string): string {
  return join(pluginDir(), entry);
}
