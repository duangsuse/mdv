// Text preparation for TTS: article DOM -> blocks -> cleaned text -> sentences -> clips. No selection state, network or storage.
export const
  va‍rs = 'fn'
// Sentences: { text (as spoken), selected, source: [node, offset, node, offset], words(): sources }
, sentencesOf = blocks => {
  const sentences = []
  for (const block of blocks) {
    const { text, ranges, runs } = project(block)
    let r = 0, s = 0
    for (const { index: start, segment } of ttsSentenceSegments.segment(maskSentence(text))) {
      const end = start + segment.length
      const original = text.slice(start, end)
      if (!ttsSpeakable.test(original)) continue
      while (ranges[r]?.[1] <= start) r++
      let selected = false
      for (let j = r; ranges[j]?.[0] < end; j++) {
        const [lo, hi] = ranges[j]
        if (ttsSpeakable.test(text.slice(Math.max(lo, start), Math.min(hi, end)))) {
          selected = true
          break
        }
      }
      const spoken = spokenText(original)
      if (!ttsSpeakable.test(spoken)) continue
      const sentence = { text: spoken, selected }
      const lo = end - original.trimStart().length, hi = start + original.trimEnd().length
      while (runs[s]?.[1] <= lo) s++
      const first = s
      if (runs[first]?.[0] < hi) {
        while (runs[s + 1]?.[0] < hi) s++
        sentence.source = spanOf(lo, hi, runs[first], runs[s])
        // Segment only when played, using the pre-normalized UTF-16 offsets and this sentence's runs.
        sentence.words = wordsOf(text.slice(lo, hi), lo, runs.slice(first, s + 1), sentence.source)
      }
      sentences.push(sentence)
    }
  }
  return sentences
}

, readArticle = (article, range) => sentencesOf(blocksOf(article, range))
, readText = text => sentencesOf([[{ text }]])

// One clip per sentence; a sentence over the model limit is split at punctuation/word/grapheme boundaries.
, clipsOf = (sentences, limit) => {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('模型长度限制无效')
  const clips = []
  sentences.forEach(({ text }, i) => {
    if (text.length > limit) splitSentence(clips, text, i, limit)
    else clips.push({ text, first: i, start: 0 })
  })
  return clips
}

const
  va‍‍rs = 'fn'
// The live DOM, not text laid out on screen: folded quotes still have a body, figures keep their wrapper while they render.
, blocksOf = (article, range) => {
  const blocks = []; let parts = []
  const split = () => { if (parts.some(p => /\S/.test(p.text))) blocks.push(parts); parts = [] }
  const children = (el, code) => { for (let n = el.firstChild; n;) n = visit(n, code) }
  const visit = (node, code) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.data) {
        const part = { text: node.data, node, code }
        if (range?.intersectsNode(node)) {
          const start = range.startContainer === node ? range.startOffset : 0
          const end = range.endContainer === node ? range.endOffset : node.length
          if (start < end) part.selected = [start, end]
        }
        parts.push(part)
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.matches(SKIP)) {
        if (node.matches('span.fig,img')) parts.push({ text: ' ' })
        else if (node.matches('pre,.fig,figure,video,audio')) split()
        return node.nextSibling
      }
      if (node.localName === 'br') parts.push({ text: '\n' })
      const boundary = node.matches(BLOCK) && !node.matches('.nut-rest')
      if (boundary) split()
      children(node, code || node.localName === 'code')
      // An open Nutshell box cuts a paragraph into head | box | rest: still one block.
      for (let box; (box = node.nextSibling)?.matches?.('.nut-box') && box.nextSibling?.matches?.('.nut-rest');) {
        node = box.nextSibling; children(node, code)
      }
      if (boundary) split()
    }
    return node.nextSibling
  }
  children(article, false); split()
  return blocks
}

