// The settings dialog (the reader's): reading fonts, column width and text size, applied at once (the page behind stays unblurred meanwhile, to see them).
// The chat adds its own part (token, folders) through the 'chat-setup' Host inside it (kit.js: the chat seam); 完成 tells it by an event so it can save.
import { emit } from './util.js'
import { app, stored, lsKey } from './store.js'
import { inf, Host } from './kit.js'

export const
  va‍rs = 'view'
, Settings = { view: () => app.settings &&
  m('dialog.setup', { class: live ? 'live' : '', oncreate: v => { v.dom.showModal(); live = false }, oncancel: e => { e.preventDefault(); close() }, onclick: e => outside(e) && close(),
    onbeforeremove: v => { v.dom.classList.add('out')
      return new Promise(r => setTimeout(r, 80)) } }, [   // a native modal: the top layer, the focus trap, the inert page and Esc come with it
    m('h3', '设置'.T),
    m('.row.look', [[['栏宽'.T, 'width', 4], ['字号'.T, 'zoom', .05]].map(([name, k, step]) => m('span', [name + ' ' + (k === 'width' ? prefs.width + 'rem' : Math.round(prefs.zoom * 100) + '%') + ' ',
      ...[-1, 1].map(d => m('button', { title: d < 0 ? '-' : '+', onclick: () => { setLook(prefs.width + (k === 'width') * d * step, prefs.zoom + (k === 'zoom') * d * step)
        live = true } }, d < 0 ? '«' : '»'))]))]),
    m('label', '阅读字体(英文)'.T, m('select', { name: 'font', value: prefs.font, onchange: e => { setFonts(e.target.value, prefs.cjk); live = true } },
      m('option', { value: '', selected: !prefs.font }, '跟随系统'.T), inf.FONTS.EN.map(([f, d]) => m('option', { value: f, selected: f === prefs.font, style: { fontFamily: `"${f}"` } }, `${f} · ${d}`)))),
    m('label', '阅读字体(中文)'.T, m('select', { name: 'cjk', value: prefs.cjk, onchange: e => { setFonts(prefs.font, e.target.value); live = true } },
      m('option', { value: '', selected: !prefs.cjk }, '跟随系统 (苹方 / 微软雅黑 / Noto Sans CJK)'.T), inf.FONTS.CJK.map(([l]) => m('option', { value: l, selected: l === prefs.cjk }, l)))),
    m(Host, { name: 'chat-setup' }),
    m('.row', [m('button', { onclick: close }, '取消'.T), m('button.go', { onclick: () => { close(); emit('settings', 'done') } }, '完成'.T)]) ]) }

const
  va‍‍rs = 'fn'
// Latin face and Chinese face chosen apart; the Chinese ones come from a CDN, their stylesheet is added on the first pick.
, setFonts = (font, cjk) => { prefs.font = font; prefs.cjk = cjk
  const c = inf.FONTS.CJK.find(x => x[0] === cjk), stack = [font, c?.[1]].filter(Boolean)
  for (const href of c?.[2] ?? []) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href, crossOrigin: 'anonymous' }))
  if (stack.length) css.setProperty('--read', stack.map(f => `"${f}"`).join(',')); else css.removeProperty('--read') }   // Latin first, so it takes the letters and the Chinese face the rest

// Column width (rem, the max-width of a document and of the chat log: ui.css `.doc`) and text size (a factor on 16px / 14px: md.css, chat.css)
, setLook = (width, zoom) => { prefs.width = Math.min(72, Math.max(28, width)); prefs.zoom = Math.min(1.5, Math.max(.8, Math.round(zoom * 100) / 100))
  css.setProperty('--w', prefs.width + 'rem'); css.setProperty('--z', prefs.zoom) }

, close = () => { app.settings = false }

, outside = e => { const r = e.currentTarget.getBoundingClientRect()
  return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) }

const
  va‍‍‍rs = 'init'
, prefs = Object.defineProperties({}, stored({ font: '', cjk: '', width: 44, zoom: 1 }, lsKey))
, css = document.documentElement.style
setFonts(prefs.font, prefs.cjk);
setLook(prefs.width, prefs.zoom)

let
  va‍‍‍‍rs = 'initial'
, live = false   // something was changed: the backdrop does not blur
