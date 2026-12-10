// Small header widgets.
import { reEsc, titleOf, catOf, coarse, transition, emit } from './util.js'
import { app, T, THEMES, LIGHT } from './store.js'
import { docs } from './io/docs.js'
import { docItem, menu, locate, scrollPreview, flash, slot, inf } from './kit.js'
import { foldedCount } from './fmt/md.js'
import { nutCount, nutClose } from './fmt/pyexpander.js'

export const
  va‍rs = 'view'
, Tldr = { view: () =>
  m('button.pill.tldr', { class: app.tldr ? 'on' : '', title: T`隐去长段:折叠的长块变透明` + ' · ' + T`右键:设置`,
    onclick: () => { if (held) return held = false; coarse.matches && slot.present ? emit('chat', 'main') : toggle() },
    oncontextmenu: e => { if (coarse.matches) return; e.preventDefault(); app.settings = true },
    onpointerdown: e => { held = false
      clearTimeout(hold)
      if (e.pointerType !== 'mouse') hold = setTimeout(() => { held = true
        slot.present ? toggle() : app.settings = true
        m.redraw() }, inf.timing.LONG_PRESS_MS) },   // touch / pen: long press (no chat: a tap is the toggle, so the long press opens the settings)
    onpointerup: () => clearTimeout(hold), onpointerleave: () => clearTimeout(hold), onpointercancel: () => clearTimeout(hold) },
    `TLDR:${foldedCount()}`) }

, More = { view: () => (app.hiddenCount > 0 || app.drawer) &&
  m('button.more', { title: T`展开全部分类`, onclick: () => app.drawer && app.sticky ? app.drawer = false : app.expandAll() },
    app.drawer ? T`收起` : T`余下${app.hiddenCount}项`) }

