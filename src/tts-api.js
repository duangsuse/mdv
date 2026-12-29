// Speech API client: the models with their voices, which gateway serves a model, and one request -> a playable audio Blob.
// No DOM, storage or app state: the caller passes the tokens in and keeps the result.
export const
  va‍rs = 'fn'
, voicesOf = model => SPEECH.get(model).voices.map(v => Array.isArray(v) ? v[0] : v)
, limitOf = model => SPEECH.get(model).limit
, nativeRate = model => !!SPEECH.get(model).rate

// What the user typed or picked -> the voice to send and to cache by. Fish takes a preset's name, `id=<reference>` (or the bare ID) or a free description.
, voiceFor = (model, value) => {
  const { voices } = SPEECH.get(model), text = value.trim() || voicesOf(model)[0]
  const found = voices.find(v => (Array.isArray(v) ? v[0] : v).toLowerCase() === text.toLowerCase())
  if (found) return Array.isArray(found) ? found[1] : found
  if (fishModel(model)) {
    const id = /^(?:id\s*=\s*)?([\da-f]{32})$/i.exec(text)?.[1]
    if (id) return 'id=' + id.toLowerCase()
    if (/^id\s*=/i.test(text)) throw new Error('参考音色格式为 id= 加 32 位十六进制 ID')
    return text
  }
  if (model.startsWith('elevenlabs/') && /^[\da-z]{20}$/i.test(text)) return text
  throw new Error('请选择或填写此模型支持的音色')
}

// The reverse, for display: a preset's name instead of its ID.
, voiceName = (model, voice) => SPEECH.get(model).voices.find(v => Array.isArray(v) && v[1] === voice)?.[0] ?? voice

// host: { provider, token } of the chat, or null · orToken: the reader's own OpenRouter token for TTS.
// A model goes to the host's Magpie / ZenMux if that serves it, else to OpenRouter: with the own token first, then the host's. A token only ever goes to its own gateway.
, routeOf = (model, { host, orToken }) => {
  const shared = host?.token && Object.hasOwn(GATEWAYS, host.provider) && GATEWAYS[host.provider]
  if (shared && shared !== GATEWAYS.openrouter && shared.serves(model)) return { ...shared, token: host.token, shared: true }
  if (orToken) return { ...GATEWAYS.openrouter, token: orToken, shared: false }
  if (shared === GATEWAYS.openrouter) return { ...shared, token: host.token, shared: true }
  throw new Error(geminiModel(model) ? '未配置 token · 需要 Magpie / ZenMux / OpenRouter 之一' : '此模型需要 OpenRouter token')
}

