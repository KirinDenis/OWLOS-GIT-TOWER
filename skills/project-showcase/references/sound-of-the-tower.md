# The sound of the tower

The tower sounds while it plays. `src/sound.js`, Web Audio, no library.

## The road it took

1. Ticks: a short sine and triangle on a pentatonic scale rising with the tower, Kenney's glass for a floor, a soft
   thud for files taken out, a bell at the end, each dry. The maintainer: "a grand picture and a sound like a child
   tapping a piano with a little hammer". Short, dry, toy-like notes do not fit a slow glowing space.
2. Space: what the picture is. A pad under everything, notes that fall into a long echo, one hall for all of it.

## How it sounds now

- **The hall:** a ConvolverNode on 4.5 s of two-channel noise falling away, its highs falling first (a one-pole
  lowpass that closes over time). Every sound goes both dry (0.55) and into the hall, so all of them hang in the
  same space. No file: made when the audio wakes.
- **The pad:** for each of four chord notes two sawtooths 7 cents apart, the root an octave down, under one lowpass
  at 700 Hz that a 0.06 Hz LFO moves by 380 Hz: it breathes. It fades in over about a second when commits come and
  out when none has come for 4 s (a pause, the end).
- **Chords by version:** A minor, F, C, G in turn, a version each; the voices glide to the new chord
  (setTargetAtTime, 0.5 s), so a new version is heard as the harmony moving.
- **A commit:** a spark, a note of the chord (sine, a quiet octave, a little triangle at the twelfth), 20 ms up and
  1.6 s down, mostly echo, panned at random; an octave higher at each third of the tower. At most one each 120 ms,
  so a big history is a shimmer, not a rattle.
- **A new floor:** Kenney's glass, slowed to 0.75, all into the hall. **Files taken out:** the soft impact at 0.6.
  **Grown:** the heavy bell an octave down, the pad fading over 3 s.
- Recorded sounds: Kenney's Impact Sounds, CC0, 10 files, 96 KB, in `sounds/` with `License.txt`; the folder named in
  the Pages workflow's copy line.

## Rules kept

- Nothing before the person's first pointerdown or keydown (browsers ask it); a page not seen is quiet.
- SOUND ON/OFF in the bar, kept in localStorage, wrapped in try.
- The tower calls `hooks.onBeat(b)` once a frame in which commits came: `{ n, files, gone, floor, v, h }`, and
  `{ end: true }`. The tower knows nothing of audio.

## Measuring what nobody hears [measured]

The test browser plays nowhere, so measure: wrap `AudioContext.prototype.createDynamicsCompressor` before the first
click to hang an AnalyserNode on its output, click a real button (a click from script does not wake audio), step the
tower by hand, and read peak and RMS. Flight Radar: the first version, master gain 0.9, peaks 0.02 to 0.06 (too
quiet to notice on a laptop); at gain 3, peaks 0.05 to 0.18, RMS 0.02 to 0.09, no clipping. Paused, the pad falls
from 0.07 to 0.003 in about 7 s. Counting nodes is not enough: the first version made every node and was still
not heard, because it was quiet and because the play had ended before the first click.

## Asking for the first click [measured]

People do not guess that a page sounds only after a click; the maintainer heard nothing until he happened to
click. So until the audio is awake the button reads CLICK FOR SOUND and glows slowly (still under
prefers-reduced-motion); its press wakes the audio and plays the tower on, from the start if it had ended, so there
is something to hear at once.

A trap found by a real click: the press wakes the audio, the label turns to the shorter SOUND ON under the pointer,
the button shrinks, and the click lands beside it, so its work never ran. The work is done on pointerdown; the click
only finishes a keyboard press. A synthetic `.click()` from script would not have shown it.

## The sound in the video [measured]

A film made a frame at a time cannot record what the speakers play: its time is not the clock's. So the sound is
made twice from one engine. `engine(ac)` builds the hall, the pad and the beats on any audio context and plays each
beat at a time it is given. Live it is the page's AudioContext and `currentTime`. For a film, while its frames are
made, `sound.write(clock)` writes each beat down at the film's own time (the frame and the moment inside it, set
before each `tower.step`) and plays nothing. After the last frame, `renderBeats` plays them on an
OfflineAudioContext exactly as long as the film, and WebCodecs' AudioEncoder (AAC `mp4a.40.2`, else Opus) puts the
track into the same mp4-muxer MP4 (`audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 }`, chunks added
after the video's, which `fastStart: 'in-memory'` takes). The sound is then on the frame however slowly the frames
came.

- Brought to one peak, at most four times louder (first 0.85, then halved to 0.42 with the live gain halved to 1.5, and the live once more to 0.75 ("for the site too"):
  "background, then it sounds mysterious" [the maintainer]): synthetic dense beats went to 1.10 (a click in AAC) while a
  live play peaks near 0.2. The last half second faded, so the film does not end on a click.
- Flight Radar, 15 s of growth (546 frames, 104 s to make): AAC 18.22 s, as long as the video; silent in the first
  second (the finished picture), then 0.2 to 0.85 a second to the bell; the video still opens and seeks.
- A trap in testing: a sound made in the console is not the page's; the tower's beats go to the page's own, and the
  first test film had a silent track. Test through the page's button.
- Sound turned off: no audio track at all, not a silent one.
