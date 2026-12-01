# AGENTS.md

A Paseo plugin that adds a **Chief of Staff** screen: a board of the team of worker agents one "chief of
staff" agent runs, each in its own git worktree, with quick actions for the chief of staff above it. The
conversation with the chief of staff happens in Paseo itself, in its own agent tab. The plugin's id is
`chief-of-staff`. It is a private fork of an upstream Paseo plugin; the README's *Origin* section has
the lineage and the vocabulary that changed.

`docs/paseo-plugin-constraints.md` covers what every Paseo plugin has to respect: the client/server
bundle split, which side owns a persisted value, the constraints nothing catches at compile time, the
version range and the SDK pin. It is kept from the upstream repository's root `AGENTS.md`, and its
examples that name other plugins refer to that repository. This file covers what is specific to Chief
of Staff.

## Commands

```bash
npm install
npm run typecheck
npm test
npm test -- server/backlog.test.ts     # one file
npm test -- -t "reads every item under the three headings"   # one test by name
paseo plugin reload chief-of-staff     # after any source change
paseo plugin logs chief-of-staff       # load errors and stderr
```

- **A failed reload stays failed.** Paseo does not restore the previous code.
- **Never restart the daemon.** It runs the user's agents.
- CI is `.github/workflows/checks.yml`: the icon check (`.github/scripts/check-lucide-icons.mjs`),
  `npm ci`, the typecheck and the tests. The plugin is private and not published; it is installed from
  a directory, `paseo plugin install /absolute/path/to/checkout`.

## Orientation

