// Das Rechtsregister (Heizung PR 1, Entwurf 2026-10-05 Abschnitt 4): jeder Rechtswert, mit dem
// Mietfuchs rechnet oder den es nennt, mit Gültigkeit, Fundstelle und Zeitregel. Es liegt in
// shared/, wie shared/heating.ts: Berechnung, Lexikon und Oberfläche lesen dieselbe Zahl, und Text
// und Rechnung können nicht auseinanderlaufen. Ein Wächter (server/test/law-literals.test.ts)
// verbietet die Zahlen außerhalb dieses Ordners.
//
// Diese Datei hält nur die Typen und die Abfrage. Die Werte stehen je Gesetz daneben
// (heizkostenv.ts, bgb-betrkv.ts, ustg.ts, practice.ts, messev.ts) und gesammelt in params.ts.
//
// **Eine Fassung wird nie geändert, nur eine neue angelegt** (4.4). Was ausgeliefert ist, hält
// server/test/law-history.test.ts als Zahl fest.
import type { AppliedValue, LawOverride, LawValue } from '../types.ts'

export type SourceRank = 'law' | 'court' | 'technical' | 'practice' | 'software' | 'interpretation'
// `checked`: am Tag `retrieved` an der Quelle gelesen; `adopted`: so übernommen aus einem Entwurf
// oder Bestand, der es mit Datum geprüft hat; `unchecked`: nicht an einer Primärquelle bestätigt.
// Ein Release bricht ab, solange ein Wert `unchecked` ist (law-release.test.ts).
export type SourceCheck = 'checked' | 'adopted' | 'unchecked'
export type Source = { rank: SourceRank; cite: string; url: string; retrieved: string; checked: SourceCheck }

// Nach welchem Zeitpunkt sich die Fassung richtet (Entwurf 3.13). Jeder Parameter hat genau eine
// Zeitregel (N6 der dritten Fassung); braucht ein Fall zwei, sind es zwei Parameter. `incurred` (Heizung
// PR 18): anteilig nach Anfall; `law()` teilt den Zeitraum an den Fassungen und gewichtet jeden Teil mit
// dem, was der Aufrufer als angefallen misst (Gradtage, Anteil einer Rechnung). `deliveryYear`
// (Heizung PR 17): die Fassung am 1. Januar des Lieferjahres (§ 3 Abs. 2 und 3 CO2KostAufG).
export type Timing = 'periodStart' | 'incurred' | 'overlap' | 'eventDate' | 'deliveryYear'

// Eine Fassung. Die Grenzen sind ISO-Daten und gelten einschließlich; fehlt eine, gilt die Fassung
// in diese Richtung unbegrenzt. `enacted` nennt die Fassung des Gesetzes, an der der Wert gelesen
// wurde, oder bei einer Auslegung, wo sie festgelegt ist.
export type Version<T extends LawValue> = { validFrom?: string; validTo?: string; value: T; source: Source; enacted: string }

// Ein Parameter. Abweichend vom Typ in 4.2 steckt ein noch nicht veröffentlichter Wert (`null`)
// im `T` des Parameters selbst: So zwingt der Übersetzer genau die Aufrufer überschreibbarer
// Parameter, mit `null` umzugehen, und keinen anderen. `describe` macht aus dem Wert den Text,
// der mit der Abrechnung einfriert („15 %“). Als Methode geschrieben, damit sich jeder Parameter
// in die gemeinsame Liste `LAW_PARAMS` (params.ts) einreihen lässt.
export type LawParam<T extends LawValue, M extends Timing = Timing> = {
  id: string
  title: string
  norm: string
  timing: M
  // lückenlos, nicht überlappend, aufsteigend (law.test.ts prüft das)
  versions: readonly Version<T>[]
  describe(value: T): string
  // nur Werte, die eine Behörde später veröffentlicht (4.5). `yearLabel`: wie das Jahr eines Eintrags zu
  // lesen ist, wenn es nicht das Jahr des Werts selbst ist (der Durchschnittspreis des Emissionshandels gilt
  // für Rechnungen eines Jahres und stammt aus dem Vorjahr). `max`: Obergrenze eines Eintrags gegen
  // Tippfehler (Durchsicht von #246, G-K4, R-W4).
  overridable?: { reason: string; max: number; unit: string; yearLabel?: (year: number) => string }
  // Ein Wert, mit dem keine Zahl gerechnet, sondern nur geprüft wird (Plausibilität, Heizung PR 17). Die
  // Abweichung einer abgeschlossenen Abrechnung sagt dann „geprüft“ statt „gerechnet“ (#246, G-K6).
  checkOnly?: true
}

