// TTS: reads an article sentence by sentence. Audio is cached per clip (one sentence, or a piece of an over-long one) in IndexedDB.
// The host marks each readable element `data-tts="<doc id>"` (the main one also `data-tts-main`) around an <article>, and dispatches
// a bubbling `tts-change` on that element when its content or marks change. Besides that it supplies `host()` (the chat's gateway and token, read only: { provider, token } or null) and `files` (whole-article `.tts`).
// Models, voices and gateways are tts-api.js's business: this file asks it for a route and for audio.
import { readArticle, readText, clipsOf, BLOCK } from './tts-text.js'
import { DEFAULT_MODEL, SPEECH_MODELS, voicesOf, voiceFor, voiceName, limitOf, nativeRate, routeOf, fetchSpeech } from './tts-api.js'

export const
  va‍rs = 'fn'
, createTts = ({ host, files }) => {
  const db = makeCache(), media = makeMedia(), follower = makeFollower()
  const prefs = { model: DEFAULT_MODEL, speed: 1, volume: 100, parallel: 3, voices: {}, orToken: '', example: '' }
  let loaded, work, paused, ending, clearing, panel, notice = '', warning = ''

  // ---- settings and status ----
  const prefsReady = () => loaded ??= db.meta('prefs').catch(() => null).then(saved => {
    Object.assign(prefs, saved); media.setVolume(prefs.volume / 100)
  })
  // Speed is a gateway parameter; models without one always play at 1.
  const profileOf = () => ({ model: prefs.model, voice: voiceFor(prefs.model, prefs.voices[prefs.model] ?? ''),
    speed: nativeRate(prefs.model) ? prefs.speed : 1 })
  const say = text => { notice = text; panel?.status() }
  const notSaved = () => { warning = ' · 未保存到 IndexedDB'; panel?.status() }
  const persist = (key, value) => db.setMeta(key, value).catch(notSaved)
  const route = async model => routeOf(model, { host: await host(), orToken: prefs.orToken })

  // ---- cached-sentence highlights: bodies exist only while they are shown ----
  const cachedMark = highlight('mdv-tts-cached', 0), bodies = new Map(), hits = new Set()
  let marking = false, hideTimer
  const paint = body => body.sentences.forEach((s, i) => {
    const on = body.clips[i]?.every(c => hits.has(c.key))
    if (on && !s.mark && (s.mark = rangeOf(s.source))) cachedMark?.add(s.mark)
    else if (!on && s.mark) { cachedMark?.delete(s.mark); s.mark = null }
  })
  const unpaint = body => { body.clips = []; paint(body) }
  const cacheChanged = (key, removed = []) => {
    for (const k of removed) hits.delete(k)
    if (key) hits.add(key)
    bodies.forEach(paint)
  }
  const lookup = async body => {
    body.scan?.abort(); unpaint(body)
    const { signal } = body.scan = new AbortController()
    try {
      await prefsReady()
      const profile = profileOf(), clips = clipsOf(body.sentences, limitOf(profile.model))
      for (const clip of clips) clip.key = await keyOfAudio(clip.text, profile)
      for (const key of await db.has(new Set(clips.map(c => c.key)), signal)) hits.add(key)
      signal.throwIfAborted()
      body.clips = Object.values(Object.groupBy(clips, c => c.first)); paint(body)
    } catch {}      // superseded, or no IndexedDB: nothing to mark
  }
  const drop = el => {
    const body = bodies.get(el)
    if (body) { cancelAnimationFrame(body.frame); body.scan?.abort(); unpaint(body); bodies.delete(el) }
  }
  // Rereads an element. The same sentences on new text nodes (a box opened) keep playing in step; other text ends the following, not the audio.
  const sync = el => {
    const sentences = readable(el) ? readArticle(articleOf(el)) : [], old = bodies.get(el)?.sentences
    const plan = work?.plan?.el === el ? work.plan : null
    if (old && sameText(old, sentences) && old.every((s, i) => s.source.every((v, k) => v === sentences[i].source[k]))) return
    if (plan && sameText(plan.sentences, sentences)) plan.sentences = sentences
    else if (plan) { plan.lost = true; follower.release() }
    drop(el)
    if (!sentences.length) return
    const body = { sentences, clips: [] }
    bodies.set(el, body); void lookup(body)
  }
  const showMarks = () => {
    clearTimeout(hideTimer)
    if (!marking) { marking = true; document.querySelectorAll('[data-tts]').forEach(sync) }
  }
  const hideMarksLater = () => { clearTimeout(hideTimer); hideTimer = setTimeout(() => { marking = false; for (const el of bodies.keys()) drop(el) }, IDLE_MS) }
  document.addEventListener('tts-change', ({ target: el }) => {
    if (!marking) return
    const body = bodies.get(el)
    if (!body || !readable(el)) return sync(el)
    cancelAnimationFrame(body.frame); body.frame = requestAnimationFrame(() => sync(el))
  })

  // ---- audio: cache first, then the gateway ----
  // `renewed` (Shift+B) holds the keys synthesized by this plan: any other key skips the cache and overwrites it once fetched.
  const loader = (doc, profile, signal, renewed) => {
    const flights = new Map()
    let way
    const fetchClip = async ({ text, key }) => {
      const blob = await fetchSpeech(profile, text, await (way ??= route(profile.model)), signal)
      signal.throwIfAborted()
      try { cacheChanged(key, await db.put({ key, blob }, doc, signal)); renewed?.add(key) }
      catch { signal.throwIfAborted(); notSaved() }
      return blob
    }
    return async clip => {
      signal.throwIfAborted()
      const key = clip.key = await keyOfAudio(clip.text, profile)
      if (!renewed || renewed.has(key)) {
        const row = await db.get(key, doc, signal).catch(() => { signal.throwIfAborted(); notSaved() })
        if (row) return row.blob
      }
      if (!flights.has(key)) flights.set(key, fetchClip(clip).finally(() => flights.delete(key)))
      return flights.get(key)
    }
  }

  // ---- tasks: one at a time; starting one cancels the last ----
  const finish = task => {
    work = null; follower.release()
    if (task.kind === 'read') hideMarksLater()
  }
  const stop = () => {
    const task = work
    if (task) { ending = task.done; finish(task); task.controller.abort() }
    return ending
  }
  const start = (kind, doc, run, plan) => {
    const before = stop(), controller = new AbortController(), { signal } = controller, task = work = { kind, doc, plan, controller }
    paused = null; warning = ''
    if (kind === 'read') showMarks()
    say(kind === 'read' ? '正在准备播放…' : '正在准备…')
    task.done = (async () => {
      await before; await clearing; await prefsReady()
      signal.throwIfAborted()
      await run(signal)
    })().catch(e => { if (!signal.aborted) say(e?.message || 'TTS 操作失败') }).finally(() => {
      controller.abort()      // whatever was loading ahead
      if (work === task) { finish(task); panel?.status(); panel?.sizes() }
    })
  }

  // ---- reading ----
  // plan: { el, doc, sentences, from, to, picked, seek, record, lost, pos, renewed }
  // `picked`: starts at a selection · `seek`: that selection only sets the place, reading goes on to the end · `pos`: the place reached
  const read = plan => start('read', plan.doc, signal => play(plan, signal), plan)
  const pause = () => {
    if (work?.kind !== 'read') return false
    const { plan } = work
    stop(); paused = plan.picked ? plan : null; say('已暂停')
    return true
  }
  const resume = plan => {
    const sentences = plan && readable(plan.el) ? readArticle(articleOf(plan.el)) : []
    if (!plan || !sameText(plan.sentences, sentences)) return false
    read({ ...plan, sentences, lost: false })
    return true
  }
  // The selection: undefined = none (or only the follower's word), null = not inside one readable article.
  const pick = () => {
    const selection = getSelection()
    if (!selection || selection.isCollapsed || follower.owns()) return
    if (selection.rangeCount !== 1) return null
    const range = selection.getRangeAt(0), at = range.commonAncestorContainer, el = elementOf(at)?.closest('[data-tts]')
    return articleOf(el)?.contains(at) ? { el, range } : null
  }
  // B, Shift+B (`fresh`: synthesize the selection again, replacing its cache) and the button (`kept`: the selection it was opened with).
  const toggle = ({ fresh = false, pick: kept } = {}) => {
    if (follower.owns()) return !fresh && pause()
    let at = pick()
    if (at === undefined && (kept === null || kept && readable(kept.el))) at = kept
    if (at === null || fresh && !at) return false
    if (!at && resume(paused)) return true
    const el = at?.el ?? document.querySelector('[data-tts-main]')
    if (!readable(el)) return false
    const doc = el.dataset.tts, busy = work?.doc === doc && work.plan
    if (!at && busy) return pause()
    const sentences = readArticle(articleOf(el), at?.range), seek = !!at && !fresh && isShort(articleOf(el), at.range)
    const from = at ? sentences.findIndex(s => s.selected) : 0
    const to = at && !seek ? sentences.findLastIndex(s => s.selected) + 1 : sentences.length
    if (from < 0 || !sentences.length) return false
    const same = plan => plan?.el === el && plan.picked && plan.from === from && plan.to === to
    if (!fresh && same(busy)) return pause()
    if (!fresh && !seek && same(paused) && resume(paused)) return true
    read({ el, doc, sentences, from, to, picked: !!at, seek, record: true, renewed: fresh ? new Set() : null })
    return true
  }
  // -> (sentence index) => its ordered clips { blob, ref, a, b }, where [a, b) is the covered text
  const openSource = async (plan, signal) => {
    const archive = plan.record && !plan.renewed && await whole.current(plan.doc, plan.sentences, signal)
    if (archive) return i => archive.parts.filter(p => p.s === i)
    const profile = profileOf(), load = loader(plan.doc, profile, signal, plan.renewed)
    const clips = Object.groupBy(clipsOf(plan.sentences, limitOf(profile.model)), c => c.first)
    return async i => { const out = []   // one clip at a time: `parallel` counts sentences, however long
      for (const clip of clips[i]) out.push({ blob: await load(clip), ref: clip.key, a: clip.start, b: clip.start + clip.text.length })
      return out }
  }
  const play = async (plan, signal) => {
    const { doc, record, to } = plan, rev = await revisionOf(plan.sentences)
    const saved = plan.pos ?? (record && !plan.picked ? await db.meta('cursor:' + doc).catch(() => null) : null)
    const pos = saved?.rev === rev ? saved : null
    signal.throwIfAborted()
    if (!plan.picked && pos?.first >= to) return say('已读到文末')
    const save = (first, offset, ref) => {
      plan.pos = { rev, first, offset, ref }
      if (record) void persist('cursor:' + doc, plan.pos)
    }
    if (plan.seek && !pos) save(plan.from)
    const take = prefetch(await openSource(plan, signal), to, prefs.parallel)
    for (let i = pos?.first ?? plan.from; i < to; i++) {
      signal.throwIfAborted()
      const { length } = plan.sentences[i].text
      const follow = (place, delay) => { if (!plan.lost) follower.follow(() => plan.sentences[i], place, delay) }
      follow(sweep, SWEEP_MS)      // cached audio starts before the sweep does
      const { clips, ttft } = await take(i), heard = pos?.first === i && pos.ref ? clips.findIndex(c => c.ref === pos.ref) : -1   // resume inside a split sentence: skip the clips heard
      for (const [n, { blob, ref, a, b }] of clips.entries()) {
        if (n < heard) continue
        signal.throwIfAborted()
        let read, tick
        try {
          await media.play(blob, { signal, start: n === heard ? pos.offset : 0, clock: (at, seconds) => {
            read = at; tick = setInterval(() => save(i, at(), ref), 1500)
            say(`TTFT ${(ttft / 1000).toFixed(1)}s ${formatOf(blob)}${seconds ? ` ${Math.round(seconds)}s` : ''}`)
            follow(count => Math.floor((a + (seconds ? Math.min(1, at() / seconds) : 0) * (b - a)) / length * count))
          } })
        } finally { clearInterval(tick); if (signal.aborted && read) save(i, read(), ref) }
      }
      save(i + 1)
    }
    say('播放结束')
  }
  const sample = text => {
    const sentences = readText(text), doc = '@example'
    if (!sentences.length) return say('请输入可朗读的例句')
    start('sample', doc, signal => play({ doc, sentences, from: 0, to: sentences.length, picked: true, lost: true }, signal))
  }

  const clear = async doc => {
    if (clearing) return
    const before = work?.doc === doc ? stop() : ending
    clearing = (async () => {
      await before
      try { cacheChanged(null, await db.clear(doc)); say('已清除本篇独占音频；整篇文件和听读进度不变') }
      catch { say('无法清除本篇缓存'); notSaved() }
    })()
    panel?.status()
    await clearing; clearing = null; panel?.status(); panel?.sizes()
  }

  const whole = makeWhole({ db, media, files, persist, say, start, sentencesOf: el => readArticle(articleOf(el)),
    loader: (doc, signal) => { const profile = profileOf(); return { limit: limitOf(profile.model), parallel: prefs.parallel, load: loader(doc, profile, signal) } } })

  const mount = container => {
    const el = pick()?.el ?? document.querySelector('[data-tts-main]'), doc = readable(el) ? el.dataset.tts : null
    const view = panel = makePanel(container, {
      el, doc, path: doc && files.path(doc), prefs, prefsReady, profileOf, route, say, sample, clear, whole, sizes: db.sizes,
      state: () => ({ kind: work?.kind, clearing: !!clearing, text: notice + warning }),
      cancel: text => { stop(); say(text) },
      save: () => { void persist('prefs', prefs); media.setVolume(prefs.volume / 100) },
      profileChanged: () => bodies.forEach(body => void lookup(body)),
    })
    return () => {
      view.close()
      if (panel === view) { panel = null; if (work?.kind === 'sample') stop() }
    }
  }
  return { mount, toggle, pick }
}

