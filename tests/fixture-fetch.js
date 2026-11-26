/* GitHub's answers replayed from fixtures/ instead of asked: the tests run as often as wanted, and the hour's 60
 * requests are not spent. a fixture folder is fixtures/<owner>/<name>/: index.json maps a request (its path and query)
 * to a file holding { status, headers, body } as GitHub gave it, emails and patches taken out by the recorder.
 *
 * limit: how many answers before the fake hour is used up (a 403 with remaining 0, as GitHub gives it), for testing
 * the waiting; reset: when the fake hour resets, in ms */

export async function loadFixtures(dir) {
  const res = await fetch(`${dir}/index.json`, { cache: 'no-store' });
  return res.ok ? res.json() : {};
}

export function fixtureFetch(dir, index, { limit = Infinity, reset = Date.now() + 3600e3, log = [] } = {}) {
  let left = limit;
  const fake = async (url, init = {}) => {
    const path = url.replace('https://api.github.com', '');
    log.push(path);
    const file = index[path];
    if (left <= 0) {
      return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403,
        headers: { 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(reset / 1000)) } });
    }
    if (!file) {
      return new Response(JSON.stringify({ message: `not recorded: ${path}` }), { status: 404 });
    }
    left--;
    const rec = await (await fetch(`${dir}/${file}`, { cache: 'no-store' })).json();
    const headers = new Headers(rec.headers || {});
    headers.set('x-ratelimit-limit', '60');
    headers.set('x-ratelimit-remaining', String(Number.isFinite(left) ? left : 59));
    headers.set('x-ratelimit-reset', String(Math.floor(reset / 1000)));
    if (init.headers && init.headers['If-None-Match'] && rec.headers && rec.headers.etag === init.headers['If-None-Match']) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(JSON.stringify(rec.body), { status: rec.status, headers });
  };
  fake.left = () => left;
  return fake;
}

/* what the recorder keeps of an answer: no emails anywhere, no patches, no signatures */
const EMAILISH = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
export function scrub(v) {
  if (Array.isArray(v)) {
    return v.map(scrub);
  }
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === 'email' || k === 'patch' || k === 'verification') {
        continue;
      }
      out[k] = scrub(x);
    }
    return out;
  }
  if (typeof v === 'string') {
    return v.replace(EMAILISH, '(address)');
  }
  return v;
}

/* a request's file name: its path made safe, short, and its own */
export function fileName(path) {
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) {
    h = Math.imul(h ^ path.charCodeAt(i), 16777619);
  }
  const tail = path.replace(/^\/repos\/[^/]+\/[^/]+\/?/, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/\.{2,}/g, '_').slice(0, 60) || 'repo';
  return `${tail}-${(h >>> 0).toString(16)}.json`;
}
