/**
 * Moves a finished worker out of Paseo's "Ready to review" once the first
 * chief has been told it finished.
 *
 * Paseo's sidebar files a workspace under "Ready to review" while one of its
 * agents has `requiresAttention` set, which the daemon does when a turn goes
 * from running to idle (`attentionReason: "finished"`), and under "Done" once
 * nothing is left to see. The app clears the flag when you look at the agent.
 * A worker is looked at by the chief of staff, not the principal: Paseo sends the
 * chief of staff a `<paseo-system>` note when the worker finishes, so a worker
 * whose finish is older than the start of a chief-of-staff turn that completed has
 * been read, and its flag is cleared the way opening it in the app would.
 *
 * The note itself cannot be the signal: the daemon keeps every
 * `<paseo-system>` message out of the timeline (`isSystemInjectedEnvelope` in
 * Paseo's agent manager), so no hook or timeline read ever sees one. The time
 * the worker finished (`attentionTimestamp`) is the one trace the note leaves.
 *
 * Only a worker (`chief-of-staff.role=worker`) the chief of staff created — so the note
 * went to it — whose flag still says "finished" and that has no pending
 * permission is cleared. A permission or an error is the principal's to see:
 * those still show as "Needs input" and "Failed", which Paseo ranks above the
 * flag anyway.
 *
 * The SDK has no call for clearing attention, so it goes over the plugin's own
 * channel (`daemon-session.ts`), as `markChiefSeen` does — Paseo's internal
 * message format, not an interface. A failure is logged and changes nothing
 * but the sidebar.
 */
import type { PluginLifecycleRegistration } from "@getpaseo/plugin/server";

import { WORKER_LABELS, type ChiefOfStaffConfig } from "../shared/roster";
import { sendSessionRequest } from "./daemon-session";
import { listAgents } from "./roster";
import type { PaseoAgent, PaseoApi } from "./host-types";

/** The label Paseo puts on an agent created through its MCP tools, naming the agent that created it. */
const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";

/**
 * Whether clearing this agent's flag hides nothing but a finish that `chiefId`
 * was told about before `readSince`.
 */
export function isClearableWorker(agent: PaseoAgent, chiefId: string, readSince: Date): boolean {
  const finishedAt = Date.parse(agent.attentionTimestamp ?? "");
  return (
    agent.labels[WORKER_LABELS.role] === WORKER_LABELS.workerRole &&
    agent.labels[PARENT_AGENT_ID_LABEL] === chiefId &&
    agent.requiresAttention === true &&
    agent.attentionReason === "finished" &&
    finishedAt <= readSince.getTime() &&
    agent.pendingPermissions.length === 0 &&
    agent.status !== "error" &&
    agent.status !== "running"
  );
}

export type ClearAttention = (agentId: string) => Promise<void>;

async function clearOverChannel(agentId: string): Promise<void> {
  await sendSessionRequest({ type: "clear_agent_attention", agentId }, "clear_agent_attention_response");
}

/**
 * Clears each worker of `chiefId` with only a finish from before `readSince`
 * on it, and returns the ones cleared. Never throws.
 */
export async function markWorkerSeen(
  paseo: PaseoApi,
  chiefId: string,
  readSince: Date,
  clear: ClearAttention = clearOverChannel,
): Promise<string[]> {
  let team: PaseoAgent[];
  try {
    team = await listAgents(paseo, {
      labels: { [WORKER_LABELS.role]: WORKER_LABELS.workerRole, [PARENT_AGENT_ID_LABEL]: chiefId },
    });
  } catch (error) {
    console.error("[chief-of-staff] could not list the team to mark as seen:", error);
    return [];
  }
  const results = await Promise.all(
    team
      .filter((agent) => isClearableWorker(agent, chiefId, readSince))
      .map(async function markOne(agent): Promise<string | null> {
        try {
          await clear(agent.id);
          return agent.id;
        } catch (error) {
          console.error(`[chief-of-staff] could not mark worker ${agent.id} as seen:`, error);
          return null;
        }
      }),
  );
  return results.filter((id): id is string => id !== null);
}

/**
 * On each completed chief-of-staff turn, clears the workers that finished before
 * it started. A turn that started before the plugin loaded is skipped; the next
 * one catches up, as does the next completed turn after a cancelled or failed one.
 */
export function registerWorkerSeen(
  server: PluginLifecycleRegistration,
  readConfig: () => Promise<ChiefOfStaffConfig>,
  clear: ClearAttention = clearOverChannel,
  now: () => Date = () => new Date(),
): () => void {
  const startedAt = new Map<string, Date>();
  const unregisterStart = server.addHook("agent.turn.before", async (event) => {
    startedAt.set(event.agent.id, now());
  });
  const unregisterEnd = server.addHook("agent.turn.after", async (event, { paseo }) => {
    const readSince = startedAt.get(event.agent.id);
    startedAt.delete(event.agent.id);
    if (event.outcome.kind !== "completed" || readSince === undefined) return;
    try {
      const chiefId = (await readConfig()).chiefAgentId.trim();
      if (chiefId !== event.agent.id) return;
      const cleared = await markWorkerSeen(paseo, chiefId, readSince, clear);
      if (cleared.length > 0) {
        console.log(`[chief-of-staff] cleared ${cleared.length} workers the chief of staff has read about`);
      }
    } catch (error) {
      console.error("[chief-of-staff] could not mark the team the chief of staff read about as seen:", error);
    }
  });
  return () => {
    unregisterStart();
    unregisterEnd();
  };
}
