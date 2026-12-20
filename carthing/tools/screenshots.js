// Render every screen at the Car Thing's exact size, with preview data, and
// fail loudly on any page error. Needs the hub running:
//   python hub/hub.py --port 8765 &   then   node tools/screenshots.js [outDir]
// Uses Playwright (pre-installed in Claude's cloud sessions).
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");

const BASE = process.env.HUB || "http://127.0.0.1:8765";
const OUT = process.argv[2] || path.join(__dirname, "..", "docs", "screens");
fs.mkdirSync(OUT, { recursive: true });

// A weekday morning in commute hours, so the commute board looks real.
const NOW = "2026-12-21T08:10:00";
const shots = [
  ["commute", `screen=commute&now=${NOW}`],
  ["commute-evening", `screen=commute&now=2026-12-21T17:20:00`],
  ["clock", `screen=clock&now=2026-12-21T19:42:00`],
  ["chelsea", "screen=chelsea"],
  ["chelsea-live", "screen=chelsea&live=1"],
  ["spotify", "screen=spotify"],
  ["focus", "screen=focus"],
  ["claude-needs-you", "screen=claude&profile=desk&claude=needs"],
  ["claude-working", "screen=claude&profile=desk&claude=working"],
  ["claude-done", "screen=claude&profile=desk&claude=done"],
  ["claude-idle", "screen=claude&profile=desk&claude=idle"],
  ["keys", "screen=keys"],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, deviceScaleFactor: Number(process.env.DSF || 1) });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/config\.local\.js|404/.test(m.text()) && errors.push(m.text()));
  for (const [name, qs] of shots) {
    await page.goto(`${BASE}/app/index.html?mock=1&proxy=1&${qs}`);
    if (name === "keys") {
      await page.keyboard.press("1");
      await page.mouse.wheel(0, 120);
      await page.keyboard.press("Enter");
      await page.keyboard.press("q");
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, name + ".png") });
    console.log("ok", name);
  }

  // Behaviour checks: dial moves screens, presets jump, focus timer edits.
  await page.goto(`${BASE}/app/index.html?mock=1&screen=clock`);
  await page.waitForTimeout(200);
  const cur = () => page.evaluate(() => window.CT.current());
  await page.mouse.wheel(0, 40);
  if ((await cur()) !== "chelsea") errors.push("wheel next: expected chelsea, got " + (await cur()));
  await page.keyboard.press("ArrowLeft");
  if ((await cur()) !== "clock") errors.push("ArrowLeft: expected clock, got " + (await cur()));
  await page.keyboard.press("5"); // unmapped: should do nothing
  await page.keyboard.press("1");
  if ((await cur()) !== "commute") errors.push("preset1: expected commute, got " + (await cur()));
  await page.keyboard.press("5");
  await page.evaluate(() => window.CT.show("focus"));
  await page.keyboard.press("Enter"); // edit
  await page.keyboard.press("ArrowRight"); // 30 min
  const t = await page.textContent(".focus-time");
  if (t.trim() !== "30:00") errors.push("focus edit: expected 30:00, got " + t);
  if ((await cur()) !== "focus") errors.push("dial in focus edit mode should not change screen");

  await browser.close();
  if (errors.length) {
    console.error("FAILED:\n" + errors.join("\n"));
    process.exit(1);
  }
  console.log("all checks passed");
})();
