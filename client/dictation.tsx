/**
 * Dictation to the chief of staff from the board: a microphone beside Compact
 * in the quick-action row, and the box its words land in, under the row,
 * to be read, edited and sent like any other message to the chief of staff.
 *
 * Where the renderer can record (the desktop app, a browser), the microphone
 * records until it is pressed again, and the recording goes to Paseo's own
 * dictation on the daemon (`shared/dictation.ts`), so speech is transcribed
 * wherever Settings › Voice says, locally by default. Where it cannot (iOS,
 * Android, a page without microphone access), the button opens the box, and
 * the keyboard's own dictation does the listening.
 *
 * A recording belongs to the board on screen: leaving the screen ends it and
 * releases the microphone, keeping nothing. Words already heard, and anything
 * typed, are in the draft store (`./draft`), so they outlast the screen and a
 * dropped connection; a transcription that lands after the screen has gone
 * still reaches the box.
 */
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/react-native";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { View, type TextInput as NativeTextInput } from "react-native";

import {
  MAX_DICTATION_SECONDS,
  cancelDictation,
  finishDictation,
  sendDictationChunk,
  startDictation,
} from "../shared/dictation";
import type { ChiefSender } from "./chief-send";
import { DictationController, type DictationHost, type DictationPhase } from "./dictation-controller";
import { afterSend, appendTranscript, dictationKey, elapsedLabel, keptRecordings } from "./dictation-draft";
import { createDraftStore } from "./draft";
import { FONT_SIZE } from "./type-scale";
import { IconButton } from "./ui";
import { canRecord, startRecording } from "./web";

/** The same slot on `globalThis` as the cards' answers; the keys tell them apart. */
const drafts = createDraftStore(globalThis);
const kept = keptRecordings(globalThis);

export interface Dictation {
  /** The renderer can record; otherwise the button opens the box for the keyboard's dictation. */
  records: boolean;
  phase: DictationPhase;
  draft: string;
  /** The box is on screen. */
  open: boolean;
  /** Bumped when the button opens the box, so the box takes the focus. */
  focusRequest: number;
  /** Starts or stops a recording, retries a failed one, or (without a microphone) opens the box. */
  press(): void;
  /** Forgets a failed recording. */
  discardRecording(): void;
  setDraft(text: string): void;
  /** `sent` has reached the daemon: it leaves the box, and anything added since stays. */
  sent(text: string): void;
  close(): void;
}

