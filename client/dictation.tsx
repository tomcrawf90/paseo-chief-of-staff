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
import { appendTranscript, dictationKey, elapsedLabel, microphoneErrorText } from "./dictation-draft";
import { DictationStream, NOTHING_RECORDED, replayDictation, type DictationRpcs } from "./dictation-stream";
import { createDraftStore } from "./draft";
import { errorText } from "./format";
import { FONT_SIZE } from "./type-scale";
import { IconButton } from "./ui";
import { canRecord, startRecording, type Recording } from "./web";

/** The same slot on `globalThis` as the cards' answers; the keys tell them apart. */
const drafts = createDraftStore(globalThis);

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "recording"; startedAt: number }
  | { kind: "transcribing" }
  /** The transcription failed; what was said is kept, to send again. */
  | { kind: "failed"; chunks: readonly Uint8Array[] };

export interface Dictation {
  /** The renderer can record; otherwise the button opens the box for the keyboard's dictation. */
  records: boolean;
  phase: Phase;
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
  close(): void;
}

export function useDictation(chiefId: string): Dictation {
  const start = useRpc(startDictation);
  const chunk = useRpc(sendDictationChunk);
  const finishRpc = useRpc(finishDictation);
  const cancel = useRpc(cancelDictation);
  const rpcs: DictationRpcs = { start, chunk, finish: finishRpc, cancel };
  const toast = useToast();
  const key = dictationKey(chiefId);
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(key));
  const [opened, setOpened] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [focusRequest, setFocusRequest] = useState(0);
  const [, setTick] = useState(0);
  const recording = useRef<Recording | null>(null);
  const stream = useRef<DictationStream | null>(null);
  const mounted = useRef(true);
  const records = canRecord();

  // Leaving the screen ends a recording, releases the microphone, and drops the stream.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recording.current?.stop();
      recording.current = null;
      stream.current?.cancel();
      stream.current = null;
    };
  }, []);

  // The Stop button counts the seconds.
  useEffect(() => {
    if (phase.kind !== "recording") return;
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  function update(next: Phase): void {
    if (mounted.current) setPhase(next);
  }

  function openBox(): void {
    if (!mounted.current) return;
    setOpened(true);
    setFocusRequest((request) => request + 1);
  }

  /** Puts what was heard in the box, after anything already there. */
  function heard(text: string): void {
    update({ kind: "idle" });
    if (text === "") {
      toast.show("No speech was heard.");
      return;
    }
    drafts.set(key, appendTranscript(drafts.get(key), text));
    openBox();
  }

  function transcribe(job: Promise<string>, chunks: () => readonly Uint8Array[]): void {
    update({ kind: "transcribing" });
    job.then(heard, (caught: unknown) => {
      const message = errorText(caught);
      const kept = chunks();
      if (message === NOTHING_RECORDED || kept.length === 0) {
        toast.show(message);
        update({ kind: "idle" });
        return;
      }
      toast.error(`${message} What you said is kept: press Retry to send it again.`);
      update({ kind: "failed", chunks: kept });
    });
  }

  /** Stops the microphone and turns what it heard into text. */
  function stop(): void {
    const current = stream.current;
    recording.current?.stop();
    recording.current = null;
    stream.current = null;
    if (current === null) return;
    transcribe(current.finish(), () => current.sent);
  }
  // The recorder's limit and the stream's refusal call back long after this render; they need the latest `stop`.
  const stopRef = useRef(stop);
  stopRef.current = stop;

  function begin(): void {
    update({ kind: "starting" });
    const fresh = new DictationStream(rpcs);
    stream.current = fresh;
    // A refusal ("Dictation is off…") ends the recording at once; retrying would only be refused again.
    fresh.ready.catch((caught: unknown) => {
      if (stream.current !== fresh) return;
      recording.current?.stop();
      recording.current = null;
      stream.current = null;
      fresh.cancel();
      toast.error(errorText(caught));
      update({ kind: "idle" });
    });
    startRecording({
      maxSeconds: MAX_DICTATION_SECONDS,
      onSamples: (samples, sampleRate) => fresh.push(samples, sampleRate),
      onLimit: () => {
        toast.show(`Stopped at ${MAX_DICTATION_SECONDS / 60} minutes.`);
        stopRef.current();
      },
    }).then(
      (started) => {
        // The screen went, or the daemon refused, while the browser was asking for the microphone.
        if (!mounted.current || stream.current !== fresh) {
          started.stop();
          return;
        }
        recording.current = started;
        update({ kind: "recording", startedAt: Date.now() });
      },
      (caught: unknown) => {
        if (stream.current === fresh) stream.current = null;
        fresh.cancel();
        toast.error(microphoneErrorText(caught));
        update({ kind: "idle" });
        openBox();
      },
    );
  }

  function press(): void {
    if (!records) {
      openBox();
      return;
    }
    switch (phase.kind) {
      case "idle":
        begin();
        return;
      case "recording":
        stop();
        return;
      case "failed": {
        const chunks = phase.chunks;
        transcribe(replayDictation(rpcs, chunks), () => chunks);
        return;
      }
      default:
        return;
    }
  }

  return {
    records,
    phase,
    draft,
    open: opened || draft !== "",
    focusRequest,
    press,
    discardRecording: () => update({ kind: "idle" }),
    setDraft: (text) => drafts.set(key, text),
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
            dictation.close();
            onSent();
          });
        }}
      />
    </View>
  );
}
