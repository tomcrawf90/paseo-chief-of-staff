/**
 * The chief of staff's quick actions, in a row under the screen's header: Status
 * and Recap, then the microphone, its context meter, Compact and Restart, and
 * under them the box dictated words land in (`./dictation`). The conversation
 * itself happens in Paseo, so a request sent from here shows up there; a toast
 * says it has gone.
 *
 * The meter and the running check need the agent as Paseo has it now, not as
 * of the board's last poll, so the agent is read through its timeline — one
 * entry, since only the agent that comes with the page is wanted.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import { useToast } from "@getpaseo/plugin/client/react-native";
import { useMemo } from "react";
import { View } from "react-native";

import type { AgentSummary, ChiefCommand } from "../shared/roster";
import { ChiefControls } from "./chief-controls";
import { useChiefSender } from "./chief-send";
import { DictateButton, DictationBox, useDictation } from "./dictation";
import { IconButton } from "./ui";
import { useAgentTimeline } from "./use-timeline";

export function ChiefBar({
  chief,
  theme,
  compact,
  onChanged,
}: {
  chief: AgentSummary;
  theme: PluginTheme;
  compact: boolean;
  /** After a compact or a restart, so the board catches up without waiting for its poll. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const sender = useChiefSender(chief.id);
  const { sending, command } = sender;
  const dictation = useDictation(chief.id);
  const timeline = useAgentTimeline(chief.id, `${chief.updatedAt}:${chief.pendingPermissions}`, 1);
  const status = timeline.agent?.status ?? chief.status;
  const usage = timeline.agent?.lastUsage;

  const styles = useMemo(
    () => ({
      wrap: { borderBottomWidth: 1, borderBottomColor: theme.colors.border },
      bar: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingHorizontal: compact ? 12 : 16,
        paddingVertical: 8,
      },
    }),
    [theme, compact],
  );

  function sent(): void {
    toast.show("Sent to the chief of staff.", { variant: "success" });
  }

  function send(which: ChiefCommand): void {
    command(which, sent);
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <IconButton
          icon="Gauge"
          label="Status"
          showLabel
          theme={theme}
          disabled={sending}
          onPress={() => send("status")}
        />
        <IconButton icon="History" label="Recap" showLabel theme={theme} disabled={sending} onPress={() => send("recap")} />
        <ChiefControls
          leading={<DictateButton dictation={dictation} theme={theme} compact={compact} />}
          theme={theme}
          compact={compact}
          usedTokens={usage?.contextWindowUsedTokens}
          maxTokens={usage?.contextWindowMaxTokens}
          running={status === "running" || status === "initializing"}
          onChanged={onChanged}
        />
      </View>
      <DictationBox dictation={dictation} sender={sender} theme={theme} compact={compact} onSent={sent} />
    </View>
  );
}
