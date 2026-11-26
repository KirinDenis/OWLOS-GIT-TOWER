/* the page: a repository's link in, its tower out. the link goes into the page's own address (?repo=owner/name), so a
 * picture is shared as a link. no repository named: the history.txt beside the page, when there is one (a fork that
 * runs history.sh in its own Actions has it), else the page asks for a link */

import { parseRepo, repoKey } from './data/repo.js';
import { githubSource } from './data/github.js';
import { openCache, memoryCache } from './data/cache.js';
import { startLoading } from './data/load.js';
import { parseHistoryText, toHistoryText, drawn } from './data/history.js';
import { createTower } from './tower.js';
import { makeFilm, canFilm } from './video.js';
import { heat, HEAT_MAX, WAITING } from './parts.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TOKEN_KEY = 'owlos-git-tower-token';
const params = new URLSearchParams(location.search);

/* ---- the token: the person's own, kept only in this browser, sent only to api.github.com ---- */
function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}
function keepToken(value, remember) {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    if (value) {
      (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, value);
    }
  } catch {
    // storage refused: the token is not kept, the page goes on without it
  }
}

/* ---- the page: the tower takes the whole screen; a bar on top, the settings out of the way under a button ---- */
function toast(what) {
  const words = $('filmwords');
  if (!what) {
    words.textContent = '';
    $('toast').hidden = true;
    return;
  }
  if (typeof what === 'string') {
    words.textContent = what;
  } else {
    words.replaceChildren(...what);
  }
  $('toast').hidden = false;
}
$('toastx').addEventListener('click', () => {
  toast(null);
});
function settingsOpen(on) {
  $('settings').hidden = !on;
  $('opensettings').setAttribute('aria-expanded', String(on));
}
$('opensettings').addEventListener('click', () => {
  settingsOpen($('settings').hidden);
});
$('closesettings').addEventListener('click', () => {
  settingsOpen(false);
});
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !$('settings').hidden) {
    settingsOpen(false);
  }
});

