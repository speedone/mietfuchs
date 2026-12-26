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

// ---------- Benannte Abweichungen: strenger bei unlesbaren Tagen und Monaten (#1343) ----------

// Seit der Kern die gemeinsame Zeitlogik nutzt, wirft er `UnreadableDate`, wo der Stand davor mit einem fehlenden oder
// krummen Tag still weiterrechnete (NaN, negativer Anteil). Das ist gewollt, und kein gelesener Bestand kommt dorthin
// (scripts/kern-datumsfelder.mjs prüft das Feld für Feld). **Eng gefasst, in beide Richtungen**: Kein Rechenfehler soll
// darunter verschwinden, und keine Ablehnung einer gültigen Eingabe. Deshalb gilt die Abweichung nur, wenn die Eingabe
// den Fehler nachweislich trägt:
//  - Die Meldung nennt einen Wert in „…“. Er muss in der Eingabe an einem Feld stehen, das nach seinem Namen Zeit trägt,
//    und dort ungültig sein. Ungültig ist, was weder ein Tag ist, den der Kern zählt (JJJJ-MM-TT mit Monat 1 bis 12 und
//    Tag 1 bis 31; der 30.02. läuft über und zählt, #1374), noch ein Monat (JJJJ-MM), noch ein Jahr. Ein Monat ist nur
//    an einem Feld ungültig, das einen Tag verlangt (`DAY_FIELDS`), ein Tag nur an einem, das einen Monat verlangt
//    (`MONTH_FIELDS`), und nur zur passenden Meldung („Kein Datum …“ für den Tag, „Kein Monat …“ für den Monat). Ein
//    Feld, das in keiner der beiden Listen steht, gilt nicht: Dann bleibt es eine Abweichung, bis jemand das Feld
//    nachgesehen und eingetragen hat.
//  - „undefined“, „null“ und ein leerer Text gelten nur, wenn in der Eingabe ein Pflichtfeld (`REQUIRED`) fehlt, `null`
//    oder leer ist. Ein offener Auszug (`end: null` oder leer) ist gültig und kein Anlass.
//  - Eine Meldung ohne Wert in „…“ (der Kern hat die Größe selbst gebildet) gilt nie.
const DAY_KEY = /^(date|on|from|to|until|since|start|end|day|month)$|(Date|On|From|To|Until|Since|Start|End|At|Day|Month)$/
// Ein Tag, den der Kern zählt (shared/time/calendar.ts `isCountable`), und ein Monat.
const isCountedDay = (text: string): boolean => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(text); return m !== null && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31 }
const isMonthText = (text: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(text)
const isYearText = (text: string): boolean => /^\d{4}$/.test(text)
// Felder als „Liste oder Angabe, in der sie stehen“ und Name. Aus shared/types.ts und server/src/snapshot.ts nachgesehen;
// die Monatsfelder sind die, die server/src/readableDays.ts mit `month: true` führt.
const MONTH_LISTS = ['baseRents', 'prepayments', 'heatingPrepayments', 'flatRates', 'parkingRents', 'directCharges', 'prepaymentInvoiced', 'caretakerFees', 'localRents', 'vat', 'caretakerTasks']
const MONTH_FIELDS = new Set([...MONTH_LISTS.map((list) => `${list}.from`), 'caretakerTasks.until'])
const DAY_FIELDS = new Set(['tenancies.start', 'tenancies.end', 'personHistory.from', 'usageChanges.from', 'kindChanges.from', 'readings.date', 'payments.date', 'period.from', 'period.to', 'costItems.serviceFrom', 'costItems.serviceTo', 'heatingServiceValues.from', 'heatingServiceValues.to', 'co2Refunds.claimedAt', 'chain.closingMeasuredOn'])
const REQUIRED = new Set(['tenancies.start', 'personHistory.from', 'usageChanges.from', 'kindChanges.from', 'readings.date', 'payments.date', 'period.from', 'period.to', 'heatingServiceValues.from', 'heatingServiceValues.to', 'co2Refunds.claimedAt', ...MONTH_LISTS.map((list) => `${list}.from`)])
// Felder, die leer sein dürfen (`null`), aber dastehen müssen: Fehlen sie ganz, liest der Kern `undefined`.
const PRESENT = new Set(['chain.closingMeasuredOn'])

// Jedes Blatt der Eingabe mit seinem Feld („Liste.Name“), dazu jede Angabe (für fehlende Pflichtfelder).
function eachField(args: unknown, leaf: (value: unknown, path: string, key: string) => void, entry: (o: object, parent: string) => void): void {
  const walk = (v: unknown, key: string, parent: string): void => {
    if (Array.isArray(v)) { for (const x of v) walk(x, key, parent); return }
    if (v instanceof Map) { for (const x of v.values()) walk(x, key, parent); return }
    if (v !== null && typeof v === 'object') { entry(v, key); for (const [k, x] of Object.entries(v)) walk(x, k, key); return }
    leaf(v, `${parent}.${key}`, key)
  }
  walk(args, '', '')
}
// Trägt die Eingabe den Fehler, den eine Meldung der Zeitlogik nennt?
export function unreadableInInput(args: unknown[], message: string): boolean {
  const kind = message.startsWith('Kein Datum') ? 'day' : message.startsWith('Kein Monat der Form') ? 'month' : null
  const quoted = /„([^“]*)“/.exec(message)?.[1]
  if (kind === null || quoted === undefined) return false
  let found = false
  eachField(args, (value, path, key) => {
    if (found || !DAY_KEY.test(key)) return
    if (quoted === 'null') { found = value === null && REQUIRED.has(path); return }
    if (typeof value !== 'string' || value !== quoted) return
    // Ein leerer Text heißt an einer freiwilligen Angabe „keine Angabe“ (ein leerer Auszug: offen) und ist dort gültig;
    // ein Fehler der Eingabe ist er nur an einem Pflichtfeld.
    if (value === '') { found = REQUIRED.has(path); return }
    if (isCountedDay(value)) found = kind === 'month' && MONTH_FIELDS.has(path)
    else if (isMonthText(value)) found = kind === 'day' && DAY_FIELDS.has(path)
    // Jeder andere Text nur an einem Feld der Listen: Ein Name auf …On oder …At macht noch kein Zeitfeld (`basedOn`), und
    // ein Zeitstempel an `closedAt` ist dort gültig.
    else found = !isYearText(value) && (DAY_FIELDS.has(path) || MONTH_FIELDS.has(path))
  }, (o, parent) => {
    if (found || quoted !== 'undefined') return
    for (const path of [...REQUIRED, ...PRESENT]) { const [list, name] = path.split('.'); if (list === parent && name !== undefined && Reflect.get(o, name) === undefined) found = true }
  })
  return found
}
export function stricterOnUnreadableDay(args: unknown[], now: Outcome, then: Outcome): boolean {
  if (tenancyStartSentence(args, now, then)) return true
  if (now.kind !== 'error' || now.name !== 'UnreadableDate') return false
  // Lehnte auch der Stand mit einem Satz ab, vergleicht `sameOutcome` die beiden Sätze. Hier geht es um „rechnete vorher“
  // und um „stürzte vorher ab“ (ein TypeError am fehlenden Feld ist jetzt der benannte Fehler).
  if (then.kind !== 'value' && !isCrash(then)) return false
  return unreadableInInput(args, now.message)
}

// Derselbe Fall am Einzug eines Mietverhältnisses: Der Schnappschuss prüft ihn jetzt, bevor irgendetwas damit rechnet
// (`requireTenancyStarts` in snapshot.ts), und nennt Mietverhältnis und Wohnung, wo der Stand mitten im Rechnen
// abstürzte (TypeError am fehlenden Feld) oder die Meldung der Zeitlogik durchreichte. Fällt weg, sobald kernBasis vom
// Endstand von Schritt 6 erzeugt ist. **Eng gefasst**: nur genau dieser Satz, nur gegen einen Absturz oder
// `UnreadableDate` des Stands (nie gegen ein Ergebnis und nie gegen einen anderen Satz), und nur wenn die Eingabe ein
// Mietverhältnis mit dem genannten Namen trägt, dessen Einzug fehlt oder kein Tag ist.
const START_SENTENCE = /^Beim Mietverhältnis „([^“]*)“ \(Wohnung „[^“]*“\) fehlt der Einzug oder er ist kein Datum\. /
export function tenancyStartSentence(args: unknown[], now: Outcome, then: Outcome): boolean {
  if (now.kind !== 'error' || now.name !== 'Error') return false
  const name = START_SENTENCE.exec(now.message)?.[1]
  if (name === undefined) return false
  if (then.kind !== 'error' || !(isCrash(then) || then.name === 'UnreadableDate')) return false
  let found = false
  const walk = (v: unknown): void => {
    if (found) return
    if (Array.isArray(v)) { for (const x of v) walk(x); return }
    if (v instanceof Map) { for (const x of v.values()) walk(x); return }
    if (v === null || typeof v !== 'object') return
    const start: unknown = Reflect.get(v, 'start')
    if ('tenantName' in v && String(v.tenantName) === name && !(typeof start === 'string' && isCountedDay(start))) { found = true; return }
    for (const x of Object.values(v)) walk(x)
  }
  walk(args)
  return found
}

// ---------- Benannt: der Satz zum Zeitraumschlüssel bei einem Jahr, das keins ist (#1343) ----------

// Ein Zeitraum, dessen Jahr fehlt, keine ganze Zahl ist oder nicht vier Stellen hat, wird mit „„…“ ist kein
// Zeitraumschlüssel (JJJJ-MM).“ abgelehnt. Zwei Dinge haben sich daran geändert, beide gewollt, keines an einem Betrag:
//  1. Die Schreibweise des krummen Schlüssels im selben Satz: ohne Jahr „undefined-01“ statt „0NaN-NaN“, zum Jahr 0
//     „0000-01“ statt „00-1-01“, vor dem Jahr 0 der gefragte Tag statt des errechneten Schlüssels. Gilt nur, wenn beide
//     Seiten mit genau diesem Satz ablehnen.
//  2. Ein Jahr mit Nachkommastellen (2025,5) wird abgelehnt, wo der Stand damit noch rechnete oder einen anderen Satz
//     nannte.
// **In beiden Fällen muss die Eingabe den Schlüssel tragen, den der Kern nennt** (`keyInInput`): als Jahr, aus dem er
// entsteht (`year`, kein ganzes Jahr von 0 bis 9999 oder gar keins), oder als Text, wie er dasteht. Ein Text, der für
// sich ein gültiger Schlüssel oder Tag ist, gilt nur am Rand der Jahre 0000 und 9999, wo die Rechnung hinausführt. Nennt
// der Kern einen Schlüssel, den die Eingabe nicht trägt, hat er ihn selbst gebildet, und es bleibt eine Abweichung.
const PERIOD_KEY = /^„([^“]*)“ ist kein Zeitraumschlüssel \(JJJJ-MM\)\.$/
const isYearOfPeriod = (y: unknown): boolean => { const n = y === undefined ? NaN : Number(y); return Number.isInteger(n) && n >= 0 && n <= 9999 }
export function keyInInput(args: unknown[], key: string): boolean {
  // Das Jahr als Zahl unter den Argumenten selbst (`taxReportFor(bestand, objekt, jahr)`).
  let found = args.some((a) => typeof a === 'number' && !isYearOfPeriod(a) && `${String(a).padStart(4, '0')}-01` === key)
  eachField(args, (value, _path, name) => {
    if (found) return
    if (/^(y|.*Y)ear$/.test(name) && !isYearOfPeriod(value) && `${String(value).padStart(4, '0')}-01` === key) { found = true; return }
    if (typeof value === 'string' && value === key) found = !(isMonthText(key) || isCountedDay(key)) || /^(0000|9999)-/.test(key)
  }, (o) => {
    // Ein Jahr, das ganz fehlt: Der Kern nennt „undefined-01“.
    if (!found && key === 'undefined-01' && 'period' in o && Reflect.get(o, 'year') === undefined) found = true
  })
  // Am Rand der Jahre bildet der Kern den gefragten Tag selbst aus dem Jahr (die Steuerübersicht für das Jahr 1 fragt nach
  // dem Vorjahr, „0000-01-01“): Dann muss die Eingabe das Jahr 0 oder 1 bzw. 9998 oder 9999 tragen, als Feld `year` oder
  // als Zahl unter den Argumenten selbst.
  const edge = /^(0000|9999)-/.exec(key)?.[1]
  if (!found && edge !== undefined && (isMonthText(key) || isCountedDay(key))) {
    const years = edge === '0000' ? [0, 1] : [9998, 9999]
    if (args.some((a) => typeof a === 'number' && years.includes(a))) return true
    eachField(args, (value, _path, name) => { if (/^(y|.*Y)ear$/.test(name) && typeof value === 'number' && years.includes(value)) found = true }, () => {})
  }
  return found
}
export function periodKeyRefusal(args: unknown[], now: Outcome, then: Outcome): boolean {
  if (now.kind !== 'error' || now.name !== 'Error') return false
  const key = PERIOD_KEY.exec(now.message)?.[1]
  if (key === undefined || !keyInInput(args, key)) return false
  if (then.kind === 'error' && then.name === 'Error' && PERIOD_KEY.test(then.message)) return true
  return /^\d+\.\d+-\d\d$/.test(key)
}

// ---------- Benannt: zwei unzulässige Angaben zugleich ----------

// Trägt die Eingabe ein Jahr, das keins ist, **und** einen unlesbaren Tag, lehnen Kern und Stand beide ab, aber jeder
// mit dem Fehler, auf den er zuerst stößt (Startwert 4711, Abwandlung 49909: der Stand am Jahr 99999, der Kern an
// `from: '2025-01'`). Welcher zuerst kommt, ist keine Aussage über einen Betrag. Gilt nur, wenn die eine Seite den Satz
// zum Zeitraumschlüssel nennt und die andere `UnreadableDate`, und die Eingabe **beide** Fehler trägt.
export function twoRefusals(args: unknown[], now: Outcome, then: Outcome): boolean {
  if (now.kind !== 'error' || then.kind !== 'error') return false
  const pair = (day: Outcome & { kind: 'error' }, key: Outcome & { kind: 'error' }): boolean => {
    const named = key.name === 'Error' ? PERIOD_KEY.exec(key.message)?.[1] : undefined
    return day.name === 'UnreadableDate' && named !== undefined && unreadableInInput(args, day.message) && keyInInput(args, named)
  }
  return pair(now, then) || pair(then, now)
}

// Alle benannten Abweichungen an einer Stelle, für die Läufe (kernelFuzz.ts, kernelFaultRun.ts).
export const namedDeviation = (args: unknown[], now: Outcome, then: Outcome): boolean =>
  stricterOnUnreadableDay(args, now, then) || periodKeyRefusal(args, now, then) || twoRefusals(args, now, then)