export type Period = { from: string; to: string }

// Wie die Seite Abrechnung einen seit dem Abschluss geänderten Wert nennt (client/src/deviation.ts), und
// wie der Hinweis `law.value-overridden` es ankündigt (calc.ts): eine Stelle für beide (Durchsicht von #246,
// Runde 2, N1). `check` für Werte, mit denen nur geprüft wird (`checkOnly`).
export const VALUE_CHANGE_LABEL = { check: 'Prüfwert geändert', law: 'Rechtswert geändert' } as const
export type Coverage = 'full' | 'partial' | 'none'

// Der Rechtsstand: das jüngste `retrieved` im Register (law.test.ts prüft das). Wer einen Wert
// prüft oder eine Fassung anlegt, setzt ihn auf den Tag der Durchsicht (#110).
export const LAW_AS_OF = '2026-12-19'

// ---------- Datumshelfer, Zeichen für Zeichen wie compareText in calc.ts ----------

// „01.07.2024“ statt „2024-07-01“, aus der Zeichenkette und nicht über `Date`, damit keine
// Zeitzone einen Tag verschiebt.
export function germanDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso
}

function shiftDay(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10)
}
export const dayAfter = (iso: string): string => shiftDay(iso, 1)
export const dayBefore = (iso: string): string => shiftDay(iso, -1)

// Tage eines Bereichs, beide Grenzen eingeschlossen, in UTC.
export function daysIn(range: Period): number {
  const at = (iso: string): number => {
    const [y, m, d] = iso.split('-').map(Number)
    return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)
  }
  return Math.round((at(range.to) - at(range.from)) / 86400000) + 1
}

// Derselbe Tag `months` Monate später (oder früher); fehlt er im Zielmonat, dessen letzter Tag.
export function shiftMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const total = (y ?? 0) * 12 + ((m ?? 1) - 1) + months
  const ty = Math.floor(total / 12)
  const tm = total - ty * 12 + 1
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate()
  return `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(Math.min(d ?? 1, last)).padStart(2, '0')}`
}

// Das Ende eines Zeitraums von `months` Monaten ab einem Ereignis (Einbau, Abrechnung, Anzeige): Der Tag
// des Ereignisses zählt nicht mit (§ 187 Abs. 1 BGB), der Zeitraum endet mit Ablauf des Tages, der ihm
// durch seine Zahl entspricht (§ 188 Abs. 2 BGB), fehlt er, mit dem Monatsletzten (§ 188 Abs. 3 BGB).
// § 186 BGB erstreckt das auf Fristen in Gesetzen.
export const eventPeriodEnd = (eventIso: string, months: number): string => shiftMonths(eventIso, months)

// Dasselbe in Jahren und in Tagen bzw. Wochen (Prüfpflichten, #801): Die Umrechnung steht hier, weil
// shared/maintenance/ keine Zahl einer Frist im Code tragen darf (law-literals.test.ts).
export const shiftYears = (iso: string, years: number): string => shiftMonths(iso, years * 12)
export const shiftDays = (iso: string, days: number): string => shiftDay(iso, days)
export const shiftWeeks = (iso: string, weeks: number): string => shiftDay(iso, weeks * 7)
// Der letzte Tag des Monats, in dem `iso` liegt (AwSV Anl. 5 Fn. 5: bis zum Ende des Fälligkeitsmonats).
export const monthEnd = (iso: string): string => dayBefore(shiftMonths(`${iso.slice(0, 7)}-01`, 1))
// Der 31.12. des Jahres `year` („einmal in jedem n-ten Kalenderjahr“: fällig bis Jahresende).
export const yearEnd = (year: number): string => `${String(year).padStart(4, '0')}-12-31`
// Ein ungenaues Datum ('JJJJ', 'JJJJ-MM', 'JJJJ-MM-TT') als Tag: das Jahr als 01.01., der Monat als dessen Erster
// (Entwurf 2026-12-04-wartung-design.md, 4.1). Anderes, auch ein Monat 13 oder der 30.02.: null.
export function partialDayStart(value: string | null | undefined): string | null {
  if (!value) return null
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  if (!m) return null
  const iso = `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}`
  return shiftDay(iso, 0) === iso ? iso : null
}
// Der letzte Tag, den ein ungenaues Datum meinen kann: das Jahr bis 31.12., der Monat bis zu seinem Letzten.
export function partialDayEnd(value: string | null | undefined): string | null {
  const start = partialDayStart(value)
  if (start === null || !value) return null
  return value.length === start.length ? start : value.length > 4 ? monthEnd(start) : yearEnd(yearOf(start))
}
// Der Erste des Monats, in dem `iso` liegt.
export const monthStart = (iso: string): string => `${iso.slice(0, 7)}-01`
export function yearOf(iso: string): number { return Number(iso.slice(0, 4)) }

