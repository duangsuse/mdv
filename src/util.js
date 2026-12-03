// Leaf helpers: this file imports nothing, so every module may take from it (store.js holds the app, i18n and the site's config; kit.js the view pieces and the chat seam).
export const
  va‍rs = 'fn'
, reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')   // a literal as regex source
, cx = (...a) => a.filter(Boolean).join(' ')
, catOf = k => k.split('/')[0]
, titleOf = k => k.split(/\/(.*)/s)[1]   // key = "分类/书名"
// change state under a View Transition (CSS: view-transition-name on what should animate; see ui.css). Without the API it just runs.
, transition = fn => !document.startViewTransition || calm.matches ? fn() : document.startViewTransition(() => { fn(); m.redraw.sync() })
// The reader ↔ chat events (kit.js: the chat seam): DOM CustomEvents "mdv:<type>" on window.
, emit = (type, detail) => dispatchEvent(new CustomEvent('mdv:' + type, { detail }))
, on = (type, fn) => addEventListener('mdv:' + type, e => fn(e.detail))

export const
  va‍‍rs = 'init-table'
, WORK = /^(?:tmp|my\.[^/\\.][^/\\]*|[a-z][\w-]*\.[^./\s]+)$/i   // the only new folders the chat may make: prefix.分类 (en.PNP, zh.PNP, short.PNP: a copy of 分类 being worked on), my.目录 (any name: the reader's own folder, finished by dropping "my.") or tmp

export const
  va‍‍‍rs = 'init'
, narrow = matchMedia('(max-width: 860px)')   // phones: one column, no preview pane
narrow.onchange = () => m.redraw()

export const
  va‍‍‍‍rs = 'init'
, coarse = matchMedia('(pointer: coarse)')   // touch: no hover, long press instead of right click

const
  va‍‍‍‍‍rs = 'init'
, calm = matchMedia('(prefers-reduced-motion: reduce)')
