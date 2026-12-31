import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { diffWordsWithSpace } from 'diff'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

// Changes text in a Word file, or cells in an Excel file, and leaves everything else in it as it was. Both are zip files
// with XML inside: only the parts that hold the text or the cells are written again. What would break is refused.

type Files = Record<string, Uint8Array>

function openZip(data: Uint8Array): Files {
  let files: Files
  try {
    files = unzipSync(data)
  } catch {
    throw new Error('This file could not be opened. It is damaged or protected with a password.')
  }
  if (Object.keys(files).some((name) => name.startsWith('_xmlsignatures/')))
    throw new Error('This file is digitally signed, and any change breaks the signature. Remove the signature in Office first.')
  return files
}
const parse = (data: Uint8Array): Document => new DOMParser().parseFromString(strFromU8(data).replace(/^\uFEFF/, ''), 'text/xml')
const write = (doc: Document): Uint8Array => strToU8(new XMLSerializer().serializeToString(doc))
const list = (found: ArrayLike<Element>): Element[] => Array.from(found)
const children = (node: Node, name?: string): Element[] =>
  Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1 && (!name || (child as Element).localName === name))
const under = (node: Node, name: string): boolean => {
  for (let at = node.parentNode; at; at = at.parentNode) if (at.nodeName === name) return true
  return false
}

// Word

export type TextEdit = { oldText: string; newText: string }
type Piece = { node: Element; text: string; start: number }

// A paragraph's own text. Word cuts it in pieces wherever the formatting changes, and sometimes in between.
function piecesOf(paragraph: Element): Piece[] {
  let start = 0
  const own = (node: Node): boolean => {
    for (let at = node.parentNode; at; at = at.parentNode) if (at.nodeName === 'w:p') return at === paragraph
    return false
  }
  const found: Element[] = []
  const walk = (node: Node): void =>
    children(node).forEach((child) => (['w:t', 'w:tab', 'w:br', 'w:noBreakHyphen'].includes(child.nodeName) ? found.push(child) : walk(child)))
  walk(paragraph)
  return found
    .filter((node) => own(node) && !under(node, 'w:moveFrom') && !under(node, 'w:pPr'))
    .map((node) => {
      const text = node.nodeName === 'w:t' ? (node.textContent ?? '') : node.nodeName === 'w:tab' ? '\t' : node.nodeName === 'w:br' ? '\n' : '-'
      start += text.length
      return { node, text, start: start - text.length }
    })
}
const textOf = (paragraph: Element): string =>
  piecesOf(paragraph)
    .map((piece) => piece.text)
    .join('')

// Characters that look alike, one for one, so a place in the one is the same place in the other.
const alike = (text: string): string =>
  text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[\u2010\u2011]/g, '-')
