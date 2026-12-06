// Vercel Blob admin for the robo summaries (local use): node js/robo/channel/blob-admin.mjs list [prefix] | delete <prefix>
// Reads BLOB_READ_WRITE_TOKEN from the env or .env.local (never prints it).
import { readFileSync, existsSync } from 'node:fs';
const env = existsSync('.env.local') ? readFileSync('.env.local', 'utf8') : '';
const T = process.env.BLOB_READ_WRITE_TOKEN || (/^BLOB_READ_WRITE_TOKEN="?([^"\r\n]*)"?/m.exec(env) || [])[1];
if (!T) { console.error('no BLOB_READ_WRITE_TOKEN'); process.exit(1); }
const H = { authorization: 'Bearer ' + T, 'x-api-version': '13', 'x-vercel-blob-store-id': T.split('_')[3] };
const [cmd = 'list', prefix = 'robo'] = process.argv.slice(2);
async function list(p) {
  const out = []; let cursor;
  do {
    const q = new URLSearchParams({ prefix: p, limit: '1000' }); if (cursor) q.set('cursor', cursor);
    const r = await fetch('https://vercel.com/api/blob?' + q, { headers: H }); if (!r.ok) throw new Error('list ' + r.status + ' ' + await r.text());
    const j = await r.json(); out.push(...j.blobs); cursor = j.hasMore ? j.cursor : null;
  } while (cursor);
  return out;
}
const blobs = await list(prefix);
if (cmd === 'list') { for (const b of blobs) console.log(b.pathname, b.size); console.log(blobs.length, 'blobs'); }
else if (cmd === 'delete') {
  for (let i = 0; i < blobs.length; i += 100) {
    const r = await fetch('https://vercel.com/api/blob/delete', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ urls: blobs.slice(i, i + 100).map(b => b.url) }) });
    if (!r.ok) throw new Error('delete ' + r.status + ' ' + await r.text());
  }
  console.log('deleted', blobs.length, 'blobs under', prefix);
}
