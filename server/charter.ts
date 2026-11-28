/**
 * The chief of staff's charter: the `AGENTS.md` written into its home.
 *
 * The charter is a port of the upstream agent distro's operating contract (see the README's
 * Origin) — the part of that distro that is behaviour rather than plumbing. Everything it did with tmux
 * panes, treehouse worktrees, a bash watcher and status files is done with
 * Paseo's own tools, which every Paseo agent already has: `create_workspace`
 * makes the worktree, `create_agent` starts the worker in it, Paseo's finish
 * notification is the wake-up, and the worker's last line is its status.
 *
 * Its words are `templates/data/charter.md`, and the home keeps a copy the
 * principal can edit, `data/charter.md` (`charter-file.ts`). This renders
 * `AGENTS.md` from that copy — into `templates/AGENTS.md`, which heads it with
 * a note — whenever the plugin starts and whenever the chief of staff is launched,
 * so a change reaches the home on the next reload and the chief of staff at its
 * next session, or at once when it is asked to re-read the file.
 *
 * `{{name}}` placeholders are filled here; the labels come from
 * `shared/roster.ts` so the board and the charter can never disagree on them,
 * and the team's model and mode are sentences from `templates/parts/`, one
 * for a setting left open and one for a setting chosen.
 */
import { WORKER_LABELS } from "../shared/roster";
import { TEMPLATES, fill, readTemplate, withoutNotes, type TemplatePath } from "./templates";

export interface CharterValues {
  /** Absolute path of the chief of staff's home. */
  home: string;
  /** `provider/model` for workers, or empty to leave it to the chief of staff. */
  workerProvider: string;
  /** Permission mode id for workers, or empty for the provider's default. */
  workerModeId: string;
}

/** The plugin's own charter, as the home's copy starts: notes left out, placeholders unfilled. */
export async function pluginCharter(): Promise<string> {
  return withoutNotes(await readTemplate(TEMPLATES.charter));
}

/** A part from `templates/parts/`, notes left out and its own placeholders filled. */
async function part(path: TemplatePath, values: Record<string, string>): Promise<string> {
  return fill(withoutNotes(await readTemplate(path)), values);
}

/** `AGENTS.md`: `charter` — the principal's copy, or by default the plugin's — filled in and under its heading note. */
export async function renderCharter(values: CharterValues, charter?: string): Promise<string> {
  const workerProvider = values.workerProvider.trim();
  const workerModeId = values.workerModeId.trim();
  const [template, agents, workerProviderRule, workerModeRule] = await Promise.all([
    charter ?? pluginCharter(),
    readTemplate(TEMPLATES.agents),
    workerProvider === ""
      ? part(TEMPLATES.workerProviderOpen, {})
      : part(TEMPLATES.workerProviderChosen, { workerProvider }),
    workerModeId === "" ? part(TEMPLATES.workerModeOpen, {}) : part(TEMPLATES.workerModeChosen, { workerModeId }),
  ]);
  const body = fill(template, {
    home: values.home,
    roleLabel: WORKER_LABELS.role,
    workerRole: WORKER_LABELS.workerRole,
    taskLabel: WORKER_LABELS.task,
    kindLabel: WORKER_LABELS.kind,
    projectLabel: WORKER_LABELS.project,
    workerProviderRule,
    workerModeRule,
  });
  return `${fill(agents, { charter: body.trim() }).trimEnd()}\n`;
}