// The agent reads a document as markdown, and can copy its marks along.
const unmarked = (text: string): string =>
  text
    .replace(/^(#{1,6}|-|\d+\\?\.)\s+/, '')
    .replace(/\*\*|__/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1')

function setText({ node }: Piece, text: string): void {
  node.textContent = text
  node.setAttribute('xml:space', 'preserve')
}

// Puts text in the place of a stretch, in the formatting of what was there, or else of the words before it.
function swap(paragraph: Element, from: number, to: number, added: string): void {
  const pieces = piecesOf(paragraph)
  const touched = pieces.filter((piece) => piece.start < to && piece.start + piece.text.length > from)
  const words = (list: Piece[]): Piece | undefined => list.find((piece) => piece.node.nodeName === 'w:t')
  const place = words(touched) ?? words(pieces.filter((piece) => piece.start < from).reverse()) ?? words(pieces)
  if (added && !place) throw new Error('There is no text here to take the formatting from.')
  for (const piece of new Set([...touched, ...(added ? [place!] : [])])) {
    const start = Math.min(Math.max(from - piece.start, 0), piece.text.length)
    const end = Math.min(Math.max(to - piece.start, start), piece.text.length)
    if (piece.node.nodeName !== 'w:t') piece.node.parentNode!.removeChild(piece.node)
    else setText(piece, piece.text.slice(0, start) + (piece === place ? added : '') + piece.text.slice(end))
  }
}

function replaceIn(paragraph: Element, at: number, length: number, newText: string): void {
  const whole = textOf(paragraph)
  const [first, ...more] = newText.split(/\r?\n/)
  if (more.length && at + length !== whole.length) throw new Error('New paragraphs can only follow the end of a paragraph: take its last words in oldText.')
  const model = piecesOf(paragraph).findLast((piece) => piece.node.nodeName === 'w:t')
  // Only the words that differ, from the last to the first, so the rest keeps its own formatting.
  let end = at + length
  let added = ''
  let removed = 0
  const parts = diffWordsWithSpace(whole.slice(at, at + length), first)
  for (const part of [...parts.reverse(), null]) {
    if (part?.added) added = part.value + added
    else if (part?.removed) removed += part.value.length
    else {
      if (added || removed) swap(paragraph, end - removed, end, added)
      end -= removed + (part?.value.length ?? 0)
      added = ''
      removed = 0
    }
  }

  const settings = children(paragraph, 'pPr')[0]
  const section = settings && children(settings, 'sectPr')[0]
  if (more.length) {
    let last = paragraph
    for (const line of more) {
      const next = paragraph.cloneNode(false) as Element
      for (const id of ['w14:paraId', 'w14:textId']) next.removeAttribute(id)
      if (settings) {
        const copy = settings.cloneNode(true) as Element
        children(copy, 'sectPr').forEach((item) => copy.removeChild(item))
        next.appendChild(copy)
      }
      const run = paragraph.ownerDocument.createElement('w:r')
      const look = model && children(model.node.parentNode!, 'rPr')[0]
      if (look) run.appendChild(look.cloneNode(true))
      const text = paragraph.ownerDocument.createElement('w:t')
      setText({ node: text, text: '', start: 0 }, line)
      run.appendChild(text)
      next.appendChild(run)
      last.parentNode!.insertBefore(next, last.nextSibling)
      last = next
    }
    // A section ends at its last paragraph.
    if (section) {
      let end = children(last, 'pPr')[0]
      if (!end) end = last.insertBefore(paragraph.ownerDocument.createElement('w:pPr'), last.firstChild) as Element
      end.appendChild(section)
    }
    return
  }
  // An emptied paragraph goes too, unless it holds something else or its place needs one.
  const holds = ['w:drawing', 'w:pict', 'w:object', 'w:footnoteReference', 'w:endnoteReference', 'w:commentReference', 'w:bookmarkStart', 'w:fldChar']
  const next = children(paragraph.parentNode!)[children(paragraph.parentNode!).indexOf(paragraph) + 1]
  if (!newText && !textOf(paragraph) && !section && next?.nodeName === 'w:p' && !holds.some((name) => paragraph.getElementsByTagName(name).length))
    paragraph.parentNode!.removeChild(paragraph)
}

export function editWord(data: Uint8Array, edits: TextEdit[]): Buffer {
  const files = openZip(data)
  if (!files['word/document.xml']) throw new Error('This is not a Word file.')
  const protection = files['word/settings.xml'] && parse(files['word/settings.xml']).getElementsByTagName('w:documentProtection')[0]
  if (protection && /^(1|true|on)$/.test(protection.getAttribute('w:enforcement') ?? ''))
    throw new Error('This document is protected against changes. Turn that off in Word first.')
  const docs = new Map<string, Document>()
  const changed = new Set<string>()
  const paragraphsIn = (names: RegExp): { name: string; paragraph: Element }[] =>
    Object.keys(files)
      .filter((name) => names.test(name))
      .flatMap((name) => {
        if (!docs.has(name)) docs.set(name, parse(files[name]))
        return list(docs.get(name)!.getElementsByTagName('w:p')).map((paragraph) => ({ name, paragraph }))
      })
  edits.forEach(({ oldText, newText }, index) => {
    const which = edits.length > 1 ? `Edit ${index + 1}: ` : ''
    const body = paragraphsIn(/^word\/(document|footnotes|endnotes)\.xml$/)
    const edges = paragraphsIn(/^word\/(header|footer)\d*\.xml$/)
    // As given first; then also with other quotes and spaces; then without markdown marks.
    const ways: { old: string; next: string; look: (text: string) => string }[] = [
      { old: oldText, next: newText, look: (text) => text },
      { old: alike(oldText), next: newText, look: alike },
      { old: alike(unmarked(oldText)), next: newText.split('\n').map(unmarked).join('\n'), look: alike }
    ]
    for (const group of [body, edges])
      for (const { old, next, look } of ways) {
        if (!old) continue
        const found = group.map((item) => ({ ...item, count: look(textOf(item.paragraph)).split(old).length - 1 })).filter((item) => item.count)
        // Old versions of Word get text boxes a second time, as a fallback.
        const shown = found.filter((item) => !under(item.paragraph, 'mc:Fallback'))
        const count = shown.reduce((sum, item) => sum + item.count, 0)
        if (!count) continue
        // The same header is often there more than once: for the first page, and for left and right pages.
        if (group === body ? count > 1 : shown.some((item) => item.count > 1))
          throw new Error(`${which}oldText occurs ${count} times, it must occur exactly once. Take more of the text around it. Nothing was changed.`)
        for (const { name, paragraph } of found) {
          replaceIn(paragraph, look(textOf(paragraph)).indexOf(old), old.length, next)
          changed.add(name)
        }
        return
      }
    throw new Error(
      `${which}oldText was not found. It must be plain text within one paragraph or table cell, as read shows it, without markdown marks. Nothing was changed.`
    )
  })
  for (const name of changed) files[name] = write(docs.get(name)!)
  return Buffer.from(zipSync(files))
}

// The text of the headers and footers, each once.
export function edgeText(data: Uint8Array): string[] {
  const files = unzipSync(data, { filter: ({ name }) => /^word\/(header|footer)\d*\.xml$/.test(name) })
  const lines = Object.values(files).flatMap((file) => list(parse(file).getElementsByTagName('w:p')).map((paragraph) => textOf(paragraph).trim()))
  return [...new Set(lines)].filter(Boolean)
}

// Excel

export type CellEdit = { sheet?: string; cell: string; value: string | number | boolean | null }
export type CellChange = { sheet: string; cell: string; before: string; after: string }

const DAY = 86_400_000
const ISO_DATE = /^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d)?)?$/
// These work out the same here as in Excel. Other new formulas get their result when Excel opens the file.
const KNOWN = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'IF', 'ROUND', 'ABS'])
const MOST_FORMULAS = 20_000

