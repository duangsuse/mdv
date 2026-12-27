#!/bin/sh
# The single-file build: index.html + src/ + vendor/ → one page, chat/mdv.htm (default; or: tools/pkg.sh OUT). Copy it beside doc/ (and index.json) on the site.
#   · the app's modules, the chat and every lazy import (pi.mjs, gpu-lexer, sugar-high, mock) bundled into one inline <script type=module> (bun build, or esbuild through npx)
#   · stylesheets inline (chat.css as <style id=chat-css>), their fonts / images and the page's own (logo, nutshell.png) as data: URIs, the manifest as a data: URL
#   · sw.js and the *.tsv ride along as <script type=text/plain data-file=…> (util.js: embedded): the settings dialog compares sw.js with the copy beside the page
#     and writes it into the opened folder (File System Access); its CACHE name becomes mdv-<hash of this build>, so writing it retires the old cache
# Left on the CDN (pinned + SRI, loaded on first use): katex, mermaid, the Chinese fonts, the icon font. The documents are always read beside the page.
set -e
cd "$(dirname "$0")/.."
OUT=${1:-chat/mdv.htm} node --input-type=module - <<'JS'
import { readFileSync as read, writeFileSync as write, mkdirSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, extname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const OUT = process.env.OUT, MIME = { '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/manifest+json' }
const dataUri = f => `data:${MIME[extname(f)] ?? 'application/octet-stream'};base64,${read(f).toString('base64')}`
const fail = msg => { console.error('pkg: ' + msg); process.exit(1) }
const once = (s, a, b) => { if (s.split(a).length !== 2) fail('expected once in index.html: ' + a); return s.replace(a, () => b) }
const noEnd = (t, what) => { if (/<\/script/i.test(t)) fail(what + ' contains </script'); return t }
let html = read('index.html', 'utf8')

// 1. the module script → one bundle (dynamic imports inlined: no splitting)
const entry = /<script type=module>([\s\S]*)<\/script>/.exec(html) ?? fail('no module script in index.html'), tmp = '.pkg-entry.mjs', js = '.pkg-out.js'
write(tmp, entry[1])
try { const has = c => { try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return true } catch { return false } }
  if (has('bun')) execFileSync('bun', ['build', tmp, '--minify', '--format=esm', '--target=browser', '--outfile=' + js], { stdio: ['ignore', 'ignore', 'inherit'] })
  else execFileSync('npx', ['-y', 'esbuild@0.25', tmp, '--bundle', '--minify', '--format=esm', '--target=es2022', '--outfile=' + js], { stdio: ['ignore', 'ignore', 'inherit'] })
} finally { rmSync(tmp, { force: true }) }
let code = read(js, 'utf8'); rmSync(js)
if (/\bimport\s*\(\s*["'`]\.{0,2}\//.test(code)) fail('a relative import() was left unbundled')
code = code.replace(/(["'`])(vendor\/[\w.-]+\.(?:png|svg))\1/g, (all, q, f) => existsSync(f) ? q + dataUri(f) + q : all)   // header.js: vendor/nutshell.png …
html = html.replace(entry[0], () => `<script type=module>${code.replace(/<\/script/gi, '<\\/script')}</script>`)

// 2. styles, mithril, icon, manifest
const css = f => read(f, 'utf8').replace(/url\((['"]?)(?!data:|https?:)([^'")]+)\1\)/g, (_, q, u) => `url(${dataUri(join(dirname(f), u))})`)
html = html.replace(/<link rel=stylesheet href=([^ >]+)>/g, (_, f) => `<style>${css(f)}</style>`)
html = once(html, '<body>', `<style id=chat-css>${css('src/chat/chat.css')}</style><body>`)
html = once(html, '<script src=vendor/mithril.min.js></script>', `<script>${noEnd(read('vendor/mithril.min.js', 'utf8'), 'mithril')}</script>`)
html = once(html, 'href=vendor/logo.svg', 'href=' + dataUri('vendor/logo.svg'))
const man = JSON.parse(read('manifest.webmanifest', 'utf8')); delete man.start_url; delete man.scope   // a data: manifest: both default to the page
man.icons = man.icons.map(i => ({ ...i, src: dataUri(i.src) }))
html = once(html, 'href=manifest.webmanifest', 'href="data:application/manifest+json,' + encodeURIComponent(JSON.stringify(man)) + '"')

// 3. the files the page carries; sw.js named after this build
const hash = createHash('sha256').update(html).digest('hex').slice(0, 10)
const sw = read('sw.js', 'utf8').replace(/CACHE = 'mdv-[^']*'/, `CACHE = 'mdv-${hash}'`).replace(/^const SHELL = .*$/m, 'const SHELL = []')   // one page, nothing beside it
const carry = [['sw.js', sw], ...readdirSync('.').filter(f => f.endsWith('.tsv')).map(f => [f, read(f, 'utf8')])]
html = once(html, '<body>', carry.map(([f, t]) => `<script type=text/plain data-file=${f}>${noEnd(t, f)}</script>`).join('') + '<body>')

mkdirSync(dirname(OUT), { recursive: true }); write(OUT, html)
console.log(`pkg: ${OUT} ${(html.length / 1024).toFixed(0)} KB · sw CACHE mdv-${hash} · carries ${carry.map(c => c[0]).join(', ')}`)
JS