const
  va‍‍rs = 'fn'
// ---- the host's DOM ----
, articleOf = el => el?.querySelector('article')
, readable = el => !!el?.isConnected && !!el.dataset.tts && !!articleOf(el)
, elementOf = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
, sameText = (a, b) => a.length === b.length && a.every((s, i) => s.text === b[i].text)

, highlight = (name, priority) => {
  if (!globalThis.CSS?.highlights) return
  const mark = new Highlight(); mark.priority = priority; CSS.highlights.set(name, mark)
  return mark
}

, rangeOf = ([a, lo, b, hi]) => {
  if (!a.isConnected || !b.isConnected || lo > a.length || hi > b.length) return
  const range = document.createRange(); range.setStart(a, lo); range.setEnd(b, hi)
  if (!range.collapsed) return range
}

// Less than one screen line of its block. Inline spans can produce several rects on one row; a full row is still an excerpt.
, isShort = (article, range) => {
  const block = elementOf(range.commonAncestorContainer).closest(BLOCK)
  if (!block || !article.contains(block)) return false
  const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height)
  const top = Math.max(...rects.map(r => r.top)), bottom = Math.min(...rects.map(r => r.bottom))
  if (!rects.length || top >= bottom) return false
  const left = Math.min(...rects.map(r => r.left)), right = Math.max(...rects.map(r => r.right))
  const all = document.createRange(); all.selectNodeContents(block)
  return Array.from(all.getClientRects()).some(r => r.width && r.top < bottom && r.bottom > top && (r.left < left - .5 || r.right > right + .5))
}

