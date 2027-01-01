import { expect, test } from 'vitest'
import { largestCard, shortName, suggest } from '../src/main/suggest-models'

const fits = (memory: number, card: number): string =>
  suggest(memory, card)
    .map((item) => item.fit + (item.best ? '*' : ''))
    .join(', ')

test('the largest model that fits on the graphics card is the best one', () => {
  expect(fits(34, 8.6)).toBe('fast, fast*, slow, slow')
  expect(fits(34, 12.9)).toBe('fast, fast, fast*, slow')
  expect(fits(68, 25.8)).toBe('fast, fast, fast, fast*')
})

test('without a good graphics card, the smallest is', () => {
  expect(fits(17, 0)).toBe('slow*, slow, slow, too large')
  expect(fits(17, 0.5)).toBe('slow*, slow, slow, too large')
  expect(fits(8.6, 0)).toBe('slow*, slow, too large, too large')
  expect(fits(4.3, 0)).toBe('too large, too large, too large, too large')
})

test('reads the largest card from the registry', () => {
  const printed = (...cards: [string, string][]): string =>
    cards.map(([key, value]) => `\r\nHKEY_LOCAL_MACHINE\\X\\{4d}\\${key}\r\n    Name    ${value}\r\n`).join('') + '\r\nEnd of search: 2 match(es) found.\r\n'
  const names = printed(['0000', 'REG_SZ    AMD Radeon 780M Graphics'], ['0001', 'REG_SZ    NVIDIA GeForce RTX 4070 Laptop GPU'])
  expect(largestCard(names, printed(['0000', 'REG_QWORD    0x20000000'], ['0001', 'REG_QWORD    0x1ffc00000']))).toEqual({
    name: 'NVIDIA GeForce RTX 4070 Laptop GPU',
    memory: 8585740288
  })
  expect(largestCard(names, '')).toEqual({ name: 'AMD Radeon 780M Graphics', memory: 0 })
  expect(largestCard('', '')).toBe(null)
})

test('short names of processors and graphics cards', () => {
  const names = {
    'AMD Ryzen 9 8945HS w/ Radeon 780M Graphics': 'Ryzen 9 8945HS',
    'AMD Ryzen 5 5600X 6-Core Processor             ': 'Ryzen 5 5600X',
    'Intel(R) Core(TM) i7-8700 CPU @ 3.20GHz': 'Core i7-8700',
    'Intel(R) Core(TM) Ultra 7 155H': 'Core Ultra 7 155H',
    'NVIDIA GeForce RTX 4070 Laptop GPU': 'RTX 4070 Laptop',
    'AMD Radeon RX 7800 XT': 'Radeon RX 7800 XT'
  }
  for (const [name, short] of Object.entries(names)) expect(shortName(name)).toBe(short)
})
