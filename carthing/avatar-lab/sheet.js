// Contact sheets for review:  node sheet.js <outDir>
const { chromium } = require("playwright"), path = require("path"), fs = require("fs");
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1840, height: 1200 } });
  p.on("pageerror", (e) => { console.error("ERR", e.message); process.exitCode = 1; });
  await p.setContent("<body style='margin:10px;background:#444;color:#fff;font:16px sans-serif'></body>");
  await p.addScriptTag({ path: path.join(__dirname, "avatars.js") });
  const sheet = async (name, cells, cols, z) => {
    await p.evaluate(({ cells, cols, z }) => {
      document.body.innerHTML = `<div id=g style="display:grid;grid-template-columns:repeat(${cols},${200 * z}px);gap:10px;width:max-content"></div>`;
      for (const c of cells) { const d = document.createElement("div"), k = document.createElement("canvas"); d.textContent = `${c.who} ${c.look} ${c.scene}`; k.style.cssText = `display:block;width:${200 * z}px;image-rendering:pixelated`; AV.draw(k, c); d.append(k); g.append(d); }
    }, { cells, cols, z });
    await (await p.$("#g")).screenshot({ path: `${out}/${name}.png` });
  };
  for (const who of ["fox", "pigeon", "raven", "mug"]) {
    await sheet(who + "-looks", ["a", "b"].flatMap((look) => ["work", "needs"].map((scene) => ({ who, look, scene, t: 12 }))), 2, 4);
    await sheet(who + "-scenes", ["work", "needs", "done", "commute", "match", "music", "focus", "break", "sleep"].map((scene) => ({ who, look: "a", scene, t: 12, label: { work: "WORKING", needs: "NEEDS YOU", done: "DONE", commute: "RAIN 17:00", match: "CHE 1-0", music: "PLAYING", focus: "24:10", break: "TEA BREAK", sleep: "23:10" }[scene] })), 3, 3);
  }
  await b.close();
})();
