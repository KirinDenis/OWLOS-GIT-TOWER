/* the tower as a video, made in the browser and handed to the person as a file. nothing is uploaded.
 *
 * time is stepped by hand, a frame at a time, so a slow machine makes the same film, only slower, and no frame is
 * dropped. each frame is drawn twice as big and made smaller (smooth edges, fine threads), and is the mean of a few
 * moments inside its own time (real motion blur: the tower turns and the sparks run, and a stepped picture would
 * stutter). the frames go to WebCodecs' H.264 encoder and into an MP4 (vendor/mp4-muxer.mjs, MIT).
 *
 * the film: its first frame is the finished tower (the networks take the first frame as the picture of the video),
 * then the tower is taken back to its first commit and grows, and it ends held two seconds on the repository's name
 * and the page's address. a tall film for phones is laid out for its own shape, not cut from the wide one.
 *
 * its sound: the tower's beats are written down at the film's own time while the frames are made, then played on an
 * OfflineAudioContext as long as the film (sound.js), encoded with WebCodecs' AudioEncoder (AAC, else Opus) and put
 * in the same MP4. the sound is then on the frame, however slowly the frames were made */

import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';

export const SHAPES = {
  wide: { w: 1920, h: 1080, name: '16:9' },
  tall: { w: 1080, h: 1920, name: '9:16' },
};
const FPS = 30;
const AHEAD = 12;                                      // frames given to the encoder and not back yet, at most
const SUB = 4;                                         // moments a frame is the mean of
const SCALE = 2;                                       // drawn this much bigger, then made smaller
const FIRST_S = 1.2;                                   // the finished picture, before it grows
const END_S = 2;                                       // held on the name and the address
const BG = '#03081a';
const MONO = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PRIM = '#5ce1ff';
const FOCUS = '#eaf7ff';
const DIM = '#a5c6e2';

/* the stream's description (avcC) made from the SPS and PPS the key frame itself carries. Firefox gives a broken one:
 * its SPS starts with the NAL header twice and differs from the one in the frames, its PPS too, and a film made with
 * it would not play past its first frame in Chrome ("PIPELINE_ERROR_DECODE") [measured, Firefox 160]. the frames are
 * length-prefixed NALs (4 bytes); when the key frame carries no SPS and PPS, the encoder's own description stays */
export function described(chunk, meta) {
  if (chunk.type !== 'key' || !meta || !meta.decoderConfig) {
    return meta;
  }
  const data = new Uint8Array(chunk.byteLength);
  chunk.copyTo(data);
  let sps = null;
  let pps = null;
  for (let p = 0; p + 4 < data.length;) {
    const len = ((data[p] << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]) >>> 0;
    if (len === 0 || p + 4 + len > data.length) {
      return meta;                                   // not length-prefixed NALs: leave it be
    }
    const nal = data.subarray(p + 4, p + 4 + len);
    const type = nal[0] & 31;
    if (type === 7 && !sps) {
      sps = nal;
    } else if (type === 8 && !pps) {
      pps = nal;
    }
    p += 4 + len;
  }
  if (!sps || !pps || sps.length < 4) {
    return meta;
  }
  const high = [100, 110, 122, 244].includes(sps[1]);
  const avcC = new Uint8Array(11 + sps.length + pps.length + (high ? 4 : 0));
  avcC.set([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255]);
  avcC.set(sps, 8);
  let q = 8 + sps.length;
  avcC.set([1, pps.length >> 8, pps.length & 255], q);
  avcC.set(pps, q + 3);
  q += 3 + pps.length;
  if (high) {
    avcC.set([0xfd, 0xf8, 0xf8, 0], q);              // 4:2:0, 8 bits, no SPS extensions
  }
  return { ...meta, decoderConfig: { ...meta.decoderConfig, description: avcC } };
}