// ---------- Abfrage ----------

const contains = (v: { validFrom?: string; validTo?: string }, date: string): boolean =>
  (v.validFrom === undefined || v.validFrom <= date) && (v.validTo === undefined || v.validTo >= date)

// Die Fassung an einem Tag. Gibt es keine, ist das ein Programmfehler wie ein unbekannter
// Regelcode: Eine stille Antwort ließe die Regel unbemerkt nie greifen.
export function versionAt<T extends LawValue>(param: LawParam<T>, date: string): Version<T> {
  const v = param.versions.find((x) => contains(x, date))
  if (!v) throw new Error(`Kein Rechtswert „${param.id}“ am ${date}`)
  return v
}

// Die einzige Fassung eines Parameters, für Texte, die eine Grenze nennen („nur bis 30.06.2024“)
// und nicht zu einem Zeitraum gehören, etwa den Titel eines Hinweises. Hat der Parameter mehr als
// eine Fassung, muss die Stelle entscheiden, welche sie meint; dann bricht sie hier ab.
export function onlyVersion<T extends LawValue>(param: LawParam<T>): Version<T> {
  const [v, ...rest] = param.versions
  if (!v || rest.length > 0) throw new Error(`Rechtswert „${param.id}“ hat nicht genau eine Fassung`)
  return v
}

// Der Wert an einem Tag, ohne Protokoll: für Texte außerhalb einer Abrechnung (Lexikon,
// Anleitungen, Cockpit), die das geltende Recht erklären. In einer Berechnung immer `law()`.
export function valueAt<T extends LawValue>(param: LawParam<T>, date: string): T {
  return versionAt(param, date).value
}

// Ob das Register an einem Tag eine Fassung hat. Für Stellen, die einen Wert nur dort brauchen, wo es ihn
// gibt (Plausibilität vor 2023, Umsatzsteuer im Übergangszeitraum), statt auf den Fehler von versionAt zu
// warten.
export function coversDate<T extends LawValue>(param: LawParam<T>, date: string): boolean {
  return param.versions.some((v) => contains(v, date))
}

// Der 1. Januar eines Jahres, wie `deliveryYear` und die Einträge ihn tragen.
export const yearStart = (year: number): string => `${String(year).padStart(4, '0')}-01-01`

// Das Protokoll einer Berechnung: was sie abgefragt hat, und die Einträge des Vermieters für Werte, die
// noch nicht veröffentlicht sind (Heizung PR 17). Es wird hineingereicht und ist kein globaler Zustand,
// denn zwei Abrechnungen rechnen nebeneinander.
export type LawLog = { readonly values: AppliedValue[]; readonly overrides: readonly LawOverride[] }
export function createLawLog(overrides: readonly LawOverride[] = []): LawLog {
  return { values: [], overrides }
}

// Werte, die früher nur der Prüfung dienten (`checkOnly`) und jetzt auch gerechnet werden (#316, Durchsicht von S1-3, S1):
// Ihr Eintrag trägt das Kennzeichen `checkOnly` immer, `true` aus einer Prüfung (`law(…, { check: true })`), sonst `false`.
// So meint ein eingefrorener Eintrag ohne Kennzeichen einen Stand aus der Zeit, als der Wert nur geprüft wurde
// (settlementDiff.ts liest ihn dann als Prüfwert).
export const FORMERLY_CHECK_ONLY: readonly string[] = ['ustg.standard-rate']

