/**
 * How the board is drawn, for this daemon's clients: a host settings document
 * the app reads and writes on its own. None of it means anything to the
 * daemon, which is why it is not in `config.json` — see "Which side owns a
 * persisted value" in docs/paseo-plugin-constraints.md.
 */
import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

import { COLUMN_IDS } from "./roster";

export const POLL_SECONDS = [3, 5, 10, 30] as const;

export const displaySettings = defineSettings({
  id: "display",
  scope: "host",
  version: 1,
  schema: z.object({
    /** Board columns, in the order the principal arranged them. Unknown ids are dropped when read. */
    columnOrder: z.array(z.string()).default([...COLUMN_IDS]),
    /** Columns folded down to a narrow strip. */
    collapsedColumns: z.array(z.string()).default([]),
    pollSeconds: z.number().int().min(1).max(120).default(5),
  }),
});

export type DisplaySettings = z.infer<typeof displaySettings.schema>;
