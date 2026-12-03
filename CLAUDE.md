# Project Tree: notes for whoever works on this next

A visual project tracker for a small product team. The page (`css/`, `js/`, `index.html`) is served
through Google Apps Script and stores everything in a Google Sheet via `appsscript/Code.gs`.
`README.md` covers setup and deployment.

## Build

- Run `python3 build.py` after any change to `css/` or `js/`. It writes `appsscript/index.html`,
  the single file Apps Script serves. Commit it together with the source change.
- The live page is fetched from this branch, so a pushed build goes live within about ten minutes.
  `appsscript/Code.gs` only changes when the owner pastes it and deploys a new version; say so
  whenever a change needs that.

## Rules the build enforces

- **No `//` inside a template string or a regex.** Apps Script strips `//` comments from served
  pages and cuts those lines mid-way, which stops the whole page from starting. Whole-line
  comments are fine (the build drops them); trailing comments are not.
- **The legend must cover every card type, status and marker.** Markers are whatever
  `js/card.js` tags with its `mark` helper. Add the matching entry to `js/legendinfo.js` in the
  same change.

- **Every change that reaches users adds a changelog entry.** If `css/`, `js/`, `index.html` or
  `appsscript/Code.gs` differ from the last commit, the top version in `js/changelog.js` must be
  higher than the committed one. Entries are short: what was added, changed, fixed or removed, and
  how it changes usage. Set `api` on an entry that needs a newer `Code.gs`, and keep `SERVER_API`
  in step with `boot()`.

## Rules the build cannot enforce

- A change to how a card or project row looks ships with its legend entry.
- When the guided tour exists, a change to a control it points at ships with the tour step updated.
- New client features must keep working against the previously deployed `Code.gs` until the
  owner pastes the new one. `boot()` returns an `api` number for this; check it before calling
  anything newer.
- The team list lives in two places: `ASSIGNEES` in `js/schema.js` and `TEAM` in `Code.gs`.

## Working agreement with the owner

- Build only what is asked. Offer recommendations and warnings, and discuss first when asked to.
- Reports to the owner are for a non-developer: say what changed, what they must do, and what
  was not verified against the real Sheet.
