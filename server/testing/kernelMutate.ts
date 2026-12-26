// Abgewandelte Aufrufe des Rechenkerns (#1340): Aus jedem mitgeschriebenen Aufruf (fixtures/kern/aufrufe.jsonl.gz)
// entstehen mit festem Startwert Varianten, und der Kern von heute muss bei jeder dasselbe tun wie der festgehaltene Stand
// `kernBasis`: dasselbe Ergebnis oder dieselbe Ablehnung. Ob die Eingabe fachlich sinnvoll ist, spielt keine Rolle; für
// einen Umbau, der nichts ändern soll, zählt nur, dass beide bei gleicher Eingabe gleich handeln.
//
// Abgewandelt wird, was in den Argumenten steht: Zahlen (Beträge, Mengen), Tage und Monate (verschoben, auf den 29.02.,
// auf den Rand ihres Monats und Jahres), Kennwörter (getauscht gegen einen Wert, der an einem Feld gleichen Namens in
// irgendeinem Aufruf vorkommt: Schlüssel, Nutzung, Zahlungsart, Brennstoff, Erfassung), Wahrheitswerte, Felder
// (weggelassen oder aus einem anderen Aufruf übernommen) und Listen (gekürzt, verdoppelt, umgeordnet, geleert).
//
// Diese Datei rechnet nichts und lädt keinen Kern; den Lauf machen kern-abwandeln.test.ts und scripts/kern-abwandeln.mjs.
export type Rng = () => number
export function rngOf(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Map) && !(v instanceof Set)
// Tiefe Kopie; Funktionen (die Marke eines Rückrufs) bleiben dieselben.
export function cloneDeep<T>(value: T): T {
  const go = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(go)
    if (v instanceof Map) return new Map([...v].map(([k, x]) => [go(k), go(x)]))
    if (v instanceof Set) return new Set([...v].map(go))
    if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x)]))
    return v
  }
  return go(value) as T
}

// Welche Werte an einem Feldnamen vorkommen, über alle Aufrufe: die Quelle für getauschte Kennwörter und übernommene Felder.
export type Donors = Map<string, unknown[]>
export function collectDonors(argsOfCalls: readonly unknown[], perKey = 24): Donors {
  const donors: Donors = new Map()
  const seen = new Map<string, Set<string>>()
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { for (const x of v) walk(x); return }
    if (v instanceof Map) { for (const x of v.values()) walk(x); return }
    if (!isPlain(v)) return
    for (const [k, x] of Object.entries(v)) {
      if (typeof x !== 'function') {
        const text = JSON.stringify(x) ?? ''
        const known = seen.get(k) ?? new Set<string>()
        if (text.length < 400 && known.size < perKey && !known.has(text)) { known.add(text); seen.set(k, known); donors.set(k, [...(donors.get(k) ?? []), x]) }
      }
      walk(x)
    }
  }
  for (const args of argsOfCalls) walk(args)
  return donors
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH = /^\d{4}-\d{2}$/
const pad = (n: number): string => String(n).padStart(2, '0')
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
function shiftedDay(day: string, rnd: Rng): string {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))]
  const leap = (year: number): number => { let x = year; while (!((x % 4 === 0 && x % 100 !== 0) || x % 400 === 0)) x++; return x }
  const choices = [
    dayOf(Date.UTC(y, m - 1, d + 1)), dayOf(Date.UTC(y, m - 1, d - 1)), dayOf(Date.UTC(y, m, d)), dayOf(Date.UTC(y, m - 2, d)), dayOf(Date.UTC(y + 1, m - 1, d)), dayOf(Date.UTC(y - 1, m - 1, d)),
    `${leap(y)}-02-29`, `${y}-02-28`, `${y}-${pad(m)}-01`, dayOf(Date.UTC(y, m, 0)), `${y}-01-01`, `${y}-12-31`, `${y}-01-02`, `${y}-12-30`, dayOf(Date.UTC(y, m - 1, d + Math.floor(rnd() * 400) - 200)),
  ]
  return choices[Math.floor(rnd() * choices.length)] ?? day
}
function shiftedMonth(month: string, rnd: Rng): string {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + [1, -1, 12, -12, 2, -3, 6][Math.floor(rnd() * 7)]!
  return `${Math.floor(k / 12)}-${pad((k % 12) + 1)}`
}
function changedNumber(n: number, rnd: Rng): number {
  const choices = [0, -n, n * 2, Math.floor(n / 2), n + 1, n - 1, n + 100, n * 10, Math.round(n * 1.37), 1, n + 0.5, Math.max(0, n - 100), 100, 99999]
  return choices[Math.floor(rnd() * choices.length)] ?? n
}

