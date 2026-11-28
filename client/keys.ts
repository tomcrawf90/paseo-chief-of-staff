import type { NativeSyntheticEvent, TextInputKeyPressEventData } from "react-native";

/**
 * What a key press carries on the web renderer. React Native's type has only
 * `key`; the DOM event underneath also carries the modifier keys.
 */
export type WebKeyPressEvent = NativeSyntheticEvent<
  TextInputKeyPressEventData & {
    shiftKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
    isComposing?: boolean;
    keyCode?: number;
  }
>;

/**
 * Cmd+S on a Mac, Ctrl+S elsewhere — the save every editor has. On the web
 * renderer only; the key press carries the modifier state from the DOM event.
 */
export function isSaveKey(event: WebKeyPressEvent["nativeEvent"]): boolean {
  return (event.key === "s" || event.key === "S") && (event.metaKey === true || event.ctrlKey === true);
}
