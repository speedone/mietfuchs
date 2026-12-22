import type { MonthVat } from './types.ts'

// Die Staffel einer Kaltmiete oder Vorauszahlung: ab dem Monat `from` ('JJJJ-MM') gilt `monthlyCents`.
export type MonthlySchedule = { from: string, monthlyCents: number }

const MS_DAY = 86400000
// Gemerkt wie `toUTC` in server/src/calc.ts (#651): Der Wert hängt nur am Text, und Mietkonto und Steuer
// zerlegen dieselben Monatsgrenzen zehntausendfach (im Profil der Steuer aller Objekte 13 % der Zeit). Begrenzt,
// damit ein lange laufender Server nicht wächst; beim Überlauf wird geleert, das Ergebnis bleibt dasselbe.
const UTC_CACHE = new Map<string, number>()
const UTC_CACHE_MAX = 20000
const toUTC = (iso: string): number => {
  const hit = UTC_CACHE.get(iso)
  if (hit !== undefined) return hit
  const value = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
  if (UTC_CACHE.size >= UTC_CACHE_MAX) UTC_CACHE.clear()
  UTC_CACHE.set(iso, value)
  return value
}

// Überlappung zweier Zeiträume in Tagen (alle Grenzen inklusiv, ISO-Daten, end=null = offen).
export function overlapDays(aStart: string, aEnd: string | null, bStart: string, bEnd: string | null): number {
  const s = Math.max(toUTC(aStart), toUTC(bStart))
  const e = Math.min(aEnd ? toUTC(aEnd) : Infinity, bEnd ? toUTC(bEnd) : Infinity)
  if (e < s) return 0
  return Math.round((e - s) / MS_DAY) + 1
}

// **Die Monatsregel (#311), eine Stelle für Abrechnung, Mietkonto und das Formular des
// Mietverhältnisses** (server/src/calc.ts rechnet damit, client/src/tenancyModel.ts zeigt den Anteil
// im Ein- und Auszugsmonat am Feld). Ein Monat zählt, wenn das
// Mietverhältnis an mindestens einem seiner Tage besteht (`days > 0`, inklusive Grenzen wie überall,
// §§ 187 Abs. 2, 188 BGB: Mietbeginn am 15. zählt den 15. mit, Mietende am 15. heißt Ablauf dieses
// Tages). Im angebrochenen Ein- und Auszugsmonat gilt die Staffelrate nach Kalendertagen:
// round(Rate × Tage im Mietverhältnis / Tage des Kalendermonats), je Monat in Cent; ein voller Monat
// ergibt die Rate ohne Rundung. Vorher zählte ein Monat nur, wenn das Mietverhältnis am Monatsersten
// bestand: Im Einzugsmonat fehlte die ganze Rate, im Auszugsmonat stand sie voll da.
//
// **Das ist eine Auslegung von Mietfuchs** (wie `VACANCY_PERSONS`, #177). Ein Gesetz oder eine
// BGH-Entscheidung zur Teilmonatsmiete gibt es nicht. Getragen ist sie davon, dass die Miete Entgelt
// für die Gebrauchsüberlassung ist (§ 535 BGB) und außerhalb der Mietzeit keine geschuldet ist, mangels
// Abrede also anteilig (so für ein nach Monaten bemessenes Entgelt AG Hamburg, 29.04.2022, 48 C 305/21,
// eine Kleingartenpacht, nur als Beispiel aus der Instanz). Der Teiler sind die Kalendertage, weil die
// Kostenseite derselben Abrechnung tagesgenau nach Kalendertagen verteilt; 1/30 je Tag nach der Wertung
// des § 191 BGB (BAG 5 AZR 251/11 im Arbeitsrecht) ist ebenso vertretbar und weicht um Euro-Beträge ab
// (bei 150 € und Einzug am 15. sind es 2,74 € im März 2025 und 5,00 € im Februar 2025). Maßgeblich bleibt, was der Mieter für den Zeitraum
// tatsächlich geleistet hat (BGH VIII ZR 240/10 vom 18.05.2011, Rn. 16); dafür ist die Jahreskorrektur
// da, und `prepayment.partial-month` weist darauf hin.
// Wie `overlapDays(Tag nach aAfter, aEnd, bStart, bEnd)` ohne den Umweg über einen Text für den Tag danach (#1084: die
// Tagesabdeckung der Zähler fragt das je Segment und Zeitraum). Nur für Tage in der Form JJJJ-MM-TT; sonst `null`, und
// der Aufrufer rechnet wie bisher.
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
export function overlapDaysAfter(aAfter: string, aEnd: string, bStart: string, bEnd: string): number | null {
  if (!ISO_DAY.test(aAfter) || !ISO_DAY.test(aEnd) || !ISO_DAY.test(bStart) || !ISO_DAY.test(bEnd)) return null
  const after = toUTC(aAfter)
  if (Number.isNaN(after)) return null
  const s = Math.max(after + MS_DAY, toUTC(bStart))
  const e = Math.min(toUTC(aEnd), toUTC(bEnd))
  if (e < s) return 0
  return Math.round((e - s) / MS_DAY) + 1
}