// Ob ein eingefrorener Eintrag nur der Prüfung diente: das Kennzeichen am Eintrag, sonst die Art des Parameters,
// bei einem früher nur geprüften Wert also `true`.
export function frozenCheckOnly(entry: { id: string; checkOnly?: unknown }, param: { checkOnly?: true } | undefined): boolean {
  if (typeof entry.checkOnly === 'boolean') return entry.checkOnly
  return param?.checkOnly === true || FORMERLY_CHECK_ONLY.includes(entry.id)
}

function record<T extends LawValue>(log: LawLog, param: LawParam<T>, version: Version<T>, check: boolean): void {
  // Dieselbe Fassung zweimal abgefragt ist ein Eintrag, nicht zwei. Einmal gerechnet ist gerechnet: Fragt eine Stelle nur
  // prüfend und eine andere rechnend, verliert der Eintrag das Kennzeichen.
  const seen = log.values.find((a) => a.id === param.id && a.validFrom === version.validFrom)
  if (seen) {
    if (!check && seen.checkOnly === true) seen.checkOnly = false
    return
  }
  const flag = FORMERLY_CHECK_ONLY.includes(param.id) ? { checkOnly: check } : check ? { checkOnly: true } : {}
  log.values.push({
    id: param.id,
    title: param.title,
    norm: param.norm,
    cite: version.source.cite,
    value: version.value,
    text: param.describe(version.value),
    ...(version.validFrom !== undefined ? { validFrom: version.validFrom } : {}),
    ...(version.validTo !== undefined ? { validTo: version.validTo } : {}),
    ...flag,
  })
}

// Trägt Einträge, die eine Rechnung in ein eigenes Protokoll geschrieben hat, in `log` ein, als hätte sie dorthin
// geschrieben (#1084, gemerkte Fälligkeit in shared/rentDue.ts): dieselbe Fassung einmal, ein gerechneter Eintrag nimmt
// einem nur geprüften das Kennzeichen, neue Einträge in ihrer Reihenfolge, je als eigene Kopie.
export function replayLawValues(log: LawLog, values: readonly AppliedValue[]): void {
  for (const value of values) {
    const seen = log.values.find((a) => a.id === value.id && a.validFrom === value.validFrom)
    if (seen) {
      if (value.checkOnly !== true && seen.checkOnly === true) seen.checkOnly = false
      continue
    }
    log.values.push({ ...value })
  }
}

export type OverlapAnswer<T extends LawValue> = { coverage: Coverage; value: T; validFrom?: string; validTo?: string }

// Ein Teil eines Zeitraums mit der Fassung, die darin gilt, und seinem Gewicht am Ganzen (Summe 1).
export type IncurredSegment<T extends LawValue> = { from: string; to: string; value: T; weight: number }

// Die Fassungen eines Parameters, auf einen Bereich zugeschnitten, ohne Protokoll. Für Rechnungen, die
// innerhalb eines Zeitraums nach Teilen fragen (§ 5a je Lieferung); was davon angewandt wird, protokolliert
// `law()` mit `incurred` für den Zeitraum der Abrechnung. Gibt es am Anfang oder Ende keine Fassung, ist das
// ein Programmfehler wie bei `versionAt`.
export function versionsIn<T extends LawValue>(param: LawParam<T>, range: Period): { from: string; to: string; value: T }[] {
  versionAt(param, range.from)
  versionAt(param, range.to)
  return param.versions
    .filter((v) => (v.validFrom === undefined || v.validFrom <= range.to) && (v.validTo === undefined || v.validTo >= range.from))
    .map((v) => ({
      from: v.validFrom !== undefined && v.validFrom > range.from ? v.validFrom : range.from,
      to: v.validTo !== undefined && v.validTo < range.to ? v.validTo : range.to,
      value: v.value,
    }))
}

