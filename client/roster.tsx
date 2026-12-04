/**
 * The Chief of Staff surface: the board of the chief of staff's team, with the chief
 * of staff's quick actions above it. The conversation with the chief of staff happens
 * in Paseo itself; the header's open button goes there.
 *
 * Everything on it comes from one RPC, `chief-of-staff.roster.load`, polled at the
 * interval in the display settings and refetched right after any action.
 *
 * The chief of staff's suggestions are buttons that send their words to it: a
 * card beside the team's columns on a wide layout, a tab of their own on a
 * phone, and nowhere at all while it has none. The home's
 * watch scripts are a card after the columns, and on a phone the foot of the
 * Team tab: they are looked at now and then, not acted on, so they get no tab.
 *
 * A surface is unmounted whenever the principal opens a workspace, so the last
 * roster, the compact tab and the worker being watched live in module scope
 * and the board comes back drawn rather than empty.
 */
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import {
  acknowledgeCharter,
  compareCharter,
  enableAgentTools,
  loadRoster,
  removeSuggestion,
  type ColumnId,
  type Roster,
  type Suggestion,
} from "../shared/roster";
import { displaySettings, type DisplaySettings } from "../shared/settings";
import { Board } from "./board";
import { FilesView, type FilesRequest } from "./files";
import { WorkerView } from "./worker";
import { agentStatusLabel, agentStatusTone, groupCards, orderedColumns, shortPath } from "./format";
import { LaunchPanel } from "./launch";
import { ChiefBar } from "./chief-bar";
import { useChiefSender } from "./chief-send";
import type { ChiefAsk } from "./card-answer";
import { SuggestionList } from "./suggestions";
import { boundTalker, showTalk, talkToChief } from "./talk";
import { Banner, Chip, IconButton, Segmented, errorText } from "./ui";
import { FONT_SIZE } from "./type-scale";

export const ROSTER_QUERY_KEY = ["chief-of-staff", "roster"] as const;

let cachedRoster: Roster | null = null;
type Tab = "suggestions" | "board" | "files";
let cachedTab: Tab = "board";
/** What the screen shows on a wide layout: the team, or the home's files. */
let cachedRightPane: "board" | "files" = "board";
/** The worker shown in the board's place — card and transcript — by agent id. */
let cachedWatching: string | null = null;

/**
 * A surface is given no way to open a settings screen, so the entry lends it
 * one; the gear is hidden while nothing is bound. Cleared in the entry's
 * cleanup, since this module outlives a disconnected client's context.
 */
let openSettings: ((id: string) => void) | null = null;
export function bindSettingsOpener(opener: ((id: string) => void) | null): void {
  openSettings = opener;
}

const DEFAULT_DISPLAY: DisplaySettings = displaySettings.schema.parse({});
const SAVE_DELAY_MS = 400;

/**
 * The roster query, shared by the screen, the workspace panels and the sidebar item so they poll once
 * between them.
 */
export function useRoster(pollSeconds: number) {
  const load = useRpc(loadRoster);
  return useQuery({
    queryKey: ROSTER_QUERY_KEY,
    queryFn: function () {
      return load({}).then((roster) => {
        cachedRoster = roster;
        return roster;
      });
    },
    refetchInterval: pollSeconds * 1000,
    ...(cachedRoster === null ? {} : { placeholderData: cachedRoster }),
  });
}

export type RosterSurfaceProps = Pick<PluginScreenProps, "theme" | "layout"> & {
  navigation?: PluginScreenProps["navigation"] | undefined;
  /**
   * The board in the chief of staff's own agent panel (`./panels`), beside its
   * tab, where Talk leads: drawn compact, whatever the window, for the explorer's
   * width, and without the microphone or Talk.
   */
  docked?: boolean;
};

