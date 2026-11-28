import { describe, expect, it } from "vitest";

import { ChiefOfStaffConfigSchema } from "../shared/roster";
import type { PaseoApi } from "./host-types";
import { deliverToChief } from "./watch-service";

/** A Paseo whose chief of staff is in `status`, recording what is sent to it. */
function paseoWith(status: string) {
  const sent: Array<{ text: string; options: unknown }> = [];
  const paseo = {
    agents: {
      ref: (id: string) => ({
        refresh: async () => ({ agent: { id, status, archivedAt: null } }),
        send: async (text: string, options: unknown) => {
          sent.push({ text, options });
        },
      }),
    },
  } as unknown as PaseoApi;
  return { paseo, sent };
}

const config = ChiefOfStaffConfigSchema.parse({ chiefAgentId: "chief-1" });

describe("deliverToChief", () => {
  it("never sends into a running turn, however it came to be asked", async () => {
    for (const status of ["running", "initializing"]) {
      const { paseo, sent } = paseoWith(status);
      expect(await deliverToChief(paseo, config, "note")).toBe("wait");
      expect(sent).toEqual([]);
    }
  });

  it("sends to an idle chief of staff without interrupting, and waits without one or without Paseo", async () => {
    const { paseo, sent } = paseoWith("idle");
    expect(await deliverToChief(paseo, config, "note")).toBe("sent");
    expect(sent).toEqual([
      { text: "note", options: { activeTurnBehavior: "steer", messageId: expect.stringMatching(/^chief-of-staff-watch-[0-9a-f-]{36}$/) } },
    ]);
    expect(await deliverToChief(paseo, ChiefOfStaffConfigSchema.parse({}), "note")).toBe("wait");
    expect(await deliverToChief(null, config, "note")).toBe("wait");
  });
});
