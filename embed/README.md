# Embedding the tower

A repository's tower on another site, as a frame. The page makes the code: show the repository, open SETTINGS,
Embed, COPY THE CODE. It looks like this:

```html
<iframe src="https://kirindenis.github.io/OWLOS-GIT-TOWER/?repo=owner/name&embed=1&history=https://raw.githubusercontent.com/owner/name/tower-history/history.txt"
  title="owner/name as a tower of time" width="100%" height="560" style="border: 0; border-radius: 8px"
  allow="fullscreen" loading="lazy"></iframe>
```

What the address says:

- `repo=owner/name`: the repository.
- `embed=1`: the frame's way. No field for another repository, OPEN FULL opens the whole page, and the wheel and a
  finger scroll your page until the tower is clicked (ctrl and the wheel always come closer).
- `history=`: the repository's own history.txt, below. Without it each visitor's browser reads GitHub's API, 60
  requests an hour each, and a big repository makes them wait.
- `view=along`, `slice` or `follow`: the way of looking it starts with.
- `look=`: the settings, as the page writes them when "With this look" is ticked.

## The history.txt

Read in one request, with no token and none of GitHub's hourly requests, for any size of repository and any number
of visitors. In your repository:

1. Copy `.github/history.sh` from this repository to `.github/history.sh`.
2. Copy `tower-history.yml` from this folder to `.github/workflows/tower-history.yml`.
3. Run it once from the Actions tab. After that it runs on every push to main.

It keeps the file on a branch of its own, `tower-history`, which holds only that file and is replaced on each run.
The file is then at `https://raw.githubusercontent.com/<owner>/<name>/tower-history/history.txt`. Of the people in the
history it keeps names only, never an address.

## In a README

GitHub takes frames and scripts out of a README, so a frame cannot go there. A picture that links to the tower can:
SETTINGS, Embed, SAVE A PICTURE AND ITS MARKDOWN gives a PNG of the tower as it stands and the Markdown to paste.
Put the picture beside the README.

## If the frame is sandboxed

The frame needs `allow-scripts` and `allow-same-origin` (it keeps what it read in the browser), and
`allow-downloads` for the video button. A frame keeps its own storage for each site it is on, so what it read on
one site is read again on another.
