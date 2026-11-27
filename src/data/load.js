/* loading a repository's history in passes, the cheapest first, so the picture stands after a few requests and
 * sharpens as the hour's limit allows:
 *   1. the repository and its commits, a hundred a request: the tower stands with every commit a bead
 *   2. the newest commit's whole tree in one request: the floor is laid out once, from the final shape
 *   3. the tags: the versions, a glass floor each
 *   4. the first commit's files, then one comparison a version (one request each): every version's changes, coarse
 *   5. each commit's own files, the newest first, or the version the person picked first
 * when the limit is reached it waits for the hour to reset and goes on; everything asked is kept in the browser, so a
 * second visit, or a visit after the reset, goes on from where it was */

import { ApiError } from './github.js';
import { commitsFromPages, versionsFromTags, setDetail } from './history.js';

const HELD = Symbol('held');                           // asked while the reading is stopped, and not in the browser
const COARSE_MAX = 24;                                 // comparisons in the coarse pass at most: the film is watchable
const PAGES_MAX = 400;                                 // 40000 commits: beyond that the page says so and stops
const FIRST_PICTURE = COARSE_MAX + 8;                  // the requests the first picture needs after the list: the
                                                       // tree, the tags, the first commit, the comparisons, a spare

/* source: github.js's; onChange(model, state) after each step that changes the picture or the state.
 * state: { phase, done, total, words, limit: { remaining, limit, reset }, waiting, error } */
