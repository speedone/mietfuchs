// Stromzähler mit zwei Tarifen (#1023): zwei Zählwerke in einem Gerät, HT (Hochtarif) und NT (Niedertarif).
//
// **Gespeichert ist die Summe** (`value`, `oldEndValue`), dazu der Teil NT (`lowValue`, `oldEndLowValue`); HT ist der
// Rest. Deshalb rechnen Verteilung, Schnappschuss und eingefrorene Stände unverändert mit `value`, und eine Ablesung mit
// einem Tarif sieht aus wie immer. HT und NT gibt es nur zum Anzeigen und Nachprüfen.
//
// Die Regel, wann beide Stände Pflicht sind, steht hier, weil Formular, Einlesen und Server dieselbe Antwort geben müssen.
import { keepOrder, latestOf, orderReadings } from './readingOrder.ts'
import { germanDate } from './law/register.ts'
import type { Meter, Reading } from './types.ts'

export const TARIFFS = ['high', 'low'] as const
export type Tariff = (typeof TARIFFS)[number]
export const TARIFF_LABELS: Record<Tariff, string> = { high: 'HT', low: 'NT' }

// Gleitkommarest wegnehmen: 0,1 + 0,2 soll 0,3 heißen. Sechs Stellen hat kein Zählwerk.
const clean = (n: number): number => Math.round(n * 1e6) / 1e6

export const tariffSum = (high: number, low: number): number => clean(high + low)
export const highOf = (sum: number, low: number): number => clean(sum - low)

type Stand = Pick<Reading, 'date' | 'value'> & Partial<Pick<Reading, 'lowValue' | 'oldEndValue' | 'oldEndLowValue' | 'replacement'>>

/** Der Stand eines Tarifs; null, wenn die Ablesung nur die Summe kennt. */
export const tariffValue = (r: { value: number; lowValue?: number | null }, tariff: Tariff): number | null =>
  r.lowValue == null ? null : tariff === 'low' ? r.lowValue : highOf(r.value, r.lowValue)

/** Beide Stände einer Ablesung; null, wenn sie nur die Summe kennt. */
export const tariffNumbers = (r: { value: number; lowValue?: number | null | undefined }): { high: number; low: number } | null =>
  r.lowValue == null ? null : { high: highOf(r.value, r.lowValue), low: r.lowValue }

/** Ebenso der Endstand des alten Geräts beim Zählerwechsel. */
export const tariffOldEnd = (r: { oldEndValue?: number | null; oldEndLowValue?: number | null }, tariff: Tariff): number | null =>
  r.oldEndValue == null ? null : tariffValue({ value: r.oldEndValue, lowValue: r.oldEndLowValue }, tariff)

/**
 * Die Ablesungen eines Tarifs, als wäre er ein eigener Zähler. Ohne die Ablesungen, die nur die Summe kennen. **In der
 * Reihenfolge der Summe** (shared/readingOrder.ts, #1361): Mehrere Zählerwechsel eines Tages ordnet die Summe einmal, HT und
 * NT folgen ihr und gehen so in ihr auf.
 */
export function tariffReadings<R extends Stand>(readings: readonly R[], tariff: Tariff): R[] {
  return keepOrder(orderReadings(readings).flatMap((r) => {
    const value = tariffValue(r, tariff)
    return value === null ? [] : [{ ...r, value, oldEndValue: tariffOldEnd(r, tariff) ?? undefined }]
  }))
}

/**
 * Der Übergang von einem auf zwei Stände: die Umstellung am selben Gerät oder der Wechsel von einem Zähler mit einem Tarif.
 * Davor steht je Ablesung ein Wert (nur HT oder der Stand des alten Zählers), ab ihm HT und NT. Es gibt höchstens einen:
 * `tariffProblem` lässt davor keinen Stand NT zu. **Stände mit einem Wert an einem Zähler ohne Übergang sind Summen aus HT und
 * NT** (beim Umstellen so angegeben); deshalb darf der Übergang nicht verschwinden, solange es Stände mit NT gibt.
 */
export function tariffStart<R extends Stand>(readings: readonly R[]): R | null {
  const starts = readings.filter((r) => {
    if (r.replacement !== true || r.lowValue == null || r.oldEndLowValue != null) return false
    if (r.oldEndValue != null) return true
    const before = latestOf(readings.filter((o) => o.date < r.date))
    return before !== null && before.lowValue == null
  })
  return starts.reduce<R | null>((a, r) => (a === null || r.date < a.date ? r : a), null)
}