/* how the tower is drawn, kept in this browser */
const OPT_KEY = 'owlos-git-tower-options';
let opts = { width: 'birth', skin: true, hint: true };
try {
  opts = { ...opts, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') };
} catch {
  // nothing kept or not readable: the first look
}
function optsShown() {
  for (const r of document.querySelectorAll('input[name="width"]')) {
    r.checked = r.value === opts.width;
  }
  $('skin').checked = opts.skin;
  $('skin').disabled = opts.width !== 'birth';
  $('hintline').checked = opts.hint;
  document.body.classList.toggle('nohint', !opts.hint);
}
function optsChanged() {
  opts.width = document.querySelector('input[name="width"]:checked').value;
  opts.skin = $('skin').checked;
  opts.hint = $('hintline').checked;
  try {
    localStorage.setItem(OPT_KEY, JSON.stringify(opts));
  } catch {
    // not kept: it holds for this visit
  }
  optsShown();
  if (tower) {
    tower.options({ width: opts.width, skin: opts.skin });
  }
}
for (const el of document.querySelectorAll('input[name="width"], #skin, #hintline')) {
  el.addEventListener('change', optsChanged);
}
optsShown();

let tower = null;
let model = null;
let loading = null;
let lastDraw = 0;
let drawTimer = 0;
let versionShown = -1;
let partsShown = [];
let focusNow = { v: -1, part: -1, moved: false };

/* the commit held on the tower (or the one of the moment beside the spine and in the slice), at the top of the menu:
 * its words, who and when, a link to it on GitHub, and its files, each a link to the file as that commit left it */
/* what the spine's colours say, under the parts */
{
  const stops = [1, 2, 4, 8, 16, 32, HEAT_MAX].map((n, i, all) => `${heat(n)} ${Math.round((i / (all.length - 1)) * 100)}%`).join(', ');
  $('heatkey').innerHTML = `<span>SPINE</span><span>1</span><b style="background:linear-gradient(to right, ${stops})"></b><span>${HEAT_MAX}+ files</span>` +
    `<i style="background:${WAITING}" title="a commit whose files are still coming"></i>`;
}
const FILES_SHOWN = 40;
function showCommit(c) {
  const box = $('commit');
  if (!c || !model) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  const date = new Date(c.t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const web = model.web || `https://github.com/${model.title}`;
  const n = c.files.length;
  const what = c.detail === 'full' ? `${n} ${n === 1 ? 'file' : 'files'}` : c.coarse ? `${n} files, with the commits around it` : 'its files still coming';
  const op = { A: 'new', D: 'out', M: '', R: 'moved' };
  const rows = c.files.slice(0, FILES_SHOWN).map((f) => {
    const name = esc(f.path);
    const path = f.op === 'D' ? `<span class="path" title="${name}">${name}</span>`
      : `<a href="${esc(web)}/blob/${esc(c.sha)}/${f.path.split('/').map(encodeURIComponent).join('/')}" rel="noopener" target="_blank" title="${name}">${name}</a>`;
    const lines = f.add || f.del ? `+${f.add} &minus;${f.del}` : '';
    return `<li><i style="background:${f.colour}"></i>${path}<small>${[op[f.op] || '', lines].filter(Boolean).join(' ')}</small></li>`;
  }).join('');
  box.innerHTML = `<p class="menuhead"><span class="heat" style="background:${c.heat}"></span>Commit ${esc(c.sha.slice(0, 7))} &middot; ${esc(what)}</p>` +
    `<div class="when">${esc(date)} &middot; ${esc(c.who)}</div><div class="words">${esc(c.subject)}</div>` +
    `<a class="go" href="${esc(web)}/commit/${esc(c.sha)}" rel="noopener" target="_blank">OPEN THIS COMMIT ON GITHUB</a>` +
    (rows ? `<ul>${rows}</ul>` : '') + (n > FILES_SHOWN ? `<div class="more">and ${n - FILES_SHOWN} more on GitHub</div>` : '');
  box.hidden = false;
}

const VIEW_KEY = 'owlos-git-tower-view';
function makeTower() {
  if (tower) {
    return tower;
  }
  $('towerview').classList.add('loading');
  tower = createTower($('towerview'), {
    onVersion: (vi) => {
      versionShown = vi;
      menuVersions();
    },
    onFocus: (f) => {
      focusNow = f;
      menuVersions();
      menuParts();
    },
    onParts: (parts) => {
      partsShown = parts;
      menuParts();
    },
    onCommit: (c) => {
      showCommit(c);
    },
    onView: (mode) => {
      try {
        localStorage.setItem(VIEW_KEY, mode);
      } catch {
        // not kept: the next visit starts from the side
      }
    },
  });
  if (!tower) {
    $('towerview').classList.remove('loading');
    $('towerview').innerHTML = '<p class="nogl">This browser has no WebGL, so the tower cannot be drawn here. The history can still be saved as history.txt.</p>';
    return null;
  }
  tower.options({ width: opts.width, skin: opts.skin });
  let kept = null;
  try {
    kept = localStorage.getItem(VIEW_KEY);
  } catch {
    kept = null;
  }
  if (kept && kept !== 'side') {                       // the way of looking someone chose last time
    tower.view(kept);
  }
  new IntersectionObserver((seen) => {
    tower.setActive(seen.some((e) => e.isIntersecting));
  }).observe($('towerview'));
  return tower;
}

/* the picture built again from what is loaded, at most twice a second while it comes in */
function show(now = false) {
  if (!model || !model.commits.length) {
    return;
  }
  const go = () => {
    if (filming) {                                     // the video is being made: the new data waits for it
      drawTimer = setTimeout(go, 1000);
      return;
    }
    drawTimer = 0;
    lastDraw = performance.now();
    const t = makeTower();
    if (!t) {
      return;
    }
    $('towerview').classList.remove('loading');
    t.setModel({ title: model.title, commits: drawn(model), versions: model.versions, tree: model.tree });
    t.start();
    menuVersions();
    $('filmgo').hidden = filming ? false : !model.commits.length;
  };
  const wait = 500 - (performance.now() - lastDraw);
  if (now || wait <= 0) {
    if (drawTimer) {
      clearTimeout(drawTimer);
    }
    go();
  } else if (!drawTimer) {
    drawTimer = setTimeout(go, wait);
  }
}

function menuVersions() {
  const box = $('versions');
  if (!model || !model.versions.length) {
    box.innerHTML = '';
    return;
  }
  const lit = focusNow.v >= 0 ? focusNow.v : versionShown;
  box.innerHTML = model.versions.map((v, i) => `<button type="button" data-vi="${i}" aria-pressed="${i === lit}">${esc(v.name)}</button>`).join('');
  $('showall').hidden = !(focusNow.v >= 0 || focusNow.part >= 0 || focusNow.moved);
}
$('versions').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-vi]');
  if (b && tower) {
    const vi = Number(b.dataset.vi);
    tower.pickVersion(focusNow.v === vi ? -1 : vi);
    if (loading) {
      loading.focus(vi);
    }
  }
});