// Die Frage, die eine Stelle stellen darf, hängt an der Zeitregel des Parameters; der Übersetzer
// prüft so, dass niemand einen Wert nach dem Beginn des Zeitraums fragt, der nach einem Ereignis
// gilt.
// `opts.check`: Die Stelle prüft mit dem Wert nur (Plausibilität) und rechnet nicht damit; der Eintrag im Protokoll sagt es
// (`checkOnly`, Durchsicht von S1-3).
export type LawAsk = { check?: true }
export function law<T extends LawValue>(param: LawParam<T, 'periodStart'>, ctx: { period: Period }, log: LawLog, opts?: LawAsk): T
export function law<T extends LawValue>(param: LawParam<T, 'eventDate'>, ctx: { date: string }, log: LawLog, opts?: LawAsk): T
export function law<T extends LawValue>(param: LawParam<T, 'deliveryYear'>, ctx: { year: number }, log: LawLog, opts?: LawAsk): T
export function law<T extends LawValue>(param: LawParam<T, 'overlap'>, ctx: { period: Period }, log: LawLog, opts?: LawAsk): OverlapAnswer<T>
export function law<T extends LawValue>(param: LawParam<T, 'incurred'>, ctx: { period: Period; weights: (range: Period) => number }, log: LawLog, opts?: LawAsk): IncurredSegment<T>[]
export function law<T extends LawValue>(
  param: LawParam<T, Timing>,
  ctx: { period: Period } | { date: string } | { year: number } | { period: Period; weights: (range: Period) => number },
  log: LawLog,
  opts: LawAsk = {},
): T | OverlapAnswer<T> | IncurredSegment<T>[] {
  const check = opts.check === true
  // Ein Wert, den der Vermieter eintragen darf, geht über lawOverridable (Abweichung 1 des Plans zu
  // Heizung PR 17): Hier würde ein `null` sonst still durchgereicht und der Eintrag übersehen.
  if (param.overridable) throw new Error(`Rechtswert „${param.id}“ ist überschreibbar; bitte lawOverridable nehmen`)
  if (param.timing === 'incurred') {
    if (!('weights' in ctx)) throw new Error(`Rechtswert „${param.id}“ gilt nach Anfall; bitte mit Gewichten fragen`)
    return incurred(param, ctx.period, ctx.weights, log, check)
  }
  if (param.timing === 'overlap' && 'period' in ctx) return overlap(param, ctx.period, log, check)
  const date = 'period' in ctx ? ctx.period.from : 'year' in ctx ? yearStart(ctx.year) : ctx.date
  const version = versionAt(param, date)
  record(log, param, version, check)
  return version.value
}

// `incurred` (Heizung PR 18, Entwurf 4.2): der Zeitraum, geteilt an den Grenzen der Fassungen, jeder Teil mit
// seinem Gewicht. Die Gewichte misst der Aufrufer (`weights`) und `law()` normiert sie auf die Summe 1. Misst
// er nirgends etwas, gelten die Tage, damit kein Teil verschwindet. Protokolliert wird jede Fassung mit
// Gewicht; eine ohne Gewicht ist im Zeitraum nicht angewandt (wie `none` bei `overlap`).
function incurred<T extends LawValue>(param: LawParam<T>, period: Period, weights: (range: Period) => number, log: LawLog, check: boolean): IncurredSegment<T>[] {
  const parts = versionsIn(param, period)
  const measured = parts.map((p) => Math.max(0, weights({ from: p.from, to: p.to })))
  const byDays = measured.reduce((a, w) => a + w, 0) <= 0
  const w = byDays ? parts.map((p) => daysIn(p)) : measured
  const total = w.reduce((a, x) => a + x, 0)
  return parts.map((p, i) => {
    const weight = total > 0 ? (w[i] ?? 0) / total : 0
    if (weight > 0) record(log, param, versionAt(param, p.from), check)
    return { from: p.from, to: p.to, value: p.value, weight }
  })
}

