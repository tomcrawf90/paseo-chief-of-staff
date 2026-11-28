/**
 * The Chief of Staff screen's id, and the count its sidebar row shows. Pure.
 *
 * The screen and its sidebar header item share the id `roster`; keep it stable,
 * since a saved link and your Settings › Sidebar order and hiding are keyed by it.
 */
import type { RosterCard } from "../shared/roster";

export const ROSTER_SCREEN_ID = "roster";

/**
 * The sidebar row's badge: how many workers Paseo still runs have their card in the Working or the
 * Idle column — busy, or waiting for their next word — counted the way the board places them.
 */
export function activeWorkerCount(cards: readonly RosterCard[]): number {
  return cards.filter(
    (card) =>
      card.agent !== null && card.agent.status !== "closed" && (card.column === "working" || card.column === "idle"),
  ).length;
}