/**
 * Was ein neuer Stand dieses Tages ist (`others`: die übrigen Ablesungen des Zählers). `one`: ein Tarif. `both`: HT und NT.
 * `highOnly` und `oldMeter`: Er liegt vor der Umstellung oder vor dem Wechsel am Tag `on`, dann gibt es nur einen Wert.
 */
export type StandKind = { kind: 'one' | 'both' } | { kind: 'highOnly' | 'oldMeter'; on: string }
export function standKind(meter: Pick<Meter, 'twoTariffs'>, date: string, others: readonly Stand[]): StandKind {
  if (meter.twoTariffs !== true) return { kind: 'one' }
  const start = tariffStart(others)
  if (start === null || date >= start.date) return { kind: 'both' }
  return { kind: isTariffSwitch(start) ? 'highOnly' : 'oldMeter', on: start.date }
}
export const needsBothTariffs = (meter: Pick<Meter, 'twoTariffs'>, date: string, others: readonly Stand[]): boolean => standKind(meter, date, others).kind === 'both'

/** Was in das eine Feld gehört, als Satz für Formular und Meldung; null bei einem Tarif und bei zwei Ständen. */
export function singleStandHint(kind: StandKind): string | null {
  if (kind.kind === 'highOnly') return `Tragen Sie nur den Stand HT ein: Der Tag liegt vor der Umstellung auf zwei Tarife am ${germanDate(kind.on)}, bis dahin zählt nur HT.`
  if (kind.kind === 'oldMeter') return `An diesem Tag hing noch der alte Zähler, gewechselt wurde er am ${germanDate(kind.on)}. Tragen Sie seinen Stand ein wie bei seinen übrigen Ablesungen.`
  return null
}

export const BOTH_NEEDED = 'Der Zähler hat zwei Tarife. Geben Sie beide Stände an, HT und NT.'
export const ONE_TARIFF = 'Der Zähler hat nur einen Tarif, ein zweiter Stand (NT) gehört nicht dazu. Zeigt der Zähler zwei Stände, stellen Sie ihn auf der Seite „Zähler“ auf zwei Tarife um.'
export const OLD_END_BOTH_NEEDED = 'Der alte Zähler hatte zwei Tarife. Geben Sie auch beim Endstand beide Stände an, HT und NT, oder lassen Sie beide leer.'
const START_STAYS = 'Mit dieser Ablesung beginnen die Stände HT und NT; davor gibt es je Ablesung nur einen Stand. Ohne den Zählerwechsel zählte der ganze Stand NT als Verbrauch. Lassen Sie den Haken stehen.'
const START_MOVED_PAST = 'Mit dieser Ablesung beginnen die Stände HT und NT; vor dem neuen Tag gibt es aber schon Stände mit NT. Lassen Sie das Datum vor diesen Ständen.'
const OLD_END_ONE = 'Vor dieser Ablesung gibt es je Tag nur einen Stand. Geben Sie auch beim Endstand des alten Zählers nur einen an.'

type TariffOptions = {
  // Der Zähler bekommt im selben Vorgang zwei Tarife, mit dieser Ablesung als Übergang
  switching?: boolean
  // Beim Ändern die gespeicherte Ablesung desselben Zählers
  before?: Stand | null
  // Ausdrücklich gesagt: `value` ist die Summe aus HT und NT (nur beim Berichtigen einer Summe)
  isSum?: boolean
}
/**
 * Darf ein Stand mit einem Wert beim Berichtigen eine Summe aus HT und NT bleiben? Nicht, wenn es einen Übergang gibt (dann ist er
 * nur HT oder der Stand des alten Zählers) oder wenn er hinter einen Zählerwechsel rückt, dessen Gerät beide Stände zeigt.
 */
export const staysSum = (before: Pick<Reading, 'date'>, date: string, others: readonly Stand[]): boolean =>
  tariffStart(others) === null && !others.some((o) => o.replacement === true && o.date > before.date && o.date <= date)