// ---- following: one frame loop marks the sentence and selects its current word ----
// Words from left to right and back, while audio is pending.
, sweep = (count, ms) => { const edge = count - 1, step = edge && Math.floor(ms / SWEEP_MS) % (edge * 2); return Math.min(step, edge * 2 - step) }

, makeFollower = () => {
  const mark = highlight('mdv-tts-current', 1), selection = getSelection()
  let frame, sentence, word, expected, owned = false
  const state = () => [selection.rangeCount, selection.rangeCount && selection.getRangeAt(0),
    selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]
  // Only the word borrows the native selection. A user change locks it out until the next sentence.
  const check = () => { if (expected && state().some((v, i) => v !== expected[i])) { owned = false; expected = null } }
  const show = (next, place) => {
    if (next !== sentence) {
      sentence = next; word = null; mark?.clear()
      const range = rangeOf(next.source)
      if (range) mark?.add(range)
      check(); expected = state()
    }
    const words = next.words(), at = words[Math.min(words.length - 1, place(words.length))]
    if (at === word) return
    word = at; check()
    const range = expected && rangeOf(at)
    if (range) { selection.removeAllRanges(); selection.addRange(range); expected = state(); owned = true }
  }
  return {
    // `place(word count, ms)` -> word index; `current()` is asked every frame, since the article may be reread meanwhile.
    follow(current, place, delay = 0) {
      cancelAnimationFrame(frame)
      const since = performance.now() + delay
      const tick = now => { if (now >= since) show(current(), count => place(count, now - since)); frame = requestAnimationFrame(tick) }
      tick(performance.now())
    },
    owns: () => { check(); return owned },
    release() {
      cancelAnimationFrame(frame); mark?.clear(); check()
      if (owned) selection.removeAllRanges()
      sentence = expected = null; owned = false
    },
  }
}