// Ein überschreibbarer Wert (Entwurf 4.5): Ist er veröffentlicht, gilt er, auch wenn ein Eintrag
// dasteht (der ist dann überholt). Sonst gilt der Eintrag des Vermieters für das Jahr und wird als
// `overridden` protokolliert. Fehlt beides, ist die Antwort `null`, und protokolliert wird nichts
// (wie `none` bei `overlap`, Durchsicht von #221, I1).
export function lawOverridable(param: LawParam<number | null, 'deliveryYear'>, ctx: { year: number }, log: LawLog): number | null
export function lawOverridable(param: LawParam<number | null, 'eventDate'>, ctx: { date: string }, log: LawLog): number | null
export function lawOverridable(param: LawParam<number | null, 'deliveryYear' | 'eventDate'>, ctx: { year: number } | { date: string }, log: LawLog): number | null {
  if (!param.overridable) throw new Error(`Rechtswert „${param.id}“ ist nicht überschreibbar; bitte law nehmen`)
  const date = 'year' in ctx ? yearStart(ctx.year) : ctx.date
  const version = versionAt(param, date)
  if (version.value !== null) {
    record(log, param, version, false)
    return version.value
  }
  const from = yearStart(Number(date.slice(0, 4)))
  const entry = log.overrides.find((o) => o.paramId === param.id && o.validFrom === from)
  if (!entry) return null
  if (!log.values.some((a) => a.id === param.id && a.validFrom === from)) {
    log.values.push({
      id: param.id, title: param.title, norm: param.norm, cite: entry.source, value: entry.value, text: param.describe(entry.value),
      validFrom: from, validTo: `${from.slice(0, 4)}-12-31`, overridden: { source: entry.source, enteredAt: entry.enteredAt },
    })
  }
  return entry.value
}

// `overlap`: gilt, sobald der Zeitraum die Fassung berührt (Kabelregel). Berührt er keine, sagt
// die Antwort `none` und nennt trotzdem die nächstgelegene Fassung, denn der Hinweis „seit dem
// 01.07.2024 nicht mehr“ braucht ihr Ende. Protokolliert wird bei `none` **nichts**: Ein Wert, der
// im Zeitraum nicht gilt, ist kein angewandter Rechtswert, und „Angewandte Rechtswerte“ nennte
// sonst etwa die Fernablesbarkeit ab 2027 in einer Abrechnung 2023 (Durchsicht von #221, I1).
// Braucht eine Stelle die Fassung trotzdem für ihren Text, trägt sie sie mit `recordVersionAt`
// ausdrücklich ein; die Anzeige nennt dann die Gültigkeit mit.
function overlap<T extends LawValue>(param: LawParam<T>, period: Period, log: LawLog, check: boolean): OverlapAnswer<T> {
  const touching = param.versions.filter((v) => (v.validFrom === undefined || v.validFrom <= period.to) && (v.validTo === undefined || v.validTo >= period.from))
  const answer = (v: Version<T>, coverage: Coverage): OverlapAnswer<T> => ({
    coverage,
    value: v.value,
    ...(v.validFrom !== undefined ? { validFrom: v.validFrom } : {}),
    ...(v.validTo !== undefined ? { validTo: v.validTo } : {}),
  })
  const first = touching[0]
  if (first) {
    for (const v of touching) record(log, param, v, check)
    const full = touching.length === 1 && contains(first, period.from) && contains(first, period.to)
    return answer(touching.find((v) => contains(v, period.from)) ?? first, full ? 'full' : 'partial')
  }
  const before = param.versions.filter((v) => v.validTo !== undefined && v.validTo < period.from).at(-1)
  const after = param.versions.find((v) => v.validFrom !== undefined && v.validFrom > period.to)
  const nearest = before ?? after
  if (!nearest) throw new Error(`Rechtswert „${param.id}“ ohne Fassung`)
  return answer(nearest, 'none')
}

// Trägt die Fassung an einem Tag ins Protokoll ein, ohne nach einer Zeitregel zu fragen: für eine
// Stelle, die eine im Zeitraum nicht geltende Fassung in ihrem Text nennt (der Hinweis „seit dem
// 01.07.2024 nicht mehr umlagefähig“). So steht in der Abrechnung, worauf sich der Text stützt,
// und die Anzeige nennt mit der Gültigkeit, dass es nicht das Recht des Jahres ist.
export function recordVersionAt<T extends LawValue>(param: LawParam<T>, date: string, log: LawLog): void {
  record(log, param, versionAt(param, date), false)
}
