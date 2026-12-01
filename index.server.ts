import type { PluginServerContext } from "@getpaseo/plugin/server";

import { readChiefOfStaffConfig, resolveHome, updateChiefOfStaffConfig } from "./server/config";
import { nameHomeOnce } from "./server/home-name";
import {
  PrincipalSteers,
  exitWorker,
  interruptWorker,
  registerSteerRelay,
  relaunchWorker,
  steerWorker,
} from "./server/team";
import { registerWorkerSeen } from "./server/worker-seen";
import { ReportCache, loadRoster, readAgentTools } from "./server/roster";
import { listDirectory, readTextFile, requireHome, writeTextFile } from "./server/files";
import { CHARTER_FILE, NEW_CHARTER_FILE, acknowledgeCharter, writeNewCharter } from "./server/charter-file";
import { isHomeReady, prepareHome, removeSuggestion } from "./server/home";
import {
  adoptChief,
  askChief,
  commandText,
  compactChief,
  launchChief,
  listCandidates,
  releaseChief,
  restartChief,
} from "./server/chief";
import {
  acknowledgeCharter as acknowledgeCharterRpc,
  adoptChief as adoptChiefRpc,
  askChief as askChiefRpc,
  askChiefCommand as askChiefCommandRpc,
  compactChief as compactChiefRpc,
  compareCharter as compareCharterRpc,
  enableAgentTools,
  exitWorker as exitWorkerRpc,
  interruptWorker as interruptWorkerRpc,
  launchChief as launchChiefRpc,
  listCandidates as listCandidatesRpc,
  loadRoster as loadRosterRpc,
  readConfig,
  relaunchWorker as relaunchWorkerRpc,
  releaseChief as releaseChiefRpc,
  removeSuggestion as removeSuggestionRpc,
  restartChief as restartChiefRpc,
  steerWorker as steerWorkerRpc,
  toggleWatch,
  writeConfig,
} from "./shared/roster";
import { listHomeFiles, readHomeFile, writeHomeFile } from "./shared/files";
import { cancelDictation, finishDictation, sendDictationChunk, startDictation } from "./shared/dictation";
import { requireChannel } from "./server/daemon-session";
import { DictationStreams } from "./server/dictation";
import { startWatches } from "./server/watch-service";
import { displaySettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  const reports = new ReportCache();
  const steers = new PrincipalSteers();
  const dictation = new DictationStreams(requireChannel);
  // The scripts in the home's watches/ folder, run on their schedules; see server/watches.ts.
  const watches = startWatches(server, readChiefOfStaffConfig);

  server.handle(readConfig, async () => {
    const config = await readChiefOfStaffConfig();
    return { config, resolvedHome: resolveHome(config) };
  });
  server.handle(writeConfig, async (patch) => {
    const config = await updateChiefOfStaffConfig(patch);
    const home = resolveHome(config);
    // The charter names the team's model, so a saved change reaches the file
    // at once; a home nobody has launched in yet is left for the launch.
    if (await isHomeReady(home)) await prepareHome(home, config);
    return { config, resolvedHome: home };
  });

  server.handle(loadRosterRpc, async (_input, { paseo }) => {
    watches.remember(paseo);
    const roster = await loadRoster(paseo, await readChiefOfStaffConfig(), reports, () => watches.runner.summaries());
    // A chief of staff launched before the plugin named its home gets its name the first time the board looks.
    const workspaceId = roster.chief?.workspaceId ?? null;
    if (workspaceId !== null && roster.chiefInHome) nameHomeOnce(paseo, workspaceId, roster.home);
    return roster;
  });
  server.handle(enableAgentTools, async (_input, { paseo }) => {
    await paseo.config.patch({ mcp: { injectIntoAgents: true } });
    return { agentTools: (await readAgentTools(paseo)) === true };
  });

  server.handle(launchChiefRpc, (input, { paseo }) => launchChief(paseo, input));
  server.handle(adoptChiefRpc, async ({ agentId }, { paseo }) => ({ config: await adoptChief(paseo, agentId) }));
  server.handle(releaseChiefRpc, async () => ({ config: await releaseChief() }));
  server.handle(restartChiefRpc, (_input, { paseo }) => restartChief(paseo));
  server.handle(compactChiefRpc, async (_input, { paseo }) => ({ agentId: await compactChief(paseo) }));
  server.handle(listCandidatesRpc, (_input, { paseo }) => listCandidates(paseo));
  server.handle(askChiefRpc, async (message, { paseo }) => ({ agentId: await askChief(paseo, message) }));
  server.handle(askChiefCommandRpc, async ({ command, args }, { paseo }) => ({
    agentId: await askChief(paseo, { text: await commandText(command, args) }),
  }));
  // Paseo's own dictation, streamed over the plugin's channel to the daemon; see server/dictation.ts.
  server.handle(startDictation, async () => ({ dictationId: await dictation.start() }));
  server.handle(sendDictationChunk, async ({ dictationId, seq, audio }) => {
    dictation.chunk(dictationId, seq, audio);
    return {};
  });
  server.handle(finishDictation, async ({ dictationId, finalSeq }) => ({
    text: await dictation.finish(dictationId, finalSeq),
  }));
  server.handle(cancelDictation, async ({ dictationId }) => {
    dictation.cancel(dictationId);
    return {};
  });
  server.handle(toggleWatch, async ({ name, enabled }, { paseo }) => {
    watches.remember(paseo);
    await watches.toggle(name, enabled);
    return {};
  });

  server.handle(steerWorkerRpc, async ({ agentId, text }, { paseo }) => {
    await steerWorker(paseo, steers, agentId, text);
    return {};
  });
  server.handle(interruptWorkerRpc, async ({ agentId }, { paseo }) => {
    await interruptWorker(paseo, agentId);
    return {};
  });
  server.handle(exitWorkerRpc, async ({ agentId }, { paseo }) => {
    await exitWorker(paseo, agentId);
    return {};
  });
  server.handle(relaunchWorkerRpc, async ({ agentId, note }, { paseo }) => ({
    agentId: await relaunchWorker(paseo, agentId, note),
  }));

  // The home as files, for the panel's file view. Confined to the home; see server/files.ts.
  async function home(): Promise<string> {
    return requireHome(resolveHome(await readChiefOfStaffConfig()));
  }
  server.handle(listHomeFiles, async ({ path }) => {
    const root = await home();
    return { home: root, ...(await listDirectory(root, path)) };
  });
  server.handle(readHomeFile, async ({ path }) => readTextFile(await home(), path));
  server.handle(writeHomeFile, async (input) => {
    const written = await writeTextFile(await home(), input);
    // The charter's source, saved in the panel, reaches AGENTS.md at once rather than at the next reload.
    if (written.path === CHARTER_FILE) await refreshCharter();
    return written;
  });

  server.handle(removeSuggestionRpc, async (suggestion) => ({
    suggestions: await removeSuggestion(await home(), suggestion),
  }));

  server.handle(compareCharterRpc, async () => ({
    path: (await writeNewCharter(await home())) ? NEW_CHARTER_FILE : null,
  }));
  server.handle(acknowledgeCharterRpc, async () => {
    await acknowledgeCharter(await home());
    return {};
  });

  // Storage lives on the host; registering the definition is what makes the
  // board's `useSettings` reads and writes valid for this installation.
  server.registerSettings(displaySettings);

  const unregisterRelay = registerSteerRelay(server, steers, readChiefOfStaffConfig);
  // A worker whose finish the chief of staff has been told about leaves Paseo's "Ready to review"; see server/worker-seen.ts.
  const unregisterWorkerSeen = registerWorkerSeen(server, readChiefOfStaffConfig);

  // A charter change reaches a home already in use on the next reload, rather
  // than waiting for the next launch. Only a home a launch has prepared: this
  // never creates one.
  void refreshCharter().catch((error: unknown) => {
    console.error("[chief-of-staff] could not rewrite the charter:", error);
  });

  return () => {
    unregisterRelay();
    unregisterWorkerSeen();
    watches.stop();
    dictation.close();
  };
}

async function refreshCharter(): Promise<void> {
  const config = await readChiefOfStaffConfig();
  const home = resolveHome(config);
  if (await isHomeReady(home)) await prepareHome(home, config);
}