type Site = { set: (v: unknown) => void, remove: () => void, value: unknown, key: string }
// Jede Stelle der Argumente, an der sich etwas ändern lässt.
function sitesOf(args: unknown[]): Site[] {
  const sites: Site[] = []
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => { sites.push({ set: (n) => { v[i] = n }, remove: () => { v.splice(i, 1) }, value: x, key: '' }); walk(x) })
    } else if (v instanceof Set) {
      for (const x of v) walk(x)
    } else if (v instanceof Map) {
      for (const [k, x] of v) { sites.push({ set: (n) => { v.set(k, n) }, remove: () => { v.delete(k) }, value: x, key: String(k) }); walk(x) }
    } else if (isPlain(v)) {
      for (const [k, x] of Object.entries(v)) { sites.push({ set: (n) => { v[k] = n }, remove: () => { delete v[k] }, value: x, key: k }); walk(x) }
    }
  }
  walk(args)
  return sites
}

// Eine Abwandlung an einer Stelle; gibt in Worten zurück, was geschah (für die Meldung), oder null, wenn dort nichts ging.
function mutateSite(site: Site, rnd: Rng, donors: Donors): string | null {
  const v = site.value
  const donor = (): unknown => { const list = donors.get(site.key) ?? []; return list[Math.floor(rnd() * list.length)] }
  const r = rnd()
  // Ein Feld weglassen oder aus einem anderen Aufruf übernehmen geht an jeder Stelle mit Namen.
  if (site.key !== '' && r < 0.12) { site.remove(); return `${site.key} weggelassen` }
  if (site.key !== '' && r < 0.3 && (donors.get(site.key) ?? []).length > 1) { const d = cloneDeep(donor()); site.set(d); return `${site.key} übernommen: ${(JSON.stringify(d) ?? '').slice(0, 60)}` }
  if (typeof v === 'number') { const n = changedNumber(v, rnd); site.set(n); return `${site.key || 'Zahl'} ${v} → ${n}` }
  if (typeof v === 'boolean') { site.set(!v); return `${site.key} ${v} → ${!v}` }
  if (typeof v === 'string' && DAY.test(v)) { const d = shiftedDay(v, rnd); site.set(d); return `${site.key || 'Tag'} ${v} → ${d}` }
  if (typeof v === 'string' && MONTH.test(v)) { const m = shiftedMonth(v, rnd); site.set(m); return `${site.key || 'Monat'} ${v} → ${m}` }
  if (typeof v === 'string') {
    const d = donor()
    if (typeof d === 'string' && d !== v) { site.set(d); return `${site.key} „${v.slice(0, 30)}“ → „${d.slice(0, 30)}“` }
    return null
  }
  if (v === null || v === undefined) {
    const d = donor()
    if (d !== null && d !== undefined) { site.set(cloneDeep(d)); return `${site.key} gesetzt: ${(JSON.stringify(d) ?? '').slice(0, 60)}` }
    return null
  }
  // Mengen und Zuordnungen tragen Kennungen (welche Periode ist abgeschlossen, welche Wohnung hat welches Gewicht): ein
  // Mitglied streichen oder eine Kennung aufnehmen, die es im Bestand gibt.
  const ids = (): unknown[] => ['id', 'key', 'tenancyId', 'unitId', 'plantId', 'period', 'costItemId', 'meterId'].flatMap((k) => donors.get(k) ?? []).filter((x) => typeof x === 'string')
  if (v instanceof Set) {
    const members = [...v]
    if (members.length > 0 && rnd() < 0.5) { const gone = members[Math.floor(rnd() * members.length)]; v.delete(gone); return `${site.key || 'Menge'} ohne ${String(gone).slice(0, 30)}` }
    const list = ids()
    if (list.length === 0) return null
    const added = list[Math.floor(rnd() * list.length)]
    v.add(added)
    return `${site.key || 'Menge'} mit ${String(added).slice(0, 30)}`
  }
  if (v instanceof Map) {
    const entries = [...v]
    const list = ids()
    if (entries.length === 0 || list.length === 0) return null
    const [, value] = entries[Math.floor(rnd() * entries.length)] ?? []
    const added = list[Math.floor(rnd() * list.length)]
    v.set(added, cloneDeep(value))
    return `${site.key || 'Zuordnung'} mit Eintrag für ${String(added).slice(0, 30)}`
  }
  if (Array.isArray(v)) {
    const k = Math.floor(rnd() * 5)
    if (k === 0 && v.length > 0) { v.splice(Math.floor(rnd() * v.length), 1); return `${site.key || 'Liste'} um einen Eintrag gekürzt` }
    if (k === 1 && v.length > 0 && v.length < 60) { const i = Math.floor(rnd() * v.length); v.splice(i, 0, cloneDeep(v[i])); return `${site.key || 'Liste'}: Eintrag ${i} verdoppelt` }
    if (k === 2 && v.length > 1) { const [i, j] = [Math.floor(rnd() * v.length), Math.floor(rnd() * v.length)]; const t = v[i]; v[i] = v[j]; v[j] = t; return `${site.key || 'Liste'}: Einträge ${i} und ${j} vertauscht` }
    if (k === 3 && v.length > 0) { v.length = 0; return `${site.key || 'Liste'} geleert` }
    if (k === 4 && v.length > 1) { v.reverse(); return `${site.key || 'Liste'} umgekehrt` }
    return null
  }
  return null
}

