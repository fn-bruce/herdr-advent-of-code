# Advent of Code for Herdr

A [Herdr](https://herdr.dev) pane for [Advent of Code](https://adventofcode.com): the year's ASCII art
calendar, the puzzles, your input and answer submission, all from the keyboard.

![Advent of Code pane](preview.png)

## Install

Ask your agent in Herdr to add `github.com/fn-bruce/herdr-advent-of-code`, or by hand:

1. Copy `mods/advent-of-code` into `~/.config/herdr-app/mods/`.
2. Merge `keys.json` into yours (it suggests `ctrl-alt-a`; pick any key you like).
3. `herdr-app check ~/.config/herdr-app/mods/advent-of-code`

## Log in

AoC signs in through GitHub, Google or Reddit, so the pane uses your browser's session cookie:
press `o` in the pane to open the login page, then copy the `session` cookie from DevTools
(Application > Cookies > adventofcode.com), press `i`, paste, `enter`. It's checked against
adventofcode.com, then saved to `~/.config/herdr-app/data/advent-of-code/session.json`. Treat it like a
password.

## Keys

| Where | Keys |
|---|---|
| Calendar | `j`/`k` day, `enter` open, `[` `]` year, `r` refresh, `o` browser, `L` log in, `q` close |
| Puzzle | `j`/`k` scroll, `a` answer, `i` fetch input and copy its path, `n`/`p` next/prev day, `r` refresh |
| Answer | type, `enter`, then `y` submit or `n` edit |

## Being a good citizen

Requests run one at a time, at least 3 seconds apart, and identify this repo in the User-Agent (override it
with `{"userAgent": "..."}` in `mods/advent-of-code/local.json`). Pages are cached and inputs are fetched
once, into `~/.config/herdr-app/cache/advent-of-code/`. AoC asks that inputs aren't shared, so keep that
folder out of git.

`RECIPE.md` describes the mod in full, so an agent can rebuild it from scratch.