// Loads up to `parallel` sentences ahead; errors surface when their sentence is taken.
, prefetch = (load, to, parallel) => {
  const slots = new Map()
  const fill = from => {
    for (let i = from; i < Math.min(to, from + parallel); i++) if (!slots.has(i)) {
      const began = performance.now(), slot = (async () => ({ clips: await load(i), ttft: performance.now() - began }))()
      slot.catch(() => {}); slots.set(i, slot)
    }
  }
  return async i => {
    fill(i)
    const slot = await slots.get(i)
    slots.delete(i); fill(i + 1)
    return slot
  }
}

// ---- whole article (optional): render every clip into one `.tts`, play it instead of the cache ----
, makeWhole = ({ db, media, files, persist, say, start, sentencesOf, loader }) => {
  const modes = new Map()      // doc -> 'archive' | 'synth'
  let pack
  const setMode = (doc, mode) => { modes.set(doc, mode); return persist('source:' + doc, mode) }
  const open = async (doc, sentences, signal, file) => {
    const revision = await revisionOf(sentences), kept = !file && pack?.doc === doc ? pack : null
    if (kept?.revision === revision) return kept
    file ??= await files.read(files.path(doc))
    signal.throwIfAborted()
    if (!file) { if (kept) throw new Error(STALE_TTS); return null }
    const archive = await readArchive(file, doc, revision, sentences.length)
    signal.throwIfAborted()
    return pack = archive
  }
  return {
    // The file to play from, unless this article was switched to synthesis.
    async current(doc, sentences, signal) {
      if (!modes.has(doc)) modes.set(doc, await db.meta('source:' + doc).catch(() => null) ?? 'archive')
      return modes.get(doc) === 'synth' ? null : open(doc, sentences, signal)
    },
    close(doc) { if (pack?.doc === doc) pack = null; void setMode(doc, 'synth') },
    load: (el, doc, file, shown) => start('open', doc, async signal => {
      const sentences = sentencesOf(el), archive = await open(doc, sentences, signal, file)
      await setMode(doc, 'archive')
      shown(sentences, archive); say('已导入整篇音轨（本页）')
    }),
    render(el, doc, shown) {
      const sentences = sentencesOf(el), path = files.path(doc)
      // Ask for permission within the click; the handler covers a task cancelled before it awaits.
      const prepared = Promise.resolve(files.prepare(path)); prepared.catch(() => {})
      start('render', doc, async signal => {
        const write = await prepared, revision = await revisionOf(sentences)
        signal.throwIfAborted()
        if (!sentences.length) throw new Error('本文没有可朗读的句子')
        const { limit, parallel, load } = loader(doc, signal), clips = clipsOf(sentences, limit)
        let done = 0
        say(`0/${clips.length}`)
        await runConcurrent(clips, parallel, signal, async clip => {
          clip.blob = await load(clip)
          clip.ms = Math.round(await media.duration(clip.blob, signal) * 1000)
          say(`${++done}/${clips.length}`)
        })
        say('正在打包…')
        const file = packArchive(doc, revision, clips), archive = await readArchive(file, doc, revision, sentences.length)
        signal.throwIfAborted()
        await write(file, signal)
        pack = archive
        await setMode(doc, 'archive')
        shown(sentences, archive); say(`已保存 ${path}`)
      })
    },
  }
}

// ---- settings panel ----
, elem = (tag, text, attrs, ...children) => {
  const node = Object.assign(document.createElement(tag), attrs)
  if (text != null) node.textContent = text
  node.append(...children)
  return node
}

