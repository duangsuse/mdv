# mdv — Essay & Notes Reader

A dual-pane reader built for long-form essays and note collections: instant hover preview, site-wide full-text search, one-click long-quote hiding, plus built-in AI reading companion and batch rewriting/translation workflows.

[中文](README.zh.md)

## Reading Experience

- **Dual-pane reading & instant preview**: Focus on the current article in the left pane; hover top bar pills, category drawer items, or search results to preview immediately in the right pane. Mouse wheel scrolls the right pane while hovering, preserving scroll positions.
- **Nav bar & category drawer**: A single top row keeps your 5 most recently read articles and Ctrl-pinned articles.
  - Automatically switches to a single-pane layout on mobile. Move the pointer to the blank space on the right side of the nav bar to drop down the category drawer (move away to close).
  - Both panes are resizable; drag the bottom edge of the drawer to adjust rows per column (double-click the handle to reset to 4 rows).
- **Rich full-text search (`Ctrl+K` / `⌘+K`)**: Multi-term full-text search; hovering a result previews it in the right pane and scrolls straight to the matched passage.
  - `# term`: search titles only (space after `#`)
  - `##category term`: search within a specific category (type `##` to autocomplete categories)
  - `##pin term`: search only among pinned articles
  - `##xref`: the articles other articles quote with `#q:ID` or a Nutshell link `[:term](category/doc.md#heading)`, with who points at them and which sections the links open. Order: articles whose own text links to itself (`[:term](#heading)`), then `#q:` quotes, then links from other articles; most quoted first within each. `##xref term` searches among them, and the term may also name a quoting article or an opened section (reverse lookup)
  - `##dt`: the articles whose first line carries `#dt:YYYYMMDD` (updated that day), newest first; `##dt term` searches among them
  - `#tag` pills in the body are clickable; `#q:ID` points to the quoted article in the collection (dimmed if not collected); `#id` opens the source link resolved via `?T_ME=…`
- **Batch organization**: Hold `Ctrl` (`⌘` on macOS) and sweep across nav pills, drawer items, or search results to batch-pin or unpin. Pinning keeps articles already in the bar in place and adds others on the left. Pinned articles are automatically added to the AI chat context.
- **Keyboard & progress**: `[` `]` step through the bar in display order, `j` `k` the previous / next article of the current category, `n` opens or closes the `TLDR` `j` `k` `m` box at the mouse (`Esc` closes it too), `m` floats `Ctrl+K` at the mouse (the field above the pointer, results under it). Switching articles keeps the query and the selected result (`m` `↓` `Enter` reads on). These shortcuts don't fire while typing. Pills and drawer rows fill from the left as you read (the position you left it at, as remembered for scrolling); an article shorter than one screen counts as read once it stayed open (tab visible) for its expected reading time, shown at the right of each drawer row; a bare `>>rm` forgets all of it.
- **Copy links**: In the `n` box, the Nutshell icon copies `[:标题](分类/文章.md#标题)` Markdown links. 🍺 copies a `site/#分类/文章#标题-ID` URL to the first selected heading, or a passage URL if only a single line of body text is selected. The URL keeps Unicode readable and can be pasted into the address bar.
- **Page hints**: Press `F1` to show short bubbles for visible tooltips, including abbreviations, once per distinct tooltip. Hover a bubble to read the full text; click anywhere to dismiss.
- **TLDR skim**: Long quote blocks collapse to 4 lines by default; click to expand or fold. Click `TLDR:N` in the top bar (long-press on mobile) to fade out all folded long blocks and skim the main text. On a touch screen, double-tap the article for a small floating box with `TLDR`, `j`, `k` and `m`.
- **Themes**: Click the moon icon (top right) to switch between 5 dark themes (`ristretto` 🌉, `tokyo-night` 🌊, `gruvbox` 🏙, `osaka-jade` 🏞, `rice-dark` 🌆) and 4 light themes (`bright-white` 📔, `rustbook` 🫟, `rice-paper` 🌅, `glacier` 📘); your choice is saved automatically.

## Example Workflows

### 1. Cross-read multiple articles with a question

1. Press `Ctrl+K` to search keywords, sweep the pointer over the results to preview matched passages in real time in the right pane, and scroll directly with the mouse wheel.
2. Hold `Ctrl` and sweep across the most relevant articles to pin them in one go (or enter `>>3` to inject the top 3 search results).
3. Click to open the primary article; select a key passage and double-press `Ctrl+C` to ask follow-up questions, then click line-number anchors in replies to cross-check across articles.
4. **Once the conversation reaches a valuable conclusion, enter `>>good` to formally archive it as that article's companion note.**

### 2. Batch-translate or distill a category into a standalone edition

1. Right-click `TLDR` to open your local collection folder and enter Chat.
2. Ask the AI to translate or distill the target category — it creates a staging folder first (e.g., `en.<category>`, `short.<category>`) and writes articles one by one. New docs appear in the drawer immediately for side-by-side comparison, and unwanted edits can be reverted in one click from the changes panel at the top right.
3. Once satisfied, tell the AI you are done and click to approve.
4. The staging folder is automatically organized into a standalone document set (e.g., `doc-en/`, `doc-short/`). You can then switch the docs folder in settings or switch editions directly via URL.

