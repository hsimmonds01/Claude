// Render every screen at the Car Thing's exact size, with preview data, run
// the behaviour checks, and fail loudly on any problem. Needs the hub running:
//   python hub/hub.py --port 8765 &   then   node tools/screenshots.js [outDir]
// (HUB=http://127.0.0.1:8799 to use a hub on another port.)
// Uses Playwright (`playwright` in Claude's cloud sessions; `playwright-core`
// plus PW_CHANNEL=chrome on a PC that already has Chrome).
let pw;
try { pw = require("playwright"); } catch (e) { pw = require("playwright-core"); }
const path = require("path");
const fs = require("fs");
const os = require("os");

const BASE = process.env.HUB || "http://127.0.0.1:8765";
const OUT = process.argv[2] || path.join(__dirname, "..", "docs", "screens");
// Awkward-text shots are for checking layout, not for the docs.
const EDGE = process.env.EDGE_OUT || path.join(os.tmpdir(), "carthing-edge");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(EDGE, { recursive: true });

const MORNING = "now=2026-11-23T08:10:00";       // a Monday in commute hours
const EVENING = "now=2026-11-23T17:20:00";
const NOON = "now=2026-11-23T12:00:00";          // no auto-focus rules apply
const NIGHT = "now=2026-11-23T23:30:00";

// [file name, query, expected buddy scene (null = hidden), keys to press, edge-only?]
const FOCUS = "&focusSeconds=1&breakSeconds=1";
const shots = [
  ["commute", `screen=commute&${MORNING}`, "commute-rain"],
  ["commute-dry", `screen=commute&${MORNING}&rain=0`, "commute-dry"],
  ["commute-evening", `screen=commute&${EVENING}`, "commute-rain"],
  ["clock", "screen=clock&now=2026-11-23T19:42:00", "hello"],
  ["clock-night", `screen=clock&${NIGHT}`, "sleep"],
  ["chelsea", "screen=chelsea", "match-calm"],
  ["chelsea-live", "screen=chelsea&live=1", "match-live"],
  ["chelsea-goal", `screen=chelsea&live=1&goal=1&${NOON}`, "match-goal", [3600]],
  ["fun-boop", "screen=clock&now=2026-11-10T12:00:00", "hello-boop", [600, "Enter", 700]],
  ["fun-santa", "screen=clock&now=2026-12-20T12:00:00", "hello-santa", [1500]],
  ["fun-new-year", "screen=clock&now=2027-01-01T00:01:00", "idle-party", [4500]],
  ["spotify", "screen=spotify", "music-on"],
  ["spotify-paused", "screen=spotify&playing=0", "music-off"],
  ["focus", "screen=focus", "focus"],
  ["focus-running", "screen=focus", "focus", ["Enter", "Enter"]],
  ["break-offer", "screen=focus&focusSeconds=1", "break", ["Enter", "Enter", 1300]],
  ["break-running", "screen=focus&focusSeconds=1", "break", ["Enter", "Enter", 1300, "Enter"]],
  ["claude-needs-you", "screen=claude&profile=desk&claude=needs", "needs"],
  ["claude-working", "screen=claude&profile=desk&claude=working", "work"],
  ["claude-done", "screen=claude&profile=desk&claude=done", "done"],
  ["claude-idle", `screen=claude&profile=desk&claude=idle&${NOON}`, "idle"],
  ["claude-night", `screen=claude&profile=desk&claude=idle&${NIGHT}`, "sleep"],
  ["keys", "screen=keys", null, ["1", "Enter", "q"]],
  // awkward text, saved outside the docs
  ["edge-commute-suspended", `screen=commute&${MORNING}&tube=suspended`, "commute-rain", null, true],
  ["edge-chelsea-long", "screen=chelsea&names=long", "match-calm", null, true],
  ["edge-chelsea-live-long", "screen=chelsea&live=1&names=long", "match-live", null, true],
  ["edge-spotify-long", "screen=spotify&song=long", "music-on", null, true],
  ["edge-claude-long", "screen=claude&profile=desk&claude=needs&long=1", "needs", null, true],
  ["edge-focus-editing", "screen=focus", "focus", ["Enter"], true],
  ["edge-break-done", `screen=focus${FOCUS}`, "hello", ["Enter", "Enter", 1300, "Enter", 1300], true],
];