, makePanel = (container, { el, doc, path, prefs, prefsReady, profileOf, route, say, save, profileChanged, state, cancel, sample, clear, whole, sizes }) => {
  const label = (name, input) => elem('label', name + ' ', null, input)
  const button = (caption, onclick) => elem('button', caption, { type: 'button', onclick })
  const suggest = (list, values) => list.replaceChildren(...Array.from(values, value => elem('option', null, { value })))
  const picker = (name, placeholder, saved, accept) => {
    const list = elem('datalist', null, { id: 'mdv-tts-' + name })
    const input = elem('input', null, { type: 'text', autocomplete: 'off', spellcheck: false, placeholder })
    input.setAttribute('list', list.id)
    const settle = () => {
      const value = input.value.trim()
      if (value && value !== saved()) try { accept(value); save(); say('') } catch (e) { say(e.message) }
      input.value = saved()
    }
    // Clear before the browser opens its suggestions, but don't erase a draft on a caret click.
    input.onpointerdown = event => { if (event.button === 0 && input.value === saved()) input.value = '' }
    input.onchange = () => { if (input.value.trim()) settle() }
    input.onblur = settle
    return [input, list]
  }
  const number = (key, min, max, step, changed) => {
    const input = elem('input', null, { type: 'number', min, max, step })
    input.onchange = () => {
      const value = input.valueAsNumber
      if (value >= min && value <= max && (step !== 1 || Number.isInteger(value))) { prefs[key] = value; save(); changed?.() }
      input.value = prefs[key]
    }
    return input
  }
  const [model, models] = picker('models', '选择或输入模型 ID', () => prefs.model, value => {
    const id = value.toLowerCase()
    if (!SPEECH_MODELS.includes(id)) throw new Error('请选择或填写支持的 TTS 模型 ID')
    prefs.model = id; show(); profileChanged()
  })
  const [voice, voices] = picker('voices', '选择或输入音色', () => voiceName(prefs.model, profileOf().voice), value => {
    prefs.voices[prefs.model] = voiceFor(prefs.model, value); profileChanged()
  })
  const [example, examples] = picker('examples', '选择或输入要朗读的文字', () => prefs.example || TTS_EXAMPLES[0], value => { prefs.example = value })
  suggest(models, SPEECH_MODELS); suggest(examples, TTS_EXAMPLES)
  const rate = number('speed', .5, 2, .05, profileChanged), volume = number('volume', 0, 100, 1), parallel = number('parallel', 1, 8, 1)
  volume.oninput = () => { const value = volume.valueAsNumber; if (value >= 0 && value <= 100) { prefs.volume = value; save() } }

  const secret = elem('input', null, { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'sk-or-v1-…' })
  const secretRow = elem('div', null, { hidden: true }, label('OpenRouter v1 token', secret))
  const setSecret = (value, text) => { prefs.orToken = value; secret.value = ''; save(); show(); say(text) }
  secret.onchange = () => {
    const value = secret.value.trim()
    if (/^sk-or-v1-[\w-]+$/.test(value)) setSecret(value, '已更新 OpenRouter token')
    else if (value) say('只接受 OpenRouter v1 token')
  }
  secret.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); secret.onchange() } }
  const forget = button('🚮skey', () => { setSecret('', '已清除 OpenRouter token'); secret.focus() }); forget.hidden = true

  const det = text => elem('div', text, { className: 'det' })
  const gateway = det(''), total = det(''), status = det(''), source = det(path ?? '没有已载入的文章')
  status.setAttribute('role', 'status')
  const timeline = elem('ol'), times = elem('details', null, { hidden: true }, elem('summary', '句子时间戳'), timeline)
  const shown = (sentences, { cues }) => {
    timeline.replaceChildren(...cues.map(({ startMs, endMs }, i) => elem('li', `${timeText(startMs)}–${timeText(endMs)} · ${sentences[i].text}`)))
    times.hidden = false; source.textContent = path; view.status()
  }

  let ready = false, probe
  const stopProbe = () => { probe?.abort(); probe = null }
  // Opening the settings looks for this article's file; it neither plays nor asks for permission.
  const inspect = async () => {
    if (!doc || ['render', 'open'].includes(state().kind)) return
    stopProbe()
    const check = probe = new AbortController()
    view.status()
    try {
      const sentences = readArticle(articleOf(el)), archive = await whole.current(doc, sentences, check.signal)
      if (archive && !check.signal.aborted) shown(sentences, archive)
    } catch (e) { if (!check.signal.aborted) source.textContent = `${path} · ${e.message}` }
    if (probe === check) { probe = null; view.status() }
  }
  const play = button('🎉', () => state().kind === 'sample' ? cancel('已停止例句') : sample(example.value.trim() || TTS_EXAMPLES[0]))
  const render = button('渲染', () => {
    if (state().kind === 'render') cancel('已取消渲染')
    else if (times.hidden) whole.render(el, doc, shown)
    else { times.hidden = true; whole.close(doc); cancel('本篇使用合成') }
  })
  const file = elem('input', null, { type: 'file', accept: '.tts', hidden: true, onchange() {
    const picked = file.files[0]; file.value = ''
    if (picked) { stopProbe(); whole.load(el, doc, picked, shown) }
  } })
  const load = button('导入…', () => state().kind === 'open' ? cancel('已取消导入') : file.click())
  const wipe = button('清缓存', () => clear(doc))
  const inputs = [model, voice, rate, volume, parallel, secret, forget, example]

  const show = () => {
    model.value = prefs.model; voice.value = voiceName(prefs.model, profileOf().voice); example.value = prefs.example || TTS_EXAMPLES[0]
    rate.value = prefs.speed; volume.value = prefs.volume; parallel.value = prefs.parallel
    for (const node of inputs) node.disabled = !ready
    rate.disabled ||= !nativeRate(prefs.model)
    suggest(voices, voicesOf(prefs.model))
    secretRow.hidden = !!prefs.orToken; forget.hidden = !prefs.orToken
    const { model: shownModel, orToken } = prefs
    void route(shownModel).then(way => `${way.name} · ${way.shared ? '只读复用宿主 token' : 'TTS token'}`, e => e.message)
      .then(text => { if (prefs.model === shownModel && prefs.orToken === orToken) gateway.textContent = text })
  }
  const head = elem('div', null, null, elem('div', null, { className: 'tts-sliders tts-pair' }, label('音色', voice), play, label('模型', model)), models, voices, gateway)
  const more = elem('details', null, null, elem('summary', 'TTS'),
    elem('div', null, { className: 'tts-sliders' }, label('语速', rate), label('音量 (%)', volume), label('并行数', parallel)),
    secretRow, label('例句', example), examples, source,
    elem('div', null, { className: 'row' }, render, wipe, forget, load), file, times, total, status)
  const view = {
    status() {
      const { kind, clearing, text } = state(), rendering = kind === 'render', opening = kind === 'open', off = !ready || !doc || clearing
      status.textContent = text
      play.textContent = kind === 'sample' ? '⏹' : '🎉'
      play.disabled = !ready || clearing || rendering || opening
      render.textContent = rendering ? '取消渲染' : times.hidden ? '渲染' : '切回合成'
      render.disabled = off || !!probe || opening
      load.textContent = opening ? '取消导入' : '导入…'
      load.disabled = off || rendering
      wipe.disabled = off
    },
    async sizes() {
      try { const { current, total: all } = await sizes(doc); total.textContent = `本篇 ${sizeLabel(current)} · 总缓存 ${sizeLabel(all)}` }
      catch { total.textContent = 'IndexedDB 不可用' }
    },
    close() { stopProbe(); head.remove(); more.remove() },
  }
  more.ontoggle = () => { if (more.open) { void view.sizes(); void inspect() } else { stopProbe(); view.status() } }
  container.append(head, more); view.status()
  for (const node of inputs) node.disabled = true
  void prefsReady().then(() => { ready = true; show(); view.status() })
  return view
}

