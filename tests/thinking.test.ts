import { generateText, tool } from 'ai'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { z } from 'zod'

const saved: any = {}
vi.mock('electron', () => ({
  app: { getPath: () => '' },
  shell: {},
  nativeImage: {},
  net: { fetch: (...args: any[]) => (fetch as any)(...args) },
  safeStorage: {}
}))
vi.mock('../src/main/settings', () => ({
  activeProvider: (settings: any) => settings.providers[0],
  loadSettings: () => ({ providers: [saved] }),
  decrypt: (key: string) => key,
  addChatGPT: () => {},
  hostId: () => '',
  saveKey: () => {}
}))
const { modelFor, thinkingLevels } = await import('../src/main/models')
const { LEVELS, levelsOf, reportedLevels } = await import('../src/main/thinking')

const answers = {
  chat: { choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] },
  messages: {
    type: 'message',
    id: 'x',
    model: 'x',
    role: 'assistant',
    content: [{ type: 'text', text: 'ok' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 }
  },
  responses: {
    id: 'x',
    created_at: 1,
    model: 'x',
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', id: 'm', status: 'completed', content: [{ type: 'output_text', text: 'ok', annotations: [] }] }],
    usage: { input_tokens: 1, output_tokens: 1 }
  },
  ollama: { model: 'x', created_at: '2026-01-01T00:00:00Z', message: { role: 'assistant', content: 'ok' }, done: true }
}

// A service with one model, "m". refuse: what it says when it does not take a request.
let bodies: { path: string; body: any }[] = []
let models: any = [{ id: 'm' }]
let refuse: (body: any) => string | undefined = () => undefined
beforeEach(() => {
  bodies = []
  refuse = () => undefined
  vi.stubGlobal('fetch', async (url: any, init: any) => {
    const { pathname: path } = new URL(String(url))
    if (path === '/api/tags') return Response.json({ models: [{ name: 'm' }] })
    if (path === '/api/show') return Response.json({ capabilities: models[0].capabilities })
    if (path.endsWith('/models')) return models ? Response.json({ data: models, models }) : new Response('', { status: 404 })
    const body = JSON.parse(init.body)
    bodies.push({ path, body })
    const said = refuse(body)
    if (said) return Response.json({ error: { message: said } }, { status: 400 })
    if (path === '/api/chat') return Response.json(answers.ollama)
    if (path.endsWith('/messages')) return Response.json(answers.messages)
    if (body.stream) {
      const done = { type: 'response.output_item.done', item: answers.responses.output[0] }
      return new Response([done, { type: 'response.completed', response: answers.responses }].map((event) => `data: ${JSON.stringify(event)}\n`).join(''))
    }
    return Response.json(path.endsWith('/responses') ? answers.responses : answers.chat)
  })
})
afterEach(() => vi.unstubAllGlobals())

// Every test has its own address or model, as what is learned about one is kept.
const use = (provider: object, list: any) => {
  for (const key of Object.keys(saved)) delete saved[key]
  Object.assign(
    saved,
    { id: 'p', type: 'compatible', baseURL: '', model: 'm', key: '{"accessToken":"t","expires":9999999999999,"expiresAt":9999999999999}' },
    provider
  )
  models = list
}
const ask = async (options: object = {}) => {
  const { languageModel } = await modelFor({ providers: [saved] } as any, 'chat-1')
  const before = bodies.length
  const { text } = await generateText({
    model: languageModel,
    prompt: 'hi',
    maxRetries: 0,
    tools: { look: tool({ inputSchema: z.object({}), execute: async () => 'x' }) },
    ...options
  })
  expect(text).toBe('ok')
  return bodies.slice(before)
}
const server = (name: string) => ({ baseURL: `https://${name}.example/v1` })

