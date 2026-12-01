// Advent of Code for Herdr: the year's ASCII calendar, a day's puzzle, your input, and answer submission.
// https://github.com/fn-bruce/herdr-advent-of-code
//
// Open:  herdr-app do pane.split --direction right --mod advent-of-code [--props '{"year":2025}']
//        or the key in this repo's keys.json.
//
// Login: AoC signs in through GitHub/Google/Reddit in a browser, so the pane uses the "session"
// cookie from that browser (DevTools > Application > Cookies > adventofcode.com > session).
// It is kept in <app home>/data/<mod>/session.json (Herdr lets mods write only under its home).
// Optional mods/<mod>/local.json, read only: { "userAgent": "..." } (AoC asks tools to identify themselves).
//
// Cache: <app home>/cache/<mod>/<year>/ (AoC asks people not to share inputs, so keep it out of git).
// Calendars refresh after 10 minutes, puzzles after a submit or r, inputs never. Requests are
// spaced at least 3 s apart and run one at a time.
//
// Keys, calendar: j/k day   g/G first/last   enter open   [ ] year   r refresh   L log in   o browser
//                 esc/h back to the terminal   q close
// Keys, day:      j/k scroll   d/u half page   a answer   i input (fetch, copy path)   o browser
//                 n/p next/prev day   r refresh   L log in   esc/h calendar   q close
// Answer:         type, enter, then y submit / n back.  Login: o open login page, i paste, enter save,
//                 c browse logged out.
// Test hook:      herdr-app do advent-of-code.key-<keystroke>

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView, Input, InputState } from "gpui-base";
import { props, theme, run, focused, panes, checking, nextCommand, appHome, readTextFile, fonts, window } from "herdr";
import * as fs from "fs/promises";

const BASE = "https://adventofcode.com";
// This mod's folder name. Installed under another name (a clash)? Change it here: it names the pane
// lookup, the key commands (<MOD>.key-…) and the data and cache folders.
const MOD = "advent-of-code";
const UA = "herdr-advent-of-code (+https://github.com/fn-bruce/herdr-advent-of-code)";
const IS_WIN = () => /^[A-Za-z]:/.test(appHome());
const GAP_MS = 3000; // between requests
const CAL_TTL = 10 * 60 * 1000;
const LINE = 40; // scroll step
const ROW = 17; // calendar line height
const MAX_W = 860; // reading column; wider panes center it with side margins
const GOLD = "#ffff66";

const errText = (e) => String(e?.message ?? e);
const pad2 = (n) => String(n).padStart(2, "0");

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (s) => String(s ?? "").replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENT[e] ?? m;
});
const strip = (s) => decode(String(s ?? "").replace(/<[^>]+>/g, ""));
const classesOf = (attrs) => (attrs.match(/class="([^"]*)"/)?.[1] ?? "").split(/\s+/).filter(Boolean);
const hex = (c) => (c.length === 4 ? "#" + [...c.slice(1)].map((x) => x + x).join("") : c).toLowerCase();

// AoC unlocks puzzles at midnight US Eastern (UTC-5) on December 1..N.
const unlockAt = (year, day) => Date.UTC(year, 11, day, 5, 0, 0);
function latestYear(now = Date.now()) { const y = new Date(now).getUTCFullYear(); return now >= unlockAt(y, 1) ? y : y - 1; }
const dayCount = (year) => (year >= 2025 ? 12 : 25);

// ---- parsing ----------------------------------------------------------------------------

// The calendar <pre> as lines of colored runs: [{ text, color, day }]. color is a hex, or a
// theme name ("muted", "dim", "foreground"), or null for hidden text (unearned star marks).
function parseCalendar(html) {
  const pre = html.match(/<pre class="calendar[^"]*">([\s\S]*?)<\/pre>/);
  if (!pre) return null;
  const css = {}; // class -> color, from the page's inline <style> (the year's art colors)
  for (const st of html.matchAll(/<style>([\s\S]*?)<\/style>/g)) {
    for (const r of st[1].matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const c = r[2].match(/(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{3,6})\b/);
      if (!c) continue;
      for (const sel of r[1].split(",")) { const k = sel.trim().match(/\.([\w-]+)\s*$/); if (k) css[k[1]] = hex(c[1]); }
    }
  }
  const body = pre[1].replace(/<script[\s\S]*?<\/script>/g, "");
  const days = {};
  const lines = [[]];
  const stack = [];
  const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m; (m = re.exec(body));) {
    if (m[5] != null) {
      const fr = resolve(stack, css);
      const parts = decode(m[5]).split("\n");
      parts.forEach((text, i) => {
        if (i > 0) lines.push([]);
        if (text) lines[lines.length - 1].push({ text, ...fr });
      });
      continue;
    }
    const [, close, tag, attrs, self] = m;
    if (close) { const i = stack.map((f) => f.tag).lastIndexOf(tag.toLowerCase()); if (i >= 0) stack.length = i; continue; }
    if (self || /^(br|img|input)$/i.test(tag)) continue;
    const cls = classesOf(attrs);
    const dm = cls.map((c) => c.match(/^calendar-day(\d+)$/)).find(Boolean);
    const style = attrs.match(/style="[^"]*?color\s*:\s*(#[0-9a-fA-F]{3,6})/);
    const f = { tag: tag.toLowerCase(), cls, color: style ? hex(style[1]) : null };
    if (dm) {
      const n = Number(dm[1]);
      const label = attrs.match(/aria-label="([^"]*)"/)?.[1] ?? "";
      const stars = cls.includes("calendar-verycomplete") || /two stars/.test(label) ? 2 : cls.includes("calendar-complete") || /one star/.test(label) ? 1 : 0;
      f.day = n; f.released = f.tag === "a";
      f.stars = stars;
      days[n] = { released: f.released, stars };
    }
    stack.push(f);
  }
  while (lines.length && !lines[lines.length - 1].length) lines.pop();
  const user = html.match(/<div class="user">([\s\S]*?)<\/div>/);
  return {
    lines, days,
    user: user ? strip(user[1].replace(/<span class="star-count">[\s\S]*?<\/span>/, "")).replace(/\(AoC\+\+\)/, "").trim() : null,
    total: user ? Number(strip(user[1]).match(/(\d+)\*/)?.[1] ?? 0) : null,
  };
}