| File | What it owns |
| --- | --- |
| `index.server.ts` | Wiring: the RPCs, the display settings document, the steer relay hook, the watch runner, the worker-seen hooks. |
| `index.client.tsx` | Wiring: the screen, sidebar item, two panels, settings screen, ⌘K items, the slash commands. |
| `shared/roster.ts` | Every RPC contract, the card and roster shapes, the daemon config shape, `WORKER_LABELS`, the watch message id prefix. |
| `shared/settings.ts` | The host settings document: column order, folded columns, the poll interval. |
| `shared/files.ts` | The home-as-files RPC contracts: list, read, write. |
| `shared/dictation.ts` | The dictation RPC contracts (start, chunk, finish, cancel) and Paseo's audio format. |
| `templates/` | **Every file the plugin writes into the home**, as Markdown laid out as it lands there, and the parts that go inside them. The chief of staff's behaviour is `templates/data/charter.md`. |
| `server/templates.ts` | Finds `templates/`, through `paseo plugin ls`, since the compiled plugin cannot say where it lives, and reads it. |
| `server/charter.ts` | Renders `AGENTS.md`: the charter's placeholders filled, under its heading note. |
| `server/charter-file.ts` | `data/charter.md`, the principal's copy it is rendered from: follows the plugin until edited. |
| `server/home.ts` | The home directory: writes the charter and records, reads the backlog and project registry. |
| `server/backlog.ts` | `data/backlog.md` → `BacklogItem[]`, `(actions: …)` included. Lenient, because an agent writes the file. |
| `server/suggestions.ts` | `data/suggestions.md` → `Suggestion[]`, the board's next-step buttons, taking one out, and the dismissed list that hides it after. Lenient, likewise. |
| `server/worker-report.ts` | A worker's closing status line (`done: PR …`) → state and text. |
| `server/roster.ts` | The board: chief of staff, team by label, backlog, status lines → cards in columns. |
| `server/chief.ts` | Launching, adopting, releasing, compacting and restarting the chief of staff; carrying the principal's words to it. |
| `server/team.ts` | Steer, interrupt, end, relaunch one worker; the relay that tells the chief of staff about a steer. |
| `server/turn.ts` | The turn an `agent.turn.after` is about, read back from the agent's timeline. |
| `server/worker-seen.ts` | Clears a worker's "finished" flag once a later chief-of-staff turn has completed. |
| `server/daemon-session.ts` | Raw session messages over the plugin's channel: clearing an agent's attention, and the channel dictation uses. |
| `server/dictation.ts` | Paseo's own dictation streams, run for the board over that channel. |
| `server/watches.ts` | The watch runner: the minute timer, runs, the queue, `<chief-of-staff-watch>` notes, `watches.json`. |
| `server/watch-service.ts` | The runner wired to Paseo: the kept Paseo handle, delivery to the chief of staff, the on/off switch. |
| `server/watch-files.ts` | `watches/`: which files are watches, their `schedule:` line, seeding the built-ins. |
| `server/watch-schedule.ts` | A crontab line → `Schedule`, and whether a local minute matches it. Pure. |
| `server/watch-run.ts` | One script run: its own process group, a timeout, stdout capped, stderr's tail. |
| `server/send.ts` | Sending to an agent without interrupting its turn where the provider allows (`"steer"`). |
| `server/files.ts` | The home as files: list, read, write, confined to the home and saved against the version opened. |
| `server/cli.ts` | `paseo stop` and `paseo project rename`, for what the SDK does not have. |
| `server/home-name.ts` | Names the home's project and workspace "Chief of Staff" instead of the folder's "home". |
| `server/config.ts` | `$PASEO_HOME/plugin-data/chief-of-staff/config.json`, read on every call; the default home. |
| `server/data-dir.ts` | `$PASEO_HOME/plugin-data/chief-of-staff/`, the one directory the daemon writes its own files to. |
| `server/serialize.ts` | Runs the config update and each home file's save one at a time, per file. |
| `server/host-types.ts` | Paseo types projected out of `@getpaseo/plugin`; see *npm packages* in `docs/paseo-plugin-constraints.md`. |
| `server/sdk-types.ts` | The check that the SDK's types resolved rather than degrading to `any`. Imported by nothing. |
| `server/host-imports.test.ts` | Fails on any import reachable from an entry that the host does not provide. |
| `server/isolation.test.ts` | Pins every path the plugin derives away from the upstream plugin's, which can run on the same daemon. |
| `client/roster.tsx` | The screen: header, banners, the Team/Files pane, compact tabs, the shared roster query, the "Sent" toast; Talk's press; docked in the chief of staff's agent panel. |
| `client/screen.ts` | The screen's id, and the count of working and idle workers on its sidebar row. Pure. |
| `client/sidebar.tsx` | The sidebar item: the Chief of Staff row and its badge. |
| `client/chief-bar.tsx` | The quick-action row under the header: Status, Recap, the microphone, Talk and `ChiefControls`, and the dictation box under them; docked, without the microphone and Talk. |
| `client/chief-controls.tsx` | The context meter, Compact and Restart (with its confirmation), at the end of the quick-action row, after what the row puts first (the microphone and Talk). |
| `client/dictation.tsx` | Dictate: the microphone button and the box the words land in, hosting the controller. |
| `client/dictation-controller.ts` | What the microphone does: recording, transcribing, failing and retrying, every way each ends. Pure. |
| `client/dictation-stream.ts` | One dictation from samples to transcript: chunks a second at a time, kept for a retry, failures reported at once. |
| `client/dictation-draft.ts` | The dictation box's text (a second take, what is left after a send), the timer, the microphone's errors in words, the kept recordings. Pure. |
| `client/talk.ts` | Talk: the board in the explorer beside the chief of staff's tab, its composer focused; when the board offers it. The calls are lent by the entry. |
| `client/pcm.ts` | Samples into 16 kHz 16-bit PCM, and base64. Pure. |
| `client/web.ts` | The microphone, on the web renderer only; the one module that touches browser globals. |
| `client/context-meter.tsx` | How full the chief of staff's context is: Paseo's ring, built from views; the numbers in a tooltip. |
| `client/chief-send.ts` | Sending to the chief of staff (Status, Recap, dictation, a suggestion, a card's answer) one message at a time. |
| `client/use-timeline.ts` | An agent's timeline tail and its snapshot, re-read after each pause in the stream. |
| `client/board.tsx`, `client/card.tsx` | The columns, and one card with its actions. |
| `client/card-answer.ts` | A card's `(actions: …)` buttons and a held card's Answer box: what they send, the kept drafts. Pure. |
| `client/draft.ts` | The Answer boxes' unsent text, kept on `globalThis` across reloads. |
| `client/suggestions.tsx` | The chief of staff's suggestions as buttons: a card on the wide board, a tab on a phone. |
| `client/suggestion-removals.ts` | Which suggestions have a removal on its way, by label and prompt. Pure. |
| `client/suggestion-fold.ts` | Whether a folded suggestion card cuts its text, measured against an invisible twin. Pure. |
| `client/watches.tsx` | The Watches card: each watch's schedule, last run and output, and its on/off switch. |
| `client/worker.tsx` | Watch: one worker's card beside its live transcript, in the board's place. |
| `client/activity-rows.ts` | Timeline entries → Watch rows, machinery kept: reasoning, tool detail, the latest plan. Pure. |
| `client/transcript-rows.ts` | What the timeline views share: the types, row keys, the one line an injected note folds to. Pure. |
| `client/follow-end.ts` | A streaming transcript that follows its end, brings a new request into view, jumps back. |
| `client/permission-card.tsx` | What a worker is waiting on (a question, a permission, a plan), answered in Watch. |
| `client/questions.ts` | The question form's rules, ported from Paseo's own card. Pure. |
| `client/files.tsx` | The Files view: the home's folders, a text editor, a Markdown preview. |
| `client/open-file.ts` | The file open in the Files view, and what a save changes about it. Pure. |
| `client/keyboard.ts` | How far the on-screen keyboard covers a view, measured in window coordinates. |
| `client/keys.ts` | Cmd/Ctrl+S in the Files editor, on the web renderer. Pure. |
| `client/launch.tsx` | What shows before there is a chief of staff: launch one, or adopt a running agent. |
| `client/panels.tsx` | The workspace and agent panels: the worker's card beside its own tab, and the board, docked, beside the chief of staff's. |
| `client/settings-screen.tsx` | Settings › Plugins › Chief of Staff. |
| `client/models.ts` | Every selectable model of every available provider, as `provider/model`. |
| `client/option-picker.tsx` | A copy of the upstream `herald` plugin's searchable picker, for the model lists. |
| `client/markdown.tsx` | A small Markdown renderer: Markdown previews in Files, and agent text in Watch and the permission card. |
| `client/markdown-parse.ts` | The renderer's blocks. Pure. |
| `client/file-links.ts` | The renderer's inline tokens: bold, code and links. Pure. |
| `client/format.ts` | Labels, tones, grouping and ordering of cards and columns, `errorText`. |
| `client/type-scale.ts` | Every font size, by role, at Paseo's default sizes; the one file to change when the theme carries Paseo's font setting. |
| `client/ui.tsx` | The few drawn pieces every view shares: buttons, banners, chips, the segmented switch, the spinner, the jump-to-end button. |

## The plugin never dispatches a worker

The chief of staff does, with **Paseo's own MCP tools**: `create_workspace` for the worktree,
`create_agent` for the worker, `send_agent_prompt` to steer, `archive_agent` to clean up. The plugin
gives it a home and a charter, starts it, carries the principal's words to it, and draws the result.
That was the upstream ports' rule too, and it keeps authority in one place: the chief of staff owns
intake, the brief and the backlog.

What that costs:

- **Paseo's agent tools must be on**: `daemon.mcp.injectIntoAgents`, **off by default** in Paseo. The
  board reads it through `paseo.config.get()` and offers a button that patches it on. A session gets
  its tool set when it starts or resumes, so a chief of staff launched before the switch needs a reload.
- **The charter is a contract with a model, not with code.** A weaker model can misuse the tools (a
  Haiku chief of staff on the test daemon tried to run `mcp__paseo__list_agents` as a shell command),
  which is why the charter names the tools and says outright that they are never shell commands.

## Supervision is Paseo's, not ours

The original distro's "zero-token supervision" was a bash watcher sleeping on status files. Paseo
already has it: when an agent creates or prompts another through the MCP tools with `notifyOnFinish`
(on by default for agent-scoped calls), the daemon sends the creator a `<paseo-system>` note when the
child finishes, errors, is closed or asks for a permission, with the child's last message, delivered
with the same `activeTurnBehavior: "steer"` described under *Sending without interrupting*. The charter
tells the chief of staff to keep it on and to read the worker's **status line**, the last line of that
message.

Two gaps, and what fills them:

- **A turn the principal started from the board** was prompted by nobody Paseo knows to notify.
  `registerSteerRelay` remembers each steer (`PrincipalSteers`, in memory, an hour at most) and sends
  the chief of staff a `<chief-of-staff-board>` note with what was said and answered, on the first
  `agent.turn.after` whose turn **contains** the steer as a user message, and never on a cancelled
  one. The event carries no history (its `timeline` has been empty since Paseo 0.13, and off the SDK's
  types since 0.16), so `server/turn.ts` reads the latest whole turn back, only while a steer is
  waiting. The first turn to end is not always the answer: the one that was running may end first, and
  a provider that cannot steer cancels it. A steer whose send failed is taken back, so it is never
  relayed as said.
- **Nothing wakes a chief of staff whose team went quiet.** The charter has it keep one
  `create_heartbeat` while work is under way.

The notification watches once per prompt. A worker prompted by hand in its own tab is not watched by
anyone; the heartbeat is what catches it.

## Sending without interrupting

`PaseoAgentHandle.send` **interrupts a running turn by default.** For the chief of staff that is wrong,
since it may be halfway through a dispatch, so `server/send.ts` sets `activeTurnBehavior: "steer"`,
which the SDK declares since 0.11 (`PaseoAgentSendOptions` is the daemon client's
`SendMessageOptions`). Everything the plugin sends goes through it.

"Steer" is only as gentle as the provider. The message joins the running turn where the provider can
take one mid-turn; where it cannot, the daemon's `steerOrReplaceActiveTurn` **cancels** the turn and
starts a new one from the message. That is the same path Paseo's own finish notifications take, so it
is no worse than what the chief of staff already lives with, but it is not a guarantee, and it is why
the steer relay above cannot assume the first `agent.turn.after` after a steer is the answer to it.

## The team is found by label

The charter tells the chief of staff to create every worker with the labels in `WORKER_LABELS`
(`shared/roster.ts`: `chief-of-staff.role` set to `WORKER_LABELS.workerRole`, currently `worker`, plus
`chief-of-staff.task`, `chief-of-staff.kind` and `chief-of-staff.project`), and the board lists
`agents.list({ filter: { labels: { "chief-of-staff.role": "worker" } } })`. The charter imports the same
object, so the two cannot drift. A worker created without them is invisible to the board, which is the
first thing to check when the board is empty and the chief of staff says otherwise.

A card joins a worker to its backlog line by the task label, or by the `(agent: …)` the line records;
whatever is left on either side is a card of its own.

**The chief of staff itself is found only by `config.chiefAgentId`.** It is labelled
`chief-of-staff.role=chief-of-staff` at launch, for `paseo ls --label`, but the label is not consulted:
the SDK cannot take a label off, so falling back to it would bring a released chief of staff straight
back.

## Status lines are read on the daemon, cached by `updatedAt`

`ReportCache` fetches a worker's timeline tail only when its `updatedAt` has moved and it is not
mid-turn, so a poll every few seconds costs one agent listing and nothing else while the team is
quiet. `closingText` joins the assistant messages at the very end (a streamed reply arrives in pieces
that split anywhere, even mid-word) and `parseWorkerReport` looks for the status line only in the last
few lines, so "the build is done: …" earlier in a message is not a report.

Columns: a pending permission, an error or a running turn win (blocked, failed, working); once the
turn has ended the status line decides; an ended turn with no status line is **Idle**. So is a `done:`
or `resolved:` one: **Done** is for work the backlog records as Done, and a worker that has reported
done is still alive and In flight until the chief of staff lands it and moves the item. Its card keeps
the status line and the item's hold, so "Done: PR …" still reads on it from the Idle column.

The board draws only columns with a card in them, folded or not (`client/board.tsx`); the wide layout puts
the shown ones in `boardRows` (one row up to three, two past that, the extra in the second) after the
suggestions card when there is one (`boardItems`), which counts as a column there but never folds or
moves. The saved `columnOrder` still holds all seven. A header's arrows reorder the *shown* columns
(`moveColumn` with `shown`): the moved column hops past any hidden neighbour to land beside the next
shown one, and the hidden ones keep their place relative to each other, so a press always moves
something on screen and no column's slot is lost while it is empty.

## The chief of staff is told it lives in Paseo

Charter §0 says what the chief of staff cannot work out for itself: that it runs inside Paseo, and
that Paseo, not its memory or its records, is where the principal's projects, workspaces, agents,
providers and schedules are. It names both ways in: the MCP tools for acting on the team, and the
`paseo` CLI for looking things up, with the exact commands. Without it a chief of staff asked "which
projects do you know?" answered from `data/projects.md` alone. So the registry holds only each
project's delivery mode; which projects exist is `paseo project ls`.

The team is listed with `paseo ls -g --label chief-of-staff.role=worker`, not the MCP `list_agents`: that
tool defaults to the last 48 hours and 50 agents, and a worker older than that would silently drop out
of the chief of staff's view. Agents get `PASEO_CLI`, `PASEO_HOME` and their own `PASEO_AGENT_ID` in
their environment (seen on 0.9.1), which is what the charter points at.

## The templates

**No text the plugin writes into the home, or says to the chief of staff, lives in code.**
`templates/` holds, in three places:

- **The home's files**, laid out as they land there: `AGENTS.md`, `icon.svg`, `data/principal.md` and
  the other records, `data/charter.md` with its note, `data/charter.new.md`, and `watches/` with the
  built-in watches and the folder's README.
- **`parts/`**: the sentences that fill `{{workerProviderRule}}` and `{{workerModeRule}}` in the
  charter, one for a setting left open and one for a setting chosen (`templates/parts/worker-provider-open.md`,
  `templates/parts/worker-provider-chosen.md`, `templates/parts/worker-mode-open.md`,
  `templates/parts/worker-mode-chosen.md`).
- **`messages/`**: everything the plugin sends the chief of staff: the note a restart adds after the
  opening, the Relaunch request, the note relaying a Steer (with the words for an answer that was too
  long or never came), and Status and Recap (`templates/messages/status.md`, `templates/messages/recap.md`), each with a
  second form (`templates/messages/status-args.md`, `templates/messages/recap-args.md`) for words typed after the slash command. A template cannot
  branch, so a message that reads differently when something is missing is two files. Status and
  Recap are worded on the daemon, since the app cannot read the plugin's files, so the buttons, ⌘K and
  the slash commands send `chief-of-staff.chief.command` with the command's name and what followed it,
  and `commandText` picks the template. A watch message has no wrapper: it is `templates/messages/watch-output.md`
  and `templates/messages/watch-failed.md` blocks one after another, led by
  `templates/messages/watch-dropped.md`'s self-closing
  `<chief-of-staff-watch-dropped count="N"/>` when a full queue dropped some.

`TEMPLATES` in `server/templates.ts` names every one, and `server/templates.test.ts` fails if the folder and
that list disagree, or if `package.json`'s `files` stops listing the folder (kept from upstream, where
a top-level directory `files` did not name was left out of the npm package).

