/* the history as the tower reads it, whatever it came from (GitHub's API, or a history.txt the radar's way):
 *   commits, the oldest first: { sha, t, who, subject, ver, ops: [[op, path, path2]], lines: Map(path -> {add, del, n}),
 *     detail: 'full' | 'coarse' | 'none' }
 *   versions, in order: { name, ci } the commit each one ends at
 *   tree: the newest commit's files { path, size }, so the floor is laid out once, from the first requests
 * and history.txt written back from it, the same format as the radar's history.sh, so the radar's views read it too */

/* history.txt: C time version author subject, then H (its hash), T (a tag on it), A, M, D, R and N lines, tabs
 * between; a line of another letter is passed over */
export function parseHistoryText(text) {
  const commits = [];
  const tags = [];
  let c = null;
  for (const line of String(text).split(/\r?\n/)) {
    const f = line.split('\t');
    if (f[0] === 'C' && f.length >= 4) {
      c = { sha: '', t: Number(f[1]), ver: f[2], who: f[3], subject: f.slice(4).join(' ').trim(), ops: [], lines: new Map(), detail: 'full' };
      commits.push(c);
    } else if (c && f[0] === 'H' && /^[0-9a-f]{7,64}$/i.test(f[1] || '')) {
      c.sha = f[1];
    } else if (c && f[0] === 'T' && f[1]) {
      tags.push({ name: f[1].trim(), c });
    } else if (c && /^[AMDR]$/.test(f[0]) && f[1]) {
      c.ops.push(f[0] === 'R' ? ['R', f[1], f[2] || ''] : [f[0], f[1]]);
    } else if (c && f[0] === 'N' && f.length >= 4) {
      const add = Number(f[1]) || 0;
      const del = Number(f[2]) || 0;
      c.lines.set(numstatPath(f.slice(3).join('\t')), { add, del, n: add + del });
    }
  }
  const list = commits.filter((x) => Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
  const versions = [];
  list.forEach((k, i) => {
    const v = k.ver && k.ver !== '-' ? k.ver.replace(/b$/, '') : '';
    if (!v) {
      return;
    }
    const known = versions.find((x) => x.name === v);
    if (known) {
      known.ci = Math.max(known.ci, i);
    } else {
      versions.push({ name: v, ci: i });
    }
  });
  versions.sort((a, b) => a.ci - b.ci);
  // no CHANGES.md versions: the tags, as the API reads them, else a floor a year (or a month); a commit with no hash of
  // its own gets one of its place, so the tags still find it
  if (!versions.length && list.length) {
    list.forEach((k, i) => {
      if (!k.sha) {
        k.sha = `@${i}`;
      }
    });
    const fromTags = versionsFromTags(list, tags.map((t) => ({ name: t.name, sha: t.c.sha })));
    list.forEach((k) => {
      if (k.sha.startsWith('@')) {
        k.sha = '';
      }
    });
    return { commits: list, versions: fromTags, tree: null, kind: 'file' };
  }
  return { commits: list, versions, tree: null, kind: 'file' };
}

/* git's numstat names a move "old => new", or "dir/{a => b}/f": the path it has now */
function numstatPath(p) {
  const brace = /^(.*)\{(.*) => (.*)\}(.*)$/.exec(p);
  if (brace) {
    return `${brace[1]}${brace[3]}${brace[4]}`.replace(/\/\//g, '/');
  }
  const arrow = /^(.*) => (.*)$/.exec(p);
  return arrow ? arrow[2] : p;
}

const clean = (s) => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();

/* history.txt from what was loaded. a commit whose files are not here yet is its C line alone, and the note on top
 * says how much is there */
export function toHistoryText(model) {
  const out = [];
  const full = model.commits.filter((c) => c.detail === 'full').length;
  out.push(`# ${model.title || 'history'}: ${model.commits.length} commits, ${full} with their files`);
  for (const c of model.commits) {
    out.push(['C', c.t, c.ver || '-', clean(c.who), clean(c.subject)].join('\t'));
    if (c.detail !== 'full') {
      continue;
    }
    for (const op of c.ops) {
      out.push(op[0] === 'R' ? ['R', op[1], op[2]].join('\t') : [op[0], op[1]].join('\t'));
    }
    for (const [path, l] of c.lines) {
      out.push(['N', l.add, l.del, path].join('\t'));
    }
  }
  return `${out.join('\n')}\n`;
}

/* the commits from the API's pages (newest first, merges among them) into the oldest first, merges left out */
export function commitsFromPages(list) {
  const seen = new Set();
  const out = [];
  for (const c of list) {
    if (seen.has(c.sha) || c.parents.length > 1) {
      continue;
    }
    seen.add(c.sha);
    out.push({ sha: c.sha, t: c.t, who: c.who, subject: c.subject, parents: c.parents, ver: '-', ops: [], lines: new Map(), detail: 'none' });
  }
  return out.reverse();
}

/* the versions from tags: each tag on this branch ends a version at its commit; a commit belongs to the first version
 * at or after it, the one it was written towards. commits after the newest tag are "unreleased". a repository with
 * no tags here gets a floor a year instead, named by the year */
export function versionsFromTags(commits, tags, mergeShas = new Map()) {
  const at = new Map(commits.map((c, i) => [c.sha, i]));
  const ends = new Map();
  for (const t of tags) {
    let i = at.get(t.sha);
    if (i === undefined && mergeShas.has(t.sha)) {
      i = at.get(mergeShas.get(t.sha));                 // a tag on a merge: the last commit it brought
    }
    if (i === undefined) {
      continue;
    }
    if (!ends.has(i) || better(t.name, ends.get(i))) {
      ends.set(i, t.name);
    }
  }
  let versions = [...ends.entries()].sort((a, b) => a[0] - b[0]).map(([ci, name]) => ({ name, ci, kind: 'tag' }));
  if (!versions.length) {
    // a floor a year; a young repository (a year and a half or less) a floor a month
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const byMonth = commits.length > 0 && commits[commits.length - 1].t - commits[0].t <= 548 * 86400;
    const nameOf = (c) => {
      const d = new Date(c.t * 1000);
      return byMonth ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : String(d.getUTCFullYear());
    };
    versions = [];
    // by the newest date so far: in history order the dates jump back (a change written long before it was merged,
    // as rust-lang/rust's are), and by its own date 2025, 2026, 2025 made a floor at each jump [the maintainer saw it]
    let latest = -Infinity;
    commits.forEach((c, i) => {
      latest = Math.max(latest, c.t);
      const y = nameOf({ t: latest });
      const last = versions[versions.length - 1];
      if (last && last.name === y) {
        last.ci = i;
      } else {
        versions.push({ name: y, ci: i, kind: byMonth ? 'month' : 'year' });
      }
    });
  } else if (versions[versions.length - 1].ci < commits.length - 1) {
    versions.push({ name: 'unreleased', ci: commits.length - 1, kind: 'after' });
  }
  let v = 0;
  commits.forEach((c, i) => {
    while (v < versions.length - 1 && versions[v].ci < i) {
      v++;
    }
    c.ver = versions.length ? versions[v].name : '-';
  });
  return versions;
}

/* two tags on one commit: the plainer one names it (v1.2.0 over v1.2.0-rc1, a shorter one over a longer) */
function better(a, b) {
  const pre = (s) => /-|rc|beta|alpha/i.test(s);
  if (pre(a) !== pre(b)) {
    return !pre(a);
  }
  return a.length < b.length;
}

/* what the tower draws: each commit with its own files where they are loaded; a version whose commits are not all
 * loaded yet shows the rest of its comparison (the files no loaded commit of it touched) on its last commit, marked
 * coarse, so the picture is whole from the first requests and sharpens as the commits come */
export function drawn(model) {
  const out = model.commits.map((c) => ({ ...c, ops: c.detail === 'full' ? c.ops : [], lines: c.detail === 'full' ? c.lines : new Map(),
    coarse: false }));
  for (const v of model.versions) {
    if (!v.coarse) {
      continue;
    }
    const start = v.coarse.from;
    const span = out.slice(start, v.ci + 1);
    if (span.every((c) => c.detail === 'full')) {
      continue;
    }
    const touched = new Set();
    for (const c of span) {
      if (c.detail === 'full') {
        for (const op of c.ops) {
          touched.add(op[1]);
          if (op[2]) {
            touched.add(op[2]);
          }
        }
      }
    }
    const rest = v.coarse.files.filter((f) => !touched.has(f.path) && !(f.prev && touched.has(f.prev)));
    if (!rest.length) {
      continue;
    }
    const end = out[v.ci];
    end.ops = [...end.ops, ...rest.map((f) => (f.op === 'R' ? ['R', f.prev, f.path] : [f.op, f.path]))];
    end.lines = new Map([...end.lines, ...rest.map((f) => [f.path, { add: f.add, del: f.del, n: f.add + f.del }])]);
    end.coarse = true;
    end.coarseOf = v.ci - start + 1;
  }
  return out;
}

/* a commit's files given: its ops and its lines, as history.sh writes them */
export function setDetail(c, files, detail = 'full') {
  c.ops = files.map((f) => (f.op === 'R' ? ['R', f.prev, f.path] : [f.op, f.path]));
  c.lines = new Map(files.map((f) => [f.path, { add: f.add, del: f.del, n: f.add + f.del }]));
  c.detail = detail;
}