// `route`: what routeOf returned.
, fetchSpeech = async ({ model, voice, speed }, text, route, signal) => {
  if (!SPEECH.has(model)) throw new Error('不支持此朗读模型')
  signal?.throwIfAborted()
  const { name, url, token } = route, format = route.format(model)
  const body = { model, input: text, response_format: format, ...voiceFields(model, voice), ...route.extra(model, speed) }
  let response
  try {
    response = await fetch(url, {
      method: 'POST', redirect: 'error', credentials: 'omit', signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    signal?.throwIfAborted()
    throw new Error(`无法连接 ${name} 语音服务`)
  }
  signal?.throwIfAborted()
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    throw new Error(`${name} 语音请求失败（HTTP ${response.status}）`)
  }
  try {
    const mime = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
    let blob, reply
    // Magpie and ZenMux answer with base64 inside JSON, OpenRouter with the bytes.
    if (mime === 'application/json' || mime?.endsWith('+json')) {
      reply = await response.json()
      if (typeof reply?.audio !== 'string' || !reply.audio) throw new Error()
      const bytes = Uint8Array.from(atob(reply.audio), c => c.charCodeAt(0))
      blob = new Blob([bytes], { type: reply.mime_type ?? reply.media_type ?? '' })
    } else blob = await response.blob()
    blob = await speechAudio(blob, { format, networkL16: route.networkL16 }, reply)
    signal?.throwIfAborted()
    return blob
  } catch {
    signal?.throwIfAborted()
    throw new Error(`${name} 未返回有效的语音音频`)
  }
}

const
  va‍‍rs = 'fn'
, fishModel = model => model.startsWith('fish-audio/')
, geminiModel = model => model.startsWith('google/')
, voiceFields = (model, voice) => !fishModel(model) ? { voice } : voice.startsWith('id=') ? { voice: voice.slice(3) } : { instructions: voice }

// ---- audio: sniff the container, wrap raw PCM as WAV ----
, speechAudio = async (blob, { format, networkL16 }, metadata) => {
  if (!blob.size) throw new Error();
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const is = (offset, tag) => {
    for (let i = 0; i < tag.length; i++) if (head[offset + i] !== tag.charCodeAt(i)) return false;
    return true;
  };
  const [declared, ...fields] = blob.type.split(';').map(s => s.trim());
  const wantPcm = format === 'pcm';
  const pcm = /^(?:audio\/(?:x-)?pcm|audio\/l16)$/.test(declared);
  const unknown = !declared || declared === 'application/octet-stream';
  let type;
  if (is(0, 'RIFF') && is(8, 'WAVE')) type = 'audio/wav';
  else if (is(0, 'OggS')) type = 'audio/ogg';
  else if (is(0, 'fLaC')) type = 'audio/flac';
  else if (is(4, 'ftyp')) type = 'audio/mp4';
  else if (is(0, '\x1a\x45\xdf\xa3')) type = 'audio/webm';
  else if (is(0, 'ID3') || (!wantPcm && unknown && head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) type = 'audio/mpeg';
  else if (wantPcm && (pcm || unknown)) return speechPcmWav(blob, declared, fields, metadata, networkL16);
  else if (!pcm && declared.startsWith('audio/')) return blob;
  else throw new Error();
  return declared === type ? blob : blob.slice(0, blob.size, type);
}

, speechPcmWav = async (blob, type, fields, metadata, networkL16) => {
  const param = name => fields.find(field => field.startsWith(`${name}=`))?.slice(name.length + 1).replace(/^"|"$/g, '');
  // The gateways' PCM is signed little-endian, 24 kHz mono unless specified.
  const rate = Number(param('rate') ?? metadata?.sample_rate ?? 24000);
  const channels = Number(param('channels') ?? metadata?.channels ?? 1);
  const bits = Number(param('bits') ?? metadata?.bit_depth ?? 16);
  const frameBytes = channels * 2;
  if (!Number.isInteger(rate) || rate < 1 || !Number.isInteger(channels) || channels < 1
    || frameBytes > 0xffff || rate * frameBytes > 0xffffffff || bits !== 16
    || blob.size % frameBytes || blob.size > 0xffffffff - 36) throw new Error();
  // By RFC an unqualified audio/L16 is big-endian (`networkL16`), except Gemini's codec=pcm; ZenMux and OpenRouter document theirs as little-endian.
  const bigEndian = param('endian') === 'big' || (networkL16 && type === 'audio/l16' && !param('endian') && param('codec') !== 'pcm');
  let samples = blob;
  if (bigEndian) {
    samples = new Uint8Array(await blob.arrayBuffer());
    for (let i = 0; i < samples.length; i += 2) {
      const high = samples[i];
      samples[i] = samples[i + 1];
      samples[i + 1] = high;
    }
  }
  const header = new Uint8Array(44);
  header.set([82, 73, 70, 70], 0); // RIFF
  header.set([87, 65, 86, 69, 102, 109, 116, 32], 8); // WAVEfmt
  header.set([100, 97, 116, 97], 36); // data
  const view = new DataView(header.buffer);
  view.setUint32(4, 36 + blob.size, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * frameBytes, true);
  view.setUint16(32, frameBytes, true);
  view.setUint16(34, bits, true);
  view.setUint32(40, blob.size, true);
  return new Blob([header, samples], {type: 'audio/wav'});
}

export const
  va‍‍‍rs = 'init-table'
, DEFAULT_MODEL = 'fish-audio/s3-pro:free'

const
  va‍‍‍‍rs = 'init-table'
// ---- tables ----
// Voices: [name, voice] or just the voice; the first is the default.
, FISH_VOICES = [
  ['默认女', 'id=933563129e564b19a115bedd57b7406a'],
  ['孙悟空', 'id=e46d398a855442bfa4e230a83b24705e'],
  ['丁真', 'id=54a5170264694bfc8e9ad98df7bd89c3'],
  ['小新', 'id=5c72743080fa487eb7b4b3e61c8c3719'],
  ['芙宁娜', 'id=0deeb42abac64d5ebeaac36edca2b4f6'],
  ['经典科普', 'id=77f731303ca344528c94a8bcb3709e89'],
  ['纪录片', 'id=aad6ca7e54324a4c8cf550957a0a551c'],
  'Deep, warm, authoritative male 40',
  'Soft, warm, slightly breathy mid-20s female',
  'Fast-paced, energetic male 18 narrator with punchy cadence, gravelly, dramatic pauses',
  'Cheeky, goofy teenage boy, thick nasal playful tone with exaggerated upward inflections',
  'Raspy, energetic, mischievous male 30, sharp articulation, cheeky laughter.',
]

, STEP_VOICES = ['magnetic-voiced-male', 'lively-girl', 'livelybreezy-female', 'elegantgentle-female', 'vibrant-youth', 'soft-spoken-gentleman', 'zixinnansheng']

const
  va‍‍‍‍‍rs = 'init'
, GEMINI_VOICES = 'Enceladus Charon Kore Puck Zephyr Fenrir Leda Orus Aoede Callirrhoe Autonoe Iapetus Umbriel Algieba Despina Erinome Algenib Rasalgethi Laomedeia Achernar Alnilam Schedar Gacrux Pulcherrima Achird Zubenelgenubi Vindemiatrix Sadachbia Sadaltager Sulafat'.split(' ')
, ELEVEN_VOICES = 'george sarah adam alice bella bill brian callum charlie chris daniel eric harry jessica laura liam lily matilda river roger will'.split(' ')

const
  va‍‍‍‍‍‍rs = 'init-table'
, GEMINI = { voices: GEMINI_VOICES, limit: 4000 }
, FISH = { voices: FISH_VOICES, limit: 1000, rate: true }
, ELEVEN = { voices: ELEVEN_VOICES, limit: 4000 }

const
  va‍‍‍‍‍‍‍rs = 'init'
// limit: characters per request · rate: the model has a native speed
, SPEECH = new Map([
  ['google/gemini-3.8-flash-lite-tts', GEMINI], ['google/gemini-3.8-flash-tts', GEMINI],
  ['stepfun/stepaudio-3-tts', { voices: STEP_VOICES, limit: 1000, rate: true }],
  [DEFAULT_MODEL, FISH], ['fish-audio/s3-pro', FISH], ['fish-audio/drama-3', FISH],
  ['elevenlabs/eleven-v4', ELEVEN], ['elevenlabs/eleven-v4-turbo', ELEVEN],
])

const
  va‍‍‍‍‍‍‍‍rs = 'init-table'
// By the host's provider name. format(model): what to ask for · extra(model, speed): fields only this gateway takes · networkL16: a bare audio/L16 is big-endian
, GATEWAYS = {
  magpie: { name: 'Magpie', url: 'http://127.0.0.1:3425/v1/audio/speech', serves: geminiModel, format: () => 'pcm', extra: () => ({}), networkL16: true },
  zenmux: { name: 'ZenMux', url: 'https://zenmux.ai/api/v1/audio/speech', serves: geminiModel, format: () => 'pcm', extra: () => ({}) },
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/audio/speech', serves: () => true, format: model => geminiModel(model) ? 'pcm' : 'mp3',
    extra: (model, speed) => ({ ...nativeRate(model) && { speed }, provider: { allow_fallbacks: false } }) },
}

export const
  va‍‍‍‍‍‍‍‍‍rs = 'init-table'
, SPEECH_MODELS = [...SPEECH.keys()]
