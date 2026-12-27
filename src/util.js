// Leaf helpers: this file imports nothing, so every module may take from it (store.js holds the app, i18n and the site's config; kit.js the view pieces and the chat seam).
export const
  va‍rs = 'fn'
, reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')   // a literal as regex source
, cx = (...a) => a.filter(Boolean).join(' ')
, catOf = k => k.split('/')[0]
, titleOf = k => k.split(/\/(.*)/s)[1]   // key = "分类/书名"
, mouseAt = () => mouse ? [mouse.clientX, mouse.clientY] : [innerWidth / 2, innerHeight / 3]   // where the mouse rests (the n and m keys); before it ever moved: upper middle
// change state under a View Transition (CSS: view-transition-name on what should animate; see ui.css). Without the API it just runs.
, transition = fn => !document.startViewTransition || calm.matches ? fn() : document.startViewTransition(() => { fn(); m.redraw.sync() })
// The reader ↔ chat events (kit.js: the chat seam): DOM CustomEvents "mdv:<type>" on window.
, emit = (type, detail) => dispatchEvent(new CustomEvent('mdv:' + type, { detail }))
, on = (type, fn, opts) => addEventListener('mdv:' + type, e => fn(e.detail), opts)
// A file the page carries itself (tools/pkg.sh embeds sw.js and the *.tsv as <script type=text/plain data-file=…>): its text; null in the unbundled app
, embedded = name => document.querySelector(`script[type="text/plain"][data-file="${CSS.escape(name)}"]`)?.textContent ?? null
// CDN pieces pinned by exact version and checked by hash (SRI, integrity = sha384 of the file): a stylesheet added once · a classic script, loaded once per call site (its promise)
, sheet = (href, integrity) => { if (!document.querySelector(`link[href="${CSS.escape(href)}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href, integrity, crossOrigin: 'anonymous' })) }
, script = (src, integrity) => new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src, integrity, crossOrigin: 'anonymous', onload: ok, onerror: () => no(new Error('not loaded (network or SRI): ' + src)) })))

export const
  va‍‍rs = 'init-table'
, WORK = /^(?:tmp|my\.[^/\\.][^/\\]*|[a-z][\w-]*\.[^./\s]+)$/i   // the only new folders the chat may make: prefix.分类 (en.PNP, zh.PNP, short.PNP: a copy of 分类 being worked on), my.目录 (any name: the reader's own folder, finished by dropping "my.") or tmp

export const
  va‍‍‍rs = 'init'
, narrow = matchMedia('(max-width: 860px)')   // phones: one column, no preview pane
, coarse = matchMedia('(pointer: coarse)')   // touch: no hover, long press instead of right click
narrow.onchange = () => m.redraw()

export let
  va‍‍‍‍rs = 'initial'
, pointer = null   // the element the pointer last rested on (the h and Shift keys and the first Tab: which pane is "here")
, mouse = null   // the mouse / pen's last move
addEventListener('pointermove', e => { pointer = e.target; if (e.pointerType !== 'touch') mouse = e }, { capture: true, passive: true })
addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && !e.relatedTarget) pointer = null }, { capture: true, passive: true })   // the mouse left the window: nothing is hovered

const
  va‍‍‍‍‍rs = 'init'
, calm = matchMedia('(prefers-reduced-motion: reduce)')
