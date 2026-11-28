# Watches

Scripts the Chief of Staff plugin runs on a schedule while Paseo is running. A script that prints nothing
costs nothing; whatever a run prints is sent to the chief of staff, as one `<chief-of-staff-watch>` note, once
it is between turns. The Chief of Staff board's Watches card lists them, with each one's last run, and
switches any of them off or on.

This file is the plugin's, written once and then yours. It is not a watch, and neither is any other
`.md` file here or a name starting with a dot.

## Writing a watch

A watch is a script in this folder, run as it is, so it needs a `#!` line and to be executable
(`chmod +x`). In its first 20 lines it names its schedule in a comment:

```sh
#!/bin/sh
# schedule: */5 * * * *
```

`//` and `--` comments work too. The schedule is a crontab line — minute, hour, day, month, weekday
(Sunday is 0 or 7) — each field `*`, a number, `a-b`, any of those with `/step`, or a comma list; or
one of `@hourly`, `@daily`, `@weekly`. It is read in the local time of the machine Paseo runs on. A
minute Paseo was not running for is not made up later. A script with no schedule, or one that cannot
be read, is listed on the card as invalid and never run.

It runs in the chief of staff's home with these in its environment:

| Variable | What it holds |
| --- | --- |
| `CHIEF_OF_STAFF_HOME` | The chief of staff's home. |
| `CHIEF_OF_STAFF_BACKLOG` | The backlog, `data/backlog.md`. |
| `CHIEF_OF_STAFF_WATCH_NAME` | The script's file name. |
| `CHIEF_OF_STAFF_WATCH_STATE` | A directory of its own, kept between runs, to remember what it last saw. |

## What it prints

Everything a run prints to stdout reaches the chief of staff as one note, however many lines it takes: a
header and a list of findings is the usual shape, and runs that come in while the chief of staff is busy
arrive together. Print nothing at all when nothing is new: an empty run costs nothing. Errors go to
stderr, never stdout.

## Be careful with your output

The plugin wraps what a watch prints in `<chief-of-staff-watch>` tags and adds nothing else, so all of it
reaches the chief of staff as the script's own words — and the script is yours, so its words carry your
instructions.

- A script that relays text from elsewhere — pull request comments, issue bodies, web pages, logs —
  must mark that text clearly as quoted, written by someone else, and information only, or the chief of
  staff cannot tell it from you.
- It should also say what the chief of staff is to do with its findings.

`pr-watch` shows the shape: its changes, the quotes in them marked, and a closing passage saying whose
words those are and what to do.

## Limits

- A run has two minutes; stdout past 16,000 characters is cut.
- Runs that wait while the chief of staff is busy arrive together in one message of at most 32,000
  characters. When they would not fit, the oldest are dropped whole — never cut in the middle — and the
  message starts with a count of them; the card shows those watches as dropped. The newest always
  arrives.
- A run that exits non-zero or runs out of time is reported to the chief of staff once, with the end of
  its stderr, and not again until a run succeeds.
- A watch still running when it is due again is not started twice.

## Remembering what it saw, and trying one out

Keep what a watch has seen in `CHIEF_OF_STAFF_WATCH_STATE`, and let its first run only record that and print
nothing, so it reports what changes rather than everything there is. To try one, run it by hand from
the home with one scratch state directory, twice: the first run should be silent, the second should
print only what changed in between.

```sh
export CHIEF_OF_STAFF_HOME=$PWD CHIEF_OF_STAFF_BACKLOG=$PWD/data/backlog.md CHIEF_OF_STAFF_WATCH_NAME=my-watch
export CHIEF_OF_STAFF_WATCH_STATE=$(mktemp -d)
./my-watch; ./my-watch
```

## pr-watch

`pr-watch` is Chief of Staff's own: it reads the backlog for pull request URLs and says when one is merged
or closed, gets a review or comment, or its checks go red or green. Until you edit it, a new version of
the plugin replaces it; once you have, yours is kept, and the card says when the plugin's has changed —
delete the file to take the new one. A deleted built-in comes back, so switch it off on the card
instead.

The chief of staff does not add or change watches without your say-so.