function resolve(stack, css) {
  let day = null, released = false, stars = 0;
  for (const f of stack) if (f.day != null) { day = f.day; released = f.released; stars = f.stars; }
  for (let i = stack.length - 1; i >= 0; i--) {
    const f = stack[i];
    if (f.cls.includes("calendar-mark-complete")) return { day, color: stars >= 1 ? GOLD : null };
    if (f.cls.includes("calendar-mark-verycomplete")) return { day, color: stars >= 2 ? GOLD : null };
    if (f.cls.includes("calendar-day")) return { day, color: released ? "foreground" : "dim", num: true };
    if (f.color) return { day, color: f.color };
    const c = f.cls.find((k) => css[k]);
    if (c) return { day, color: css[c] };
  }
  return { day, color: day != null && released ? "muted" : "dim" };
}

// A puzzle page: its articles as Markdown, the answers you gave, and the part still open.
function parseDay(html) {
  const arts = [...html.matchAll(/<article class="day-desc">([\s\S]*?)<\/article>/g)].map((m) => m[1]);
  const answers = [...html.matchAll(/Your puzzle answer was <code>([^<]*)<\/code>/g)].map((m) => decode(m[1]));
  const level = Number(html.match(/name="level" value="(\d)"/)?.[1] ?? 0) || null;
  const title = strip(arts[0]?.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? "").replace(/^-+\s*|\s*-+$/g, "");
  const parts = arts.map((a, i) => toMd(a) + (answers[i] ? `\n\nYour answer: **\`${answers[i]}\`** ★` : ""));
  return { title, parts, answers, level, done: !level && answers.length > 0, loggedIn: !/identify yourself via one of these services/.test(html) };
}

function toMd(html) {
  const keep = [];
  const hold = (s) => `\u0000${keep.push(s) - 1}\u0000`;
  let s = html;
  s = s.replace(/<pre><code>([\s\S]*?)<\/code><\/pre>/g, (_, c) => hold("\n\n```\n" + strip(c).replace(/\n$/, "") + "\n```\n\n"));
  s = s.replace(/<code>([\s\S]*?)<\/code>/g, (_, c) => {
    const inner = strip(c);
    const tick = inner.includes("`") ? "``" : "`";
    const code = `${tick}${inner.startsWith("`") ? " " : ""}${inner}${tick}`;
    return hold(/<em>/.test(c) ? `**${code}**` : code);
  });
  s = s.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/g, (_, h) => `\n\n## ${strip(h).replace(/^-+\s*|\s*-+$/g, "")}\n\n`);
  s = s.replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, h, t) => hold(`[${strip(t)}](${h.startsWith("/") ? BASE + h : h})`));
  s = s.replace(/<em[^>]*>([\s\S]*?)<\/em>/g, (_, t) => `**${t}**`);
  s = s.replace(/<li>/g, "\n- ").replace(/<\/li>\s*/g, "").replace(/<\/?ul>/g, "\n\n");
  s = s.replace(/<\/?p[^>]*>/g, "\n\n");
  s = s.replace(/<[^>]+>/g, "");
  s = decode(s).replace(/[ \t]*\n[ \t]*/g, (m) => m.replace(/[ \t]/g, "")).replace(/\n{3,}/g, "\n\n");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]).replace(/\n{3,}/g, "\n\n").trim();
}