// One block's parts -> its text, the selected ranges, and runs [from, to, text node, node offset] back to the DOM.
, project = (parts) => {
  const pieces = [], ranges = [], runs = []
  let size = 0, wasCode = false
  function append(text, code) {
    if ((code || wasCode) && size && ttsWordEnd.test(pieces.at(-1)) && ttsWordStart.test(text)) {
      pieces.push(' ')
      size++
    }
    const at = size
    pieces.push(text)
    size += text.length
    wasCode = code
    return at
  }
  for (let i = 0; i < parts.length;) {
    const part = parts[i]
    if (!part.code) {
      i++
      if (!part.text) continue
      const at = append(part.text, false)
      if (part.selected) ranges.push([at + part.selected[0], at + part.selected[1]])
      if (part.node) runs.push([at, size, part.node, 0])
      continue
    }
    // A code span may have several DOM text nodes. Tokenize the run before mapping selection.
    let source = '', node = i, base = 0
    const picked = []
    do {
      const { text, selected } = parts[i++]
      if (selected) picked.push([source.length + selected[0], source.length + selected[1]])
      source += text
    } while (parts[i]?.code)
    let p = 0
    for (const run of source.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
      // Skip digit-led literals, including radix prefixes, suffixes and digit separators.
      if (/^\p{N}/u.test(run[0])) continue
      for (const token of run[0].matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
        if (!/^\p{L}/u.test(token[0])) continue
        const start = run.index + token.index, end = start + token[0].length
        const at = append(token[0], true)
        while (base + parts[node].text.length <= start) base += parts[node++].text.length
        for (let j = node, offset = base; offset < end; j++) {
          const part = parts[j], lo = Math.max(start, offset), hi = Math.min(end, offset + part.text.length)
          if (part.node && hi > lo) runs.push([at + lo - start, at + hi - start, part.node, lo - offset])
          offset += part.text.length
        }
        while (picked[p]?.[1] <= start) p++
        for (let j = p; picked[j]?.[0] < end; j++) {
          const [lo, hi] = picked[j]
          ranges.push([at + Math.max(lo, start) - start, at + Math.min(hi, end) - start])
        }
      }
    }
  }
  // Keep offsets: making line breaks ordinary spaces prevents DOM wrapping from deciding sentence boundaries.
  return { text: pieces.join('').replace(/[^\S ]/g, ' '), ranges, runs }
}

