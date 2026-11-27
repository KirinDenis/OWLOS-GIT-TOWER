# OWLOS Git Tower

**The page: https://kirindenis.github.io/OWLOS-GIT-TOWER/**, for example
[this repository's own tower](https://kirindenis.github.io/OWLOS-GIT-TOWER/) or
[lukeed/clsx](https://kirindenis.github.io/OWLOS-GIT-TOWER/?repo=lukeed/clsx).

Paste a link to a public GitHub repository and watch it grow as a tower of time: every commit, every file, every
version, read straight from GitHub by the page in your browser. There is no server behind it.

- The floor is the repository's biggest folders, each with its colour and its name.
- Time rises. A file is a thread from the commit that brought it to the one that took it away, thicker the more of
  its lines changed.
- A commit is a stretch of the spine, its colour by how many files it changed, with light to each file it touched.
- A file stands out from the spine by when it came, so the tower widens as the repository grows.
- A version (a tag) is a glass floor. A repository without tags gets a floor a year.
- While it plays, the name of whoever wrote each commit stands beside the spine.

The page's address keeps the repository (`?repo=owner/name`), so a tower is shared as a link. A video of it is made
in the browser, and the look (colours, glow, what is shown) is saved and loaded as a settings file under SETTINGS.

## On another site

The tower goes into another site as a frame, with its repository set: SETTINGS, Embed gives the code. With the
repository's own history.txt, written by a small workflow, the frame reads the whole history in one request, so no
visitor waits or is asked for a token. A README takes no frames; the same place gives a picture that links to the
tower. How: [embed/](embed/README.md).

## How it reads a repository

GitHub answers a page without a key 60 times an hour. The page reads in passes, the cheapest first, so the picture
stands after a few requests and sharpens as the hour allows:

1. The list of commits, a hundred a request.
2. The newest tree in one request: the floor is laid out once, from the final shape.
3. The tags: the versions.
4. One comparison a version: what each version changed, at once, before its commits are read one by one.
5. Each commit's own files, the newest first, or those of the version you pick.

Everything read is kept in your browser (IndexedDB), so a second visit asks only for what is new, and a big
repository keeps growing from visit to visit. When the hour is used up the page says when it goes on, and goes on.

For more than that, three ways:

- **Wait**, as above.
- **Give it a token** of your own (5000 requests an hour). Make it at
  https://github.com/settings/personal-access-tokens/new: a short expiry, Repository access "Public repositories",
  no permissions. It is kept only in your browser, for this visit or until you forget it, and sent only to
  api.github.com. Anyone who uses that browser could read it; delete it on GitHub when you are done.
- **Run it yourself.** Fork this repository and turn on Pages (Settings, Pages, Source: GitHub Actions). Its
  workflow writes the repository's whole history with git (`.github/history.sh`) into `history.txt` beside the page,
  read in one request. Or serve the folder on your own computer.

**The showcase.** A few repositories listed in `showcase.json` (now OWLOS Flight Radar and OWLOS) have their whole
histories written by the same workflow beside the page, every day and on every push, so they open in one request.
With no repository named, the page shows the first of them. Any history read from a file is taken to the top:
the page asks GitHub only for the commits after it (two requests, none again within the hour, then one a new
commit), so a copy written yesterday still ends today.

People in the history are shown by their names only. The emails GitHub gives are dropped as they arrive, never
kept or shown.

## Saving

- `history.txt`: the history in the same format as OWLOS Flight Radar's history window, which reads it too.
- A video of the tower growing, made in the browser (H.264 in MP4), 16:9 or 9:16.

## Working on it

Plain JavaScript modules, no build step. Serve the folder and open it:

```
powershell -ExecutionPolicy Bypass -File tools/serve.ps1
```

Then `http://localhost:8790/`. The tests are at `/tests/`; they replay GitHub's answers recorded in `fixtures/`
(`tools/record.html?repo=owner/name` records them, with emails taken out), so they spend none of the hour.
`?repo=lukeed/clsx&fixture=1` shows the page on the recording.

## License

The code is open to read and change, under the Business Source License 1.1 (`LICENSE`). It is not an open source
license, and says so; each version becomes MIT four years after it is published.

- With **public repositories**: free for any use, commercial ones included.
- With **private repositories**: free for personal, non-commercial use. The page marks a private repository, and its
  video carries a plaque across the picture: free for open source, a license for work.
- **At work with a private repository**, for example a presentation of a company's own code: a commercial license.
  Open an issue here to ask.

Every video, public or private, carries the page's mark and its address at the end.

## Credits

- The idea of watching a repository grow comes from [Gource](https://gource.io/) by Andrew Caudwell. No Gource code
  is used here.
- The tower comes from the history window of [OWLOS Flight Radar](https://github.com/kirindenis/OWLOS-FLIGHT-RADAR).
- Drawn with [three.js](https://threejs.org/) r170, MIT (`vendor/three-LICENSE.txt`).
- The sounds of a new floor, a file taken out and the grown tower are from Kenney's Impact Sounds, CC0
  (`sounds/License.txt`); the pad, the sparks of the commits and the echo are made in the page.
