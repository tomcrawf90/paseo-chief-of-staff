/**
 * Daemon requests the plugin SDK does not expose, sent over the plugin's own
 * channel to the daemon.
 *
 * A plugin's server half is a forked process whose `PaseoApi` is a
 * `DaemonClient` speaking the ordinary session protocol over IPC: each frame
 * is `{ type: "paseo_frame", isBinary: false, data }`, and `data` is
 * `{ "type": "session", "message": … }` — the same envelope the app sends over
 * its websocket. The daemon admits that session with the owner's permissions,
 * like the app's own. `PaseoApi` wraps only part of that protocol; the rest
 * (clearing an agent's attention, which the app does when you look at an
 * agent, and Paseo's dictation, in `./dictation`) is reachable by writing a
 * well-formed session message to the same channel and listening for the
 * replies that name our own id. The plugin's own client ignores a reply it did
 * not ask for.
 *
 * This is the protocol, not an interface. Checked against 0.9.0 and 0.9.1 for
 * attention, 0.18.2 for dictation; a later daemon that changes a message is
 * answered by a timeout or an error, which the caller reports and survives.
 * Use it only for requests whose failure costs nothing, and never send
 * anything but a complete, valid session message: a malformed frame is a
 * protocol violation, and the daemon closes the socket every other call from
 * this plugin rides on.
 */
import { randomUUID } from "node:crypto";

const DEFAULT_TIMEOUT_MS = 10_000;

/** A session message as the daemon sends it: a `type`, and usually a `payload`. */
export interface SessionMessage {
  type: string;
  payload?: Record<string, unknown> | undefined;
}

/** Where session messages go to and come from: the plugin's IPC channel, or a stand-in in the tests. */
export interface DaemonChannel {
  send(message: { type: string } & Record<string, unknown>): void;
  /** Calls `listener` with every session message the daemon sends this plugin; returns the unsubscribe. */
  listen(listener: (message: SessionMessage) => void): () => void;
}

interface Frame {
  type?: unknown;
  isBinary?: unknown;
  data?: unknown;
}

function sessionMessageOf(raw: unknown): SessionMessage | null {
  const frame = raw as Frame | null;
  if (frame === null || typeof frame !== "object") return null;
  if (frame.type !== "paseo_frame" || frame.isBinary !== false || typeof frame.data !== "string") return null;
  let parsed: { type?: unknown; message?: { type?: unknown; payload?: unknown } };
  try {
    parsed = JSON.parse(frame.data) as typeof parsed;
  } catch {
    return null;
  }
  const message = parsed.message;
  if (parsed.type !== "session" || message === null || typeof message !== "object") return null;
  if (typeof message.type !== "string") return null;
  const payload = message.payload;
  return {
    type: message.type,
    payload: payload !== null && typeof payload === "object" ? (payload as Record<string, unknown>) : undefined,
  };
}

/** The channel this process was forked with, or null when it is not running as a Paseo plugin. */
export function processChannel(): DaemonChannel | null {
  const send = process.send?.bind(process);
  if (send === undefined) return null;
  return {
    send(message) {
      send({ type: "paseo_frame", isBinary: false, data: JSON.stringify({ type: "session", message }) });
    },
    listen(listener) {
      function onMessage(raw: unknown): void {
        const message = sessionMessageOf(raw);
        if (message !== null) listener(message);
      }
      process.on("message", onMessage);
      return () => {
        process.off("message", onMessage);
      };
    },
  };
}

/** The process's channel, or a rejection that says why there is none. */
export function requireChannel(): DaemonChannel {
  const channel = processChannel();
  if (channel === null) {
    throw new Error("This process has no channel to the daemon; it is not running as a Paseo plugin.");
  }
  return channel;
}

/** Sends `message` with a fresh `requestId` and resolves with the payload of the `responseType` reply that carries it. */
export function sendSessionRequest(
  message: { type: string } & Record<string, unknown>,
  responseType: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  let channel: DaemonChannel;
  try {
    channel = requireChannel();
  } catch (error) {
    return Promise.reject(error);
  }
  const requestId = `chief-of-staff-${randomUUID()}`;

  return new Promise((resolve, reject) => {
    function finish(): void {
      clearTimeout(timer);
      stop();
    }
    const stop = channel.listen((reply) => {
      if (reply.type !== responseType || reply.payload?.requestId !== requestId) return;
      finish();
      resolve(reply.payload);
    });
    const timer = setTimeout(() => {
      finish();
      reject(new Error(`The daemon did not answer ${message.type} within ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);

    try {
      channel.send({ ...message, requestId });
    } catch (error) {
      finish();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
