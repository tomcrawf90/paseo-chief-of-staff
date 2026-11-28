/**
 * The chief of staff: launching one, adopting one, and carrying the principal's
 * words to it.
 *
 * The plugin never dispatches a worker. It gives the chief of staff a home and a
 * charter and starts it there; from then on the chief of staff owns intake,
 * dispatch and supervision, with Paseo's own tools.
 */
import { WORKER_LABELS, type AgentSummary, type ChiefOfStaffConfig, type ChiefCommand } from "../shared/roster";
import { readChiefOfStaffConfig, resolveHome, updateChiefOfStaffConfig } from "./config";
import { fetchLiveAgent, listAgents, resolveChief, summarizeAgent } from "./roster";
import { prepareHome, readOpening } from "./home";
import { TEMPLATES, message } from "./templates";
import { nameHomeOnce } from "./home-name";
import type { PaseoApi } from "./host-types";
import { sendWithoutInterrupting } from "./send";

export const CHIEF_TITLE = "Chief of staff";

/** What a chief of staff is started with. Empty strings leave the provider's default. */
interface ChiefSetup {
  provider: string;
  modeId: string;
  thinkingOptionId: string;
}

const NO_CHIEF = "There is no chief of staff yet. Open the Chief of Staff board and launch one.";

/**
 * The change of chief of staff in progress, if any — a launch, restart, adoption or
 * release. The "already running" check below reads the config, which is only
 * written once the agent exists, so two launches that overlap — a double press,
 * the desktop and a phone — would both pass it, and an adoption or release
 * landing mid-launch would be overwritten by it. Every client of this daemon reaches the same plugin process, so
 * holding the change here is enough to make the second one wait for the first
 * — and then refuse, or restart the chief of staff the first one started.
 */
let changing: Promise<unknown> | null = null;

async function oneAtATime<T>(change: () => Promise<T>): Promise<T> {
  while (changing !== null) await changing.catch(() => {});
  const run = change();
  changing = run;
  try {
    return await run;
  } finally {
    if (changing === run) changing = null;
  }
}

/** Refused when there is already a chief of staff, so a second launch cannot start a second one. */
export async function launchChief(
  paseo: PaseoApi,
  input: { provider: string; modeId: string },
): Promise<{ agentId: string; workspaceId: string | null }> {
  return oneAtATime(async () => {
    const config = await readChiefOfStaffConfig();
    const current = await resolveChief(paseo, config);
    if (current.agent !== null) {
      throw new Error(
        `There is already a chief of staff (${current.agent.title ?? current.agent.id}). Open it, or release it in the Chief of Staff settings first.`,
      );
    }
    return startChief(paseo, config, { ...input, thinkingOptionId: "" }, "launch");
  });
}

const MID_TURN = "The chief of staff is in the middle of a turn.";

export function isMidTurn(agent: { status: string }): boolean {
  return agent.status === "running" || agent.status === "initializing";
}

/**
 * Archives the chief of staff and launches a new one set up the same way, from
 * the live agent rather than the config: its model, mode or thinking may have
 * been changed in its own tab since launch, and an adopted one has nothing in
 * the config at all. Refused mid-turn, as Compact is: a turn cut off halfway
 * through a dispatch can leave a worker the records never heard of.
 *
 * The old one is archived before the new one starts, so two chiefs of staff are
 * never in charge at once. Archiving stops its turn and ends its heartbeat —
 * Paseo retires a schedule whose agent is archived — and leaves its
 * conversation readable in Paseo's history. A launch that fails after that
 * leaves no chief of staff, which the board shows with its launch panel.
 */
export async function restartChief(paseo: PaseoApi): Promise<{ agentId: string; workspaceId: string | null }> {
  return oneAtATime(async () => {
    const config = await readChiefOfStaffConfig();
    const { agent } = await resolveChief(paseo, config);
    if (agent === null) throw new Error(NO_CHIEF);
    if (isMidTurn(agent)) throw new Error(`${MID_TURN} Restart it once it is idle.`);
    const setup: ChiefSetup = {
      provider: agent.model === null ? agent.provider : `${agent.provider}/${agent.model}`,
      modeId: agent.currentModeId ?? "",
      thinkingOptionId: agent.thinkingOptionId ?? "",
    };
    await paseo.agents.ref(agent.id).archive();
    try {
      return await startChief(paseo, config, setup, "restart");
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`The old chief of staff was archived, but the new one did not start: ${reason}`);
    }
  });
}

/**
 * The note a restart adds after the opening (`templates/messages/restart-note.md`). It stays out of
 * `data/opening.md` so that it is said whatever the principal's opening says: the heartbeat it asks for is
 * how a new chief of staff hears about workers its predecessor started, which will not wake it.
 */
export function restartNote(): Promise<string> {
  return message(TEMPLATES.restartNote);
}

/**
 * Writes the home and starts a chief of staff in it, with the principal's opening — and, after a restart, the
 * note about the chief of staff before. Callers hold `oneAtATime` and have checked that no other chief of staff is running.
 */
