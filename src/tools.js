// Small header widgets.
import { app, T, THEMES, LIGHT, cx, titleOf, catOf, text, search } from './store.js'
import { scrollPreview, locate } from './panes.js'
import { foldedCount } from './md.js'
import { longPress, openSetup } from './chat.js'

// bulb flicker (CSS @keyframes bulb): the page when switching to a dark theme (light ones are already "on"), TLDR + the blocks it fades
const flick = cls => { const h = document.documentElement; h.classList.remove(cls); void h.offsetWidth; h.classList.add(cls); setTimeout(() => h.classList.remove(cls), 1000) }
// right click / long press (phones) on TLDR: chat setup & fullscreen — see chat.js
const coarse = matchMedia('(pointer: coarse)'); let hold = 0, held = false
export const Tldr = { view: () =>
  m('button.pill.tldr', { class: app.tldr ? 'on' : '', title: '隐去长段:折叠的长块变透明 · 右键/长按:Chat 设置'.T,
    onclick: () => { if (held) return held = false; app.tldr = !app.tldr; flick('tflick') },
    oncontextmenu: e => { e.preventDefault(); if (!coarse.matches) openSetup() },
    onpointerdown: () => { held = false; clearTimeout(hold); hold = setTimeout(() => { held = true; longPress(); m.redraw() }, 450) },
    onpointerup: () => clearTimeout(hold), onpointerleave: () => clearTimeout(hold), onpointercancel: () => clearTimeout(hold) },
    `TLDR:${foldedCount()}`) }

export const More = { view: () => (app.hiddenCount > 0 || app.drawer) &&
  m('button.more', { title: '展开全部分类 · 向上甩收回'.T, onclick: () => app.drawer && app.sticky ? app.drawer = false : app.expandAll() },
    app.drawer ? '收起'.T : T`余下${app.hiddenCount}项`) }

// Ctrl K: title + full-text search ("#…" = titles only). Results drop down under the box; hovering one previews it,
// Enter / click replaces the left pane.
// Focusing starts loading every source (lazy init), so there is nothing to build up front.
const mark = ({ snip, w }) => snip.split(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i'))
  .map((s, i) => i % 2 ? m('mark', s) : s)
export const Search = () => {
  let sel = 0, focused = false, over = false              // over: pointer is on the result list (its scrollbar steals focus)
  const input = () => document.querySelector('.search')
  const close = () => { focused = over = false; app.unhover(); if (app.q.trim() && !/^##\S*$/.test(app.q)) app.lastQ = app.q.trim() }   // the query left behind: chat >>N injects its results
  const go = h => {
    if (h.cat) { app.q = `##${h.cat} `; sel = 0; return input().focus() }   // a completed category: carry on typing the terms
    close(); app.searched = [h.k, ...app.searched.filter(k => k !== h.k)].slice(0, 10); app.promote(h.k); app.q = ''; document.activeElement.blur() }
  const reveal = () => setTimeout(() => document.querySelector('.res.sel')?.scrollIntoView({ block: 'nearest' }))   // keyboard only
  return { view() {
    const q = app.q, typing = /^##(\S*)$/.exec(q)                // "##" + a partial name: complete the category
    const hits = !focused ? [] : typing
      ? Object.keys(app.idx).filter(c => c.toLowerCase().includes(typing[1].toLowerCase())).map(cat => ({ cat }))
      : search(q).slice(0, q.startsWith('#') ? 40 : 12)
    return m('.searchbox', [
      m('input.search', { type: 'search', value: q, placeholder: focused ? '搜索时移到这下滚'.T : 'Ctrl K #本站'.T, autocomplete: 'off', name: 'q',
        onwheel: scrollPreview,                                                          // wheel on the box = wheel on the preview
        oninput: e => { app.q = e.target.value; sel = 0 },
        onfocus: () => { focused = true; app.docs.forEach(text) },
        onblur: () => { if (!over) close() },
        onkeydown: e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1); reveal() }
          else if (e.key === 'Enter' && hits[sel]) go(hits[sel])
          else if (e.key === 'Escape') { app.q = ''; e.target.blur() } } }),
      focused && q.trim() && m('.results', { onmouseenter: () => over = true, onmouseleave: () => { over = false; if (!input().matches(':focus')) close() } },
        hits.length ? hits.map((h, i) => h.cat
          ? m('button.res', { key: '##' + h.cat, class: cx(i === sel && 'sel'), onmouseenter: () => sel = i, onclick: () => go(h) }, m('.rt', '##' + h.cat, m('span.rc', app.idx[h.cat].length)))
          : m('button.res', { key: h.k, class: cx(i === sel && 'sel', app.pins.includes(h.k) && 'pin'), title: 'Ctrl+悬停:固定 / 选为上文'.T,
              onmouseenter: e => { sel = i; if (!app.pinHover(e, h.k)) app.hover(h.k, () => h.w && locate(h.k, h.w)) }, onmouseleave: () => app.unhover(),   // Ctrl held: sweep to pick several
              onclick: () => go(h) }, [
            m('.rt', titleOf(h.k), m('span.rc', catOf(h.k))), h.snip && m('.rs', mark(h))])) : m('.none', '无结果'.T)) ]) } } }

// NAV_LOGOS: markdown links whose text may be a Font Awesome icon — [:weibo:](url) is a brand icon, [:!rss:](url) a solid one
export const Logos = { view: () => app.site.logos && m('nav.logos', [...app.site.logos.matchAll(/\[([^\]]*)\]\(([^)]*)\)/g)].map(([, label, href]) => {
  const icon = /^:(!?)([\w-]+):$/.exec(label)
  return m('a', { href: href || null, target: '_blank', rel: 'noopener', title: icon ? icon[2] : label },
    icon ? m('i', { class: `fa-${icon[1] ? 'solid' : 'brands'} fa-${icon[2]}` }) : label) })) }

export const Theme = { view: () => m('label.theme', { title: 'theme' }, [
  m('svg', { viewBox: '0 0 24 24' }, m('path', { d: 'M12 3a9 9 0 1 0 9 9c0-.5 0-.9-.1-1.3A5.5 5.5 0 0 1 13.3 3.1 9 9 0 0 0 12 3z' })),
  m('select', { name: 'theme', value: app.theme, onchange: e => { app.theme = e.target.value; if (!LIGHT.includes(app.theme)) flick('flick') } },
    THEMES.map(t => m('option', { value: t, selected: t === app.theme }, (LIGHT.includes(t) ? '☀ ' : '☾ ') + t))) ]) }