/* can this browser make the film: which H.264 it really encodes at this size, in a way the muxer takes. asking is not
 * enough: Firefox says yes to High and Main and encodes them with B-frames, whose chunks come out of order (the first
 * one stamped a frame late), and mp4-muxer refuses them; the film hung at its 13th frame [measured, Firefox 160
 * headless and the maintainer's]. so each one in turn encodes a few frames for real into a muxer, and the first whose
 * chunks all go in is the one. High first (the best picture for the bits), then Main, then Constrained Baseline,
 * which has no B-frames and which every H.264 encoder has. found once a shape, kept */
const CODECS = ['avc1.640028', 'avc1.640032', 'avc1.4d0028', 'avc1.4d0032', 'avc1.42e028', 'avc1.42e032'];
const found = {};
export async function canFilm(shape = 'wide') {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  if (found[shape] !== undefined) {
    return found[shape];
  }
  const s = SHAPES[shape];
  const probe = document.createElement('canvas');
  probe.width = s.w;
  probe.height = s.h;
  probe.getContext('2d').fillRect(0, 0, s.w, s.h);
  for (const codec of CODECS) {
    const config = { codec, width: s.w, height: s.h, bitrate: 12e6, framerate: FPS };
    try {
      const r = await VideoEncoder.isConfigSupported(config);
      if (!r.supported) {
        continue;
      }
      let got = 0;
      let refused = false;
      const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: s.w, height: s.h }, fastStart: 'in-memory' });
      const enc = new VideoEncoder({ output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, described(chunk, meta));
          got++;
        } catch {
          refused = true;
        }
      }, error: () => {} });
      enc.configure(config);
      for (let i = 0; i < 4; i++) {
        const vf = new VideoFrame(probe, { timestamp: i * 33333, duration: 33333 });
        enc.encode(vf, { keyFrame: i === 0 });
        vf.close();
      }
      await Promise.race([enc.flush().catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]);
      if (enc.state !== 'closed') {
        enc.close();
      }
      if (got > 0 && !refused) {
        found[shape] = codec;
        return codec;
      }
    } catch {
      // not this one
    }
  }
  found[shape] = null;
  return null;
}

/* which sound this browser encodes into an MP4: AAC, which every player takes, else Opus. null: a silent film */
const AUDIO = [{ codec: 'mp4a.40.2', mux: 'aac' }, { codec: 'opus', mux: 'opus' }];
const RATE = 48000;
async function canSound() {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }
  for (const a of AUDIO) {
    try {
      const r = await AudioEncoder.isConfigSupported({ codec: a.codec, sampleRate: RATE, numberOfChannels: 2, bitrate: 192000 });
      if (r.supported) {
        return a;
      }
    } catch {
      // not this one
    }
  }
  return null;
}

/* an AudioBuffer into the muxer, a tenth of a second at a time */
async function encodeSound(buf, a, muxer) {
  let failed = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addAudioChunk(chunk, meta);
      } catch (e) {
        failed = failed || e;
      }
    },
    error: (e) => {
      failed = e;
    },
  });
  enc.configure({ codec: a.codec, sampleRate: buf.sampleRate, numberOfChannels: 2, bitrate: 192000 });
  const left = buf.getChannelData(0);
  const right = buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0);
  const step = Math.round(buf.sampleRate / 10);
  for (let i = 0; i < buf.length; i += step) {
    const n = Math.min(step, buf.length - i);
    const data = new Float32Array(n * 2);
    data.set(left.subarray(i, i + n), 0);
    data.set(right.subarray(i, i + n), n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: n, numberOfChannels: 2,
      timestamp: Math.round((i * 1e6) / buf.sampleRate), data });
    enc.encode(ad);
    ad.close();
  }
  await enc.flush();
  enc.close();
  if (failed) {
    throw failed;
  }
}

/* where the picture goes and where the words go, for each shape. every word and the mark stay inside the part of the
 * frame no player covers; the tower is the background and may run under a player's buttons.
 *   tall (TikTok, Reels, Shorts): the strictest of the published and measured margins on 1080x1920, kept by all:
 *     288 px top (15 %), 672 px bottom (35 %), 65 px left (6 %), 192 px right (10 %) [docs: Google's Shorts ads,
 *     Meta's Reels ads; the apps publish none for ordinary videos]
 *   wide (YouTube and pages): 5 % in from every side, the words below the player's title line, the counter above its
 *     controls (about the lowest 11 %) [reasoned from the players] */