HTML comments in a template are notes for whoever edits it. Where a template becomes a message or a
part of another file, `withoutNotes` leaves them out, so each part and message starts with a note
saying where it goes and what its placeholders are; where a template is copied into the home as a
file, its notes go with it and speak to the principal. Placeholders are `{{name}}` throughout, filled
by `fill` in a single pass, which leaves any name it was not given alone and never reads a filled-in
value for placeholders: a worker's answer relayed through a Steer can say `{{title}}` and arrives as
written.

**Finding the folder is the one hard part.** Paseo compiles the server half into one CommonJS script
and evaluates it from memory: `import.meta` is an empty object in it (esbuild's CommonJS output), the
process runs in the daemon's directory, and nothing in the plugin API names the plugin's. The daemon
knows, and `paseo plugin ls --json` says (the folder of a directory install, and for an npm install
the package itself, inside the daemon's `node_modules`), so `templatesDirectory` asks it, once per
process, through the same CLI lookup as `paseo stop`. In the tests, where the code runs from its own
files, `import.meta.url` is real and the folder beside it is used. A failed lookup is not kept; the
next call tries again.

Templates are read once per process, so a changed template reaches a home in use on the next reload,
and only as far as the home takes it: the charter is re-rendered, an untouched `data/charter.md`
follows, and a record the home already has is never rewritten.

Checked upstream, before the fork, on a throwaway 0.9.1 daemon from the packed tarball, unpacked and
installed as a directory: a home got every file, `AGENTS.md` with no placeholder left; and on the real
daemon a reload rendered the same `AGENTS.md`, byte for byte, as the charter held in code before the
move.

## The home

`server/home.ts` writes `AGENTS.md` (the charter, **rendered from `data/charter.md` on every launch,
every settings save, every plugin start and every save of that file in the Files view**: it names the
team's model, and a charter change should reach a home in use without a relaunch; a running chief of
staff still has to be asked to re-read it) and creates `data/principal.md`, `projects.md`,
`backlog.md`, `suggestions.md`, `suggestions-dismissed.md`, `learnings.md` and `opening.md` only when
missing, so a relaunch never loses a record. `data/principal.md` is the principal's to edit and
outranks the charter below its hard rules; that is where customisation that should survive an upgrade
goes.

**The default home is `$PASEO_HOME/plugin-data/chief-of-staff/home`.** Everything the daemon keeps is
under `$PASEO_HOME/plugin-data/chief-of-staff/` (`server/data-dir.ts`), never under Paseo's install root
`$PASEO_HOME/plugins/<id>/`, which `paseo plugin remove` deletes (see *Which side owns a persisted value*
in `docs/paseo-plugin-constraints.md`). Upstream carried a start-up move out of `plugins/<id>/`; this
fork never stored anything there, so that move was removed rather than renamed. A home the config names
elsewhere is never touched.
`server/isolation.test.ts` checks that none of these paths can reach the upstream plugin's files.

There is **no `CLAUDE.md`** in the home. Claude Code and Codex both read `AGENTS.md`, and a `CLAUDE.md`
importing it risks the charter twice in every turn. The opening asks the agent to read the file if it
is not already in its instructions, for a harness that reads neither.

**The opening is the principal's.** A new chief of staff's first message, what it is told at launch
and at restart before the principal has said anything, is `data/opening.md`, written once with the
plugin's own wording (`templates/data/opening.md`) and read at every launch by `readOpening`. It is a
file in the home rather than a setting because it sits with the principal's other records, is edited
in the Files view, and survives an upgrade. HTML comments are notes to the principal and are left
out, which is where the file explains itself; a file with nothing else in it (emptied, or deleted and
not yet rewritten) gives the template's wording, so a chief of staff is never started with nothing to
act on. A restart appends its note (`templates/messages/restart-note.md`) after it: the heartbeat that
note asks for is not optional, so it does not depend on what the principal wrote. The charter's
records table marks the file as the principal's, so the chief of staff leaves it alone. An existing
home gets the file on the next plugin start, like any missing record.

**The charter is the principal's to edit, too.** `AGENTS.md` is rendered, so an edit there is lost at
the next reload; it is rendered from `data/charter.md`, which starts as `templates/data/charter.md`
(the plugin's charter under a note) and is the file to edit. The note lists the placeholders and
records a fingerprint of the plugin charter the copy was taken from, and that fingerprint is how
`syncCharter` (`server/charter-file.ts`) tells the two cases apart when a new plugin version changes
the charter:

- **Untouched**: the copy still matches its fingerprint, so the principal never edited it. It is
  replaced with the new charter: a home nobody customised keeps getting the plugin's improvements.
- **Edited**: the principal's text is kept and rendered. If the plugin's charter has changed since
  the version the edit started from, the new one is written beside it as `data/charter.new.md` and the
  board shows a notice with **Compare**, which opens that file in the Files view
  (`chief-of-staff.charter.compare` writes it first, so it is there even for a copy the sync has not
  seen yet), and **Done**, which moves the fingerprint on and removes the file
  (`chief-of-staff.charter.acknowledge`). Done restores the note if the principal deleted it; a copy
  without one counts as edited from nothing, so every plugin charter is news to it.

An emptied or deleted copy goes back to the plugin's charter. HTML comments are notes, left out of both
`AGENTS.md` and the comparison, so the fingerprint is of the words alone and a note of the principal's
own does not count as an edit. The board reads the state on every poll (`readCharterState`, one small
file); only a sync or the two calls write. The charter's records table tells the chief of staff that
both files are the principal's.

The backlog format is the contract between an agent and `server/backlog.ts`. Changing one means
changing both, and the parser stays lenient: unknown groups are ignored, a line it cannot read is
skipped, and `(since …)` is accepted without the colon because that is how the charter spells it. The
charter's `kind` tokens are `build`, `research` and `decision`; the parser keeps whatever it finds.

**A title never changes** (charter §2). In a demo dry run a chief of staff waiting for the word to land
two local branches wrote "…, ready in branch cos/…, awaiting approval to land" into both titles, and the
cards grew with them. The charter now says where status lives: the section, the worker's status line,
and `(hold: …)` for anything waiting on the principal, which the card shows as "Your call".

## Watches run on the plugin's own clock

A watch is an executable script in the home's `watches/` folder that declares a crontab schedule in a
comment near its top (`server/watch-files.ts` says exactly which files count, and
`templates/watches/README.md` is the principal's documentation, env vars included). `WatchRunner`
(`server/watches.ts`) ticks on every minute's boundary and runs whatever is due, enabled and valid.
Paseo's own schedules are no use here: each fire prompts an agent, and a watch's usual run should cost
nothing. The schedule is read in the daemon's local time, and a minute the daemon missed is not made
up.

**Output goes to the chief of staff only between turns.** Non-empty stdout is queued; a flush sends the
whole queue as one message, from `templates/messages/watch-*.md`, through `sendWithoutInterrupting`. It
waits while the chief of staff is `running` or `initializing`, or absent, and asks Paseo afresh before
every send, never assuming, since a note sent into a newer turn can replace that turn where the
provider cannot steer. The chief of staff's own `agent.turn.after` tries the queue 1, 5 and 15 seconds
later (`flushAfterTurn`: its snapshot can still say running for a moment, and a worker's finish note
may start a turn at once), and every tick tries again. The queue holds `MAX_QUEUED` and counts what it
drops, and one message holds at most `MAX_MESSAGE_CHARS` (32,000), tags included: `fitWatchNote` keeps
the newest blocks that fit and drops the oldest whole, counting them in the same
`<chief-of-staff-watch-dropped>` tag and marking their watches `dropped` on the card. The newest block
always goes; two blocks at the 16,000 cap come to a little over 32,000 with their tags and marker, so
only one is certain. **A run is one block**, everything it printed, never a turn per line, and **a
message carries nothing of the plugin's**: just `<chief-of-staff-watch name=… ran=…>` blocks one after
another, oldest first, with the plugin's own facts (a `failed=` block, a leading
`<chief-of-staff-watch-dropped count="N"/>`). How output is to be read is the script's to say: charter
§7 has the chief of staff take a script's own instructions as the principal's, since the principal
approved the script, and what it marks as quoted from others as information only, so a script that
relays outside text has to mark it (`pr-watch` prints its own line saying the text it takes from
GitHub, such as titles, check names, reviews and comments, is other people's, and prints every piece of
it JSON-quoted, so a hostile title cannot pass for a line of the script's own).

**What a script prints cannot write a tag.** `quoted` (`server/watches.ts`) turns the `<` of anything
tag-shaped into `&lt;`, stdout and stderr alike: not only the watch's own tags but
`<chief-of-staff-board>`, `<paseo-system>` and whatever envelope comes next, since the charter tells the
chief of staff to trust those.

A watch message also goes out with a `messageId` starting `chief-of-staff-watch-`
(`WATCH_MESSAGE_ID_PREFIX`), which the daemon records as the timeline item's `clientMessageId`
(`agent-prompt.ts` in Paseo). When the screen had a chat, that id was a second defence: the chat folded
a message into one line naming the watches only when it carried the id, so the principal's own words,
even a pasted watch block, were never hidden. No view here draws the chief of staff's transcript now,
and watch messages go only to it, so the fold no longer protects anything; `injectedSummary` and
`watchSummary` (`client/transcript-rows.ts`) still apply the same rule for the transcripts Watch draws
(`client/activity-rows.ts`), where `<paseo-system>` and `<chief-of-staff-board>` notes are recognised by
their text alone.

**The timer has no Paseo handle of its own.** The plugin API passes `paseo` only to RPC handlers and
hooks, but it is one object per plugin process (`plugin-process.ts` in Paseo creates it once), so
`server/watch-service.ts` keeps the first it sees from `chief-of-staff.roster.load`, the toggle RPC,
or any agent's `agent.turn.before`/`agent.turn.after`. Until then, after a plugin start, watches run and
their output waits.

What the card shows and the queue itself are in `$PASEO_HOME/plugin-data/chief-of-staff/watches.json`,
so a reload neither loses an output the script has already moved past (the PR watch's baseline has
advanced) nor reports a failure twice. A failure (non-zero exit, timeout, a script that will not start)
is queued once, with stderr's tail, and marks the watch `failing` until a run succeeds; its stdout is
not sent. A run is its own process group (`detached`), so a timeout's SIGTERM, and SIGKILL two seconds
later, reach its `gh`; the SIGKILL fires even when the script itself has exited, since a child that
ignores SIGTERM and has closed its pipes outlives it. A plugin stop aborts running scripts the same
way, and starts nothing after, even from a tick already under way (`runWatchScript` checks an
already-aborted signal before spawning). A watch still running when it is due again is skipped, not
queued.

**On and off is the daemon's config** (`disabledWatches`), not a settings document: the runner acts on
it, and a toggle from the card is `chief-of-staff.watch.toggle`, read and written under `serialized` so
two quick presses cannot undo each other. The script is never touched.

**Built-in watches follow the plugin until edited**, like `data/charter.md`: each carries a
`chief-of-staff-watch <fingerprint>` comment, and `seedWatches` (on `prepareHome` and every tick)
rewrites an untouched copy of an older version and keeps an edited one; the card says when the
plugin's has moved on, and deleting the file takes it. A deleted built-in is written again, which is
why the card's switch is the way to silence one. `pr-watch` is Node, with only dynamic `import()`s, so
it runs whether Node treats the extensionless file as CommonJS or ESM; its test
(`server/pr-watch.test.ts`) seeds it into a temporary home and runs it against a stand-in `gh` on a
`PATH` of its own. It skips the backlog's `## Done` section, subsections included, and comments by the
account `gh` is logged in as, which covers the team's and the principal's own. It has to finish inside
the runner's two minutes, so it looks up four pull requests at a time, starts none after a 70-second
budget, and takes the least recently checked first, saving what it checked: a long or slow backlog is
covered over a few runs instead of timing out on every one.

The card sits after the columns in `boardItems`, and on a phone at the foot of the Team tab rather than
in a tab of its own: it is looked at now and then, and another tab does not fit a phone's width. A
watch's name opens its script (`watchPath`, the same `watches/` the server reads) through the screen's
`openFile`, the charter Compare's way into the Files view: the Files tab on a phone, the Files pane
otherwise.

## Suggestions are the chief of staff's, and a press sends one

`data/suggestions.md` is what the principal might do next (`- <label> :: <prompt>`, one per line), and
the chief of staff rewrites it whenever that changes (charter §2 and §9). The board reads it with the
roster on every poll (`parseSuggestions`): notes are left out, a line without a label and a prompt
either side of the first `::` is skipped, and at most `MAX_SUGGESTIONS` are kept. Nothing in code
writes a suggestion; an empty or missing file draws no card and no tab.

The one thing code does to the file is take a suggestion out, for a card's trash button
(`chief-of-staff.suggestion.remove`, `removeSuggestion` in `server/home.ts`). It is found by the label
and prompt the board showed, not by position, because the chief of staff may have rewritten the list
since the board loaded it. Parsing and removal share one scanner (`scan` in `server/suggestions.ts`)
that takes notes out of the whole text, as the board always has, while remembering each visible
character's offset in the file: a note that splits a suggestion across lines is read the way the board
reads it, and removal deletes only that suggestion's own characters and its line break, never a note's
bytes; deleting the whole physical line could take a `<!--` with it and bring what the note hid onto
the board. A suggestion the file no longer has writes nothing. The write is `replaceTextIfUnchanged` in
`server/files.ts`: confined to the home, staged and renamed, and refused with `FileChangedError` unless
the file still reads exactly as it did (by content, since two writes in one millisecond share an
mtime), checked before staging and again just before the rename. A refusal is the chief of staff
writing at the same moment, and the removal starts over from its version, `REMOVE_ATTEMPTS` times at
most. A write landing between that last check and the rename is still lost: a rename cannot compare and
swap. The Files view's own saves get the same second check, by modification time. The RPC answers with
the list left, which the board puts in the roster query at once.

**A removal is remembered, because deleting the line alone does not stick.** The chief of staff
rewrites the whole file from its records, and nothing in them said the principal had removed a
suggestion, so one kept on the backlog came straight back, again and again. So before the line goes,
`recordDismissal` appends it to `data/suggestions-dismissed.md` as
`- <label> :: <prompt> (dismissed YYYY-MM-DD)`, the newest `MAX_DISMISSED` (50) kept and each prompt
once, by its latest dismissal, written the same staged, compare-before-rename way and started over
when two removals race. The board leaves out of `data/suggestions.md` any suggestion whose prompt
matches a dismissed one, whitespace collapsed, before counting to `MAX_SUGGESTIONS`, and never edits
the file to do it. Recording comes first, so a removal that then fails still hides the card. Charter §2
has the chief of staff read the file before every rewrite, never write a dismissed suggestion again,
and say in new words what changed when one should come back (a new pull request, new commits, a new
decision), which the board shows, since the prompt no longer matches. The file is a record from its
template, so an existing home gets it on the next plugin start, and the principal lets a suggestion
back by deleting its line there. Upstream, a sibling port in gpambrozio/bb-plugins kept the same file
in the same line shape and the two were changed together; this fork is not bound to it. Pressing a card
is acting on it, not dismissing it: the send never reaches this code, so nothing is recorded.

On the card, the trash is a sibling of the send `Pressable` rather than inside it, so pressing it can
never press the card. A removal on its way shuts that card by label and prompt, not position
(`client/suggestion-removals.ts`), since a poll can move it; identical twins wait together, and the
gate is checked synchronously, so two presses before a redraw start one removal. The gate is in module
scope, like the send gate, because the list unmounts on a phone's tab switch and on the wide layout's
Team/Files switch while a request can still be out.

A button sends its prompt to the chief of staff at once, and a "Sent to the chief of staff." toast
says so once the daemon has it; the reply is in the chief of staff's tab in Paseo. The send goes
through `useChiefSender` (`client/chief-send.ts`), which Status and Recap go through too, so a
suggestion is the same `chief-of-staff.chief.ask` with the same failure toast, and a chief of staff
mid-turn gets it the way `server/send.ts` delivers any message. The sender's gate (one message on its
way at a time) is per chief of staff in module scope, not in component state, because the screen's
buttons, the quick-action row and the panels all read it, and a phone switching tabs unmounts the list
mid-send; the buttons are disabled while it is shut, and a double press that gets in before the
re-render is refused by it. A phone left on the Suggestions tab when the list empties switches to Team.

Only a card's main button sends. The chevron that opens the whole suggestion and the trash are its
siblings, not its children, so neither can press it. The chevron shows only when the folded card cuts
its label or prompt, and React Native cannot say that portably (`onTextLayout` is absent on the web
renderer and reports the whole text on iOS), so the card lays the same text out unclamped, invisible
and at the same width, and compares the two `onLayout` heights (`client/suggestion-fold.ts`). Until
both are in, the chevron shows.

## A held card answers "Your call"

A backlog line can carry `(actions: <label> => <prompt> | …)`, the principal's likely answers, which
charter §2 has the chief of staff write on every `(hold: …)` item. The card draws each as a button
under its "Your call" line (on any card that has them, held or not, open or folded) and a held card
adds an Answer box that sends `<id> — <title>: <typed text>` (`answerText`). Both go through the
board's sender, the one a suggestion uses (`ChiefAsk`, built from `useChiefSender` in `client/roster.tsx`
and in the panels), so they share its one message at a time, its failure toast and the "Sent to the chief
of staff." toast. An answer lives in the draft store on `globalThis` (`client/draft.ts`, `answerKey`),
since a card remounts when it changes column. It stays in the box, which is disabled while any message
is on its way, until the daemon has taken it, and is cleared then (`submitAnswer`'s `onSent`) whether
the card is mounted or not; a failure leaves it to send again. Clearing as the send started and
putting it back on failure was the first version; the disabled box fixed a review finding that words
typed while an answer was on its way were wiped when that answer landed.

**The Answer box is outside the card's `Pressable`**, at the card's foot. react-native-web fires a
`Pressable`'s `onPress` from the DOM `click`, which bubbles up from a `TextInput` inside it, so a click
into a box inside the card opened or folded the card (checked in Chromium through react-native-web). A
`View` claiming the responder does not stop it. A button inside is fine: an inner `Pressable` takes the
click. The Steer and Relaunch boxes are still inside, and on a compact web layout, where they are not
focused for you, clicking into one folds the card and hides it.

The field is the one backlog group whose value may hold parentheses and URLs, so `takeActions`
(`server/backlog.ts`) takes it out of the line before anything else is read. Only an `(actions:`
outside every other parenthesis is a field; one inside `(hold: …)` or a note is that group's text, and
a stray `)` outside any group is ignored. It runs from `(actions:`, any case, to its matching `)`; a
backslash makes `\`, `|`, `(` and `)` literal and is kept before anything else (`C:\Users`); every
unescaped `|` separates buttons, spaced or not; a button splits at its first ` => `, and one with no
arrow, label or prompt is skipped. An unclosed field runs to the end of the line and gives no buttons,
and only the first field gives any; later ones are taken out all the same. Upstream, the sibling port
in gpambrozio/bb-plugins parsed the same field with the same function, tests and charter paragraph;
this fork is not bound to it.

## The screen, its quick-action row and its sidebar row

The screen and the sidebar header item share the id `roster` (`ROSTER_SCREEN_ID` in
`client/screen.ts`). The screen is titled "Chief of Staff", and the ways in (the sidebar and "Open Chief
of Staff" in ⌘K) are `openScreen`. "Chief of Staff: status" in ⌘K and `/cos-status` / `/cos-recap` only
send the request: the reply appears in the chief of staff's conversation in Paseo, and a command
callback has no way to open an agent, so taking you to the board would show nothing of it. Command
Center ids are prefixed `chief-of-staff-` so they can never be confused with another plugin's.
Settings › Sidebar shows a generic plugin icon for the row, which nothing here can change.

The screen is the header, its banners, the quick-action row, and one pane. On a wide layout the header
has a Team/Files switch for the pane; on a phone the pane is tabs: Suggestions (only while there are
any), Team and Files. The header's open button opens the chief of staff in Paseo, which is where the
conversation is. A permission or question the chief of staff is waiting on shows a banner with an
**Answer in Paseo** button that opens the agent; the screen does not draw the request itself. A chief
of staff whose status is `error` gets a danger banner with its `lastError` and **Open in Paseo**, since
nothing else on the screen would show why it stopped.

The quick-action row (`client/chief-bar.tsx`) has Status and Recap, which send
`chief-of-staff.chief.command` through the shared sender and toast "Sent to the chief of staff.", then
`ChiefControls`: the microphone (see *Dictation is Paseo's own*), Talk (see *Talk: the board beside Paseo's own voice mode*), the context meter, Compact and Restart. It reads the chief of staff through
`useAgentTimeline` with a one-entry tail, since only the agent snapshot that comes with the page is
wanted, so the meter and the running check are as of now rather than of the board's last poll.

The sidebar item (`client/sidebar.tsx`) is the one Chief of Staff row, with a badge in `trailing`: how
many workers Paseo still runs have their card in the Working or the Idle column (`activeWorkerCount`),
and no badge at zero. It reads **the board's own roster query** (`useRoster`) rather than an agent
observation of its own: the screen, the panels and the item share one cache and one poll, and the count
agrees with the board's columns. The cost is that the poll runs whenever the app shows this host, not
only while the screen or a panel is open.

A row per worker was tried upstream and dropped: a backlog title is a sentence with notes, and Paseo's
row draws its label with no line limit, so the rows were paragraphs; one count says what the sidebar
needs to.

## Context, Compact and Restart

The quick-action row ends with how full the chief of staff's context window is, the way Paseo's
composer shows it: `lastUsage.contextWindowUsedTokens` over `contextWindowMaxTokens`, read from the
agent snapshot every timeline page carries (so it moves with the stream, and the board's poll re-reads
it too), coloured at Paseo's thresholds: a warning from 70%, danger past 90%. Paseo draws its ring in
SVG, and `react-native-svg` is not a module a plugin may import, so `ProgressRing`
(`client/context-meter.tsx`) builds the same ring from views: each half of the circle is an
`overflow: hidden` clip holding a ring whose border is coloured on two adjacent sides only (a rounded
border splits its sides at the diagonals, so that is exactly half a ring), rotated so the coloured half
slides into view clockwise from the top. At 0% the fill is not drawn at all, since its edge showed as a
hairline on the seam. Rendered through react-native-web in Chromium at 0–100% and at 14 points to check
the angles; iOS and Android draw per-side border colours on a rounded view the same way, but have not
been looked at. No usage yet (before the first turn ends) draws nothing, as Paseo's does.

The ring is all the row shows, as in Paseo; the numbers (the share, the tokens) are in a tooltip above
it. It opens on hover (`Pressable`'s `onHoverIn`/`onHoverOut`, the web renderer's) and toggles on a tap
where there is no pointer, a phone; a tap under a hovering pointer is ignored, or clicking the ring
would hide the tooltip being pointed at. The box has a fixed width because an absolutely positioned
view is measured against its parent, the 28-point ring, and would wrap to it.

- **Compact** (`chief-of-staff.chief.compact`) sends `/compact`, the command Paseo's own composer sends;
  Claude Code (a root-only command there, and the chief of staff is a root agent), Codex and OpenCode
  each compact on it. It is a plain send and refused while a turn runs: the button is disabled then,
  and the daemon refuses too, because a slash command must be a turn of its own, where a send would
  interrupt the running turn and a steer would bury the command inside it.
- **Restart** (`chief-of-staff.chief.restart`) archives the chief of staff and launches a new one in the
  home with the live agent's model, mode and thinking (not the config's, since they can be changed in
  its tab and an adopted chief of staff has none there) and the opening followed by the restart note,
  which tells it it is taking over. Archived *first*, under the same lock as a launch, so two chiefs of
  staff are never in charge at once; a launch that then fails leaves none, and says so. Archiving
  retires its heartbeat, because Paseo completes a schedule whose agent is archived; the conversation
  stays readable in Paseo's history. Refused mid-turn, like Compact, button and daemon both: a turn
  cut off halfway through a dispatch can leave a worker the records never heard of.

What a restart costs: **workers the old chief of staff started no longer wake anyone.** Paseo's finish
notification goes to the agent that created or prompted the worker and is dropped when that agent is
archived (`setupFinishNotification` in Paseo returns early for an archived caller), and archiving a
chief of staff also takes the parent label off its cross-workspace children. The restart note and
charter §7 tell the new chief of staff to keep a heartbeat while any are in flight, which is how it
finds out.

Checked upstream on a throwaway 0.9.1 daemon with a Haiku agent: 33,969 of 200,000 tokens after launch,
4,949 after Compact, and Restart archived it and brought up the same model and mode, with the config
pointing at the new one.

## Dictation is Paseo's own

The microphone beside Compact (`client/dictation.tsx`) records the principal and puts the words in a box
under the quick-action row, to read, edit and send through the shared sender like a card's answer. The
plugin transcribes nothing itself and calls no speech service: it runs **Paseo's own dictation**, the
`dictation_stream_*` session messages the app's composer uses, over the plugin's channel to the daemon
(`server/daemon-session.ts`, as for clearing attention). The daemon then transcribes with whatever
Settings › Voice gives dictation, Paseo's local model by default, so audio goes exactly where the
principal already lets Paseo's own dictation send it. Checked on a throwaway 0.18.2 daemon with its local
model: real speech came back verbatim, and silence as an empty transcript.

What had to be found out, and where:

- **Nothing in the SDK starts dictation or voice mode**, client or server, up to 0.18.2: the only audio
  call is `playAudio`. The composer API (`useComposers`) has no voice control, the voice shortcuts are
  handled only by the composer on screen, and no deep link carries one. A plugin's server session is
  admitted with the owner's permissions, which dictation needs (`workspace.write`), and the daemon
  answers only the session that started a stream, so the replies come back to the plugin alone.
- **The stream** is `dictation_stream_start {dictationId, format}`, acknowledged with `ackSeq: -1`, then
  `_chunk {dictationId, seq, audio, format}` (base64 PCM16 mono; the daemon reorders by `seq` and
  resamples from the `rate=` in `format`), `_finish {dictationId, finalSeq}` with the last chunk's
  number, answered by `_final {text}` or `_error {error}` in the daemon's own words ("Dictation is off.
  Turn it on in Settings > Voice."). Same shapes in 0.16.0 and 0.18.2. Every message is sent exactly
  in its declared shape: a stray key is a malformed frame, which closes the plugin's socket.
- **Streamed, a second at a time, while the principal speaks, and no call waits longer than an RPC
  may.** The daemon gives a plugin RPC 30 seconds (`REQUEST_TIMEOUT_MS` in Paseo's
  `plugins/runtime.ts`), and Paseo's own waits are longer: its local speech worker sleeps after five
  idle minutes and is given 30 seconds to wake, and a transcript's deadline grows with the audio still
  pending, up to five minutes. So `start` answers at once and the server (`DictationStreams`) holds
  chunks until the daemon acknowledges the stream (it drops audio for a stream it has not set up);
  a failure is kept and given to the next call, in-band, with whether retrying could help (the
  daemon's `retryable`; a timeout or a dropped stream can, "Dictation is off" cannot); and `finish` is
  sent once and answers `pending` after 20 seconds, to be asked again, while the stream waits as long
  as the daemon's `dictation_stream_finish_accepted` says. Paseo transcribes in segments of about 15
  seconds as the audio arrives, so Stop usually waits for the last segment only: an 89-second burst
  finished in under five seconds on the local model.
- **A dictation stream outlives nothing**: a minute with no call cancels it (the app gone
  mid-recording), and a plugin stop cancels them all. The stream starts only once the microphone is
  live, so a permission prompt left open costs nothing. The daemon drops a stream silently when
  dictation is switched off mid-recording; the next call then fails at a deadline like any other.
- **Nothing said is lost to a failure**, since the raw channel is only for requests whose failure costs
  nothing: every chunk recorded stays in the app (`DictationStream.kept`) until the text has arrived. A
  failure while recording stops the recording at once rather than letting the principal talk on into
  nothing; if retrying could help, the recording (the part second included) is kept on `globalThis`
  (`keptRecording`, one for the board, so a restart does not strand it), so it outlasts the screen and
  a dropped connection, and *Retry* sends it again as a new stream. A transcription takes it out of
  that store while it runs and puts it back only if it fails, and every controller on screen follows
  the store, so a board left and come back to never offers the same recording twice. Leaving the
  screen ends a recording in progress and releases the microphone (the screen unmounts on
  navigation); words already in the box are in the draft store, like answers. Send takes out only what
  it sent, so a take that lands while a message is on its way stays in the box.
- **The logic is a controller** (`client/dictation-controller.ts`) the hook only hosts, so every path
  (refused microphone, the screen going mid-prompt or mid-recording, the limit, a failure while
  recording, Retry) is tested without a renderer.

**Recording is web-only.** `client/web.ts` captures with `getUserMedia` and a `ScriptProcessorNode`, as
Paseo's own web dictation does (an `AudioWorklet` needs a module URL), and `client/pcm.ts` takes it to
16 kHz. The plugin's client code runs in the app's own renderer, so in the desktop app it gets the app's
microphone permission (Paseo sets no permission handler, and the macOS entitlement is the app's). iOS
and Android record through a native module of Paseo's that is not a host module, and a browser
withholds the microphone from a page served over plain http anywhere but `localhost`; there the button
opens the box, focused, for the keyboard's own dictation. Checked in Chromium through the throwaway
daemon's own web UI, with a fake microphone playing recorded speech: wide and phone widths, dark and
light, the no-microphone fallback, and a failed transcription retried.

**Voice mode is not run here**; Talk, below, takes the principal to it.

## Talk: the board beside Paseo's own voice mode

Paseo's voice mode is started only from an agent's own composer, rebinds that agent's session to a
voice prompt, and speaks to the session that started it; run from the plugin's channel it would speak
to the plugin, not to the app, and every piece of it would be unsupported protocol. Nor can a plugin
press the composer's voice button: `useComposers` gives the prompt and `focus`, no voice control, and
the voice shortcuts are handled only by the composer on screen.

So **Talk** (`client/talk.ts`) brings the principal to that composer and keeps the board in view,
with two supported calls the entry lends the screen (a screen is given neither, like the settings
opener): `openPanel` puts the chief of staff's agent panel in the explorer of its workspace, and the
composer's `focus` opens the chief of staff's tab with the cursor in it. The panel goes first, since
opening it navigates to the workspace; without a composer, or when focusing fails, the tab is opened
with `openAgent`. Paseo's own dictation and voice mode are then one press away, and voice mode's
overlay, mute and stop are where Paseo draws them, in that composer, beside the board.

**The chief of staff's agent panel is the board** (`client/panels.tsx`): `RosterSurface` with
`docked`, drawn compact at the explorer's width, without the microphone or Talk, which the composer
beside it has its own of, and without Restart, which would archive the agent the panel belongs to
(Restart is on the screen). Words dictated on the screen and not yet sent show there too. Talk waits
while the microphone is busy: leaving the screen ends a recording in progress, and loses it. A panel
that cannot be opened (the agent not yet in the app's state, no explorer) does not stop the tab
opening, since that is where voice mode is; a toast says what failed. Elsewhere the agent panel is unchanged: a worker's card, or a note to the
chief of staff. Talk shows only on a wide layout (`showTalk`): a phone has no explorer to keep the
board in, and the header's open button already goes to the tab. Voice mode itself runs wherever
Settings › Voice says, and has to be turned on there.

Checked on a throwaway 0.18.2 daemon's web UI in Chromium: one press left the chief of staff's tab
active with its composer focused and the board docked in the explorer; with voice mode turned on in
that daemon's settings (all local), Paseo's voice mode ran in the composer, its mute and stop beside
the board. Not checked in the desktop app itself, nor the agent panel opened as a full tab, where it
draws the same compact board.

## The home is called Chief of Staff in the sidebar, with a briefcase for its icon

Paseo names a project and its workspace after their directory, and the default home is
`…/plugin-data/chief-of-staff/home`, so the sidebar would say "home" twice under a generic folder icon.
`nameHome` (`server/home-name.ts`) calls both "Chief of Staff": the workspace through the SDK's
`setTitle`, the project through `paseo project rename`, since the SDK has no call for it. It runs on
every launch and restart, and, for a chief of staff launched before this existed, once per plugin
process from the board's first `chief-of-staff.roster.load` (`nameHomeOnce`), only when the chief of
staff works in its home (an adopted agent's workspace elsewhere is not the plugin's to name). A title
or project name the principal set is kept, and the project is renamed only when its root is the home
itself: a home chosen inside another project keeps that project's name. A failure is logged and never
fails the launch or the board.

**The icon is a file, not a call.** Paseo looks for an icon in every project's own folder
(`favicon.svg`, `favicon.png`, `icon.svg`, `icon.png` and more, in `public/`, `assets/` and the like
first and then the root, square and 32 KB at most, an SVG taken as square; `project-icon.ts` in Paseo)
and shows it unless an icon was uploaded in the project's settings. So `prepareHome` writes `icon.svg`
into the home when it is missing: Lucide's briefcase, white on teal, from `templates/icon.svg`. The
principal can replace it, in the Files view or on disk, or upload one in Paseo, which wins.

## Interrupting needs the CLI

The handle has no cancel. `server/cli.ts` runs `paseo stop <id> --home $PASEO_HOME`, preferring
`PASEO_CLI` (the daemon hands its plugins the path of its own CLI, seen on 0.9.1) and falling back to
`PATH` and the usual install directories.

## Watching a worker

A card's **Watch** shows that worker in the board's place (the Team pane, or the Team tab on a phone),
under the quick-action row: its card, with the board's actions, and its live transcript. Pressing
*Team* again, or the view's own back button, returns to the board; the worker being watched is kept in
module scope like the open tab. *Open in Paseo* is in the view's bar, not on the card: the card's first
action is the caller's (`CardOpener`), so the board says Watch and the workspace panels, already beside
the agent, say Open; the chief of staff's agent panel is the board, docked, so its cards say Watch.

The transcript is `useAgentTimeline` on the worker, the tail of 200 projected entries, turned into rows
by `activityRows`. It keeps the machinery: reasoning, every tool call with an expandable detail (a
shell command's output from its end, an edit's diff, a file's content from its start, all clipped to 40
lines), and only the **latest** plan, because each update restates the whole list. Claude's task tools
reach the timeline as that plan (`claude/task-state.ts` in Paseo); Codex, OpenCode and ACP providers
send it directly. `hasOlder` on the page says when the tail is not the whole story, and the view points
at Paseo for the rest. A compaction's two timeline entries (started, finished) fold into one line
(`pushCompaction`).

Rows are keyed by their entry's `seqStart` (`rowKey`). The entry's end grows while a tool call runs or
a reply streams, and its position in the page shifts by one with every new entry once the tail is full;
a key built from either remounts the row, which closes an open tool detail just as its output arrives.

"At the end" (`isAtEnd`, `client/follow-end.ts`) is judged against the **shorter** of the live content
height and the one `onContentSizeChange` last reported. On the web that report waits for a
ResizeObserver and a `setTimeout`, while react-native-web's scroll-end event, 100 ms after a scroll
settles, reads the live height, so an event landing in between saw a reply that had grown but not yet
been followed, decided the reader had scrolled up, and the view stopped following until they scrolled
down by hand. Jumps are instant for the same reason: mid-animation, every scroll event reads as away
from the end. A round button over the transcript's foot, as in Paseo's own agent view, goes back to the
end while the reader is away from it.

### A worker's questions and permissions are answered in Watch

When a worker asks something (Claude's `AskUserQuestion`) or needs a permission, it stops on a pending
permission request. Watch draws each one at the end of the transcript (`usePendingRequests`,
`client/permission-card.tsx`) and answers it with `respondToPermission` from the client, the same call
and payload the agent's own tab sends, so nothing server-side is involved:

- **A question** (`kind: "question"`) is a form: one tab per question, options as radio buttons or
  checkboxes, a free-text box where the daemon added `allowOther`, and Dismiss / Next / Submit.
  `client/questions.ts` is a port of Paseo's `question-form-card-core.ts`, and the payload must stay
  identical to it: `allow` with `{ ...request.input, answers }` keyed by each question's **header**
  (the daemon re-keys them by question text for Claude), or `deny` with "Dismissed by user".
- **Anything else** is a card with the request's own `actions` as buttons, or Allow and Deny.

The request reaches Watch through the timeline: every timeline page carries the agent's snapshot,
pending requests included, and the request is itself a stream event, so it shows up with the next
re-read.

The chief of staff's own questions and permissions are not drawn here; the screen's banner sends the
principal to Paseo for them.

Checked upstream on a throwaway 0.9.1 daemon: a Claude agent's AskUserQuestion arrived in the timeline
page's snapshot with `allowOther` set, and answering it with `buildAnswers` got "I picked Blue." back;
a Sonnet agent's projected timeline came through as prompt, shell calls with their output, and replies.

## The home's files, on the screen

A Files view (the Files pane on a wide layout, the Files tab on a phone) lists the home folder by
folder and opens any text file in an editor, with a Markdown preview for `.md`. Three calls in
`shared/files.ts` (`chief-of-staff.files.list`, `.read`, `.write`), handled in `server/files.ts`:

- **Confined to the home, twice over.** A path is normalized and refused if it is absolute or climbs
  above the home; then it is resolved through symlinks and refused if it lands outside the home's real
  path (for a file about to be created, through its nearest existing ancestor). A clone under
  `projects/` can contain links to anywhere, and the screen must not follow them out.
- **Saved against the version opened.** The chief of staff writes these same files, so a save carries
  the modification time the editor opened the file at and is refused if the file has changed since;
  the editor then offers *Overwrite*, which sends `force`. A file that changes on disk while open and
  unedited is reloaded quietly, off the list's ten-second poll. A save is a temporary file renamed over
  the old one, so the chief of staff never reads half of it. Cmd/Ctrl+S saves on the web renderer
  (`client/keys.ts`).
- **Text only, up to a megabyte.** A NUL byte in the first 8 KB marks a file binary; either kind is
  listed but not opened.

`AGENTS.md` opens with a note that the plugin rewrites it on every start, pointing at
`data/principal.md` for anything that should last. The open folder, the open file and its unsaved text
are kept in module scope, so a remount does not lose an edit in progress.

**On a phone, the keyboard.** The host pads a screen's top, under its header, and nothing else, and
Paseo moves its own composer with `react-native-keyboard-controller`, which is not a module a plugin may
import. So the Files editor pads itself: `useKeyboardOverlap` (`client/keyboard.ts`) measures the
editor pane with `measureInWindow` (the space the keyboard's frame is reported in) and the pane pads
its bottom by the overlap. `KeyboardAvoidingView` is not used because it measures against its parent,
which inside the host's screen needs an offset nobody here knows. The scrolling views with text boxes
in them (the compact board, Watch, the panels, the launch screen, settings) use
`automaticallyAdjustKeyboardInsets`, iOS-only, which insets a `ScrollView` and scrolls the focused box
into view. None of it has been checked on a device.

Errors from any RPC reach the app wrapped as `Request failed: … requestType=… code=…`; `errorText`
(`client/format.ts`) strips that, so the screen shows the handler's own sentence.

## A worker the chief of staff has read about leaves "Ready to review"

Paseo's sidebar puts a workspace in "Ready to review" while one of its agents has `requiresAttention`
set, which the daemon does on every running → idle transition (`attentionReason: "finished"`), and
leaves it there until someone looks at the agent. Nobody looks at a worker in Paseo (the chief of
staff reads about it in the `<paseo-system>` finish note), so without help every worker the chief of
staff ever ran piled up there.

**The note is not in any timeline a plugin can read.** The daemon drops every user message that is a
whole `<paseo-system>` envelope (`isSystemInjectedEnvelope` in Paseo's agent manager) before recording
it, so neither the agent's timeline nor `paseo logs` ever shows one, even though the provider's own
session holds every note. Checked upstream on a live 0.9.1 daemon: the coordinating agent's Claude
session held 23 notes, its Paseo timeline none.

So `server/worker-seen.ts` goes by time. It hooks **the chief of staff's** `agent.turn.before` and
`agent.turn.after`: when a chief-of-staff turn *completes*, every worker the chief of staff created
(`chief-of-staff.role=worker` and Paseo's own `paseo.parent-agent-id` set to the chief of staff, since the
note goes to the creator) whose `attentionTimestamp` is no later than that turn's start is cleared. The
daemon sets the flag before it sends the note, and the note either starts a turn or is steered into a
running one, so a finish from before a turn started has reached the chief of staff by the time that
turn completes. A finish during a turn waits for the next one. The chief-of-staff hooks rather than the
worker's own `agent.turn.after`, because that fires from the worker's stream and can run before the
daemon sets the flag. A cancelled or failed turn leaves the work for the next completed one, and a
turn whose start the plugin did not see (one running across a reload) is skipped. Each clear logs
`cleared N workers` to `paseo plugin logs chief-of-staff`.

Only a worker of this chief of staff whose flag is still `"finished"`, with no pending permission, not
running and not in error, is cleared. A permission or an error still reaches the principal, and Paseo
ranks both above the flag regardless. The chief of staff itself does nothing, so the charter is
unchanged. The chief of staff's own flag is left to Paseo: the screen no longer shows its replies, so
opening the screen is not looking at it.

**This relies on Paseo's internal message format.** The SDK has no call for clearing attention, nor do
the MCP tools or the CLI, so `server/daemon-session.ts` writes a `clear_agent_attention` session
message on the plugin's own IPC channel (the frame envelope the plugin's `DaemonClient` already uses)
and waits for the response carrying its own `requestId`. That is the protocol, not an interface: a
daemon that changes the message answers with a timeout, which is logged, and workers go back to
waiting in "Ready to review". Only complete, valid session messages go this way; a malformed frame is
a protocol violation, and the daemon closes the socket every other call from the plugin rides on. The
follow-up is an upstream API (an `agents.clearAttention`, or `workspaces.clearAttention`, on
`PaseoApi`) and moving onto it.

## What was left out

From the original distro: the session backends (tmux, Herdr, cmux, Zellij, Orca), treehouse, the
watcher and its wake queue, secondary coordinators, Relay, `/afk`, calm mode and self-update; each is
either plumbing Paseo replaces or a feature for another day. `no-mistakes` is an external tool; its
place is taken by a `reviewed-PR` mode the worker carries out itself.

From the ABorakati port: changing the chief of staff's model, thinking or mode from the board (the SDK
cannot; that port sent raw daemon frames over the plugin's IPC channel, which is not an interface;
Paseo's own agent view does it), and dragging columns (arrows instead).

From the fork itself: the in-screen chat with the chief of staff, its composer, attachments and
uploads, persisted drafts, the chat/board split, the links from a reply to the home's files, and
clearing the chief of staff's attention flag while the screen was open. The conversation is Paseo's
own agent tab, which already has all of it. Voice mode is not run from the board (see *Talk*); the
chief of staff's tab has Paseo's, and Talk opens it beside the board.

## Checking it

`npm test` covers the parsers, the column rules, the card join, the charter's placeholders, the home's
write-once records, the relay text, the transcript rows, the column order, path isolation, and the
watches: schedules, the runner's queue and guardrails, seeding, and `pr-watch` against a stand-in `gh`;
and dictation: the PCM conversion, the chunking and retry, the controller's every path, and the
stream's messages against a stand-in daemon; and Talk: when the board offers it, and what a press calls,
in order, with its fallbacks.
What it cannot cover, check against a **throwaway daemon**, never the real one, whose agents are the
user's:

1. Start one and install this checkout into it:

   ```bash
   mkdir -p /tmp/paseo-check
   printf '%s' '{"version":1,"daemon":{"listen":"127.0.0.1:6799"},"pluginsEnabled":true}' \
     > /tmp/paseo-check/config.json
   paseo daemon run --home /tmp/paseo-check &
   paseo plugin install "$PWD" --home /tmp/paseo-check
   paseo plugin ls --home /tmp/paseo-check             # want: status running
   ```

   The daemon sets `PASEO_HOME` for its plugins, so the plugin's files land under the throwaway home
   even when the shell's `PASEO_HOME` names the real one.
2. A throwaway `*.tmp.test.ts` can drive every RPC the way the app does:
   `new DaemonClient({ url: "ws://127.0.0.1:6799/ws", clientType: "cli", … })` from
   `@getpaseo/client/internal/daemon-client`, then
   `client.invokePluginRpc("chief-of-staff", "<wire name>", input)`. Delete it afterwards.
3. The loop worth watching once per charter change: launch a chief of staff with a capable model,
   register a scratch `local-only` repository in `data/projects.md`, ask for a one-line change in its
   tab, and watch a worker appear on the board in its own worktree, report
   `done: ready in branch cos/<id>`, and the chief of staff relay it.
4. Then look at the screen and the sidebar row's badge, wide and compact, in two themes; there is no
   harness for plugin UI.