async function startChief(
  paseo: PaseoApi,
  config: ChiefOfStaffConfig,
  setup: ChiefSetup,
  start: "launch" | "restart",
): Promise<{ agentId: string; workspaceId: string | null }> {
  const home = resolveHome(config);
  await prepareHome(home, config);
  const opening = await readOpening(home);
  const prompt = start === "restart" ? `${opening}\n\n${await restartNote()}` : opening;

  const workspace = await paseo.workspaces.open(home);
  nameHomeOnce(paseo, workspace.id, home);
  const modeId = setup.modeId.trim();
  const thinkingOptionId = setup.thinkingOptionId.trim();
  const agent = await workspace.agents.create({
    config: {
      provider: setup.provider,
      ...(modeId === "" ? {} : { modeId }),
      ...(thinkingOptionId === "" ? {} : { thinkingOptionId }),
    },
    title: CHIEF_TITLE,
    labels: { [WORKER_LABELS.role]: WORKER_LABELS.chiefRole },
    prompt,
  });
  await updateChiefOfStaffConfig({ chiefAgentId: agent.id, chiefProvider: setup.provider, chiefModeId: modeId });
  return { agentId: agent.id, workspaceId: workspace.id };
}

/**
 * Makes an existing agent the chief of staff. The charter is written into the
 * home either way, so an agent already working there picks it up on its next
 * session; one working elsewhere never sees it, which the board points out.
 */
export async function adoptChief(paseo: PaseoApi, agentId: string): Promise<ChiefOfStaffConfig> {
  return oneAtATime(async () => {
    if ((await fetchLiveAgent(paseo, agentId)) === null) throw new Error(`Paseo has no live agent ${agentId}.`);
    const config = await readChiefOfStaffConfig();
    // Checked here rather than trusted from the launch panel: a launch may have finished while this waited.
    const current = await resolveChief(paseo, config);
    if (current.agent !== null && current.agent.id !== agentId) {
      throw new Error(
        `There is already a chief of staff (${current.agent.title ?? current.agent.id}). Release it in the Chief of Staff settings first.`,
      );
    }
    await prepareHome(resolveHome(config), config);
    return updateChiefOfStaffConfig({ chiefAgentId: agentId });
  });
}

export async function releaseChief(): Promise<ChiefOfStaffConfig> {
  return oneAtATime(() => updateChiefOfStaffConfig({ chiefAgentId: "" }));
}

/**
 * Whether an agent with these labels may be adopted: never one of the team, and never an agent another
 * plugin owns by a role label of its own (another coordinator or its workers). A released chief of staff,
 * labelled `chief-of-staff.role=chief-of-staff`, may be adopted again.
 */
export function isAdoptable(labels: Readonly<Record<string, string>>): boolean {
  return !Object.entries(labels).some(
    ([key, value]) => key.endsWith(".role") && (key !== WORKER_LABELS.role || value === WORKER_LABELS.workerRole),
  );
}

/** Every live agent that could be adopted, those already working in the home first. */
export async function listCandidates(paseo: PaseoApi): Promise<{ home: string; agents: AgentSummary[] }> {
  const home = resolveHome(await readChiefOfStaffConfig());
  const agents = (await listAgents(paseo))
    .filter((agent) => isAdoptable(agent.labels))
    .map(summarizeAgent)
    .sort((a, b) => {
      const inHome = Number(b.cwd === home) - Number(a.cwd === home);
      return inHome !== 0 ? inHome : b.updatedAt.localeCompare(a.updatedAt);
    });
  return { home, agents };
}

/** The chief of staff's id, or a sentence saying there is none. */
export async function requireChief(paseo: PaseoApi): Promise<string> {
  const chief = await resolveChief(paseo, await readChiefOfStaffConfig());
  if (chief.agent === null) throw new Error(NO_CHIEF);
  return chief.agent.id;
}

/**
 * Sends `/compact`, the command Paseo's own composer sends: Claude Code,
 * Codex and OpenCode each compact on it. A plain send, since a slash command
 * must be a turn of its own — so it is refused while a turn is running, where
 * a send would interrupt it, and a steer would bury the command in a message.
 */
export async function compactChief(paseo: PaseoApi): Promise<string> {
  const { agent } = await resolveChief(paseo, await readChiefOfStaffConfig());
  if (agent === null) throw new Error(NO_CHIEF);
  if (isMidTurn(agent)) throw new Error(`${MID_TURN} Compact it once it is idle.`);
  await paseo.agents.ref(agent.id).send("/compact");
  return agent.id;
}

/** The template for each request, with nothing after it and with something. */
const COMMANDS = {
  status: [TEMPLATES.status, TEMPLATES.statusArgs],
  recap: [TEMPLATES.recap, TEMPLATES.recapArgs],
} as const;

/**
 * What Status and Recap send — the buttons, ⌘K, `/cos-status` and `/cos-recap` — from `templates/messages/`:
 * plain requests, which charter §10 defines, rather than slash commands, which the chief of staff's own
 * harness would take as its own. `args` is whatever the principal typed after the command.
 */
export function commandText(command: ChiefCommand, args: string): Promise<string> {
  const extra = args.trim();
  const [plain, withArgs] = COMMANDS[command];
  return extra === "" ? message(plain) : message(withArgs, { args: extra });
}

/** Delivers the principal's words, joining the chief of staff's turn if it is mid-way through one. */
export async function askChief(paseo: PaseoApi, message: { text: string }): Promise<string> {
  const agentId = await requireChief(paseo);
  await sendWithoutInterrupting(paseo, agentId, message.text.trim());
  return agentId;
}
