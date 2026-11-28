/**
 * Talking to an agent without cutting it off, as far as its provider allows.
 *
 * `PaseoAgentHandle.send` interrupts a running turn by default. For the chief
 * of staff that is the wrong thing: it may be halfway through dispatching three
 * workers when the principal adds a fourth request. The daemon also accepts
 * `activeTurnBehavior: "steer"`: where the provider can take a message in the
 * middle of a turn, the message joins it; where it cannot, the daemon
 * replaces the running turn with one that starts from the message; and an
 * idle agent simply starts a turn. That is exactly how Paseo delivers its own
 * finish notifications to the agent that created a worker, so a chief of staff
 * is never worse off for a message from the board than for one from Paseo.
 */
import type { PaseoApi } from "./host-types";

type SendOptions = NonNullable<Parameters<ReturnType<PaseoApi["agents"]["ref"]>["send"]>[1]>;

/**
 * What can go with the words: a `messageId`, which the timeline keeps as the message's `clientMessageId`.
 */
export type SendExtras = Pick<SendOptions, "messageId">;

export async function sendWithoutInterrupting(
  paseo: PaseoApi,
  agentId: string,
  text: string,
  extras: SendExtras = {},
): Promise<void> {
  await paseo.agents.ref(agentId).send(text, { ...extras, activeTurnBehavior: "steer" });
}
