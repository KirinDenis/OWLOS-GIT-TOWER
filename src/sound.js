/* the tower's sound while it plays: space, not a piano. a soft pad of slow detuned voices under a breathing filter,
 * moving to the next chord at each new version; each step's commits a spark, a note of that chord that rises with
 * the tower and fades into a long echo; glass for a new floor, a low soft fall for files taken out, a deep bell when
 * the tower is grown. everything goes through one hall made here (a convolver on decaying noise), so the sounds hang
 * in the same space. the recorded ones are Kenney's Impact Sounds (CC0, sounds/License.txt); the rest is made here.
 *
 * one engine makes it all on any audio context at a given time: live, on the page's own context as the commits come;
 * and for the video, on an OfflineAudioContext, from the beats written down while its frames were made, so the film
 * has the same sound, on the frame. Web Audio: nothing live before the person's first click or key, as browsers ask;
 * a page not seen stays quiet */

const KEY = 'owlos-tower-sound';
const SOUNDS = {
  glass: ['impactGlass_light_000', 'impactGlass_light_001', 'impactGlass_light_002', 'impactGlass_light_003', 'impactGlass_light_004'],
  gone: ['impactSoft_medium_000', 'impactSoft_medium_001', 'impactSoft_medium_002'],
  bell: ['impactBell_heavy_000', 'impactBell_heavy_001'],
};
const GAP = { spark: 0.12, glass: 0.4, gone: 0.3, bell: 2 };   // the least time between two of a kind, in seconds
const ROOT = 110;                                      // A2, the pad's lowest note, in hertz
/* the chords, a version each in turn: semitones from A, the root first. A minor, F, C, G: the turn of many films */
const CHORDS = [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]];
const HALL_S = 4.5;                                    // the echo's length
const QUIET_S = 4;                                     // no commit for this long (a pause, the end): the pad fades out
const PEAK = 0.42;                                     // the film's sound brought to this peak: half of full, a background

const hz = (semis) => ROOT * 2 ** (semis / 12);

/* the recorded sounds, decoded on a context (a decoded buffer plays on any context) */
async function loadOn(ac, base) {
  const out = {};
  for (const [name, files] of Object.entries(SOUNDS)) {
    const list = await Promise.all(files.map(async (f) => {
      try {
        const res = await fetch(`${base}${f}.ogg`);
        if (!res.ok) {
          return null;
        }
        return await ac.decodeAudioData(await res.arrayBuffer());
      } catch (e) {
        return null;                                   // that one left out; the others still play
      }
    }));
    out[name] = list.filter(Boolean);
  }
  return out;
}