const shownCell = (cell: any): string => (cell?.f ? `=${cell.f}` : String(cell?.w ?? cell?.v ?? ''))
const sameValue = (a: any, b: any): boolean =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b

export async function editCells(data: Uint8Array, edits: CellEdit[]): Promise<{ data: Buffer; changes: CellChange[]; notes: string[] }> {
  const XLSX = await import('xlsx')
  const files = openZip(data)
  if (!files['xl/workbook.xml']) throw new Error('This is not an Excel file.')
  const read = (from: Uint8Array) => XLSX.read(from, { type: 'array', cellNF: true, cellFormula: true, sheetStubs: true })
  const before = read(data)
  const workbook = parse(files['xl/workbook.xml'])
  const relations = (part: string): { id: string; type: string; target: string }[] => {
    const at = part.lastIndexOf('/')
    const rels = files[`${part.slice(0, at)}/_rels/${part.slice(at + 1)}.rels`]
    if (!rels) return []
    return list(parse(rels).getElementsByTagName('Relationship')).map((item) => ({
      id: item.getAttribute('Id') ?? '',
      type: item.getAttribute('Type')?.split('/').pop() ?? '',
      target: new URL(item.getAttribute('Target') ?? '', `x:/${part}`).pathname.slice(1)
    }))
  }
  const links = relations('xl/workbook.xml')
  const parts = new Map(
    list(workbook.getElementsByTagNameNS('*', 'sheet')).map((sheet) => {
      const id = Array.from(sheet.attributes).find((item) => item.localName === 'id' && item.name !== 'id')?.value
      return [sheet.getAttribute('name') ?? '', links.find((link) => link.id === id)?.target ?? '']
    })
  )
  const names = before.SheetNames
  const docs = new Map<string, Sheet>()
  const sheetOf = (name: string): Sheet => {
    if (!docs.has(name)) docs.set(name, new Sheet(parse(files[parts.get(name)!])))
    return docs.get(name)!
  }

  const changes: CellChange[] = []
  for (const edit of edits) {
    if (!edit.sheet && names.length > 1) throw new Error(`Name the sheet of ${edit.cell}: ${names.join(', ')}.`)
    const name = edit.sheet ? names.find((item) => item.toLowerCase() === edit.sheet!.toLowerCase()) : names[0]
    if (!name || !files[parts.get(name) ?? '']) throw new Error(`There is no sheet "${edit.sheet}". The sheets are: ${names.join(', ')}.`)
    const cell = edit.cell.replaceAll('$', '').toUpperCase()
    if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(cell)) throw new Error(`"${edit.cell}" is not a cell, such as B4.`)
    const at = XLSX.utils.decode_cell(cell)
    if (at.r > 1_048_575 || at.c > 16_383) throw new Error(`"${edit.cell}" is outside the sheet.`)
    const covers = (range: string): boolean => {
      const { s, e } = XLSX.utils.decode_range(range)
      return at.r >= s.r && at.r <= e.r && at.c >= s.c && at.c <= e.c
    }
    const page = before.Sheets[name]
    const sheet = sheetOf(name)
    if (/^(1|true)$/.test(sheet.first('sheetProtection')?.getAttribute('sheet') ?? ''))
      throw new Error(`The sheet ${name} is protected. Unprotect it in Excel first.`)
    const merged = (page['!merges'] ?? []).map((range) => XLSX.utils.encode_range(range)).find(covers)
    if (merged && merged.split(':')[0] !== cell) throw new Error(`${cell} is part of the merged cells ${merged}. Use ${merged.split(':')[0]}.`)
    const block = sheet.blocks().find(covers)
    if (block) throw new Error(`${cell} is part of a formula that fills ${block}. Change that in Excel.`)
    for (const link of relations(parts.get(name)!).filter((item) => item.type === 'table')) {
      const table = parse(files[link.target]).documentElement
      const range = XLSX.utils.decode_range(table.getAttribute('ref') ?? '')
      if (table.getAttribute('headerRowCount') !== '0' && covers(XLSX.utils.encode_range({ s: range.s, e: { r: range.s.r, c: range.e.c } })))
        throw new Error(`${cell} is a column name of a table, which formulas can use. Change it in Excel.`)
    }

    // A new cell under two that look the same goes on with that look, so a new row matches its table.
    const above = [1, 2].map((up) => (at.r >= up ? XLSX.utils.encode_cell({ r: at.r - up, c: at.c }) : ''))
    const node = sheet.cell(cell)
    const styles = above.map((item) => (item ? sheet.style(item) : null))
    if (!node.getAttribute('s') && styles[0] && styles[0] === styles[1]) node.setAttribute('s', styles[0])
    const old = page[cell]
    const format = String((old?.z ?? page[above[0]]?.z) || '')
    let value = edit.value
    if (typeof value === 'string') {
      const text = value.trim()
      if (ISO_DATE.test(text) && XLSX.SSF.is_date(format)) {
        const since = before.Workbook?.WBProps?.date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
        value = (Date.parse(`${text.length > 10 ? text.replace(' ', 'T') : `${text}T00:00`}Z`) - since) / DAY
      } else if (old?.t === 'n' && text !== '' && String(Number(text)) === text) value = Number(text)
    }
    const shared = children(node, 'f')[0]
    if (shared?.getAttribute('t') === 'shared' && shared.textContent) sheet.unshare(shared.getAttribute('si'), (item) => page[item]?.f)
    sheet.set(node, value)
    changes.push({
      sheet: name,
      cell,
      before: shownCell(old),
      after: value === null ? '' : typeof value === 'number' ? shownNumber(XLSX, value, format) : String(value)
    })
  }

  // Excel makes the order in which it calculates anew.
  const chain = links.find((link) => link.type === 'calcChain')
  if (chain) {
    delete files[chain.target]
    const rels = parse(files['xl/_rels/workbook.xml.rels'])
    const types = parse(files['[Content_Types].xml'])
    const drop = (node?: Element): void => void node?.parentNode?.removeChild(node)
    drop(list(rels.getElementsByTagName('Relationship')).find((item) => item.getAttribute('Id') === chain.id))
    drop(list(types.getElementsByTagName('Override')).find((item) => item.getAttribute('PartName') === `/${chain.target}`))
    files['xl/_rels/workbook.xml.rels'] = write(rels)
    files['[Content_Types].xml'] = write(types)
  }
  const save = (): void => docs.forEach((sheet, name) => (files[parts.get(name)!] = write(sheet.doc)))
  save()

  const notes: string[] = []
  const later = await recalculate(before, read(zipSync(files)), changes, (name, cell, value) => {
    const sheet = sheetOf(name)
    sheet.result(sheet.cell(cell), value)
  })
  if (later !== null) {
    recalculateOnOpen(workbook)
    files['xl/workbook.xml'] = write(workbook)
    save()
    if (later) notes.push(`${later} ${later === 1 ? 'formula gets its' : 'formulas get their'} result when the file is opened in Excel.`)
  }
  if (Object.keys(files).some((name) => name.startsWith('xl/pivotCache/'))) notes.push('Pivot tables show the new values after Refresh in Excel.')
  return { data: Buffer.from(zipSync(files)), changes, notes }
}

