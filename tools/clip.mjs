#!/usr/bin/env node
// 0-arg: watch clipboard (wl-paste --watch).   [T_ME=https://t.me/dsuse/23927] ./tools/clip.mjs
//  * a TG message (pic marker or date banner recognised) with no title at all is cleaned and copied back to the clipboard (wl-copy).
//  * a copied message link (t.me/…/ID) is remembered as the pending id for 10s;
//  * the next text/html copy of a TG message is saved to doc/<分类|all>/<书名>.md when it has a title:
//      - first line (after the TG header) contains 《书名::分类》 → that whole line is removed, or
//      - the text ends with ##书名::分类 (##\S) → that token is removed.
//    The file starts with inline tags: `#id:ID #pic:N body…`.
//  * on exit (Ctrl-C / kill) doc/index.json is generated in one go: {T_ME:"https://t.me/dsuse/{id}", all:[书名…], 杂谈:[…]};
//    flat: string values = config variables (env, currently T_ME), array values = categories.
// tg-copy.sh drives TG's context menu (copy link, then copy text) through keyd.
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'
const self = import.meta.filename, DOC = path.join(import.meta.dirname, '..', process.env.MDROOT || 'doc'), LAST = path.join(DOC, '.last')
const E = { gt: '>', lt: '<', quot: '"', amp: '&', '#39': "'", nbsp: ' ' }
const T = /《([^《》\n]+?)(?:\s*[:：]{2}\s*([^《》\n]*))?》/
// header lines, any order: [ N 张图片 ] · [date] banner · "> reply" (after banner) · the 《…》 title line
const H = /^\s*(?:\[ (\d+) 张图片 \]|(\[\d{4}\/[^\]\n]*\][^\n]*)|(>[^\n]*)|([^\n]*《[^《》\n]+》[^\n]*))[ \t]*(?:\n|$)/
const TAG = /^\s*#(?!#)\S+(?:[ \t]+#(?!#)\S+)*[ \t]*(?:\n|$)/ // tag-only line before the title: kept in body
const safe = s => s?.replace(/[\/\\\0-\x1f]/g, '_').replace(/^\.+/, '').trim() // file/dir name: no separators, no leading dots (cat '..' escaped doc/)
const read = f =>fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}

function ingest(html) {
  const code = []
  let s = html.replace(/^[\s\S]*?<body>|<\/body>[\s\S]*$/g, '')
    .replace(/<code>([\s\S]*?)<\/code>/g, (_, c) => `\0${code.push('`' + c + '`') - 1}\0`)
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g, '\n\n<details>\n\n$1\n\n</details>\n\n')
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/g, '**$2**')
    .replace(/<br\s*\/?>\s*<br\s*\/?>/g, '\n\n').replace(/<br\s*\/?>/g, '  \n')
    .replace(/<(?!\/?(u|details)>)[^>]+>/g, '')
    .replace(/\0(\d+)\0/g, (_, i) => code[i])
    .replace(/&(gt|lt|quot|amp|#39|nbsp);/g, (_, e) => E[e])
    .replace(/[‎‏⁦-⁩]/g, '').replace(/^[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n')
  let pic, title, cat, ban, lead = ''
  for (let h; (h = H.exec(s) ?? (!title && TAG.exec(s))) && !(h[3] && !ban) && !(h[4] && title); s = s.slice(h[0].length)) {
    if (h[1]) pic = h[1]; else if (h[2]) ban = 1; else if (h[4]) [, title, cat] = T.exec(h[4]); else lead += h[0]
  }
  const tail = !title && /(?:^|\s)##([^\s#]\S*)\s*$/.exec(s) // …##书名::分类
  if (tail) [title, cat] = tail[1].split(/[:：]{2}/), s = s.slice(0, tail.index)
  title = safe(title)
  if (!title && !pic && !ban) return console.error('skip: not a TG message')
  const pend = read(LAST), id = Date.now() - pend.t < 10000 && pend.id
  const tags = [id && `#id:${id}`, pic && `#pic:${pic}`].filter(Boolean).join(' '), body = (lead + s).trim()
  const block = /^(<details|#{1,6}\s|[-*+>]\s|\d+\.\s|```)/.test(body) // can't share a line with tags
  const out = (tags ? tags + (block ? '\n\n' : ' ') : '') + body + '\n' // same text for the file and the clipboard
  fs.rmSync(LAST, { force: true })
  if (!title) { // recognised TG message without a title: put the would-be file content back on the clipboard
    const w = spawn('wl-copy', ['--type', 'text/markdown'], { stdio: ['pipe', 'ignore', 'inherit'] })
    w.on('error', e => console.error(e.message)).stdin.end(out)
    return console.error('no title, copied to clipboard', id ? `(id ${id})` : '')
  }
  const file = path.join(DOC, safe(cat) || 'all', title + '.md')
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, out)
  console.error('saved', file, id ? `(id ${id})` : '')
}

const INDEX = path.join(DOC, 'index.json')
function reindex() { // viewer index (static servers can't list dirs); written once, at exit
  const t = process.env.T_ME, old = read(INDEX) // T_ME: sample link or {id} template
  const idx = Object.fromEntries(Object.entries(old).filter(([, v]) => typeof v == 'string')) // keep config
  if (t) idx.T_ME = t.includes('{id}') ? t : t.replace(/\d+\/?$/, '{id}')
  for (const d of fs.readdirSync(DOC, { withFileTypes: true }).filter(d => d.isDirectory()))
    idx[d.name] = fs.readdirSync(path.join(DOC, d.name)).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).sort()
  fs.writeFileSync(INDEX, JSON.stringify(idx, null, 1)); console.error('wrote', INDEX)
}

function link(text) {
  const id = /^https?:\/\/t\.me\/\S*?(\d+)(?:\?\S*)?$/.exec(text.trim())?.[1]
  if (!id) return
  fs.mkdirSync(DOC, { recursive: true }); fs.writeFileSync(LAST, JSON.stringify({ id, t: Date.now() })); console.error('pending id', id)
}

const mode = process.env.CLIP_INGEST // child of wl-paste --watch: clipboard on stdin
if (mode) {
  let b = ''; process.stdin.setEncoding('utf8').on('data', d => b += d).on('end', () => b.trim() && (mode == 'html' ? ingest(b) : link(b)))
} else {
  fs.mkdirSync(DOC, { recursive: true })
  const kids = [] // wl-paste watchers, stopped on exit
  process.on('exit', () => { kids.forEach(k => k.kill()); reindex() })
  for (const g of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(g, () => process.exit(0))
  console.error('watching clipboard →', DOC)
  for (const [type, m] of [['text/html', 'html'], ['text', 'text']])
    kids.push(spawn('wl-paste', ['--type', type, '--watch', process.execPath, self], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, CLIP_INGEST: m } })
      .on('error', e => (console.error(e.message), process.exit(1))).on('exit', c => process.exit(c ?? 0)))
}
