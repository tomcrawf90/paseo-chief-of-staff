/**
 * Every crossing between the board and the daemon, and the vocabulary both
 * sides — and the chief of staff's charter — share.
 *
 * The plugin never dispatches a worker itself. The chief of staff does, with
 * Paseo's own tools; the plugin sets up its home, starts it, carries the
 * principal's words to it, and draws what it and its team are doing.
 */
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";


/**
 * The labels a worker is created with. The charter tells the chief of staff to
 * set them, and the board finds the team by them, so both read this one
 * object rather than spelling the keys twice.
 */
export const WORKER_LABELS = {
  role: "chief-of-staff.role",
  workerRole: "worker",
  chiefRole: "chief-of-staff",
  task: "chief-of-staff.task",
  kind: "chief-of-staff.kind",
  project: "chief-of-staff.project",
} as const;

/** The words a worker ends every turn with: `<state>: <one short line>`. */
export const WorkerStateSchema = z.enum([
  "working",
  "needs-decision",
  "blocked",
  "paused",
  "done",
  "failed",
  "resolved",
]);
export type WorkerState = z.infer<typeof WorkerStateSchema>;

export const COLUMN_IDS = ["queued", "working", "blocked", "parked", "done", "failed", "idle"] as const;
export const ColumnIdSchema = z.enum(COLUMN_IDS);
export type ColumnId = z.infer<typeof ColumnIdSchema>;

export const AgentStatusSchema = z.enum(["initializing", "idle", "running", "error", "closed"]);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

/** What the board needs of one Paseo agent — the chief of staff or a worker. */
export const AgentSummarySchema = z.object({
  id: z.string(),
  workspaceId: z.string().nullable(),
  title: z.string().nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  status: AgentStatusSchema,
  cwd: z.string(),
  pendingPermissions: z.number().int(),
  requiresAttention: z.boolean(),
  lastError: z.string().nullable(),
  updatedAt: z.string(),
  labels: z.record(z.string(), z.string()),
});
export type AgentSummary = z.infer<typeof AgentSummarySchema>;

export const WorkerReportSchema = z.object({
  state: WorkerStateSchema,
  text: z.string(),
});
export type WorkerReportSummary = z.infer<typeof WorkerReportSchema>;

export const BacklogSectionSchema = z.enum(["in-flight", "queued", "done"]);
export type BacklogSection = z.infer<typeof BacklogSectionSchema>;

/**
 * One of the principal's likely answers to a held item, written by the chief
 * of staff on its backlog line as `(actions: <label> => <prompt> | …)`: the card
 * draws the label as a button that sends the prompt.
 */
export const CardActionSchema = z.object({
  label: z.string(),
  prompt: z.string(),
});
export type CardAction = z.infer<typeof CardActionSchema>;

export const BacklogItemSchema = z.object({
  section: BacklogSectionSchema,
  id: z.string(),
  title: z.string(),
  project: z.string().nullable(),
  kind: z.string().nullable(),
  mode: z.string().nullable(),
  agentId: z.string().nullable(),
  hold: z.string().nullable(),
  actions: z.array(CardActionSchema),
  blockedBy: z.string().nullable(),
  since: z.string().nullable(),
  url: z.string().nullable(),
  reportPath: z.string().nullable(),
  outcome: z.string().nullable(),
});
export type BacklogItem = z.infer<typeof BacklogItemSchema>;

/**
 * One card on the board: a backlog item, a worker, or — the usual case once
 * work is under way — both, joined by task id.
 */
export const RosterCardSchema = z.object({
  key: z.string(),
  column: ColumnIdSchema,
  taskId: z.string().nullable(),
  title: z.string(),
  project: z.string().nullable(),
  kind: z.string().nullable(),
  backlog: BacklogItemSchema.nullable(),
  agent: AgentSummarySchema.nullable(),
  /** The status line the worker ended its last turn with. */
  report: WorkerReportSchema.nullable(),
  /** A pull request, from the report or the backlog line. */
  url: z.string().nullable(),
});
export type RosterCard = z.infer<typeof RosterCardSchema>;

export const ProjectSchema = z.object({
  name: z.string(),
  mode: z.string().nullable(),
  yolo: z.boolean(),
  location: z.string().nullable(),
  description: z.string().nullable(),
});
export type Project = z.infer<typeof ProjectSchema>;