export function RosterSurface({ theme, layout, navigation, docked = false }: RosterSurfaceProps) {
  const compact = docked || layout.compact;
  const enable = useRpc(enableAgentTools);
  const compareCharters = useRpc(compareCharter);
  const acknowledgeCharters = useRpc(acknowledgeCharter);
  const removeSuggestions = useRpc(removeSuggestion);
  const toast = useToast();
  const queryClient = useQueryClient();
  const display = useSettings(displaySettings);
  const saved = display.status === "ready" ? display.values : DEFAULT_DISPLAY;

  /** Drawn at once and saved behind, so a fold or a drag never waits on a round trip. */
  const [override, setOverride] = useState<Partial<DisplaySettings>>({});
  const values: DisplaySettings = { ...saved, ...override };
  const [tab, setTabState] = useState<Tab>(cachedTab);
  const [rightPane, setRightPaneState] = useState(cachedRightPane);
  const [watching, setWatchingState] = useState(cachedWatching);
  const [enabling, setEnabling] = useState(false);
  const [charterBusy, setCharterBusy] = useState(false);
  /** A file the Files view should open; not kept across a remount, or it would open again on return. */
  const [filesRequest, setFilesRequest] = useState<FilesRequest | null>(null);

  const roster = useRoster(values.pollSeconds);
  const data = roster.data ?? null;

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ROSTER_QUERY_KEY });
  }, [queryClient]);

  const suggestionCount = data?.suggestions.length ?? 0;
  /**
   * The Suggestions tab goes when the chief of staff clears its list, and the team
   * shows in its place, now and the next time the surface mounts.
   */
  const shownTab: Tab = tab === "suggestions" && suggestionCount === 0 ? "board" : tab;
  useEffect(() => {
    if (data !== null && suggestionCount === 0 && tab === "suggestions") setTab("board");
  }, [data, suggestionCount, tab]);

  /**
   * Layout changes are drawn at once and saved behind, batched: a save is
   * checked against the document revision it was made from, so a second fold
   * sent before the first came back would be refused as stale. Changes inside
   * `SAVE_DELAY_MS` become one save, made from whatever revision is current
   * when it goes out, and a refused one is tried once more from the next.
   */
  const displayRef = useRef(display);
  displayRef.current = display;
  const pending = useRef<Partial<DisplaySettings>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  function flush(attempt: number): void {
    const current = displayRef.current;
    if (current.status !== "ready") return;
    const patch = pending.current;
    pending.current = {};
    void current.save({ ...current.values, ...patch }, current.revision).then((ok) => {
      if (ok) return;
      if (attempt === 0) {
        pending.current = { ...patch, ...pending.current };
        saveTimer.current = setTimeout(() => flush(1), SAVE_DELAY_MS);
      } else {
        console.warn("[chief-of-staff] could not save the board layout:", displayRef.current.saveError);
      }
    });
  }

  function save(patch: Partial<DisplaySettings>): void {
    setOverride((current) => ({ ...current, ...patch }));
    pending.current = { ...pending.current, ...patch };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => flush(0), SAVE_DELAY_MS);
  }

  // Once the stored document says what was drawn, the local copy has done its
  // job; dropping it lets a change made on another device show here.
  useEffect(() => {
    if (display.status !== "ready") return;
    setOverride((current) => {
      const entries = Object.entries(current).filter(
        ([key, value]) => JSON.stringify(display.values[key as keyof DisplaySettings]) !== JSON.stringify(value),
      );
      return entries.length === Object.keys(current).length ? current : Object.fromEntries(entries);
    });
  }, [display]);

  function setTab(next: Tab): void {
    // As with the wide layout's Team switch: pressing Team again goes back to the board.
    if (next === "board" && tab === "board") setWatching(null);
    cachedTab = next;
    setTabState(next);
  }

  function setRightPane(next: "board" | "files"): void {
    // Choosing Team while it is already showing is the way back from a watched worker to the board.
    if (next === "board" && rightPane === "board") setWatching(null);
    cachedRightPane = next;
    setRightPaneState(next);
  }

  function setWatching(next: string | null): void {
    cachedWatching = next;
    setWatchingState(next);
  }

  const order = orderedColumns(values.columnOrder);
  const counts = useMemo(() => {
    const groups = groupCards(data?.cards ?? []);
    return {
      working: groups.get("working")?.length ?? 0,
      blocked: groups.get("blocked")?.length ?? 0,
      queued: groups.get("queued")?.length ?? 0,
      done: groups.get("done")?.length ?? 0,
    };
  }, [data]);

  const styles = useMemo(() => {
    const { colors } = theme;
    return {
      screen: { flex: 1, backgroundColor: colors.surface0 },
      header: {
        paddingHorizontal: compact ? 12 : 16,
        paddingTop: compact ? 10 : 14,
        paddingBottom: 8,
        gap: 4,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      headerRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8, flexWrap: "wrap" as const },
      title: { color: colors.foreground, fontSize: compact ? FONT_SIZE.heading : FONT_SIZE.display, fontWeight: "600" as const },
      spacer: { flex: 1 },
      meta: { color: colors.foregroundMuted, fontSize: FONT_SIZE.small },
      banners: { paddingHorizontal: compact ? 12 : 16, paddingTop: 8, gap: 6 },
      tabs: {
        flexDirection: "row" as const,
        margin: 10,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        overflow: "hidden" as const,
      },
      tab: { flex: 1, paddingVertical: 7, alignItems: "center" as const },
      tabActive: { backgroundColor: colors.accent },
      tabText: { color: colors.foreground, fontSize: FONT_SIZE.body },
      tabTextActive: { color: colors.accentForeground, fontWeight: "600" as const },
      suggestions: { padding: 10, paddingBottom: 24 },
      loading: { color: colors.foregroundMuted, fontSize: FONT_SIZE.body, padding: 20 },
    };
  }, [theme, compact]);

  const chief = data?.chief ?? null;
  /** One message to the chief of staff at a time, shared with the quick actions and the panels. */
  const chiefSender = useChiefSender(chief?.id ?? "");

  const openChief =
    chief === null || navigation === undefined ? null : () => navigation.openAgent({ agentId: chief.id });

  const talkWorkspace = chief?.workspaceId ?? null;
  const onTalk =
    chief === null ||
    talkWorkspace === null ||
    !showTalk({ compact, docked, workspaceId: talkWorkspace, bound: boundTalker() !== null })
      ? null
      : () => {
          // Read at the press, not the render: the entry takes the calls back when the plugin stops.
          const talker = boundTalker();
          if (talker === null) return;
          talkToChief(
            talker,
            { id: chief.id, workspaceId: talkWorkspace },
            navigation === undefined ? null : (agentId) => navigation.openAgent({ agentId }),
          ).catch((caught: unknown) => toast.error(errorText(caught)));
        };

  /**
   * A suggestion, a card's action or a held card's answer is sent to the chief
   * of staff at once, and a toast says so once the daemon has it; the reply is in
   * Paseo. While a message is on its way the buttons are disabled, and a press
   * that still gets through is refused by the sender, so a double press sends once.
   */
  function tellChief(text: string, onFailure?: () => void, onSent?: () => void): boolean {
    if (chief === null) return false;
    return chiefSender.send(text, onFailure, () => {
      toast.show("Sent to the chief of staff.", { variant: "success" });
      onSent?.();
    });
  }
  const toChief: ChiefAsk = { sending: chiefSender.sending, send: tellChief };

  /**
   * A suggestion's trash: the daemon records it as dismissed and its line leaves the chief of staff's file,
   * and the board takes the list the daemon answers with at once rather than waiting for the next load.
   * Pressing a suggestion (`suggest`) never comes here, so sending one never dismisses it.
   */
  function dismissSuggestion(suggestion: Suggestion): Promise<void> {
    return removeSuggestions(suggestion)
      .then((result) => {
        queryClient.setQueryData<Roster>(ROSTER_QUERY_KEY, (current) =>
          current === undefined ? current : { ...current, suggestions: result.suggestions },
        );
        refresh();
      })
      .catch((caught: unknown) => {
        toast.error(errorText(caught));
        refresh();
      });
  }

  function turnOnTools(): void {
    setEnabling(true);
    enable({})
      .then((result) => {
        toast.show(
          result.agentTools
            ? chief === null
              ? "Agent tools are on."
              : "Agent tools are on. The chief of staff gets them the next time its session starts — reload it from its tab."
            : "The daemon did not keep the change.",
          { variant: result.agentTools ? "success" : "warning" },
        );
        refresh();
      })
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => setEnabling(false));
  }

  /** Shows the Files view — the tab on a phone, the pane's Files switch on a wide layout — with `path` open. */
  function openFile(path: string): void {
    if (compact) setTab("files");
    else setRightPane("files");
    setFilesRequest({ path, at: Date.now() });
  }

  /** Puts the plugin's current charter beside the principal's and opens it in the Files view. */
  function compareCharterFiles(): void {
    setCharterBusy(true);
    compareCharters({})
      .then(({ path }) => {
        if (path === null) {
          refresh();
          return;
        }
        openFile(path);
      })
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => setCharterBusy(false));
  }

  function acknowledgeCharterChange(): void {
    setCharterBusy(true);
    acknowledgeCharters({})
      .then(() => {
        toast.show("Your charter is now taken as up to date.", { variant: "success" });
        refresh();
      })
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => setCharterBusy(false));
  }

  const banners: ReactNode[] = [];
  if (roster.error !== null) {
    banners.push(<Banner key="error" theme={theme} tone="danger" text={errorText(roster.error)} />);
  }
  if (data?.agentTools === false) {
    banners.push(
      <Banner
        key="tools"
        theme={theme}
        tone="warning"
        text="The chief of staff starts its team and hears back from it through Paseo's agent tools, and this daemon does not give agents those tools."
        action={{ label: enabling ? "Turning on…" : "Turn them on", icon: "Wrench", onPress: turnOnTools, disabled: enabling }}
      />,
    );
  }
  if (data?.chiefMissing === true) {
    banners.push(
      <Banner
        key="missing"
        theme={theme}
        tone="info"
        text="The chief of staff you had is gone — archived or deleted. Launch a new one; its records are still in its home."
      />,
    );
  }
  if (chief !== null && data !== null && !data.chiefInHome) {
    banners.push(
      <Banner
        key="cwd"
        theme={theme}
        tone="warning"
        text={`The chief of staff works in ${shortPath(chief.cwd, 60)}, not in its home, so it has not read its charter there.`}
      />,
    );
  }
  // The question itself is answered in Paseo, where the conversation is.
  if (chief !== null && chief.pendingPermissions > 0) {
    banners.push(
      <Banner
        key="permission"
        theme={theme}
        tone="warning"
        text="The chief of staff is waiting for your answer."
        {...(openChief === null ? {} : { action: { label: "Answer in Paseo", icon: "ExternalLink", onPress: openChief } })}
      />,
    );
  }
  // The conversation is in Paseo, so an agent that has stopped on an error says so here.
  if (chief !== null && chief.status === "error") {
    banners.push(
      <Banner
        key="chief-error"
        theme={theme}
        tone="danger"
        text={chief.lastError === null ? "The chief of staff stopped on an error." : `The chief of staff stopped on an error: ${chief.lastError}`}
        {...(openChief === null ? {} : { action: { label: "Open in Paseo", icon: "ExternalLink", onPress: openChief } })}
      />,
    );
  }
  if (data?.charterOutdated === true) {
    banners.push(
      <Banner
        key="charter"
        theme={theme}
        tone="info"
        text="Chief of Staff's own charter has changed since you edited yours in data/charter.md. Compare them, bring over what you want, then press Done."
        actions={[
          { label: "Compare", icon: "FileDiff", onPress: compareCharterFiles, disabled: charterBusy },
          { label: "Done", icon: "Check", onPress: acknowledgeCharterChange, disabled: charterBusy },
        ]}
      />,
    );
  }
  for (const warning of data?.warnings ?? []) {
    banners.push(<Banner key={warning} theme={theme} tone="warning" text={warning} />);
  }

  const header = (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <Icon name="Briefcase" size={compact ? 16 : 18} color={theme.colors.foreground} />
        <Text style={styles.title}>Chief of Staff</Text>
        {chief === null ? null : (
          <Chip theme={theme} text={`Chief of staff · ${agentStatusLabel(chief)}`} color={agentStatusTone(theme, chief)} />
        )}
        <View style={styles.spacer} />
        {!compact && chief !== null && data !== null ? (
          <Segmented
            theme={theme}
            value={rightPane}
            options={[
              { value: "board", label: `Team (${data.cards.length})` },
              { value: "files", label: "Files" },
            ]}
            onChange={setRightPane}
          />
        ) : null}
        {openChief === null ? null : (
          <IconButton icon="ExternalLink" label="Open the chief of staff in Paseo" theme={theme} onPress={openChief} />
        )}
        <IconButton
          icon="RefreshCw"
          label={roster.isFetching ? "Refreshing" : "Refresh"}
          theme={theme}
          disabled={roster.isFetching}
          onPress={refresh}
        />
        {openSettings === null ? null : (
          <IconButton icon="Settings" label="Chief of Staff settings" theme={theme} onPress={() => openSettings?.("chief-of-staff")} />
        )}
      </View>
      {data === null ? null : (
        <Text style={styles.meta} numberOfLines={1}>
          {[
            `${counts.working} working`,
            `${counts.blocked} blocked`,
            `${counts.queued} queued`,
            `${counts.done} done`,
            shortPath(data.home, compact ? 28 : 56),
          ].join(" · ")}
        </Text>
      )}
    </View>
  );

  if (data === null) {
    return (
      <View style={styles.screen}>
        {header}
        {banners.length === 0 ? null : <View style={styles.banners}>{banners}</View>}
        <Text style={styles.loading}>{roster.error === null ? "Loading the team…" : ""}</Text>
      </View>
    );
  }

  if (chief === null) {
    return (
      <View style={styles.screen}>
        {header}
        <ScrollView automaticallyAdjustKeyboardInsets>
          {banners.length === 0 ? null : <View style={styles.banners}>{banners}</View>}
          <LaunchPanel theme={theme} compact={compact} home={data.home} onLaunched={refresh} />
        </ScrollView>
      </View>
    );
  }

  const board = (
    <Board
      cards={data.cards}
      order={order}
      collapsed={values.collapsedColumns}
      theme={theme}
      compact={compact}
      suggestions={data.suggestions}
      toChief={toChief}
      onRemoveSuggestion={dismissSuggestion}
      watches={data.watches}
      onOpenFile={openFile}
      onWatch={setWatching}
      onChanged={refresh}
      onToggleColumn={(id: ColumnId) =>
        save({
          collapsedColumns: values.collapsedColumns.includes(id)
            ? values.collapsedColumns.filter((column) => column !== id)
            : [...values.collapsedColumns, id],
        })
      }
      onReorder={(next: ColumnId[]) => save({ columnOrder: next })}
    />
  );
  const team =
    watching === null ? (
      board
    ) : (
      <WorkerView
        key={watching}
        agentId={watching}
        card={data.cards.find((card) => card.agent?.id === watching) ?? null}
        theme={theme}
        compact={compact}
        onBack={() => setWatching(null)}
        onOpen={navigation === undefined ? null : () => navigation.openAgent({ agentId: watching })}
        onChanged={refresh}
        toChief={toChief}
      />
    );

  if (compact) {
    const tabs: readonly Tab[] =
      suggestionCount > 0 ? ["suggestions", "board", "files"] : ["board", "files"];
    return (
      <View style={styles.screen}>
        {header}
        {banners.length === 0 ? null : <View style={styles.banners}>{banners}</View>}
        <ChiefBar chief={chief} theme={theme} compact docked={docked} onTalk={onTalk} onChanged={refresh} />
        <View style={styles.tabs}>
          {tabs.map((id) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: shownTab === id }}
              style={[styles.tab, shownTab === id ? styles.tabActive : null]}
              onPress={() => setTab(id)}
            >
              <Text style={[styles.tabText, shownTab === id ? styles.tabTextActive : null]} numberOfLines={1}>
                {id === "suggestions"
                    ? "Suggestions"
                    : id === "board"
                      ? `Team (${data.cards.length})`
                      : "Files"}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flex: 1, minHeight: 0 }}>
          {shownTab === "suggestions" ? (
            <ScrollView contentContainerStyle={styles.suggestions}>
              <SuggestionList
                suggestions={data.suggestions}
                theme={theme}
                disabled={chiefSender.sending}
                onPick={(prompt) => tellChief(prompt)}
                onRemove={dismissSuggestion}
              />
            </ScrollView>
          ) : shownTab === "board" ? (
            team
          ) : (
            <FilesView theme={theme} compact request={filesRequest} />
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {header}
      {banners.length === 0 ? null : <View style={styles.banners}>{banners}</View>}
      <ChiefBar chief={chief} theme={theme} compact={false} docked={docked} onTalk={onTalk} onChanged={refresh} />
      <View style={{ flex: 1, minHeight: 0 }}>
        {rightPane === "board" ? team : <FilesView theme={theme} compact={false} request={filesRequest} />}
      </View>
    </View>
  );
}