const shownNumber = (XLSX: typeof import('xlsx'), value: number, format: string): string => {
  try {
    return format ? XLSX.SSF.format(format, value) : String(value)
  } catch {
    return String(value)
  }
}

// One sheet's XML.
class Sheet {
  private rows = new Map<number, Element>()
  private space: string
  private prefix: string
  constructor(readonly doc: Document) {
    const root = doc.documentElement
    this.space = root.namespaceURI ?? ''
    this.prefix = root.prefix ? `${root.prefix}:` : ''
    let number = 0
    for (const row of children(this.first('sheetData')!, 'row')) {
      // Some programs leave out where a row or cell is, when it follows the one before.
      number = Number(row.getAttribute('r')) || number + 1
      row.setAttribute('r', String(number))
      this.rows.set(number, row)
      let column = 0
      for (const cell of children(row, 'c')) {
        column = columnOf(cell.getAttribute('r') ?? '') || column + 1
        if (!cell.getAttribute('r')) cell.setAttribute('r', `${letters(column)}${number}`)
      }
    }
  }
  first = (name: string): Element | undefined => this.doc.getElementsByTagNameNS('*', name)[0]
  private make = (name: string): Element => this.doc.createElementNS(this.space, this.prefix + name)
  private find = (cell: string): Element | undefined => {
    const row = this.rows.get(Number(cell.replace(/\D/g, '')))
    return row && children(row, 'c').find((item) => item.getAttribute('r') === cell)
  }
  style = (cell: string): string | null => this.find(cell)?.getAttribute('s') || null