export function monthShare(t: { start: string, end: string | null }, month: string): { days: number, of: number } {
  // Wie `overlapDays(t.start, t.end, 'JJJJ-MM-01', 'JJJJ-MM-<letzter>')`, die Grenzen des Monats gemerkt (#651): Mietkonto,
  // Tilgung und Steuer fragen dieselben Monate zehntausendfach.
  const { from, to, of } = monthBounds(month)
  const s = Math.max(toUTC(t.start), from)
  const e = Math.min(t.end ? toUTC(t.end) : Infinity, to)
  return { days: e < s ? 0 : Math.round((e - s) / MS_DAY) + 1, of }
}
const MONTH_BOUNDS = new Map<string, { from: number, to: number, of: number }>()
function monthBounds(month: string): { from: number, to: number, of: number } {
  const hit = MONTH_BOUNDS.get(month)
  if (hit !== undefined) return hit
  const of = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  // Dieselben Texte wie zuvor zerlegt, damit auch ein krummer Monat dasselbe ergibt.
  const value = { from: toUTC(`${month}-01`), to: toUTC(`${month}-${String(of).padStart(2, '0')}`), of }
  if (MONTH_BOUNDS.size >= UTC_CACHE_MAX) MONTH_BOUNDS.clear()
  MONTH_BOUNDS.set(month, value)
  return value
}

// Staffelbetrag, der am Monatsersten gilt (für Kaltmiete oder Vorauszahlung).
// `schedule`: Array aus { from: 'YYYY-MM', monthlyCents }. firstMonth: 'YYYY-MM'.
//
// Die sortierte Staffel wird nur für eine **eingefrorene** Staffel gemerkt (#651): Der Bestand aus `readStock`
// ist tief eingefroren, kann sich also nicht mehr ändern. Eine offene Staffel (Formular, Tests) wird bei jedem
// Aufruf neu sortiert, sonst gälte nach einer Änderung die alte Rate (calc-gemerkt.test.ts).
const SORTED_SCHEDULES = new WeakMap<readonly MonthlySchedule[], readonly MonthlySchedule[]>()
const sortedSchedule = (schedule: readonly MonthlySchedule[]): readonly MonthlySchedule[] => {
  // Gemerkt ist nur eine eingefrorene Staffel (samt Einträgen); sie ändert sich nicht mehr, also zuerst nachsehen (#1084:
  // die Prüfung über alle Einträge vorweg kostete bei jedem Monat mehr als das Nachsehen).
  const hit = SORTED_SCHEDULES.get(schedule)
  if (hit) return hit
  const frozen = Object.isFrozen(schedule) && schedule.every((e) => Object.isFrozen(e))
  const sorted = schedule.slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  if (frozen) SORTED_SCHEDULES.set(schedule, sorted)
  return sorted
}

export function rateAtMonth(schedule: readonly MonthlySchedule[], firstMonth: string): number {
  let rate = 0
  for (const e of sortedSchedule(schedule)) {
    if (e.from <= firstMonth) rate = e.monthlyCents
  }
  return rate
}

// Die Staffelrate eines Monats nach der Monatsregel: 0 ohne Tag im Mietverhältnis, die Rate im vollen
// Monat, sonst tagesanteilig auf Cent gerundet. Wer zählt, ob ein Monat dazugehört, fragt
// `monthShare(…).days > 0`; wer rechnet, nimmt diese Funktion. Gerundet wird je Monat und
// Mietverhältnis (R-1). Beim Mieterwechsel im Monat ergeben die beiden Anteile deshalb nicht immer
// genau eine Rate: Meist passt es (100 € und 10/31 + 21/31 sind 32,26 € + 67,74 €), aber fallen beide
// Anteile genau auf einen halben Cent, runden beide auf, bei 150,01 € und 15/30 + 15/30 also je
// 75,01 €, zusammen 1 Cent mehr als die Rate. Mit gleicher Rate bei beiden Mietern kann so höchstens
// 1 Cent zu viel entstehen, bei verschiedenen Raten ist die Summe ohnehin keine Rate. Das ist gewollt
// und kein Fehler: Jeder Mieter schuldet seinen eigenen Anteil, einen gemeinsamen Restcent wie bei
// `distributeCents` gibt es zwischen zwei Mietverhältnissen nicht.
export function rateInMonth(schedule: readonly MonthlySchedule[], t: { start: string, end: string | null }, month: string): number {
  return rateInShare(schedule, monthShare(t, month), month)
}
// Dasselbe mit dem schon bestimmten Anteil des Monats (`baseSoll` fragt fünf Staffeln desselben Monats).
function rateInShare(schedule: readonly MonthlySchedule[], { days, of }: { days: number, of: number }, month: string): number {
  if (days === 0) return 0
  const rate = schedule.length === 0 ? 0 : rateAtMonth(schedule, month)
  if (days >= of) return rate
  return Math.sign(rate) * Math.round(Math.abs(rate) * days / of)
}