test('what each kind of service reports about a model', () => {
  const yes = { supported: true }
  const no = { supported: false }
  const levels = (model: any) => reportedLevels(model).levels
  expect(levels({ capabilities: { effort: { ...yes, low: yes, medium: yes, high: yes, xhigh: null, max: yes }, thinking: yes } })).toEqual([
    'low',
    'medium',
    'high',
    'max'
  ])
  expect(levels({ capabilities: { effort: no, thinking: { ...yes, types: { enabled: yes } } } })).toEqual(['low', 'medium', 'high'])
  expect(levels({ capabilities: { effort: no, thinking: { ...no, types: { enabled: no } } } })).toEqual([])
  expect(levels({ supported_reasoning_levels: [{ effort: 'xhigh' }, { effort: 'low' }, { effort: 'new' }] })).toEqual(['low', 'xhigh'])
  expect(levels({ reasoning: { supported_efforts: ['max', 'high', 'none'], mandatory: false } })).toEqual(['none', 'high', 'max'])
  expect(levels({ reasoning: { supported_efforts: null, mandatory: true } })).toEqual(['low', 'medium', 'high'])
  expect(levels({ reasoning: { mandatory: true } })).toEqual([])
  expect(levels({ supported_parameters: ['tools'] })).toEqual([])
  expect(levels({ supported_parameters: ['tools', 'reasoning_effort'] })).toBeUndefined()
  expect(levelsOf(reportedLevels({ id: 'unknown' }), { levels: new Set() })).toEqual(['low', 'medium', 'high'])
})

test('a service nobody knows: nothing by default but the cache key, and the level when chosen', async () => {
  use(server('any'), [{ id: 'm' }])
  expect(await thinkingLevels('p')).toEqual(['low', 'medium', 'high'])
  const [{ body }] = await ask()
  expect(body).not.toHaveProperty('reasoning_effort')
  expect(body.prompt_cache_key).toBe('chat-1')
  saved.thinking = { m: 'high', other: 'low' }
  expect((await ask())[0].body.reasoning_effort).toBe('high')
  // A chat's name asks for the provider's own choice.
  expect((await ask({ reasoning: 'provider-default' }))[0].body).not.toHaveProperty('reasoning_effort')
})

test('a service without a model list still has the choice', async () => {
  use({ ...server('nolist'), thinking: { m: 'low' } }, null)
  expect(await thinkingLevels('p')).toEqual(['low', 'medium', 'high'])
  expect((await ask())[0].body.reasoning_effort).toBe('low')
})

test('a strict service gets the request again without the key, once', async () => {
  use({ ...server('strict'), thinking: { m: 'low' } }, [{ id: 'm' }])
  refuse = (body) => (body.prompt_cache_key ? 'Extra inputs are not permitted' : undefined)
  expect(await ask()).toHaveLength(2)
  const [again, ...more] = await ask()
  expect(more).toEqual([])
  expect(again.body.reasoning_effort).toBe('low')
})

test('a service that takes no level answers without it, and the choice goes away', async () => {
  use({ ...server('nothink'), thinking: { m: 'high' } }, [{ id: 'm' }])
  refuse = (body) => (body.reasoning_effort ? 'Unrecognized request argument supplied: reasoning_effort' : undefined)
  expect(await ask()).toHaveLength(2)
  expect(await thinkingLevels('p')).toEqual([])
  const again = await ask()
  expect(again).toHaveLength(1)
  expect(again[0].body.prompt_cache_key).toBe('chat-1')
})

test('a refusal of one level leaves the others', async () => {
  use({ ...server('onelevel'), thinking: { m: 'low' } }, [{ id: 'm' }])
  refuse = (body) => (body.reasoning_effort === 'low' ? "reasoning_effort does not support 'low' with this model" : undefined)
  await ask()
  expect(await thinkingLevels('p')).toEqual(['medium', 'high'])
})

test('a service that refuses both, without saying what', async () => {
  use({ ...server('both'), thinking: { m: 'low' } }, [{ id: 'm' }])
  refuse = (body) => (body.reasoning_effort || body.prompt_cache_key ? 'Bad request' : undefined)
  expect(await ask()).toHaveLength(3)
  expect(await ask()).toHaveLength(1)
})

