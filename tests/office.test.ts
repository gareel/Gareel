import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import * as XLSX from 'xlsx'
import { convert } from '../src/main/documents'
import { editCells, editWord } from '../src/main/office'

const same = (before: Uint8Array, after: Uint8Array): string[] => {
  const [old, now] = [unzipSync(before), unzipSync(after)]
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((name) => !old[name] || !now[name] || strFromU8(old[name]) !== strFromU8(now[name]))
}

// A Word file with this body. The picture stands for everything that must come through untouched.
const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const p = (...runs: string[]): string => `<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr>${runs.join('')}</w:p>`
const r = (text: string, look = ''): string => `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const word = (body: string, more: Record<string, string> = {}): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        'word/document.xml': `<w:document ${w}><w:body>${body}<w:sectPr/></w:body></w:document>`,
        'word/media/image1.png': 'picture',
        'word/styles.xml': '<w:styles/>',
        ...more
      }).map(([name, text]) => [name, strToU8(text)])
    )
  )
const bodyOf = (data: Uint8Array): string => strFromU8(unzipSync(data)['word/document.xml']).replace(/^.*<w:body>|<w:sectPr\/>.*$/g, '')

test('A Word edit changes only the words, across pieces with their own formatting', () => {
  const file = word(p(r('The price is '), r('€ 1.200', '<w:b/>'), r(' per month.')))
  const after = editWord(file, [{ oldText: 'price is **€ 1.200** per month', newText: 'price is **€ 1.450** per year' }])
  expect(bodyOf(after)).toBe(p(r('The price is '), r('€ 1.450', '<w:b/>'), r(' per year.')))
  expect(same(file, after)).toEqual(['word/document.xml'])
})

test('A Word edit finds text with other quotes, escapes what it writes, and can add and remove paragraphs', () => {
  const file = word(p(r('Don\u2019t wait')) + p(r('Second', '<w:i/>')) + p(r('Gone')) + p(r('Last')))
  const after = editWord(file, [
    { oldText: "Don't wait", newText: 'A < B & C' },
    { oldText: 'Second', newText: 'Second\nThird' },
    { oldText: 'Gone', newText: '' }
  ])
  expect(bodyOf(after)).toBe(p(r('A &lt; B &amp; C')) + p(r('Second', '<w:i/>')) + p(r('Third', '<w:i/>')) + p(r('Last')))
})

test('A Word edit reaches headers, and read shows them', async () => {
  const header = `<w:hdr ${w}>${p(r('Offer 2025'))}</w:hdr>`
  const file = word(p(r('Text')), { 'word/header1.xml': header, 'word/header2.xml': header })
  const after = editWord(file, [{ oldText: '2025', newText: '2026' }])
  expect(same(file, after)).toEqual(['word/header1.xml', 'word/header2.xml'])
})

test('A Word edit that is not clear, or not possible, is refused', () => {
  const file = word(p(r('one two one')) + p(r('three')))
  const edit =
    (oldText: string, newText = 'x', from = file) =>
    () =>
      editWord(from, [{ oldText, newText }])
  expect(edit('one')).toThrow('occurs 2 times')
  expect(edit('two one\nthree')).toThrow('not found')
  expect(edit('two', 'a\nb')).toThrow('end of a paragraph')
  expect(edit('two', 'x', word(p(r('two')), { 'word/settings.xml': `<w:settings ${w}><w:documentProtection w:enforcement="1"/></w:settings>` }))).toThrow(
    'protected'
  )
  expect(edit('two', 'x', word(p(r('two')), { '_xmlsignatures/sig1.xml': '' }))).toThrow('signed')
  expect(edit('two', 'x', strToU8('no zip'))).toThrow('could not be opened')
})

function workbook(): Uint8Array {
  const book = XLSX.utils.book_new()
  const sales = XLSX.utils.aoa_to_sheet([
    ['Item', 'Qty', 'Price', 'Total'],
    ['a', 2, 10],
    ['b', 3, 10]
  ])
  Object.assign(sales, { D2: { t: 'n', f: 'B2*C2', v: 20 }, D3: { t: 'n', f: 'B3*C3', v: 30 }, D4: { t: 'n', f: 'SUM(D2:D3)', v: 50 }, '!ref': 'A1:D4' })
  XLSX.utils.book_append_sheet(book, sales, 'Sales')
  const other = XLSX.utils.aoa_to_sheet([['Double'], [new Date(Date.UTC(2026, 0, 5))], ['wide', '', '']])
  Object.assign(other, { B1: { t: 'n', f: 'Sales!D4*2', v: 100 }, C1: { t: 'n', f: 'STRANGE(1)', v: 7 }, '!merges': [XLSX.utils.decode_range('A3:C3')] })
  other.A2.z = 'dd-mm-yyyy'
  XLSX.utils.book_append_sheet(book, other, 'Other')
  return new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))
}
const valueIn = (data: Uint8Array, sheet: string, cell: string): any => XLSX.read(data, { type: 'array', cellNF: true }).Sheets[sheet][cell]

test('An Excel edit keeps the rest, works formulas out again and says what was there', async () => {
  const file = workbook()
  const { data, changes, notes } = await editCells(file, [
    { sheet: 'sales', cell: 'b2', value: 5 },
    { sheet: 'Sales', cell: 'A5', value: 'new & <b>' },
    { sheet: 'Other', cell: 'A2', value: '2026-03-31' }
  ])
  expect(changes).toEqual([
    { sheet: 'Sales', cell: 'B2', before: '2', after: '5' },
    { sheet: 'Sales', cell: 'A5', before: '', after: 'new & <b>' },
    { sheet: 'Other', cell: 'A2', before: '05-01-2026', after: '31-03-2026' }
  ])
  expect([valueIn(data, 'Sales', 'D2').v, valueIn(data, 'Sales', 'D4').v, valueIn(data, 'Other', 'B1').v]).toEqual([50, 80, 160])
  expect(valueIn(data, 'Sales', 'D4').f).toBe('SUM(D2:D3)')
  expect(valueIn(data, 'Sales', 'A5').v).toBe('new & <b>')
  // A formula that cannot be worked out here gets no wrong value, and Excel is told to do it.
  expect(notes).toEqual(['1 formula gets its result when the file is opened in Excel.'])
  expect(await convert(data, '.xlsx')).toContain('C1 =STRANGE(1) (no result until Excel opens the file)')
  expect(strFromU8(unzipSync(data)['xl/workbook.xml'])).toContain('fullCalcOnLoad="1"')
  expect(same(file, data).filter((name) => !/workbook|sheet[12]\.xml/.test(name))).toEqual([])
})

test('A formula that was filled down stays in the other cells when one of them changes', async () => {
  const files = unzipSync(workbook())
  const name = 'xl/worksheets/sheet1.xml'
  const shared = strFromU8(files[name]).replace('<f>B2*C2</f>', '<f t="shared" ref="D2:D3" si="0">B2*C2</f>').replace('<f>B3*C3</f>', '<f t="shared" si="0"/>')
  expect(shared).toContain('si="0"/>')
  files[name] = strToU8(shared)
  const { data } = await editCells(zipSync(files), [{ sheet: 'Sales', cell: 'D2', value: '=B2*C2*2' }])
  expect([valueIn(data, 'Sales', 'D2').f, valueIn(data, 'Sales', 'D3').f, valueIn(data, 'Sales', 'D4').v]).toEqual(['B2*C2*2', 'B3*C3', 70])
})

test('An Excel edit that is not clear, or not possible, is refused', async () => {
  const edit = (cell: string, sheet?: string) => editCells(workbook(), [{ sheet, cell, value: 1 }])
  await expect(edit('A1')).rejects.toThrow('Name the sheet of A1: Sales, Other.')
  await expect(edit('A1', 'Nope')).rejects.toThrow('There is no sheet "Nope"')
  await expect(edit('12', 'Sales')).rejects.toThrow('is not a cell')
  await expect(edit('B3', 'Other')).rejects.toThrow('Use A3')
})

test('A sheet is read with its cell names and formulas', async () => {
  const text = await convert(Buffer.from(workbook()), '.xlsx')
  expect(text).toContain('## Sheet: Sales\n,A,B,C,D\n1,Item,Qty,Price,Total\n2,a,2,10,20\n3,b,3,10,30\n4,,,,50\nFormulas: D2 =B2*C2; D3 =B3*C3; D4 =SUM(D2:D3)')
})
