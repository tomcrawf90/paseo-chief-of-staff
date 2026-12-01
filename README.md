# Chief of Staff

A [Paseo](https://paseo.sh) plugin: you talk to a single agent, the **chief of staff**, and it runs a
team of agents for you. Every task goes to a
**worker**: its own Paseo agent, in its own git worktree, so parallel work on one repository never
collides. The chief of staff writes each worker's instructions, supervises it to the end, and brings you
finished pull requests, investigation findings, and only the decisions that are really yours. A
**Chief of Staff** screen in the sidebar shows the team as a board, with quick actions for the chief of
staff above it; the conversation itself happens in Paseo, in the chief of staff's own tab.

## Origin

Chief of Staff is a fork of [FirstMate](https://github.com/gpambrozio/paseo-plugins/tree/main/firstmate)
by Gustavo Ambrozio (MIT), forked at 0.5.0. FirstMate was itself a Paseo-native take on
[kunchenguid/firstmate](https://github.com/kunchenguid/firstmate), the agent distro by Kun Chen, by way
of [ABorakati/paseo-firstmate](https://github.com/ABorakati/paseo-firstmate). Where those two run the
crew in terminal sessions and supervise it with shell scripts, FirstMate used nothing but Paseo, and
Chief of Staff keeps that. The fork drops FirstMate's nautical vocabulary and its in-screen chat; the
terms map like this:

| FirstMate | Chief of Staff |
| --- | --- |
| FirstMate (the plugin and screen) | Chief of Staff |
| the first mate (the coordinating agent) | the chief of staff |
| the captain (you) | you; "the principal" in the charter |
| the crew | the team |
| a crewmate | a worker |
| the fleet (the board's data) | the roster; "the board" in prose |
| Bearings | Status |
| Ahoy | Recap |
| `/fm <message>` | `/cos <message>` |
| backlog `kind: ship` | `kind: build` |
| backlog `kind: scout` | `kind: research` |
| backlog `kind: captain` | `kind: decision` |
| branches `fm/<id>` | `cos/<id>` |
| `data/captain.md` | `data/principal.md` |
| the ship icon | a briefcase icon |
| `firstmate` id, labels, RPC names, tags | `chief-of-staff` |
| `FIRSTMATE_*` environment variables | `CHIEF_OF_STAFF_*` |

The workers are ordinary Paseo agents you can open, read and type into like any other, in worktrees
Paseo manages, and Paseo itself tells the chief of staff when a worker finishes, fails or asks for
permission. There is nothing else to install.

## Install

Chief of Staff is not published to npm. Install it from a local checkout:

```bash
cd <checkout>
npm install
paseo plugin install /absolute/path/to/checkout
```

After a change to the source, run `paseo plugin reload chief-of-staff`. Everything the plugin writes
into the chief of staff's home (its charter, the records it starts with, the home's icon) is in
`templates/`, as the files it becomes, and a reload puts a change to work.

It runs alongside the upstream plugin it was forked from without sharing anything: it has its own plugin id (`chief-of-staff`),
agent labels (`chief-of-staff.*`), data directory (`$PASEO_HOME/plugin-data/chief-of-staff/`), home,
settings, RPC names and slash commands, so you can have both installed at once.

## What you need

- Paseo **0.16 or newer**, on the daemon and on the device running the app.
- **Paseo's agent tools turned on.** They are how the chief of staff starts its workers and hears back
  from them, and Paseo has them off by default. The screen says so and turns them on with one press;
  it is the *Agent tools* switch in the Chief of Staff settings too.
- A capable model for the chief of staff. It spends its day reading records and deciding who does
  what, and a small model gets the tools wrong. Claude Sonnet or better, or a comparable Codex model,
  works.
- The `paseo` command on the daemon machine, which a Paseo install puts there. It is used to find the
  plugin's own files, to interrupt a worker from the board, and to name the chief of staff's project in
  Paseo's sidebar.

## Getting started

1. Open **Chief of Staff** in the sidebar, pick the chief of staff's model, and press **Launch the chief of staff**.
   If you already started an agent for the job, adopt it from the list below the button instead.
2. Tell it about a project, in its tab in Paseo: "the web app is at ~/code/web; deliver through pull
   requests". It keeps a registry, so you only say this once.
3. Ask for work: "fix the flaky login test and add dark mode". Two workers appear on the board, each in
   its own worktree. Minutes later:

   > PR ready for review: https://github.com/you/web/pull/42 (fix the flaky login test - risk: low - CI green)

4. "Merge it." The chief of staff never merges without your word, unless you have told it a project may.

## Talking to the chief of staff

- **In Paseo.** The conversation is the chief of staff's own agent tab, with every tool call and its
  output, attachments, and the model and mode pickers. The open button in the screen's header goes
  there. Questions it asks you (which option, whether to go ahead, a plan to approve) and permissions
  it needs are answered there too; while one is waiting, the screen shows a banner with an
  **Answer in Paseo** button that opens it. If it stops on an error, a red banner says why, with an
  **Open in Paseo** button.
- **`/cos <message>`** in any composer sends the message to the chief of staff, from wherever you are.
- **`/cos-status`**: where everything stands, in four sections: what needs your call, what landed,
  what is under way, and what is next. `/cos-status file` also writes it to a dated report in the
  chief of staff's home; `/cos-status include PRs` checks the live pull requests too.
- **`/cos-recap`**: what happened since you last spoke, then every open decision, one at a time, with
  a recommendation.
- **The quick-action row** above the board has *Status* and *Recap* as buttons, then *Dictate* and
  *Talk*, how full the chief of staff's memory is, then *Compact* and *Restart*. *Chief of Staff: status* is in ⌘K
  as well.
- **Dictate.** Press the microphone, speak, press *Stop*. Your words land in a box under the row, to
  read, edit and *Send* to the chief of staff like any other message; press the microphone again to
  add to them. They are transcribed by Paseo's own dictation, wherever *Settings › Voice* sends it:
  on your machine by default, with the model Paseo downloaded for it. The plugin sends your audio
  nowhere else. A recording stops itself at three minutes. If the transcription fails, even while
  you are still speaking, recording stops, what you said is kept, and *Retry* sends it again. In the desktop app the first press asks for the microphone; on
  iOS and Android, where a plugin cannot reach it, the button opens the box for your keyboard's own
  dictation instead, and so does a browser that withholds the microphone (a page served over plain
  http from anywhere but `localhost`).
- **Talk.** To speak with the chief of staff while you watch the board, press *Talk*: the chief of
  staff's own tab opens with the cursor in its composer, and the board moves into the explorer beside
  it, compact. Paseo's own dictation and voice mode are in that composer, with voice mode's mute and
  stop, so the conversation, spoken or typed, and the board are on screen together. Only on a wide
  layout; on a phone the header's open button takes you to the chief of staff's tab.
- **How full its memory is.** The ring in the quick-action row shows how much of the chief of staff's
  context window is used, the way Paseo's own chat does: amber from 70%, red past 90%. Hover over it,
  or tap it on a phone, for the share and the token counts. **Compact** has it summarise its
  conversation to free room, as `/compact` does in Paseo. **Restart** starts a new chief of staff from
  scratch, with the same model and settings, after asking you. Both wait until the chief of staff is
  between turns. On a restart its records carry over, the old conversation stays in Paseo's history,
  and workers already running keep going; the new chief of staff checks on them regularly, since
  Paseo tells only the agent that started a worker when it finishes.
- **Suggestions.** When the chief of staff has an idea of what you will want next ("Land web#42",
  "Review loop on web#42"), it shows as a button: on a wide screen in a card before the board's
  columns, on a phone in a Suggestions tab before Team. Pressing one sends that request to the chief
  of staff right away, just as if you had typed it, and a "Sent to the chief of staff." toast says it
  went; the reply is in its tab in Paseo. A suggestion too long to show whole gets a chevron that
  opens the full request below it, to read or copy, without sending it. The trash button beside a
  suggestion takes it off the list without sending it, and Chief of Staff remembers that: the chief of
  staff will not suggest it again, and the board hides it if it does. When something about it changes
  (a new pull request, say) the chief of staff can suggest it again in new words, and that shows. With
  no suggestions there is no card and no tab.
- **Answering a decision on a card.** A card waiting on your decision ("Your call: merge web#42?")
  shows the chief of staff's likely answers to it as buttons under that line ("Merge", "Hold").
  Pressing one sends that answer to the chief of staff right away, the same way a suggestion does.
  Under them, every waiting card has an Answer box: type what you want, in your own words, and Send;
  it reaches the chief of staff with the task's name in front, so it knows which decision you mean.

## The board

Each card is a worker, a backlog item, or both. Press one for its actions:

- **Watch**: the worker's card beside everything it is doing, live, in place of the board: the brief
  it was given, its reasoning, each command and file it touched (press one for what it ran and what
  came back), its plan, and its replies. Anything it is waiting on, a question or a permission, is
  answered there. The quick-action row stays above it; **Team** takes you back to the board, and
  **Open in Paseo** shows the worker's whole session.
- **Steer**: a word straight to the worker. It counts as coming from you, and the chief of staff is
  told what you said and what the worker answered.
- **Interrupt**: stops the worker's current turn.
- **Relaunch**: asks the chief of staff for a fresh worker in the same worktree, with your note. The
  work on disk carries over; the conversation does not.
- **End**: archives the worker. Its workspace and worktree are left exactly as they are.

A column with nobody in it is hidden, so the board shows only what has workers in it. On a wide
screen up to three columns sit side by side; past three they take two rows, with the extra one in the
second row. Columns fold to a strip and move with the arrows in their headers. The layout is
remembered, including where a hidden column goes when it fills again.

On a wide screen the header switches between **Team** and **Files**. On a phone the screen has tabs:
Suggestions (when there are any), Team and Files.

The sidebar row shows how many workers are working or idle. A worker's workspace and session also get
a **Chief of Staff** tab showing its card, with a box for telling the chief of staff something about it.

## The chief of staff's home

The **Files** view (the header's Files switch on a wide screen, its own tab on a phone) shows
everything in the home and opens any text file for editing, with a preview for Markdown. Cmd/Ctrl+S
saves on a desktop. The chief of staff writes these files too, so a save never silently replaces its
newer version: you are told it changed, and choose to load theirs or overwrite it with yours.

The chief of staff lives in a directory of its own: by default
`$PASEO_HOME/plugin-data/chief-of-staff/home`, or anywhere you choose in the settings. It writes there
and nowhere else; your projects are read-only to it, and every change is a worker's job.

In Paseo's sidebar the chief of staff's project and workspace are called **Chief of Staff** rather than
after the folder, and the project shows a briefcase icon, from `icon.svg` in the home; Paseo picks up a
project's icon from its folder. Rename either, replace the file, or upload an icon in the project's
settings, and your choice is kept.

- `AGENTS.md`: its charter: how it takes requests, briefs and supervises workers, and talks to you.
  Written from `data/charter.md` every time the plugin starts or the chief of staff is launched, so do
  not edit it here.
- `data/charter.md`: **the charter itself, yours to change.** It starts as Chief of Staff's own
  charter, and while you leave it alone, a new version of the plugin brings its improvements. Once you
  edit it, your version is kept; if the plugin's charter changes after that, the board tells you,
  **Compare** opens the new one beside yours (`data/charter.new.md`) and **Done** marks yours up to
  date. Saving it in the Files view rewrites `AGENTS.md` at once; the chief of staff reads it at its
  next session, or when you ask it to re-read its charter. The note at the top lists the
  `{{placeholders}}` filled in for you, notes between `<!--` and `-->` are left out, and an empty file
  goes back to the plugin's charter.
- `data/principal.md`: **your standing orders.** Anything you write here outranks the charter (except
  its hard rules: it never writes to a project, never merges without your word, never throws away
  unlanded work). Never overwritten.
- `data/opening.md`: **the first thing a new chief of staff is told**, when you launch it and when you
  restart it. Change the words, the language, or what it should do before anything else; keep asking
  it to read `AGENTS.md` and take stock, which is what makes it a chief of staff. Notes between `<!--`
  and `-->` are left out, a restart adds a note of its own after yours about the chief of staff before,
  and an empty file means the plugin's own wording. Never overwritten.
- `data/projects.md`: the project registry, and how each one delivers:
  - `direct-PR`: the worker opens a pull request ready for review;
  - `reviewed-PR`: the worker also reviews its own diff, runs the full test suite and waits for CI;
  - `local-only`: no remote; the worker leaves a clean branch, and the chief of staff lands it when
    you say.
  - `+yolo` after the mode lets the chief of staff merge green work on that project without asking.
- `data/backlog.md`: every task, in flight, queued and done. The board reads it.
- `data/suggestions.md`: what the chief of staff thinks you will want next, one per line as
  `- <label> :: <what to send>`. The chief of staff keeps it up to date; the board turns it into
  buttons.
- `data/suggestions-dismissed.md`: the suggestions you removed from the board, the newest 50. The
  board hides any suggestion with the same words, and the chief of staff reads it before writing new
  ones. Delete a line to let that suggestion show again.
- `data/learnings.md`: facts about the projects and the team worth keeping across sessions, curated by
  the chief of staff.
- `data/<task>/brief.md`, `data/<task>/report.md`: each worker's instructions, and an investigation's
  findings.
- `watches/`: scripts Chief of Staff runs on a schedule; see below.

Because all of it is on disk, a restart is a non-event: the chief of staff reads its records, checks
them against the live team, and carries on.

## Watches

A **watch** is a small script in the home's `watches/` folder that Chief of Staff runs on a schedule,
while Paseo is running. When it prints nothing, nothing happens; when it prints something, all of it
reaches the chief of staff as one note, as soon as it is between turns, and several at once arrive
together. Chief of Staff adds nothing to what a watch prints, so it reaches the chief of staff as the
script's own words: since the script is yours, what it says to do the chief of staff takes as your
instruction. A watch that passes on text from someone else (a pull request comment, a web page) has
to mark it as quoted, and the chief of staff treats what is marked that way as news, not orders.
`pr-watch` does, and says so.

Chief of Staff comes with one, **`pr-watch`**, which checks every five minutes on the pull requests in
the backlog (yours and those to other people's projects) and tells the chief of staff when one is
merged or closed, gets a review or a comment from someone else, or its checks go red or green. So a
pull request you merge on GitHub is cleaned up within minutes, and a maintainer's review reaches the
worker without you passing it on. It needs the `gh` command, logged in, and Node, on the machine Paseo
runs on.

A **Watches** card after the board's columns (at the bottom of the Team tab on a phone) lists each
watch with its schedule, when it last ran and what came of it, and what it last said (press it to read
it all). Its switch turns a watch off or on without touching the script, and a watch's name opens the
script in the Files view. A watch that fails is reported to the chief of staff once, and shown on the
card until it works again.

To write your own, put an executable script in `watches/` with its schedule in a comment near the
top, crontab style, in the Mac's local time:

```sh
#!/bin/sh
# schedule: 0 9 * * 1-5
```

`watches/README.md` in the home has the details: the schedule syntax, and what a script is given to
find the home, the backlog, and a folder of its own to remember what it has already reported. Until
you edit `pr-watch`, a new version of Chief of Staff replaces it; once you have, yours is kept, and the
card says when the plugin's has changed. The chief of staff adds or changes a watch only when you say
so.

## Settings

**Settings › Plugins › Chief of Staff**, or the gear in the screen's header, or *Chief of Staff
settings* in ⌘K.

- **Chief of staff**: which agent it is, and *Release it* to forget it (the agent keeps running).
- **Home directory**: where the chief of staff lives. It can be moved only after the chief of staff is
  released.
- **The team's model and mode**: what every worker runs, unless you tell the chief of staff otherwise
  for a task. "Let the chief of staff choose" gives workers its own model.
- **Agent tools**: Paseo's switch, described above.
- **Refresh every**: how often the board polls.

## Limitations

- **Nothing is merged or thrown away without you.** Workers push their own branches and open pull
  requests, but merging needs your word (or `+yolo` on that project), and a worker's worktree is only
  cleaned up after its work has landed.
- **The conversation is not on the screen.** You read the chief of staff's replies and answer its
  questions in its tab in Paseo; the screen sends Status, Recap, dictation, suggestions and card
  answers, and shows a toast, not the reply.
- **Voice mode is Paseo's, in the chief of staff's tab.** A plugin cannot start it, so *Talk* takes
  you to the composer where it is, with the board beside it, rather than starting it from the board.
  It runs wherever *Settings › Voice* says, and has to be turned on there.
- **A worker you prompt by hand** in its own tab is not watched by anyone until the chief of staff next
  reviews the roster (it keeps a half-hourly check while work is under way). Steer from the board
  instead, and the chief of staff hears about it.
- **The chief of staff's model, thinking and mode** are changed from its own tab in Paseo, not from
  the board.
- **Watch shows a worker's latest activity**, not its whole history; a long-running worker's earlier
  work is in its own session in Paseo.
- It does not reproduce the original distro's secondary coordinators, relay to X and Discord, away
  mode, or the `no-mistakes` pipeline (`reviewed-PR` stands in for the last).
- **Watches run only while Paseo does**, and a run missed while the Mac was asleep is not made up.
  After the plugin is reloaded, what a watch prints waits until any agent works or the screen is
  opened.
- The screen has not yet been checked on a phone.

## License

MIT; see [LICENSE](LICENSE).
