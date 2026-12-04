# Chief of Staff

Talk to one agent, the chief of staff, and it runs a team of worker agents for you. Each task goes to
a worker: an ordinary Paseo agent in its own git worktree, so parallel work on one repository never
collides. The chief of staff writes each worker's brief, supervises it to the end, and brings you
finished pull requests, investigation reports, and only the decisions that need you.

## Setup

Requires Paseo 0.16 or newer. The chief of staff starts workers and hears back from them through
Paseo's agent tools, which are off by default; the plugin's screen offers to turn them on, and the
settings have the same switch. Use a capable model for the chief of staff, such as Claude Sonnet or a
comparable Codex model, since smaller models misuse the tools. The `paseo` command must be on the
daemon machine. The bundled pull request watch also needs `gh`, logged in, and Node.

## What you get

A Chief of Staff screen in the sidebar shows the team as a board, with a card per worker or backlog
item and actions to watch a worker live, steer it, interrupt it, relaunch it or end it. A row above the
board asks the chief of staff for a status report or a recap, takes dictation for it, opens its
tab beside the board for Paseo's own voice mode, shows how full
its context is, and can compact or restart it. Suggested next steps and the answers to decisions you are holding appear as
buttons that send straight to the chief of staff. You hold the conversation itself in the chief of
staff's own tab in Paseo, and slash commands reach it from any composer.

The chief of staff lives in a home directory of its own, with its charter, backlog, project registry
and your standing orders as plain files you can read and edit in the screen's Files view. Watches are
small scripts in that home that run on a schedule and tell the chief of staff when something changes,
such as a pull request being merged or reviewed. The plugin keeps its own settings and state in
`$PASEO_HOME/plugin-data/chief-of-staff/`, and runs watch scripts and the `paseo` and `gh` commands on
the daemon machine.

Dictation records in the desktop app and in a browser, and is transcribed by Paseo's own speech-to-text,
wherever Settings › Voice sends it: on the daemon machine by default. The plugin sends audio nowhere
else. On iOS and Android, where a plugin cannot reach the microphone, the dictation button opens a
message box for the keyboard's own dictation.

## Limits

Nothing is merged without your word unless you allow it per project, and the chief of staff never
writes to your projects itself; workers do. The screen does not show the chief of staff's replies, so
you read them in Paseo. Watches run only while Paseo is running, and a run missed while the machine
sleeps is not made up. The phone layout has not been checked on a device.
