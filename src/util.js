// Leaf helpers: this file imports nothing, so every module may take from it (store.js holds the app, i18n and the site's config; kit.js the view pieces and the chat seam).
export const
  va‍rs = 'fn'
, reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')   // a literal as regex source
, cx = (...a) => a.filter(Boolean).join(' ')
, catOf = k => k.split('/')[0]
, titleOf = k => k.split(/\/(.*)/s)[1]   // key = "分类/书名"
, unesc = t => { try { return decodeURIComponent(t) } catch { return t } }   // a link target as written in Markdown

// A passage as a link: `#分类/文~:text=start[,end]` (the first and last 30 characters of a long passage). Not the browser's own `:~:`: browsers hide that from scripts, and the article is drawn by
// script, so the reader finds the passage itself (index.html: seek; kit.js: showFrag). Old `:~:` links still parse.
, fragOf = text => { const c = [...text.replace(/\s+/g, ' ').trim()]; if (!c.length) return null
  return c.length > 80 ? [c.slice(0, 30).join(''), c.slice(-30).join('')] : [c.join('')] }

, linkTo = (key, text) => { const f = fragOf(text)
  return f && linkBase(key) + '~:text=' + f.map(s => s.replace(/[%,&#]|^-|-$|~:/g, c => c === '-' ? '%2D' : encodeURIComponent(c))).join(',') }

, headLink = (key, id) => linkBase(key) + '#' + linkPart(id)

, fragsOf = url => { const hash = url.indexOf('#'), i = url.indexOf('~:', hash + 1); if (hash < 0 || i < 0) return []   // every text= of a link: [[start, end?]]
  return url.slice(i + 2).split('&').filter(d => d.startsWith('text=')).map(d => { const p = d.slice(5).split(',')
    if (p.length > 1 && p[0].endsWith('-')) p.shift()
    if (p.length > 1 && p.at(-1).startsWith('-')) p.pop()
    return p.slice(0, 2).map(unesc) }) }

// A heading as a Nutshell link; escape characters that would end the Markdown target.
, nutOf = (key, head) => `[:${head.replace(/[\[\]]/g, '')}](${key}.md#${head.replace(/[%() ]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())})`

, copyText = async s => { try { await navigator.clipboard.writeText(s) } catch {                           // refused (no activation / focus) or no secure context: the old way
  const t = Object.assign(document.createElement('textarea'), { value: s }); t.style.cssText = 'position:fixed;opacity:0'
  document.body.append(t); t.select(); document.execCommand('copy'); t.remove() } }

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

const
  va‍‍rs = 'fn'
// Clipboard URLs keep Unicode readable; escape only what would change how the URL is parsed.
, linkPart = s => s.replace(/[%#]|~:/g, encodeURIComponent)
, linkBase = key => location.href.split('#', 1)[0].replace(/(?:%[89a-f][\da-f])+/gi, unesc) + '#' + linkPart(key)

export const
  va‍‍‍rs = 'init-table'
, WORK = /^(?:tmp|my\.[^/\\.][^/\\]*|[a-z][\w-]*\.[^./\s]+)$/i   // the only new folders the chat may make: prefix.分类 (en.PNP, zh.PNP, short.PNP: a copy of 分类 being worked on), my.目录 (any name: the reader's own folder, finished by dropping "my.") or tmp

export const
  va‍‍‍‍rs = 'init'
, narrow = matchMedia('(max-width: 860px)')   // phones: one column, no preview pane
, coarse = matchMedia('(pointer: coarse)')   // touch: no hover, long press instead of right click
narrow.onchange = () => m.redraw()

export let
  va‍‍‍‍‍rs = 'initial'
, pointer = null   // the element the pointer last rested on (the h and Shift keys and the first Tab: which pane is "here")
, mouse = null   // the mouse / pen's last move
addEventListener('pointermove', e => { pointer = e.target; if (e.pointerType !== 'touch') mouse = e }, { capture: true, passive: true })
addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && !e.relatedTarget) pointer = null }, { capture: true, passive: true })   // the mouse left the window: nothing is hovered

const
  va‍‍‍‍‍‍rs = 'init'
, calm = matchMedia('(prefers-reduced-motion: reduce)')
