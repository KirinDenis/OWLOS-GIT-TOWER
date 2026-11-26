/* to the top of the history: a history.txt read in one request (the repository's own, or one the page keeps of its
 * showcase) stops where it was written. this asks GitHub what came after it: the repository (kept a day), the newest
 * hundred commits (kept an hour), and the files of each commit the file has not got. so a visit costs two requests
 * at most and nothing within the hour, plus one a new commit, once: a commit's files never change and are kept */

/* the commits the file has not got, the oldest first: those above the newest one it knows; when it knows none of the
 * page (no hashes in an older file, or more than a hundred new), those after its newest time */
export function newerThan(list, model) {
  const known = new Set(model.commits.map((c) => c.sha).filter(Boolean));
  const last = model.commits.length ? model.commits[model.commits.length - 1].t : 0;
  const out = [];
  for (const c of list) {                              // the newest first, as GitHub gives them
    if (known.has(c.sha)) {
      break;
    }
    if ((c.parents || []).length > 1) {
      continue;                                        // a merge: left out, as history.sh leaves it out
    }
    if (!known.size && c.t <= last) {
      break;
    }
    out.push(c);
  }
  return out.reverse();
}

/* the new commits put on the top: each in the last version, or in a year of its own when the floors are years */
export function addOnTop(model, fresh) {
  for (const c of fresh) {
    model.commits.push(c);
    const i = model.commits.length - 1;
    const last = model.versions[model.versions.length - 1];
    if (!last) {
      continue;
    }
    const year = String(new Date(c.t * 1000).getUTCFullYear());
    if (last.kind === 'year' && last.name !== year) {
      model.versions.push({ name: year, ci: i, kind: 'year' });
    } else {
      last.ci = i;
    }
    c.ver = model.versions[model.versions.length - 1].name;
  }
  return model;
}

/* asks, adds, says how many. source: githubSource's. onStep(model, n) after each commit added, so the tower grows */
export async function topUp(source, model, { onStep = () => {}, most = 60 } = {}) {
  const info = await source.repo();
  const { list } = await source.commitsPage(info.branch, 1);
  const fresh = newerThan(list, model).slice(-most);
  let n = 0;
  for (const c of fresh) {
    const { files } = await source.commit(c.sha);
    const lines = new Map(files.map((f) => [f.path, { add: f.add, del: f.del, n: f.add + f.del }]));
    const ops = files.map((f) => (f.op === 'R' ? ['R', f.prev, f.path] : [f.op, f.path]));
    addOnTop(model, [{ sha: c.sha, t: c.t, who: c.who, subject: c.subject, ver: '-', ops, lines, detail: 'full' }]);
    n++;
    onStep(model, n, fresh.length);
  }
  return { info, n, waiting: fresh.length };
}