// ---- in-page layout check ---------------------------------------------------
// Returns a list of problems: text running off the 800x480 screen, text cut off
// sideways (unless it uses an ellipsis), and text on top of the fox.
function layoutProblems() {
  const out = [];
  const app = document.getElementById("app");
  const split = /^(commute|match|music|focus|break|hello)/.test(app.dataset.scene || "");
  const full = !!app.dataset.scene && !split;
  for (const el of app.querySelectorAll("*")) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || el.closest(".dimmer")) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue; // display:none somewhere above
    const ell = cs.textOverflow === "ellipsis";
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = ell || cs.display === "-webkit-box" ? box : range.getBoundingClientRect();
    const name = `${el.tagName.toLowerCase()}.${el.className} "${el.textContent.trim().slice(0, 30)}"`;
    if (r.left < -0.5 || r.top < -0.5 || r.right > 800.5 || r.bottom > 480.5) out.push(`off screen: ${name}`);
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !ell) out.push(`clipped sideways: ${name} (${el.scrollWidth} > ${el.clientWidth})`);
    if (el.closest(".bar") || el.closest(".mock-badge") || el.classList.contains("mock-badge")) continue;
    if (split && r.left < 416 && r.top < 392) out.push(`over the fox: ${name}`);
    if (full && r.left < 560 && r.right > 300 && r.top < 450 && r.bottom > 354) out.push(`over the fox's legs/tail: ${name}`);
  }
  return out;
}

