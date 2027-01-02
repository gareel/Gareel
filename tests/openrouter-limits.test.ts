import { APICallError, generateText, RetryError } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { expect, test } from 'vitest'
import { errorOf } from '../src/main/error'
import { isOpenRouter, limitOf, withLimits } from '../src/main/openrouter-limits'

const FREE = 'z-ai/glm-5.3:free'
const refusal = (statusCode: number, message: string, responseHeaders = {}, metadata = {}) =>
  new APICallError({ message, url: '', requestBodyValues: {}, statusCode, responseHeaders, responseBody: JSON.stringify({ error: { message, metadata } }) })

test('the free limit of a day says how many, until when and what else there is', () => {
  const reset = Date.now() + 3_600_000
  const text = limitOf(refusal(429, 'Rate limit exceeded', { 'x-ratelimit-limit': '50', 'x-ratelimit-reset': String(reset) }), FREE)
  expect(text).toMatch(/^Free limit reached\. OpenRouter allows 50 free requests a day\. You can go on after \d/)
  expect(text).toContain('10 credits')
  const paid = limitOf(refusal(429, 'Rate limit exceeded', { 'x-ratelimit-limit': '1000' }), FREE)
  expect(paid).toContain('1,000 free requests a day. You can go on tomorrow')
  expect(paid).not.toContain('10 credits')
  expect(limitOf(refusal(429, 'Rate limit exceeded: free-models-per-day'), 'openrouter/free')).toMatch(/^Free limit reached\./)
})

test('the limit of a minute asks to wait, and a busy model keeps its own text', () => {
  expect(limitOf(refusal(429, 'Rate limit exceeded', { 'x-ratelimit-limit': '20' }), FREE)).toContain('Wait a minute')
  expect(limitOf(refusal(429, 'Provider is overloaded'), FREE)).toBeUndefined()
  expect(limitOf(refusal(429, 'Rate limit exceeded', { 'x-ratelimit-limit': '60' }), 'z-ai/glm-5.3')).toBeUndefined()
  expect(limitOf(refusal(500, 'Server error'), FREE)).toBeUndefined()
})

test('too little credit says so, unless it passes by itself or is a limit on the key', () => {
  expect(limitOf(refusal(402, 'Insufficient credits'), 'openai/gpt-6')).toMatch(/^Not enough credit\..+:free/)
  expect(limitOf(refusal(402, 'Insufficient credits'), FREE)).not.toContain('choose')
  expect(limitOf(refusal(402, 'Wait', {}, { limit_source: 'openrouter_in_flight_budget' }), 'openai/gpt-6')).toBeUndefined()
  expect(limitOf(refusal(402, 'Key', {}, { limit_source: 'openrouter_key_limit' }), 'openai/gpt-6')).toBeUndefined()
})

test('a busy model is tried again and then says so; a limit is not tried again', async () => {
  const attempt = async (error: Error) => {
    let calls = 0
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        calls++
        throw error
      }
    })
    const said = await generateText({ model: withLimits(model, FREE), prompt: 'hi', maxRetries: 1 }).then(String, errorOf)
    return { calls, said }
  }
  const busy = await attempt(refusal(429, 'Provider returned error', { 'retry-after-ms': '1' }))
  expect(busy.calls).toBe(2)
  expect(busy.said).toMatch(/^This model is too busy/)
  const limit = await attempt(refusal(429, 'Rate limit exceeded', { 'x-ratelimit-limit': '50' }))
  expect(limit.calls).toBe(1)
  expect(limit.said).toMatch(/^Free limit reached/)
})

test('only OpenRouter itself, and after several tries the last reason', () => {
  expect(isOpenRouter('https://openrouter.ai/api/v1')).toBe(true)
  expect(isOpenRouter('https://openrouter.ai.example.com/v1')).toBe(false)
  const last = new Error('Provider is overloaded')
  expect(errorOf(new RetryError({ message: 'Failed after 3 attempts.', reason: 'maxRetriesExceeded', errors: [last] }))).toBe('Provider is overloaded')
})
