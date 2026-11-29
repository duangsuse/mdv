// Small header widgets.
import { app, T, THEMES, LIGHT, titleOf, catOf, text, search, coarse, PIN, XREF, transition } from './store.js'
import { docItem, menu, locate, scrollPreview, flash } from './kit.js'
import { foldedCount } from './md.js'
import { tldrMain, openSetup } from './chat.js'

// bulb flicker (CSS @keyframes bulb): the page when switching to a dark theme (light ones are already "on"), TLDR + the blocks it fades
const flick = cls => flash(document.documentElement, cls)
// TLDR. Desktop: click = the toggle, right click = chat setup. Phones (touch) are the other way round: tap = the chat (setup / fullscreen: tldrMain in chat.js), long press = the toggle
let hold = 0, held = false
const toggle = () => { app.tldr = !app.tldr; flick('tflick') }
export const Tldr = { view: () =>
  m('button.pill.tldr', { class: app.tldr ? 'on' : '', title: '隐去长段:折叠的长块变透明 · 右键:Chat 设置'.T,
    onclick: () => { if (held) return held = false; coarse.matches ? tldrMain() : toggle() },
    oncontextmenu: e => { e.preventDefault(); if (!coarse.matches) openSetup() },
    onpointerdown: e => { held = false; clearTimeout(hold); if (e.pointerType !== 'mouse') hold = setTimeout(() => { held = true; toggle(); m.redraw() }, 450) },   // touch / pen: long press
    onpointerup: () => clearTimeout(hold), onpointerleave: () => clearTimeout(hold), onpointercancel: () => clearTimeout(hold) },
    `TLDR:${foldedCount()}`) }

export const More = { view: () => (app.hiddenCount > 0 || app.drawer) &&
  m('button.more', { title: '展开全部分类'.T, onclick: () => app.drawer && app.sticky ? app.drawer = false : app.expandAll() },
    app.drawer ? '收起'.T : T`余下${app.hiddenCount}项`) }

// Ctrl K: title + full-text search ("#…" = titles only, "##分类 …" inside a category, "##pin …" inside the pinned docs). Results are a menu (kit.js) under the box; each hit is a docItem:
// hovering previews it (scrolled to the hit), Ctrl+hover pins it (sweep to pick several), Enter / click replaces the left pane.
// Focusing starts loading every source (lazy init), so there is nothing to build up front.
const mark = ({ snip, w }) => snip.split(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i'))
  .map((s, i) => i % 2 ? m('mark', s) : s)
export const focusSearch = q => { const s = document.querySelector('.search'); if (q != null) app.q = q; s.focus(); if (q == null) s.select() }   // Ctrl K · a #tag in a document
export const Search = () => {
  let focused = false
  const list = menu(0)
  const anim = fn => focused && app.q.trim() ? transition(fn) : fn()            // the results pop in / out (a view transition) when they appear or vanish
  const close = (animate = true) => { animate ? anim(() => focused = false) : focused = false; app.unhover(); if (app.q.trim() && !/^##\S*$/.test(app.q)) app.lastQ = app.q.trim() }   // the query left behind: chat >>N injects its results
  const go = h => {
    if (h.cat) { app.q = `##${h.cat} `; list.reset(); return }             // a completed category: carry on typing the terms (the box keeps the focus)
    close(false); app.searched = [h.k, ...app.searched.filter(k => k !== h.k)].slice(0, 10); app.promote(h.k); app.q = ''; document.activeElement.blur() }
  const row = (h, at) => h.cat
    ? m('button.res', { key: '##' + h.cat, ...at }, m('.rt', '##' + h.cat, m('span.rc', h.cat === PIN ? T`已固定 ${app.pins.length} 篇` : h.cat === XREF ? T`被引用` : app.idx[h.cat].length)))
    : m('button.res', { key: h.k, title: 'Ctrl+悬停:固定 / 选为上文'.T,
        ...docItem(h.k, { cls: at.class, enter: at.onpointerenter, pick: at.onclick, found: () => h.w && locate(h.k, h.w) }) },
      [m('.rt', titleOf(h.k), m('span.rc', catOf(h.k))), h.snip && m('.rs', h.w ? mark(h) : h.snip)])
  return { view() {
    const q = app.q, typing = /^##(\S*)$/.exec(q)                // "##" + a partial name: complete the category (##pin = the pinned docs, first)
    const hits = !focused ? [] : typing
      ? [...app.pins.length ? [PIN] : [], XREF, ...Object.keys(app.idx)].filter(c => c.toLowerCase().includes(typing[1].toLowerCase())).map(cat => ({ cat }))
      : search(q).slice(0, q.startsWith('#') ? 40 : 12)
    return m('.searchbox', [
      m('input.search', { type: 'search', value: q, placeholder: focused ? '搜索时移到这下滚'.T : 'Ctrl K #本站'.T, autocomplete: 'off', name: 'q',
        onwheel: scrollPreview,                                                          // wheel on the box = wheel on the preview
        oninput: e => { const v = e.target.value, edit = () => { app.q = v; list.reset() }   // (read now: a redraw before the transition's callback would reset the box)
          focused && !!v.trim() !== !!app.q.trim() ? transition(edit) : edit() },
        onfocus: () => { focused = true; app.docs.forEach(text) },
        onblur: close,
        onkeydown: e => { if (!list.key(e, hits, go) && e.key === 'Escape') anim(() => { app.q = ''; e.target.blur() }) }  }),
      focused && q.trim() && list.view({ items: hits, pick: go, row, empty: m('.none', '无结果'.T) }) ]) } } }

// NAV_LOGOS: markdown links whose text may be a Font Awesome icon — [:weibo:](url) is a brand icon, [:!rss:](url) a solid one
export const Logos = { view: () => app.site.logos && m('nav.logos', [...app.site.logos.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)].map(([, label, href]) => {
  const icon = /^:(!?)([\w-]+):$/.exec(label)
  return m('a', { href: href || null, target: '_blank', rel: 'noopener', title: icon ? icon[2] : label },
    icon ? m('i', { class: `fa-${icon[1] ? 'solid' : 'brands'} fa-${icon[2]}` }) : label) })) }

export const Theme = { view: () => m('label.theme', { title: 'theme' }, [
  m('svg', { viewBox: '0 0 24 24' }, m('path', { d: 'M12 3a9 9 0 1 0 9 9c0-.5 0-.9-.1-1.3A5.5 5.5 0 0 1 13.3 3.1 9 9 0 0 0 12 3z' })),
  m('select', { name: 'theme', value: app.theme, onchange: e => { app.theme = e.target.value; if (!LIGHT.includes(app.theme)) flick('flick') } },
    THEMES.map(t => m('option', { value: t, selected: t === app.theme }, (LIGHT.includes(t) ? '☀ ' : '☾ ') + t))) ]) }
