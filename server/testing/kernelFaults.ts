// Kleine Fehler am Quelltext des Rechenkerns, planmäßig erzeugt (#1340, scripts/kern-fangquote.mjs): An jeder
// rechnenden Stelle eine Änderung, wie sie beim Umbau aus Versehen entsteht. Die Fangquote sagt, wie viele davon der
// Vergleich gegen den festgehaltenen Stand findet. „Erreicht“ genügt dafür nicht: Ein Aufruf kann einen Zweig
// durchlaufen, ohne dass dessen Ergebnis in der Ausgabe steht.
//
// Die Datei rechnet nichts und lädt den Kern nicht; sie liest nur seinen Quelltext. Eingesetzt wird ein Fehler beim
// Laden (faultHook.mjs), die Datei auf der Platte bleibt, wie sie ist.
//
// **Gesucht wird am Text, ohne Syntaxbaum** (die TypeScript-Fassung des Projekts bringt keinen mit, der sich aus einem
// Skript benutzen ließe). Deshalb nur Muster, die mit Leerzeichen um das Rechenzeichen eindeutig sind, und nur in Code:
// Zeichenketten, Schablonen samt ihrer Einschübe, Kommentare und reguläre Ausdrücke sind ausgeblendet. Ergibt ein
// Fehler doch keinen gültigen Quelltext, meldet der Lauf ihn als ungültig und zählt ihn nicht.
import fs from 'node:fs'
import path from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import { KERNEL_FILES } from './kernelCoverage.ts'

const SRC = path.join(import.meta.dirname, '..', 'src')
// Wo Fehler eingebaut werden: die Rechenmodule und, was sie an Zeit, Monaten und Nutzung aus `shared/` rechnen lassen
// (Namen wie in KERNEL_FILES unter server/src, deshalb `../../shared/…`). Was es in einem Stand nicht gibt, entfällt.
const EXTRA_FILES = [
  'prepaymentSuggestion.ts', 'propertyReturn.ts', 'vacancy.ts',
  ...['calendar.ts', 'day.ts', 'measure.ts', 'month.ts', 'span.ts'].map((name) => `../../shared/time/${name}`),
  ...['degreeDays.ts', 'monthRate.ts', 'period.ts', 'unitUsage.ts', 'caretaker.ts', 'vat.ts'].map((name) => `../../shared/${name}`),
]
export const FAULT_FILES: readonly string[] = [...KERNEL_FILES, ...EXTRA_FILES.filter((file) => fs.existsSync(path.join(SRC, file)))]
// Der Name einer Datei, wie ein Mensch ihn liest und wie Git ihn kennt.
export const repoPath = (file: string): string => path.posix.normalize(`server/src/${file}`)

export type FaultKind = 'rechenzeichen' | 'vergleich' | 'gleichheit' | 'plusminus1' | 'faktor' | 'bedingung' | 'rueckfall' | 'seiten' | 'summand' | 'grenze' | 'argumente' | 'aufruf' | 'verneinung'
export const FAULT_KINDS: Record<FaultKind, string> = {
  rechenzeichen: 'Rechenzeichen getauscht (+ und -, * und /)',
  vergleich: 'Vergleich mit statt ohne Gleichheit und umgekehrt',
  gleichheit: 'gleich und ungleich getauscht',
  plusminus1: 'Zahl um 1 verschoben (ein Tag, ein Cent)',
  faktor: 'Faktor 1,01 an einem Produkt',
  bedingung: 'Bedingung immer wahr oder immer falsch',
  rueckfall: 'Rückfallwert geändert',
  seiten: 'Seiten vertauscht (a - b, a / b, min und max, und/oder)',
  summand: 'Summand weggelassen',
  grenze: 'falsches Ende einer Spanne (from und to, start und end, first und last)',
  argumente: 'zwei Argumente eines Aufrufs vertauscht',
  aufruf: 'Aufruf weggelassen (der Tag davor oder danach, Tage oder Monate dazu, Runden)',
  verneinung: 'Verneinung weggelassen',
}
// Die zweite Runde (#1340): Arten, die bei der ersten Messung eines Schritts noch nicht dabei waren. Mit ihnen lässt sich
// prüfen, ob Fälle, die für die Fehler der ersten Runde gebaut wurden, auch andere Fehler auf denselben Zeilen finden.
export const SECOND_ROUND: readonly FaultKind[] = ['grenze', 'argumente', 'aufruf', 'verneinung']
// `start` und `end` sind Stellen im Quelltext der Datei (das Abstreifen der Typen verschiebt nichts); `text` steht danach dort.
// `equivalent`: Der Fehler ändert nachweislich nie ein Ergebnis, mit dem Grund; er wird nicht eingebaut und nicht gezählt.
export type Fault = { id: string, file: string, line: number, start: number, end: number, text: string, kind: FaultKind, was: string, area: string, equivalent?: string }