function menuParts() {
  const box = $('parts');
  box.innerHTML = partsShown.length ? `<span>PARTS</span><button type="button" data-part="-1" aria-pressed="${focusNow.part < 0}">ALL</button>` +
    partsShown.map((p, i) => (p.here ? `<button type="button" data-part="${i}" aria-pressed="${focusNow.part === i}" title="${esc(p.where)}">` +
      `<i style="background:${p.colour}"></i>${esc(p.name)}</button>` : '')).join('') : '';
  $('showall').hidden = !(focusNow.v >= 0 || focusNow.part >= 0 || focusNow.moved);
}
$('parts').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-part]');
  if (b && tower) {
    const i = Number(b.dataset.part);
    tower.setPart(i === focusNow.part ? -1 : i);
  }
});
$('showall').addEventListener('click', () => {
  if (tower) {
    tower.showAll();
  }
});

/* ---- how far it got, in plain words ---- */
const clockOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function tellState(st) {
  lastState = st;
  const b = st.budget;
  const lines = [];
  if (model && model.commits.length) {
    const full = model.commits.filter((c) => c.detail === 'full').length;
    lines.push(`<b>${model.commits.length}</b> commits, <b>${full}</b> of them with their files${model.versions.length ? `, <b>${model.versions.length}</b> ${{ year: ['year', 'years'], month: ['month', 'months'] }[model.versions[0].kind]?.[model.versions.length > 1 ? 1 : 0] || (model.versions.length > 1 ? 'versions' : 'version')}` : ''}.`);
  }
  if (st.error) {
    lines.push(`<span class="bad">${esc(st.error.words)}.</span>`);
  } else if (st.held && !st.finished) {
    lines.push('Reading GitHub is stopped: nothing is asked. The tower shows what this browser has kept.');
  } else if (st.waiting) {
    lines.push(`The hour's requests are used up. It goes on by itself at <b>${clockOf(st.waiting)}</b>, and what it has is kept in this browser.`);
  } else if (!st.finished) {
    lines.push(`Now: ${esc(st.words)}.`);
  } else {
    lines.push(st.missed ? `${st.missed} commits could not be read, the rest is here and kept in this browser.` : 'All of it is here, and kept in this browser.');
  }
  if (b.asked || b.kept) {
    lines.push(`This visit: <b>${b.kept}</b> answers taken from this browser, <b>${b.asked}</b> asked of GitHub.`);
  }
  if (b.remaining >= 0 && b.limit) {
    lines.push(`Requests left this hour: <b>${b.remaining}</b> of ${b.limit}${b.reset ? `, the hour starts again at ${clockOf(b.reset)}` : ''}.`);
  }
  $('state').innerHTML = lines.map((l) => `<p>${l}</p>`).join('');
  // the bar's one line: how much is here and what it is doing
  const count = model && model.commits.length ? `<b>${model.commits.length}</b> commits` : '';
  const doing = st.error ? `<span class="bad">${esc(st.error.words)}</span>`
    : st.held && !st.finished ? 'reading GitHub is stopped'
      : st.waiting ? `the hour's requests are used up, it goes on at <b>${clockOf(st.waiting)}</b>`
        : !st.finished ? esc(st.words) : 'all of it here';
  $('status').innerHTML = [count, doing].filter(Boolean).join(' &middot; ');
  // more requests needed than GitHub gives without a key: a token, or wait. asked once a repository, by itself only
  // when the hour is used up; while it still reads, a chip on the bar asks it
  const tight = !st.finished && !st.error && b.limit && b.limit <= 60;
  if (st.waiting && !askDone.has(askKey)) {
    askDone.add(askKey);
    askOpen(true);
  }
  $('askwhy').innerHTML = st.waiting ? `The hour's requests are used up; it goes on by itself at <b>${clockOf(st.waiting)}</b>.`
    : 'GitHub answers a page without a key 60 times an hour, and a repository this big needs more.';
  $('askchip').hidden = !(tight || st.waiting) || !$('ask').hidden;
  $('save').hidden = !(model && model.commits.length);
  $('hold').hidden = Boolean(st.finished || st.error);
  $('hold').textContent = st.held ? 'GO ON READING GITHUB' : 'STOP READING GITHUB';
}