test('another error stays as it was, and nothing is learned from it', async () => {
  use({ ...server('broken'), thinking: { m: 'low' } }, [{ id: 'm' }])
  refuse = () => 'You have no credit left'
  await expect(ask()).rejects.toThrow('You have no credit left')
  expect(await thinkingLevels('p')).toEqual(['low', 'medium', 'high'])
  refuse = () => undefined
  const [{ body }] = await ask()
  expect(body).toMatchObject({ reasoning_effort: 'low', prompt_cache_key: 'chat-1' })
})

test('OpenRouter gets the level in its own form', async () => {
  use({ baseURL: 'https://openrouter.ai/api/v1', thinking: { m: 'max' } }, [{ id: 'm', reasoning: { supported_efforts: ['max', 'high'] } }])
  const [{ body }] = await ask()
  expect(body.reasoning).toEqual({ effort: 'max' })
  expect(body).not.toHaveProperty('reasoning_effort')
})

test("OpenAI's own API: tools and thinking together, for a model the library does not know, and nothing is stored there", async () => {
  use({ baseURL: 'https://api.openai.com/v1', model: 'gpt-99', thinking: { 'gpt-99': 'high' } }, [{ id: 'gpt-99' }])
  const [{ path, body }] = await ask()
  expect(path).toBe('/v1/responses')
  expect(body).toMatchObject({ reasoning: { effort: 'high' }, store: false, prompt_cache_key: 'chat-1' })
  expect(body.reasoning).not.toHaveProperty('summary')
  delete saved.thinking
  expect((await ask())[0].body).not.toHaveProperty('reasoning')
})

test('ChatGPT gets the level and the key', async () => {
  use({ type: 'chatgpt', thinking: { m: 'low' } }, [{ slug: 'm', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] }])
  expect(await thinkingLevels('p')).toEqual(['low', 'high'])
  const [{ body }] = await ask()
  expect(body).toMatchObject({ reasoning: { effort: 'low', summary: 'auto' }, prompt_cache_key: 'chat-1', store: false })
})

test('Anthropic gets the level as effort, also for a model the library does not know', async () => {
  const effort = { supported: true, low: { supported: true }, high: { supported: true } }
  use({ type: 'anthropic', model: 'claude-new-9', thinking: { 'claude-new-9': 'high' } }, [{ id: 'claude-new-9', capabilities: { effort } }])
  expect(await thinkingLevels('p')).toEqual(['low', 'high'])
  const [{ body }] = await ask()
  expect(body.output_config).toEqual({ effort: 'high' })
  expect(body).not.toHaveProperty('prompt_cache_key')
  delete saved.thinking
  expect((await ask())[0].body).not.toHaveProperty('output_config')
})

test('Ollama: on and off for models that think, off at first, and no choice for the others', async () => {
  use({ type: 'ollama' }, [{ capabilities: ['tools', 'thinking'] }])
  expect(await thinkingLevels('p')).toEqual(['none', 'high'])
  expect((await ask())[0].body.think).toBe(false)
  saved.thinking = { m: 'high' }
  expect((await ask())[0].body.think).toBe(true)
  models = [{ capabilities: ['tools'] }]
  await ask()
  expect(await thinkingLevels('p')).toEqual([])
})

test('every level has a name in the menu', async () => {
  const { readFileSync } = await import('node:fs')
  const names = /const levelNames[^{]*\{([^}]*)\}/.exec(readFileSync('src/renderer/src/Chat.tsx', 'utf8'))![1]
  expect([...names.matchAll(/(\w+):/g)].map((match) => match[1])).toEqual([...LEVELS])
})

test('a model reported as unable to use tools is refused before anything is sent', async () => {
  use({ baseURL: 'https://toolless.test/v1' }, [{ id: 'm', supported_parameters: ['temperature'] }])
  await expect(modelFor({ providers: [saved] } as any, 'chat-1')).rejects.toThrow('m cannot use tools')
  expect(bodies).toEqual([])
  use({ baseURL: 'https://tools.test/v1' }, [{ id: 'm', supported_parameters: ['tools'] }])
  await expect(modelFor({ providers: [saved] } as any, 'chat-1')).resolves.toBeTruthy()
})
