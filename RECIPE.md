# Advent of Code

A pane for playing [Advent of Code](https://adventofcode.com) without leaving Herdr: pick a day on the
year's ASCII art calendar, read the puzzle, grab your input, type your answer and see straight away whether
it was right. Every action is on a key.

![Advent of Code](preview.png)

## What you see

The pane has a 30px header bar (theme `chrome`, 11.5px `muted` text), a scrolling body padded 22px on the sides and capped at 860px wide (centered, so a
full-screen pane reads as a column with margins), and a footer strip listing the keys for the current screen (11px, the key in `foreground`, what it
does in `dim`).

- **Header:** a gold `*` (`#ffff66`), then `Advent of Code · <year>` (on a day: `· day N · <title>`). On
  the right it shows, in order of priority: what is loading (`working`), a short confirmation such as "Input
  path copied" (`done`), the time until the next day unlocks (`day 2 in 10h 37m`, current year only), then
  your AoC name and total stars (stars in gold), or `logged out` (`working`).
- **Calendar:** a row of day chips (`1 **` … `12 **` from 2025 on, `25` before), stars gold when earned
  and `border` when not, the selected chip outlined in `accent`. Below it is the year's ASCII art in a
  monospace font at 13px with 17px lines, coloured the way adventofcode.com colours it: art from the page's
  own `<style>` colour classes, released days in `muted`, unreleased lines in `dim`, day numbers in
  `foreground`, earned stars gold, unearned star marks hidden. The selected day's lines get a `selected`
  background and its number turns `accent`.
- **Day:** the puzzle rendered as Markdown (parts one and two, each followed by `Your answer: X ★` once
  solved), a `part N open` pill, a "wrong so far" row of answers already rejected for the open part with
  their too high / too low hint, and, once fetched, an input box: line and character count, the first four
  lines in monospace, and the file path.
- **Answer:** the day and part, the puzzle title, and an input field. Before it is sent a confirmation
  panel (`working` border) asks `Submit X for 2025 day 3 part 1?`, warns if that exact answer was already
  rejected, and reminds you that wrong answers start a cooldown.
- **Result:** `Correct` (`done`), `Wrong` (`blocked`) with a `too high` / `too low` pill, `Too soon` with
  a `wait 47s` pill, or `Already solved`, then AoC's own sentence. After a correct part one it says part two
  is open.
- **Login:** three numbered steps and a masked field for the session cookie, with where it is saved.

## How it behaves

- Opens on the latest year with puzzles (this year from December 1, 05:00 UTC) at the first day you
  haven't finished. The selected day per year is remembered.
- With no saved cookie it opens on the login screen. AoC only signs in through GitHub, Google or Reddit in a
  browser, so: `o` opens adventofcode.com/auth/login, you copy the `session` cookie from DevTools
  (Application > Cookies), `i` focuses the field, `enter` checks the cookie against adventofcode.com (the
  calendar page must show your name) and only then saves it. `c` browses logged out.
- Calendar keys: `j`/`k` (or arrows) day, `g`/`G` first/last, `enter`/`l` open, `[`/`]` year (2015 to
  latest), `r` refresh, `o` the calendar in the browser, `L` log in again, `esc`/`h` focus the pane to the
  left, `q` close the pane. Clicking a chip or the art opens that day.
- Day keys: `j`/`k` scroll, `d`/`u` half page, `g`/`G` top/bottom, `a` answer the open part, `i` fetch the
  input (once; later presses use the saved file) and copy its path, `n`/`p` next/previous day, `o` the
  puzzle in the browser, `r` refetch the page, `L` log in, `esc`/`h` back to the calendar, `q` close.
- Answer keys: type, `enter` to the confirmation, then `y` submits, `n` goes back to editing, `q` cancels.
  A correct answer refetches the puzzle (part two appears) and the calendar (the star lights up).
- Network etiquette: requests run one at a time at least 3 seconds apart and send a User-Agent naming
  this repo. Calendars are reused for 10 minutes, puzzle pages until a submit or `r`, inputs forever.
  Logged-out puzzle pages are not cached.
- Unreleased days say "isn't out yet" instead of loading.

## Built from

- One mod, `mods/advent-of-code` (`mod.json`: `place: "none"`, `focusable: true`), opened with
  `pane.split {direction: "right", mod: "advent-of-code", props: {year?}}`. A `View` with a focus handle;
  `nextCommand()` handles `"focus"` (only when its pane is the focused one) and `key-<keystroke>` for
  driving it from `herdr-app do advent-of-code.key-j`.
- Network: `fetch` to `https://adventofcode.com` (`GET /<year>`, `GET /<year>/day/<d>`,
  `GET /<year>/day/<d>/input`, `POST /<year>/day/<d>/answer` with `level=<1|2>&answer=<x>` form-encoded),
  `Cookie: session=<cookie>`. No programs are run.
- Files: the cookie in `<appHome>/data/advent-of-code/session.json`; pages and inputs in
  `<appHome>/cache/advent-of-code/<year>/` (`calendar.json`, `dayNN.html`, `dayNN.txt`); an optional
  read-only `mods/advent-of-code/local.json` with `{"userAgent": "..."}`. Rejected answers and the
  selected day are in `localStorage`.
- Parsing: the calendar is `<pre class="calendar…">`; days are elements with class `calendar-dayN`
  (`<a>` released, `<span>` not), stars from classes `calendar-complete` / `calendar-verycomplete` or the
  `aria-label`; the logged-in name from `<div class="user">` minus `<span class="star-count">`. Puzzles are
  `<article class="day-desc">` turned into Markdown (`<em>` bold, `<code>` backticks, `<pre><code>` fenced,
  links made absolute); given answers from `Your puzzle answer was <code>…</code>`; the open part from the
  form's hidden `level` input. The reply to an answer is the page's `<article>` text.
- Shown with `TextView.markdown`, `Input`/`InputState` (the cookie field masked), theme colours, and the
  first installed of JetBrains Mono, Cascadia Mono, Cascadia Code, Consolas, Menlo, Courier New.

## Watch out

- Herdr lets mods write only under its own home, after resolving links. A mod folder that is a symlink or
  junction into another repo cannot write its own `local.json`, which is why the cookie lives under
  `data/`.
- Start the first load from `cx.timer.after(0, …, {owner: this})`, not in `init` directly: when another
  mod's key opens the pane, work started inside `init` belongs to that mod and can die with it.
- Keep the `init` `cx` for redraws after an `await`; an event's `cx` is stale by then.
- `import.meta.url` is undefined in Herdr, so the mod's folder name is the `MOD` constant at the top of
  `main.js`. Installed under another name? Change it there.
- Spaces in the ASCII art must survive: give each run `whitespace_nowrap()` and each line a fixed height.
- The calendar's colours come from the logged-in page's inline `<style>`; logged out, the art is grey.
- AoC asks people not to share their inputs: keep the cache out of git.
- The input path is copied with backslashes on Windows and as-is elsewhere.

## Done when

- `herdr-app check mods/advent-of-code` passes.
- Opened with no cookie it shows the login steps; `c` shows the current year's calendar with the art,
  the day chips and, in December, the unlock countdown.
- `[` goes to 2024: 25 chips, the art for all 25 days; `enter` on a day shows its puzzle as Markdown.
- After pasting a valid cookie the header shows your AoC name and star count and earned stars are gold.
- `i` on a released day saves the input, shows its line count and first lines, and copies the path.
- Submitting a wrong answer shows `Wrong` with too high/low; submitting again within a minute shows
  `Too soon` with the wait; a right answer shows `Correct` and part two.