/** Warum die Stände nicht zum Zähler passen, als Satz; null, wenn alles stimmt. Jeder Weg zu einer Ablesung fragt hier. */
export function tariffProblem(meter: Pick<Meter, 'twoTariffs'>, r: Stand, others: readonly Stand[], { switching = false, before = null, isSum = false }: TariffOptions = {}): string | null {
  if (meter.twoTariffs !== true && (r.lowValue != null || r.oldEndLowValue != null)) return ONE_TARIFF
  if (meter.twoTariffs !== true) return null
  const kind = standKind(meter, r.date, others)
  const single = singleStandHint(kind)
  if (single !== null) {
    return r.lowValue == null && r.oldEndLowValue == null ? null
      : `${single}${kind.kind === 'highOnly' ? ' Kennen Sie auch den Stand NT, tragen Sie ihn danach nach: Öffnen Sie die letzte Ablesung vor der Umstellung mit „Bearbeiten“.' : ''}`
  }
  const isStart = switching || (before !== null && tariffStart([...others, before]) === before)
  const singlesBefore = others.some((o) => o.date < r.date && o.lowValue == null)
  if (r.lowValue == null) {
    // Eine Summe bleibt eine Summe, wenn nur der Hinweis dazu sich ändert oder das Feld ausdrücklich danach fragte
    const kept = before !== null && !isStart && before.lowValue == null && r.replacement === before.replacement && (r.oldEndValue ?? null) === (before.oldEndValue ?? null)
    if (!kept || !((isSum && staysSum(before, r.date, others)) || (r.value === before.value && r.date === before.date))) return BOTH_NEEDED
    return null
  }
  if (r.lowValue < 0 || r.lowValue > r.value) return 'Der Stand NT ist größer als die Summe aus HT und NT. Bitte prüfen Sie beide Stände.'
  if (r.oldEndLowValue != null && (r.oldEndValue == null || r.oldEndLowValue < 0 || r.oldEndLowValue > r.oldEndValue)) return 'Der Endstand NT des alten Zählers passt nicht zur Summe aus HT und NT. Bitte prüfen Sie beide Stände.'
  if (isStart) {
    if (singlesBefore && r.replacement !== true) return START_STAYS
    if (singlesBefore && r.oldEndLowValue != null) return OLD_END_ONE
    const oneEnd = r.replacement === true && r.oldEndValue != null && r.oldEndLowValue == null
    return (singlesBefore || oneEnd) && others.some((o) => o.date < r.date && o.lowValue != null) ? START_MOVED_PAST : null
  }
  if (r.replacement === true && r.oldEndValue != null && r.oldEndLowValue == null) return OLD_END_BOTH_NEEDED
  return null
}

/**
 * Darf diese Ablesung weg? Der Übergang nicht, solange es davor Stände mit einem Wert und danach Stände mit NT gibt: Sonst
 * zählte der ganze Stand NT als Verbrauch. `toOneTariff`: Danach gibt es keinen Stand NT mehr; der Zähler hat dann wieder
 * einen Tarif, sonst gälten die übrigen Stände als Summen.
 */
export function tariffRemoval(r: Stand, others: readonly Stand[]): { problem: string } | { toOneTariff: boolean } {
  if (tariffStart([...others, r]) !== r || !others.some((o) => o.date < r.date && o.lowValue == null)) return { toOneTariff: false }
  const later = others.filter((o) => o.lowValue != null).map((o) => o.date).sort()
  if (later.length === 0) return { toOneTariff: true }
  const days = later.slice(0, 3).map(germanDate).join(', ') + (later.length > 3 ? ' und weitere' : '')
  return { problem: `Mit der Ablesung vom ${germanDate(r.date)} beginnen die Stände HT und NT; ohne sie zählte der ganze Stand NT als Verbrauch. Ist ein Stand falsch, berichtigen Sie ihn mit „Bearbeiten“. Soll sie ganz weg, notieren und löschen Sie zuerst die späteren Stände mit NT (${days}); der Zähler hat danach wieder einen Tarif.` }
}

/**
 * NT nachtragen: Bekommt die letzte Ablesung vor der Umstellung ihren Stand NT, rückt die Umstellung auf sie vor. Ergibt die
 * bisherige Umstellung, wenn `r` diese Ablesung ist; sonst null.
 */
