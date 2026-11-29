#!/usr/bin/env node
// Rebuild vendor/pi.mjs: pi's agent loop (@mariozechner/pi-agent-core) + its OpenAI-compatible streaming (@mariozechner/pi-ai/openai-completions),
// one browser ES module. The chat passes its own streamFn and model objects, so the other providers (lazy imports), pi's model catalogue and its
// default stream registry are stubbed out.
//   mkdir /tmp/pi && cd /tmp/pi && npm i --ignore-scripts @mariozechner/pi-ai@0.73.1 @mariozechner/pi-agent-core@0.73.1 esbuild-wasm
//   node <repo>/tools/vendor-pi.mjs <repo>/vendor/pi.mjs
import { createRequire } from 'node:module'
import { join } from 'node:path'
const cwd = process.cwd() + '/', need = createRequire(cwd), out = process.argv[2] ?? 'pi.mjs'
const esbuild = need('esbuild-wasm'), ai = join(cwd, 'node_modules/@mariozechner/pi-ai/dist')
const shim = `export { EventStream, AssistantMessageEventStream, createAssistantMessageEventStream } from ${JSON.stringify(ai + '/utils/event-stream.js')}
export { validateToolArguments } from ${JSON.stringify(ai + '/utils/validation.js')}
export const streamSimple = () => { throw new Error('pi.mjs: pass a streamFn') }`
const stub = { name: 'stub', setup(b) {
  b.onResolve({ filter: /^@mariozechner\/pi-ai$/ }, () => ({ path: 'pi-ai-shim', namespace: 'stub' }))           // what pi-agent-core imports from pi-ai's root
  b.onResolve({ filter: /models\.generated\.js$/ }, () => ({ path: 'models', namespace: 'stub' }))              // the catalogue (~300k): models come from the chat
  b.onLoad({ filter: /.*/, namespace: 'stub' }, a => ({ contents: a.path === 'models' ? 'export const MODELS = {}' : shim, resolveDir: cwd })) } }
await esbuild.build({ bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, outfile: out, plugins: [stub], legalComments: 'eof',
  banner: { js: '// pi-agent-core + pi-ai/openai-completions 0.73.1 (MIT, github.com/badlogic/pi-mono) — built by tools/vendor-pi.mjs' },
  stdin: { resolveDir: cwd, contents: `export { runAgentLoopContinue } from ${JSON.stringify(join(cwd, 'node_modules/@mariozechner/pi-agent-core/dist/agent-loop.js'))}
export { streamSimpleOpenAICompletions } from '@mariozechner/pi-ai/openai-completions'
export { createAssistantMessageEventStream } from ${JSON.stringify(ai + '/utils/event-stream.js')}` } })
console.log('wrote', out)
