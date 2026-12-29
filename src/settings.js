// The settings dialog (the reader's): reading fonts, column width and text size, applied at once (the page behind stays unblurred meanwhile, to see them).
// In the single-file build (tools/pkg.sh) also the offline row: the page carries its sw.js, which only works as a file beside the page — it says whether the site's copy
// and the opened folder's copy are this one, and writes it into the folder (File System Access). The page checks once at start, the dialog again when it opens.
// The chat adds its own part (token, folders) through the 'chat-setup' Host inside it (kit.js: the chat seam); 完成 tells it by an event so it can save.
import { emit, sheet, embedded } from './util.js'
import { app, stored, lsKey, T } from './store.js'
import { inf, Host } from './kit.js'
import { sh } from './io/sh.js'

export const
  va‍rs = 'view'
// Mount before showModal (and Chat's input autofocus) so TTS can capture the reader's selection.
, Settings = { view: ({ attrs: { mountTts } }) => app.settings &&
  m('dialog.setup', { class: live ? 'live' : '', oncreate: v => { v.state.unmountTts = mountTts(v.dom.querySelector('.tts-setup')); v.dom.showModal(); live = false },
    onremove: v => v.state.unmountTts(), oncancel: e => { e.preventDefault(); close() }, onclick: e => { if (outside(e)) close() },
    onbeforeremove: v => { v.dom.classList.add('out')
      return new Promise(r => setTimeout(r, 80)) } }, [   // a native modal: the top layer, the focus trap, the inert page and Esc come with it
    m('h3', T`设置`),
    m('.row.look', [[[T`栏宽`, 'width', 4], [T`字号`, 'zoom', .05]].map(([name, k, step]) => m('span', [name + ' ' + (k === 'width' ? prefs.width : Math.round(prefs.zoom * 100) + '%') + ' ',
      ...[-1, 1].map(d => m('button', { title: d < 0 ? '-' : '+', onclick: () => { setLook(prefs.width + (k === 'width') * d * step, prefs.zoom + (k === 'zoom') * d * step)
        live = true } }, d < 0 ? '«' : '»'))]))]),
    m('label', T`阅读字体(英文)`, m('select', { name: 'font', value: prefs.font, onchange: e => { setFonts(e.target.value, prefs.cjk); live = true } },
      inf.FONTS.EN.map(([label, f]) => m('option', { value: f, selected: f === prefs.font, style: { fontFamily: `"${f}"` } }, label)))),
    m('label', T`阅读字体(中文)`, m('select', { name: 'cjk', value: prefs.cjk, onchange: e => {
      if (e.target.value === 'toggle') { prefs.cjkFirst = !prefs.cjkFirst; e.target.value = prefs.cjk }
      setFonts(prefs.font, e.target.value); live = true } },
      m('option', { value: '', selected: !prefs.cjk }, T`跟随系统`),
      inf.FONTS.CJK.map(([label, f], i) => [i === 4 && m('option', { value: 'toggle' }, prefs.cjkFirst ? T`（覆盖英文体-点此切换）` : T`（不覆盖英文体-点此切换）`),
        m('option', { value: f, selected: f === prefs.cjk }, label)]))),
    m(Offline),
    m('.tts-setup'),
    m(Host, { name: 'chat-setup' }),
    m('.row', [m('button', { onclick: close }, T`取消`), m('button.go', { onclick: () => { close(); emit('settings', 'done') } }, T`完成`)]) ]) }

// one row, only when the page carries sw.js: 网站 / 文件夹 = same · old · missing; the button writes it (opening a folder first when none is)
, Offline = { oninit: () => swCheck(), view: () => SW && m('.row.sw', [
  m('span.det', [T`离线 sw.js` + ' · ', T`网站` + ': ' + (said[sw.web]?.() ?? '…'), sw.dir && ' · ' + T`文件夹` + ': ' + (said[sw.dir]?.() ?? '…')]),
  'showDirectoryPicker' in window && m('button', { class: sw.web === 'same' ? '' : 'go', onclick: swWrite, title: T`写到所打开文件夹的根目录（与 mdv.htm 同目录）` }, sw.dir === 'same' ? T`重写 sw.js` : T`写入 sw.js`)]) }

const
  va‍‍rs = 'fn'
// sw.js beside the page and in the opened folder against the embedded one. sw.js never answers for itself (see sw.js), so the fetch is the server's copy.
, swCheck = async () => { if (!SW) return
  const cmp = t => t == null ? 'none' : t === SW ? 'same' : 'old'
  sw.web = cmp(await fetch('sw.js', { cache: 'no-store' }).then(r => r.ok ? r.text() : null, () => null))
  sw.dir = await sh.state() === 'granted' ? cmp((await sh.read('sw.js', false)).text) : await sh.state() === 'none' ? '' : 'none'
  m.redraw() }

, swWrite = async () => { try {                             // a click: may ask for the folder (or its permission) first
  if (await sh.state() === 'none') await sh.pick(); else await sh.ensure()
  await sh.set('sw.js', SW)
  if (navigator.serviceWorker && !local) await (await navigator.serviceWorker.register('sw.js')).update()
} catch (e) { if (e.name !== 'AbortError') alert(e.message) }
  swCheck() }

// Store CSS families, not display names. Older versions saved the Chinese label and allowed a system Latin face.
, setFonts = (font, cjk) => {
  const c = inf.FONTS.CJK.find(x => x[1] === cjk || x[4] === cjk)
  prefs.font = inf.FONTS.EN.some(x => x[1] === font) ? font : inf.FONTS.EN[0][1]
  prefs.cjk = c?.[1] ?? ''
  css.setProperty('--spacing', c ? c[2] + 'em' : 'normal')
  for (const [url, sri] of c?.[3] ?? []) sheet(url, sri)
  const stack = prefs.cjkFirst ? [prefs.cjk, prefs.font] : [prefs.font, prefs.cjk]
  css.setProperty('--read', stack.filter(Boolean).map(f => `"${f}"`).join(',')) }

// Column width (rem, the max-width of a document and of the chat log: ui.css `.doc`) and text size (a factor on 16px / 14px: md.css, chat.css)
, setLook = (width, zoom) => { prefs.width = Math.min(72, Math.max(28, width)); prefs.zoom = Math.min(1.5, Math.max(.8, Math.round(zoom * 100) / 100))
  css.setProperty('--w', prefs.width + 'rem'); css.setProperty('--z', prefs.zoom) }

, close = () => { app.settings = false }

, outside = e => { const r = e.currentTarget.getBoundingClientRect()
  return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) }

const
  va‍‍‍rs = 'init'
, prefs = Object.defineProperties({}, stored({ font: inf.FONTS.EN[0][1], cjk: '', cjkFirst: false, width: 44, zoom: 1 }, lsKey))
, css = document.documentElement.style
, SW = embedded('sw.js')
, local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0$)/.test(location.hostname)
setFonts(prefs.font, prefs.cjk);
setLook(prefs.width, prefs.zoom)

let
  va‍‍‍‍rs = 'initial'
, live = false   // something was changed: the backdrop does not blur
, sw = { web: '', dir: '' }

const
  va‍‍‍‍‍rs = 'init-table'
, said = { same: () => T`已是此版`, old: () => T`旧版`, none: () => T`无` }
if (SW) swCheck().then(() => sw.web !== 'same' && console.info('mdv: sw.js beside the page is', sw.web, '— settings (right-click TLDR) can write this version into the opened folder'))
