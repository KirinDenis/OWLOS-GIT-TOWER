# OWLOS Repo Radar: the brief for the session that builds it

Written 2026-11-25 by the session that made OWLOS Flight Radar's history window, for the session that starts this
project. Read it all before the first line of code. "Repo Radar" is a working name: if the maintainer picks
another, rename the folder and this title and go on.

## What it is

A web page where a person pastes a link to any public GitHub repository and watches it grow: every commit, every
file, every version, drawn in the browser straight from GitHub. No server of ours. Then they can save it as a video
and share it.

It is OWLOS Flight Radar's history window (the bottom of https://kirindenis.github.io/OWLOS-FLIGHT-RADAR/) made for
any project:

- **TOWER**: the history as a tower of time in WebGL (three.js). The floor is the project's parts, the height is
  time, a file is a thread, a commit is a bead with light to what it touched, a version is a glass floor.
- **CODE**: the files growing commit by commit, in the manner of Gource.
- **VERSIONS**: the versions on a dial, a ring a version. The radar's third view drew its boards. For any repository
  it draws its tags or releases, and what each one changed.

The maintainer's words when it was proposed: "people will like this". The look matters most: it is what people
share.

## Read these first

The skills, the source of truth, in `C:\repos\ESP32-SKILLS` (the radar's `skills/` folder is a copy):

- `project-showcase/SKILL.md`, then its references:
  - `history-from-git.md`: the data format (`history.txt`), versions stepping only forward, names never emails.
  - `history-window.md`: the three views, how each is drawn, the road the design took with the maintainer's words at
    each turn, the controls, the tests. **Read "The road the design took" twice:** it is why the tower looks as it
    does (one version lit, the rest dim; plain blending; a way back from every pick; the site's own window
    maximized, not the browser's full screen).
  - `capture-in-a-hidden-pane.md`: stepping time by hand and saving frames, in a browser pane nobody looks at.
- `project-showcase/files/site/`: `tower.js`, `growth.js`, `history.js`, `win.js` as they run on the radar's site.
  `files/history.sh`: the git side. `files/capture/`: `frame-step.js` and `sink.ps1`.
- `esp32-project-playbook/references/working-with-an-agent.md`: how the maintainer and the agent work. Mockups to
  pick from, remarks turned into rules, measuring, testing everything yourself.
- `esp32-project-playbook/SKILL.md`: "Working rules for an agent beside a maintainer", "Public text" and "Privacy".
- `github-fork-build-publish`: publishing a static site on GitHub Pages from Actions.
- `esp32-ui-drawing/SKILL.md`, "Design principles": one colour one meaning, weight on what moves, calm, the golden
  section where proportions are free, start from the product's own shape.

The live code is also in `C:\repos\OWLOS-FLIGHT-RADAR` on branch `main`:
- `site/history.js`, `growth.js`, `tower.js`, `win.js`;
- `site/index.html`, the CSS of `#history`, `.histmenu` and `.win.maxed`;
- `site/vendor/three.module.js`, three.js r170 (MIT), with `three-LICENSE.txt`.

Read it. **Never switch that repository's branch** and never write to it: it holds the maintainer's uncommitted
work. Copy what you need.

## What is already known

Measured 2026-11-25:

- **The GitHub REST API answers a page from any origin** (`Access-Control-Allow-Origin: *`), so a static page can
  read a repository's history itself.
- **Without a key the limit is 60 requests an hour from one address** (`X-RateLimit-Limit: 60`). With a person's
  own token it is 5000 [docs].
- OWLOS Flight Radar's default branch has 53 commits with merges, 49 without. Its `history.txt` is 62 KB.
- **The browser pane's Chromium 156 can encode video itself:**
  - WebCodecs `VideoEncoder` supports H.264 (`avc1.640028`), VP9 and AV1 at 1920x1080;
  - `AudioEncoder` supports AAC;
  - `MediaRecorder` records `video/mp4;codecs=avc1` and WebM VP9.

From the docs, not tried here:

- `GET /repos/{owner}/{repo}/commits?per_page=100`: a hundred commits a request, with author, date and message.
  The `Link` header gives the last page, so you know the count before you start.
- `GET /repos/{owner}/{repo}/commits/{sha}`: one commit's files. Each has its status (added, modified, removed,
  renamed with `previous_filename`) and its `additions` and `deletions`. That is exactly the A, M, D, R and N lines
  of `history.txt`.
  - It gives up to 300 files a page.
  - Very big commits page further.
- `GET /repos/{owner}/{repo}/tags` and `/releases`: the versions, each with its commit.
- **Cloning with git in the browser** (isomorphic-git) needs a CORS proxy: github.com's git endpoints do not answer
  other origins. A proxy is a server of ours: not this project.

## The design to start from (talk it over with the maintainer first)

1. **A link in, a picture out.**
   - Paste `https://github.com/owner/name` or `owner/name`.
   - The page's own URL becomes `?repo=owner/name`, so a picture can be shared as a link.
2. **Load in two passes, so it is alive at once:**
   - First the whole list of commits, which is cheap (a 2000-commit project is 20 requests). The tower stands
     with every commit as a bead.
   - Then each commit's files, newest first or around the version picked, as the limit allows. The threads grow in
     as they come.
   - Say plainly how far it got, how many requests are left, and when the hour resets.
3. **A token only if the person wants one:**
   - a fine-grained one, read only, public repositories;
   - kept only in their browser (their choice: this visit or remembered), never in a URL, never sent anywhere but
     api.github.com;
   - shown as "set", never shown back. WIRE CITY's page chat keeps a key the same way.
4. **A cache in the browser** (IndexedDB) by repository and commit: the second visit fetches only the new commits.
5. **Versions:**
   - tags and releases, mapped to commits by their sha;
   - a version only steps forward (`versionSteps` in growth.js);
   - a repository with a CHANGES.md like ours could be read the radar's way later.
6. **Parts on the tower's floor:**
   - the top-level folders that changed the most lines, five or six, then "the rest";
   - each with a colour checked for colour-blind eyes;
   - each with its name in words wherever the colour shows.
   - File kinds in CODE as `growth.js`'s KINDS.
7. **Names only:** the API gives authors' emails. Drop them as they arrive, never keep or show them.
8. **Save:**
   - `history.txt`, the same format as the radar's, so the radar's views read it;
   - a video (below).
9. **For a big repository whose owner wants it whole:** our `history.sh` in their own Actions writes `history.txt`
   to their Pages. The page reads it in one request, with no limit.

## The video, made in the browser

- **Step time by hand,** as `frame-step.js` does. Draw each frame of the WebGL canvas, then the captions (the
  repository, the date, the version, the commit's words) with 2D canvas on top.
- **Encode each frame with WebCodecs** (`new VideoFrame(canvas, { timestamp })`, then `VideoEncoder` with H.264),
  and put the frames in an MP4 with a small muxer library.
  - Pick a current one, check its licence and pin its version.
  - Vendor it beside three.js, credited in the footer.
- **Faster than real time and frame-exact:** a slow machine makes the same film, only slower.
- `MediaRecorder` on `canvas.captureStream()` is the quick fallback. It records in real time, and a dropped frame
  stays dropped.
- **The first frame is a full picture**, never black: the networks take it as the thumbnail.
- **Lengths people share:** 15 to 60 s. The landscape size for a page and a square or tall size for a phone feed.
- **The file goes to the person** as a download from a Blob URL. Nothing is uploaded anywhere.
- A voice or music is not in the first version.

## The rules of the house

- The maintainer decides, reviews and commits. **Never commit or push, never offer to.** Hand over the working tree.
- Chat in Russian, everything in the repository in English. Public text plainly: no emoji, no tables, no long
  dashes, no lines about AI, nothing claimed "first" or "best".
- No server of our own, no Russian services.
- **Test it yourself, never ask the maintainer to click and report.**
  - Run the page in your own browser pane from a local server.
  - Record real API answers of one small public repository once, into fixtures. Then test against the fixtures
    with a fake fetch, or the 60 requests an hour run out in a morning.
  - The pane is often hidden: requestAnimationFrame runs about twice a second there, and CSS animations stand
    still. Step time by hand (`capture-in-a-hidden-pane.md`).
- **Plain JS modules,** no build step, no framework. Every if, else and loop body in braces. Tools, if any are
  needed, in C#, never Python.
- **Show choices before building a look:** two or three mockups, the maintainer picks.
- **What you learn goes into the skills the same day:**
  - `C:\repos\ESP32-SKILLS\project-showcase` first;
  - this project's own `skills/` folder and `AGENTS.md` as a copy.
- No private values anywhere: no tokens, no emails, no local paths, no home.

## The first steps

1. Ask the maintainer what is still open:
   - the name;
   - whether the repository goes on GitHub under the same owner as the radar;
   - whether GitLab and Codeberg come later;
   - the first version's scope.
2. Lay out the folder:
   - `index.html` and `src/` (data, the three views, the video);
   - `vendor/` (three.js and the muxer, with their licences);
   - `fixtures/`, `skills/` (a copy of project-showcase), `AGENTS.md` and `README.md`;
   - `.github/workflows/pages.yml`.
3. Build the data layer first: link to commits to files to `history.txt`, against the fixtures. Then one view
   (TOWER) on real data, then the others, then the video.
4. Show the maintainer a local server at each step.