  cell(cell: string): Element {
    const known = this.find(cell)
    if (known) return known
    const number = Number(cell.replace(/\D/g, ''))
    let row = this.rows.get(number)
    if (!row) {
      row = this.make('row')
      row.setAttribute('r', String(number))
      const next = [...this.rows.keys()].filter((item) => item > number).sort((a, b) => a - b)[0]
      this.first('sheetData')!.insertBefore(row, this.rows.get(next) ?? null)
      this.rows.set(number, row)
    }
    row.removeAttribute('spans')
    const made = this.make('c')
    made.setAttribute('r', cell)
    row.insertBefore(made, children(row, 'c').find((item) => columnOf(item.getAttribute('r')!) > columnOf(cell)) ?? null)
    // How far the sheet reaches; optional, and no longer right.
    const size = this.first('dimension')
    size?.parentNode?.removeChild(size)
    return made
  }

  // Ranges that one formula fills. A formula that fills only its own cell is like any other.
  blocks = (): string[] =>
    list(this.doc.getElementsByTagNameNS('*', 'f'))
      .filter((item) => ['array', 'dataTable'].includes(item.getAttribute('t') ?? ''))
      .map((item) => item.getAttribute('ref') ?? '')
      .filter((range) => range.includes(':'))

  // Excel writes a formula that was filled down once, in its first cell. Before that goes, each cell gets its own.
  unshare(si: string | null, formula: (cell: string) => string | undefined): void {
    for (const item of list(this.doc.getElementsByTagNameNS('*', 'f')).filter((f) => f.getAttribute('t') === 'shared' && f.getAttribute('si') === si)) {
      item.textContent = formula((item.parentNode as Element).getAttribute('r')!) ?? item.textContent
      for (const name of ['t', 'si', 'ref']) item.removeAttribute(name)
    }
  }