/* the sound on one context: the hall, the pad, and what each beat brings, each at the time it is given */
function engine(ac) {
  let buffers = null;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3;
  const master = ac.createGain();
  master.gain.value = 0.75;                            // a quarter of the first loudness: a background, heard as
                                                       // space and not as notes, halved twice by ear [the maintainer].
                                                       // the film brings its own to PEAK, whatever this is
  master.connect(comp);
  comp.connect(ac.destination);
  const dry = ac.createGain();
  dry.gain.value = 0.55;
  dry.connect(master);
  const wet = ac.createGain();
  const room = ac.createConvolver();
  room.buffer = hall();
  wet.connect(room);
  const back = ac.createGain();
  back.gain.value = 0.9;
  room.connect(back);
  back.connect(master);
  let pad = null;
  let chordAt = null;
  let lastBeat = -Infinity;
  const last = {};

  /* the hall: two channels of noise falling away, darker as it falls */
  function hall() {
    const n = Math.floor(ac.sampleRate * HALL_S);
    const b = ac.createBuffer(2, n, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / ac.sampleRate;
        low += (Math.random() * 2 - 1 - low) * Math.max(0.04, 0.6 * Math.exp(-t * 0.9));   // the highs go first
        d[i] = low * Math.exp(-t * 1.5);
      }
    }
    return b;
  }

  function spaced(kind, t) {
    if (last[kind] !== undefined && t - last[kind] < GAP[kind]) {
      return false;
    }
    last[kind] = t;
    return true;
  }

  /* a sound to the room: mostly echo (send near 1) or mostly near (send low) */
  function route(node, send, pan = 0) {
    let n = node;
    if (ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      p.pan.value = pan;
      n.connect(p);
      n = p;
    }
    n.connect(dry);
    const s = ac.createGain();
    s.gain.value = send;
    n.connect(s);
    s.connect(wet);
  }

  function sample(kind, t, gain, rate, send) {
    const list = buffers && buffers[kind];
    if (!list || !list.length || !spaced(kind, t)) {
      return;
    }
    const src = ac.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const g = ac.createGain();
    g.gain.value = gain;
    src.connect(g);
    route(g, send, Math.random() * 0.8 - 0.4);
    src.start(t);
  }

  /* the pad: two slightly apart saws for each note of the chord, under one low filter that breathes slowly */
  const padNote = (chord, k) => hz(chord[k] - (k === 0 ? 12 : 0));
  function padUp(chord, t) {
    if (!pad) {
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.8;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.06;
      const depth = ac.createGain();
      depth.gain.value = 380;
      lfo.connect(depth);
      depth.connect(filter.frequency);
      const level = ac.createGain();
      level.gain.value = 0;
      filter.connect(level);
      route(level, 0.8);
      const voices = [];
      for (let k = 0; k < 4; k++) {
        for (const cents of [-7, 7]) {
          const o = ac.createOscillator();
          o.type = 'sawtooth';
          o.detune.value = cents;
          o.frequency.value = padNote(chord, k);
          const g = ac.createGain();
          g.gain.value = k === 0 ? 0.16 : 0.1;
          o.connect(g);
          g.connect(filter);
          o.start(t);
          voices.push({ o, k });
        }
      }
      lfo.start(t);
      pad = { level, voices, on: false };
    }
    for (const v of pad.voices) {
      v.o.frequency.setTargetAtTime(padNote(chord, v.k), t, 0.5);   // a slow glide to the new chord
    }
    if (!pad.on) {
      pad.on = true;
      pad.level.gain.cancelScheduledValues(t);
      pad.level.gain.setTargetAtTime(0.11, t, 1.2);
    }
  }

  function padDown(t, slow) {
    if (!pad || !pad.on) {
      return;
    }
    pad.on = false;
    pad.level.gain.cancelScheduledValues(t);
    pad.level.gain.setTargetAtTime(0, t, slow);
  }

  /* a spark: a note of the chord, higher as the tower grows, a quick touch and a long fall into the echo */
  function spark(chord, h, files, t) {
    if (!spaced('spark', t)) {
      return;
    }
    const octave = 12 + 12 * Math.round(Math.max(0, Math.min(1, h)) * 2);
    const note = chord[Math.floor(Math.random() * chord.length)] + octave;
    const loud = 0.05 + 0.07 * Math.min(1, Math.log2(1 + files) / 6);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    for (const [type, mul, amp] of [['sine', 1, 1], ['sine', 2.003, 0.3], ['triangle', 3.01, 0.08]]) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = hz(note) * mul;
      const a = ac.createGain();
      a.gain.value = amp;
      o.connect(a);
      a.connect(g);
      o.start(t);
      o.stop(t + 1.7);
    }
    route(g, 0.9, Math.random() * 1.2 - 0.6);
  }

  const e = {
    /* the recorded sounds, once decoded; until then the made ones play alone */
    use(b) {
      buffers = b;
    },
    /* no commit for a while by the time t: the pad fades from when the last one came */
    quiet(t) {
      if (pad && pad.on && t - lastBeat > QUIET_S) {
        padDown(Math.max(lastBeat + QUIET_S, t - 0.01), 1.5);
      }
    },
    beat(b, t) {
      e.quiet(t);
      lastBeat = t;
      if (b.end) {
        sample('bell', t, 0.5, 0.5, 1);                // an octave down: deep, and long in the hall
        padDown(t, 3);
        return;
      }
      const chord = CHORDS[Math.max(0, b.v || 0) % CHORDS.length];
      if (b.v !== chordAt || !pad || !pad.on) {
        chordAt = b.v;
        padUp(chord, t);
      }
      if (b.floor) {
        sample('glass', t, 0.35, 0.75, 1);
      }
      if (b.gone) {
        sample('gone', t, 0.3, 0.6, 0.8);
      }
      spark(chord, b.h, b.files, t);
    },
    stop(t) {
      padDown(t, 0.2);
    },
  };
  return e;
}