// crypto.subtle exists only in a secure context: a page opened over plain http from another device hashes in JS, to the same keys.
, digest = async value => {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  return Array.from(crypto.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)) : sha256(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

, sha256 = bytes => {
  // The constants: the first 32 bits of the fractional parts of the square (H) and cube (K) roots of the first primes.
  const H = [], K = [], frac = x => (x - Math.floor(x)) * 2 ** 32 | 0, rotr = (x, n) => x >>> n | x << 32 - n
  for (let n = 2; K.length < 64; n++) {
    let prime = true
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break }
    if (prime) { if (H.length < 8) H.push(frac(Math.sqrt(n))); K.push(frac(Math.cbrt(n))) }
  }
  const data = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64), view = new DataView(data.buffer), w = new Int32Array(64)
  data.set(bytes); data[bytes.length] = 0x80
  view.setUint32(data.length - 8, Math.floor(bytes.length / 2 ** 29)); view.setUint32(data.length - 4, bytes.length << 3)
  for (let at = 0; at < data.length; at += 64) {
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = view.getInt32(at + i * 4)
      else {
        const x = w[i - 15], y = w[i - 2]
        w[i] = w[i - 16] + (rotr(x, 7) ^ rotr(x, 18) ^ x >>> 3) + w[i - 7] + (rotr(y, 17) ^ rotr(y, 19) ^ y >>> 10)
      }
      const t1 = h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0
      const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) | 0
      h = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = H[i] + v | 0 })
  }
  const out = new DataView(new ArrayBuffer(32)); H.forEach((v, i) => out.setInt32(i * 4, v))
  return new Uint8Array(out.buffer)
}

, keyOfAudio = (text, { speed, voice, model }) => digest([text, speed, voice, model])
, revisionOf = sentences => digest(sentences.map(s => s.text))

, runConcurrent = async (items, parallel, signal, run) => {
  const failure = new AbortController(), active = AbortSignal.any([signal, failure.signal])
  let next = 0
  const worker = async () => {
    while (!active.aborted && next < items.length) {
      const i = next++
      try { await run(items[i]) }
      catch (e) { if (!active.aborted) failure.abort(e) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, items.length) }, worker))
  active.throwIfAborted()
}

, sizeLabel = n => `${(n / 1024 ** 2).toFixed(2)} MiB`

// ---- IndexedDB: prefs/cursors in `meta`, clips in `audio` (LRU by `last`, owners in `docs`) ----
, idbRequest = r => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error)
})

, idbWalk = (r, visit) => new Promise((resolve, reject) => {
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const c = r.result
    if (!c) return resolve()
    try { if (visit(c) === false) resolve(); else c.continue() } catch (e) { reject(e) }
  }
})

