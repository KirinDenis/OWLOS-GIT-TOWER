# Working on OWLOS Git Tower

For an agent working here beside the maintainer.

- The maintainer decides, reviews and commits. Never commit or push.
- Everything in the repository is in English, plain public text: no emoji, no tables, no long dashes, no lines about
  AI, nothing claimed first or best.
- No server of our own. The page reads api.github.com itself.
- Plain JS modules, no build step, no framework. Every if, else and loop body in braces. Tools in C#, never Python.
- No private values anywhere: no tokens, no emails, no local paths. Fixtures are recorded with emails taken out, and a
  test checks it.
- Test it yourself in a browser from `tools/serve.ps1`, never ask the maintainer to click and report. The tests
  (`/tests/`) replay `fixtures/`; record a repository once with `tools/record.html?repo=owner/name`.
- A hidden browser pane runs requestAnimationFrame about twice a second: step the tower's time by hand
  (`tower.manual(true)`, `tower.step(dt)`, `tower.draw()`).
- What is learned goes into `skills/` here the same day. The ESP32-SKILLS collection is for boards and their sites:
  of the tower it holds only how to put it on a board project's site (`project-showcase/references/git-tower-embed.md`).

The layout:

- `index.html`, `src/main.js`: the page.
- `src/data/`: the history. `repo.js` (a link to owner and name), `github.js` (the API, one source; GitLab and
  Codeberg can come as sources of their own), `cache.js` (IndexedDB), `load.js` (the passes), `history.js` (the
  model, history.txt).
- `src/tower.js`: the tower (three.js). `src/parts.js`: the floor's parts and colours. `src/colour.js`: OKLCH and
  the colour-blind check. `src/win.js`: the radar's windows.
- `vendor/`: three.js r170 with its licence.
- `.github/history.sh`, `.github/workflows/pages.yml`: the page on Pages with its own history.txt.
