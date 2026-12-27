// Notenerkennung im Hintergrund: Python (Pyodide) mit homr, die Modelle rechnet onnxruntime-web.
// Es wird nichts hochgeladen, alles läuft auf dem Gerät.
import { loadPyodide } from './laufzeit/pyodide.mjs';

const BASE = new URL('.', import.meta.url).href;
const MODELS = {
  'segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f_fp16.onnx': 28667207,
  'staff_pieces_h1-165e413e0edb2d8d2486e2bface8f345e6641ec9.onnx': 1378747,
  'staff_relations_pdmx2-cc40992a36690003f7ed2bebe197016f19242fa6.onnx': 1573197,
  'encoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497_fp16.onnx': 26432972,
  'decoder_pytorch_model_617-b37c78a93962ecd3b4d64c17c1e4e9452e695497.onnx': 47357593,
  'numbers_v1.onnx': 14226192,
  'PP-OCRv6_det_small.onnx': 9929594,
  'PP-OCRv6_rec_small.onnx': 21234383,
};
const CACHE = 'simplemusic-noten-1', total = Object.values(MODELS).reduce((a, b) => a + b, 0);
const say = (type, data = {}) => postMessage({ type, ...data });

// Modelle einmal laden und im Browser behalten
async function fetchModel(name, onBytes) {
  const url = `${BASE}modelle/${name}`, cache = await self.caches?.open(CACHE).catch(() => null);
  const kept = await cache?.match(url).catch(() => null);
  if (kept) { const b = await kept.arrayBuffer(); onBytes(b.byteLength); return b; }
  const res = await fetch(url);
  if (!res.ok) throw Error('LADEN');
  const parts = [], reader = res.body.getReader();
  for (let r; !(r = await reader.read()).done;) { parts.push(r.value); onBytes(r.value.length); }
  const buffer = await new Blob(parts).arrayBuffer();
  if (buffer.byteLength !== MODELS[name]) throw Error('LADEN');
  // Ohne Platz im Browserspeicher geht es weiter, dann lädt die App beim nächsten Mal neu
  await cache?.put(url, new Response(buffer.slice(0), { headers: { 'content-type': 'application/octet-stream' } })).catch(() => {});
  return buffer;
}

// Die Modelle rechnen in mehreren Rechnern (rechner.js) nebeneinander. Behaltene Zwischenergebnisse
// bleiben in ihrem Rechner, deshalb bleibt eine angefangene Zeile immer bei demselben.
const files = {}, crew = [], owner = new Map;
const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
const SIZE = Math.max(1, Math.min(phone ? 2 : 4, (navigator.hardwareConcurrency || 2) - (phone ? 1 : 0)));
let nextId = 1, python, stage = null;

function hire() {
  const w = new Worker(`${BASE}rechner.js`, { type: 'module' }), m = { w, open: new Map, load: 0, has: {} };
  w.onmessage = ({ data: { job, result, error } }) => { const p = m.open.get(job); m.open.delete(job); m.load--; error ? p.no(Error(error)) : p.ok(result); };
  w.onerror = e => { for (const p of m.open.values()) p.no(Error(e.message || 'Rechner')); m.open.clear(); };
  m.ask = (msg, move = []) => new Promise((ok, no) => { const job = nextId++; m.open.set(job, { ok, no }); m.load++; w.postMessage({ job, ...msg }, move); });
  crew.push(m);
}

// Aufruf aus Python: Eingaben als [Name, Typ, Form, Daten] oder [Name, Nummer eines behaltenen Ergebnisses]
async function run(name, feeds, wanted) {
  const kept = feeds.find(f => typeof f[1] === 'number');
  const m = kept ? owner.get(kept[1]) : crew.reduce((a, b) => b.load < a.load ? b : a);
  for (const f of feeds) if (typeof f[1] === 'number') owner.delete(f[1]);
  m.load++;
  try { await (m.has[name] ??= files[name].then(buffer => m.ask({ name, buffer }))); } finally { m.load--; }
  const out = await m.ask({ name, feeds, wanted });
  for (const o of out) if (o.length === 1) owner.set(o[0], m);
  return out;
}
const release = name => Promise.all(crew.filter(m => m.has[name]).map(m => { delete m.has[name]; return m.ask({ name, drop: true }); })).then(() => { delete files[name]; });

