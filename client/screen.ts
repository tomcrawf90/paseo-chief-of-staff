/**
 * The Chief of Staff screen's id, and the count its sidebar row shows. Pure.
 *
 * The screen keeps the id of the sidebar item it replaced, `roster`, so a saved
 * `/plugin/chief-of-staff/sidebar/roster` link still opens it, and the sidebar item
 * keeps it too, so the principal's Settings › Sidebar order and hiding survive.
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
