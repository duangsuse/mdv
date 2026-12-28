// Small header widgets.
import { reEsc, titleOf, catOf, coarse, transition, emit } from './util.js'
import { app, root, T, THEMES, LIGHT, themeLabels } from './store.js'
import { docs } from './io/docs.js'
import { sh } from './io/sh.js'
import { docItem, menu, locate, scrollPreview, flash, slot, inf } from './kit.js'
import { foldedCount } from './fmt/md.js'
import { nutCount, nutClose, nutWords, nutSweep, nutLinks } from './fmt/pyexpander.js'

export const
  va‍rs = 'view'
, Tldr = { view: () => { const nush = nutWords().size > 0
  return m('button.pill.tldr', { class: (nush ? nutCount() > 0 : app.tldr) ? 'on' : '', title: (nush ? T`展开全篇的 Nutshell 词（每词一次） / 折叠已展开的词` : T`隐去长段:折叠的长块变透明`) + ' · ' + T`右键:设置`,
    oncreate: nutSeen, onupdate: nutSeen,
    onclick: () => { if (held) return held = false; coarse.matches && slot.present ? emit('chat', 'main') : act() },
    oncontextmenu: e => { if (coarse.matches) return; e.preventDefault(); app.settings = true },
    onpointerdown: e => { held = false
      clearTimeout(hold)
      if (e.pointerType !== 'mouse') hold = setTimeout(() => { held = true
        slot.present ? act() : app.settings = true
        m.redraw() }, inf.timing.LONG_PRESS_MS) },   // touch / pen: long press (no chat: a tap is the toggle, so the long press opens the settings)
    onpointerup: () => clearTimeout(hold), onpointerleave: () => clearTimeout(hold), onpointercancel: () => clearTimeout(hold) },
    nush ? `NUSH:${seen}` : ['T', m('span.lq', app.tldr ? ';' : 'L'), `DR:${foldedCount()}`]) } }   // the L is a tiny anchor chip (chat.css: a[href^="#anchor:"]) — an easter egg (on: it turns into a ;)

, More = { view: () => (app.hiddenCount > 0 || app.drawer) &&
  m('button.more', { title: T`展开全部分类`, onclick: () => app.drawer && app.sticky ? app.drawer = false : app.expandAll() },
    app.drawer ? T`收起` : T`余下${app.hiddenCount}项`) }

