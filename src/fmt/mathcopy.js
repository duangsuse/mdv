// Copying a selection that holds formulas. KaTeX is drawn as bare MathML (md.js), and the browser copies MathML one token per line ("𝑎⏎𝑏⏎+⏎…").
// So the copy puts the formulas in as one line of text instead: a fraction as (a)/(b), a power as x^2, a root as √(…), the math-italic letters back to plain ones (NFKC).
export const
  va‍rs = 'fn'
, copied = e => { if (!memo.has(e)) memo.set(e, selText(getSelection())); return memo.get(e) }   // once per copy event, for whoever asks first (this listener, chat-run.js's quote)

const
  va‍‍rs = 'fn'
, kids = e => [...e.children]
, wrap = s => s.length > 1 && !/^\(.*\)$/.test(s) ? '(' + s + ')' : s

, lin = e => { if (!e) return ''   // a half-selected formula: the clone lacks some children (a fraction with no denominator)
  const k = kids(e).filter(x => x.localName !== 'annotation'), j = f => k.map(f)
  switch (e.localName) {
    case 'annotation': return ''
    case 'mfrac': return wrap(lin(k[0])) + '/' + wrap(lin(k[1]))
    case 'msup': return lin(k[0]) + '^' + wrap(lin(k[1]))
    case 'msub': return lin(k[0]) + '_' + wrap(lin(k[1]))
    case 'msubsup': return lin(k[0]) + '_' + wrap(lin(k[1])) + '^' + wrap(lin(k[2]))
    case 'munder': return lin(k[0]) + '_' + wrap(lin(k[1]))
    case 'mover': return lin(k[0]) + '^' + wrap(lin(k[1]))
    case 'munderover': return lin(k[0]) + '_' + wrap(lin(k[1])) + '^' + wrap(lin(k[2]))
    case 'msqrt': return '√(' + j(lin).join('') + ')'
    case 'mroot': return '√[' + lin(k[1]) + '](' + lin(k[0]) + ')'
    case 'mtext': return e.textContent
    case 'mspace': return ' '
    default: return k.length ? j(lin).join('') : e.textContent.normalize('NFKC') } }

// The selected text, formulas flattened; null when the selection has none (the browser's own copy is right then)
, selText = sel => {
  if (!sel?.rangeCount || sel.isCollapsed) return null
  const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-99999px;top:0;white-space:pre-wrap'
  for (let i = 0; i < sel.rangeCount; i++) box.append(sel.getRangeAt(i).cloneContents())
  const inner = sel.getRangeAt(0).commonAncestorContainer, within = (inner.nodeType === 1 ? inner : inner.parentElement)?.closest('math')   // the whole selection is inside one formula: the copy holds only parts of it, no <math> root
  if (within) { const root = document.createElementNS('http://www.w3.org/1998/Math/MathML', 'math'); root.append(...box.childNodes); box.append(root) }
  const maths = box.querySelectorAll('math'); if (!maths.length) return null
  maths.forEach(x => { const t = document.createTextNode(lin(x)); (x.closest('.katex') ?? x).replaceWith(t) })   // the .katex wrapper goes with it (it is a block in display mode: the line breaks around it stay)
  document.body.append(box)
  try { return { text: box.innerText.replace(/[ \t]+\n/g, '\n').trim(), html: box.innerHTML } } finally { box.remove() } }

const
  va‍‍‍rs = 'init'
, memo = new WeakMap()

document.addEventListener('copy', e => { const r = copied(e)
  if (!r) return
  e.clipboardData.setData('text/plain', r.text); e.clipboardData.setData('text/html', r.html); e.preventDefault() })