const GLUE = `
import json, numpy as np, onnxruntime, noten
from js import scanRun, scanStep
from pyodide.ffi import to_js

class Kept:
    def __init__(self, id): self.id = id

async def backend(name, feeds, wanted):
    args = [[k, v.id] if isinstance(v, Kept) else [k, v.dtype.name, list(v.shape), np.ascontiguousarray(v).reshape(-1).view(np.uint8)] for k, v in feeds.items()]
    out = await scanRun(name, to_js(args), to_js(list(wanted)))
    result = []
    for item in out.to_py():
        result.append(Kept(item[0]) if len(item) == 1 else np.frombuffer(item[2], dtype=item[0]).reshape(item[1]))
    return result

onnxruntime.BACKEND = backend
pages = []

async def prepare(data, width, height):
    rgba = np.frombuffer(data.to_py(), dtype=np.uint8).reshape(height, width, 4)
    page = await noten.find_staffs(rgba[:, :, 2::-1].copy())
    pages.append(page)
    return noten.count_staffs(page)

async def staffs(i):
    if pages[i].systems:
        await noten.read_staffs(pages[i], lambda: scanStep(1))

async def text(i, chars):
    await noten.read_text(pages[i], chars, scanStep)
    result = noten.result(pages[i])
    pages[i] = None
    return result
`;

async function start() {
  while (crew.length < SIZE) hire();
  let bytes = 0, last = 0;
  const onBytes = n => { bytes += n; if (bytes - last > 1e6 || bytes >= total) { last = bytes; say('laden', { part: Math.min(1, bytes / total), mb: Math.round(total / 1e6) }); } };
  for (const name in MODELS) files[name] = fetchModel(name, onBytes);
  files.all = Object.values(files);
  self.scanRun = run;
  self.scanStep = part => stage?.(part);
  const boot = async () => {
    python = await loadPyodide({ indexURL: `${BASE}laufzeit/`, stdout: () => {}, stderr: () => {} });
    await python.loadPackage(['numpy', 'opencv-python', 'pillow'], { messageCallback: () => {} });
    const zip = await fetch(`${BASE}homr.zip`);
    if (!zip.ok) throw Error('LADEN');
    python.unpackArchive(await zip.arrayBuffer(), 'zip', { extractDir: '/app' });
    await python.runPythonAsync(`import sys\nsys.path.insert(0, '/app')\n${GLUE}`);
  };
  await Promise.all([boot(), ...files.all]);
}

const SEGNET = Object.keys(MODELS)[0];
let ready = null;
onmessage = async ({ data: { pages } }) => {
  try {
    await (ready ??= start());
    const py = python.globals, n = pages.length, counts = [], results = [];
    py.get('pages').clear();
    // Anteile am Fortschritt: Systeme finden 30 %, Noten 55 %, Text 15 %
    for (const [i, p] of pages.entries()) {
      say('lesen', { step: 'Notensysteme finden', part: .3 * i / n, page: i + 1, pages: n });

      counts.push(await py.get('prepare')(p.data, p.width, p.height));
      p.data = null;
    }
    await release(SEGNET);
    const all = counts.reduce((a, b) => a + b, 0) || 1;
    let done = 0;
    for (let i = 0; i < n; i++) {
      stage = k => { done += k; say('lesen', { step: 'Noten lesen', part: .3 + .55 * done / all, page: i + 1, pages: n }); };
      stage(0);
      await py.get('staffs')(i);
    }
    const chars = await (await fetch(`${BASE}zeichen.txt`)).text();
    for (let i = 0; i < n; i++) {
      stage = f => say('lesen', { step: 'Text und Akkorde lesen', part: .85 + .15 * (i + f) / n, page: i + 1, pages: n });
      stage(0);
      results.push(JSON.parse(await py.get('text')(i, chars)));
    }
    stage = null;
    say('fertig', { results });
  } catch (e) {
    const m = String(e?.message || e);
    say('fehler', { load: !python || m.includes('LADEN') || e instanceof TypeError && /fetch|network|load/i.test(m), text: m.slice(-400) });
  }
};
