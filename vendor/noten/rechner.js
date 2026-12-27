// Ein Rechenkern: führt die Modelle mit onnxruntime-web aus. worker.js verteilt die Aufträge.
import * as ort from './laufzeit/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('laufzeit/', import.meta.url).href;
ort.env.wasm.numThreads = 1;
const sessions = {}, kept = new Map;
let nextId = 1;
const me = Math.floor(Math.random() * 2 ** 31) * 2 ** 20; // Nummern sollen zwischen den Rechnern eindeutig sein

async function run(name, feeds, wanted) {
  const s = sessions[name], input = {}, used = [];
  for (const [key, type, dims, data] of feeds) {
    if (typeof type === 'number') { input[key] = kept.get(type); used.push(type); continue; }
    const D = type === 'int64' ? BigInt64Array : type === 'float16' ? (globalThis.Float16Array || Uint16Array) : Float32Array;
    const own = data.slice(); // passend ausgerichteter Speicher
    input[feeds.length === 1 ? s.inputNames[0] : key] = new ort.Tensor(type, new D(own.buffer, 0, own.byteLength / D.BYTES_PER_ELEMENT), dims);
  }
  const names = wanted.length ? wanted : s.outputNames, result = await s.run(input, names);
  for (const id of used) kept.delete(id);
  return names.map(n => {
    const t = result[n];
    if (n.startsWith('cache_out')) { const id = me + nextId++; kept.set(id, t); return [id]; }
    return [t.type, [...t.dims], new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength)];
  });
}

// Eine Sitzung rechnet immer nur einen Auftrag, weitere warten
let queue = Promise.resolve();
onmessage = ({ data: { job, name, buffer, feeds, wanted, drop } }) => {
  queue = queue.then(async () => {
    try {
      let result = null;
      if (buffer) sessions[name] = await ort.InferenceSession.create(new Uint8Array(buffer), { executionProviders: ['wasm'] });
      else if (drop) { await sessions[name]?.release(); delete sessions[name]; }
      else result = await run(name, feeds, wanted);
      postMessage({ job, result });
    } catch (e) { postMessage({ job, error: String(e?.message || e) }); }
  });
};