, Search = () => {
  let focused = false, composing = false, kept = 0   // kept: the row that was selected when the box was left with app.lastQ
  const list = menu(0)
  const edit = v => { if (app.q !== v) { app.q = v; list.reset() } }
  const shut = () => { focused = false; spot = null }
  const close = (animate = true) => { if (animate && focused) transition(shut); else shut()
    still = null; app.unhover()
    if (app.q.trim() && !/^##\S*$/.test(app.q)) { app.lastQ = app.q; kept = list.sel } }   // the query left behind, as typed ("##分类 " needs its space to list documents again): the m key brings it back, chat >>N injects its results
  // a row that appears under a pointer that has not moved is no hover: after the m key the row picked last stays selected
  const rests = e => still && Math.hypot(e.clientX - still[0], e.clientY - still[1]) < 2
  const unmoved = (at, select) => { const enter = e => { if (rests(e)) return; still = null; at.onpointerenter(e) }
    return { ...at, onpointerenter: enter, onpointerdown: select,   // (a click without a move still selects the row it opens)
      onpointermove: e => { e.redraw = false; if (still && !rests(e)) { enter(e); m.redraw() } } } }   // the first real move hovers the row already under it
  const go = h => {
    if (h.cat) { app.q = `##${h.cat} `; list.reset(); return }             // a completed category: carry on typing the terms (the box keeps the focus)
    close(false); app.searched = [h.k, ...app.searched.filter(k => k !== h.k)].slice(0, 10); app.promote(h.k); document.activeElement.blur() }
  const xref = h => /^##xref\s/i.test(app.q) && docs.quotes(h.k).length
  const row = (h, at) => h.cat
    ? m('button.res', { key: '##' + h.cat, ...unmoved(at, at.onpointerenter) }, m('.rt', '##' + h.cat, m('span.rc', h.what === 'pinned' ? T`已固定 ${h.n} 篇` : h.what === 'quoted' ? T`被引用` : h.what === 'updated' ? T`有更新时间` : h.what === 'sections' ? T`章节标题` : h.n)))
    : m('button.res', { key: h.k, title: T`Ctrl+悬停:固定 / 选为上文`,
        ...unmoved(docItem(h.k, { cls: at.class, enter: at.onpointerenter, pick: at.onclick, found: () => h.w && locate(h.k, h.w) }), at.onpointerenter) },
      [m('.rt', titleOf(h.k), m('span.rc', catOf(h.k))),
        xref(h) ? m('.rs.by', docs.quotes(h.k).map(x => m('span', { key: x.k, title: x.k, onclick: e => { e.stopPropagation(); go({ k: x.k }) } }, '← ' + docs.quoter(x, h.k)))) : h.snip && m('.rs', h.w ? mark(h) : h.snip)])   // ##xref: who points at it (a link's sections after the title), one per line (each opens that document)
  return { view() {
    const q = app.q, shownQ = q.trim() ? q : '##', found = focused ? docs.lookup(shownQ) : {}      // an empty focused box shows the categories (##) to pick from              // "##" + a partial name: complete the category (##pin = the pinned docs, first)
    const hits = found.cats ?? found.hits ?? []
    return m('.searchbox', m('.find', { class: spot ? 'float' : '', style: spot && { '--x': spot[0] + 'px', '--y': spot[1] + 'px' } }, [
      m('input.search', { type: 'search', value: q, placeholder: focused ? T`搜索时移到这下滚` : T`Ctrl K #本站`, autocomplete: 'off', name: 'q',
        onwheel: scrollPreview,                                                          // wheel on the box = wheel on the preview
        onbeforeupdate: () => !composing,   // even unrelated redraws must leave the IME's uncommitted text alone
        oncompositionstart: e => { composing = true; e.redraw = false },
        oncompositionend: e => { composing = false; edit(e.currentTarget.value) },
        oninput: e => { if (composing || e.isComposing) e.redraw = false; else edit(e.currentTarget.value) },
        onfocus: () => { focused = true; list.sel = app.q === app.lastQ ? kept : 0; app.docs.forEach(docs.text) },
        onblur: close,
        onkeydown: e => {
          if (composing || e.isComposing || e.keyCode === 229) { e.stopPropagation(); e.redraw = false; return }
          if (!list.key(e, hits, go) && e.key === 'Escape') { e.preventDefault(); app.q = ''; e.currentTarget.blur() } } }),
      focused && shownQ && list.view({ items: hits, pick: go, row, empty: m('.none', T`无结果`), onwheel: e => { e.redraw = false; still = null } }) ])) } } }

// NAV_LOGOS: [:telegram: TG - 即时小窝](url)
, Logos = () => {
  const list = menu(), links = Array.from((app.site.logos || '').matchAll(/\[(?::(!?)([\w-]+):\s*)?([^\]]*)\]\(([^)]+)\)/g), ([, solid, icon, text, href]) => {
    const [title, note] = (text || icon || href).split(/\s+-\s+(.+)/)
    return { href, title, note, logo: () => icon ? m('i', { class: `fa-${solid ? 'solid' : 'brands'} fa-${icon}` }) : title[0] }
  }).filter(x => /^(https?:|[^:]*$)/i.test(x.href))
  const refresh = e => {
    if (e.button !== 0 || !e.target.closest('button.ttl') || !navigator.serviceWorker?.controller) return
    const k = app.left
    sh.refresh(root + 'index.json', ...(k ? [root + k + '.md'] : [])) }
  return { view() {
    const n = nutCount(), items = n ? [...links, { title: T`折叠全部展开 (${n})`, logo: () => m('img', { src: 'vendor/nutshell.png', width: 18, alt: '' }) }] : links
    const current = links.find(x => x.href === app.lastLogo) || items[0], offline = !!navigator.serviceWorker?.controller
    return (current || offline) && m('nav.logos', { onclick: refresh }, current ? list.dropdown({ items, title: current.title, label: current.logo(), pick: x => x.href ? app.lastLogo = x.href : nutClose(),
      row: (x, at) => m(x.href ? 'a.res' : 'button.res.nut-all', { ...at, tabindex: -1, ...(x.href && { href: x.href, target: '_blank', rel: 'noopener' }) },
        m('.rt', m('span', x.logo(), ' ', x.title), x.note && m('span.rc', x.note))) }) : m('button.ttl', { title: T`更新本篇和目录缓存` }, '↻')) } } }