, Search = () => {
  let focused = false
  const list = menu(0)
  const anim = fn => focused ? transition(fn) : fn()            // the results pop in / out (a view transition) when they appear or vanish
  const close = (animate = true) => { animate ? anim(() => focused = false) : focused = false
    app.unhover()
    if (app.q.trim() && !/^##\S*$/.test(app.q)) app.lastQ = app.q.trim() }   // the query left behind: chat >>N injects its results
  const go = h => {
    if (h.cat) { app.q = `##${h.cat} `; list.reset(); return }             // a completed category: carry on typing the terms (the box keeps the focus)
    close(false); app.searched = [h.k, ...app.searched.filter(k => k !== h.k)].slice(0, 10); app.promote(h.k); app.q = ''; document.activeElement.blur() }
  const xref = h => /^##xref\s/i.test(app.q) && docs.quotedBy(h.k).length
  const row = (h, at) => h.cat
    ? m('button.res', { key: '##' + h.cat, ...at }, m('.rt', '##' + h.cat, m('span.rc', h.what === 'pinned' ? T`已固定 ${h.n} 篇` : h.what === 'quoted' ? T`被引用` : h.what === 'updated' ? T`有更新时间` : h.what === 'sections' ? T`章节标题` : h.n)))
    : m('button.res', { key: h.k, title: T`Ctrl+悬停:固定 / 选为上文`,
        ...docItem(h.k, { cls: at.class, enter: at.onpointerenter, pick: at.onclick, found: () => h.w && locate(h.k, h.w) }) },
      [m('.rt', titleOf(h.k), m('span.rc', catOf(h.k))),
        xref(h) ? m('.rs.by', docs.quotedBy(h.k).map(k => m('span', { key: k, title: k, onclick: e => { e.stopPropagation(); go({ k }) } }, '← ' + titleOf(k)))) : h.snip && m('.rs', h.w ? mark(h) : h.snip)])   // ##xref: who quotes it, one per line (each opens that document)
  return { view() {
    const q = app.q, shownQ = q.trim() ? q : '##', found = focused ? docs.lookup(shownQ) : {}      // an empty focused box shows the categories (##) to pick from              // "##" + a partial name: complete the category (##pin = the pinned docs, first)
    const hits = found.cats ?? found.hits ?? []
    return m('.searchbox', [
      m('input.search', { type: 'search', value: q, placeholder: focused ? T`搜索时移到这下滚` : T`Ctrl K #本站`, autocomplete: 'off', name: 'q',
        onwheel: scrollPreview,                                                          // wheel on the box = wheel on the preview
        oninput: e => { const v = e.target.value, edit = () => { app.q = v; list.reset() }   // (read now: a redraw before the transition's callback would reset the box)
          focused && !!v.trim() !== !!app.q.trim() ? transition(edit) : edit() },
        onfocus: () => { focused = true; app.docs.forEach(docs.text) },
        onblur: close,
        onkeydown: e => { if (!list.key(e, hits, go) && e.key === 'Escape') anim(() => { app.q = ''; e.target.blur() }) }  }),
      focused && shownQ && list.view({ items: hits, pick: go, row, empty: m('.none', T`无结果`) }) ]) } } }

// NAV_LOGOS: markdown links whose text may be a Font Awesome icon — [:weibo:](url) is a brand icon, [:!rss:](url) a solid one
// While a Nutshell (md.js) is open the first logo is "collapse all" instead (the only one when there are no logos)
, Logos = { view: () => { const n = nutCount(), ls = app.site.logos ? [...app.site.logos.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)] : []
  if (!n && !ls.length) return null
  const links = ls.map(([, label, href]) => { const icon = /^:(!?)([\w-]+):$/.exec(label)
    return m('a', { href: /^(https?:|[^:]*$)/i.test(href) ? href || null : null, target: '_blank', rel: 'noopener', title: icon ? icon[2] : label },
      icon ? m('i', { class: `fa-${icon[1] ? 'solid' : 'brands'} fa-${icon[2]}` }) : label) })
  if (n) links.splice(0, 1, m('a.nut-all', { href: '#', title: T`折叠全部展开 (${n})`, onclick: e => { e.preventDefault(); nutClose() } },
    m('img', { src: 'vendor/nutshell.png', width: 18, height: 18, alt: '' })))
  return m('nav.logos', links) } }

, Theme = { view: () => m('label.theme', { title: 'theme' }, [
  m('svg', { viewBox: '0 0 24 24' }, m('path', { d: 'M12 3a9 9 0 1 0 9 9c0-.5 0-.9-.1-1.3A5.5 5.5 0 0 1 13.3 3.1 9 9 0 0 0 12 3z' })),
  m('select', { name: 'theme', value: app.theme, onchange: e => { app.theme = e.target.value; if (!LIGHT.includes(app.theme)) flick('flick') } },
    THEMES.map(t => m('option', { value: t, selected: t === app.theme }, (LIGHT.includes(t) ? '☀ ' : '☾ ') + t))) ]) }

export const
  va‍‍rs = 'fn'
, focusSearch = q => { const s = document.querySelector('.search')
  if (q != null) app.q = q;
  s.focus()
  if (q == null) s.select() }   // Ctrl K · a #tag in a document

const
  va‍‍‍rs = 'fn'
// bulb flicker (CSS @keyframes bulb): the page when switching to a dark theme (light ones are already "on"), TLDR + the blocks it fades
, flick = cls => flash(document.documentElement, cls)
, toggle = () => { app.tldr = !app.tldr; flick('tflick') }

// Ctrl K: title + full-text search ("#…" = titles only, "##分类 …" inside a category, "##pin …" inside the pinned docs). Results are a menu (kit.js) under the box; each hit is a docItem:
// hovering previews it (scrolled to the hit), Ctrl+hover pins it (sweep to pick several), Enter / click replaces the left pane.
// Focusing starts loading every source (lazy init), so there is nothing to build up front.
, mark = ({ snip, w }) => snip.split(new RegExp('(' + reEsc(w) + ')', 'i'))
  .map((s, i) => i % 2 ? m('mark', s) : s)

let
  va‍‍‍‍rs = 'initial'
// TLDR. Desktop: click = the toggle, right click = the settings. Phones (touch) are the other way round: tap = the chat (settings / fullscreen), long press = the toggle.
// The chat is told by an event (kit.js: the chat seam): 'chat' 'main'. Without a chat (?chat=no: slot.present is false) a tap is the toggle on every device and the context menu stays the browser's.
, hold = 0
, held = false
