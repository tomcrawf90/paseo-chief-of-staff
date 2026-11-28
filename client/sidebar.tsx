/**
 * The sidebar item: the Chief of Staff row, with a badge counting the workers
 * that are working or idle, and none while that is zero.
 *
 * It reads the board's own roster query, so with the screen or a panel open the
 * three poll once between them; with neither open, it is what keeps the poll
 * going.
 */
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { displaySettings } from "../shared/settings";
import { useRoster } from "./roster";
import { ROSTER_SCREEN_ID, activeWorkerCount } from "./screen";
import { FONT_SIZE } from "./type-scale";

export function RosterSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const display = useSettings(displaySettings);
  const roster = useRoster(display.status === "ready" ? display.values.pollSeconds : 5);
  const count = activeWorkerCount(roster.data?.cards ?? []);

  const styles = useMemo(
    () => ({
      badge: {
        minWidth: 18,
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 9,
        alignItems: "center" as const,
        backgroundColor: theme.colors.surface2,
      },
      badgeText: { color: theme.colors.foregroundMuted, fontSize: FONT_SIZE.caption, fontWeight: "600" as const },
    }),
    [theme],
  );

  return (
    <SidebarRow
      icon="Briefcase"
      active={currentScreen?.screenId === ROSTER_SCREEN_ID}
      trailing={
        count === 0 ? undefined : (
          <View
            style={styles.badge}
            accessibilityLabel={`${count} ${count === 1 ? "worker" : "workers"} working or idle`}
          >
            <Text style={styles.badgeText}>{count}</Text>
          </View>
        )
      }
      onPress={() => openScreen({ screenId: ROSTER_SCREEN_ID })}
    />
  );
}
