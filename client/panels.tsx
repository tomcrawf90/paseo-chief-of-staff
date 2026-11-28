/**
 * Chief of Staff beside a workspace or an agent: the worker's card, found by the
 * workspace it works in or by its own id, with the same actions the board
 * has. In the chief of staff's own tab it says so and counts the team; anywhere
 * else it offers to tell the chief of staff about this place.
 *
 * Both panels read the roster the board reads, under the same query key, so a
 * board and a panel open together poll once between them.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import {
  useAgent,
  useRpc,
  useSettings,
  useWorkspace,
  type PluginAgentPanelProps,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { askChief, type RosterCard } from "../shared/roster";
import { displaySettings } from "../shared/settings";
import { WorkerCard } from "./card";
import type { ChiefAsk } from "./card-answer";
import { ROSTER_QUERY_KEY, useRoster } from "./roster";
import { useChiefSender } from "./chief-send";
import { groupCards } from "./format";
import { IconButton, errorText } from "./ui";
import { FONT_SIZE, lineHeightFor } from "./type-scale";

type Navigation = PluginWorkspacePanelProps["navigation"];

function PanelBody({
  theme,
  compact,
  navigation,
  match,
  place,
}: {
  theme: PluginTheme;
  compact: boolean;
  navigation: Navigation;
  /** Which card this panel is about. */
  match: { agentId: string | null; workspaceId: string | null };
  /** How the note to the chief of staff names this place: "the workspace …", "the agent …". */
  place: string;
}) {
  const display = useSettings(displaySettings);
  const roster = useRoster(display.status === "ready" ? display.values.pollSeconds : 5);
  const queryClient = useQueryClient();
  const ask = useRpc(askChief);
  const toast = useToast();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  /**
   * The board's sender, so a card's action or answer here goes out exactly as it does on the board,
   * with a toast once it has.
   */
  const chiefSender = useChiefSender(roster.data?.chief?.id ?? "");

  const data = roster.data ?? null;
  const isChief = data?.chief !== null && data?.chief !== undefined && data.chief.id === match.agentId;
  const cards: RosterCard[] = useMemo(() => {
    const all = data?.cards ?? [];
    if (match.agentId !== null) {
      const byAgent = all.filter((card) => card.agent?.id === match.agentId);
      if (byAgent.length > 0) return byAgent;
    }
    return match.workspaceId === null ? [] : all.filter((card) => card.agent?.workspaceId === match.workspaceId);
  }, [data, match.agentId, match.workspaceId]);

  const styles = useMemo(() => {
    const { colors } = theme;
    return {
      screen: { flex: 1, backgroundColor: colors.surface0 },
      content: { padding: compact ? 12 : 16, gap: 10, paddingBottom: 24 },
      title: { color: colors.foreground, fontSize: FONT_SIZE.subtitle, fontWeight: "600" as const },
      muted: { color: colors.foregroundMuted, fontSize: FONT_SIZE.small, lineHeight: lineHeightFor(FONT_SIZE.small) },
      input: {
        color: colors.foreground,
        fontSize: FONT_SIZE.body,
        minHeight: 60,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        backgroundColor: colors.surface1,
        textAlignVertical: "top" as const,
      },
    };
  }, [theme, compact]);

  const toChief: ChiefAsk | null =
    data?.chief === null || data?.chief === undefined
      ? null
      : {
          sending: chiefSender.sending,
          send: (text, onFailure, onSent) =>
            chiefSender.send(text, onFailure, () => {
              toast.show("Sent to the chief of staff.", { variant: "success" });
              onSent?.();
            }),
        };

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: ROSTER_QUERY_KEY });
  }

  function sendNote(): void {
    const text = note.trim();
    if (text === "" || sending) return;
    setSending(true);
    ask({ text: `${text}\n\n(Sent from ${place}.)` })
      .then(() => {
        setNote("");
        toast.show("Sent to the chief of staff.", { variant: "success" });
      })
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => setSending(false));
  }

  let summary: string;
  if (data === null) summary = roster.error === null ? "Loading…" : errorText(roster.error);
  else if (isChief) {
    const groups = groupCards(data.cards);
    summary = `This is the chief of staff. ${groups.get("working")?.length ?? 0} working, ${groups.get("blocked")?.length ?? 0} blocked, ${groups.get("queued")?.length ?? 0} queued.`;
  } else if (cards.length === 0) summary = "No Chief of Staff worker is running here.";
  else summary = cards.length === 1 ? "A Chief of Staff worker." : `${cards.length} Chief of Staff workers.`;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets>
      <Text style={styles.title}>Chief of Staff</Text>
      <Text style={styles.muted}>{summary}</Text>
      {cards.map((card) => {
        const agentId = card.agent?.id ?? null;
        return (
          <WorkerCard
            key={card.key}
            card={card}
            theme={theme}
            compact={compact}
            opener={
              navigation === undefined || agentId === null
                ? null
                : { icon: "ExternalLink", label: "Open", onPress: () => navigation.openAgent({ agentId }) }
            }
            onChanged={refresh}
            toChief={toChief}
            startExpanded
          />
        );
      })}
      {data?.chief === null || data?.chief === undefined || isChief ? null : (
        <View style={{ gap: 6 }}>
          <Text style={styles.muted}>Tell the chief of staff something about this:</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g. the tests here need a database first"
            placeholderTextColor={theme.colors.foregroundMuted}
            multiline
            style={styles.input}
          />
          <View style={{ flexDirection: "row" }}>
            <IconButton
              icon="Send"
              label={sending ? "Sending…" : "Send to the chief of staff"}
              showLabel
              tone="accent"
              theme={theme}
              disabled={sending || note.trim() === ""}
              onPress={sendNote}
            />
          </View>
        </View>
      )}
    </ScrollView>
  );
}

export function WorkspacePanel({ theme, layout, workspaceId, navigation }: PluginWorkspacePanelProps) {
  const workspace = useWorkspace(workspaceId, (value) => ({ name: value.name, directory: value.directory }));
  return (
    <PanelBody
      theme={theme}
      compact={layout.compact}
      navigation={navigation}
      match={{ agentId: null, workspaceId }}
      place={`the workspace "${workspace?.name ?? workspaceId}" (${workspace?.directory ?? "unknown directory"})`}
    />
  );
}

export function AgentPanel({ theme, layout, agentId, workspaceId, navigation }: PluginAgentPanelProps) {
  const title = useAgent(agentId, (value) => value.title);
  return (
    <PanelBody
      theme={theme}
      compact={layout.compact}
      navigation={navigation}
      match={{ agentId, workspaceId }}
      place={`the agent "${title ?? agentId}" (${agentId})`}
    />
  );
}