function layout(shape) {
  const s = SHAPES[shape];
  if (shape === 'tall') {
    const safe = { l: 65, t: 288, r: s.w - 192, b: s.h - 672 };
    return { ...s, safe, pic: { x: 0, y: 560, w: s.w, h: s.h - 560 }, mark: { x: safe.r, y: safe.t + 22 },
      words: { x: safe.l, y: safe.t + 92, w: safe.r - safe.l }, count: { x: safe.l, y: safe.b - 12 }, title: 54, line: 32, small: 25 };
  }
  const safe = { l: 96, t: 54, r: s.w - 96, b: s.h - 120 };
  return { ...s, safe, pic: { x: 380, y: 0, w: s.w - 380, h: s.h }, mark: { x: safe.r, y: safe.t + 26 },
    words: { x: safe.l, y: 150, w: 600 }, count: { x: safe.l, y: safe.b - 10 }, title: 52, line: 30, small: 23 };
}

/* the page's mark, in a corner inside the safe part: its name as the page's header writes it, half lit */
function watermark(ctx, L) {
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${L.small}px ${MONO}`;
  ctx.globalAlpha = 0.72;
  const tail = 'GIT TOWER';
  const head = 'OWLOS ';
  ctx.fillStyle = PRIM;
  ctx.fillText(tail, L.mark.x, L.mark.y);
  ctx.fillStyle = FOCUS;
  ctx.fillText(head, L.mark.x - ctx.measureText(tail).width, L.mark.y);
  ctx.restore();
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* a repository that is not public: the film says, across the picture on every frame, that the page is free for open
 * source and that work with a private repository is under a license (LICENSE). a public one gets only the mark */
const PLAQUE = ['MADE WITH OWLOS GIT TOWER, FREE FOR OPEN SOURCE',
  'A private repository at work needs a license: github.com/kirindenis/OWLOS-GIT-TOWER'];
function plaque(ctx, L) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = Math.min(L.pic.w, L.safe.r - L.safe.l) * 0.86;
  ctx.font = `700 ${L.line}px ${MONO}`;
  const top = wrap(ctx, PLAQUE[0], width, 2);
  ctx.font = `400 ${L.small}px ${MONO}`;
  const low = wrap(ctx, PLAQUE[1], width, 3);
  const h = top.length * L.line * 1.35 + low.length * L.small * 1.45 + L.line;
  const cx = L.pic.x + L.pic.w / 2;
  const y0 = L.pic.y + L.pic.h * 0.7 - h / 2;
  ctx.fillStyle = 'rgba(3,8,26,.66)';
  ctx.fillRect(cx - width / 2 - L.line * 0.6, y0, width + L.line * 1.2, h);
  ctx.fillStyle = PRIM;
  ctx.fillRect(cx - width / 2 - L.line * 0.6, y0, width + L.line * 1.2, 3);
  let y = y0 + L.line * 0.5 + L.line * 0.65;
  ctx.font = `700 ${L.line}px ${MONO}`;
  ctx.fillStyle = FOCUS;
  for (const line of top) {
    ctx.fillText(line, cx, y);
    y += L.line * 1.35;
  }
  ctx.font = `400 ${L.small}px ${MONO}`;
  ctx.fillStyle = DIM;
  for (const line of low) {
    ctx.fillText(line, cx, y);
    y += L.small * 1.45;
  }
  ctx.restore();
}

/* a moment for the page between frames. not setTimeout: a page in a tab not looked at gets it once a second, and a
 * film made in a hidden tab crawled at about a frame a second [measured]. a message to itself is not held back */
const channel = new MessageChannel();
const waiting = [];
channel.port1.onmessage = () => {
  const ok = waiting.shift();
  if (ok) {
    ok();
  }
};
function breathe() {
  return new Promise((ok) => {
    waiting.push(ok);
    channel.port2.postMessage(0);
  });
}

function wrap(ctx, text, width, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > width && line) {
      lines.push(line);
      line = w;
      if (lines.length === max) {
        break;
      }
    } else {
      line = t;
    }
  }
  if (lines.length < max && line) {
    lines.push(line);
  }
  if (lines.length === max && words.join(' ').length > lines.join(' ').length) {
    lines[max - 1] = `${lines[max - 1].replace(/\s+\S*$/, '')}...`;
  }
  return lines;
}

/* the words over a frame: the repository, the date, the version, the commit's words and what it changed, the parts'
 * names on the floor, the floors' names, and the legend of colours with their names */
function words(ctx, L, m, title, stage) {
  const k = 1 / SCALE;
  ctx.save();
  // the floor's names where the tower puts them, in the picture's place
  ctx.font = `500 ${L.small}px ${MONO}`;
  ctx.textBaseline = 'middle';
  // the people's names in the air, beside the spine where their commits came
  for (const p of m.names || []) {
    ctx.textAlign = 'left';
    ctx.globalAlpha = p.a;
    ctx.font = `700 ${L.small}px ${MONO}`;
    ctx.fillStyle = 'rgba(3,8,26,.6)';
    const w = ctx.measureText(p.who).width;
    ctx.fillRect(L.pic.x + p.x * k - 4, L.pic.y + p.y * k - L.small * 0.7, w + 8, L.small * 1.4);
    ctx.fillStyle = p.colour;
    ctx.fillText(p.who, L.pic.x + p.x * k, L.pic.y + p.y * k);
  }
  ctx.globalAlpha = 1;
  for (const f of m.floors) {
    ctx.textAlign = 'right';
    ctx.fillStyle = f.lit ? PRIM : 'rgba(165,198,226,.75)';
    ctx.font = `${f.lit ? 700 : 400} ${L.small}px ${MONO}`;
    ctx.fillText(f.name, L.pic.x + f.x * k - 8, L.pic.y + f.y * k);
  }
  ctx.textAlign = 'left';
  for (const p of m.parts) {
    const x = L.pic.x + p.x * k;
    const y = L.pic.y + p.y * k;
    ctx.globalAlpha = p.off ? 0.35 : 1;
    ctx.font = `600 ${L.small}px ${MONO}`;
    const w = ctx.measureText(p.name).width;
    ctx.fillStyle = 'rgba(3,8,26,.55)';
    ctx.fillRect(x - w / 2 - 22, y - L.small * 0.75, w + 32, L.small * 1.5);
    ctx.fillStyle = p.colour;
    ctx.fillRect(x - w / 2 - 16, y - 6, 12, 12);
    ctx.fillStyle = FOCUS;
    ctx.fillText(p.name, x - w / 2 + 2, y);
  }
  ctx.globalAlpha = 1;

  // the words block
  const W = L.words;
  let y = W.y;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PRIM;
  ctx.font = `700 ${L.title}px ${MONO}`;
  for (const line of wrap(ctx, title, W.w, 2)) {
    ctx.fillText(line, W.x, y);
    y += L.title * 1.15;
  }
  y += L.line * 0.4;
  const c = m.commit;
  if (stage !== 'end' && c) {
    const date = new Date(c.t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    ctx.fillStyle = DIM;
    ctx.font = `400 ${L.small}px ${MONO}`;
    ctx.fillText(`${date}${m.version ? `  ·  ${m.version}` : ''}`, W.x, y);
    y += L.line * 1.2;
    ctx.fillStyle = FOCUS;
    ctx.font = `500 ${L.line}px ${SANS}`;
    for (const line of wrap(ctx, c.subject, W.w, 3)) {
      ctx.fillText(line, W.x, y);
      y += L.line * 1.25;
    }
    ctx.fillStyle = DIM;
    ctx.font = `400 ${L.small}px ${MONO}`;
    ctx.fillText(c.who, W.x, y);
    y += L.line * 1.2;
    let x = W.x;
    for (const b of c.byPart.slice(0, 4)) {
      const t = `${b.name} ${b.add || b.del ? `+${b.add} -${b.del}` : `${b.n} ${b.n === 1 ? 'file' : 'files'}`}`;
      const w = ctx.measureText(t).width + 28;
      if (x + w > W.x + W.w) {
        x = W.x;
        y += L.small * 1.5;
      }
      ctx.fillStyle = b.colour;
      ctx.fillRect(x, y - 13, 12, 12);
      ctx.fillStyle = DIM;
      ctx.fillText(t, x + 18, y);
      x += w + 10;
    }
  }
  // the counter, at the bottom of the safe part
  ctx.fillStyle = DIM;
  ctx.font = `400 ${L.small}px ${MONO}`;
  const count = `${Math.max(0, m.done + 1)} of ${m.commits} commits`;
  ctx.fillText(count, L.count.x, L.count.y);
  ctx.restore();
  watermark(ctx, L);
}

/* the end: the repository's name big, its address, and the page's address */
function ending(ctx, L, title, web, page, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(3,8,26,.72)';
  ctx.fillRect(0, 0, L.w, L.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mid = (L.safe.t + L.safe.b) / 2 - L.title;   // in the middle of the part no player covers
  const cx = (L.safe.l + L.safe.r) / 2;
  const width = L.safe.r - L.safe.l;
  ctx.fillStyle = FOCUS;
  ctx.font = `700 ${Math.round(L.title * 1.35)}px ${MONO}`;
  const lines = wrap(ctx, title, width, 2);
  lines.forEach((line, i) => {
    ctx.fillText(line, cx, mid - (lines.length - 1 - i) * L.title * 1.5);
  });
  ctx.fillStyle = DIM;
  ctx.font = `400 ${L.line}px ${MONO}`;
  ctx.fillText(web.replace(/^https?:\/\//, ''), cx, mid + L.title * 1.3);
  ctx.fillStyle = PRIM;
  ctx.font = `700 ${L.line}px ${MONO}`;
  // the page's address breaks at its ? so a long one stays whole on two lines
  const address = page.replace(/^https?:\/\//, '');
  const parts = ctx.measureText(address).width > width ? address.replace('?', '\n?').split('\n') : [address];
  parts.forEach((line, i) => {
    ctx.fillText(line, cx, mid + L.title * 1.3 + L.line * (2 + i * 1.3));
  });
  ctx.restore();
  watermark(ctx, L);
}

/* make the film. tower: tower.js's; title: owner/name; web: its address; page: this page's address; closed: the
 * repository is not public (the plaque on every frame); seconds: the
 * growing part's length; onFrame(i, n) after each frame; signal: an AbortSignal to stop; sound: sound.js's, for the
 * film's sound (none when it is off or the browser cannot encode it). gives the MP4 as a Blob */
export async function makeFilm(tower, { shape = 'wide', seconds = 30, title, web, page, closed = false, light = 'all', onFrame = () => {}, signal, sound = null } = {}) {
  const codec = await canFilm(shape);
  if (!codec) {
    throw new Error('this browser cannot encode H.264 video');
  }
  const L = layout(shape);
  const out = document.createElement('canvas');
  out.width = L.w;
  out.height = L.h;
  const ctx = out.getContext('2d');
  const acc = document.createElement('canvas');   // the moments' mean, at the picture's doubled size
  acc.width = L.pic.w * SCALE;
  acc.height = L.pic.h * SCALE;
  const actx = acc.getContext('2d');

  const audio = sound && sound.on ? await canSound() : null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: L.w, height: L.h, frameRate: FPS },
    ...(audio ? { audio: { codec: audio.mux, numberOfChannels: 2, sampleRate: RATE } } : {}), fastStart: 'in-memory' });
  let filmT = 0;                                     // the film's own time, in seconds, for the sound's beats
  let failed = null;
  let made = 0;                                      // frames the encoder has given back
  let onMade = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      made++;                                        // counted first: a refused chunk must not leave the loop waiting
      try {
        muxer.addVideoChunk(chunk, described(chunk, meta));
      } catch (e) {
        failed = failed || e;
      }
      const ok = onMade;
      onMade = null;
      if (ok) {
        ok();
      }
    },
    error: (e) => {
      failed = e;
    },
  });
  encoder.configure({ codec, width: L.w, height: L.h, bitrate: shape === 'tall' ? 14e6 : 12e6, framerate: FPS });

  const was = tower.mode;                            // the film is from the side; the view chosen comes back after
  const wasGrow = tower.options({}).grow;            // in a film the whole tower lit while it grows, unless asked not
  tower.options({ grow: light === 'version' ? 'version' : 'all' });
  tower.manual(true);
  tower.size(acc.width, acc.height, 1);
  const total = tower.state().end;
  const growFrames = Math.round(seconds * FPS);
  const firstFrames = Math.round(FIRST_S * FPS);
  const endFrames = Math.round(END_S * FPS);
  const n = firstFrames + growFrames + endFrames;
  const dtGrow = total / growFrames;                 // the tower's time a frame of the film

  /* one frame: the mean of SUB moments, each stepped by dt / SUB, then the words, then to the encoder */
  let index = 0;
  async function frame(dt, stage, endA = 0) {
    if (signal && signal.aborted) {
      throw new DOMException('stopped', 'AbortError');
    }
    if (failed) {
      throw failed;
    }
    for (let s = 0; s < SUB; s++) {
      filmT = (index + (s + 1) / SUB) / FPS;
      tower.step(dt / SUB);
      tower.draw();
      actx.globalAlpha = 1 / (s + 1);              // the running mean: the k-th moment weighs 1/k
      actx.drawImage(tower.canvas, 0, 0, acc.width, acc.height);
    }
    actx.globalAlpha = 1;
    ctx.fillStyle = tower.background || BG;         // the page's background, so the picture has no edge
    ctx.fillRect(0, 0, L.w, L.h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(acc, L.pic.x, L.pic.y, L.pic.w, L.pic.h);
    words(ctx, L, tower.marks(15 * SCALE), title, stage);
    if (stage === 'end') {
      ending(ctx, L, title, web, page, endA);
    }
    if (closed) {
      plaque(ctx, L);
    }
    const vf = new VideoFrame(out, { timestamp: Math.round((index * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    encoder.encode(vf, { keyFrame: index % (FPS * 2) === 0 });
    vf.close();
    index++;
    onFrame(index, n, made);
    // no more than a few frames inside the encoder: each one is 8 MB of pixels until it is encoded. its own queue
    // count is not enough: Firefox kept frames past it and took 20 GB [the maintainer's machine]. so wait for the
    // frames to come back encoded, and when none comes for a second, make it give them back (flush)
    while (index - made > AHEAD) {
      const back = new Promise((ok) => {
        onMade = ok;
      });
      const late = new Promise((ok) => setTimeout(() => ok('late'), 1000));
      if ((await Promise.race([back, late])) === 'late' && index - made > AHEAD) {
        await encoder.flush();
      }
    }
    await breathe();                               // the page breathes: the progress shows, a stop is heard
  }

  try {
    // the finished picture first, the camera settled on it
    tower.seek(tower.state().commits);
    tower.showAll();
    for (let i = 0; i < 120; i++) {
      tower.step(1 / 30);
    }
    for (let i = 0; i < firstFrames; i++) {
      await frame(1 / FPS, 'first');
    }
    // then from the first commit, growing; its beats written down for the sound
    if (audio) {
      sound.write(() => filmT);
    }
    tower.play(true);
    for (let i = 0; i < growFrames; i++) {
      await frame(dtGrow, 'grow');
    }
    // and held on the name and the address
    for (let i = 0; i < endFrames; i++) {
      await frame(1 / FPS, 'end', clamp(i / (FPS * 0.5), 0, 1));
    }
    await encoder.flush();
    if (audio) {
      const buf = await sound.written(n / FPS);
      if (buf) {
        await encodeSound(buf, audio, muxer);
      }
    }
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (sound) {
      sound.unwrite();
    }
    if (encoder.state !== 'closed') {
      encoder.close();
    }
    tower.size(null);
    tower.manual(false);
    tower.options({ grow: wasGrow });
    if (was && was !== 'side') {
      tower.view(was);
    }
  }
}
