/* GitHub as a source of a repository's history, straight from the page: api.github.com answers any origin.
 * each answer is cut down to what the tower needs before it is kept, and every email is dropped as it arrives.
 * what never changes (a commit, a tree, a comparison of two commits) is asked once and kept; what may change (the
 * repository, its commits, its tags) is asked again with the ETag kept, and GitHub answers 304 when nothing is new.
 * the hour's limit is read from every answer and told to the page */

const API = 'https://api.github.com';
const GAP_MS = 400;                                    // at least this between two requests: GitHub asks clients to go
                                                       // one at a time and not in bursts (its secondary limits)
const FRESH_MS = 60 * 60e3;                            // an answer this new is not asked again: a reload, or work on
                                                       // the page, or a visit within the hour, costs no request
const SLOW_MS = 24 * 3600e3;                           // the repository's own words change seldom: asked once a day
const EMAILISH = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

export class ApiError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.kind = kind;                                  // 'limit', 'missing', 'token', 'empty', 'net', 'http'
    Object.assign(this, extra);
  }
}

/* words people wrote, with anything that looks like an address taken out */
export const noEmail = (s) => String(s || '').replace(EMAILISH, '(address)');

/* a commit's author by name: git's name, unless git was given an address for it, then the GitHub login */
function nameOf(c) {
  const name = String((c.commit.author && c.commit.author.name) || '').trim();
  const login = c.author && c.author.login;
  if (name && !EMAILISH.test(name)) {
    EMAILISH.lastIndex = 0;
    return name;
  }
  EMAILISH.lastIndex = 0;
  return login || 'someone';
}

const firstLine =(m) => noEmail(String(m || '').split(/\r?\n/)[0].trim());
const STATUS = { added: 'A', removed: 'D', modified: 'M', renamed: 'R', copied: 'A', changed: 'M' };

/* a file of a commit or a comparison, as history.txt has it: op, path, the old path of a move, lines added, taken out */
function fileOf(f) {
  const op = STATUS[f.status];
  if (!op) {
    return null;                                       // 'unchanged': nothing to draw
  }
  return { op, path: f.filename, prev: op === 'R' ? f.previous_filename || '' : '', add: f.additions || 0, del: f.deletions || 0 };
}

/* the next page from a Link header, and the last one's number */
export function readLink(link) {
  const out = {};
  for (const part of String(link || '').split(',')) {
    const m = /<([^>]+)>\s*;\s*rel="(\w+)"/.exec(part);
    if (m) {
      const page = /[?&]page=(\d+)/.exec(m[1]);
      out[m[2]] = page ? Number(page[1]) : 0;
    }
  }
  return out;
}

/* owner, name; fetch (the page's own, or the tests' fake); token (the person's, or empty); cache (cache.js);
 * onBudget({ limit, remaining, reset }) after every answer that says it */
