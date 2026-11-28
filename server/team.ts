/**
 * What the principal can do to one worker from the board: steer it, interrupt
 * its turn, end it, or have the chief of staff relaunch it.
 *
 * None of these tears anything down. Ending a worker archives the agent and
 * leaves its workspace and worktree exactly as they are; relaunching is the
 * chief of staff's job, because it owns the brief and the backlog.
 *
 * Steering goes straight to the worker — the principal's words are
 * authoritative, as if typed into its tab — and the chief of staff hears about it
 * when that turn ends, through `PrincipalSteers` and the `agent.turn.after` hook.
 */
import type { PluginLifecycleRegistration } from "@getpaseo/plugin/server";

import { WORKER_LABELS, type ChiefOfStaffConfig } from "../shared/roster";
import { stopAgent } from "./cli";
import { closingText, fetchLiveAgent, resolveChief } from "./roster";
import type { PaseoAgent, PaseoApi, TimelineItem } from "./host-types";
import { askChief } from "./chief";
import { sendWithoutInterrupting } from "./send";
import { TEMPLATES, message } from "./templates";
import { readEndedTurn } from "./turn";

/** The most of a worker's answer relayed to the chief of staff; the same cap Paseo's own notification uses. */
const MAX_RELAYED_CHARS = 4000;

/** Refuses anything that is not a live worker, so the board cannot be pointed at an arbitrary agent. */
async function requireWorker(paseo: PaseoApi, agentId: string): Promise<PaseoAgent> {
  const agent = await fetchLiveAgent(paseo, agentId);
  if (agent === null) throw new Error(`Paseo has no live agent ${agentId}.`);
  if (agent.labels[WORKER_LABELS.role] !== WORKER_LABELS.workerRole) {
    throw new Error(`${agent.title ?? agentId} is not one of the team.`);
  }
  return agent;
}

/** A steer nobody answered in this long is forgotten, so the map cannot grow for the life of the daemon. */
const STEER_TTL_MS = 60 * 60 * 1000;

/**
 * What the principal has said to each worker that the chief of staff has not yet
 * been told about. In memory: a plugin reload forgets it, and the chief of staff
 * learns of the exchange the next time it looks at that worker.
 *
 * A steer is handed over only by a turn that *contains* it — its text is one
 * of the ended turn's user messages. The first `agent.turn.after` after a steer is
 * not always the answer: the turn that was running when it was sent may end
 * first, and a provider that cannot join a running turn cancels it and starts
 * a new one, so the ended turn has to show it read the words.
 */
export class PrincipalSteers {
  private readonly pending = new Map<string, Array<{ text: string; at: number }>>();

  constructor(private readonly now: () => number = Date.now) {}

  record(agentId: string, text: string): void {
    this.pending.set(agentId, [...this.fresh(agentId), { text, at: this.now() }]);
  }

  /** Takes back a steer whose send failed, so it is never relayed as said. */
  forget(agentId: string, text: string): void {
    const kept = this.fresh(agentId).filter((entry) => entry.text !== text);
    if (kept.length === 0) this.pending.delete(agentId);
    else this.pending.set(agentId, kept);
  }

  /** Whether any steer to this worker is still waiting to be relayed. */
  has(agentId: string): boolean {
    return this.fresh(agentId).length > 0;
  }

  /** The steers `userMessages` shows were read, removed; null when it shows none of them. */
  take(agentId: string, userMessages: readonly string[]): string[] | null {
    const entries = this.fresh(agentId);
    const read = entries.filter((entry) => userMessages.some((message) => message.includes(entry.text.trim())));
    const left = entries.filter((entry) => !read.includes(entry));
    if (left.length === 0) this.pending.delete(agentId);
    else this.pending.set(agentId, left);
    return read.length === 0 ? null : read.map((entry) => entry.text);
  }

  private fresh(agentId: string): Array<{ text: string; at: number }> {
    const cutoff = this.now() - STEER_TTL_MS;
    return (this.pending.get(agentId) ?? []).filter((entry) => entry.at >= cutoff);
  }
}

