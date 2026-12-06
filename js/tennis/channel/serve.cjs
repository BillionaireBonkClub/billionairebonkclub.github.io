// Tiny static server for the tennis gate / local checks, bound to 127.0.0.1 only.
//   node js/tennis/channel/serve.cjs [port=5186]
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../../..'), port = +process.argv[2] || 5186;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.cjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.webp': 'image/webp', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.ktx2': 'image/ktx2', '.hdr': 'application/octet-stream' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  // no channel APIs here (a plain static host): answer /api/* as non-JSON so pages fall back to local compute without a
  // network 404 in the console (js/ui/robo/data.js treats a non-JSON reply as 'no API on this host')
  if (p.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('no channel API on this static dev server'); }
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});
srv.listen(port, '127.0.0.1', () => console.log(`tennis dev server http://127.0.0.1:${port}`));
module.exports = srv;