export function githubSource({ owner, name, fetch: fetchFn, token = '', cache, onBudget = () => {}, fresh = FRESH_MS }) {
  const base = `/repos/${owner}/${name}`;
  const budget = { limit: 0, remaining: -1, reset: 0, asked: 0, kept: 0 };
  const doFetch = fetchFn || ((url, init) => fetch(url, init));
  let lastAsk = 0;
  let held = false;
  let release = [];

  async function get(path, { immutable = false, trim = (b) => b, keep = fresh } = {}) {
    const key = `gh2:${path}`;                         // 2: names taken again, never an address
    const hit = await cache.get(key);
    if (hit && (immutable || held || Date.now() - hit.at < keep)) {   // what never changes, was asked a moment ago, or
                                                       // anything kept while the reading is stopped
      budget.kept++;
      return hit;
    }
    const headers = { Accept: 'application/vnd.github+json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (hit && hit.etag && token) {
      headers['If-None-Match'] = hit.etag;           // a 304 is free only with a token; without one the header would
    }                                                  // cost a preflight and save nothing [measured]
    if (held) {                                        // the person stopped the reading: not asked, the loader goes on
      throw new ApiError('held', 'reading GitHub is stopped');   // with what the browser has
    }
    const wait = lastAsk + GAP_MS - Date.now();        // one request at a time, never more than a few a second
    if (wait > 0 && !fetchFn) {
      await new Promise((ok) => setTimeout(ok, wait));
    }
    lastAsk = Date.now();
    let res;
    try {
      res = await doFetch(API + path, { headers, cache: 'no-store' });
    } catch (e) {
      throw new ApiError('net', 'GitHub could not be reached', { cause: e });
    }
    budget.asked++;
    const h = (n) => res.headers.get(n);
    if (h('x-ratelimit-limit')) {
      budget.limit = Number(h('x-ratelimit-limit'));
      budget.remaining = Number(h('x-ratelimit-remaining'));
      budget.reset = Number(h('x-ratelimit-reset')) * 1000;
      onBudget({ ...budget });
    }
    if (res.status === 304 && hit) {
      budget.kept++;
      return hit;
    }
    if (res.status === 403 || res.status === 429) {
      const words = await res.clone().text().catch(() => '');
      const secondary = /secondary rate limit|abuse/i.test(words);
      if (budget.remaining === 0 || h('retry-after') || secondary) {
        // the hour used up: on at its reset. too fast (the secondary limit): on after Retry-After, or a minute at least
        const wait = Number(h('retry-after')) * 1000 || 60000;
        const reset = budget.remaining === 0 && !secondary && budget.reset ? budget.reset : Date.now() + wait;
        throw new ApiError('limit', secondary ? 'GitHub asked to slow down' : 'the hour\'s requests are used up', { reset });
      }
    }
    if (res.status === 401) {
      throw new ApiError('token', 'GitHub did not take the token');
    }
    if (res.status === 404) {
      throw new ApiError('missing', 'no such public repository, or nothing there');
    }
    if (res.status === 409) {
      throw new ApiError('empty', 'the repository is empty');
    }
    if (!res.ok) {
      throw new ApiError('http', `GitHub answered ${res.status}`, { status: res.status });
    }
    const value = { body: trim(await res.json()), link: h('link') || '', etag: h('etag') || '', at: Date.now() };
    await cache.put(key, value);
    return value;
  }

  return {
    forge: 'github',
    owner,
    name,
    budget,
    hold(on) {
      held = on;
      if (!on) {
        const go = release;
        release = [];
        for (const ok of go) {
          ok();
        }
      }
    },
    get held() {
      return held;
    },
    /* resolves when the reading goes on */
    whenGo() {
      return held ? new Promise((ok) => release.push(ok)) : Promise.resolve();
    },
    web: `https://github.com/${owner}/${name}`,

    /* the repository: its default branch and the words it says of itself */
    async repo() {
      const { body } = await get(base, {
        keep: SLOW_MS,
        trim: (r) => ({ branch: r.default_branch, description: noEmail(r.description || ''), size: r.size, fork: r.fork, closed: Boolean(r.private),
          owner: r.owner && r.owner.login, name: r.name, html: r.html_url }),
      });
      return body;
    },

    /* a page of the branch's commits, the newest first: a hundred a request. merges are kept here (parents tell
     * them), the history leaves them out as history.sh does */
    async commitsPage(branch, page) {
      const q = `?sha=${encodeURIComponent(branch)}&per_page=100&page=${page}`;
      const { body, link } = await get(`${base}/commits${q}`, {
        trim: (list) => list.map((c) => ({
          sha: c.sha,
          t: Math.round(Date.parse(c.commit.author ? c.commit.author.date : c.commit.committer.date) / 1000),
          who: nameOf(c),
          subject: firstLine(c.commit.message),
          parents: (c.parents || []).map((p) => p.sha),
          tree: c.commit.tree && c.commit.tree.sha,
        })),
      });
      return { list: body, pages: readLink(link) };
    },

    /* the whole tree of a commit in one request: the project's final shape at once */
    async tree(sha) {
      const { body } = await get(`${base}/git/trees/${sha}?recursive=1`, {
        immutable: true,
        trim: (t) => ({ truncated: Boolean(t.truncated),
          files: (t.tree || []).filter((e) => e.type === 'blob').map((e) => ({ path: e.path, size: e.size || 0 })) }),
      });
      return body;
    },

    /* the tags, a hundred a request, each with its commit. asked again when there are new commits, else once a day */
    async tags({ fresh: again = false } = {}) {
      const out = [];
      for (let page = 1; page <= 10; page++) {
        const { body, link } = await get(`${base}/tags?per_page=100&page=${page}`, {
          keep: again ? 0 : SLOW_MS,
          trim: (list) => list.map((t) => ({ name: t.name, sha: t.commit && t.commit.sha })),
        });
        out.push(...body);
        if (!readLink(link).next) {
          break;
        }
      }
      return out;
    },

    /* one commit's files with their lines, up to 300 a page; a very big commit pages further */
    async commit(sha) {
      const files = [];
      let complete = true;
      for (let page = 1; page <= 10; page++) {
        const { body, link } = await get(`${base}/commits/${sha}${page > 1 ? `?page=${page}` : ''}`, {
          immutable: true,
          trim: (c) => ({ files: (c.files || []).map(fileOf).filter(Boolean) }),
        });
        files.push(...body.files);
        const l = readLink(link);
        if (!l.next) {
          break;
        }
        if (page === 10) {
          complete = false;
        }
      }
      return { files, complete };
    },

    /* what changed between two commits in one request: up to 300 files, the coarse picture of a version */
    async compare(a, b) {
      const { body } = await get(`${base}/compare/${a}...${b}?per_page=1`, {
        immutable: true,
        trim: (c) => ({ files: (c.files || []).map(fileOf).filter(Boolean), total: c.total_commits,
          capped: (c.files || []).length >= 300 }),
      });
      return body;
    },
  };
}