// Die Bestandteile des Monats-Solls (#312): Klasse A (Vorauszahlung, Heizvorauszahlung) und Klasse B (Kaltmiete,
// Pauschale, Stellplatz als eigener Posten, #829) der Tilgung nach § 366 BGB in server/src/rentAllocation.ts.
export type SollComponent = 'prepayment' | 'heatingPrepayment' | 'baseRent' | 'flatRate' | 'parkingRent'
export type MonthSoll = Record<SollComponent, number>

// Was ein Mietverhältnis in einem Monat schuldet, je Bestandteil nach der Monatsregel (`rateInMonth` je Staffel, im
// angebrochenen Monat nach Tagen, #311). **Eine Stelle für Mietkonto und Steuer** (#312 E3): `ledgerRows` in calc.ts
// rechnet das Soll seiner Monate hiermit, die Tilgung in rentAllocation.ts ebenso, damit beide nie zwei
// Staffelauslegungen haben. Hier und nicht in calc.ts, weil calc.ts die Tilgung importiert und rentAllocation.ts
// sonst calc.ts (ESM-Zyklus). Eine fehlende Staffel ist 0 (eine Heizstaffel fehlt meist). Die Staffel des Stellplatzes
// (#829) zählt nur beim eigenen Posten (`parking: 'separate'`): Ist er mit der Wohnung vermietet, steckt er in der
// Kaltmiete, und eine übrig gebliebene Staffel (Teilrumpf, Backup) zählte ihn doppelt.
export type SollTenancy = {
  start: string, end: string | null, baseRents?: readonly MonthlySchedule[], prepayments?: readonly MonthlySchedule[], flatRates?: readonly MonthlySchedule[],
  heatingPrepayments?: readonly MonthlySchedule[], parking?: 'included' | 'separate' | null, parkingRents?: readonly MonthlySchedule[],
  // Umsatzsteuer (#316, S1-5): die Behandlung je Monat, aufgelöst im Schnappschuss (`snapshotFor`). Fehlt sie, gibt es
  // keine Steuer, und alles rechnet wie vorher.
  vatMonths?: readonly MonthVat[],
}

// Die Behandlung eines Monats aus `vatMonths` (#316, S1-5). Die Liste beginnt mit der ersten Stufe der Steuerstaffel
// (davor gibt es keine, also keine Steuer: `null`) und reicht über den Zeitraum hinaus bis nach der letzten Änderung
// (Staffel, Art der Einheit, Status, Bestätigung); ein Monat danach hat die Behandlung des letzten Monats der Liste. So
// sieht die Tilgung, die über die Jahre läuft und bis zu `FUTURE_MONTHS` vorausbezahlt, für jeden Monat dieselbe
// Behandlung wie die Abrechnung des Zeitraums. Gemerkt je Liste.
const VAT_INDEX = new WeakMap<readonly MonthVat[], Map<string, MonthVat>>()
export function vatMonthOf(t: { vatMonths?: readonly MonthVat[] | undefined }, month: string): MonthVat | null {
  const list = t.vatMonths
  if (!list || list.length === 0) return null
  let index = VAT_INDEX.get(list)
  if (!index) {
    index = new Map(list.map((v) => [v.month, v]))
    VAT_INDEX.set(list, index)
  }
  const hit = index.get(month)
  if (hit) return hit
  const first = list[0]
  const last = list[list.length - 1]
  if (!first || !last || month < first.month) return null
  return month > last.month ? { ...last, month } : null
}

