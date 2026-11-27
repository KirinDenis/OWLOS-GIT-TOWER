/* the page: a repository's link in, its tower out. the link goes into the page's own address (?repo=owner/name), so a
 * picture is shared as a link. no repository named: the history.txt beside the page, when there is one (a fork that
 * runs history.sh in its own Actions has it), else the page asks for a link */

import { parseRepo, repoKey } from './data/repo.js';
import { githubSource } from './data/github.js';
import { openCache, memoryCache } from './data/cache.js';
import { startLoading } from './data/load.js';
import { topUp } from './data/topup.js';
import { parseHistoryText, toHistoryText, drawn } from './data/history.js';
import { createTower } from './tower.js';
import { createSound } from './sound.js';
import { makeFilm, canFilm } from './video.js';
import { heat, HEAT_MAX, WAITING } from './parts.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TOKEN_KEY = 'owlos-git-tower-token';
const params = new URLSearchParams(location.search);
/* the page in a frame on another site (?embed=1): no field for another repository, a link to the whole page, the
 * wheel left to the page round it unless the tower was clicked or ctrl is held, and the look from the address */
const EMBED = params.get('embed') === '1';
if (EMBED) {
  document.body.classList.add('embed');
}
/* where the page lives for others: on this machine, the published page */
const pageBase = () => {
  const local = /^(localhost|127.0.0.1|[::1])$/.test(location.hostname) || location.protocol === 'file:';
  return local ? 'https://kirindenis.github.io/OWLOS-GIT-TOWER/' : `${location.origin}${location.pathname}`;
};
/* a look carried in the address (?look=): the settings as JSON in base64url */
const b64url = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (code) => new TextDecoder().decode(Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));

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
/* the sounds while the tower plays, on unless turned off; kept in this browser */
const sound = createSound();
/* browsers let a page sound only after a click or a key, and people do not guess it: until then the button asks */
function soundShown() {
  const asking = sound.on && !sound.awake;
  $('sound').textContent = asking ? 'CLICK FOR SOUND' : sound.on ? 'SOUND ON' : 'SOUND OFF';
  $('sound').classList.toggle('asking', asking);
  $('sound').setAttribute('aria-pressed', String(sound.on));
}
soundShown();
sound.onWake(soundShown);
// the press itself wakes the audio, and the label grows shorter under the pointer, so the click may land beside
// the button: a press on CLICK FOR SOUND does its work at once, the press and not the click
let soundAsked = false;
let soundDone = false;
function soundAsk() {
  sound.set(true);
  if (tower) {
    tower.playOn();                                    // something to hear at once, from the start if it had ended
  }
  soundShown();
}
$('sound').addEventListener('pointerdown', () => {
  soundAsked = $('sound').classList.contains('asking');
  soundDone = soundAsked;
  if (soundAsked) {
    soundAsk();
  }
});
$('sound').addEventListener('keydown', () => {
  soundAsked = $('sound').classList.contains('asking');
  soundDone = false;
});
$('sound').addEventListener('click', () => {
  if (soundDone) {
    soundDone = false;
  } else if (soundAsked) {
    soundAsk();
  } else {
    sound.set(!sound.on);
  }
  soundAsked = false;
  soundShown();
});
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

let tower = null;
let model = null;
let loading = null;
let lastDraw = 0;
let drawTimer = 0;
let versionShown = -1;
let partsShown = [];
let focusNow = { v: -1, part: -1, moved: false };

/* how the tower is drawn: every setting in one object, kept in this browser, saved and loaded as a file so a look can
 * be kept or passed on. a file's values are checked one by one: what is not known or not of the right kind is left
 * as it was, so an old or hand-made file does no harm */
const OPT_KEY = 'owlos-git-tower-options';
const FIRST = Object.freeze({ width: 'birth', skin: true, hint: true, caption: true, glow: 1, glowFrom: 0.38, dim: 0.36, turn: 1,
  background: '#03081a', beam: true, sparks: true, names: true, labels: true, spine: 'heat', partColours: {}, contrast: false,
  grow: 'version', atEnd: 'all', filmLight: 'all' });
