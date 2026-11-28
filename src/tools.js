// Small header widgets.
import { app, THEMES, LIGHT, titleOf, catOf } from './store.js'
import { foldedCount } from './md.js'

export const Tldr = { view: () =>
  m('button.pill.tldr', { class: app.tldr ? 'on' : '', title: '隐去长段:折叠的长块变透明', onclick: () => app.tldr = !app.tldr },
    `TLDR:${foldedCount()} 隐去长段`) }

export const More = { view: () => (app.hiddenCount > 0 || app.drawer) &&
  m('button.more', { title: '拉开分类列表 · 向上甩收回', onclick: () => app.drawer && app.sticky ? app.drawer = false : app.openDrawer(true) },
    app.drawer ? '收起' : `余下${app.hiddenCount}项`) }

// Ctrl K focuses it; Enter or picking from the datalist previews the best match
const find = q => { q = q.trim().toLowerCase(); if (!q) return
  return app.docs.find(k => titleOf(k).toLowerCase() === q || k.toLowerCase() === q) || app.docs.find(k => titleOf(k).toLowerCase().includes(q)) }
const jump = input => { const k = find(input.value); if (k) { app.preview(k); input.value = ''; input.blur() } }
export const Search = { view: () => [
  m('input.search', { type: 'search', list: 'mdv-titles', placeholder: 'Ctrl K 搜索', autocomplete: 'off', name: 'q',
    oninput: e => { if (e.inputType === 'insertReplacementText' || !e.inputType) jump(e.target) },
    onkeydown: e => e.key === 'Enter' ? jump(e.target) : e.key === 'Escape' && (e.target.value = '', e.target.blur()) }),
  m('datalist#mdv-titles', app.docs.map(k => m('option', { value: titleOf(k), label: catOf(k) }))) ] }

export const Theme = { view: () => m('label.theme', { title: 'theme' }, [
  m('svg', { viewBox: '0 0 24 24' }, m('path', { d: 'M12 3a9 9 0 1 0 9 9c0-.5 0-.9-.1-1.3A5.5 5.5 0 0 1 13.3 3.1 9 9 0 0 0 12 3z' })),
  m('select', { name: 'theme', value: app.theme, onchange: e => app.theme = e.target.value },
    THEMES.map(t => m('option', { value: t, selected: t === app.theme }, (LIGHT.includes(t) ? '☀ ' : '☾ ') + t))) ]) }
