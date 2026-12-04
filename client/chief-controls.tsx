/**
 * The chief of staff's context, and the two things to do about it: compact it,
 * or restart the chief of staff from scratch. Sits at the end of the screen's
 * quick-action row (`./chief-bar`).
 *
 * Restart asks first, in a host `Modal`: it ends the conversation. The records
 * carry over, the old conversation stays readable in Paseo, and the workers
 * keep running — but Paseo tells only the agent that started a worker when
 * it finishes, so the new chief of staff checks on those on its heartbeat.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/react-native";
import { useMemo, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { compactChief, restartChief } from "../shared/roster";
import { ContextMeter } from "./context-meter";
import { IconButton, errorText } from "./ui";
import { FONT_SIZE, lineHeightFor } from "./type-scale";

export function ChiefControls({
  leading,
  theme,
  compact,
  usedTokens,
  maxTokens,
  running,
  restartable = true,
  onChanged,
}: {
  /** Drawn first in the group: the microphone and Talk, so they sit beside Compact (`./dictation`, `./talk`). */
  leading?: ReactNode;
  theme: PluginTheme;
  compact: boolean;
  usedTokens: number | null | undefined;
  maxTokens: number | null | undefined;
  /** A turn is in flight: neither a compact nor a restart may cut into it, and the daemon refuses both. */
  running: boolean;
  /**
   * Offer Restart. Not in the board docked in the chief of staff's own agent panel: the panel
   * belongs to that agent, and a restart archives it.
   */
  restartable?: boolean;
  /** Called once the change is made, so the board picks up the new state at once. */
  onChanged: () => void;
}) {
  const compactNow = useRpc(compactChief);
  const restartNow = useRpc(restartChief);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const styles = useMemo(
    () => ({
      // `marginLeft: auto` pushes the group to the row's end, and to the end of a line of its own when it wraps.
      group: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6, marginLeft: "auto" as const },
      text: { color: theme.colors.foreground, fontSize: FONT_SIZE.content, lineHeight: lineHeightFor(FONT_SIZE.content) },
      muted: { color: theme.colors.foregroundMuted, fontSize: FONT_SIZE.body, lineHeight: lineHeightFor(FONT_SIZE.body) },
      actions: { flexDirection: "row" as const, gap: 8, justifyContent: "flex-end" as const },
    }),
    [theme],
  );

  function run(action: () => Promise<unknown>, success: string): void {
    setBusy(true);
    action()
      .then(() => {
        toast.show(success, { variant: "success" });
        onChanged();
      })
      .catch((caught: unknown) => toast.error(errorText(caught)))
      .finally(() => setBusy(false));
  }

  return (
    <View style={styles.group}>
      {leading}
      <ContextMeter theme={theme} used={usedTokens} max={maxTokens} />
      <IconButton
        icon="Shrink"
        label="Compact"
        showLabel={!compact}
        theme={theme}
        disabled={busy || running}
        onPress={() => run(() => compactNow({}), "The chief of staff is compacting its context.")}
      />
      {restartable ? (
        <IconButton
          icon="RotateCcw"
          label="Restart"
          showLabel={!compact}
          theme={theme}
          disabled={busy || running}
          onPress={() => setConfirming(true)}
        />
      ) : null}
      <Modal title="Restart the chief of staff?" open={confirming} onOpenChange={setConfirming}>
        <Modal.Content>
          <Text style={styles.text}>
            A new chief of staff starts from scratch, with the same model and settings. This conversation ends; it stays
            readable in Paseo's history.
          </Text>
          <Text style={styles.muted}>
            Its records carry over — your standing orders, the projects, the backlog — and it picks up from them.
            Workers already running keep running; the new chief of staff checks on them regularly, since Paseo only tells
            the agent that started a worker when it finishes.
          </Text>
          <View style={styles.actions}>
            <IconButton icon="X" label="Cancel" showLabel theme={theme} onPress={() => setConfirming(false)} />
            <IconButton
              icon="RotateCcw"
              label="Restart"
              showLabel
              tone="danger"
              theme={theme}
              disabled={busy || running}
              onPress={() => {
                setConfirming(false);
                run(() => restartNow({}), "The chief of staff is starting afresh.");
              }}
            />
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