/* the film's sound: the beats written down while its frames were made, played on an OfflineAudioContext as long as
 * the film, the last half second faded so it does not end on a click. gives an AudioBuffer */
export async function renderBeats(beats, seconds, { base = 'sounds/', rate = 48000 } = {}) {
  const ac = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const e = engine(ac);
  e.use(await loadOn(ac, base));
  for (const { b, t } of beats) {
    if (t >= 0 && t < seconds) {
      e.beat(b, t);
    }
  }
  e.quiet(seconds);
  const out = await ac.startRendering();
  // brought to one peak: a film is heard beside other films, and a dense history went past 1 (a click in AAC) while
  // a sparse one stayed near 0.2 [measured]. at most four times louder, so a near silence is not made a hiss
  let peak = 0;
  for (let ch = 0; ch < out.numberOfChannels; ch++) {
    const d = out.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      peak = Math.max(peak, Math.abs(d[i]));
    }
  }
  const k = peak > 0 ? Math.min(4, PEAK / peak) : 1;
  const fade = Math.min(out.length, Math.round(rate * 0.5));
  for (let ch = 0; ch < out.numberOfChannels; ch++) {
    const d = out.getChannelData(ch);
    for (let i = 0; i < d.length; i++) {
      d[i] *= k;
    }
    for (let i = 0; i < fade; i++) {
      d[out.length - 1 - i] *= i / fade;
    }
  }
  return out;
}

export function createSound(base = 'sounds/') {
  let on = read();
  let ctx = null;
  let live = null;
  let woke = () => {};
  let writing = null;                                  // while a film is made: { clock, beats }, nothing heard

  function read() {
    try {
      return localStorage.getItem(KEY) !== 'off';
    } catch (e) {
      return true;
    }
  }

  function wake() {
    if (!on) {
      return;
    }
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) {
        return;
      }
      ctx = new Ctx();
      live = engine(ctx);
      loadOn(ctx, base).then((b) => live.use(b));
    }
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => woke());
    } else {
      woke();
    }
  }
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);

  const audible = () => on && ctx && ctx.state === 'running' && !document.hidden;

  /* the pad fades when no commit has come for a while: a pause, or the end */
  setInterval(() => {
    if (live && ctx) {
      live.quiet(ctx.currentTime);
    }
  }, 1000);

  return {
    get on() {
      return on;
    },
    /* the browser lets it play: false until the person's first click or key */
    get awake() {
      return Boolean(ctx) && ctx.state === 'running';
    },
    /* told when the audio wakes */
    onWake(fn) {
      woke = fn;
    },
    set(v) {
      on = Boolean(v);
      try {
        localStorage.setItem(KEY, on ? 'on' : 'off');
      } catch (e) {
        /* not kept: the choice holds for this visit */
      }
      if (on) {
        wake();
      } else if (ctx) {
        live.stop(ctx.currentTime);
        ctx.suspend();
      }
    },
    /* a film is being made: its beats are written down at the film's own time (clock() in seconds), not heard */
    write(clock) {
      writing = { clock, beats: [] };
      if (live && ctx) {
        live.stop(ctx.currentTime);
      }
    },
    /* the film's frames are done: its sound as long as the film, or null with the sound turned off */
    async written(seconds) {
      const w = writing;
      writing = null;
      if (!w || !on || typeof OfflineAudioContext === 'undefined') {
        return null;
      }
      return renderBeats(w.beats, seconds, { base });
    },
    /* the film stopped half way: nothing written is kept */
    unwrite() {
      writing = null;
    },
    /* what came in one step of the play: { n commits, files, gone, floor, v, h } or { end: true } */
    beat(b) {
      if (writing) {
        writing.beats.push({ b, t: writing.clock() });
        return;
      }
      if (!audible() || !live) {
        return;
      }
      live.beat(b, ctx.currentTime);
    },
  };
}