// Gleichwertig allein nach der Form, ohne den Bestand zu kennen. Jede Regel hier muss für jede Eingabe gelten; was nur
// meistens nichts ändert, bleibt als Fehler drin.
// Regel 1, Auswahl des kleineren oder größeren zweier Werte: `a < b ? a : b` und `a <= b ? a : b` unterscheiden sich nur
// bei a = b, und dann sind beide Zweige derselbe Wert (Zahlen und Texte; `compareText` ist 0 genau bei gleichen Texten).
const PICK: { pattern: RegExp, operator: number }[] = [
  { pattern: /([\w.$]+) (<=?|>=?) ([\w.$]+) \? (?:\1 : \3|\3 : \1)(?![\w.$([])/g, operator: 2 },
  { pattern: /compareText\(([\w.$]+), ([\w.$]+)\) (<=?|>=?) 0 \? (?:\1 : \2|\2 : \1)(?![\w.$([])/g, operator: 3 },
]
function pickReason(line: string, at: number): string | undefined {
  for (const { pattern, operator } of PICK) {
    pattern.lastIndex = 0
    for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
      if (m.index + m[0].indexOf(` ${m[operator] ?? ''} `) + 1 === at) return 'Auswahl des kleineren oder größeren zweier Werte: Mit und ohne Gleichheit unterscheidet sich nur der Fall gleicher Werte, und dann sind beide Zweige derselbe Wert.'
    }
  }
  return undefined
}

// Der Quelltext ohne Typen, und derselbe mit Leerzeichen an jeder Stelle, die kein Code ist.
export function codeOnly(source: string): { js: string, code: string } {
  const js = stripTypeScriptTypes(source)
  const out = js.split('')
  const blank = (i: number): void => { if (out[i] !== '\n') out[i] = ' ' }
  // Schablonen ganz, mit ihren Einschüben: Was dort gerechnet wird, steht in einem Text.
  let depth = 0
  const braces: number[] = []
  let mode: 'code' | 'single' | 'double' | 'template' | 'line' | 'block' | 'regex' = 'code'
  let last = ''
  for (let i = 0; i < js.length; i++) {
    const c = js[i] ?? ''
    const next = js[i + 1] ?? ''
    if (mode === 'line') { if (c === '\n') mode = 'code'; else blank(i); continue }
    if (mode === 'block') { blank(i); if (c === '*' && next === '/') { blank(i + 1); i++; mode = 'code' } continue }
    if (mode === 'single' || mode === 'double') {
      blank(i)
      if (c === '\\') { blank(i + 1); i++ } else if (c === (mode === 'single' ? "'" : '"') || c === '\n') { mode = 'code'; last = '"' }
      continue
    }
    if (mode === 'regex') {
      blank(i)
      if (c === '\\') { blank(i + 1); i++ } else if (c === '[') { while (i < js.length && js[i] !== ']') { if (js[i] === '\\') { blank(i); i++ } blank(i); i++ } blank(i) }
      else if (c === '/' || c === '\n') { mode = 'code'; last = '"' }
      continue
    }
    if (mode === 'template') {
      blank(i)
      if (c === '\\') { blank(i + 1); i++ } else if (c === '`') { depth--; mode = 'code'; last = '"' }
      else if (c === '$' && next === '{') { blank(i + 1); i++; braces.push(0); mode = 'code' }
      continue
    }
    const inTemplate = depth > 0
    if (c === '/' && next === '/') { blank(i); mode = 'line'; continue }
    if (c === '/' && next === '*') { blank(i); blank(i + 1); i++; mode = 'block'; continue }
    if (c === "'") { blank(i); mode = 'single'; continue }
    if (c === '"') { blank(i); mode = 'double'; continue }
    if (c === '`') { blank(i); depth++; mode = 'template'; continue }
    // Ein Schrägstrich beginnt einen regulären Ausdruck, wenn davor kein Wert steht.
    if (c === '/' && (last === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(last) || /\b(return|typeof|case|in|of)$/.test(js.slice(Math.max(0, i - 7), i).trimEnd()))) { blank(i); mode = 'regex'; continue }
    if (inTemplate) {
      if (c === '{') braces[braces.length - 1] = (braces[braces.length - 1] ?? 0) + 1
      else if (c === '}') {
        if ((braces[braces.length - 1] ?? 0) === 0) { braces.pop(); blank(i); mode = 'template'; continue }
        braces[braces.length - 1] = (braces[braces.length - 1] ?? 0) - 1
      }
      if (c !== ' ' && c !== '\n' && c !== '\t' && c !== '\r') last = c
      blank(i)
      continue
    }
    if (c !== ' ' && c !== '\n' && c !== '\t' && c !== '\r') last = c
  }
  return { js, code: out.join('') }
}

// Zeilen, die einen Text bilden und nichts rechnen: mit Schablone, mit einer langen Zeichenkette oder einem Hinweis.
const TEXT_LINE = /`|'[^']{25,}'|"[^"]{25,}"|\b(warn|makeNotice|notTaken|noBasis|problems\.push|texts\.push|reasons\.push|gaps\.push)\(/

const OPERAND = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*`
const ENDS: readonly (readonly [string, string])[] = [['from', 'to'], ['to', 'from'], ['start', 'end'], ['end', 'start'], ['first', 'last'], ['last', 'first'], ['yFrom', 'yTo'], ['yTo', 'yFrom']]
type Rule = { kind: FaultKind, pattern: RegExp, make: (m: RegExpExecArray) => { at: number, length: number, text: string }[] }
const swap = (kind: FaultKind, from: string, to: string): Rule => ({
  kind, pattern: new RegExp(`(?<=[\\w)\\]]) ${from.replace(/[*+?|]/g, '\\$&')} (?=[\\w(\\[!-])`, 'g'), make: (m) => [{ at: m.index + 1, length: from.length, text: to }],
})
const RULES: Rule[] = [
  swap('rechenzeichen', '+', '-'), swap('rechenzeichen', '-', '+'), swap('rechenzeichen', '*', '/'), swap('rechenzeichen', '/', '*'),
  swap('rechenzeichen', '+=', '-='), swap('rechenzeichen', '-=', '+='),
  swap('vergleich', '<', '<='), swap('vergleich', '<=', '<'), swap('vergleich', '>', '>='), swap('vergleich', '>=', '>'),
  swap('gleichheit', '===', '!=='), swap('gleichheit', '!==', '==='),
  swap('seiten', '&&', '||'), swap('seiten', '||', '&&'),
  swap('faktor', '*', '* 1.01 *'),
  // Eine ganze Zahl für sich, nicht als Stelle in einer Liste (`x[0]`) und nicht in einer Kommazahl.
  { kind: 'plusminus1', pattern: /(?<![\w.$[])\d+(?![\w.$])/g, make: (m) => [{ at: m.index, length: m[0].length, text: String(Number(m[0]) + 1) }] },
  { kind: 'bedingung', pattern: /\bif \(/g, make: (m) => [{ at: m.index, length: m[0].length, text: 'if (true || ' }, { at: m.index, length: m[0].length, text: 'if (false && ' }] },
  { kind: 'bedingung', pattern: /(?<=[\w)\]]) \? (?=[\w(\[{!-])/g, make: (m) => [{ at: m.index, length: m[0].length, text: ' || true ? ' }] },
  { kind: 'rueckfall', pattern: / (\?\?|\|\|) ([01])(?![\w.$])/g, make: (m) => [{ at: m.index, length: m[0].length, text: ` ${m[1]} ${m[2] === '0' ? '1' : '0'}` }] },
  { kind: 'seiten', pattern: new RegExp(`(?<![\\w.$)\\]] ?[-+*/] |[\\w.$)\\]])(${OPERAND}) (-|/) (${OPERAND})(?![\\w.$(\\[]| [*/])`, 'g'), make: (m) => [{ at: m.index, length: m[0].length, text: `${m[3]} ${m[2]} ${m[1]}` }] },
  { kind: 'seiten', pattern: /\bMath\.(min|max|floor|ceil)\(/g, make: (m) => [{ at: m.index, length: m[0].length, text: `Math.${{ min: 'max', max: 'min', floor: 'ceil', ceil: 'floor' }[m[1] ?? ''] ?? ''}(` }] },
  { kind: 'summand', pattern: new RegExp(`(?<=[\\w)\\]]) \\+ ${OPERAND}(?![\\w.$(\\[]| [*/])`, 'g'), make: (m) => [{ at: m.index, length: m[0].length, text: '' }] },
  // Das falsche Ende: am Feld (`x.from`), an den Grenzen des Zeitraums und an einem Namen, der für sich steht. Nicht, wo
  // der Name ein Feld benennt (`from: …`) oder zugewiesen wird; eine Liste `{ from, to }` ergibt keinen gültigen Quelltext.
  ...ENDS.map(([a, b]): Rule => ({ kind: 'grenze', pattern: new RegExp(`\\.${a}(?![\\w$(])(?! =[^=])`, 'g'), make: (m) => [{ at: m.index, length: m[0].length, text: `.${b}` }] })),
  ...ENDS.map(([a, b]): Rule => ({ kind: 'grenze', pattern: new RegExp(`(?<![\\w.$?] ?)(?<!(?:const|let|function) )${a}(?![\\w$(]| ?[:=,}][^=]| ?[:,}]$)`, 'g'), make: (m) => [{ at: m.index, length: m[0].length, text: b }] })),
  // Zwei schlichte Argumente vertauscht. Ohne `Math.min`/`Math.max` (gleichwertig) und ohne die Kopfzeile einer Funktion.
  { kind: 'argumente', pattern: new RegExp(`(?<!function )(?<![\\w$.])(${OPERAND})\\((${OPERAND}), (${OPERAND})\\)`, 'g'),
    make: (m) => (m[2] === m[3] || /^(Math\.(min|max)|if|for|while|switch|catch|function|return)$/.test(m[1] ?? '') ? [] : [{ at: m.index, length: m[0].length, text: `${m[1]}(${m[3]}, ${m[2]})` }]) },
  // Ein Aufruf fällt weg, sein erstes Argument bleibt stehen.
  { kind: 'aufruf', pattern: /(?<![\w$.])(dayAfter|dayBefore|addDays|addMonths|addDaysStrict|shiftMonths|lastDay|firstDay|Math\.round|Math\.abs)\(/g, make: (m) => {
    const line = m.input
    let depth = 1
    let firstEnd = -1
    let i = m.index + m[0].length
    for (; i < line.length && depth > 0; i++) {
      const c = line[i]
      if (c === '(' || c === '[' || c === '{') depth++
      else if (c === ')' || c === ']' || c === '}') depth--
      else if (c === ',' && depth === 1 && firstEnd < 0) firstEnd = i
    }
    if (depth !== 0) return []
    const inner = line.slice(m.index + m[0].length, firstEnd < 0 ? i - 1 : firstEnd)
    return inner.trim() === '' ? [] : [{ at: m.index, length: i - m.index, text: `(${inner})` }]
  } },
  { kind: 'verneinung', pattern: /(?<![\w$)\]])!(?=[\w$(])/g, make: (m) => [{ at: m.index, length: 1, text: '' }] },
]

// Der Bereich einer Stelle für die Auswertung: das Modul, in calc.ts der Abschnitt. `computeSettlement` ist eine
// Funktion über rund 9.000 Zeilen; ihre Phasen sind die Überschriften `// ---------- … ----------` darin, davor Blöcke
// von 800 Zeilen.
export function areasOfCalc(source: string): (line: number) => string {
  const lines = source.split('\n')
  const start = lines.findIndex((l) => l.startsWith('export function computeSettlement(')) + 1
  let end = start
  while (end < lines.length && lines[end] !== '}') end++
  const banners: { line: number, name: string }[] = []
  lines.forEach((l, k) => { const m = /^ {2}\/\/ -{10} (.+?)(?: \(.*)? -{10}$/.exec(l); if (m && k + 1 > start && k < end) banners.push({ line: k + 1, name: m[1] ?? '' }) })
  const first = banners[0]?.line ?? end
  return (line) => {
    if (start === 0 || line < start) return 'calc.ts vor computeSettlement'
    if (line > end + 1) return 'calc.ts nach computeSettlement'
    if (line < first) { const k = Math.floor((line - start) / 800); return `Abrechnung, Block ${k + 1} (ab Zeile ${start + k * 800})` }
    const k = banners.findLastIndex((b) => b.line <= line)
    const [from, to] = [banners[k]?.line ?? first, banners[k + 1]?.line ?? end]
    // Ein Abschnitt über mehr als 1.200 Zeilen in Teilen von 800.
    return `Abrechnung: ${banners[k]?.name ?? ''}${to - from > 1200 ? `, Teil ${Math.floor((line - from) / 800) + 1}` : ''}`
  }
}

export function faultsOf(file: string, source: string = fs.readFileSync(path.join(SRC, file), 'utf8')): Fault[] {
  const { js, code } = codeOnly(source)
  const areaOf = file === 'calc.ts' ? areasOfCalc(source) : () => file.replace('../../', '')
  const faults: Fault[] = []
  let offset = 0
  js.split('\n').forEach((text, k) => {
    const line = code.slice(offset, offset + text.length)
    const at0 = offset
    offset += text.length + 1
    if (line.trim() === '' || TEXT_LINE.test(text) || /^\s*(import|export \{|export \*|export type|type|interface) /.test(text)) return
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0
      for (let m = rule.pattern.exec(line); m; m = rule.pattern.exec(line)) {
        rule.make(m).forEach((r, n) => {
          const start = at0 + r.at
          const equivalent = rule.kind === 'vergleich' ? pickReason(line, r.at) : undefined
          faults.push({ ...(equivalent !== undefined ? { equivalent } : {}), id: `${file}:${k + 1}:${r.at}:${rule.kind}${n > 0 ? `:${n}` : ''}:${r.text.trim().slice(0, 12)}`, file, line: k + 1, start, end: start + r.length, text: r.text, kind: rule.kind, was: js.slice(start, start + r.length), area: areaOf(k + 1) })
        })
        if (m[0].length === 0) rule.pattern.lastIndex++
      }
    }
  })
  return faults
}
// Ohne die nachweislich gleichwertigen; `equivalentFaults` nennt sie mit ihrem Grund.
export const allFaults = (files: readonly string[] = FAULT_FILES): Fault[] => files.flatMap((file) => faultsOf(file)).filter((f) => f.equivalent === undefined)
export const equivalentFaults = (files: readonly string[] = FAULT_FILES): Fault[] => files.flatMap((file) => faultsOf(file)).filter((f) => f.equivalent !== undefined)

// Eine Stichprobe mit festem Startwert: je Bereich gleich viele, darin reihum über die Arten, damit keine Art (es gibt
// weit mehr Zahlen als Divisionen) die anderen verdrängt.
export function sampleFaults(faults: readonly Fault[], perArea: number, seed: number): Fault[] {
  let a = seed >>> 0
  const rnd = (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const shuffled = <T>(list: T[]): T[] => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = list[i] as T; list[i] = list[j] as T; list[j] = t } return list }
  const byArea = new Map<string, Fault[]>()
  for (const f of faults) byArea.set(f.area, [...(byArea.get(f.area) ?? []), f])
  const out: Fault[] = []
  for (const area of [...byArea.keys()].sort()) {
    const byKind = new Map<FaultKind, Fault[]>()
    for (const f of shuffled(byArea.get(area) ?? [])) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f])
    const kinds = shuffled([...byKind.keys()].sort())
    const lines = new Set<number>()
    for (let round = 0, taken = 0; taken < perArea && round < 400; round++) {
      const f = byKind.get(kinds[round % kinds.length] as FaultKind)?.pop()
      // Höchstens ein Fehler je Zeile, damit die Stichprobe über den Bereich streut.
      if (f === undefined || lines.has(f.line)) continue
      lines.add(f.line)
      out.push(f)
      taken++
    }
  }
  return out
}