### 3. Process articles one by one with `>>md` (AI summaries)

1. Enter in the chat box: `>>md Summarize the core argument in three sentences and point out the most debatable premise`.
2. Open an unprocessed article from the drawer or top bar — the AI automatically generates the summary; follow up on anything interesting at any time.
3. After finishing a batch, enter `>>md` to turn auto-send off (reloading the page also resets it).

## AI Companion & Editing

Continue a single topic across multiple articles. Press `Ctrl+J` to start fresh; the 8 most recent topics remain in the menu at the top left of the chat. `>>good <title>` saves the first conversation as `chat/category/article.md`, then new conversations as `article-1.md`, `article-2.md`, and so on, with the title on the first line. The numbered list stops at the first missing number, which the next new save fills once `article.md` exists. Saving a conversation reopened from an earlier `>>good` archive in `chat/` updates that file. Click a saved conversation's title and reading time to open the file. Use the recent topics menu to resume unsaved turns. An older unnumbered archive, when it is the only one, still opens as a read-only preview with a Continue button. Topics in `?mdChat=` are also listed, and the opened folder's `chat/` takes precedence over matching site files.

On desktop, **right-click `TLDR`** (on mobile, tap `TLDR`) to open Settings (reading fonts, column width and text size; below them the Chat part): enter an API token (OpenRouter `sk-or-…`, ZenMux `sk-payg-…`/`sk-subs-…`, or the Magpie app on this machine `sk-magpie-…`, which listens on `127.0.0.1:3425`) to enable, or click **Try mock mode** for zero-config testing.

**To save chats, edit articles, or batch-generate new documents, open your local collection folder in a Chromium-based browser.**

- **Safe edits & revert**: Before overwriting existing articles or reorganizing folders, the AI shows a confirmation bar (left-click to approve, right-click to deny). All session changes are summarized in `+a −b` at the top right of the chat pane — click to inspect per file, revert a single file, or revert all.
- **Passage quotes & bidirectional anchors**:
  - Select body text and double-press `Ctrl+C`: the passage (with its line anchor; also works on a selection inside a chat reply) is only put into the draft box — nothing is sent until you press Ctrl+Enter.
  - Click `[L12-L18]` anchors in replies to jump back and highlight the matching passage in the left pane (opens the article automatically when referencing another doc).
  - Right-click any paragraph in the body (with no text selected) to flash the matching reference in the chat pane; right-click again to cycle to the next occurrence.
- **Nutshell sections**: Click `h` at the bottom of an expanded section to fold it, or press `h` while its button is visible, even if the original link has scrolled out of view.
- **Nutshell notes**: Right-click a temporary term or its expanded note to keep it open and show **Save as footnote**. Saving also marks the term as `[:term]` in the article, so it still opens after the glossary is cleared. This works for both `set-nutwords` glossary notes and on-demand AI answers; an open local collection folder is required.
- **Input & controls**: `Enter` sends, `Shift+Enter` enters the multiline draft area; sending while generating automatically queues your next message.
- Double-click a message to copy (for a reply with anchors, a colour-coded overlay shows where each anchor points in the document until you scroll); click your own sent message to edit and resubmit; with the pointer over the chat, hold `Shift` to temporarily fold AI replies and tool calls for easier review of your prompts (click one of yours to keep its place; `Shift+C` copies all your messages). Run `>>shift`, then tap one of your messages to unfold in place. Run `>>shift` again instead to copy all your messages and unfold. `Shift+[` / `Shift+]` jump directly to your previous / next prompt without needing to fold first.
- On desktop, the commands above `>>good` are hidden from suggestions by default. On touch screens, model choices (`>>sw`) and commands below `>>good` are hidden, while `>>shift` and `>>set` stay visible. `>>unfold` shows hidden suggestions until `Ctrl+J` starts a new topic. You can still type hidden commands directly.
- **Common `>>` commands** (type `>>` in the input box to pick directly):
  - `>>L` / `>>M` / `>>H` / `>>X` / `>>Y`: set reasoning effort (append a question for one turn; send alone to set as default, send again to clear)
  - `>>sw <name>`: switch model (`neon`, `astra`, `haiku`, `dpsc`); an id it has not seen (`>>sw vendor/model`) is remembered like a prompt, and `>>rm sw <name>` removes any model, presets included
  - `>><custom prompt>`: save a frequent instruction to the quick list for reuse. An empty list offers **Continue** and **Generate a list of Nutshell questions**. `>>rm <prompt>` deletes a saved prompt; a bare `>>rm` forgets reading progress

## Self-Hosting & Site Admin

### Run & Deploy

Any static file server works (must be served over HTTP; cannot be opened via `file://`):

```sh
python3 -m http.server 8765
#http-server -p 8765 -c 1 &
# Open http://localhost:8765/
```