export function startLoading(source, { cache = null, onChange = () => {}, reserve = 1, now = () => Date.now(), timer = setTimeout } = {}) {
  const model = { title: `${source.owner}/${source.name}`, web: source.web, commits: [], versions: [], tree: null, info: null, kind: source.forge };
  const state = { phase: 'repo', words: 'asking GitHub for the repository', detailDone: 0, detailTotal: 0, coarseDone: 0, coarseTotal: 0,
    waiting: 0, error: null, finished: false, budget: { ...source.budget } };
  let stopped = false;
  let wake = null;
  let focusVi = -1;
  const tell = () => {
    state.budget = { ...source.budget };
    onChange(model, { ...state });
  };

  /* one request's worth of work, waited for when the hour is used up */
  /* skip: when the reading is stopped and this is not in the browser, give HELD at once instead of waiting */
  async function ask(fn, skip = false) {
    for (;;) {
      if (stopped) {
        throw new ApiError('stopped', 'stopped');
      }
      const b = source.budget;
      if (!source.held && b.remaining >= 0 && b.remaining <= reserve && b.reset > now()) {
        await waitReset(b.reset);
        continue;
      }
      try {
        return await fn();
      } catch (e) {
        if (e.kind === 'limit') {
          await waitReset(e.reset);
          continue;
        }
        if (e.kind === 'held') {
          if (skip) {
            return HELD;
          }
          await source.whenGo();
          continue;
        }
        throw e;
      }
    }
  }
  function waitReset(reset) {
    state.waiting = reset;
    tell();
    return new Promise((ok) => {
      const go = () => {
        wake = null;
        state.waiting = 0;
        source.budget.remaining = -1;                  // unknown again until the next answer says it
        ok();
      };
      wake = go;
      timer(go, Math.max(1000, reset - now() + 3000));
    });
  }

  async function run() {
    const info = await ask(() => source.repo());
    model.info = info;
    state.phase = 'commits';
    state.words = 'reading the list of commits';
    tell();

    // the commits, the newest first; merges kept for a moment to place tags that point at them. the list kept from
    // the last visit is joined to the newest page, and a list cut short by the limit goes on back from its oldest
    const key = `list2:${source.forge}:${source.owner}/${source.name}`.toLowerCase();
    const kept = cache ? await cache.get(key) : null;
    let raw = [];
    let complete = false;
    const top = await ask(() => source.commitsPage(info.branch, 1));
    const pages = top.pages.last || 1;
    if (kept && kept.raw.length) {
      const at = top.list.findIndex((c) => c.sha === kept.raw[0].sha);
      if (at >= 0) {
        raw = [...top.list.slice(0, at), ...kept.raw];
        complete = kept.complete;
      }
    }
    if (!raw.length) {
      raw = top.list.slice();
      complete = !top.pages.next;
    }
    const save = () => (cache ? cache.put(key, { raw, complete }) : null);
    await save();
    model.commits = commitsFromPages(raw);
    // what it will take, known from the first page's links: said before the hour runs out, not after. a first visit
    // only: on a later one most of it is in this browser and the sum would be wrong
    state.plan = kept && kept.raw.length ? null : { commits: complete ? raw.length : pages * 100, first: (complete ? 0 : pages - 1) + FIRST_PICTURE };
    tell();
    while (!complete && raw.length < PAGES_MAX * 100) {
      // without a token, the list stops while the first picture still fits in the hour: a list of 6000 commits is 60
      // requests, the whole hour, and the visitor saw a bare tower ("just a plain cylinder" [2026-11-26]). the newest
      // part with its files first; the older commits come next hour (the list kept goes on back from its oldest)
      const b = source.budget;
      if (b.limit && b.limit <= 60 && b.remaining >= 0 && b.remaining < FIRST_PICTURE) {
        break;
      }
      const oldest = raw[raw.length - 1];
      if (!oldest.parents.length) {
        complete = true;
        break;
      }
      const { list, pages: links } = await ask(() => source.commitsPage(oldest.parents[0], 1));
      const have = new Set(raw.map((r) => r.sha));
      const fresh = list.filter((c) => !have.has(c.sha));
      raw.push(...fresh);
      complete = !links.next || !fresh.length;
      state.words = `reading the list of commits: ${raw.length} so far${pages > 1 ? `, about ${pages * 100} in all` : ''}`;
      await save();
      model.commits = commitsFromPages(raw);
      tell();
    }
    model.partial = !complete;                         // only the newest part of the history, for now
    if (!complete) {
      state.words = raw.length >= PAGES_MAX * 100 ? `the newest ${raw.length} commits: more than this page reads`
        : `the newest ${raw.length} commits for now: the older ones on a later visit, or now with a token`;
    }
    if (!raw.length) {
      throw new ApiError('empty', 'the branch has no commits');
    }
    const merges = new Map();
    raw.forEach((c, i) => {
      if (c.parents.length > 1) {
        const next = raw.slice(i + 1).find((x) => x.parents.length <= 1);
        if (next) {
          merges.set(c.sha, next.sha);
        }
      }
    });
    const commits = commitsFromPages(raw);
    model.commits = commits;

    state.phase = 'tree';
    state.words = 'reading the newest tree';
    tell();
    const tree = await ask(() => source.tree(raw[0].tree || raw[0].sha));
    model.tree = tree;
    tell();

    state.phase = 'tags';
    state.words = 'reading the versions';
    tell();
    const moved = !kept || !kept.raw.length || kept.raw[0].sha !== raw[0].sha;   // new commits: perhaps a new tag
    const tags = await ask(() => source.tags({ fresh: moved && Boolean(kept) }));
    model.versions = versionsFromTags(commits, tags, merges);
    tell();

    // the first commit's own files, then the coarse picture: one comparison a version (or a group of versions)
    state.phase = 'coarse';
    const first = commits[0];
    const firstFiles = await ask(() => source.commit(first.sha), true).catch(passing);
    if (firstFiles && firstFiles !== HELD) {
      setDetail(first, firstFiles.files);
    }
    const groups = coarseGroups(model.versions, COARSE_MAX);
    const laterGroups = [];
    state.coarseTotal = groups.length;
    tell();
    for (const g of groups) {
      const a = g.from === 0 ? commits[0] : commits[g.from - 1];
      const b = commits[g.to.ci];
      if (a === b) {
        state.coarseDone++;
        continue;
      }
      state.words = `the changes of ${g.to.name}`;
      const cmp = await ask(() => source.compare(a.sha, b.sha), true).catch(passing);
      if (cmp === HELD) {
        laterGroups.push(g);
      } else if (cmp) {
        g.to.coarse = { files: cmp.files, from: g.from === 0 ? 1 : g.from, capped: cmp.capped };
      }
      state.coarseDone++;
      tell();
    }

    // each commit's own files, the newest first, or the picked version's first
    state.phase = 'detail';
    state.detailTotal = commits.length;
    state.detailDone = commits.filter((c) => c.detail === 'full').length;
    tell();
    for (;;) {
      const c = nextCommit(commits, model.versions, focusVi);
      if (!c) {
        const later = commits.filter((x) => x.later);
        if (!later.length && !laterGroups.length) {
          break;
        }
        await source.whenGo();                         // what the browser did not have, once the reading goes on
        for (const x of later) {
          x.later = false;
        }
        for (const lg of laterGroups.splice(0)) {
          const a = lg.from === 0 ? commits[0] : commits[lg.from - 1];
          const cmp = await ask(() => source.compare(a.sha, commits[lg.to.ci].sha), true).catch(passing);
          if (cmp === HELD) {
            laterGroups.push(lg);
            break;
          }
          if (cmp) {
            lg.to.coarse = { files: cmp.files, from: lg.from === 0 ? 1 : lg.from, capped: cmp.capped };
          }
          tell();
        }
        continue;
      }
      state.words = `the files of each commit: ${state.detailDone} of ${commits.length}`;
      const got = await ask(() => source.commit(c.sha), true).catch(passing);
      if (got === HELD) {
        c.later = true;
        continue;
      }
      if (got) {
        setDetail(c, got.files);
      } else {
        c.skip = true;                                 // GitHub would not give it: drawn without its files
      }
      state.detailDone++;
      tell();
    }
    state.phase = 'done';
    state.finished = true;
    const missed = commits.filter((c) => c.skip).length;
    state.missed = missed;
    state.words = missed ? `${missed} commits GitHub would not give, the rest with their files` : `all ${commits.length} commits with their files`;
    tell();
  }

  const done = run().catch((e) => {
    if (e.kind === 'stopped') {
      return;
    }
    state.error = { kind: e.kind || 'error', words: e.message };
    state.phase = 'error';
    tell();
  });

  return {
    model,
    done,
    stop() {
      stopped = true;
      if (wake) {
        wake();
      }
      source.hold(false);
    },
    /* the reading held (true) or going on (false): what the browser keeps is still read, GitHub is asked nothing */
    hold(on) {
      source.hold(on);
      state.held = on;
      tell();
    },
    /* the person looks at a version: its commits are asked for next */
    focus(vi) {
      focusVi = vi;
    },
  };
}

