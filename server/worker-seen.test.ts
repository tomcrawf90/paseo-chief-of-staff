import { afterEach, describe, expect, it, vi } from "vitest";

import { WORKER_LABELS, type ChiefOfStaffConfig } from "../shared/roster";
import { isClearableWorker, markWorkerSeen, registerWorkerSeen } from "./worker-seen";
import type { PaseoAgent, PaseoApi } from "./host-types";

const CHIEF = "020789e4-a3ca-4b30-894e-f5b3af46818f";
const TEAM = { [WORKER_LABELS.role]: WORKER_LABELS.workerRole, "paseo.parent-agent-id": CHIEF };
const FINISHED_AT = "2026-09-25T00:50:28.202Z";
const LATER = new Date("2026-09-25T01:29:30.000Z");

/** A worker as the daemon reported 5bd93f94 after its finish note reached the chief of staff. */
function agent(overrides: Partial<PaseoAgent> = {}): PaseoAgent {
  return {
    id: "5bd93f94-ac32-4e02-93c0-670b98bf563e",
    status: "idle",
    labels: { ...TEAM, [WORKER_LABELS.task]: "fix-cafe-scan-description" },
    requiresAttention: true,
    attentionReason: "finished",
    attentionTimestamp: FINISHED_AT,
    pendingPermissions: [],
    archivedAt: null,
    ...overrides,
  } as PaseoAgent;
}

function fakePaseo(agents: readonly PaseoAgent[]): PaseoApi {
  return {
    agents: {
      async list(options: { filter?: { labels?: Record<string, string> } }) {
        const wanted = Object.entries(options.filter?.labels ?? {});
        const entries = agents
          .filter((found) => wanted.every(([key, value]) => found.labels[key] === value))
          .map((found) => ({ agent: found }));
        return { entries, pageInfo: { nextCursor: null, hasMore: false } };
      },
    },
  } as unknown as PaseoApi;
}

describe("isClearableWorker", () => {
  it("clears a worker of this chief of staff whose only flag is a finish from before the turn", () => {
    expect(isClearableWorker(agent(), CHIEF, LATER)).toBe(true);
    expect(isClearableWorker(agent(), CHIEF, new Date(FINISHED_AT))).toBe(true);
  });

  it("never touches an agent that is not this chief of staff's team", () => {
    expect(isClearableWorker(agent({ labels: {} }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ labels: { ...TEAM, [WORKER_LABELS.role]: WORKER_LABELS.chiefRole } }), CHIEF, LATER)).toBe(
      false,
    );
    expect(isClearableWorker(agent({ labels: { [WORKER_LABELS.role]: WORKER_LABELS.workerRole } }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent(), "another-chief", LATER)).toBe(false);
  });

  it("waits for a turn that started after the finish", () => {
    expect(isClearableWorker(agent(), CHIEF, new Date("2026-09-25T00:50:28.000Z"))).toBe(false);
    expect(isClearableWorker(agent({ attentionTimestamp: null }), CHIEF, LATER)).toBe(false);
  });

  it("leaves what the principal still has to see", () => {
    const permission = { pendingPermissions: [{ id: "p" }] as PaseoAgent["pendingPermissions"] };
    expect(isClearableWorker(agent(permission), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ attentionReason: "permission" }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ attentionReason: "error" }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ status: "error" }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ status: "running" }), CHIEF, LATER)).toBe(false);
    expect(isClearableWorker(agent({ requiresAttention: false }), CHIEF, LATER)).toBe(false);
  });
});

