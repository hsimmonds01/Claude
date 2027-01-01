// Pre-render the fox-and-coffee art into sprite sheets for the device.
//
// WHY: drawing one frame in studio.js costs 20-45 ms on a fast PC, far too
// slow for the Car Thing. So the art is drawn once, here, on a PC, and the
// device only copies pictures out of small PNG files (app/js/buddy.js).
//
//   node tools/render-buddy.js           (writes app/buddy/<name>.png)
//
// Each sheet is 16 frames stacked vertically: 267 x (160 * 16) = 267 x 2560.
// Needs Playwright (`playwright` or `playwright-core`) and a Chrome browser;
// set PW_CHANNEL=chrome to use the Chrome you already have installed.
let pw;
try { pw = require("playwright"); } catch (e) { pw = require("playwright-core"); }
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "app", "buddy");
const FRAMES = 16;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pw.chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
  const page = await browser.newPage();
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({ path: path.join(ROOT, "avatar-lab", "studio.js") });
  const sheets = await page.evaluate(() => Studio.sheets.map(([name]) => name));
  let total = 0;
  for (const name of sheets) {
    const dataUrl = await page.evaluate(({ name, FRAMES }) => {
      const [, opts] = Studio.sheets.find((s) => s[0] === name);
      const sheet = document.createElement("canvas");
      sheet.width = Studio.W; sheet.height = Studio.H * FRAMES;
      const one = document.createElement("canvas");
      for (let t = 0; t < FRAMES; t++) {
        Studio.draw(one, { who: "both", scene: opts.scene, calm: !!opts.calm, extra: opts.extra || "", t });
        sheet.getContext("2d").drawImage(one, 0, Studio.H * t);
      }
      return sheet.toDataURL("image/png");
    }, { name, FRAMES });
    const buf = Buffer.from(dataUrl.split(",")[1], "base64");
    fs.writeFileSync(path.join(OUT, name + ".png"), buf);
    total += buf.length;
    console.log(name.padEnd(14), (buf.length / 1024).toFixed(1) + " KB");
  }
  console.log("total".padEnd(14), (total / 1024).toFixed(1) + " KB in " + sheets.length + " sheets");
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
