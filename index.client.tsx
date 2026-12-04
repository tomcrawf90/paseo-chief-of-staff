import type { PluginClientContext, PluginWorkspaceCommandContext } from "@getpaseo/plugin/client";

import { RosterSurface, bindSettingsOpener } from "./client/roster";
import { AgentPanel, WorkspacePanel } from "./client/panels";
import { ROSTER_SCREEN_ID } from "./client/screen";
import { SettingsScreen } from "./client/settings-screen";
import { CHIEF_PANEL_ID, bindTalker } from "./client/talk";
import { RosterSidebarItem } from "./client/sidebar";
import { askChief, askChiefCommand, type ChiefCommand } from "./shared/roster";

type CommandRpc = PluginWorkspaceCommandContext["rpc"];

/**
 * Every command goes to the chief of staff, never to a worker: it owns intake,
 * and the principal has one person to talk to. An async function rather than an
 * async arrow — Hermes evaluates an async arrow in an eval'd bundle to
 * `undefined`.
 */
async function tellChief(rpc: CommandRpc, text: string): Promise<void> {
  if (text.trim() === "") throw new Error("Say something to the chief of staff: /cos <message>");
  await rpc(askChief, { text });
}

/** Status or Recap, worded by the daemon from its templates; `args` is what followed the command. */
async function requestFromChief(rpc: CommandRpc, command: ChiefCommand, args: string): Promise<void> {
  await rpc(askChiefCommand, { command, args });
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: ROSTER_SCREEN_ID, title: "Chief of Staff", Component: RosterSurface });
  // The board's gear. A surface is given no way to open a settings screen, so
  // the capability is lent to it from here.
  bindSettingsOpener((id) => {
    client.openSettings(id);
  });
  // Talk: the board beside the chief of staff's tab, its composer focused. A
  // surface is given neither call, so they are lent the same way.
  bindTalker({
    openPanel: (id, options) => client.openPanel(id, options),
    composers: (selector) => client.composers(selector),
  });
  client.addSidebarHeaderItem({ id: ROSTER_SCREEN_ID, title: "Chief of Staff", Component: RosterSidebarItem });
  client.addSettingsScreen({ id: "chief-of-staff", title: "Chief of Staff", icon: "Briefcase", Component: SettingsScreen });

  client.addWorkspacePanel({
    id: "chief-of-staff-workspace",
    title: "Chief of Staff",
    icon: "Briefcase",
    context: "workspace",
    locations: ["workspace", "explorer"],
    Component: WorkspacePanel,
  });
  client.addWorkspacePanel({
    id: CHIEF_PANEL_ID,
    title: "Chief of Staff",
    icon: "Briefcase",
    context: "agent",
    locations: ["workspace", "explorer"],
    Component: AgentPanel,
  });

  client.addCommandCenterItem({
    id: "open-chief-of-staff",
    title: "Open Chief of Staff",
    icon: "Briefcase",
    keywords: ["chief of staff", "cos", "team", "workers", "board"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: ROSTER_SCREEN_ID });
    },
  });
  client.addCommandCenterItem({
    id: "chief-of-staff-status",
    title: "Chief of Staff: status",
    icon: "Gauge",
    keywords: ["chief of staff", "cos", "status", "catch up", "digest"],
    context: "global",
    onSelect({ rpc }) {
      void rpc(askChiefCommand, { command: "status", args: "" }).catch((caught: unknown) => {
        console.warn("[chief-of-staff] status could not be asked for:", caught);
      });
    },
  });
  client.addCommandCenterItem({
    id: "chief-of-staff-settings",
    title: "Chief of Staff settings",
    icon: "Settings",
    keywords: ["chief of staff", "cos", "home", "worker model", "agent tools"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("chief-of-staff");
    },
  });

  client.addSlashCommand({
    name: "cos",
    description: "Tell the chief of staff",
    argumentHint: "<message>",
    context: "workspace",
    onSubmit({ args, rpc }) {
      return tellChief(rpc, args);
    },
  });
  client.addSlashCommand({
    name: "cos-status",
    description: "Chief of Staff: where everything stands",
    argumentHint: "[file] [include PRs]",
    context: "workspace",
    onSubmit({ args, rpc }) {
      return requestFromChief(rpc, "status", args);
    },
  });
  client.addSlashCommand({
    name: "cos-recap",
    description: "Chief of Staff: what happened, and what needs your call",
    argumentHint: "",
    context: "workspace",
    onSubmit({ args, rpc }) {
      return requestFromChief(rpc, "recap", args);
    },
  });

  return () => {
    bindSettingsOpener(null);
    bindTalker(null);
  };
}
