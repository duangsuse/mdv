# mdv — essay (文集) markdown viewer

Mithril + [MiniGFM](https://github.com/OblivionOcean/MiniGFM), Omarchy-style dark themes, Telegram-Desktop-style quotes.
Phase 1: markdown renderer + themes + clipboard collector. (MDI tiling / nav pills: next phase.)

[中文](README.zh.md)

## Collect messages from Telegram Desktop

```sh
T_ME=https://t.me/dsuse/23927 ./tools/clip.mjs & ./tools/tg-copy.sh; kill %1
# the same one-liner you may know:  (./tools/tg-copy.sh & ./tools/clip.mjs ); fg
```

Hover a TG message and press **Ctrl+D**. `tg-copy.sh` (a *temporary* keyd binding) right-clicks and picks, by
`↓×N` + Enter, menu item 6 (copy link) and then item 5 (copy text). `clip.mjs` watches the clipboard
(`wl-paste --watch`) and writes the doc:

1. a copied `t.me/…/ID` link is remembered as the pending message id for 10 s;
2. the next copied text/html is converted to md (TG header `[date] author…` / `> reply` / `[ N 张图片 ]` dropped,
   blockquotes → `<details>`). It needs a **title**, otherwise it is ignored:
   - the first line contains `《书名::分类》` (anywhere in the line) → **the whole line is removed** (pure `#tag` lines before it are kept in the body); or
   - the text ends with `##书名::分类` (`##` + non-space) → that token is removed.
   `::分类` is optional (default `all`). Saved to `doc/<分类>/<书名>.md`; same title = overwritten.
3. The tags go **inline at the start of the body**: `#id:ID #pic:N text…` (`N` = images in the message; on their own
   line only if the body starts with a block such as a quote/list/heading).
4. **On exit** (Ctrl-C / `kill`) `doc/index.json` is generated once, flat: `{"T_ME":"https://t.me/dsuse/{id}", "all":[书名…], "杂谈":[…]}` — string values are config variables (env; currently `T_ME` = a sample link or a template with `{id}`), array values are categories. New docs show up in the viewer after the next exit.

Setup / notes

- `sudo usermod -aG keyd $USER` (then re-login), or run the script with sudo. Needs `keyd` ≥ 2.4, `wl-clipboard`, `node` ≥ 20.
- Menu positions: `LINK=6 TEXT=5 ./tools/tg-copy.sh`; other key: `./tools/tg-copy.sh control.f9`.
- **Ctrl-C and `( a & b )`:** a background job inside a `( … )` subshell ignores SIGINT, so with
  `(tg-copy & clip)` Ctrl-C stops only `clip.mjs` and the keyd binding stays. Use the form above (`tg-copy.sh` in the
  foreground, `clip.mjs` as a job). If it did stay: `keyd bind reset`.
- While bound, Ctrl+D is taken in every window (terminal EOF too).

## View

```sh
python3 -m http.server 8765      # ES modules + fetch need http, not file://
# http://localhost:8765/?doc=all/c3&theme=gruvbox      (moon icon, top right: theme select)
```

- **Themes** (from `~/.local/share/omarchy/themes/*/colors.toml`, `src/themes.css`): dark `ristretto` (default), `tokyo-night`, `gruvbox`, `osaka-jade`; light `rose-pine`, `flexoki-light`. Pick with the moon icon (top right); the choice is remembered (`localStorage`), `?theme=` overrides once.
- **Nav**: one pill per doc (`?doc=<分类>/<书名>`), grouped by category label. Wheel over the nav = previous / next doc. Drag the bottom edge to set the height in rows (double-click: 1 row; remembered). The tail shows **余下N项** (pills not visible); click to expand / collapse (animated, ≤60vh).
- **Search**: `Ctrl K` focuses the box; titles complete via `<datalist>`; Enter opens the exact or first partial match.
- `<details>` = expandable quote, clamped to 4 lines with fade + chevron, animated open *and* close. Expanding adds ≤3 lines → starts expanded; more → starts folded and counts toward the TLDR pill. `open` = starts expanded; `<summary>` = title.
- **TLDR** (pill before 收起): `TLDR:N 隐去长段` hides the bodies of the N folded long blocks on the page (title and chevron stay); off by default; remembered (`localStorage` `mdv.tldr`). Default-open blocks are exempt.
- `#tag`, `#id:123`, `#pic:3` render as pills; `#id:N` links to `T_ME`. `#q:N` (quoted message id) is a pill that opens the doc whose first tag is `#id:N` (same as its nav pill); if that doc isn't collected it opens the Telegram message via `T_ME`, dimmed. `?T_ME=https://t.me/dsuse/23927` overrides the config.
- `src/md.js`: `m(MdView, {src})`. Sample docs: `doc/all/c3…c6.md`.