/* the token or wait card */
const askDone = new Set();
let askKey = '';
let lastState = null;
function askOpen(on) {
  $('ask').hidden = !on || Boolean(readToken());
  if (on && !$('ask').hidden) {
    $('askchip').hidden = true;
  } else if (lastState) {
    const b = lastState.budget;
    $('askchip').hidden = !((!lastState.finished && !lastState.error && b.limit && b.limit <= 60) || lastState.waiting);
  }
}
$('askchip').addEventListener('click', () => {
  askOpen(true);
  $('token').focus();
});
$('asktoken').addEventListener('click', () => {
  settingsOpen(false);
  askOpen(true);
  $('token').focus();
});
$('askwait').addEventListener('click', () => {
  askOpen(false);
});

/* stopping the reading is remembered in this browser until it is let go, so a reload asks nothing either */
const HOLD_KEY = 'owlos-git-tower-hold';
const holdKept = () => {
  try {
    return localStorage.getItem(HOLD_KEY) === '1';
  } catch {
    return false;
  }
};
$('hold').addEventListener('click', () => {
  const on = !holdKept();
  try {
    if (on) {
      localStorage.setItem(HOLD_KEY, '1');
    } else {
      localStorage.removeItem(HOLD_KEY);
    }
  } catch {
    // not kept: it holds for this visit only
  }
  if (loading) {
    loading.hold(on);
  }
});

