// Local harness for the ROBO API functions (no `vercel dev` needed): serves the site statically AND routes
// /api/robo/<name> to api/robo/<name>.mjs, calling the handlers directly with Node req/res. Binds 127.0.0.1 only.
//   node js/robo/channel/dev-api.mjs [port=5181]        env: ROBO_NOW_OFFSET_MS (pretend-now shift), BLOB_READ_WRITE_TOKEN
// Loads .env.local (Vercel CLI) if present, without printing it.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const port = +process.argv[2] || 5181;
if (existsSync(path.join(ROOT, '.env.local')) && !process.env.ROBO_NO_ENV) {
  for (const line of readFileSync(path.join(ROOT, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)="?([^"]*)"?$/.exec(line.trim()); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}
process.env.ROBO_API_BASE = `http://127.0.0.1:${port}`;
if (!process.env.ROBO_BLOB_PREFIX) process.env.ROBO_BLOB_PREFIX = 'robo-dev';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.wasm': 'application/wasm' };
const handlers = new Map();
async function handlerFor(name) {
  if (!/^[a-z]+$/.test(name)) return null;
  if (!handlers.has(name)) {
    const f = path.join(ROOT, 'api/robo', name + '.mjs');
    handlers.set(name, existsSync(f) ? import(pathToFileURL(f).href).then(m => m.default) : Promise.resolve(null));
  }
  return handlers.get(name);
}
http.createServer(async (req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const m = /^\/api\/robo\/([a-z]+)$/.exec(p);
  if (m) {
    const h = await handlerFor(m[1]);
    if (!h) { res.writeHead(404); return res.end('no handler'); }
    const t0 = Date.now();
    try { await h(req, res); } catch (e) { console.error(e); if (!res.headersSent) { res.writeHead(500); } res.end(String(e)); }
    console.log(`[api] ${req.url} -> ${res.statusCode} ${Date.now() - t0}ms ${res.getHeader('X-Robo-Source') || ''}`);
    return;
  }
  const f = path.join(ROOT, p === '/' ? '/index.html' : p);
  if (!f.startsWith(ROOT) || /[\/]\.env/.test(f)) { res.writeHead(403); return res.end(); }
  try { const d = await readFile(f); res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d); }
  catch { res.writeHead(404); res.end('not found'); }
}).listen(port, '127.0.0.1', () => console.log(`robo dev API + site on http://127.0.0.1:${port}`));
