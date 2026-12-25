// Der Wächter gegen eigene Datumsrechnung im Rechenkern (#1343), als Prüfung über die Zeichenfolge der Sprache statt über
// Textmuster: Der Quelltext wird in Wörter, Zahlen, Texte und Zeichen zerlegt (Kommentare fallen weg, ein Vorlagentext
// gibt seine eingebetteten Ausdrücke her), danach zählt nicht mehr, wie etwas umbrochen oder eingerückt ist. Das
// TypeScript im Repo (7.x) bringt keinen Syntaxbaum für Node mit, und eine neue Abhängigkeit dafür gibt es nicht.
//
// Erkannt wird:
// - das Wort `Date` an jeder Stelle (auch `new Date (`, als Typ, hinter einem Alias `const D = Date`),
// - die Millisekunden und Sekunden eines Tages als Zahl in jeder Schreibweise (86400000, 86_400_000, 864e5, 0x5265c00)
//   und als Produkt von Zahlen (24 * 60 * 60 * 1000, 1000 * 3600 * 24),
// - Methoden eines `Date` (`toISOString`, `getUTC…`, `setUTC…`, `getTime`, `getFullYear` …),
// - der Import einer Tagesrechnung oder eines Zeitraumtyps aus dem Rechtsregister, auch über mehrere Zeilen, als
//   `import type`, mit `as` umbenannt oder als ganzes Modul (`import * as`),
// - abgelöste Helfer und Typen, eigene Helfer mit dem Namen eines aus shared/time, ein eigener Typ `Period`,
// - `Temporal` und `Intl.DateTimeFormat`, eine eigene Tabelle der Monatslängen,
// - Monatsrechnung von Hand (Jahr × 12 + Monat, Rest von 12, abgerundet durch 12), außer in den benannten Ausnahmen;
//   ein Betrag durch zwölf oder mal zwölf ist keine.

export type Token = { kind: 'word' | 'number' | 'string' | 'punct'; text: string; line: number }

export function tokenize(source: string): Token[] {
  const out: Token[] = []
  let line = 1
  let i = 0
  const n = source.length
  const push = (kind: Token['kind'], text: string, at: number): void => { out.push({ kind, text, line: at }) }
  // Ein Vorlagentext ab dem Zeichen nach dem `; liefert seinen Text und zerlegt die Ausdrücke in ${…} mit.
  const template = (): void => {
    const startLine = line
    let text = ''
    while (i < n && source[i] !== '`') {
      const c = source[i] as string
      if (c === '\\') { text += source.slice(i, i + 2); i += 2; continue }
      if (c === '$' && source[i + 1] === '{') {
        i += 2
        let depth = 1
        const begin = i
        while (i < n && depth > 0) {
          const d = source[i] as string
          if (d === '{') depth++
          else if (d === '}') depth--
          else if (d === '`') { i++; const keep = out.length; template(); out.length = keep; continue }
          if (depth > 0) i++
        }
        for (const t of tokenize(source.slice(begin, i))) push(t.kind, t.text, line + t.line - 1)
        line += (source.slice(begin, i).match(/\n/g) ?? []).length
        i++
        continue
      }
      if (c === '\n') line++
      text += c
      i++
    }
    i++
    push('string', text, startLine)
  }
  while (i < n) {
    const c = source[i] as string
    if (c === '\n') { line++; i++; continue }
    if (/\s/.test(c)) { i++; continue }
    if (c === '/' && source[i + 1] === '/') { while (i < n && source[i] !== '\n') i++; continue }
    if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      line += (source.slice(i, stop).match(/\n/g) ?? []).length
      i = stop
      continue
    }
    if (c === '\'' || c === '"') {
      let j = i + 1
      while (j < n && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1
      push('string', source.slice(i + 1, j), line)
      i = j + 1
      continue
    }
    if (c === '`') { i++; template(); continue }
    // Ein regulärer Ausdruck steht dort, wo kein Wert vorausgeht; sein Inhalt ist kein Quelltext.
    if (c === '/') {
      const before = out[out.length - 1]
      const afterValue = before !== undefined && (before.kind === 'number' || before.kind === 'string' || (before.kind === 'word' && !['return', 'typeof', 'case', 'in', 'of'].includes(before.text)) || before.text === ')' || before.text === ']' || before.text === '}')
      if (!afterValue) {
        let j = i + 1
        let inClass = false
        while (j < n && source[j] !== '\n' && (inClass || source[j] !== '/')) {
          if (source[j] === '\\') j++
          else if (source[j] === '[') inClass = true
          else if (source[j] === ']') inClass = false
          j++
        }
        while (j + 1 < n && /[a-z]/.test(source[j + 1] as string)) j++
        push('string', source.slice(i, j + 1), line)
        i = j + 1
        continue
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(source[j] as string)) j++
      push('word', source.slice(i, j), line)
      i = j
      continue
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      let j = i + 1
      while (j < n && /[\w.]/.test(source[j] as string)) {
        if (/[eE]/.test(source[j] as string) && /[+-]/.test(source[j + 1] ?? '') && !/^0[xXbBoO]/.test(source.slice(i, i + 2))) j++
        j++
      }
      push('number', source.slice(i, j), line)
      i = j
      continue
    }
    push('punct', c, line)
    i++
  }
  return out
}

