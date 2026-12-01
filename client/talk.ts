/**
 * Talk: the board beside the chief of staff's own tab, with the cursor in its
 * composer, so Paseo's own dictation and voice mode (and voice mode's mute and
 * stop) are on screen with the board. A plugin cannot start either itself; the
 * composer is where Paseo puts them.
 *
 * Both steps are supported calls the entry lends here, since a screen is given
 * neither: `openPanel` puts the chief of staff's agent panel, which draws the
 * board for the chief of staff, in the workspace's explorer, and the
 * composer's `focus` opens the chief of staff's tab and puts the cursor in it.
 */
import type { PluginClientContext } from "@getpaseo/plugin/client";

/** The agent panel registered in `index.client.tsx`; for the chief of staff it draws the board. */
export const CHIEF_PANEL_ID = "chief-of-staff-agent";

export interface Talker {
  openPanel: PluginClientContext["openPanel"];
  composers: PluginClientContext["composers"];
}

let talker: Talker | null = null;

/** Lent by the entry, and taken back in its cleanup, since this module outlives the client's context. */
export function bindTalker(next: Talker | null): void {
  talker = next;
}

export function boundTalker(): Talker | null {
  return talker;
}

/**
 * Whether the board offers Talk. Only on a wide layout: a phone has no explorer
 * to keep the board in, and the header's open button already goes to the chief
 * of staff's tab. Never on the board docked beside the chief of staff, which is
 * where Talk leads. And only for a chief of staff Paseo has in a workspace.
 */
export function showTalk(input: {
  compact: boolean;
  docked: boolean;
  workspaceId: string | null;
  bound: boolean;
}): boolean {
  return input.bound && !input.compact && !input.docked && input.workspaceId !== null;
}

/**
 * Opens the board in the explorer beside the chief of staff, then its tab with
 * the cursor in the composer. The panel goes first: opening it navigates to the
 * workspace, and the composer's focus is what has to be left standing. Without
 * a composer, or when focusing fails, `openAgent` still brings the tab up. A
 * panel that could not be opened does not stop the rest, since the tab is where
 * voice mode is; it throws afterwards, with a sentence to show.
 */
export async function talkToChief(
  bound: Talker,
  chief: { id: string; workspaceId: string },
  openAgent: ((agentId: string) => void) | null,
): Promise<void> {
  let panelFailure: string | null = null;
  try {
    bound.openPanel(CHIEF_PANEL_ID, { workspaceId: chief.workspaceId, agentId: chief.id, location: "explorer" });
  } catch (caught) {
    panelFailure = caught instanceof Error ? caught.message : String(caught);
  }
  let focused = false;
  const composer = bound.composers({ agentId: chief.id })[0];
  if (composer !== undefined) {
    try {
      await composer.focus();
      focused = true;
    } catch {
      // Opened below, without the cursor in it.
    }
  }
  if (!focused) openAgent?.(chief.id);
  if (panelFailure !== null) throw new Error(`Could not open the board beside the chief of staff: ${panelFailure}`);
}