/* ---- starting a repository ---- */
async function open(input, { push = true } = {}) {
  const repo = parseRepo(input);
  if (!repo) {
    const words = 'That is not a GitHub repository\'s link. It looks like https://github.com/owner/name, or owner/name.';
    if (!$('hello').hidden) {
      $('hellowords').textContent = words;
      $('hellowords').hidden = false;
    } else {
      $('status').innerHTML = `<span class="bad">${esc(words)}</span>`;
    }
    return;
  }
  $('hello').hidden = true;
  $('go').hidden = false;
  askKey = `${repo.owner}/${repo.name}`.toLowerCase();
  if (!askDone.has(askKey)) {
    askOpen(false);
  }
  if (loading) {
    loading.stop();
  }
  // the last repository goes: shown under the new one's name it read as the new one's history
  const other = !model || model.title.toLowerCase() !== `${repo.owner}/${repo.name}`.toLowerCase();
  if (other) {
    model = null;
    versionShown = -1;
    focusNow = { v: -1, part: -1, moved: false };
    partsShown = [];
    menuVersions();
    menuParts();
    $('filmgo').hidden = true;
    $('closed').hidden = true;
    $('save').hidden = true;
    $('status').textContent = '';
    if (tower) {
      tower.clear();
    }
  }
  // working on the page with recorded answers (?fixture): a repository with none recorded is read from GitHub, and
  // the address says so, so it is not taken for one that is not there
  if (params.get('fixture')) {
    const dir = `fixtures/${repo.owner}/${repo.name}`;
    const file = params.get('fixture') === 'cache' ? `${dir}/cache.json` : `${dir}/index.json`;
    const there = await fetch(file, { cache: 'no-store' }).then((r) => r.ok, () => false);
    if (!there) {
      params.delete('fixture');
      params.delete('limit');
      const url = new URL(location.href);
      url.searchParams.delete('fixture');
      url.searchParams.delete('limit');
      history.replaceState(null, '', url);
    }
  }
  if (push) {
    const url = new URL(location.href);
    url.searchParams.set('repo', `${repo.owner}/${repo.name}`);
    history.pushState(null, '', url);
  }
  $('repo').value = `${repo.owner}/${repo.name}`;
  document.title = `${repo.owner}/${repo.name} · OWLOS Git Tower`;
  $('about').innerHTML = `<a href="https://github.com/${esc(repo.owner)}/${esc(repo.name)}" rel="noopener">${esc(repo.owner)}/${esc(repo.name)}</a>`;
  let fetchFn = null;
  let cache;
  if (params.get('fixture') === 'cache') {
    // a browser's own copy, sent to the local server (SEND THIS BROWSER'S COPY): read from it, GitHub never asked
    cache = memoryCache();
    const res = await fetch(`fixtures/${repo.owner}/${repo.name}/cache.json`, { cache: 'no-store' });
    for (const [k, v] of res.ok ? await res.json() : []) {
      await cache.put(k, v);
    }
    fetchFn = async () => new Response('{"message":"not in the copy"}', { status: 404 });
  } else if (params.get('fixture')) {
    // the recorded answers in fixtures/, for working on the page without spending the hour's requests
    const { loadFixtures, fixtureFetch } = await import('../tests/fixture-fetch.js');
    const dir = `fixtures/${repo.owner}/${repo.name}`;
    fetchFn = fixtureFetch(dir, await loadFixtures(dir), { limit: Number(params.get('limit')) || Infinity });
    cache = memoryCache();
  } else {
    cache = await openCache();
  }
  const source = githubSource({ owner: repo.owner, name: repo.name, fetch: fetchFn, token: readToken(), cache });
  loading = startLoading(source, {
    cache,
    onChange: (m, st) => {
      model = m;
      $('closed').hidden = !(m.info && m.info.closed);
      if (m.info && m.info.description) {
        $('about').innerHTML = `<a href="${esc(m.web)}" rel="noopener">${esc(m.title)}</a><br><span>${esc(m.info.description)}</span>`;
      }
      tellState(st);
      if (st.phase !== 'commits' || !m.tree) {
        show(st.finished);
      }
    },
  });
  if (holdKept() || params.get('fixture') === 'cache') {
    loading.hold(true);
  }
  $('dump').hidden = !LOCAL;
  dumpRepo = repo;
  window.towerDebug = { loading, get model() {
    return model;
  }, get tower() {
    return tower;
  }, key: repoKey(repo) };
}

async function openFile(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    return false;
  }
  const m = parseHistoryText(await res.text());
  if (m.commits.length < 2) {
    return false;
  }
  m.title = params.get('title') || document.title;
  model = m;
  $('state').innerHTML = `<p><b>${m.commits.length}</b> commits from this site's own history.txt.</p>`;
  $('save').hidden = false;
  show(true);
  return true;
}

$('go').addEventListener('submit', (ev) => {
  ev.preventDefault();
  open($('repo').value);
});
$('hellogo').addEventListener('submit', (ev) => {
  ev.preventDefault();
  open($('hellorepo').value);
});
window.addEventListener('popstate', () => {
  const r = new URLSearchParams(location.search).get('repo');
  if (r) {
    open(r, { push: false });
  }
});