, makeCache = () => {
  let opened
  const open = () => opened ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('mdv-tts', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta')
      const audio = r.result.createObjectStore('audio', { keyPath: 'key' })
      audio.createIndex('last', 'last')
      audio.createIndex('docs', 'docs', { multiEntry: true })
    }
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null }; resolve(r.result) }
    r.onerror = () => reject(r.error)
    r.onblocked = () => reject(new Error('其他页面占用了 TTS 缓存'))
  })
  const tx = async (names, mode, fn, signal) => {
    signal?.throwIfAborted()
    const db = await open()
    signal?.throwIfAborted()
    const t = db.transaction(names, mode)
    let active = true
    const done = new Promise((resolve, reject) => {
      t.oncomplete = () => { active = false; resolve() }
      t.onabort = () => { active = false; reject(signal?.aborted ? signal.reason : t.error ?? new Error('TTS 缓存写入已取消')) }
    })
    done.catch(() => {})
    const abort = () => { if (active) try { t.abort() } catch {} }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const result = await fn(...names.map(n => t.objectStore(n)))
      await done
      return result
    } catch (e) { abort(); await done.catch(() => {}); throw e }
    finally { signal?.removeEventListener('abort', abort) }
  }
  return {
    meta: key => tx(['meta'], 'readonly', store => idbRequest(store.get(key))),
    setMeta: (key, value) => tx(['meta'], 'readwrite', store => idbRequest(store.put(value, key))),
    has: (keys, signal) => tx(['audio'], 'readonly', async audio => {
      const found = []
      await Promise.all(Array.from(keys, key => idbRequest(audio.getKey(key)).then(hit => { if (hit !== undefined) found.push(key) })))
      return found
    }, signal),
    // Touch: mark as recently used and owned by `doc`.
    get: (key, doc, signal) => tx(['audio'], 'readwrite', async audio => {
      const row = await idbRequest(audio.get(key))
      if (!row) return null
      if (!row.docs.includes(doc)) row.docs.push(doc)
      row.last = Date.now()
      audio.put(row)
      return row
    }, signal),
    // Returns the keys evicted to stay under the limit.
    put: (row, doc, signal) => tx(['audio', 'meta'], 'readwrite', async (audio, meta) => {
      if (row.blob.size > CACHE_LIMIT) throw new Error('音频超过缓存上限')
      const old = await idbRequest(audio.get(row.key)), docs = old?.docs ?? []
      if (!docs.includes(doc)) docs.push(doc)
      let used = (await idbRequest(meta.get('bytes')) ?? 0) + row.blob.size - (old?.blob.size ?? 0), removed
      if (used > CACHE_LIMIT) await idbWalk(audio.index('last').openCursor(), c => {
        if (c.primaryKey === row.key) return
        used -= c.value.blob.size; (removed ??= []).push(c.primaryKey); c.delete()
        if (used <= CACHE_LIMIT) return false
      })
      audio.put({ ...row, docs, last: Date.now() }); meta.put(used, 'bytes')
      return removed
    }, signal),
    sizes: doc => tx(['audio', 'meta'], 'readonly', async (audio, meta) => {
      const total = await idbRequest(meta.get('bytes')) ?? 0
      let current = 0
      if (doc) await idbWalk(audio.index('docs').openCursor(IDBKeyRange.only(doc)), c => { current += c.value.blob.size })
      return { total, current }
    }),
    // Drops this doc's claim on every clip; clips no other doc uses are deleted.
    clear: doc => tx(['audio', 'meta'], 'readwrite', async (audio, meta) => {
      let used = await idbRequest(meta.get('bytes')) ?? 0, removed
      await idbWalk(audio.index('docs').openCursor(IDBKeyRange.only(doc)), c => {
        const row = c.value
        if (row.docs.length === 1) { used -= row.blob.size; (removed ??= []).push(c.primaryKey); c.delete() }
        else { row.docs = row.docs.filter(d => d !== doc); c.update(row) }
      })
      meta.put(used, 'bytes')
      return removed
    }),
  }
}

// ---- `.tts` file: magic | u32 header length | JSON header | clip bytes, in playback order ----
// header = { version, doc, revision, parts: [{ s: sentence, a, b: text range in it, type, size, ms }] }
, packArchive = (doc, revision, clips) => {
  const parts = clips.map(c => ({ s: c.first, a: c.start, b: c.start + c.text.length, type: audioType(c.blob), size: c.blob.size, ms: c.ms }))
  if (parts.some(p => !TTS_AUDIO_TYPES.includes(p.type) || p.ms <= 0)) throw new Error('有音频格式无法识别或时长为零，无法生成 .tts')
  const head = new TextEncoder().encode(JSON.stringify({ version: 1, doc, revision, parts }))
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, head.length, true)
  return new Blob([TTS_MAGIC, length, head, ...clips.map(c => c.blob)], { type: 'application/octet-stream' })
}

// Validates and indexes a file; the result is what playback and the timeline use.
, readArchive = async (file, doc, revision, count) => {
  const bad = () => new Error('无效的 .tts 文件')
  if (file.size < 12 || await file.slice(0, 8).text() !== TTS_MAGIC) throw bad()
  const headLength = new DataView(await file.slice(8, 12).arrayBuffer()).getUint32(0, true)
  if (headLength > 8 * 1024 * 1024 || 12 + headLength > file.size) throw bad()
  let index
  try { index = JSON.parse(await file.slice(12, 12 + headLength).text()) } catch { throw bad() }
  if (index?.version !== 1 || index.doc !== doc || !Array.isArray(index.parts) || !index.parts.length) throw new Error('此 .tts 的文档或格式不匹配')
  if (index.revision !== revision) throw new Error(STALE_TTS)
  let at = 12 + headLength, startMs = 0, sentence = -1
  const cues = Array.from({ length: count })
  const parts = index.parts.map((p, n) => {
    const whole = v => Number.isSafeInteger(v) && v >= 0
    if (!p || !whole(p.size) || !whole(p.ms) || !p.ms || !TTS_AUDIO_TYPES.includes(p.type) || !whole(p.a) || p.b <= p.a) throw bad()
    if (p.s !== sentence && p.s !== sentence + 1) throw new Error('整篇文件的句子顺序不符')
    sentence = p.s
    if (!(sentence < count)) throw new Error(STALE_TTS)
    const part = { s: p.s, a: p.a, b: p.b, ms: p.ms, startMs, ref: `${index.revision}:${n}:${p.size}`, blob: file.slice(at, at + p.size, p.type) }
    cues[p.s] = { startMs: cues[p.s]?.startMs ?? startMs, endMs: startMs + p.ms }
    at += p.size; startMs += p.ms
    return part
  })
  if (at !== file.size || sentence !== count - 1) throw new Error(at === file.size ? STALE_TTS : '整篇文件的音频不完整')
  return { doc, revision, parts, cues }
}

