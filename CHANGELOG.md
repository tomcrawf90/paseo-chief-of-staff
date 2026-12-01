# Changelog

Chief of Staff's own history. It started as a fork of FirstMate 0.5.0; that plugin's changelog
is upstream, at <https://github.com/gpambrozio/paseo-plugins/blob/main/firstmate/CHANGELOG.md>.

## [Unreleased]

- **Dictate** in the quick-action row, beside Compact: speak to the chief of staff from the board.
  The words land in a box under the row to edit and send like any other message. Transcription is
  Paseo's own dictation (`dictation_stream_*` over the plugin's channel to the daemon), so it runs
  wherever Settings › Voice says, locally by default; the plugin adds no speech service. Audio is
  streamed a second at a time while you speak, kept until the text arrives, and sent again by
  *Retry* if the transcription fails. Recording needs the desktop app or a browser; on iOS and
  Android the button opens the box for the keyboard's own dictation.
- **Talk** beside Dictate, on wide layouts: opens the chief of staff's own tab with the cursor in
  its composer, where Paseo's own dictation and voice mode are, and puts the board, compact, in the
  explorer beside it, so voice mode, with its mute and stop, and the board are on screen together.
  The chief of staff's agent panel now draws that board (it used to say "This is the chief of
  staff" and count the team). Supported calls only: `openPanel` and the composer's `focus`.

## [0.2.0] - 2026-11-30

- The worker brief in the charter now encourages in-session sub-agents for parts of a task,
  one role each, with the model picked by the role, passed the worker's limits, and named in
  the worker's final report. A worker still never hands its whole task on and never creates,
  prompts, cancels or archives Paseo agents or workspaces. The chief of staff is told to expect
  and allow them. An untouched `data/charter.md` follows on the next plugin start; an edited
  one gets `data/charter.new.md` and the board's Compare notice. A running chief of staff
  takes it up when asked to re-read `AGENTS.md` or on Restart; briefs already written, and
  relaunches from them, keep the old wording.

## [0.1.0]

- Forked from FirstMate 0.5.0 as a standalone, private plugin with the id `chief-of-staff`. It
  installs beside FirstMate and shares nothing with it: plugin id, agent labels, RPC names, slash
  commands, settings, data directory, home, watch tags and environment variables are all its own.
- Every nautical term is gone. The README's vocabulary table maps the old words to the new ones.
- The in-plugin chat is removed. You talk to the chief of staff in Paseo itself. Status, Recap,
  the context meter, Compact and Restart move to a quick-action row above the board. Suggestions,
  card actions and answers say "Sent to the chief of staff." once they have gone.
- Opening the board no longer marks the chief of staff as seen, since its reply is not on screen.
