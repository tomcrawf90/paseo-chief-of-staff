import { describe, expect, it } from "vitest";

import { CHIEF_PANEL_ID, showTalk, talkToChief, type Talker } from "./talk";

const wide = { compact: false, docked: false, workspaceId: "wks_1", bound: true };

describe("showTalk", () => {
  it("offers Talk on a wide board with a chief of staff in a workspace", () => {
    expect(showTalk(wide)).toBe(true);
  });

  it("hides Talk on a phone, docked beside the chief of staff, without a workspace, or before the entry lends the calls", () => {
    expect(showTalk({ ...wide, compact: true })).toBe(false);
    expect(showTalk({ ...wide, docked: true })).toBe(false);
    expect(showTalk({ ...wide, workspaceId: null })).toBe(false);
    expect(showTalk({ ...wide, bound: false })).toBe(false);
  });
});

function fakeTalker(options: { panelThrows?: Error; composer?: "none" | "focuses" | "rejects" }) {
  const calls: string[] = [];
  const talker: Talker = {
    openPanel(id, panelOptions) {
      calls.push(`panel ${id} ${JSON.stringify(panelOptions)}`);
      if (options.panelThrows !== undefined) throw options.panelThrows;
    },
    composers(selector) {
      calls.push(`composers ${JSON.stringify(selector)}`);
      if (options.composer === "none" || options.composer === undefined) return [];
      const focus = (): Promise<void> => {
        calls.push("focus");
        return options.composer === "rejects" ? Promise.reject(new Error("no input")) : Promise.resolve();
      };
      return [{ focus } as unknown as ReturnType<Talker["composers"]>[number]];
    },
  };
  return { talker, calls };
}

const chief = { id: "agent_1", workspaceId: "wks_1" };

describe("talkToChief", () => {
  it("opens the board in the explorer beside the chief of staff, then focuses its composer", async () => {
    const { talker, calls } = fakeTalker({ composer: "focuses" });
    const opened: string[] = [];
    await talkToChief(talker, chief, (id) => opened.push(id));
    expect(calls).toEqual([
      `panel ${CHIEF_PANEL_ID} {"workspaceId":"wks_1","agentId":"agent_1","location":"explorer"}`,
      'composers {"agentId":"agent_1"}',
      "focus",
    ]);
    expect(opened).toEqual([]);
  });

  it("opens the chief of staff's tab when there is no composer, or focusing fails", async () => {
    for (const composer of ["none", "rejects"] as const) {
      const { talker } = fakeTalker({ composer });
      const opened: string[] = [];
      await talkToChief(talker, chief, (id) => opened.push(id));
      expect(opened).toEqual(["agent_1"]);
    }
  });

  it("still opens the chief of staff's tab when the panel cannot be opened, then says so", async () => {
    const { talker, calls } = fakeTalker({ panelThrows: new Error("Explorer is unavailable"), composer: "focuses" });
    await expect(talkToChief(talker, chief, null)).rejects.toThrow(
      "Could not open the board beside the chief of staff: Explorer is unavailable",
    );
    expect(calls.slice(1)).toEqual(['composers {"agentId":"agent_1"}', "focus"]);

    const bare = fakeTalker({ panelThrows: new Error("Explorer is unavailable"), composer: "none" });
    const opened: string[] = [];
    await expect(talkToChief(bare.talker, chief, (id) => opened.push(id))).rejects.toThrow("Explorer is unavailable");
    expect(opened).toEqual(["agent_1"]);
  });
});