const FILE_KIND = 'owlos-git-tower-settings';
function cleanOpts(o) {
  const out = {};
  if (!o || typeof o !== 'object') {
    return out;
  }
  for (const [k, v] of Object.entries(FIRST)) {
    if (!(k in o)) {
      continue;
    }
    if (typeof v === 'boolean' && typeof o[k] === 'boolean') {
      out[k] = o[k];
    } else if (typeof v === 'number' && typeof o[k] === 'number' && Number.isFinite(o[k])) {
      out[k] = o[k];
    } else if (k === 'width' && (o[k] === 'birth' || o[k] === 'even')) {
      out[k] = o[k];
    } else if (k === 'spine' && (o[k] === 'heat' || o[k] === 'who')) {
      out[k] = o[k];
    } else if ((k === 'grow' || k === 'atEnd' || k === 'filmLight') && (o[k] === 'version' || o[k] === 'all')) {
      out[k] = o[k];
    } else if (k === 'background' && typeof o[k] === 'string' && /^#[0-9a-f]{6}$/i.test(o[k])) {
      out[k] = o[k];
    } else if (k === 'partColours' && o[k] && typeof o[k] === 'object') {
      out[k] = Object.fromEntries(Object.entries(o[k]).filter(([n, c]) => typeof n === 'string' && n.length < 200 &&
        typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)).slice(0, 64));
    }
  }
  return out;
}
let opts = { ...FIRST, partColours: {} };
const lookInAddress = params.get('look');
try {
  if (lookInAddress) {
    opts = { ...opts, ...cleanOpts(JSON.parse(unb64url(lookInAddress))) };
  } else {
    opts = { ...opts, ...cleanOpts(JSON.parse(localStorage.getItem(OPT_KEY) || '{}')) };
  }
} catch {
  // nothing kept or not readable: the first look
}
const towerOpts = () => {
  const { hint, caption, filmLight, ...rest } = opts;
  return { ...rest, calmWheel: EMBED };
};
function optsShown() {
  for (const r of document.querySelectorAll('input[name="width"]')) {
    r.checked = r.value === opts.width;
  }
  for (const name of ['spine', 'grow', 'atEnd', 'filmLight']) {
    for (const r of document.querySelectorAll(`input[name="${name}"]`)) {
      r.checked = r.value === opts[name];
    }
  }
  $('skin').checked = opts.skin;
  $('skin').disabled = opts.width !== 'birth';
  $('hintline').checked = opts.hint;
  for (const el of document.querySelectorAll('[data-opt]')) {
    const v = opts[el.dataset.opt];
    if (el.type === 'checkbox') {
      el.checked = Boolean(v);
    } else {
      el.value = String(v);
    }
    const out = el.parentElement.querySelector('output');
    if (out) {
      out.textContent = Number(v).toFixed(2).replace(/\.?0+$/, '') || '0';
    }
  }
  document.body.classList.toggle('nohint', !opts.hint);
  document.body.classList.toggle('nocaption', !opts.caption);
  partColours();
}
function optsKept() {
  if (lookInAddress) {
    return;                                            // a look from the address is that page's, not this browser's
  }
  try {
    localStorage.setItem(OPT_KEY, JSON.stringify(opts));
  } catch {
    // not kept: it holds for this visit
  }
}
function optsApply() {
  optsKept();
  optsShown();
  if (tower) {
    tower.options(towerOpts());
  }
}
function optsChanged() {
  opts.width = document.querySelector('input[name="width"]:checked').value;
  for (const name of ['spine', 'grow', 'atEnd', 'filmLight']) {
    opts[name] = document.querySelector(`input[name="${name}"]:checked`)?.value || opts[name];
  }
  opts.skin = $('skin').checked;
  opts.hint = $('hintline').checked;
  for (const el of document.querySelectorAll('[data-opt]')) {
    const k = el.dataset.opt;
    opts[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  }
  optsApply();
}
for (const el of document.querySelectorAll('input[name="width"], input[name="spine"], input[name="grow"], input[name="atEnd"], input[name="filmLight"], #skin, #hintline, [data-opt]')) {
  el.addEventListener(el.type === 'range' || el.type === 'color' ? 'input' : 'change', optsChanged);
}
/* the parts' colours: one a part of the repository shown, kept by its name, so a look made for one repository
 * colours another's parts of the same names */
function partColours() {
  const box = $('partcolours');
  const here = partsShown.filter((p) => p.here);
  if (!here.length) {
    box.innerHTML = '<span>Show a repository first.</span>';
    return;
  }
  box.innerHTML = here.map((p) => `<span>${esc(p.name)}</span><input type="color" value="${esc(opts.partColours[p.name] || p.own || p.colour)}" data-part-name="${esc(p.name)}" aria-label="${esc(p.name)}'s colour">`).join('');
}
$('partcolours').addEventListener('change', (ev) => {
  const el = ev.target.closest('input[data-part-name]');
  if (el) {
    opts.partColours = { ...opts.partColours, [el.dataset.partName]: el.value };
    optsApply();
  }
});
$('partdefault').addEventListener('click', () => {
  opts.partColours = {};
  optsApply();
});
/* the settings as a file */
$('optsave').addEventListener('click', () => {
  const blob = new Blob([`${JSON.stringify({ kind: FILE_KIND, version: 1, settings: opts }, null, 2)}\n`], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'owlos-git-tower-settings.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  $('optwords').textContent = 'Saved as owlos-git-tower-settings.json.';
});
$('optload').addEventListener('click', () => {
  $('optfile').click();
});
$('optfile').addEventListener('change', async () => {
  const file = $('optfile').files[0];
  $('optfile').value = '';
  if (!file) {
    return;
  }
  try {
    if (file.size > 100000) {
      throw new Error('too big for a settings file');
    }
    const got = JSON.parse(await file.text());
    const read = cleanOpts(got && got.kind === FILE_KIND ? got.settings : got);
    if (!Object.keys(read).length) {
      throw new Error('no settings of this page in it');
    }
    opts = { ...FIRST, partColours: {}, ...read };
    optsApply();
    $('optwords').textContent = `Loaded from ${file.name}: ${Object.keys(read).length} settings.`;
  } catch (e) {
    $('optwords').textContent = `Not loaded: ${e.message}.`;
  }
});
$('optreset').addEventListener('click', () => {
  opts = { ...FIRST, partColours: {} };
  optsApply();
  $('optwords').textContent = 'Back to the first look.';
});

/* the people: a button each, a click lights their commits alone */
let peopleShown = [];
function menuPeople() {
  const who = tower ? tower.who : '';
  $('people').innerHTML = peopleShown.length ? peopleShown.map((p) => `<button type="button" data-who="${esc(p.who)}" aria-pressed="${p.who === who}">` +
    `<i style="background:${p.colour}"></i><span>${esc(p.who)}</span><small>${p.n} ${p.n === 1 ? 'commit' : 'commits'}</small></button>`).join('')
    : '<span>Show a repository first.</span>';
}
$('people').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-who]');
  if (b && tower) {
    tower.setWho(tower.who === b.dataset.who ? '' : b.dataset.who);
    menuPeople();
  }
});
optsShown();
menuPeople();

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
  const linked = /^[0-9a-f]{7,64}$/i.test(c.sha || '');       // a history.txt from before H lines has no hashes
  const n = c.files.length;
  const what = c.detail === 'full' ? `${n} ${n === 1 ? 'file' : 'files'}` : c.coarse ? `${n} files, with the commits around it` : 'its files still coming';
  const op = { A: 'new', D: 'out', M: '', R: 'moved' };
  const rows = c.files.slice(0, FILES_SHOWN).map((f) => {
    const name = esc(f.path);
    const path = f.op === 'D' || !linked ? `<span class="path" title="${name}">${name}</span>`
      : `<a href="${esc(web)}/blob/${esc(c.sha)}/${f.path.split('/').map(encodeURIComponent).join('/')}" rel="noopener" target="_blank" title="${name}">${name}</a>`;
    const lines = f.add || f.del ? `+${f.add} &minus;${f.del}` : '';
    return `<li><i style="background:${f.colour}"></i>${path}<small>${[op[f.op] || '', lines].filter(Boolean).join(' ')}</small></li>`;
  }).join('');
  box.innerHTML = `<p class="menuhead"><span class="heat" style="background:${c.heat}"></span>Commit ${linked ? esc(c.sha.slice(0, 7)) : ''} &middot; ${esc(what)}</p>` +
    `<div class="when">${esc(date)} &middot; ${esc(c.who)}</div><div class="words">${esc(c.subject)}</div>` +
    (linked ? `<a class="go" href="${esc(web)}/commit/${esc(c.sha)}" rel="noopener" target="_blank">OPEN THIS COMMIT ON GITHUB</a>` : '') +
    (rows ? `<ul>${rows}</ul>` : '') + (n > FILES_SHOWN ? `<div class="more">and ${n - FILES_SHOWN} more on GitHub</div>` : '');
  box.hidden = false;
}