// The reply to a submitted answer.
function parseAnswer(html) {
  const text = strip(html.match(/<article>([\s\S]*?)<\/article>/)?.[1] ?? html).replace(/\s+/g, " ").trim();
  const kind = /That's the right answer/i.test(text) ? "right"
    : /answer too recently|left to wait/i.test(text) ? "wait"
    : /not the right answer/i.test(text) ? "wrong"
    : /already complete|don't seem to be solving the right level/i.test(text) ? "done" : "other";
  const hint = /too high/i.test(text) ? "too high" : /too low/i.test(text) ? "too low" : null;
  const wait = text.match(/You have ([^.]*?) left to wait/)?.[1] ?? text.match(/wait (one minute|\d+ minutes?)/)?.[1] ?? null;
  return { kind, hint, wait, text: text.replace(/\s*\[Return to[^\]]*\]\s*/g, " ").replace(/\s*If you're stuck[^.]*\.[^.]*\.?/i, "").trim() };
}

// ---- the view ---------------------------------------------------------------------------

export default class Aoc extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.handle = cx.focus_handle();
    this.year = Number(p.year) || latestYear();
    this.cursor = 1; // selected day
    this.view = "calendar"; // calendar | day | answer | confirm | result | login
    this.cal = {}; // year -> parsed calendar
    this.page = null; // { year, day, title, parts, answers, level, done }
    this.input = null; // { year, day, path, lines, preview }
    this.result = null; // parseAnswer() + { answer, level }
    this.conf = {}; this.session = null;
    this.busy = null; this.error = null; this.toast = null;
    this.y = 0; this.viewH = 0; this.contentH = 0;
    this.lastReq = 0; this.queue = Promise.resolve();
    const have = fonts?.() ?? [];
    this.mono = ["JetBrains Mono", "Cascadia Mono", "Cascadia Code", "Consolas", "Menlo", "Courier New"].find((f) => have.includes(f)) ?? null;
    this.answerBox = InputState.new({ placeholder: "your answer" });
    this.answerBox.on("submit", (_e, cx) => this.toConfirm(cx));
    this.loginBox = InputState.new({ placeholder: "paste the session cookie value" });
    this.loginBox.set_masked?.(true);
    this.loginBox.on("submit", (_e, cx) => this.saveSession(cx));
    this.typing = null; // "answer" | "login" while a box has the keyboard
    if (checking()) return;
    try { this.cursor = Number(localStorage.getItem(`aoc:day:${this.year}`)) || this.firstOpenDay(); } catch {}
    // Start network and file work from a timer the view owns (a key in another mod can open this pane
    // from inside that mod's host call; work started there dies with it).
    this.acx = cx; // async work redraws through the init context: an event cx is stale after an await
    cx.timer.after(0, (cx) => this.start(cx), { owner: this });
    cx.timer.every(30000, (cx) => { if (window()?.visible && this.view === "calendar" && this.year === latestYear()) cx.notify(); }, { owner: this });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") { if (panes().some((x) => x.mod === MOD && x.focused)) this.focus(); }
        else if (c.startsWith("key-")) { const ks = c.slice(4); this.key({ keystroke: ks, key: ks, key_char: ks.length === 1 ? ks : undefined, modifiers: {} }, cx); }
        cx.notify();
      }
    });
    this.focus();
    for (const ms of [150, 400]) cx.timer.after(ms, () => { if (!this.handle.is_focused() && !this.typing) this.focus(); });
  }

  focus() {
    if (this.typing === "answer") this.answerBox.focus();
    else if (this.typing === "login") this.loginBox.focus();
    else this.handle.focus();
  }

  async start(cx) {
    await this.readConfig();
    if (!this.session) { this.view = "login"; cx.notify(); }
    await this.loadCalendar(cx, false);
  }

  // ---- config, cache, network ---------------------------------------------------------

  get configPath() { return `${appHome()}/mods/${MOD}/local.json`.replace(/\\/g, "/"); }
  get sessionPath() { return `${appHome()}/data/${MOD}/session.json`.replace(/\\/g, "/"); }
  get cacheDir() { return `${appHome()}/cache/${MOD}`.replace(/\\/g, "/"); }

  async readConfig() {
    let text = null;
    try { text = await readTextFile(this.configPath); } catch {}
    try { this.conf = JSON.parse(text ?? "{}") ?? {}; } catch (e) { this.conf = {}; this.error = `local.json isn't valid JSON: ${errText(e)}`; }
    let saved = null;
    try { saved = JSON.parse((await readTextFile(this.sessionPath)) ?? "null")?.session ?? null; } catch {}
    const s = saved ?? this.conf.session;
    this.session = typeof s === "string" && s.trim() ? s.trim() : null;
  }

  async cacheRead(name) {
    try { return await readTextFile(`${this.cacheDir}/${name}`); } catch { return null; }
  }
  async cacheWrite(name, text) {
    const path = `${this.cacheDir}/${name}`;
    await fs.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await fs.writeFile(path, text);
    return path;
  }

  sleep(ms) { return new Promise((res) => this.acx.timer.after(ms, () => res(), { owner: this })); }

  // One request at a time, GAP_MS apart. Returns { status, text }.
  request(path, opts = {}) {
    const go = async () => {
      const wait = this.lastReq + GAP_MS - Date.now();
      if (wait > 0) await this.sleep(wait);
      this.lastReq = Date.now();
      const headers = { "User-Agent": this.conf.userAgent || UA, ...(opts.headers ?? {}) };
      if (this.session) headers.Cookie = `session=${this.session}`;
      const r = await fetch(BASE + path, { method: opts.method ?? "GET", headers, body: opts.body });
      return { status: r.status, text: await r.text() };
    };
    const p = this.queue.then(go, go);
    this.queue = p.catch(() => {});
    return p;
  }

  flash(msg, cx, ms = 2500) {
    this.toast = msg; cx.notify();
    cx.timer.after(ms, (cx) => { if (this.toast === msg) { this.toast = null; cx.notify(); } }, { owner: this });
  }

  // ---- calendar ---------------------------------------------------------------------

  async loadCalendar(cx, force) {
    cx = this.acx ?? cx;
    const year = this.year;
    const name = `${year}/calendar.json`;
    let cached = null;
    try { cached = JSON.parse((await this.cacheRead(name)) ?? "null"); } catch {}
    if (cached?.html && (cached.session ?? null) === (this.session?.slice(-8) ?? null)) {
      this.cal[year] = { ...parseCalendar(cached.html), at: cached.at };
      this.clampCursor(); cx.notify();
      if (!force && Date.now() - cached.at < CAL_TTL) return;
    }
    this.busy = `loading ${year}`; this.error = null; cx.notify();
    try {
      const r = await this.request(`/${year}`);
      if (r.status !== 200) throw new Error(`adventofcode.com said ${r.status}`);
      const parsed = parseCalendar(r.text);
      if (!parsed) throw new Error("No calendar on that page");
      this.cal[year] = { ...parsed, at: Date.now() };
      await this.cacheWrite(name, JSON.stringify({ at: Date.now(), session: this.session?.slice(-8) ?? null, html: r.text }));
      if (this.session && !parsed.user) { this.error = "The session cookie is no longer accepted: press L to log in again."; }
      this.clampCursor();
    } catch (e) { this.error = errText(e); }
    if (this.year === year) this.busy = null;
    cx.notify();
  }

  firstOpenDay() {
    const c = this.cal[this.year];
    const n = dayCount(this.year);
    for (let d = 1; d <= n; d++) if (this.released(d) && (c?.days[d]?.stars ?? 0) < 2) return d;
    return 1;
  }
  released(d) { return this.cal[this.year]?.days[d]?.released ?? Date.now() >= unlockAt(this.year, d); }
  days() { return Math.max(dayCount(this.year), ...Object.keys(this.cal[this.year]?.days ?? {}).map(Number)); }
  clampCursor() { this.cursor = Math.min(Math.max(1, this.cursor), this.days()); }

  setYear(year, cx) {
    const max = latestYear();
    year = Math.min(Math.max(2015, year), max);
    if (year === this.year) return;
    this.year = year; this.y = 0;
    let saved = 0;
    try { saved = Number(localStorage.getItem(`aoc:day:${year}`)) || 0; } catch {}
    this.cursor = saved || 1;
    this.loadCalendar(cx, false).then(() => { if (!saved) { this.cursor = this.firstOpenDay(); this.acx?.notify(); } });
  }

  moveDay(delta) {
    this.cursor = Math.min(Math.max(1, this.cursor + delta), this.days());
    try { localStorage.setItem(`aoc:day:${this.year}`, String(this.cursor)); } catch {}
    this.revealDay();
  }
  revealDay() {
    const lines = this.cal[this.year]?.lines ?? [];
    const i = lines.findIndex((l) => l.some((r) => r.day === this.cursor));
    if (i < 0) return;
    const top = i * ROW, bottom = top + ROW * 2;
    if (top < this.y) this.y = Math.max(0, top - ROW);
    else if (bottom > this.y + this.viewH) this.y = Math.min(this.maxY(), bottom - this.viewH + ROW);
  }

  // ---- a day --------------------------------------------------------------------------

  async openDay(day, cx, force = false) {
    cx = this.acx ?? cx;
    if (!this.released(day)) { this.flash(`Day ${day} isn't out yet`, cx); return; }
    this.cursor = day; this.view = "day"; this.y = 0; this.result = null;
    try { localStorage.setItem(`aoc:day:${this.year}`, String(day)); } catch {}
    const year = this.year;
    const name = `${year}/day${pad2(day)}.html`;
    if (!this.page || this.page.year !== year || this.page.day !== day) this.page = null;
    this.input = null;
    this.peekInput(year, day, cx);
    const cached = force ? null : await this.cacheRead(name);
    if (cached) { this.page = { year, day, ...parseDay(cached) }; cx.notify(); return; }
    this.busy = `loading day ${day}`; this.error = null; cx.notify();
    try {
      const r = await this.request(`/${year}/day/${day}`);
      if (r.status === 404) throw new Error(`Day ${day} isn't out yet`);
      if (r.status !== 200) throw new Error(`adventofcode.com said ${r.status}`);
      const parsed = parseDay(r.text);
      if (parsed.loggedIn) await this.cacheWrite(name, r.text); // a logged-out page has no answers: don't keep it
      if (this.cursor === day && this.year === year) this.page = { year, day, ...parsed };
    } catch (e) { this.error = errText(e); }
    this.busy = null; cx.notify();
  }

  inputName(year, day) { return `${year}/day${pad2(day)}.txt`; }
  async peekInput(year, day, cx) {
    const text = await this.cacheRead(this.inputName(year, day));
    if (text != null) { this.setInput(year, day, text); cx.notify(); }
  }
  setInput(year, day, text) {
    const lines = text.replace(/\n$/, "").split("\n");
    this.input = { year, day, path: `${this.cacheDir}/${this.inputName(year, day)}`, lines: lines.length, chars: text.length,
      preview: lines.slice(0, 4).map((l) => (l.length > 90 ? l.slice(0, 90) + " …" : l)) };
  }

  // i: fetch the input once (cached for good), copy its path.
  async getInput(cx) {
    cx = this.acx ?? cx;
    const { year, day } = this.page ?? {};
    if (!year) return;
    if (!this.session) { this.view = "login"; cx.notify(); return; }
    if (!this.input || this.input.day !== day || this.input.year !== year) {
      this.busy = "fetching input"; cx.notify();
      try {
        const r = await this.request(`/${year}/day/${day}/input`);
        if (r.status !== 200) throw new Error(r.status === 400 ? "Not logged in (press L)" : `adventofcode.com said ${r.status}`);
        await this.cacheWrite(this.inputName(year, day), r.text);
        this.setInput(year, day, r.text);
      } catch (e) { this.busy = null; this.error = errText(e); cx.notify(); return; }
      this.busy = null;
    }
    const path = IS_WIN() ? this.input.path.replace(/\//g, "\\") : this.input.path;
    cx.write_to_clipboard(path);
    this.flash("Input path copied", cx);
  }

  // ---- answering --------------------------------------------------------------------------

  tries() {
    try { return JSON.parse(localStorage.getItem(`aoc:tries:${this.page.year}-${this.page.day}`) ?? "[]"); } catch { return []; }
  }
  addTry(t) {
    try { localStorage.setItem(`aoc:tries:${this.page.year}-${this.page.day}`, JSON.stringify([...this.tries(), t].slice(-20))); } catch {}
  }

  startAnswer(cx) {
    if (!this.page) return;
    if (!this.session) { this.view = "login"; return; }
    if (!this.page.level) { this.flash(this.page.done ? "Both parts are done" : "Nothing to answer on this page", cx); return; }
    this.view = "answer"; this.typing = "answer";
    cx.timer.after(30, () => this.answerBox.focus(), { owner: this });
  }

  toConfirm(cx) {
    if (this.view !== "answer") return;
    const a = this.answerBox.value().trim();
    if (!a) return;
    this.typing = null; this.view = "confirm"; this.handle.focus(); cx.notify();
  }

  async submit(cx) {
    cx = this.acx ?? cx;
    if (this.view !== "confirm" || this.busy) return;
    const answer = this.answerBox.value().trim();
    const { year, day, level } = this.page;
    this.busy = "submitting"; this.error = null; cx.notify();
    try {
      const r = await this.request(`/${year}/day/${day}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `level=${level}&answer=${encodeURIComponent(answer)}`,
      });
      if (r.status !== 200) throw new Error(`adventofcode.com said ${r.status}`);
      const res = parseAnswer(r.text);
      this.result = { ...res, answer, level };
      this.addTry({ level, answer, kind: res.kind, hint: res.hint, at: Date.now() });
      this.view = "result";
      if (res.kind === "right") {
        this.answerBox.set_value("");
        this.busy = "refreshing"; cx.notify();
        await this.openDay(day, cx, true);
        this.view = "result";
        await this.loadCalendar(cx, true);
      }
    } catch (e) { this.error = errText(e); this.view = "day"; }
    this.busy = null; cx.notify();
  }

  // ---- login ------------------------------------------------------------------------------

  async saveSession(cx) {
    cx = this.acx ?? cx;
    if (this.view !== "login") return;
    const v = this.loginBox.value().trim().replace(/^session=/, "").replace(/;.*$/, "");
    if (!v) return;
    this.typing = null; this.handle.focus();
    this.busy = "checking the cookie"; this.error = null; cx.notify();
    const before = this.session;
    this.session = v;
    try {
      const r = await this.request(`/${this.year}`);
      const parsed = r.status === 200 ? parseCalendar(r.text) : null;
      if (!parsed?.user) throw new Error("adventofcode.com didn't accept that cookie (copy the whole value of the session cookie)");
      const dir = this.sessionPath.slice(0, this.sessionPath.lastIndexOf("/"));
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(this.sessionPath, JSON.stringify({ session: v, saved: new Date().toISOString() }, null, 2) + "\n");
      this.loginBox.set_value("");
      this.cal[this.year] = { ...parsed, at: Date.now() };
      await this.cacheWrite(`${this.year}/calendar.json`, JSON.stringify({ at: Date.now(), session: v.slice(-8), html: r.text }));
      this.view = "calendar"; this.cursor = this.firstOpenDay(); this.page = null;
      this.flash(`Logged in as ${parsed.user}`, cx, 4000);
    } catch (e) { this.session = before; this.error = errText(e); }
    this.busy = null; cx.notify();
  }

  // ---- pane ---------------------------------------------------------------------------

  openUrl(url, cx) { cx.open_url(url); }
  closePane() {
    const mine = panes().filter((p) => p.mod === MOD);
    const f = focused()?.pane;
    const target = mine.find((p) => p.pane === f) ?? (mine.length === 1 ? mine[0] : mine.find((p) => p.focused)) ?? null;
    if (target) run("pane.close", { pane: target.pane });
  }
  back() { run("pane.go", { direction: "left" }); }

  // ---- keys -------------------------------------------------------------------------------

  maxY() { return Math.max(0, this.contentH - this.viewH); }
  scrollTo(y) { this.y = Math.round(Math.min(Math.max(0, y), this.maxY())); }

  key(e, cx) {
    const handled = ({
      calendar: this.keyCalendar, day: this.keyDay, answer: this.keyAnswer, confirm: this.keyConfirm,
      result: this.keyResult, login: this.keyLogin,
    }[this.view] ?? (() => false)).call(this, e, cx);
    if (handled) { cx.stop_propagation(); cx.notify(); }
  }

  keyScroll(e) {
    const k = e.keystroke;
    const half = Math.max(LINE, this.viewH / 2), page = Math.max(LINE, this.viewH - LINE);
    if (k === "down" || k === "j") this.scrollTo(this.y + LINE);
    else if (k === "up" || k === "k") this.scrollTo(this.y - LINE);
    else if (k === "ctrl-d" || k === "d" || k === "space") this.scrollTo(this.y + half);
    else if (k === "ctrl-u" || k === "u") this.scrollTo(this.y - half);
    else if (k === "pagedown") this.scrollTo(this.y + page);
    else if (k === "pageup") this.scrollTo(this.y - page);
    else if (k === "home" || k === "g") this.scrollTo(0);
    else if (k === "end" || k === "shift-g" || e.key_char === "G") this.scrollTo(this.maxY());
    else return false;
    return true;
  }

  keyCalendar(e, cx) {
    const k = e.keystroke, ch = e.key_char;
    if (k === "j" || k === "down") this.moveDay(1);
    else if (k === "k" || k === "up") this.moveDay(-1);
    else if (k === "g" || k === "home") this.moveDay(-99);
    else if (k === "shift-g" || ch === "G" || k === "end") this.moveDay(99);
    else if (k === "enter" || k === "l" || k === "right") this.openDay(this.cursor, cx);
    else if (ch === "[" || k === "[") this.setYear(this.year - 1, cx);
    else if (ch === "]" || k === "]") this.setYear(this.year + 1, cx);
    else if (k === "r") this.loadCalendar(cx, true);
    else if (k === "shift-l" || ch === "L") { this.view = "login"; this.error = null; }
    else if (k === "o") this.openUrl(`${BASE}/${this.year}`, cx);
    else if (k === "q") this.closePane();
    else if (k === "escape" || k === "h") this.back();
    else return false;
    return true;
  }

  keyDay(e, cx) {
    const k = e.keystroke, ch = e.key_char;
    if (this.keyScroll(e)) return true;
    if (k === "a") this.startAnswer(cx);
    else if (k === "i") this.getInput(cx);
    else if (k === "o") this.openUrl(`${BASE}/${this.year}/day/${this.cursor}`, cx);
    else if (k === "n" && this.cursor < this.days()) this.openDay(this.cursor + 1, cx);
    else if (k === "p" && this.cursor > 1) this.openDay(this.cursor - 1, cx);
    else if (k === "r") this.openDay(this.cursor, cx, true);
    else if (k === "shift-l" || ch === "L") { this.view = "login"; this.error = null; }
    else if (k === "escape" || k === "h" || k === "backspace") { this.view = "calendar"; this.y = 0; this.error = null; this.revealDay(); }
    else if (k === "q") this.closePane();
    else return false;
    return true;
  }

  keyAnswer(e, cx) {
    const k = e.keystroke;
    if (k === "escape") { if (this.typing) { this.typing = null; this.handle.focus(); } else this.view = "day"; return true; }
    if (k === "enter") { this.toConfirm(cx); return true; }
    if (this.typing) return false;
    if (k === "i" || k === "a" || k === "tab") { this.typing = "answer"; cx.timer.after(30, () => this.answerBox.focus(), { owner: this }); }
    else if (k === "q" || k === "h") this.view = "day";
    else return false;
    return true;
  }

  keyConfirm(e, cx) {
    const k = e.keystroke;
    if (k === "y") this.submit(cx);
    else if (k === "n" || k === "escape") { this.view = "answer"; this.typing = "answer"; cx.timer.after(30, () => this.answerBox.focus(), { owner: this }); }
    else if (k === "q") this.view = "day";
    else return false;
    return true;
  }

  keyResult(e, cx) {
    const k = e.keystroke;
    if (k === "a" && this.page?.level) { this.startAnswer(cx); }
    else if (k === "enter" || k === "escape" || k === "h" || k === "q") { this.view = "day"; this.y = 0; }
    else if (k === "i") { this.view = "day"; this.getInput(cx); }
    else return false;
    return true;
  }

  keyLogin(e, cx) {
    const k = e.keystroke;
    if (k === "escape") {
      if (this.typing) { this.typing = null; this.handle.focus(); }
      else if (this.session) { this.view = "calendar"; this.error = null; }
      else this.back();
      return true;
    }
    if (k === "enter" && this.typing) { this.saveSession(cx); return true; }
    if (this.typing) return false;
    if (k === "o") this.openUrl(`${BASE}/auth/login`, cx);
    else if (k === "i" || k === "enter" || k === "tab") { this.typing = "login"; cx.timer.after(30, () => this.loginBox.focus(), { owner: this }); }
    else if (k === "c") { this.view = "calendar"; this.error = null; }
    else if (k === "q") this.closePane();
    else return false;
    return true;
  }

  // ---- drawing ----------------------------------------------------------------------------

  mono_(el) { return this.mono ? el.font_family(this.mono) : el; }
  pill(t, text, color) { return div().flex_none().px(6).h(17).rounded(5).text_size(10.5).flex().items_center().bg(color + "28").text_color(color).child(text); }
  keyHint(t, pairs) {
    return h_flex().flex_none().flex_wrap().gap_x(14).gap_y(2).px(14).py(5).bg(t.chrome).border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
      .children(pairs.map(([k, what]) => h_flex().gap(5).child(div().text_color(t.foreground).child(k)).child(div().child(what))));
  }
  stars(t, n) {
    return h_flex().gap(1).text_size(12)
      .child(div().text_color(n >= 1 ? GOLD : t.border).child("*"))
      .child(div().text_color(n >= 2 ? GOLD : t.border).child("*"));
  }
  box(t, active, child) { return div().rounded(6).border_1().border_color(active ? t.accent : t.border).bg(t.chrome).child(child); }

  countdown() {
    if (this.year !== latestYear()) return null;
    const now = Date.now();
    for (let d = 1; d <= this.days(); d++) {
      const at = unlockAt(this.year, d);
      if (at > now) {
        const s = Math.floor((at - now) / 1000);
        return `day ${d} in ${Math.floor(s / 3600)}h ${pad2(Math.floor(s / 60) % 60)}m`;
      }
    }
    return null;
  }

  calendarBody(t) {
    const c = this.cal[this.year];
    if (!c) return div().text_color(this.error ? t.blocked : t.dim).child(this.error ?? "Loading…");
    const color = (r) => (r.color == null ? null : r.color[0] === "#" ? r.color : t[r.color] ?? t.muted);
    const lines = c.lines.map((line, i) => this.mono_(h_flex().id(`cl-${i}`).h(ROW).text_size(13).whitespace_nowrap()
      .children(line.map((r, j) => {
        const sel = r.day != null && r.day === this.cursor;
        const col = color(r);
        return div().id(`cr-${i}-${j}`).flex_none().whitespace_nowrap()
          .text_color(col ?? t.background + "00")
          .when(sel, (el) => el.bg(t.selected))
          .when(r.num && sel, (el) => el.text_color(t.accent).font_semibold())
          .when(r.day != null, (el) => el.cursor_pointer().on_click((_e, cx) => { this.cursor = r.day; this.openDay(r.day, cx); this.handle.focus(); cx.notify(); }))
          .child(r.text);
      }))));
    return v_flex().gap(0).children(lines);
  }

  dayStrip(t) {
    const c = this.cal[this.year];
    const n = this.days();
    return h_flex().flex_wrap().gap(6).children(Array.from({ length: n }, (_, i) => {
      const d = i + 1, s = c?.days[d]?.stars ?? 0, out = this.released(d), sel = d === this.cursor;
      return h_flex().id(`ds-${d}`).gap(4).items_center().px(6).py(2).rounded(5).border_1()
        .border_color(sel ? t.accent : t.border).when(sel, (el) => el.bg(t.raised))
        .when(out, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { this.cursor = d; this.openDay(d, cx); this.handle.focus(); cx.notify(); }))
        .child(div().text_size(11.5).text_color(out ? t.foreground : t.dim).child(String(d)))
        .child(this.stars(t, s));
    }));
  }

  dayBody(t) {
    const p = this.page;
    if (!p) return div().text_color(this.error ? t.blocked : t.dim).child(this.error ?? "Loading…");
    const col = v_flex().gap(14);
    p.parts.forEach((md, i) => col.child(TextView.markdown(`aoc-${p.year}-${p.day}-${i}-${md.length}`, md).selectable(true)));
    if (!p.loggedIn) col.child(div().text_color(t.working).child("Logged out: press L to log in for your input, part two and answers."));
    else if (p.level) col.child(h_flex().gap(8).items_center().child(this.pill(t, `part ${p.level} open`, t.accent)).child(div().text_size(12).text_color(t.dim).child("press a to answer")));
    else if (p.done) col.child(this.pill(t, "both parts done", GOLD));
    const tries = this.tries().filter((x) => x.kind !== "right" && x.level === p.level);
    if (p.level && tries.length) col.child(v_flex().gap(4)
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(`WRONG SO FAR · PART ${p.level}`))
      .child(h_flex().flex_wrap().gap(6).children(tries.map((x) => this.mono_(div().px(6).py(1).rounded(4).bg(t.chrome).text_size(11.5).text_color(t.muted).child(`${x.answer}${x.hint ? ` (${x.hint})` : x.kind === "wait" ? " (wait)" : ""}`))))));
    if (this.input?.day === p.day && this.input.year === p.year) {
      const inp = this.input;
      col.child(v_flex().gap(4)
        .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(`INPUT · ${inp.lines} lines · ${inp.chars} chars`))
        .child(this.mono_(v_flex().p(8).rounded(6).border_1().border_color(t.border).bg(t.chrome).text_size(11).text_color(t.muted)
          .children(inp.preview.map((l, i) => div().id(`ip-${i}`).whitespace_nowrap().overflow_hidden().child(l || " ")))))
        .child(div().text_size(11).text_color(t.dim).child(inp.path)));
    }
    return col;
  }

  answerBody(t) {
    const p = this.page;
    const tries = this.tries().filter((x) => x.level === p.level);
    const a = this.answerBox.value().trim();
    const repeat = tries.find((x) => x.answer === a && x.kind === "wrong");
    return v_flex().gap(12)
      .child(div().text_size(15).font_semibold().child(`Day ${p.day} · part ${p.level}`))
      .child(div().text_color(t.muted).child(p.title))
      .child(this.box(t, this.typing === "answer", this.mono_(Input.new(this.answerBox).w_full())))
      .when(this.view === "confirm", (el) => el.child(v_flex().gap(6).p(12).rounded(6).border_1().border_color(t.working).bg(t.working + "14")
        .child(div().child(`Submit ${a} for ${p.year} day ${p.day} part ${p.level}?`))
        .when(Boolean(repeat), (el) => el.child(div().text_color(t.blocked).child(`You already tried this and it was wrong${repeat?.hint ? ` (${repeat.hint})` : ""}.`)))
        .child(div().text_size(12).text_color(t.dim).child("Wrong answers start a cooldown (1 minute, growing with each miss)."))));
  }

  resultBody(t) {
    const r = this.result;
    const [label, color] = { right: ["Correct", t.done], wrong: ["Wrong", t.blocked], wait: ["Too soon", t.working], done: ["Already solved", t.muted] }[r.kind] ?? ["Reply", t.muted];
    return v_flex().gap(12)
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(22).font_semibold().text_color(color).child(label))
        .when(Boolean(r.hint), (el) => el.child(this.pill(t, r.hint, t.blocked)))
        .when(Boolean(r.wait), (el) => el.child(this.pill(t, `wait ${r.wait}`, t.working))))
      .child(this.mono_(div().text_color(t.muted).child(`part ${r.level}: ${r.answer}`)))
      .child(div().text_color(t.foreground).child(r.text))
      .when(r.kind === "right" && this.page?.level, (el) => el.child(div().text_color(t.accent).child(`Part ${this.page.level} is open: enter to read it, a to answer.`)));
  }

  loginBody(t) {
    const step = (n, text) => h_flex().gap(10).items_start().child(div().flex_none().w(18).text_color(t.accent).child(`${n}.`)).child(div().flex_1().min_w(0).whitespace_normal().text_color(t.foreground).child(text));
    return v_flex().gap(12).max_w(620)
      .child(div().text_size(16).font_semibold().child(this.session ? "Log in again" : "Log in to Advent of Code"))
      .child(div().text_color(t.muted).child("AoC signs in through GitHub, Google or Reddit in your browser. This pane then uses that browser's session cookie."))
      .child(v_flex().gap(6)
        .child(step(1, "Press o to open the login page and sign in."))
        .child(step(2, "Open DevTools (F12) > Application > Cookies > https://adventofcode.com and copy the value of \"session\"."))
        .child(step(3, "Press i, paste it here, press enter.")))
      .child(this.box(t, this.typing === "login", this.mono_(Input.new(this.loginBox).w_full())))
      .child(div().text_size(11.5).text_color(t.dim).child(`Saved to ${this.sessionPath} (outside git). It lasts about a month.`));
  }

  render(cx) {
    const t = theme();
    const v = this.view;
    const c = this.cal[this.year];
    const root = div().id("aoc").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .relative().size_full().overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_click(() => { if (!this.typing) this.handle.focus(); })
      .on_size_change((s, cx) => { this.viewH = s.height - 60; this.scrollTo(this.y); cx.notify(); })
      .on_scroll_wheel((e, cx) => { this.scrollTo(this.y - (e.delta?.y ?? 0)); cx.notify(); });

    const where = v === "calendar" || v === "login" ? `${this.year}` : `${this.year} · day ${this.cursor}${this.page?.title && this.page.day === this.cursor ? ` · ${this.page.title.replace(/^Day \d+:\s*/, "")}` : ""}`;
    const cd = v === "calendar" ? this.countdown() : null;
    const headerBar = h_flex().flex_none().h(30).px(14).gap(10).items_center().bg(t.chrome).border_b(1).border_color(t.border).text_size(11.5).text_color(t.muted)
      .child(div().text_color(GOLD).child("*"))
      .child(div().flex_1().min_w(0).truncate().child(`Advent of Code · ${where}`))
      .when(Boolean(this.busy), (el) => el.child(div().flex_none().text_color(t.working).child(`${this.busy}…`)))
      .when(!this.busy && Boolean(this.toast), (el) => el.child(div().flex_none().text_color(t.done).child(this.toast)))
      .when(!this.busy && !this.toast && Boolean(cd), (el) => el.child(div().flex_none().text_color(t.dim).child(cd)))
      .when(!this.busy && !this.toast && Boolean(c?.user), (el) => el.child(div().flex_none().text_color(t.dim).child(`${c.user} · `)).child(div().flex_none().text_color(GOLD).child(`${c.total}*`)))
      .when(!this.busy && !this.toast && !this.session, (el) => el.child(div().flex_none().text_color(t.working).child("logged out")));

    let body;
    if (v === "login") body = this.loginBody(t);
    else if (v === "calendar") body = v_flex().gap(14).child(this.dayStrip(t)).child(this.calendarBody(t));
    else if (v === "answer" || v === "confirm") body = this.answerBody(t);
    else if (v === "result") body = this.resultBody(t);
    else body = this.dayBody(t);

    const hints = {
      calendar: [["j/k", "day"], ["enter", "open"], ["[ ]", `year (${this.year})`], ["r", "refresh"], ["o", "browser"], ["L", this.session ? "re-login" : "log in"], ["q", "close"]],
      day: [["j/k", "scroll"], ["a", "answer"], ["i", "input → copy path"], ["n/p", "next/prev day"], ["o", "browser"], ["r", "refresh"], ["esc", "calendar"]],
      answer: this.typing ? [["enter", "check"], ["esc", "stop typing"]] : [["i", "type"], ["enter", "check"], ["esc", "back"]],
      confirm: [["y", "submit"], ["n", "edit"], ["q", "cancel"]],
      result: [["enter", "back to the puzzle"], ...(this.page?.level ? [["a", "answer again"]] : []), ["i", "input"]],
      login: this.typing ? [["enter", "save"], ["esc", "stop typing"]] : [["o", "open login page"], ["i", "paste cookie"], ["c", this.session ? "cancel" : "browse logged out"], ["q", "close"]],
    }[v] ?? [];

    const content = v_flex().w_full().max_w(MAX_W).px(22).pt(16).pb(40).gap(14).child(body)
      .when(Boolean(this.error) && (v !== "calendar" || Boolean(c)) && (v !== "day" || Boolean(this.page)), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)));

    return root.child(v_flex().size_full()
      .child(headerBar)
      .child(div().id("frame").relative().flex_1().min_h(0).overflow_hidden()
        .child(div().id("content").absolute().left(0).right(0).top(-this.y)
          .on_size_change((s, cx) => { this.contentH = s.height; this.scrollTo(this.y); cx.notify(); })
          .child(h_flex().w_full().justify_center().items_start().child(content))))
      .child(this.keyHint(t, hints)));
  }
}