// Mit der Behandlung des Monats (`vat`, aus `vatTreatmentAt` in shared/vat.ts) ist das Ergebnis brutto, also bei `onTop:
// 'yes'` mit der Steuer darauf (#316); ohne sie wie bisher. Die Steuer darin liefert `monthSollWithVat`.
//
// Ohne `vat` gilt die Behandlung aus `t.vatMonths` (`vatMonthOf`): So rechnen Mietkonto, Tilgung, Abrechnungsreife und
// Steuer mit demselben Soll brutto (Spezifikation 5.4), ohne dass jeder Aufrufer die Steuer kennen muss. `null` heißt
// ausdrücklich ohne Steuer.
export function monthSoll(t: SollTenancy, month: string, vat?: MonthVat | null): MonthSoll {
  const v = vat === undefined ? vatMonthOf(t, month) : vat
  if (v) return monthSollWithVat(t, month, v).gross
  return baseSoll(t, month)
}
// Ein Bestandteil von `monthSoll`, ohne die übrigen vier zu rechnen (#1084: die Tilgung abgeschlossener Abrechnungen fragt
// je Monat nur die Vorauszahlung und die Heizvorauszahlung). Mit Umsatzsteuer über `monthSoll`, damit es dieselbe Zahl ist.
const SCHEDULE_OF: Record<SollComponent, 'prepayments' | 'heatingPrepayments' | 'baseRents' | 'flatRates' | 'parkingRents'> = {
  prepayment: 'prepayments', heatingPrepayment: 'heatingPrepayments', baseRent: 'baseRents', flatRate: 'flatRates', parkingRent: 'parkingRents',
}
export function monthSollOf(t: SollTenancy, month: string, component: SollComponent): number {
  if (vatMonthOf(t, month)) return monthSoll(t, month)[component]
  if (component === 'parkingRent' && t.parking !== 'separate') return 0
  const schedule = t[SCHEDULE_OF[component]]
  return Array.isArray(schedule) ? rateInShare(schedule, monthShare(t, month), month) : 0
}
function baseSoll(t: SollTenancy, month: string): MonthSoll {
  const share = monthShare(t, month)
  const rate = (schedule: readonly MonthlySchedule[] | undefined): number => (Array.isArray(schedule) ? rateInShare(schedule, share, month) : 0)
  return {
    prepayment: rate(t.prepayments),
    heatingPrepayment: rate(t.heatingPrepayments),
    baseRent: rate(t.baseRents),
    flatRate: rate(t.flatRates),
    parkingRent: t.parking === 'separate' ? rate(t.parkingRents) : 0,
  }
}

// Kaufmännisch gerundet, für Gutschriften spiegelbildlich (wie `rateInMonth`): −0,5 Cent wird −1 und nicht 0.
const roundCents = (x: number): number => Math.sign(x) * Math.round(Math.abs(x))

// Die Steuer auf eine Rate (#316, Spezifikation 5.4, Plan S1-3.1), in Cent. Steuerfrei: brutto = Rate, Steuer 0. Bei
// `onTop: 'yes'` (Vertrag „zuzüglich Umsatzsteuer“) kommt die Steuer hinzu: round(Rate × Satz / 100). Sonst steckt sie in
// der Rate und wird herausgerechnet: round(Rate × Satz / (100 + Satz)) (UStAE 10.1 Abs. 3 Satz 4; ohne Vereinbarung kommt
// keine Steuer hinzu, BGH XII ZR 29/24 Leitsatz 1, Plan E21). Der Satz kommt aus der Behandlung, nicht von hier. Bei
// einer Teiloption (`share` < 1, Stufe 2) trägt nur der steuerpflichtige Teil round(Rate × share) Steuer.
export function vatOfRate(rateCents: number, v: MonthVat): { grossCents: number; vatCents: number } {
  if (!v.taxable || v.rate === 0 || rateCents === 0) return { grossCents: rateCents, vatCents: 0 }
  const taxablePart = v.share >= 1 ? rateCents : roundCents(rateCents * v.share)
  if (v.onTop === 'yes') {
    const vatCents = roundCents((taxablePart * v.rate) / 100)
    return { grossCents: rateCents + vatCents, vatCents }
  }
  return { grossCents: rateCents, vatCents: roundCents((taxablePart * v.rate) / (100 + v.rate)) }
}

export type MonthSollVat = { gross: MonthSoll; vat: MonthSoll }

// Das Soll eines Monats je Bestandteil brutto und die Steuer darin (#316, 5.4). Zuerst die Rate nach der Monatsregel
// (`rateInMonth`, im angebrochenen Monat nach Tagen), dann die Steuer darauf, je Bestandteil gerundet. Ohne Behandlung
// (`null`) ist `gross` genau `monthSoll(t, month)` und jede Steuer 0. Alle fünf Bestandteile tragen dieselbe
// Behandlung: Nebenkosten teilen das Schicksal der Miete (Plan E15).
export function monthSollWithVat(t: SollTenancy, month: string, vat: MonthVat | null): MonthSollVat {
  const base = baseSoll(t, month)
  const gross = { ...base }
  const tax: MonthSoll = { prepayment: 0, heatingPrepayment: 0, baseRent: 0, flatRate: 0, parkingRent: 0 }
  if (vat) {
    for (const k of Object.keys(base) as SollComponent[]) {
      const r = vatOfRate(base[k], vat)
      gross[k] = r.grossCents
      tax[k] = r.vatCents
    }
  }
  return { gross, vat: tax }
}