export function useDictation(chiefId: string): Dictation {
  const start = useRpc(startDictation);
  const chunk = useRpc(sendDictationChunk);
  const finish = useRpc(finishDictation);
  const cancel = useRpc(cancelDictation);
  const toast = useToast();
  const key = dictationKey(chiefId);
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(key));
  const [opened, setOpened] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [, setTick] = useState(0);
  const mounted = useRef(true);
  const records = canRecord();

  function openBox(): void {
    if (!mounted.current) return;
    setOpened(true);
    setFocusRequest((request) => request + 1);
  }

  // The controller outlives renders; it reads this render's callbacks through the ref.
  const host = useRef<DictationHost | null>(null);
  host.current = {
    rpcs: { start, chunk, finish, cancel },
    startRecording,
    maxSeconds: MAX_DICTATION_SECONDS,
    now: () => Date.now(),
    setPhase: (next) => {
      if (mounted.current) setPhase(next);
    },
    heard: (text) => {
      drafts.set(key, appendTranscript(drafts.get(key), text));
      openBox();
    },
    notify: (message, tone) => (tone === "error" ? toast.error(message) : toast.show(message)),
    fallBack: openBox,
    kept: {
      get: () => kept.get(key) ?? null,
      set: (chunks) => {
        if (chunks === null) kept.delete(key);
        else kept.set(key, chunks);
      },
    },
  };
  const controller = useRef<DictationController | null>(null);
  if (controller.current === null) controller.current = new DictationController(() => host.current!);
  const [phase, setPhase] = useState<DictationPhase>(controller.current.current);

  // Leaving the screen ends a recording and releases the microphone.
  useEffect(() => {
    mounted.current = true;
    const current = controller.current;
    return () => {
      mounted.current = false;
      current?.dispose();
    };
  }, []);

  // The Stop button counts the seconds.
  useEffect(() => {
    if (phase.kind !== "recording") return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  return {
    records,
    phase,
    draft,
    open: opened || draft !== "",
    focusRequest,
    press: () => {
      if (records || phase.kind === "failed") controller.current?.press();
      else openBox();
    },
    discardRecording: () => controller.current?.discard(),
    setDraft: (text) => drafts.set(key, text),
    sent: (text) => {
      const rest = afterSend(drafts.get(key), text);
      drafts.set(key, rest);
      if (rest === "" && mounted.current) setOpened(false);
    },
    close: () => {
      drafts.set(key, "");
      if (mounted.current) setOpened(false);
    },
  };
}

/** The microphone, at the head of the controls beside Compact. */
export function DictateButton({ dictation, theme, compact }: { dictation: Dictation; theme: PluginTheme; compact: boolean }) {
  const { phase } = dictation;
  if (phase.kind === "recording") {
    const elapsed = elapsedLabel(Date.now() - phase.startedAt);
    // On a phone the row has room for the time alone; the button's name stays whole for a screen reader.
    return (
      <IconButton
        icon="Square"
        label={compact ? elapsed : `Stop ${elapsed}`}
        accessibilityLabel={`Stop dictating, ${elapsed}`}
        showLabel
        tone="danger"
        theme={theme}
        onPress={dictation.press}
      />
    );
  }
  if (phase.kind === "failed") {
    return (
      <>
        <IconButton icon="RotateCw" label="Retry" showLabel theme={theme} onPress={dictation.press} />
        <IconButton icon="Trash2" label="Discard recording" theme={theme} onPress={dictation.discardRecording} />
      </>
    );
  }
  if (phase.kind === "transcribing") {
    return <IconButton icon="Loader" label="Transcribing…" showLabel={!compact} theme={theme} disabled onPress={() => undefined} />;
  }
  return (
    <IconButton
      icon="Mic"
      label="Dictate"
      showLabel={!compact}
      theme={theme}
      disabled={phase.kind === "starting"}
      onPress={dictation.press}
    />
  );
}

/**
 * The words for the chief of staff, under the quick-action row while there are
 * any or the microphone has opened it. Sending clears it once the daemon has
 * the message; a failure leaves it to send again.
 */
export function DictationBox({
  dictation,
  sender,
  theme,
  compact,
  onSent,
}: {
  dictation: Dictation;
  sender: ChiefSender;
  theme: PluginTheme;
  compact: boolean;
  onSent: () => void;
}) {
  const input = useRef<NativeTextInput>(null);
  const { focusRequest } = dictation;
  useEffect(() => {
    if (focusRequest > 0) input.current?.focus();
  }, [focusRequest]);

  const styles = useMemo(
    () => ({
      row: {
        flexDirection: "row" as const,
        alignItems: "flex-end" as const,
        gap: 6,
        paddingHorizontal: compact ? 12 : 16,
        paddingBottom: 8,
      },
      input: {
        flex: 1,
        minWidth: 0,
        minHeight: 36,
        maxHeight: 160,
        color: theme.colors.foreground,
        fontSize: FONT_SIZE.small,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 6,
        backgroundColor: theme.colors.surface1,
      },
    }),
    [theme, compact],
  );

  if (!dictation.open) return null;
  const text = dictation.draft;
  return (
    <View style={styles.row}>
      <TextInput
        ref={input}
        value={text}
        onChangeText={dictation.setDraft}
        editable={!sender.sending}
        placeholder={
          dictation.records
            ? "Your words land here. Edit them, then send."
            : "Type, or use your keyboard's microphone…"
        }
        placeholderTextColor={theme.colors.foregroundMuted}
        accessibilityLabel="Message to the chief of staff"
        multiline
        style={styles.input}
      />
      <IconButton
        icon="X"
        label="Discard"
        theme={theme}
        disabled={sender.sending}
        onPress={dictation.close}
      />
      <IconButton
        icon="Send"
        label="Send"
        showLabel={!compact}
        tone="accent"
        theme={theme}
        disabled={sender.sending || text.trim() === ""}
        onPress={() => {
          sender.send(text, undefined, () => {
            dictation.sent(text);
            onSent();
          });
        }}
      />
    </View>
  );
}