export function switchAfter<R extends Stand>(r: Pick<Reading, 'date'>, others: readonly R[]): R | null {
  const start = tariffStart(others)
  if (start === null || !isTariffSwitch(start) || r.date >= start.date) return null
  return others.some((o) => o.date >= r.date && o.date < start.date) ? null : start
}
/** Die bisherige Umstellung als gewöhnliche Ablesung mit HT und NT. */
export function withoutSwitch<R extends Stand & { note?: string }>(r: R): R {
  const { oldEndValue: _end, replacement: _replacement, note, ...rest } = r
  const own = note?.replace(HIGH_ONLY_NOTE, '').replace(/;\s*$/, '').trim()
  return { ...rest, ...(own ? { note: own } : {}) } as R
}

/**
 * Stände nach dem Wechsel auf ein Gerät mit zwei Tarifen, die nur einen Wert kennen: Ob sie HT oder die Summe sind, weiß niemand,
 * als Summe gezählt fehlte still der Verbrauch in NT. Ihre Tage, aufsteigend; leer, wenn `r` kein solcher Wechsel ist.
 */
export function singleStandsAfter(r: Stand, others: readonly Pick<Reading, 'date' | 'lowValue'>[]): string[] {
  if (r.replacement !== true || r.lowValue == null) return []
  return others.filter((o) => o.date > r.date && o.lowValue == null).map((o) => o.date).sort()
}
export const singleStandsText = (days: readonly string[]): string => {
  const [one] = days
  const list = days.slice(0, 3).map(germanDate).join(', ') + (days.length > 3 ? ' und weitere' : '')
  return `Nach diesem Tag gibt es schon ${days.length === 1 && one !== undefined ? 'einen Stand' : 'Stände'} ohne NT (${list}). Der neue Zähler hat zwei Tarife, dort fehlt also der Stand NT. Notieren und löschen Sie ${days.length === 1 ? 'diesen Stand' : 'diese Stände'} zuerst, erfassen Sie dann den Zählerwechsel und tragen Sie ${days.length === 1 ? 'ihn' : 'sie'} danach mit HT und NT neu ein.`
}

// Umstellen, wenn bisher nur HT abgelesen war: Bis zum letzten alten Stand zählt HT wie bisher, ab ihm die Summe. Dafür
// steht an diesem Tag ein Zählerwechsel; zählte NT einfach mit, wäre sein ganzer Stand auf einmal Verbrauch.
export const HIGH_ONLY_NOTE = 'Bis hier war nur HT abgelesen, ab hier HT und NT.'
/**
 * Umgestellt statt getauscht: Das Gerät blieb, sein Stand HT läuft weiter, nur NT kommt dazu (`withLowFrom`). Daran ist die
 * Umstellung zu erkennen; ein neues Gerät beginnt nicht beim Endstand des alten. Gerechnet wird wie beim Zählerwechsel.
 */
export const isTariffSwitch = (r: { value: number; replacement?: boolean; lowValue?: number | null; oldEndValue?: number | null; oldEndLowValue?: number | null }): boolean =>
  r.replacement === true && r.lowValue != null && r.oldEndValue != null && r.oldEndLowValue == null && highOf(r.value, r.lowValue) === clean(r.oldEndValue)
export const TARIFF_SWITCH_LABEL = 'Umstellung auf zwei Tarife'
export function withLowFrom<R extends Stand & { note?: string }>(last: R, low: number): R {
  return {
    ...last, value: tariffSum(last.value, low), lowValue: low,
    ...(last.replacement === true ? {} : { replacement: true, oldEndValue: last.value }),
    note: [last.note?.replace(/[\s;.]+$/, '') ?? '', HIGH_ONLY_NOTE].filter((t) => t !== '').join('; '),
  }
}

export const SWITCH_NEEDS_REPLACEMENT = 'Zu diesem Zähler gibt es schon Stände. Wurde er gegen einen Zähler mit zwei Tarifen getauscht, erfassen Sie eine Ablesung mit den Haken „Zählerwechsel“ und „Der neue Zähler hat zwei Tarife“. Ist es derselbe Zähler, wählen Sie im Formular des Zählers aus, ob die bisherigen Stände die Summe aus HT und NT sind oder nur HT.'
export const BACK_TO_ONE_TARIFF = 'Zu diesem Zähler gibt es Ablesungen mit HT und NT. Er bleibt deshalb ein Stromzähler mit zwei Tarifen. Wurde er gegen einen Zähler mit einem Tarif getauscht, legen Sie den neuen als eigenen Zähler an.'