, timeText = ms => `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`
, audioType = blob => blob.type.split(';', 1)[0].toLowerCase()
, formatOf = blob => audioType(blob).replace(/^audio\/(x-)?/, '').replace('mpeg', 'mp3')

// ---- playback: one <audio> element for every clip (Safari allows play() per element: the first gesture covers the rest) ----
, makeMedia = () => {
  let volume = 1
  const player = new Audio()
  const audioError = () => new Error('无法播放语音音频：格式不受支持或文件已损坏')

  const openAudio = (blob, preload = 'auto') => {
    const audio = new Audio(), url = URL.createObjectURL(blob)
    audio.preload = preload
    audio.src = url
    return { audio, close() { audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url) } }
  }

  const waitAudio = (audio, signal, events, ready) => {
    signal?.throwIfAborted()
    if (audio.error) throw audioError()
    if (ready()) return
    return new Promise((resolve, reject) => {
      const listeners = new AbortController(), options = { signal: listeners.signal }
      const finish = error => { listeners.abort(); if (error !== undefined) reject(error); else resolve() }
      for (const event of events) audio.addEventListener(event, () => { if (ready()) finish() }, options)
      audio.addEventListener('error', () => finish(audioError()), options)
      signal?.addEventListener('abort', () => finish(signal.reason), options)
    })
  }

  const duration = async (blob, signal) => {
    const { audio, close } = openAudio(blob, 'metadata')
    try {
      await waitAudio(audio, signal, ['loadedmetadata'], () => audio.readyState >= 1)
      if (audio.duration === Infinity) {
        // Containers without a duration header reveal it when seeking to EOF.
        audio.currentTime = 1e10
        await waitAudio(audio, signal, ['durationchange', 'seeked'], () => Number.isFinite(audio.duration) || !audio.seeking)
      }
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) throw new Error('无法确定语音音频时长')
      return audio.duration
    } finally { close() }
  }

  // `clock(read, length)` is called once playback starts; read() is the position in seconds.
  const play = async (blob, { start = 0, signal, clock } = {}) => {
    signal?.throwIfAborted()
    const audio = player, url = URL.createObjectURL(blob)
    audio.preload = 'auto'; audio.src = url; audio.volume = volume
    try {
      if (start > 0) {
        await waitAudio(audio, signal, ['loadedmetadata'], () => audio.readyState >= 1)
        if (start >= audio.duration) return
        audio.currentTime = start
      }
      await new Promise((resolve, reject) => {
        const listeners = new AbortController(), options = { signal: listeners.signal }
        let last
        const read = () => last ?? audio.currentTime
        const finish = error => { last = audio.currentTime; listeners.abort(); if (error !== undefined) reject(error); else resolve() }
        audio.addEventListener('ended', () => finish(), options)
        audio.addEventListener('error', () => finish(audioError()), options)
        signal?.addEventListener('abort', () => { audio.pause(); finish(signal.reason) }, options)
        audio.play().then(() => { if (!listeners.signal.aborted) clock?.(read, Number.isFinite(audio.duration) ? audio.duration : null) }, error => {
          if (!listeners.signal.aborted) finish(error.name === 'NotAllowedError' ? new Error('浏览器阻止了语音播放，请再次点击播放') : audioError())
        })
      })
    } finally { audio.pause(); URL.revokeObjectURL(url) }
  }

  const setVolume = value => { volume = value; player.volume = value }
  return { duration, play, setVolume }
}

const
  va‍‍‍rs = 'init-table'
, SWEEP_MS = 140
, IDLE_MS = 5000

const
  va‍‍‍‍rs = 'init'
, CACHE_LIMIT = 200 * 1024 ** 2   // shared by all articles

const
  va‍‍‍‍‍rs = 'init-table'
, TTS_EXAMPLES = [
  '出门记得带伞，下午可能会下雨。',
  '这碗面不要放葱，辣椒另外给我就好。',
  '我在地铁站二号出口等你，不用着急。',
  '牛奶快喝完了，回家的时候顺手买一盒吧。',
  'Could you save me a seat by the window? I’ll be there in ten minutes.',
  '把 Promise.all 换成 Promise.allSettled 以后，单个 timeout 不会让整批结果提前返回。',
  'p99 从 1.2 s 降到 80 ms，不代表 cold start 消失了；先看 cache hit 和 cache miss 的比例。',
]

, STALE_TTS = '整篇文件已过期，请重新渲染'
, TTS_MAGIC = 'MDVTTS1\n'
, TTS_AUDIO_TYPES = ['audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/wav']
