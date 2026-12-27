/* Drives headless Chromium over CDP: loads the served page, checks console errors, exercises the
   controls, checks mobile overflow, writes screenshots.
   usage: node browser_check.mjs <url> <out-dir> [chrome-binary]            (needs Node 22+) */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const [url, out, bin0] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const root = join(homedir(), ".cache/ms-playwright");
const bin = bin0 || join(root, readdirSync(root).find((d) => d.startsWith("chromium_headless_shell")), "chrome-headless-shell-linux64/chrome-headless-shell");
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(bin, [`--remote-debugging-port=${port}`, "--no-sandbox", "--disable-gpu", `--user-data-dir=${join(tmpdir(), "evo-chrome-" + port)}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(), errors = [];
async function connect() {
  for (let i = 0; i < 50; i++) { try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const p = t.find((x) => x.type === "page"); if (p) return p.webSocketDebuggerUrl; } catch {} await sleep(150); }
  throw new Error("chrome did not start");
}
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "eval failed"); return r.result.value; };
let fails = 0; const check = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

try {
  ws = new WebSocket(await connect());
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); }
    else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console.error " + d.params.args.map((a) => a.value).join(" "));
    else if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push("log " + d.params.entry.text + " " + (d.params.entry.url || "")); };
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, name), Buffer.from(r.data, "base64")); };
  const size = (w, h, mobile) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile });
  const load = async (u) => { await send("Page.navigate", { url: "about:blank" }); await sleep(100); await send("Page.navigate", { url: u }); await sleep(900); };
  const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);

  await size(1440, 900); await load(url + "#seed=7&gen=8");
  check(await ev(`!!window.EVOLAB_DATA && document.querySelectorAll('#tree .node').length > 50`), "data loaded, tree has nodes");
  check(await ev(`document.querySelector('#cost').textContent`) === "270,212", "cost counter shows real run cost 270,212");
  await shot("desktop-top.png");
  await ev(`window.scrollTo(0, 780)`); await sleep(200); await shot("desktop-mid.png");
  await ev(`window.scrollTo(0, 99999)`); await sleep(200); await shot("desktop-bottom.png"); await ev(`window.scrollTo(0,0)`);

  // scrubber
  await ev(`(()=>{const r=document.querySelector('#gen');r.value=3;r.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  check(await ev(`document.querySelector('#gen-label').textContent`) === "3 / 8", "scrubber moves to gen 3");
  check(await ev(`document.querySelectorAll('#tree .node.future').length > 0 && document.querySelectorAll('#tree .node:not(.future)').length < document.querySelectorAll('#tree .node').length`), "future nodes hidden at gen 3");
  const c3 = await ev(`document.querySelector('#cost').textContent`); await sleep(700);
  const c3b = await ev(`document.querySelector('#cost').textContent`);
  check(c3b !== "270,212" && c3b !== "0", "cost counter at gen 3 is intermediate: " + c3b);
  await shot("desktop-gen3.png");
  // play
  await click("#play"); await sleep(2600);
  const g = await ev(`document.querySelector('#gen').value`);
  check(+g > 3, "play advances generations (now " + g + ")");
  await click("#play");
  check(await ev(`document.querySelector('#play').getAttribute('aria-pressed')`) === "false", "pause works");
  // select node + keyboard nav
  await ev(`(()=>{const r=document.querySelector('#gen');r.value=8;r.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await ev(`document.querySelector('#tree .node[data-id="22"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  check((await ev(`document.querySelector('#insp .name').textContent`)).includes("team 22"), "click node selects it in inspector");
  check(await ev(`document.querySelector('#follow').hidden`) === false, "follow-leader button appears");
  await ev(`document.querySelector('#tree .node[data-id="22"]').focus()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  const focused = await ev(`document.activeElement.dataset.id`);
  check(focused && focused !== "22", "arrow key moves tree focus to another team (" + focused + ")");
  await shot("desktop-selected.png");
  // ablation + multi-seed panels
  check(await ev(`document.querySelectorAll('#abl tbody tr').length`) === await ev(`EVOLAB_DATA.runs[0].ablation.steps.length`) && await ev(`document.querySelectorAll('#abl .a-row').length > 0`), "ablation table lists the winner's changes (seed 7, count from data)");
  const nm = await ev(`EVOLAB_DATA.multiseed.n`), ng = await ev(`EVOLAB_DATA.multiseed.generalized`);
  check((await ev(`document.querySelector('#multi .ms-stat').textContent`)).includes(`${ng} / ${nm}`), `multi-seed shows generalized ${ng} / ${nm} (from data)`);
  check(await ev(`document.querySelectorAll('#multi .strip .dot').length`) === nm && await ev(`document.querySelectorAll('#multi .strip .dot.cur').length`) === 1, "one dot per seed, one marked selected");
  await ev(`document.querySelector('#abl').scrollIntoView()`); await sleep(150); await shot("desktop-ablation.png");
  // seed switch
  await ev(`document.querySelectorAll('.seed')[3].click()`);
  check(await ev(`document.querySelector('#seeds [aria-checked=true]').textContent`) === "seed 19", "switch to seed 19");
  check(await ev(`document.querySelector('#abl-sum').textContent`).then((x) => x.startsWith("team ")) && await ev(`document.querySelector('#multi .dot.cur').title`).then((x) => x.startsWith("seed 19")), "panels follow the selected seed");
  // evidence section: interval headline, seed strip (keyboard), 3D stack
  await load(url + "#seed=7&gen=3");
  check((await ev(`document.querySelector('#ev-ci').textContent`)).includes("95% interval"), "evidence: interval headline present");
  check(await ev(`document.querySelectorAll('#ev-strip .sdot').length`) === nm, "evidence: one dot per seed");
  check(await ev(`document.querySelectorAll('#ev-strip .sdot[tabindex="0"]').length`) === 1, "evidence: roving tabindex, one tab stop");
  check(await ev(`document.querySelectorAll('#stack .layer').length`) === 9 && await ev(`document.querySelectorAll('#stack .layer.on').length`) === 1, "evidence: 9 layers, one active");
  check(await ev(`document.querySelector('#stack .layer.on').dataset.gen`) === "3", "evidence: active layer follows generation");
  await ev(`document.querySelector('#stack .layer[data-gen="6"]').click()`);
  check(await ev(`document.querySelector('#gen').value`) === "6", "evidence: clicking a layer sets the generation");
  await ev(`document.querySelector('#ev-strip .sdot[tabindex="0"]').focus()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  check(await ev(`document.activeElement.dataset.seed`) === String(await ev(`EVOLAB_DATA.multiseed.per_seed[1].seed`)), "evidence: arrow key moves seed focus");
  check((await ev(`document.querySelector('#ev-pick').textContent`)).includes("seed "), "evidence: readout announces the focused seed");
  await ev(`document.querySelector('#ev-strip .sdot[data-seed="3"]').click()`);
  check(await ev(`document.querySelector('.seed[aria-checked="true"]').textContent`) === "seed 3", "evidence: clicking a replayed seed opens that run");
  await ev(`document.querySelector('#stage').scrollIntoView({block:'start'})`); await sleep(250);
  const sp1 = await ev(`getComputedStyle(document.querySelector('#stage')).getPropertyValue('--spread')`);
  await ev(`window.scrollBy(0, 220)`); await sleep(250);
  const sp2 = await ev(`getComputedStyle(document.querySelector('#stage')).getPropertyValue('--spread')`);
  check(sp1 !== sp2, `evidence: scroll changes the stack spread (${sp1.trim()} -> ${sp2.trim()})`);
  await ev(`window.scrollTo(0,0)`); await sleep(150); await shot("evidence-top.png");
  // reduced motion
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await load(url + "#seed=7&gen=8");
  check(await ev(`document.querySelector('#cost').textContent`) === "270,212", "reduced motion: counter jumps straight to value");
  check(await ev(`getComputedStyle(document.querySelector('.fill')).transitionDuration`) === "0s", "reduced motion: transitions off");
  await load(url + "#seed=7&gen=3");
  await ev(`document.querySelector('#stage').scrollIntoView()`); await sleep(150);
  const r1 = await ev(`getComputedStyle(document.querySelector('#stage')).getPropertyValue('--spread')`);
  await ev(`window.scrollBy(0, 200)`); await sleep(200);
  check(r1 === await ev(`getComputedStyle(document.querySelector('#stage')).getPropertyValue('--spread')`), "reduced motion: stack does not move with scroll");
  check(await ev(`getComputedStyle(document.querySelector('.layer')).transitionDuration`) === "0s", "reduced motion: layer transitions off");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  // tablet + phone
  for (const [w, h, n] of [[820, 1180, "tablet"], [390, 844, "mobile"]]) {
    await size(w, h, w < 500); await load(url + "#seed=7&gen=8");
    const o = await ev(`({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})`);
    const wide = o.sw > o.cw ? await ev(`[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>document.documentElement.clientWidth+1 && !e.closest('.tscroll,.tree-scroll,.seeds,.path-list')).slice(0,5).map(e=>e.tagName+'.'+e.className+'#'+e.id)`) : [];
    check(o.sw <= o.cw, `${n} ${w}px: no sideways page scroll (${o.sw}/${o.cw}) ${wide.join(" ")}`);
    const small = await ev(`[...document.querySelectorAll('button,select,input[type=range]')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&(r.height<28||r.width<28)}).map(e=>e.id||e.className)`);
    check(small.length === 0, `${n}: controls >= 28px (${small.join(",")})`);
    await shot(n + "-top.png"); await ev(`window.scrollTo(0, 1500)`); await sleep(150); await shot(n + "-mid.png");
  }
  check(errors.length === 0, "no console errors / exceptions" + (errors.length ? ": " + errors.join(" | ") : ""));
} catch (e) { console.log("FAIL harness: " + e.message); fails++; }
finally { try { ws.close(); } catch {} proc.kill(); }
console.log(fails ? `${fails} FAILED` : "browser_check: all passed"); process.exit(fails ? 1 : 0);