describe("markWorkerSeen", () => {
  it("clears only the workers that qualify, and survives a failure", async () => {
    const paseo = fakePaseo([
      agent({ id: "team-1" }),
      agent({ id: "team-2", attentionReason: "permission" }),
      agent({ id: "other", labels: {} }),
      agent({ id: "team-3" }),
    ]);
    const clear = vi.fn(async function clear(agentId: string): Promise<void> {
      if (agentId === "team-3") throw new Error("The daemon did not answer clear_agent_attention within 10 seconds.");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const cleared = await markWorkerSeen(paseo, CHIEF, LATER, clear);

    expect(cleared).toEqual(["team-1"]);
    expect(clear.mock.calls.map((call) => call[0])).toEqual(["team-1", "team-3"]);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("does not throw when the team cannot be listed", async () => {
    const paseo = {
      agents: {
        async list() {
          throw new Error("Transport not connected");
        },
      },
    } as unknown as PaseoApi;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(markWorkerSeen(paseo, CHIEF, LATER, vi.fn())).resolves.toEqual([]);
    error.mockRestore();
  });
});

describe("registerWorkerSeen", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  type Handler = (
    event: { agent: { id: string }; outcome?: { kind: string } },
    context: { paseo: PaseoApi },
  ) => void | Promise<void>;

  function setup(agents: readonly PaseoAgent[] = [agent()]) {
    const handlers = new Map<string, Handler>();
    const server = {
      addHook(name: string, registered: Handler) {
        handlers.set(name, registered);
        return () => handlers.delete(name);
      },
    };
    const clear = vi.fn<(agentId: string) => Promise<void>>(async function clear() {});
    const paseo = fakePaseo(agents);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let clock = LATER;
    const unregister = registerWorkerSeen(
      server as unknown as Parameters<typeof registerWorkerSeen>[0],
      async function readConfig() {
        return { chiefAgentId: CHIEF } as ChiefOfStaffConfig;
      },
      clear,
      () => clock,
    );
    function handler(name: string): Handler {
      const found = handlers.get(name);
      if (found === undefined) throw new Error(`no ${name} handler registered`);
      return found;
    }
    async function start(agentId: string, at: Date): Promise<void> {
      clock = at;
      await handler("agent.turn.before")({ agent: { id: agentId } }, { paseo });
    }
    async function end(agentId: string, kind: string): Promise<void> {
      await handler("agent.turn.after")({ agent: { id: agentId }, outcome: { kind } }, { paseo });
    }
    return { clear, start, end, log, handlers, unregister };
  }

  it("clears a worker whose finish note never reached the timeline once a later chief-of-staff turn completes", async () => {
    const { clear, start, end, log } = setup();
    await start(CHIEF, LATER);
    await end(CHIEF, "completed");
    expect(clear.mock.calls.map((call) => call[0])).toEqual(["5bd93f94-ac32-4e02-93c0-670b98bf563e"]);
    expect(log).toHaveBeenCalledWith("[chief-of-staff] cleared 1 workers the chief of staff has read about");
  });

  it("leaves a worker that finished during the turn for the next one", async () => {
    const { clear, start, end } = setup();
    await start(CHIEF, new Date("2026-09-25T00:50:00.000Z"));
    await end(CHIEF, "completed");
    expect(clear).not.toHaveBeenCalled();
    await start(CHIEF, LATER);
    await end(CHIEF, "completed");
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("waits for a completed turn when one is cancelled or fails", async () => {
    const { clear, start, end } = setup();
    await start(CHIEF, LATER);
    await end(CHIEF, "canceled");
    await start(CHIEF, LATER);
    await end(CHIEF, "failed");
    expect(clear).not.toHaveBeenCalled();
    await start(CHIEF, LATER);
    await end(CHIEF, "completed");
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("skips a turn whose start it did not see, as after a reload", async () => {
    const { clear, end } = setup();
    await end(CHIEF, "completed");
    expect(clear).not.toHaveBeenCalled();
  });

  it("ignores any agent but the chief of staff", async () => {
    const { clear, start, end } = setup();
    await start("team-2", LATER);
    await end("team-2", "completed");
    expect(clear).not.toHaveBeenCalled();
  });

  it("unregisters both hooks", () => {
    const { handlers, unregister } = setup();
    unregister();
    expect(handlers.size).toBe(0);
  });
});
