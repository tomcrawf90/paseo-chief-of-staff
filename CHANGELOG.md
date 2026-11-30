# Changelog

Chief of Staff's own history. It started as a fork of FirstMate 0.5.0; that plugin's changelog
is upstream, at <https://github.com/gpambrozio/paseo-plugins/blob/main/firstmate/CHANGELOG.md>.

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