const valueOf = (t: Token): number => Number(t.text.replace(/_/g, '').replace(/n$/, ''))
const DAY_AMOUNTS = new Set([86400000, 86400])
const DATE_METHODS = /^(toISOString|toISODate|toJSON|toUTCString|getTime|valueOf__date|getFullYear|getMonth|getDate|getDay|getHours|getTimezoneOffset|setFullYear|setMonth|setDate|setHours|(get|set)UTC\w+)$/
const OLD_HELPERS = new Set(['toUTC', 'isoOf', 'shiftIsoDay', 'overlapDays', 'overlapDaysAfter', 'rangeOverlapDays', 'unionOf', 'unionDays', 'subtractRanges', 'intersect', 'nextMonthOf', 'nextMonthKey', 'MS_DAY', 'DAY_MS', 'DayRange'])
const TIME_NAMES = new Set(['dayNumber', 'dayOf', 'dayBefore', 'dayAfter', 'addDays', 'daysInMonth', 'lastDay', 'firstDay', 'addMonths', 'shiftMonths', 'monthsOf', 'yearAfter'])
const REGISTER_TIME = new Set(['dayBefore', 'dayAfter', 'shiftMonths', 'daysIn', 'monthEnd', 'Period', 'shiftDay'])

export type Finding = { line: number; why: string }
// `monthMath`: Namen der Funktionen, in denen Monatsrechnung von Hand erlaubt ist (benannte Ausnahmen dieser Datei).
export function findingsIn(source: string, monthMath: ReadonlySet<string> = new Set()): Finding[] {
  const t = tokenize(source)
  const found: Finding[] = []
  const add = (k: number, why: string): void => { found.push({ line: (t[k] as Token).line, why }) }
  // Der Name der umgebenden Vereinbarung auf oberster Ebene, für die benannten Ausnahmen.
  let owner = ''
  let depth = 0
  for (let k = 0; k < t.length; k++) {
    const tok = t[k] as Token
    const prev = t[k - 1]
    const next = t[k + 1]
    if (tok.kind === 'punct' && (tok.text === '{' || tok.text === '(' || tok.text === '[')) depth++
    if (tok.kind === 'punct' && (tok.text === '}' || tok.text === ')' || tok.text === ']')) depth--
    if (depth === 0 && tok.kind === 'word' && (tok.text === 'const' || tok.text === 'function' || tok.text === 'let') && next?.kind === 'word') owner = next.text
    if (tok.kind === 'word') {
      const isMember = prev?.text === '.' && t[k - 2]?.text !== '.'
      const isKey = next?.text === ':' && (prev?.text === '{' || prev?.text === ',')
      // `row.Date` ist ein Feld; `globalThis.Date.now()` und `globalThis.Date(…)` sind die Uhr.
      if (tok.text === 'Date' && !isKey && (!isMember || next?.text === '.' || next?.text === '(')) add(k, '`Date`: Tage und Monate kommen aus shared/time, „heute“ kommt als Angabe herein')
      // Nur der Aufruf: `x.getTime` als Feld eines eigenen Gegenstands ist keiner.
      if (isMember && next?.text === '(' && DATE_METHODS.test(tok.text)) add(k, `Methode eines \`Date\`: ${tok.text}`)
      // `Intl.NumberFormat` und `Intl.Collator` sind keine Datumsrechnung.
      if ((tok.text === 'Temporal' && !isMember && !isKey) || tok.text === 'DateTimeFormat' || tok.text === 'RelativeTimeFormat') add(k, `\`${tok.text}\`: Kalender und Zeitzone der Laufzeit haben im Kern nichts verloren`)
      if (tok.text === 'Period' && prev?.text === 'type' && next?.text === '=') add(k, 'ein eigener Zeitraumtyp `Period`: `Span` aus shared/time/span.ts oder `BillingPeriod`')
      if (OLD_HELPERS.has(tok.text) && !isMember && !isKey) add(k, `abgelöster Helfer oder Typ: ${tok.text} (shared/time: daysIn, cut, union, minus, addMonths, Span …)`)
      if ((prev?.text === 'const' || prev?.text === 'function' || prev?.text === 'let') && TIME_NAMES.has(tok.text)) add(k, `eigener Helfer mit dem Namen eines aus shared/time: ${tok.text}`)
      // Das Rechtsregister erst zur Laufzeit geholt: `await import('…/law/register.ts')`.
      if (tok.text === 'import' && next?.text === '(' && t[k + 2]?.kind === 'string' && /(^|\/)law\/register\.ts$/.test((t[k + 2] as Token).text)) add(k, 'das Rechtsregister zur Laufzeit eingebunden: Tagesrechnung daraus wäre nicht zu sehen')
      // Importe und Weiterreichungen bis zum Pfad lesen.
      if ((tok.text === 'import' || tok.text === 'export') && prev?.text !== '.' && next !== undefined && (next.text === '{' || next.text === '*' || next.kind === 'word')) {
        let j = k + 1
        const names: string[] = []
        let whole = false
        while (j < t.length && !((t[j] as Token).kind === 'word' && (t[j] as Token).text === 'from') && (t[j] as Token).text !== ';' && j - k < 400) {
          const x = t[j] as Token
          if (x.text === '*') whole = true
          // Der eingeführte Name ist der vor `as`; `type` davor zählt nicht.
          if (x.kind === 'word' && x.text !== 'type' && x.text !== 'as' && (t[j - 1] as Token).text !== 'as') names.push(x.text)
          j++
        }
        const path = t[j + 1]
        if ((t[j] as Token | undefined)?.text === 'from' && path?.kind === 'string' && /(^|\/)law\/register\.ts$/.test(path.text)) {
          if (whole) add(k, 'das ganze Rechtsregister als Modul eingebunden: Tagesrechnung daraus wäre nicht zu sehen')
          for (const name of names) if (REGISTER_TIME.has(name)) add(k, `Tagesrechnung oder Zeitraumtyp aus dem Rechtsregister: ${name}; im Kern aus shared/time`)
        }
      }
    }
    if (tok.kind === 'number') {
      // Ein Produkt von Zahlen wird ausgerechnet: 24 * 60 * 60 * 1000.
      if (prev?.text !== '*') {
        let product = valueOf(tok)
        let j = k
        while ((t[j + 1] as Token | undefined)?.text === '*' && (t[j + 2] as Token | undefined)?.kind === 'number') { product *= valueOf(t[j + 2] as Token); j += 2 }
        if (DAY_AMOUNTS.has(product)) add(k, 'die Millisekunden oder Sekunden eines Tages')
      }
      // Das Schaltjahr von Hand: der Rest von 400.
      if (valueOf(tok) === 400 && prev?.text === '%') add(k, 'das Schaltjahr von Hand (Rest von 400): daysInMonth oder isDay aus shared/time')
      // Die Längen der Monate als Tabelle: 31, 28 (oder 29), 31, 30.
      const at = (d: number): number => { const x = t[k + d]; return x?.kind === 'number' ? valueOf(x) : NaN }
      if (valueOf(tok) === 31 && (at(2) === 28 || at(2) === 29) && at(4) === 31 && at(6) === 30) add(k, 'die Längen der Monate als eigene Tabelle: daysInMonth aus shared/time')
      if (valueOf(tok) === 12 && !monthMath.has(owner)) {
        const [before, after] = [prev?.text, next?.text]
        // Ein Betrag durch zwölf Monate oder mal zwölf ist keine Datumsrechnung. Eine ist es, wenn der Monat zur Zahl wird
        // (Jahr × 12 + Monat) oder aus der Zahl zurück (Rest von 12, abgerundet durch 12).
        const floored = (): boolean => {
          if (before !== '/' || after !== ')') return false
          let open = 0
          for (let j = k - 1; j >= 0; j--) {
            const x = (t[j] as Token).text
            if (x === ')') open++
            else if (x === '(') { if (open === 0) return ['floor', 'trunc'].includes(t[j - 1]?.text ?? ''); open-- }
          }
          return false
        }
        // Und nur, wo es um Monate geht: Die Funktion oder ein Name in der Nähe nennt Monat oder Jahr, oder ein Text wird
        // zerschnitten. `Math.floor(cents / 12)`, `n % 12` und `n * 12 + 3` sind sonst Rechnung mit Beträgen.
        const aboutMonths = (): boolean => {
          const hint = /month|year|monat|jahr/i
          if (hint.test(owner)) return true
          for (let j = Math.max(0, k - 14); j < Math.min(t.length, k + 14); j++) {
            const x = t[j] as Token
            if (x.kind === 'word' && (x.text === 'slice' || x.text === 'substring' || hint.test(x.text))) return true
          }
          return false
        }
        if ((before === '%' || (before === '*' && (after === '+' || after === '-')) || floored()) && aboutMonths()) add(k, `Monatsrechnung von Hand in „${owner}“ (Jahr × 12 + Monat, Rest von 12): addMonths, monthsOf aus shared/time, oder als benannte Ausnahme mit Grund`)
      }
    }
  }
  return found
}

