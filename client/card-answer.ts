/**
 * What a card can say to the chief of staff: the actions it wrote on the item's
 * backlog line, and, on a held card, the principal's own answer. Both go out
 * through the board's sender, as a suggestion does, so they
 * share its one message at a time and its failure toast. Pure, apart from the
 * answer drafts kept on `globalThis`.
 */
import type { CardAction, RosterCard } from "../shared/roster";
import { createDraftStore, type DraftStore } from "./draft";

/** The board's way to the chief of staff; null where there is no chief of staff to send to. */
export interface ChiefAsk {
  /** A message is already on its way; every button that sends is disabled. */
  sending: boolean;
  /**
   * Sends `text` as the principal's message; false when refused. `onFailure` runs after the failure
   * toast, `onSent` once the daemon has taken it.
   */
  send: (text: string, onFailure?: () => void, onSent?: () => void) => boolean;
}

/** A card waiting on the principal: its backlog line carries a `(hold: …)`. */
export function isHeld(card: RosterCard): boolean {
  const hold = card.backlog?.hold;
  return hold !== null && hold !== undefined;
}

/** The buttons a card draws: held or not, whatever the chief of staff wrote. */
export function cardActions(card: RosterCard): readonly CardAction[] {
  return card.backlog?.actions ?? [];
}

/**
 * The message an Answer box sends: `<task id> — <task title>: <typed text>`,
 * the principal's words under the task they answer — the same text the
 * upstream port in gpambrozio/bb-plugins sends, and the charter quotes it. Null for nothing typed, or a
 * card with no backlog item to name.
 */
export function answerText(card: RosterCard, typed: string): string | null {
  const text = typed.trim();
  const item = card.backlog;
  if (text === "" || item === null) return null;
  return `${item.id} — ${item.title}: ${text}`;
}

/**
 * Half-typed answers, by `answerKey`. A card remounts when it changes column —
 * a worker stopping moves it — and the surface unmounts on navigation, so an
 * answer kept in component state would be lost exactly while it is typed or on
 * its way. Kept on `globalThis` (see `./draft`), so a lost connection keeps it too.
 */
export const answers: DraftStore = createDraftStore(globalThis);

/** Prefixed, so a card's answer never shares a slot with anything else kept in the store. */
export function answerKey(card: RosterCard): string {
  return `answer:${card.key}`;
}

/**
 * Sends a card's typed answer. It stays in the box — which is disabled while
 * any message is on its way — until the chief of staff has it, and is cleared
 * then, whether the card is still on screen or not; a failure leaves it there
 * to send again. False when there is nothing to send or the send was refused.
 */
export function submitAnswer(card: RosterCard, toChief: ChiefAsk, store: DraftStore = answers): boolean {
  const key = answerKey(card);
  const text = answerText(card, store.get(key));
  if (text === null || toChief.sending) return false;
  return toChief.send(text, undefined, () => store.set(key, ""));
}
