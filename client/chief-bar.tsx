/**
 * The chief of staff's quick actions, in a row under the screen's header: Status
 * and Recap, then its context meter, Compact and Restart. The conversation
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
  const { sending, command } = useChiefSender(chief.id);
  const timeline = useAgentTimeline(chief.id, `${chief.updatedAt}:${chief.pendingPermissions}`, 1);
  const status = timeline.agent?.status ?? chief.status;
  const usage = timeline.agent?.lastUsage;

  const styles = useMemo(
    () => ({
      bar: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingHorizontal: compact ? 12 : 16,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      },
    }),
    [theme, compact],
  );

  function send(which: ChiefCommand): void {
    command(which, () => toast.show("Sent to the chief of staff.", { variant: "success" }));
  }

  return (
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
        theme={theme}
        compact={compact}
        usedTokens={usage?.contextWindowUsedTokens}
        maxTokens={usage?.contextWindowMaxTokens}
        running={status === "running" || status === "initializing"}
        onChanged={onChanged}
      />
    </View>
  );
}
