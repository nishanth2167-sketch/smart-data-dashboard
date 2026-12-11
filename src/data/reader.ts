import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import type { Cell, RawTable } from './cleaning'
import { MAX_ROWS } from './cleaning'

const DELIMITERS = [',', ';', '\t', '|']

function detectDelimiter(text: string): string {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '').slice(0, 30)
  let best = ','
  let bestScore = -1
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => {
      let n = 0
      let inQuote = false
      for (const ch of l) {
        if (ch === '"') inQuote = !inQuote
        else if (ch === d && !inQuote) n += 1
      }
      return n
    })
    const nonZero = counts.filter((c) => c > 0)
    if (nonZero.length === 0) continue
    const mode = [...nonZero].sort((a, b) => nonZero.filter((x) => x === b).length - nonZero.filter((x) => x === a).length)[0]
    const consistent = counts.filter((c) => c === mode).length
    const score = consistent * 10 + mode
    if (score > bestScore) {
      bestScore = score
      best = d
    }
  }
  return best
}

export function tableFromText(text: string): RawTable {
  const clean = text.replace(/^\ufeff/, '')
  const delimiter = detectDelimiter(clean)
  const result = Papa.parse<string[]>(clean, { delimiter, skipEmptyLines: false })
  let matrix = result.data as Cell[][]
  let truncatedFrom: number | undefined
  if (matrix.length > MAX_ROWS) {
    truncatedFrom = matrix.length
    matrix = matrix.slice(0, MAX_ROWS)
  }
  return { matrix, delimiter, truncatedFrom }
}

function decode(buffer: ArrayBuffer): { text: string; encoding: string; issues: number } {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16', issues: 0 }
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16', issues: 0 }
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  const bad = (utf8.match(/�/g) ?? []).length
  if (bad === 0) return { text: utf8, encoding: 'UTF-8', issues: 0 }
  // Not valid UTF-8: most likely a Windows (Excel) CSV
  const win = new TextDecoder('windows-1252').decode(bytes)
  return { text: win, encoding: 'Windows-1252', issues: 0 }
}

function tableFromSheet(sheet: XLSX.WorkSheet): { matrix: Cell[][]; merged: number } {
  const ref = sheet['!ref']
  if (!ref) return { matrix: [], merged: 0 }
  const range = XLSX.utils.decode_range(ref)
  const matrix: Cell[][] = []

  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: Cell[] = []
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined
      if (!cell || cell.v === undefined) {
        row.push(null)
      } else if (cell.t === 'e') {
        row.push('#N/A') // error cells (#DIV/0!, #REF!...) become missing
      } else if (cell.t === 'd' && cell.v instanceof Date) {
        row.push(cell.v.toISOString().slice(0, 10))
      } else if (cell.t === 'n' && cell.z && /%/.test(String(cell.z))) {
        row.push(`${Math.round((cell.v as number) * 1e6) / 1e4}%`)
      } else if (cell.t === 'n' && cell.z && /[ymd]/i.test(String(cell.z)) && !/[#0]/.test(String(cell.z).replace(/\[.*?\]/g, ''))) {
        row.push(typeof cell.w === 'string' ? cell.w : (cell.v as number))
      } else {
        row.push(cell.v as Cell)
      }
    }
    matrix.push(row)
  }

  // Merged cells: copy the top-left value into the rest
  let merged = 0
  for (const m of sheet['!merges'] ?? []) {
    if (m.e.r === m.s.r) continue // a merge on one row is a title banner, not a value to spread
    const top = matrix[m.s.r - range.s.r]?.[m.s.c - range.s.c]
    if (top === null || top === undefined) continue
    for (let r = m.s.r; r <= m.e.r; r++) {
      for (let c = m.s.c; c <= m.e.c; c++) {
        if (r === m.s.r && c === m.s.c) continue
        const target = matrix[r - range.s.r]
        if (target && (target[c - range.s.c] === null || target[c - range.s.c] === undefined)) {
          target[c - range.s.c] = top
          merged += 1
        }
      }
    }
  }
  return { matrix, merged }
}

export async function readFile(file: File): Promise<RawTable> {
  const name = file.name.toLowerCase()
  const buffer = await file.arrayBuffer()

  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.xlsm')) {
    const wb = XLSX.read(buffer, { cellDates: false })
    // pick the sheet with the most filled cells
    let best = wb.SheetNames[0]
    let bestCount = -1
    for (const s of wb.SheetNames) {
      const ref = wb.Sheets[s]['!ref']
      if (!ref) continue
      const r = XLSX.utils.decode_range(ref)
      const size = (r.e.r - r.s.r + 1) * (r.e.c - r.s.c + 1)
      if (size > bestCount) {
        bestCount = size
        best = s
      }
    }
    if (!best) throw new Error('This workbook has no sheets.')
    const { matrix, merged } = tableFromSheet(wb.Sheets[best])
    let truncatedFrom: number | undefined
    let m = matrix
    if (m.length > MAX_ROWS) {
      truncatedFrom = m.length
      m = m.slice(0, MAX_ROWS)
    }
    return {
      matrix: m,
      sheetName: best,
      otherSheets: wb.SheetNames.filter((s) => s !== best),
      mergedFilled: merged,
      truncatedFrom,
    }
  }

  if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
    const { text, encoding, issues } = decode(buffer)
    return { ...tableFromText(text), encoding, decodeIssues: issues || undefined }
  }

  throw new Error('Unsupported file type. Please upload a .csv, .tsv, .txt, .xlsx or .xls file.')
}