(async () => {
  const browser = await pw.chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
  const ctx = await browser.newContext({ viewport: { width: 800, height: 480 }, deviceScaleFactor: Number(process.env.DSF || 1) });
  // NEVER load the real config.local.js: these pictures go on public GitHub and
  // that file says where the user lives. Tests supply made-up settings instead.
  let localConfig = "";
  await ctx.route("**/config.local.js", (r) => r.fulfill({ contentType: "text/javascript", body: localConfig }));
  const page = await ctx.newPage();
  const errors = [];
  let expectedAborts = false; // set while a test blocks the art on purpose
  page.on("pageerror", (e) => errors.push("page error: " + e.message));
  page.on("console", (m) => {
    if (m.type() !== "error" || /config\.local\.js|404/.test(m.text())) return;
    if (expectedAborts && /Failed to load resource|ERR_FAILED/.test(m.text())) return;
    errors.push("console: " + m.text());
  });
  // Always an ordinary date unless a test sets one: on a real 1 January or in
  // December the fox wears a hat, and these checks would fail for no reason.
  const url = (qs) => `${BASE}/app/index.html?mock=1&proxy=1&${qs}${qs.includes("now=") ? "" : "&" + NOON}`;
  const cur = () => page.evaluate(() => window.CT.current());
  const scene = () => page.evaluate(() => window.CT.buddy.current());
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const press = async (steps) => {
    for (const k of steps || []) {
      if (typeof k === "number") await page.waitForTimeout(k);
      else await page.keyboard.press(k);
    }
  };

  // ---- screenshots, scene names, layout --------------------------------------
  for (const [name, qs, want, steps, edge] of shots) {
    await page.goto(url(qs));
    if (name === "keys") { await page.mouse.wheel(0, 120); }
    await press(steps);
    await page.waitForTimeout(700); // art loads, fonts settle
    const got = await scene();
    check(got === want, `${name}: buddy scene expected ${want}, got ${got}`);
    const shown = await page.evaluate(() => window.CT.buddy.shown());
    check(shown === want, `${name}: art for ${want} did not load (showing ${shown})`);
    for (const p of await page.evaluate(layoutProblems)) errors.push(`${name}: ${p}`);
    await page.screenshot({ path: path.join(edge ? EDGE : OUT, name + ".png") });
    console.log("ok", name);
  }

  // ---- backup dock, two stations, Spotify states (made-up settings) -------------
  localConfig = `window.CT_LOCAL = { backupDock: { id: "B", label: "Backup St" }, tube: { stations: [{ id: "X", label: "First" }, { id: "Y", label: "Second" }] } };`;
  for (const [name, qs, want] of [["edge-backup", MORNING, "docks free"], ["edge-backup-evening", EVENING + "&tube=suspended", "bikes"]]) {
    await page.goto(url("screen=commute&" + qs));
    await page.waitForTimeout(700);
    const txt = await page.textContent(".docks");
    check(txt.includes("Backup St") && txt.includes("Tooley St") && txt.includes(want) && !txt.includes("homeDock"), `${name}: got ${txt}`);
    check(/First.*Second/.test(await page.textContent(".tube-deps")), name + ": both stations");
    for (const p of await page.evaluate(layoutProblems)) errors.push(`${name}: ${p}`);
    await page.screenshot({ path: path.join(EDGE, name + ".png") });
  }
  errors.push(...(await page.evaluate(() => {
    const bad = [], ok = (c, m) => { if (!c) bad.push("docks: " + m); };
    const d = (bikes, emptyDocks) => ({ bikes, standard: bikes, ebikes: 0, emptyDocks, totalDocks: 20 });
    const c = { workDock: { id: "W", label: "Work" }, backupDock: { id: "B", label: "Backup" }, homeDock: { id: "H", label: "Home" } };
    const go = (cfg, w, b, am) => window.CT.dockCards(cfg, { W: w, B: b, H: d(4, 6) }, am);
    let r = go(c, d(5, 0), d(3, 8), true);
    ok(r[0].label === "Home" && r[0].n === 4 && r[1].label === "Backup" && r[1].n === 8 && r[1].note === "Work is full", "full work dock switches to backup");
    r = go(c, d(5, 3), d(3, 8), true);
    ok(r[1].label === "Work" && r[1].n === 3 && r[1].note === "Backup: 8", "work dock with space stays");
    r = go(c, d(0, 9), d(3, 8), false);
    ok(r[0].label === "Backup" && r[0].n === 3 && r[1].label === "Home" && r[1].n === 6, "evening with no bikes");
    r = go(c, d(0, 0), d(0, 0), true);
    ok(r[1].label === "Work" && r[1].n === 0, "both full: say so, do not pretend");
    r = go(Object.assign({}, c, { homeDock: null }), undefined, d(3, 8), true);
    ok(r[0].n === null && r[1].n === 8, "one dock missing does not break the other");
    return bad;
  })));
  localConfig = "";
  for (const [reply, want, art] of [
    [{ setup: false }, "Not set up yet", "music-off"], [{ setup: true, relogin: true }, "Log in again", "music-off"],
    [{ setup: true, waiting: true }, "Can't reach Spotify", "music-off"], [{ setup: true, playing: false }, "Nothing playing", "music-off"],
    [{ setup: true, playing: true, title: "Live Song", artist: "Someone", art: null, progress: 5000, duration: 60000 }, "Live Song", "music-on"]]) {
    await page.route("**/spotify/now", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(reply) }));
    await page.goto(`${BASE}/app/index.html?proxy=1&screen=spotify&${NOON}`);
    await page.waitForTimeout(900);
    const title = await page.textContent(".sp-title");
    check(title === want && (await scene()) === art, `spotify live: expected ${want}/${art}, got ${title}/${await scene()}`);
    for (const p of await page.evaluate(layoutProblems)) errors.push(`spotify ${want}: ${p}`);
    await page.unroute("**/spotify/now");
  }

  // ---- goals and fun extras ---------------------------------------------------
  await page.goto(url("screen=clock&now=2026-11-10T12:00:00"));
  await page.waitForTimeout(400);
  const fun = await page.evaluate(() => {
    const bad = [], CT = window.CT;
    const ok = (c, m) => { if (!c) bad.push(m); };
    const m = (h, a, date = 1, away = "9") => ({ date: new Date(date), home: { id: "363", score: h }, away: { id: away, score: a } });
    const flip = (x) => ({ date: x.date, home: x.away, away: x.home });
    const goal = (p, n) => CT.chelseaScored(p, n, "363");
    ok(goal(m("0", "0"), m("1", "0")), "home goal");
    ok(goal(flip(m("0", "0")), flip(m("1", "0"))), "away goal");
    ok(!goal(m("0", "0"), m("0", "1")), "opponent goal must not celebrate");
    ok(!goal(m("2", "0"), m("1", "0")), "VAR drop must not celebrate");
    ok(!goal(null, m("1", "0")), "first load must not celebrate");
    ok(!goal(m("0", "0"), m("1", "0", 2)), "different match must not celebrate");
    ok(!goal(m(null, null), m("1", "0")), "missing score must not celebrate");
    const hat = (d) => CT.eggs.costumeFor(new Date(d));
    ok(hat("2026-11-30T12:00Z") === null && hat("2026-12-01T12:00Z") === "santa", "santa starts 1 Dec");
    ok(hat("2026-12-26T12:00Z") === "santa" && hat("2026-12-27T12:00Z") === null, "santa ends 26 Dec");
    ok(hat("2026-12-31T17:59Z") === null && hat("2026-12-31T18:00Z") === "party", "party from 18:00 on 31 Dec");
    ok(hat("2027-01-01T23:59Z") === "party" && hat("2027-01-02T00:00Z") === null, "party ends with 1 Jan");
    ok(CT.eggs.parseBirthday("02-30") === null && CT.eggs.parseBirthday("09-10"), "birthday validation");
    for (const s of ["needs", "work", "done"]) ok(CT.eggs.dress(s, "claude") === s, "eggs must not dress " + s);
    return bad;
  });
  fun.forEach((x) => errors.push("fun: " + x));

  // ---- dial, presets, focus editing ---------------------------------------------
  await page.goto(url("screen=clock&" + NOON));
  await page.waitForTimeout(200);
  await page.mouse.wheel(0, 40);
  check((await cur()) === "chelsea", "wheel next: expected chelsea, got " + (await cur()));
  await page.keyboard.press("ArrowLeft");
  check((await cur()) === "clock", "ArrowLeft: expected clock, got " + (await cur()));
  await page.keyboard.press("5"); // unmapped: should do nothing
  await page.keyboard.press("1");
  check((await cur()) === "commute", "preset1: expected commute, got " + (await cur()));
  await page.evaluate(() => window.CT.show("focus"));
  await page.keyboard.press("Enter"); // edit
  await page.keyboard.press("ArrowRight"); // 30 min
  check((await page.textContent(".focus-time")).trim() === "30:00", "focus edit: expected 30:00");
  check((await cur()) === "focus", "dial in focus edit mode should not change screen");
  await page.keyboard.press("Escape"); // back: stopped
  await page.keyboard.press("ArrowRight"); // dial now moves on again
  check((await cur()) !== "focus", "dial should change screens again once focus is stopped");

  // ---- umbrella rule ------------------------------------------------------------
  const umb = await page.evaluate(() => {
    const hourly = (wet, prob = 80, mm = 1) => {
      const time = [], precipitation = [], precipitation_probability = [];
      for (let h = 0; h < 24; h++) {
        time.push(`2026-11-23T${String(h).padStart(2, "0")}:00`);
        const on = wet.includes(h);
        precipitation.push(on ? mm : 0);
        precipitation_probability.push(on ? prob : 5);
      }
      return { time, precipitation, precipitation_probability };
    };
    const at = (hhmm) => new Date(`2026-11-23T${hhmm}:00`);
    const am = hourly([7, 8]), pm = hourly([17, 18]), maybe = hourly([17, 18], 30, 0);
    const u = CT.umbrellaDue;
    return {
      amBefore9: u(am, at("08:10")), amAfter9: u(am, at("09:10")),
      pmInMorning: u(pm, at("08:10")), pmMidday: u(pm, at("12:00")), pmDuring: u(pm, at("17:45")), pmAfter1830: u(pm, at("18:31")),
      maybeOnly: u(maybe, at("08:10")), noWeather: u(null, at("08:10")), dry: u(hourly([]), at("08:10")),
    };
  });
  const wantUmb = { amBefore9: true, amAfter9: false, pmInMorning: true, pmMidday: true, pmDuring: true, pmAfter1830: false, maybeOnly: false, noWeather: false, dry: false };
  for (const [k, v] of Object.entries(wantUmb)) check(umb[k] === v, `umbrellaDue ${k}: expected ${v}, got ${umb[k]}`);

  // ---- focus -> finished -> break -> break done ------------------------------------
  await page.goto(url(`screen=focus&${NOON}&focusSeconds=1&breakSeconds=1`));
  const mode = () => page.getAttribute(".screen-focus", "data-mode");
  const frozen = () => page.evaluate(() => window.CT.buddy.frozen());
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  check((await mode()) === "running" && (await scene()) === "focus", "focus start: expected running / focus scene");
  await page.waitForTimeout(2200); // the screen redraws once a second
  check((await mode()) === "finished" && (await scene()) === "break", "focus end: expected finished / break scene");
  check((await page.textContent(".focus-label")).includes("coffee break"), "finished label should offer a coffee break");
  await page.keyboard.press("Enter");
  check((await mode()) === "break" && (await scene()) === "break", "press in finished: expected break running");
  await page.keyboard.press("Enter");
  check((await mode()) === "break-paused" && (await frozen()), "press in break: expected paused + frozen art");
  await page.keyboard.press("Enter");
  check((await mode()) === "break" && !(await frozen()), "press in paused break: expected running again");
  await page.waitForTimeout(2200); // the screen redraws once a second
  check((await mode()) === "break-done" && (await scene()) === "hello", "break end: expected break-done / hello scene");
  check((await page.textContent(".focus-label")).includes("Break over"), "break-done label should say Break over");
  await page.keyboard.press("Enter");
  check((await mode()) === "stopped" && (await scene()) === "focus", "press after break: expected stopped / focus scene");
  // Back skips the break; dial picks break minutes 1-30
  await page.goto(url(`screen=focus&${NOON}&focusSeconds=1`));
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.waitForTimeout(2200); // the screen redraws once a second
  check((await page.textContent(".focus-time")).trim() === "5:00", "break offer: expected 5:00");
  await page.keyboard.press("ArrowRight");
  check((await page.textContent(".focus-time")).trim() === "6:00" && (await cur()) === "focus", "dial in break offer: expected 6:00 and no screen change");
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowLeft");
  check((await page.textContent(".focus-time")).trim() === "1:00", "break minutes should stop at 1");
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
  check((await page.textContent(".focus-time")).trim() === "30:00", "break minutes should stop at 30");
  await page.keyboard.press("Escape");
  check((await mode()) === "stopped", "Back in the break offer should skip to stopped");
  // paused focus freezes the art
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  check((await mode()) === "paused" && (await frozen()) && (await scene()) === "focus", "paused focus: expected frozen focus art");

  // ---- auto-focus and the timer ---------------------------------------------------
  await page.goto(url(`screen=focus&${NOON}&focusSeconds=1`));
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.evaluate(() => window.CT.show("clock"));
  await page.waitForTimeout(2200); // the screen redraws once a second // the timer ends while the clock is showing
  await page.evaluate(() => { CT.setLastInput(0); CT.autoFocus(); });
  check((await cur()) === "focus", "a finished, unacknowledged timer should pull an idle screen back to focus, got " + (await cur()));
  await page.keyboard.press("Escape"); // acknowledge
  await page.evaluate(() => { CT.show("chelsea"); CT.setLastInput(0); CT.autoFocus(); });
  check((await cur()) === "clock", "once acknowledged, an idle screen should drift to the clock, got " + (await cur()));
  // Claude needing you beats the timer
  await page.goto(url(`screen=focus&profile=desk&claude=needs&${NOON}&focusSeconds=60`));
  await page.keyboard.press("Enter"); await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  await page.evaluate(() => { CT.show("clock"); CT.autoFocus(); });
  check((await cur()) === "claude", "Claude needs_you should win over a running timer, got " + (await cur()));

  // ---- art must be optional -------------------------------------------------------
  expectedAborts = true;
  await page.route("**/buddy/*.png", (r) => r.abort());
  await page.goto(url(`screen=commute&${MORNING}`));
  await page.waitForTimeout(700);
  check((await page.evaluate(() => window.CT.buddy.shown())) === null, "missing art: canvas should be hidden");
  check((await page.evaluate(() => getComputedStyle(document.querySelector(".buddy")).display)) === "none", "missing art: canvas should have display:none");
  check(/\d/.test(await page.textContent(".dock .big")), "missing art: the dock numbers must still show");
  await page.keyboard.press("ArrowRight");
  check((await cur()) === "clock", "missing art: the dial must still work");
  await page.waitForTimeout(500); // late "failed to load" messages still belong to this test
  await page.unroute("**/buddy/*.png");
  expectedAborts = false;
  await page.goto("about:blank"); // drop the page whose art was blocked
  // art switched off in settings: no canvas at all
  await page.addInitScript(() => { window.CT_LOCAL = { buddy: { enabled: false } }; });
  await page.goto(url("screen=spotify"));
  await page.waitForTimeout(300);
  check((await page.$(".buddy")) === null, "buddy.enabled=false: there should be no canvas");
  check((await page.textContent(".sp-title")).trim().length > 0, "buddy.enabled=false: screen text should still show");
  check((await page.evaluate(layoutProblems)).filter((p) => !p.startsWith("over the fox")).length === 0, "buddy.enabled=false: layout problems");

  await browser.close();
  if (errors.length) {
    console.error("FAILED:\n" + errors.join("\n"));
    process.exit(1);
  }
  console.log("all checks passed");
})();
