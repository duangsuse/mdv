// Wiring: load the index, keyboard, mount.
import { app, titleOf, ids, scan } from './store.js'
import { cfg, setTme } from './md.js'
import { Bar, Drawer, unpeek } from './nav.js'
import { Panes } from './panes.js'
import { Tldr, More, Search, Theme } from './tools.js'

cfg.docOf = id => ids[id] && titleOf(ids[id])             // for `#q:N` tags in md.js
cfg.openq = id => app.preview(ids[id])

// doc/index.json: {T_ME:"…{id}", 分类:[书名…]} — strings are config, arrays are categories
fetch('doc/index.json').then(r => r.ok ? r.json() : {}, () => ({})).then(j => {
  setTme(new URLSearchParams(location.search).get('T_ME') || j.T_ME)
  app.load(Object.fromEntries(Object.entries(j).filter(([, v]) => Array.isArray(v))))
  scan(app.docs).then(() => cfg.rev++) })

addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const s = document.querySelector('.search'); s.focus(); s.select() }
  else if (e.key === 'Escape' && !e.target.closest('input')) app.drawer ? app.drawer = false : app.closePreview() })

m.mount(document.body, { view: () => {
  document.documentElement.dataset.theme = app.theme
  return [ m('header', unpeek, m(Bar), m('.side', m(Tldr), m(More), m(Search), m(Theme)), m(Drawer)),
    m('.scrim', { class: app.drawer ? 'on' : '', onclick: () => app.drawer = false }),   // click outside closes
    m(Panes) ] } })
