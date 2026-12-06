// The public file host on the VPS (Caddy, CONTRACT-V6 "Shared"): server-made voices under /voice/…, coach plans under
// /coach/…. The site must behave exactly as before when it is down, so every use is optional and fails quietly.
//   ?host=http://127.0.0.1:8080  → another host (local tests);  ?host=off → never contact a host.
// PRE-GO-LIVE: off. At go-live set to 'https://94-237-55-219.sslip.io' (after deploy-caddy.sh + deploy-vps.sh).
export const HOST_DEFAULT = '';
// ?host= is a dev param: honoured only on localhost / 127.0.0.1 (audit), never on the public site
const qs = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? new URLSearchParams(location.search) : null;
const q = qs && qs.has('host') ? qs.get('host').trim() : null;
export const HOST = q == null ? HOST_DEFAULT : (q === '' || q === 'off' || q === '0') ? '' : q.replace(/\/+$/, '');

// circuit breaker: after a network failure (host down / unreachable), stay away for a while instead of failing
// (and logging) on every bout
let downUntil = 0;
const DOWN_MS = 3 * 60 * 1000;
export const hostUp = () => !!HOST && Date.now() >= downUntil;

/**
 * GET a file from the host. Resolves to the Response when it is 2xx, else null (404, host down, timeout, CORS,
 * offline, no host). Never throws.
 * @param path '/voice/s3/120/manifest.json'
 * @param o.timeout ms (default 8000);  o.json → resolves to the parsed body (or null)
 */
export async function hostGet(path, { timeout = 8000, json = false, signal } = {}) {
  if (!hostUp() || typeof fetch !== 'function') return null;
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  // the timeout is two-step: a busy main thread (career sync, the 3D arena) can fire the timer in the same breath as
  // a response that has already arrived; the second short timer lets that queued response win
  let timedOut = false, t2 = 0;
  const t = ac ? setTimeout(() => { t2 = setTimeout(() => { timedOut = true; ac.abort(); }, 300); }, timeout) : 0;
  const onAbort = () => ac?.abort();
  signal?.addEventListener?.('abort', onAbort);
  try {
    const r = await fetch(HOST + path, { signal: ac?.signal, mode: 'cors', credentials: 'omit' });
    if (!r.ok) return null; // 404 = not made (yet): the host itself is fine
    return json ? await r.json() : r;
  } catch (e) {
    // no response at all (network / CORS failure, or no headers within the timeout: the box is down) → stay away for
    // a while. A bad body (e.g. invalid JSON) or the caller's own abort says nothing about the host.
    if (!signal?.aborted && (timedOut || e?.name === 'TypeError')) downUntil = Date.now() + DOWN_MS;
    return null;
  } finally { clearTimeout(t); clearTimeout(t2); signal?.removeEventListener?.('abort', onAbort); }
}