// Ein Aufruf, an einer oder mehreren Stellen abgewandelt. Dieselbe Folge aus `rnd` ergibt dieselbe Abwandlung.
// `plain`: Nur Zahlen, Tage, Monate, Wahrheitswerte und Listen wurden geändert, kein Feld weggelassen und kein Wert
// fremder Art eingesetzt. So eine Eingabe kann die Oberfläche eher hervorbringen als eine mit fehlendem Pflichtfeld.
export function mutateArgs(args: unknown[], rnd: Rng, donors: Donors): { args: unknown[], changes: string[], plain: boolean } {
  const copy = cloneDeep(args)
  const changes: string[] = []
  // Meist ein bis drei Änderungen; jede fünfte Abwandlung greift an vier bis elf Stellen zugleich ein.
  const wanted = rnd() < 0.2 ? 4 + Math.floor(rnd() * 8) : 1 + Math.floor(rnd() * 3)
  for (let tries = 0; tries < wanted * 4 && changes.length < wanted; tries++) {
    const sites = sitesOf(copy)
    if (sites.length === 0) break
    // Blätter (Zahl, Text, Wahrheitswert) sind viel häufiger als Listen und Objekte; die Hälfte der Versuche gilt ihnen.
    const leaves = sites.filter((s) => s.value === null || typeof s.value !== 'object')
    const pool = rnd() < 0.5 && leaves.length > 0 ? leaves : sites
    const site = pool[Math.floor(rnd() * pool.length)]
    // Jede zweite Abwandlung nimmt fremde Werte aus demselben Aufruf: Eine Kennung zeigt dann auf etwas, das es dort gibt.
    const done = site ? mutateSite(site, rnd, rnd() < 0.5 ? collectDonors([copy], 200) : donors) : null
    if (done !== null) changes.push(done)
  }
  return { args: copy, changes, plain: changes.every((c) => / → |Liste|Eintr|gekürzt|verdoppelt|vertauscht|umgekehrt|geleert/.test(c) && !/weggelassen|übernommen|gesetzt|„|Menge|Zuordnung| mit | ohne /.test(c)) }
}