With offline caching enabled, the app and the documents (up to 400) are available offline after the first visit; the CDN pieces (katex, mermaid, Chinese and icon fonts) are cached once used after that. Only `index.json` is revalidated in the background during normal reading. Clicking the site's navigation logo silently refreshes the current article and its index and clears the article's saved-chat cache, without interrupting reading or changing local chat files. App files change only on upgrades, all at once; run `git config core.hooksPath .githooks` once per clone. Images share a 20 MB cache that evicts the oldest entries first; fonts are never evicted.

**Single file**: `./tools/pkg.sh` writes `chat/mdv.htm` (~1.0 MB: all code, styles, Latin fonts and `*.tsv` inline, plus a copy of `sw.js`); put it beside `doc/`. Offline caching needs `sw.js` next to the page: the settings' "Offline sw.js" row (right-click `TLDR`) shows whether the site's and the opened folder's `sw.js` are this version, and its button writes it (open the site's folder). katex, mermaid, the Chinese fonts and the icon font still load from the CDN on demand, pinned and SRI-checked. Without WebGPU, code blocks are coloured by sugar-high (from ```py / ```bash / ```yml…, guessed when untagged).

Common URL parameters:

- `#category/title`: open a specific article directly
- `?lang=en`: switch UI language (follows browser language by default; reads `<lang>.tsv` from the root directory: a `key⇥disp⇥lit` header, then one line per UI string, looked up by `lit` (the Chinese source text; `{}` marks a slot); `key` is only a 7-char hash for lining languages up; `node tools/fira-js tsv` lists the literals and checks every `*.tsv` (exit 1 on untranslated ones), `--write` syncs the files, `--watch` keeps keys right and adds rows for new literals while you edit `disp`; `fira-js check` runs the same check)
- `?mdRoot=doc-{}`: set the docs directory (`{}` tries language-specific folders such as `doc-en/` and falls back to `doc/`). `?mdRoot=/~gh/user/repo/doc/` reads from GitHub, with `<lang>.tsv` at the repo root. `mdroot`, `gh/…`, and `repo@ref` are still supported.
- `?mdChat=/~gh/user/repo/chat/`: try this directory first for saved topics. A site path like `/topics/` also works. This does not change where `>>good` saves.
- `?chat=google/gemini-4-neon`: set the default chat model
- `?chat=no`: leave the chat out entirely (its code and stylesheet are not loaded, though the offline cache still keeps a copy), leaving just the reader; on phones a tap on TLDR then simply toggles it
- `?T_ME=https://t.me/dsuse/23927`: temporarily override the source message link template (only `#id:N` uses it; default `t.me/wtf/1`)

### Collect Messages from Telegram Desktop

```sh
T_ME=https://t.me/dsuse/23927 ./tools/clip.mjs & ./tools/tg-copy.sh; kill %1
```

Once running, hover over a message in Telegram Desktop and press **Ctrl+D**: the script right-clicks to copy the message link and body in sequence, saves to `doc/<category>/<title>.md` (overwriting matching titles), and prepends `#id:ID #pic:N` to the body.

A message must contain a **title** to be collected, in either of two formats:

- First line contains `《Title::Category》` anywhere: that title line is removed on save (pure `#tag` lines before it are kept in the body).
- Text ends with `##Title::Category` (no space after `##`): that marker is removed on save.
- Omitting `::Category` defaults to `all`.

Press **Ctrl+C** when finished collecting; the script regenerates `doc/index.json`. If offline caching is active, click the site's navigation logo to refresh the cache in the background, then reload to see the changes. Otherwise, just press F5.

**Setup & Notes:**

- ⚠️ Context menu positions vary depending on whether text is selected: defaults to `LINK=5 TEXT=2`; when no text is selected, run `LINK=6 TEXT=5 ./tools/tg-copy.sh`. Change the trigger hotkey with `./tools/tg-copy.sh control.f1`.
- ⚠️ While active, `Ctrl+D` is captured in all windows (including terminal EOF).
- Requires `keyd` ≥ 2.4, `wl-clipboard`, and `node` ≥ 20. For first-time use, add your user to the `keyd` group (`sudo usermod -aG keyd $USER`, then re-login) or run with `sudo`.

### Site Configuration (`doc/index.json`)

**String keys** are site configuration options; **array keys** are categories and their lists of article titles:

```json
{
  "TI": "My Collection",
  "T_ME": "https://t.me/dsuse/0",
  "NAV_LOGOS": "[:telegram: TG - Community](https://t.me/dsuse) [:!rss: RSS - Subscribe](https://example.com/rss.xml)",
  "Essays": ["Article One", "Article Two"]
}
```

- `TI`: webpage title suffix.
- `T_ME`: any Telegram link, used to resolve `#id:N` and uncollected `#q:N` links.
- `NAV_LOGOS`: the top bar shows only the last icon you chose (initially the first). Click it to show the list, then select a link to open it in a new tab.

Write each link as `[:icon-name: Name - Description](url)`. The description is optional. A bare icon uses its icon name as the label. Icons default to [Font Awesome Brands](https://icones.js.org/collection/fa-brands); prefix the name with `!` for a solid icon, e.g. `[:!rss: RSS - Subscribe]`.