/* one answer that did not come (a comparison too big, a commit GitHub would not give): the rest goes on. the limit,
 * a bad token and a lost network stop it */
function passing(e) {
  if (e.kind === 'missing' || e.kind === 'http') {
    return null;
  }
  throw e;
}

/* the versions grouped so that at most max comparisons cover them all, each group ending at a version */
export function coarseGroups(versions, max) {
  const groups = [];
  if (!versions.length) {
    return groups;
  }
  const step = Math.max(1, Math.ceil(versions.length / max));
  let from = 0;
  for (let i = step - 1; i < versions.length + step - 1; i += step) {
    const v = versions[Math.min(i, versions.length - 1)];
    if (groups.length && groups[groups.length - 1].to === v) {
      break;
    }
    groups.push({ from, to: v });
    from = v.ci + 1;
  }
  return groups;
}

/* the order the commits are asked in: evenly over the whole history, the middle first, then the quarters, the
 * eighths, and so on, so the tower fills at every height at once. the newest first left a lit top over an empty
 * tower, as if every file was born in the last year [the maintainer, on KirinDenis/owlos] */
export function evenOrder(n) {
  const out = [];
  const seen = new Uint8Array(n);
  for (let step = 1; step < 2 * n; step *= 2) {
    for (let k = 1; k < step * 2; k += 2) {
      const i = Math.min(n - 1, Math.floor((k / (step * 2)) * n));
      if (!seen[i]) {
        seen[i] = 1;
        out.push(i);
      }
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    if (!seen[i]) {
      out.push(i);
    }
  }
  return out;
}

/* the next commit to ask for: in the picked version, evenly over it; else evenly over all */
let orderFor = { n: -1, order: [] };
function nextCommit(commits, versions, vi) {
  const free = (i) => commits[i].detail !== 'full' && !commits[i].skip && !commits[i].later;
  if (vi >= 0 && versions[vi]) {
    const to = versions[vi].ci;
    const from = vi > 0 ? versions[vi - 1].ci + 1 : 0;
    for (const k of evenOrder(to - from + 1)) {
      if (free(from + k)) {
        return commits[from + k];
      }
    }
  }
  if (orderFor.n !== commits.length) {
    orderFor = { n: commits.length, order: evenOrder(commits.length) };
  }
  for (const i of orderFor.order) {
    if (free(i)) {
      return commits[i];
    }
  }
  return null;
}