/**
 * A next step the chief of staff suggests, from `data/suggestions.md`: a button's
 * label and the words pressing it sends.
 */
export const SuggestionSchema = z.object({
  label: z.string(),
  prompt: z.string(),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

/**
 * How a watch message is told from the principal's words in a timeline: the plugin sends it with a
 * `messageId` starting with this, which the daemon records as the timeline item's `clientMessageId`.
 * Text alone cannot tell them apart — the principal can paste a watch block — so a timeline view folds a message
 * as a watch message only when it carries this id.
 */
export const WATCH_MESSAGE_ID_PREFIX = "chief-of-staff-watch-";

export function isWatchMessageId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(WATCH_MESSAGE_ID_PREFIX);
}

/** The home's folder of watch scripts, relative to the home. */
export const WATCHES_DIR = "watches";

/** A watch script's path in the home, as the Files view opens it. */
export function watchPath(name: string): string {
  return `${WATCHES_DIR}/${name}`;
}

/**
 * What a watch's last run came to: `silent` printed nothing; `queued` printed something that waits for
 * the chief of staff to be idle; `delivered` printed something the chief of staff has been sent; `dropped`
 * printed something a full queue pushed out before it could be sent; `failed` exited non-zero or ran out
 * of time; `invalid` cannot run at all; `never` has not run since it appeared.
 */
export const WatchResultSchema = z.enum(["never", "silent", "queued", "delivered", "dropped", "failed", "invalid"]);
export type WatchResult = z.infer<typeof WatchResultSchema>;

/**
 * One script in the home's `watches/` folder, as the board's Watches card shows it. The runner
 * (`server/watches.ts`) runs it on its schedule and sends the chief of staff whatever it prints.
 */
export const WatchSummarySchema = z.object({
  /** Its file name in `watches/`. */
  name: z.string(),
  /** The schedule as its header writes it, or null when it has none. */
  schedule: z.string().nullable(),
  /** False once the principal has switched it off on the card. */
  enabled: z.boolean(),
  /** Why it cannot run — no schedule, a bad one, not executable — or null when it can. */
  invalid: z.string().nullable(),
  running: z.boolean(),
  lastRunAt: z.string().nullable(),
  lastResult: WatchResultSchema,
  /** What it last printed, clipped, and when; kept while later runs are silent. */
  lastOutput: z.string().nullable(),
  lastOutputAt: z.string().nullable(),
  /** Why its last run failed, with the end of what it wrote to stderr. */
  lastError: z.string().nullable(),
  /** One of the plugin's own watches. */
  builtIn: z.boolean(),
  /** A built-in the principal has edited, whose plugin version has changed since. */
  outdated: z.boolean(),
});
export type WatchSummary = z.infer<typeof WatchSummarySchema>;

export const RosterSchema = z.object({
  home: z.string(),
  /** False until the first launch has written the charter and records. */
  homeReady: z.boolean(),
  chief: AgentSummarySchema.nullable(),
  /** A chief of staff is configured but Paseo no longer has it (archived, deleted). */
  chiefMissing: z.boolean(),
  /**
   * Whether the chief of staff runs in its home, where its charter is. False for
   * an adopted agent working elsewhere, which has never read the charter.
   * Compared as real paths, since `/tmp` is `/private/tmp` on a Mac.
   */
  chiefInHome: z.boolean(),
  cards: z.array(RosterCardSchema),
  projects: z.array(ProjectSchema),
  /** What the principal might do next, most likely first; empty hides the card and the tab. */
  suggestions: z.array(SuggestionSchema),
  /** The home's watch scripts, by name; empty hides the card. */
  watches: z.array(WatchSummarySchema),
  /**
   * Whether the daemon gives agents Paseo's own tools (`mcp.injectIntoAgents`),
   * which is how the chief of staff starts and hears from its team. Off by default
   * in Paseo; `null` when the daemon would not say.
   */
  agentTools: z.boolean().nullable(),
  /**
   * The principal has edited the home's charter (`data/charter.md`), and the plugin's own has changed
   * since the version they started from. The board offers to compare the two.
   */
  charterOutdated: z.boolean(),
  /** Things worth a line on the board: an unreadable backlog, a failed agent listing. */
  warnings: z.array(z.string()),
});
export type Roster = z.infer<typeof RosterSchema>;

// ---------------------------------------------------------------------------
// The daemon's own file: what handlers act on
// ---------------------------------------------------------------------------

export const ChiefOfStaffConfigSchema = z.object({
  /** The chief of staff's home; empty means `$PASEO_HOME/plugin-data/chief-of-staff/home`. */
  home: z.string().default(""),
  /** The Paseo agent that is the chief of staff; empty until one is launched or adopted. */
  chiefAgentId: z.string().default(""),
  /** `provider/model` the chief of staff is launched with. */
  chiefProvider: z.string().default(""),
  chiefModeId: z.string().default(""),
  /** `provider/model` the charter tells the chief of staff to give workers; empty leaves it to the chief of staff. */
  workerProvider: z.string().default(""),
  workerModeId: z.string().default(""),
  /** Watch scripts the principal has switched off on the board, by file name. */
  disabledWatches: z.array(z.string()).default([]),
});
export type ChiefOfStaffConfig = z.infer<typeof ChiefOfStaffConfigSchema>;

/**
 * A change to the config: only the fields it names. Not `ChiefOfStaffConfigSchema.partial()` — zod 4 fills
 * a default in for every missing field even there, so a save of one setting would arrive carrying all
 * the others blank, and release the chief of staff on its way.
 */
export const ChiefOfStaffConfigPatchSchema = z.object({
  home: z.string().optional(),
  chiefAgentId: z.string().optional(),
  chiefProvider: z.string().optional(),
  chiefModeId: z.string().optional(),
  workerProvider: z.string().optional(),
  workerModeId: z.string().optional(),
  disabledWatches: z.array(z.string()).optional(),
});

export const readConfig = defineRpc({
  name: "chief-of-staff.config.read",
  input: z.object({}),
  output: z.object({ config: ChiefOfStaffConfigSchema, resolvedHome: z.string() }),
});

export const writeConfig = defineRpc({
  name: "chief-of-staff.config.write",
  input: ChiefOfStaffConfigPatchSchema,
  output: z.object({ config: ChiefOfStaffConfigSchema, resolvedHome: z.string() }),
});

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

export const loadRoster = defineRpc({
  name: "chief-of-staff.roster.load",
  input: z.object({}),
  output: RosterSchema,
});

/**
 * Writes the plugin's current charter beside the principal's edited one, as `data/charter.new.md`, and
 * says where — for the board's Compare. `null` when there is nothing to compare.
 */
export const compareCharter = defineRpc({
  name: "chief-of-staff.charter.compare",
  input: z.object({}),
  output: z.object({ path: z.string().nullable() }),
});

/** The principal has taken what they want from the plugin's new charter; stop pointing at it. */
export const acknowledgeCharter = defineRpc({
  name: "chief-of-staff.charter.acknowledge",
  input: z.object({}),
  output: z.object({}),
});

/** Switches a watch script on or off, without touching the script: the daemon's config lists the ones that are off. */
export const toggleWatch = defineRpc({
  name: "chief-of-staff.watch.toggle",
  input: z.object({ name: z.string().min(1), enabled: z.boolean() }),
  output: z.object({}),
});

/**
 * Takes one suggestion off the board: records it in `data/suggestions-dismissed.md`, so the board hides
 * its prompt from then on, and removes its line from `data/suggestions.md`, matched by label and prompt;
 * one the file no longer has is left alone. Answers with the suggestions the board shows now.
 */
export const removeSuggestion = defineRpc({
  name: "chief-of-staff.suggestion.remove",
  input: SuggestionSchema,
  output: z.object({ suggestions: z.array(SuggestionSchema) }),
});

/**
 * Turns on `mcp.injectIntoAgents` in the daemon's config. Only agents started
 * or resumed afterwards get the tools, which is why the board asks before the
 * chief of staff is launched rather than after.
 */
export const enableAgentTools = defineRpc({
  name: "chief-of-staff.tools.enable",
  input: z.object({}),
  output: z.object({ agentTools: z.boolean() }),
});

// ---------------------------------------------------------------------------
// The chief of staff
// ---------------------------------------------------------------------------

/**
 * Writes the charter and records into the home, then starts the chief of staff
 * there. Launching again while one is running is refused; adopt or archive it
 * first.
 */
export const launchChief = defineRpc({
  name: "chief-of-staff.chief.launch",
  input: z.object({
    provider: z.string().min(1),
    modeId: z.string().default(""),
  }),
  output: z.object({ agentId: z.string(), workspaceId: z.string().nullable() }),
});

/** Makes an existing agent the chief of staff. Its cwd should be the home; the board says so when it is not. */
export const adoptChief = defineRpc({
  name: "chief-of-staff.chief.adopt",
  input: z.object({ agentId: z.string().min(1) }),
  output: z.object({ config: ChiefOfStaffConfigSchema }),
});

/** Forgets the chief of staff without touching the agent. */
export const releaseChief = defineRpc({
  name: "chief-of-staff.chief.release",
  input: z.object({}),
  output: z.object({ config: ChiefOfStaffConfigSchema }),
});

/** Agents that could be adopted: every live agent, those in the home first. */
export const listCandidates = defineRpc({
  name: "chief-of-staff.chief.candidates",
  input: z.object({}),
  output: z.object({ home: z.string(), agents: z.array(AgentSummarySchema) }),
});

/**
 * Starts the chief of staff afresh: the current one is archived — its
 * conversation stays in Paseo's history — and a new one is launched in the
 * home with the same model, mode and thinking, told that it is taking over.
 * Its records carry what the old one knew.
 */
export const restartChief = defineRpc({
  name: "chief-of-staff.chief.restart",
  input: z.object({}),
  output: z.object({ agentId: z.string(), workspaceId: z.string().nullable() }),
});

/**
 * Asks the chief of staff's provider to compact its context, with the same
 * `/compact` Paseo's own composer sends. Refused while a turn is running: a
 * slash command is a turn of its own, not a message to join one.
 */
export const compactChief = defineRpc({
  name: "chief-of-staff.chief.compact",
  input: z.object({}),
  output: z.object({ agentId: z.string() }),
});

/** Delivers the principal's words to the chief of staff. */
export const askChief = defineRpc({
  name: "chief-of-staff.chief.ask",
  input: z.object({
    text: z.string().refine((text) => text.trim() !== "", { message: "Nothing to send: the message is empty." }),
  }),
  output: z.object({ agentId: z.string() }),
});

/** The requests the plugin words for the principal; the server fills each from its template. */
export const ChiefCommandSchema = z.enum(["status", "recap"]);
export type ChiefCommand = z.infer<typeof ChiefCommandSchema>;

/**
 * Status or Recap, from a button, ⌘K or a slash command. The words are the server's
 * (`templates/messages/`), which the app cannot read; `args` is what the principal typed after the command.
 */
export const askChiefCommand = defineRpc({
  name: "chief-of-staff.chief.command",
  input: z.object({ command: ChiefCommandSchema, args: z.string().default("") }),
  output: z.object({ agentId: z.string() }),
});

// ---------------------------------------------------------------------------
// One worker
// ---------------------------------------------------------------------------

const workerInput = z.object({ agentId: z.string().min(1) });

/** Words straight to a worker. Authoritative, like the principal typing into its tab. */
export const steerWorker = defineRpc({
  name: "chief-of-staff.team.steer",
  input: workerInput.extend({ text: z.string().min(1) }),
  output: z.object({}),
});

/** Stops the worker's current turn; the agent and its worktree stay. */
export const interruptWorker = defineRpc({
  name: "chief-of-staff.team.interrupt",
  input: workerInput,
  output: z.object({}),
});

/**
 * Ends the worker: Paseo archives the agent. Its workspace and worktree are
 * left exactly as they are — nothing is torn down or discarded.
 */
export const exitWorker = defineRpc({
  name: "chief-of-staff.team.exit",
  input: workerInput,
  output: z.object({}),
});

/**
 * A fresh worker in the same worktree. The chief of staff does it, because it
 * owns the brief and the backlog; this only carries the principal's note.
 */
export const relaunchWorker = defineRpc({
  name: "chief-of-staff.team.relaunch",
  input: workerInput.extend({ note: z.string().min(1) }),
  output: z.object({ agentId: z.string() }),
});