  private add(cell: Element, name: string, text: string): Element {
    const node = this.make(name)
    node.textContent = text
    return cell.appendChild(node) as Element
  }
  set(cell: Element, value: CellEdit['value']): void {
    children(cell).forEach((child) => cell.removeChild(child))
    for (const name of ['t', 'cm', 'vm']) cell.removeAttribute(name)
    if (value === null || value === '') return
    if (typeof value === 'string' && /^=./s.test(value)) this.add(cell, 'f', value.slice(1))
    else if (typeof value === 'string') {
      cell.setAttribute('t', 'inlineStr')
      const text = this.add(cell, 'is', '').appendChild(this.make('t')) as Element
      text.setAttribute('xml:space', 'preserve')
      text.textContent = value
    } else {
      if (typeof value === 'boolean') cell.setAttribute('t', 'b')
      this.add(cell, 'v', String(Number(value)))
    }
  }
  // What a formula gives. undefined: not known here.
  result(cell: Element, value: unknown): void {
    children(cell, 'v').forEach((child) => cell.removeChild(child))
    cell.removeAttribute('t')
    if (value === undefined) return
    if (typeof value !== 'number') cell.setAttribute('t', typeof value === 'boolean' ? 'b' : 'str')
    this.add(cell, 'v', String(typeof value === 'boolean' ? Number(value) : value))
  }
}
const columnOf = (cell: string): number => [...cell.replace(/\d/g, '')].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0)
const letters = (column: number): string => (column ? letters(Math.floor((column - 1) / 26)) + String.fromCharCode(65 + ((column - 1) % 26)) : '')

function recalculateOnOpen(workbook: Document): void {
  const root = workbook.documentElement
  let node = children(root, 'calcPr')[0]
  if (!node) {
    node = workbook.createElementNS(root.namespaceURI, `${root.prefix ? `${root.prefix}:` : ''}calcPr`)
    const before = children(root).findLast((item) => ['sheets', 'functionGroups', 'externalReferences', 'definedNames'].includes(item.localName))
    root.insertBefore(node, before?.nextSibling ?? null)
  }
  node.setAttribute('fullCalcOnLoad', '1')
}

// Works out the formulas again, so totals are right for programs that only show the file, and for the agent. A small library
// does this and does not know all of Excel. So a formula counts only if it gives what Excel had saved before the change.
// The others lose their old result. Gives how many those are, or null when there are no formulas.
async function recalculate(before: any, after: any, changes: CellChange[], set: (sheet: string, cell: string, value: unknown) => void): Promise<number | null> {
  const formulas = (book: any): { sheet: string; cell: string; key: string; item: any; saved: any }[] =>
    book.SheetNames.flatMap((sheet: string) =>
      Object.entries<any>(book.Sheets[sheet])
        .filter(([cell, item]) => cell[0] !== '!' && item?.f)
        .map(([cell, item]) => ({ sheet, cell, key: `${sheet}!${cell}`, item, saved: item.t === 'z' ? undefined : item.v }))
    )
  const old = formulas(before)
  const now = formulas(after)
  if (!now.length) return old.length ? 0 : null
  const right = new Set<string>()
  // Without the saved results, a formula the library does not know stands out by having none.
  for (const { item } of [...old, ...now]) delete item.v
  let works = now.length <= MOST_FORMULAS
  if (works)
    try {
      const calculate = ((await import('xlsx-calc')) as any).default
      const options = { continue_after_error: true, log_error: false }
      calculate(before, options)
      for (const { key, item, saved } of old) if (item.t !== 'e' && saved !== undefined && sameValue(item.v, saved)) right.add(key)
      calculate(after, options)
    } catch {
      works = false
    }
  const written = new Set(changes.map((change) => `${change.sheet}!${change.cell}`))
  let later = 0
  for (const { sheet, cell, key, item, saved } of now) {
    const known = written.has(key) ? [...item.f.matchAll(/([A-Z][A-Z0-9.]*)\(/gi)].every(([, name]) => KNOWN.has(name.toUpperCase())) : right.has(key)
    const good = works && known && item.t !== 'e' && ['number', 'string', 'boolean'].includes(typeof item.v) && !Number.isNaN(item.v)
    if (!good) later++
    if (!good || !sameValue(item.v, saved)) set(sheet, cell, good ? item.v : undefined)
  }
  return later
}