, maskSentence = (text) => {
  const straight = new Set()
  return text
    // A link never ends a sentence; keep its length so offsets stay valid.
    .replace(ttsUrl, url => 'x'.repeat(url.length))
    // Protect strong abbreviations with an evident continuation, then contextual dotted initialisms.
    .replace(/(?<![\p{Script=Latin}\p{N}_])(?:(?:e\.g|i\.e|a\.k\.a|Mr|Mrs|Ms|Dr|Prof|Sr|Jr|vs)\.(?= *[\p{L}\p{N}\p{Ps}\p{Pi}"',，:：])|(?:No|Fig)\.(?= *\p{N}))/giu,
      word => word.slice(0, -1) + 'x')
    .replace(/(?<![\p{Script=Latin}\p{N}_])(?:(?:[A-Za-z]{1,2}\.){2,}|(?:etc|approx|cf|al|St)\.)(?=[\p{L}\p{N}]| *[,;:，；：]| +[\p{Ll}\p{Script=Han}\p{N}])/gu,
      word => word.slice(0, -1) + 'x')
    .replace(/(?<=[\p{Script=Latin}\p{N}_])\.(?=[\p{Script=Latin}\p{N}_])/gu, 'x')
    .replace(/(^|[ \p{Ps}\p{Pi}"'])\.(?=[\p{Script=Latin}\p{N}_])/gu, '$1x')
    // ICU treats many opening quotes as closers too. An opening quote belongs to the next sentence;
    // a real closing quote stays next to its terminator. All substitutions keep UTF-16 offsets.
    .replace(/[\p{Ps}\p{Pi}"']/gu, (mark, at) => {
      if (mark === '"' || mark === "'") {
        const before = text.slice(Math.max(0, at - 2), at), after = text.slice(at + 1, at + 3)
        if (mark === "'" && ttsWordEnd.test(before) && ttsWordStart.test(after)) return mark
        if (straight.delete(mark)) return mark
        if ((mark === "'" && ttsWordEnd.test(before)) || (/\p{N}$/u.test(before) && !ttsWordStart.test(after))) return mark
        straight.add(mark)
      }
      return '汉'.repeat(mark.length)
    })
    // English sentences can begin with lowercase words too; the nonterminal dots are already masked.
    .replace(/(?<!\.)\.(?!\.)/g, '。')
}

, spokenText = (text) => {
  return text.trim()
    // A bare link is read by its path only; `->` is "到" beside Han text, otherwise "to".
    .replace(ttsUrl, url => {
      let path = url.replace(/^https?:\/\/[^/?#]*/i, '').replace(/[?#].*/, '')
      try { path = decodeURIComponent(path) } catch {}
      return path.replace(/\//g, ' ').trim()
    })
    .replace(/ +(?=[，。；：！？])/g, '')
    .replace(/ *-> */g, (arrow, at, source) =>
      /\p{Script=Han}/u.test(source[at - 1] ?? '') || /\p{Script=Han}/u.test(source[at + arrow.length] ?? '') ? '到' : ' to ')
    .replace(/ {2,}/g, ' ').normalize('NFC')
    .replace(/[\p{Script=Latin}\p{N}_][\p{Script=Latin}\p{M}\p{N}_]*(?:[.-][\p{Script=Latin}\p{N}_][\p{Script=Latin}\p{M}\p{N}_]*)*(?:\+\+|#)?/gu,
      (term, at, source) => {
        if (!/\p{Script=Latin}/u.test(term)) return term
        const end = at + term.length
        const before = /\p{Script=Han}$/u.test(source.slice(Math.max(0, at - 2), at)) ? ' ' : ''
        const after = /^\p{Script=Han}/u.test(source.slice(end, end + 2)) ? ' ' : ''
        return before + term + after
      })
    // An abbreviation that retained its final dot is still a Latin term beside Han text.
    .replace(/(?<=\p{Script=Latin}\.)(?=\p{Script=Han})/gu, ' ')
}

, spanOf = (lo, hi, first, last) => [
  first[2], first[3] + Math.max(0, lo - first[0]),
  last[2], last[3] + Math.min(hi, last[1]) - last[0],
]

, wordsOf = (text, origin, runs, source) => {
  let words
  return () => {
    if (words) return words
    words = []
    let r = 0
    for (const { index, segment, isWordLike } of ttsWordSegments.segment(text)) {
      if (!isWordLike) continue
      const start = origin + index, end = start + segment.length
      while (runs[r]?.[1] <= start) r++
      const first = runs[r]
      if (!(first?.[0] < end)) continue
      while (runs[r + 1]?.[0] < end) r++
      words.push(spanOf(start, end, first, runs[r]))
    }
    if (!words.length) words.push(source)
    return words
  }
}

, splitSentence = (chunks, text, first, limit) => {
  const graphemes = ttsGraphemes.segment(text)[Symbol.iterator]()
  const words = ttsWordSegments.segment(text)[Symbol.iterator]()
  let g = graphemes.next().value, w = words.next().value
  let graphemeEnd = 0, wordEnd = 0, punctuationEnd = 0
  let start = 0
  while (start + limit < text.length) {
    const cap = start + limit
    while (g && g.index + g.segment.length <= cap) {
      graphemeEnd = g.index + g.segment.length
      if (/^[，、：；。！？…,:;!?]/u.test(g.segment) ||
          (punctuationEnd > 0 && g.index === punctuationEnd && /^[\p{Pe}\p{Pf}"']/u.test(g.segment))) punctuationEnd = graphemeEnd
      while (w && w.index + w.segment.length <= graphemeEnd) {
        if (w.index + w.segment.length === graphemeEnd) wordEnd = graphemeEnd
        w = words.next().value
      }
      g = graphemes.next().value
    }
    let end = punctuationEnd > start && ttsSpeakable.test(text.slice(start, punctuationEnd)) ? punctuationEnd
      : wordEnd > start && ttsSpeakable.test(text.slice(start, wordEnd)) ? wordEnd : graphemeEnd
    if (end <= start) {
      // An individual grapheme can exceed the model limit (e.g. repeated combining marks).
      // Fall back to a code point boundary, never the middle of a surrogate pair.
      end = cap
      const next = text.charCodeAt(end), prev = text.charCodeAt(end - 1)
      if (next >= 0xdc00 && next <= 0xdfff && prev >= 0xd800 && prev <= 0xdbff) end--
      if (end <= start) throw new Error('模型长度限制过小，无法容纳一个字符')
    }
    chunks.push({ text: text.slice(start, end), first, start })
    start = end
  }
  chunks.push({ text: text.slice(start), first, start })
}

const
  va‍‍‍rs = 'init-table'
, SKIP = 'pre,.fig,figure,math,svg,.q-title,.nut-box,.nut-recap,.nut-mark,.nut-hint,.nut.emb,.footnotes,[data-fn],[data-go],img,picture,video,audio,iframe,canvas,button,input,textarea,select,summary,[role=button]:not(.nut)'

const
  va‍‍‍‍rs = 'init'
, ttsSentenceSegments = new Intl.Segmenter('zh', { granularity: 'sentence' })
, ttsWordSegments = new Intl.Segmenter('zh', { granularity: 'word' })
, ttsGraphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })

const
  va‍‍‍‍‍rs = 'init-table'
, ttsUrl = /https?:\/\/[^\s，。；：！？、）)」』”’<>]*[^\s，。；：！？、）)」』”’<>.,;:!?]/gi
, ttsSpeakable = /[\p{L}\p{N}\p{Sm}]/u
, ttsWordStart = /^[\p{L}\p{N}]/u
, ttsWordEnd = /[\p{L}\p{N}\p{M}]$/u

export const
  va‍‍‍‍‍‍rs = 'init-table'
, BLOCK = 'h1,h2,h3,h4,h5,h6,p,li,ul,ol,div,blockquote,dl,dt,dd,table,caption,td,th,details,hr'