/* ---- saving the history as history.txt, the radar's format ---- */
$('save').addEventListener('click', () => {
  if (!model) {
    return;
  }
  const blob = new Blob([toHistoryText(model)], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'history.txt';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

/* ---- the video: made here, handed over as a file, nothing uploaded ---- */
let filming = null;
const pageAddress = () => {
  const local = /^(localhost|127.0.0.1|[::1])$/.test(location.hostname) || location.protocol === 'file:';
  const base = local ? 'https://kirindenis.github.io/OWLOS-GIT-TOWER/' : `${location.origin}${location.pathname}`;
  return model && model.web ? `${base}?repo=${model.title}` : base;
};
$('filmgo').addEventListener('click', async () => {
  if (filming) {
    filming.abort();
    return;
  }
  if (!tower || !model) {
    return;
  }
  const shape = document.querySelector('input[name="shape"]:checked').value;
  toast('Trying which H.264 this browser really encodes...');
  const codec = await canFilm(shape);
  if (!codec) {
    toast('This browser cannot make H.264 video (WebCodecs). A current Chrome, Edge or Firefox can.');
    return;
  }
  filming = new AbortController();
  const view = $('towerview');
  view.classList.add('filming');
  $('filmgo').textContent = 'STOP THE VIDEO';
  toast(null);
  const started = performance.now();
  try {
    const blob = await makeFilm(tower, {
      shape,
      seconds: Number($('filmlen').value),
      title: model.title,
      web: model.web || '',
      page: pageAddress(),
      closed: Boolean(model.info && model.info.closed),
      signal: filming.signal,
      onFrame: (i, n, made) => {
        view.dataset.words = `MAKING THE VIDEO ${Math.round((i / n) * 100)}%  ·  FRAME ${i} OF ${n}, ${made} ENCODED  ·  ${codec}`;
      },
    });
    const url = URL.createObjectURL(blob);
    const name = `${model.title.replace(/[^A-Za-z0-9._-]+/g, '-')}-${shape === 'tall' ? '9x16' : '16x9'}.mp4`;
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.textContent = `SAVE ${name} (${(blob.size / 1e6).toFixed(1)} MB)`;
    toast([a, document.createTextNode(` Made in ${Math.round((performance.now() - started) / 1000)} s, in this browser.`)]);
    a.click();
    window.towerDebug.film = { size: blob.size, url, seconds: (performance.now() - started) / 1000 };
  } catch (e) {
    toast(e.name === 'AbortError' ? 'Stopped.' : `The video could not be made: ${e.message}`);
  } finally {
    filming = null;
    view.classList.remove('filming');
    $('filmgo').textContent = 'MAKE THE VIDEO';
  }
});

/* ---- working on the page: this browser's copy of a repository sent to the local server (tools/serve.ps1) as
 * fixtures/<owner>/<name>/cache.json, so it can be looked at elsewhere without asking GitHub. only on this machine ---- */
const LOCAL = /^(localhost|127.0.0.1)$/.test(location.hostname);
let dumpRepo = null;
$('dump').addEventListener('click', async () => {
  if (!dumpRepo) {
    return;
  }
  const cache = await openCache();
  const path = `/repos/${dumpRepo.owner}/${dumpRepo.name}`;
  const rows = (await cache.all('')).filter(([k]) => k.includes(path) || k.toLowerCase().endsWith(`${dumpRepo.owner}/${dumpRepo.name}`.toLowerCase()));
  const res = await fetch(`/fixtures/${dumpRepo.owner}/${dumpRepo.name}/cache.json`, { method: 'POST', body: JSON.stringify(rows) });
  $('dump').textContent = res.ok ? `SENT: ${rows.length} ANSWERS` : `NOT SENT: ${res.status}`;
});

/* ---- the token form ---- */
function tokenShown() {
  const has = Boolean(readToken());
  $('tokenset').hidden = !has;
  $('asktoken').hidden = has;
}
$('tokenform').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const value = $('token').value.trim();
  $('token').value = '';
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(value)) {
    $('tokenwords').textContent = 'That does not look like a GitHub token. A fine-grained one starts with github_pat_.';
    return;
  }
  keepToken(value, $('remember').checked);
  $('tokenwords').textContent = '';
  tokenShown();
  askOpen(false);
  const r = new URLSearchParams(location.search).get('repo');
  if (r) {
    open(r, { push: false });
  }
});
$('forget').addEventListener('click', () => {
  keepToken('', false);
  tokenShown();
});
tokenShown();

/* ---- the first picture ---- */
const first = params.get('repo');
if (first) {
  open(first, { push: false });
} else {
  const own = await openFile('history.txt').catch(() => false);
  if (own) {
    $('go').hidden = false;
  } else {
    $('hello').hidden = false;           // the first visit: one thing to do
    $('hellorepo').focus();
  }
}
