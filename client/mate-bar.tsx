/**
 * The first mate's quick actions, in a row under the screen's header: Bearings
 * and Ahoy, then its context meter, Compact and Restart. The conversation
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

import type { AgentSummary, MateCommand } from "../shared/fleet";
import { MateControls } from "./mate-controls";
import { useMateSender } from "./mate-send";
import { IconButton } from "./ui";
import { useAgentTimeline } from "./use-timeline";

export function MateBar({
  mate,
  theme,
  compact,
  onChanged,
}: {
  mate: AgentSummary;
  theme: PluginTheme;
  compact: boolean;
  /** After a compact or a restart, so the board catches up without waiting for its poll. */
  onChanged: () => void;
}) {
  const toast = useToast();
  const { sending, command } = useMateSender(mate.id);
  const timeline = useAgentTimeline(mate.id, `${mate.updatedAt}:${mate.pendingPermissions}`, 1);
  const status = timeline.agent?.status ?? mate.status;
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

  function send(which: MateCommand): void {
    command(which, () => toast.show("Sent to the first mate.", { variant: "success" }));
  }

  return (
    <View style={styles.bar}>
      <IconButton
        icon="Compass"
        label="Bearings"
        showLabel
        theme={theme}
        disabled={sending}
        onPress={() => send("bearings")}
      />
      <IconButton icon="Anchor" label="Ahoy" showLabel theme={theme} disabled={sending} onPress={() => send("ahoy")} />
      <MateControls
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