// Die Pfade, die eine Datei zur Laufzeit einbindet (ohne reine Typimporte), über dieselbe Zerlegung.
export function runtimeImports(source: string): string[] {
  const t = tokenize(source)
  const out: string[] = []
  for (let k = 0; k < t.length; k++) {
    const tok = t[k] as Token
    if (tok.kind !== 'word' || (tok.text !== 'import' && tok.text !== 'export') || t[k - 1]?.text === '.') continue
    if (t[k + 1]?.kind === 'string') { out.push((t[k + 1] as Token).text); continue }
    if (t[k + 1]?.text === 'type' && t[k + 2]?.text !== 'from' && t[k + 2]?.text !== ',') continue
    let j = k + 1
    let named = 0
    let typed = 0
    while (j < t.length && !((t[j] as Token).kind === 'word' && (t[j] as Token).text === 'from') && (t[j] as Token).text !== ';' && (t[j] as Token).text !== '=' && j - k < 400) {
      const x = t[j] as Token
      if (x.kind === 'word' && ((t[j - 1] as Token).text === '{' || (t[j - 1] as Token).text === ',')) { named++; if (x.text === 'type' && t[j + 1]?.kind === 'word') typed++ }
      j++
    }
    const path = t[j + 1]
    if ((t[j] as Token | undefined)?.text === 'from' && path?.kind === 'string' && !(named > 0 && named === typed)) out.push(path.text)
  }
  return out
}