/**
 * Recorded before the send, so a turn that ends the instant the message lands
 * still finds it; taken back if the send fails.
 */
export async function steerWorker(paseo: PaseoApi, steers: PrincipalSteers, agentId: string, text: string): Promise<void> {
  await requireWorker(paseo, agentId);
  steers.record(agentId, text);
  try {
    await sendWithoutInterrupting(paseo, agentId, text);
  } catch (error) {
    steers.forget(agentId, text);
    throw error;
  }
}

export async function interruptWorker(paseo: PaseoApi, agentId: string): Promise<void> {
  await requireWorker(paseo, agentId);
  await stopAgent(agentId);
}

export async function exitWorker(paseo: PaseoApi, agentId: string): Promise<void> {
  await requireWorker(paseo, agentId);
  await paseo.agents.ref(agentId).archive();
}

/** What the chief of staff is asked when the principal presses Relaunch (`templates/messages/relaunch.md`). */
export function relaunchText(agent: Pick<PaseoAgent, "id" | "title" | "labels">, note: string): Promise<string> {
  const task = agent.labels[WORKER_LABELS.task];
  return message(TEMPLATES.relaunch, {
    worker: task ?? `"${agent.title ?? agent.id}"`,
    agentId: agent.id,
    note: note.trim(),
  });
}

export async function relaunchWorker(paseo: PaseoApi, agentId: string, note: string): Promise<string> {
  const agent = await requireWorker(paseo, agentId);
  return askChief(paseo, { text: await relaunchText(agent, note) });
}

/** What the chief of staff is told when a turn the principal started from the board ends (`templates/messages/steer-relay.md`). */
export async function relayText(
  agent: { id: string; title: string | null },
  principal: readonly string[],
  answer: string | null,
): Promise<string> {
  const response =
    answer === null
      ? await message(TEMPLATES.steerRelayNoAnswer)
      : answer.length <= MAX_RELAYED_CHARS
        ? answer
        : await message(TEMPLATES.steerRelayClipped, { answer: answer.slice(0, MAX_RELAYED_CHARS) });
  return message(TEMPLATES.steerRelay, {
    agentId: agent.id,
    title: agent.title ?? agent.id,
    principal: principal.join("\n\n"),
    response,
  });
}

/**
 * Paseo tells the chief of staff when a worker *it* prompted finishes. A turn
 * the principal started from the board was prompted by nobody Paseo knows to
 * notify, so this hook does it: when that turn ends, the chief of staff gets what
 * the principal said and what the worker answered.
 */
export function registerSteerRelay(
  server: PluginLifecycleRegistration,
  steers: PrincipalSteers,
  readConfig: () => Promise<ChiefOfStaffConfig>,
  readTurn: (paseo: PaseoApi, agentId: string, turnId: string | null) => Promise<TimelineItem[]> = readEndedTurn,
): () => void {
  return server.addHook("agent.turn.after", async (event, { paseo }) => {
    // A cancelled turn is the one a steer replaced, not the one that answers it.
    if (event.outcome.kind === "canceled") return;
    // The event carries no history, so the turn is read back — only when there
    // is a steer it could answer, which is rarely.
    if (!steers.has(event.agent.id)) return;
    try {
      const turn = await readTurn(paseo, event.agent.id, event.turnId);
      const userMessages = turn.flatMap((item) => (item.type === "user_message" ? [item.text] : []));
      const principal = steers.take(event.agent.id, userMessages);
      if (principal === null) return;
      const chief = await resolveChief(paseo, await readConfig());
      if (chief.agent === null) return;
      await sendWithoutInterrupting(paseo, chief.agent.id, await relayText(event.agent, principal, closingText(turn)));
    } catch (error) {
      console.error(`[chief-of-staff] could not tell the chief of staff about the principal's words to ${event.agent.id}:`, error);
    }
  });
}
