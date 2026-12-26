// Runs the engine (engine.js + engine.wasm) off the page's own thread. The rules work at once; searching waits for the network files.
importScripts("engine.js");
const NET = "tsumi-a9ab90c98ff7.nnue", PARTS = 5, BYTES = 34269372;
let M, out = [];
const cmd = c => { out = []; M.ccall("tsumi_command", null, ["string"], [c]); return out; };
const position = moves => cmd("position startpos" + (moves.length ? " moves " + moves.join(" ") : ""));
const state = moves => { position(moves); return cmd("state").find(l => l.startsWith("state ")).slice(6); };

const rules = LoozerEngine({ print: l => out.push(l), printErr: l => out.push(l), locateFile: f => f }).then(m => { M = m; postMessage({ e: "rules" }); });

async function part(i, onBytes) {
  const r = await fetch(`net-${i}.bin`, { cache: "no-store" });   // 33MB: never left on the player's device
  if (!r.ok) throw Error(`net-${i}.bin: ${r.status}`);
  if (!r.body) { const b = new Uint8Array(await r.arrayBuffer()); onBytes(b.length); return [b]; }
  const got = [], rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) return got; got.push(value); onBytes(value.length); }
}
async function loadNet() {
  await rules;
  let n = 0, last = 0;
  const seen = k => { n += k; if (n - last > 3e5) { last = n; postMessage({ e: "progress", n, of: BYTES }); } };
  const parts = await Promise.all(Array.from({ length: PARTS }, (_, i) => part(i, seen)));
  if (n !== BYTES) throw Error(`network size ${n}`);
  const all = new Uint8Array(BYTES); let at = 0;
  for (const p of parts) for (const b of p) { all.set(b, at); at += b.length; }
  M.FS.writeFile(NET, all, { canOwn: true });
  const ok = cmd("loadnet").some(l => l.includes("loaded network"));
  M.FS.unlink(NET);
  if (!ok) throw Error("network not accepted");
  postMessage({ e: "ready" });
}
const fail = x => { postMessage({ e: "error", m: String(x && x.message || x) }); };
let net = loadNet(); net.catch(fail);

onmessage = async ({ data: d }) => {
  try {
    if (d.t === "retry") { net = loadNet(); net.catch(fail); return; }
    await rules;
    if (d.t === "states") { const r = []; for (let k = d.from; k <= d.moves.length; k++) r.push(state(d.moves.slice(0, k))); postMessage({ id: d.id, r }); return; }
    if (d.t === "new") { cmd("ucinewgame"); return; }
    await net;
    position(d.moves);
    const r = cmd("go movetime " + d.ms), info = r.filter(l => l.includes(" score ")).pop() || "";
    const mate = /score mate (-?\d+)/.exec(info);
    postMessage({ id: d.id, r: { best: r.find(l => l.startsWith("bestmove")).split(" ")[1], mate: mate ? +mate[1] : 0 } });
  } catch (x) { fail(x); }
};