// ---------- Ausgang eines Aufrufs, vergleichbar ----------

// Ergebnis mit sortierten Feldern (die Reihenfolge der Felder ist keine Aussage), Maps und Sets als Listen, Rückrufe weg.
export function canonical(value: unknown): string {
  const go = (v: unknown): unknown => {
    if (typeof v === 'number' && !Number.isFinite(v)) return `#${String(v)}`
    if (Array.isArray(v)) return v.map(go)
    if (v instanceof Map) return { '#map': [...v].map(([k, x]) => [go(k), go(x)]) }
    if (v instanceof Set) return { '#set': [...v].map(go) }
    if (isPlain(v)) return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined && typeof v[k] !== 'function').map((k) => [k, go(v[k])]))
    return typeof v === 'function' ? undefined : v
  }
  return JSON.stringify(go(value)) ?? 'undefined'
}
export type Outcome = { kind: 'value', text: string, notFinite: boolean } | { kind: 'error', name: string, message: string }
export function outcomeOf(fn: (...args: never[]) => unknown, args: unknown[]): Outcome {
  try {
    const text = canonical(Reflect.apply(fn, undefined, cloneDeep(args)))
    return { kind: 'value', text, notFinite: /"#(NaN|Infinity|-Infinity)"/.test(text) }
  } catch (e) {
    return e instanceof Error ? { kind: 'error', name: e.name, message: e.message } : { kind: 'error', name: 'throw', message: String(e) }
  }
}
// Ein Absturz im Inneren (kein Satz des Kerns, sondern ein Laufzeitfehler): Die Meldung nennt Bezeichner des Quelltexts
// und ändert sich bei einem Umbau; verglichen wird dort nur, dass beide abstürzen.
export const isCrash = (o: Outcome): boolean => o.kind === 'error' && ['TypeError', 'RangeError', 'ReferenceError'].includes(o.name)
export function sameOutcome(a: Outcome, b: Outcome): boolean {
  if (a.kind === 'value' && b.kind === 'value') return a.text === b.text
  if (a.kind === 'error' && b.kind === 'error') return (isCrash(a) && isCrash(b)) || (a.name === b.name && a.message === b.message)
  return false
}
// Wo zwei Ergebnisse auseinandergehen, als kurzer Ausschnitt.
export function firstDifference(a: Outcome, b: Outcome): string {
  if (a.kind !== 'value' || b.kind !== 'value') return `${a.kind === 'error' ? `${a.name}: ${a.message.slice(0, 200)}` : 'Ergebnis'} gegen ${b.kind === 'error' ? `${b.name}: ${b.message.slice(0, 200)}` : 'Ergebnis'}`
  let i = 0
  while (i < a.text.length && a.text[i] === b.text[i]) i++
  return `ab Zeichen ${i}: …${a.text.slice(Math.max(0, i - 80), i + 60)}… gegen …${b.text.slice(Math.max(0, i - 80), i + 60)}…`
}

// ---------- Benannte Abweichungen ----------

// Was der Kern von heute anders ausgeben darf als der festgehaltene Stand, an abgewandelten Aufrufen (kernelFuzz.ts,
// kernelFaultRun.ts). **Die Liste ist leer**, seit kernBasis vom Stand nach Schritt 7 mit den Korrekturen #1405, #1406, #1408,
// #1410 und #1411 erzeugt ist: Bis dahin standen hier der unlesbare Tag, den der Kern seit Schritt 6 ablehnt statt verrechnet,
// der Satz zum Zeitraumschlüssel und zwei Ablehnungen zugleich (#1343); der Stand selbst rechnet jetzt so. Ein neuer Eintrag
// braucht ein Issue, das die alte Rechnung als falsch belegt, und einen engen Fall, wie in kernelDifferences.ts.
export const namedDeviation = (_args: unknown[], _now: Outcome, _then: Outcome): boolean => false