const VIEW_KEY = 'owlos-git-tower-view';
let wheelToast = 0;
function makeTower() {
  if (tower) {
    return tower;
  }
  $('towerview').classList.add('loading');
  tower = createTower($('towerview'), {
    onBeat: (b) => {
      sound.beat(b);
    },
    onVersion: (vi) => {
      versionShown = vi;
      menuVersions();
    },
    onFocus: (f) => {
      focusNow = f;
      menuVersions();
      menuParts();
      menuPeople();
    },
    onParts: (parts) => {
      partsShown = parts;
      menuParts();
      partColours();
    },
    onPeople: (list) => {
      peopleShown = list;
      menuPeople();
    },
    onCommit: (c) => {
      showCommit(c);
    },
    onWheelLeft: () => {
      toast('Ctrl and the wheel to come closer, or click the tower first.');
      clearTimeout(wheelToast);
      wheelToast = setTimeout(() => toast(null), 2200);
    },
    onView: (mode) => {
      if (EMBED) {
        return;
      }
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
  tower.options(towerOpts());
  let kept = null;
  try {
    kept = localStorage.getItem(VIEW_KEY);
  } catch {
    kept = null;
  }
  const asked = params.get('view');
  if (asked && /^(side|along|slice|follow)$/.test(asked)) {   // the view the frame's maker chose
    tower.view(asked);
  } else if (kept && kept !== 'side' && !EMBED) {      // the way of looking someone chose last time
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
  $('showall').hidden = !(focusNow.v >= 0 || focusNow.part >= 0 || focusNow.who || focusNow.moved);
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
  $('showall').hidden = !(focusNow.v >= 0 || focusNow.part >= 0 || focusNow.who || focusNow.moved);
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
  // a token kept in this browser and refused (expired, or deleted on GitHub): the page stood at a red line with no
  // way on [the maintainer, after a reload]. it is forgotten, the tower goes on without one, and the words say where
  // a new one goes. once only: without a token there is nothing more to refuse
  if (st.error && st.error.kind === 'token' && readToken()) {
    keepToken('', false);
    tokenShown();
    toast('GitHub did not take the token kept in this browser: it may have expired or been deleted on GitHub. It is ' +
      'forgotten, and the tower goes on without one. A new one: FASTER WITH A TOKEN at the top, or SETTINGS.');
    const r = new URLSearchParams(location.search).get('repo');
    if (r) {
      open(r, { push: false });
    }
    return;
  }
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
  const count = model && model.commits.length ? `${model.partial ? 'the newest ' : ''}<b>${model.commits.length}</b> commits` : '';
  const doing = st.error ? `<span class="bad">${esc(st.error.words)}</span>`
    : st.held && !st.finished ? 'reading GitHub is stopped'
      : st.waiting ? `the hour's requests are used up, it goes on at <b>${clockOf(st.waiting)}</b>`
        : !st.finished ? esc(st.words) : 'all of it here';
  $('status').innerHTML = [count, doing].filter(Boolean).join(' &middot; ');
  // more requests needed than GitHub gives without a key: a token, or wait. never opened by itself: people who came
  // from a link to look read a card asking for a token as the page not working ("wants me to donate tokens or
  // something" [a visitor, 2026-11-26]). a chip on the bar offers it, and the tower says what it waits for
  const tight = !st.finished && !st.error && b.limit && b.limit <= 60;
  tellReading(st);
  $('askwhy').innerHTML = st.waiting ? `The hour's requests are used up; it goes on by itself at <b>${clockOf(st.waiting)}</b>.`
    : 'GitHub answers a page without a key 60 times an hour, and a repository this big needs more.';
  $('askchip').hidden = !(tight || st.waiting) || !$('ask').hidden;
  $('save').hidden = !(model && model.commits.length);
  $('hold').hidden = Boolean(st.finished || st.error);
  $('hold').textContent = st.held ? 'GO ON READING GITHUB' : 'STOP READING GITHUB';
}

/* over the tower, while its first picture is coming: what it is reading, or what it waits for, in a few plain words.
 * the line on the bar was too small to see, and visitors took the bare tower for the whole of it ("just a plain
 * cylinder ... no indication" [visitors, 2026-11-26]). gone once each version's changes are in */
const FIRST_PASSES = ['repo', 'commits', 'tree', 'tags', 'coarse'];
function tellReading(st) {
  const box = $('reading');
  const first = !st.finished && !st.error && FIRST_PASSES.includes(st.phase);
  if (!first || st.held) {
    box.hidden = true;
    $('wait').hidden = true;
    return;
  }
  const step = st.phase === 'coarse' && st.coarseTotal ? ` (${Math.min(st.coarseDone + 1, st.coarseTotal)} of ${st.coarseTotal})` : '';
  waitShown(st);
  box.innerHTML = st.waiting
    ? `<b>Waiting for GitHub</b><br>it goes on by itself at <b>${clockOf(st.waiting)}</b>`
    : `<b>Reading the history from GitHub</b><br>${esc(st.words)}${step}${aheadOf(st)}`;
  box.hidden = st.waiting && !$('wait').hidden;
}

/* said before it happens, not after: a history bigger than the hour, and what that means in time. a surprise told
 * in advance is no surprise; the padlock coming out of nowhere was [the maintainer, 2026-11-27] */
function aheadOf(st) {
  const p = st.plan;
  const b = st.budget;
  if (!p || readToken() || !b.limit || b.limit > 60 || b.remaining < 0) {
    return '';
  }
  const all = p.first + p.commits;                     // the first picture, then one request a commit for its files
  if (all <= b.remaining) {
    return '';
  }
  const hours = Math.ceil((all - b.remaining) / b.limit);
  const first = p.first <= b.remaining ? 'comes in a minute' : `comes after <b>${clockOf(b.reset)}</b>`;
  return `<span class="ahead">A big history: about ${p.commits} commits, about ${all} requests to GitHub. Without a token ` +
    `it gives 60 an hour, so the first picture ${first} and all of it in about <b>${hours}</b> ${hours > 1 ? 'hours' : 'hour'}, ` +
    'by itself, while this page is open or on later visits. With a token (the chip at the top), all at once.</span>';
}

/* the hour used up before the first picture: what is happening under the hood, drawn and said plainly, and three
 * ways on. people took the plain words for the page promising and not doing [the maintainer, 2026-11-27]; a card
 * asking for a token alone read as the page wanting something ("wants me to donate tokens or something" [a
 * visitor, 2026-11-26]), so this one explains first and offers waiting first. once put away it stays away for this
 * repository on this visit */
let waitAway = '';
let waitUntil = 0;
/* the lock's countdown: minutes and seconds to the hour's start again, so the wait is a time and not a promise */
setInterval(() => {
  if ($('wait').hidden || !waitUntil) {
    return;
  }
  const left = Math.max(0, Math.round((waitUntil - Date.now()) / 1000));
  $('waitclock').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}, 1000);
function waitShown(st) {
  const key = model ? model.title.toLowerCase() : '';
  const on = Boolean(st && st.waiting) && !readToken() && waitAway !== key && $('ask').hidden;
  if (on && $('wait').hidden) {
    $('waittime').textContent = clockOf(st.waiting);
    waitUntil = st.waiting;
    $('waitclock').textContent = '';
    const others = showcase.filter((x) => x.also !== false && x.repo.toLowerCase() !== key);
    $('waitready').hidden = !others.length;
    $('waitready2').innerHTML = others.map((x) => `<a href="?repo=${esc(x.repo)}">${esc(x.name || x.repo)}</a>`).join('');
    $('waitready2').hidden = true;
    const svg = $('wait').querySelector('svg');
    if (svg && matchMedia('(prefers-reduced-motion: reduce)').matches && svg.pauseAnimations) {
      svg.pauseAnimations();
    }
  }
  $('wait').hidden = !on;
}
function waitAwayNow() {
  waitAway = model ? model.title.toLowerCase() : '';
  $('wait').hidden = true;
  if (lastState) {
    tellReading(lastState);
  }
}
$('waitwait').addEventListener('click', waitAwayNow);
$('waittoken').addEventListener('click', () => {
  waitAwayNow();
  askOpen(true);
  $('token').focus();
});
$('waitready').addEventListener('click', () => {
  $('waitready2').hidden = !$('waitready2').hidden;
});

/* the token or wait card */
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
  askOpen(false);
  $('reading').hidden = true;
  $('wait').hidden = true;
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
    peopleShown = [];
    menuVersions();
    menuParts();
    menuPeople();
    partColours();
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
    url.searchParams.delete('history');                // another repository typed in: the file was the last one's
    params.delete('history');
    history.pushState(null, '', url);
  }
  $('repo').value = `${repo.owner}/${repo.name}`;
  document.title = `${repo.owner}/${repo.name} · OWLOS Git Tower`;
  $('about').innerHTML = `<a href="https://github.com/${esc(repo.owner)}/${esc(repo.name)}" rel="noopener">${esc(repo.owner)}/${esc(repo.name)}</a>`;
  {
    const q = new URLSearchParams({ repo: `${repo.owner}/${repo.name}` });
    if (params.get('history')) {
      try {
        q.set('history', new URL(params.get('history'), location.href).href);   // the whole page is elsewhere
      } catch {
        // not an address: the whole page reads GitHub
      }
    }
    $('openfull').href = `${pageBase()}?${q.toString().replace('%2F', '/')}`;
  }
  alsoShown(repo);
  // a history.txt read in one request: the repository's own (?history=), or this page's copy of a showcase repository
  const stored = params.get('history') ? '' : storedHistory(repo);
  const file = params.get('history') || stored;
  if (file) {
    const m = await historyFrom(file);
    if (m) {
      m.title = `${repo.owner}/${repo.name}`;
      m.web = `https://github.com/${repo.owner}/${repo.name}`;
      m.info = { description: '', closed: false };
      model = m;
      loading = null;
      const from = stored ? 'from this page\'s copy of its history' : 'from the repository\'s own history.txt';
      $('status').innerHTML = `<b>${m.commits.length}</b> commits &middot; ${from}`;
      $('state').innerHTML = `<p><b>${m.commits.length}</b> commits ${from}, read in one request.</p>`;
      $('save').hidden = false;
      $('askchip').hidden = true;
      show(true);
      window.towerDebug = { loading: null, get model() {
        return model;
      }, get tower() {
        return tower;
      }, key: repoKey(repo) };
      toTheTop(repo, m, from);
      return;
    }
    if (!stored) {
      $('status').innerHTML = '<span class="bad">The history.txt given could not be read</span> &middot; reading GitHub instead';
    }
  }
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

/* the page's showcase: a few repositories whose histories the page's own workflow writes beside it (showcase.json),
 * so they open in one request; with no repository named, the first of them */
let showcase = [];
const storedHistory = (repo) => {
  const key = `${repo.owner}/${repo.name}`.toLowerCase();
  return showcase.some((x) => x.repo.toLowerCase() === key) ? `showcase/${key}/history.txt` : '';
};
function alsoShown(repo) {
  const key = `${repo.owner}/${repo.name}`.toLowerCase();
  // "also": false keeps a repository stored (it opens in one request) without offering it beside the others: a
  // repository a post links to, not one of ours
  const others = showcase.filter((x) => x.repo.toLowerCase() !== key && x.also !== false);
  $('also').innerHTML = showcase.length && showcase.some((x) => x.repo.toLowerCase() === key) && others.length
    ? `ALSO ${others.map((x) => `<a href="?repo=${esc(x.repo)}">${esc(x.name || x.repo)}</a>`).join(' ')}` : '';
  $('also').hidden = !$('also').innerHTML;
}

/* to the top: what came after the history.txt, asked of GitHub (two requests, none within the hour, one a new commit,
 * once), so a copy written days ago still ends at today. new commits play on top as they come */
async function toTheTop(repo, m, from) {
  if (params.get('fixture') || params.get('nonew')) {
    return;
  }
  const head = () => `<b>${m.commits.length}</b> commits &middot; ${from}`;
  $('status').innerHTML = `${head()} &middot; looking on GitHub for newer ones`;
  try {
    const source = githubSource({ owner: repo.owner, name: repo.name, token: readToken(), cache: await openCache() });
    const r = await topUp(source, m, {
      onStep: (mm, n, of) => {
        if (model === m) {
          $('status').innerHTML = `${head()} &middot; new from GitHub: ${n} of ${of}`;
          show();
        }
      },
    });
    if (model !== m) {
      return;                                          // another repository was opened meanwhile
    }
    if (r.info && r.info.description) {
      $('about').innerHTML = `<a href="${esc(m.web)}" rel="noopener">${esc(m.title)}</a><br><span>${esc(r.info.description)}</span>`;
    }
    $('status').innerHTML = r.n ? `${head()} &middot; <b>${r.n}</b> new from GitHub` : `${head()} &middot; nothing newer on GitHub`;
    $('state').innerHTML = `<p>${$('status').innerHTML}.</p>`;
    show(true);
  } catch (e) {
    if (model === m) {
      $('status').innerHTML = `${head()} &middot; GitHub not asked for newer ones now${e.kind === 'limit' ? ': the hour\'s requests are used up' : ''}`;
    }
  }
}

/* a history.txt from an address: https only (or this page's own server), a few MB at most, two commits or more */
async function historyFrom(address) {
  let url;
  try {
    url = new URL(address, location.href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.origin !== location.origin) {
    return null;
  }
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      return null;
    }
    const text = await res.text();
    if (text.length > 200e6) {                         // rust-lang/rust is 163 million: 1.3 GB in the tab [measured]
      return null;
    }
    const m = parseHistoryText(text);
    return m.commits.length >= 2 ? m : null;
  } catch {
    return null;                                       // not reachable, or the server does not let other pages read it
  }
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
      light: opts.filmLight,
      signal: filming.signal,
      sound,                                           // the film has the tower's sound, unless it is turned off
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

/* ---- the tower on another site: the frame's code; and for a README, which takes no frames, a picture that links ---- */
function embedCode() {
  if (!model || !model.title.includes('/')) {
    $('embedcode').value = 'Show a repository first.';
    return;
  }
  const q = new URLSearchParams({ repo: model.title, embed: '1' });
  const file = $('embedhistory').value.trim();
  if (file) {
    q.set('history', file);
  }
  if (tower && tower.mode && tower.mode !== 'side') {
    q.set('view', tower.mode);
  }
  if ($('embedlook').checked) {
    const changed = Object.fromEntries(Object.entries(opts).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(FIRST[k])));
    if (Object.keys(changed).length) {
      q.set('look', b64url(JSON.stringify(changed)));
    }
  }
  const src = `${pageBase()}?${q.toString().replace('%2F', '/')}`;
  $('embedcode').value = `<iframe src="${src}" title="${model.title} as a tower of time" width="100%" height="560" style="border: 0; border-radius: 8px" allow="fullscreen" loading="lazy"></iframe>`;
}
for (const id of ['embedhistory', 'embedlook']) {
  $(id).addEventListener('input', embedCode);
  $(id).addEventListener('change', embedCode);
}
$('settings').addEventListener('toggle', (ev) => {
  if (ev.target.id === 'embedpart' && ev.target.open) {
    if (model && !$('embedhistory').value) {
      $('embedhistory').placeholder = `https://raw.githubusercontent.com/${model.title}/tower-history/history.txt`;
    }
    embedCode();
  }
}, true);
$('embedcopy').addEventListener('click', async () => {
  embedCode();
  try {
    await navigator.clipboard.writeText($('embedcode').value);
    $('embedwords').textContent = 'Copied.';
  } catch {
    $('embedcode').select();
    $('embedwords').textContent = 'Selected: copy it with ctrl and C.';
  }
});
$('shot').addEventListener('click', () => {
  if (!tower || !model) {
    return;
  }
  tower.draw();                                        // the picture read in the same moment it is drawn
  tower.canvas.toBlob((blob) => {
    if (!blob) {
      return;
    }
    const name = `${model.title.replace(/[^A-Za-z0-9._-]+/g, '-')}-tower.png`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $('shotcode').value = `[![${model.title} as a tower of time](${name})](${pageBase()}?repo=${model.title})`;
    $('shotcode').hidden = false;
  }, 'image/png');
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
showcase = await fetch('showcase.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : []), () => [])
  .then((list) => (Array.isArray(list) ? list.filter((x) => x && typeof x.repo === 'string' && parseRepo(x.repo)) : []), () => []);
const first = params.get('repo');
if (first) {
  open(first, { push: false });
} else if (showcase.length && (await historyFrom(storedHistory(parseRepo(showcase[0].repo))))) {
  open(showcase[0].repo, { push: false });            // no repository named: the first of the showcase
} else {
  const own = await openFile('history.txt').catch(() => false);
  if (own) {
    $('go').hidden = false;
  } else {
    $('hello').hidden = false;           // the first visit: one thing to do
    $('hellorepo').focus();
  }
}