, Theme = { view: () => m('label.theme', { title: T`主题` }, [
  m('svg', { viewBox: '0 0 24 24' }, m('path', { d: 'M12 3a9 9 0 1 0 9 9c0-.5 0-.9-.1-1.3A5.5 5.5 0 0 1 13.3 3.1 9 9 0 0 0 12 3z' })),
  m('select', { name: 'theme', 'aria-label': T`主题`, value: app.theme, onchange: e => { app.theme = e.target.value; if (!LIGHT.includes(app.theme)) flick('flick') } },
    THEMES.map(t => m('option', { value: t, selected: t === app.theme }, (LIGHT.includes(t) ? '☀ ' : '☾ ') + themeLabels[t]()))) ]) }

export const
  va‍‍rs = 'fn'
, focusSearch = q => { const s = document.querySelector('.search')
  if (q != null) app.q = q;
  s.focus()
  if (q == null) s.select() }   // Ctrl K · a #tag in a document

, searchAgain = at => { spot = still = at; app.q ||= app.lastQ; m.redraw.sync(); focusSearch() }   // the m key: Ctrl K floating where the pointer rests (`at`), the last query back (drawn first, so it is selected)

const
  va‍‍‍rs = 'fn'
// bulb flicker (CSS @keyframes bulb): the page when switching to a dark theme (light ones are already "on"), TLDR + the blocks it fades
, flick = cls => flash(document.documentElement, cls)
, toggle = () => { app.tldr = !app.tldr; flick('tflick') }
// With a glossary, NUSH counts the document's links and opens the first occurrence of each term, or folds all open boxes. Else it is TLDR.
, act = () => nutWords().size ? (nutSweep(), m.redraw()) : toggle()
, nutSeen = () => requestAnimationFrame(() => { const n = nutLinks(); if (n !== seen) { seen = n; m.redraw() } })   // counted from the DOM once the panes are drawn (a frame later): a change draws the button again

// Ctrl K: title + full-text search ("#…" = titles only, "##分类 …" inside a category, "##pin …" inside the pinned docs). Results are a menu (kit.js) under the box; each hit is a docItem:
// hovering previews it (scrolled to the hit), Ctrl+hover pins it (sweep to pick several), Enter / click replaces the left pane.
// Focusing starts loading every source (lazy init), so there is nothing to build up front.
, mark = ({ snip, w }) => snip.split(new RegExp('(' + reEsc(w) + ')', 'i'))
  .map((s, i) => i % 2 ? m('mark', s) : s)

let
  va‍‍‍‍rs = 'initial'
, seen = 0   // NUSH: how many Nutshell links the open document has
, spot = null   // where the m key opened the box [x, y]; null = in the header
, still = null   // …the same while the pointer has not moved from there
// TLDR. Desktop: click = the toggle, right click = the settings. Phones (touch) are the other way round: tap = the chat (settings / fullscreen), long press = the toggle.
// The chat is told by an event (kit.js: the chat seam): 'chat' 'main'. Without a chat (?chat=no: slot.present is false) a tap is the toggle on every device and the context menu stays the browser's.
, hold = 0
, held = false
