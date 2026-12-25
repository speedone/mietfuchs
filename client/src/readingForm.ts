// Die Ablesung auf der Zähler-Seite: Formular lesen und den Rumpf für POST /api/readings bauen.
// Eigene Datei, damit die Regeln ohne DOM prüfbar sind (#149).
import { parseQuantity } from './costForm'
import type { Problem } from './formProblems'
import { parseYearText } from './yearText'
import type { Meter, MeterType, Reading } from './types'
import { latestReading, readingQuestionLines } from '../../shared/readingQuestion.ts'
import { asksCalibration } from './meterForm'
import type { StaleFields } from './staleRecord'
import { isStandProblem, parseTariffs, tariffDay } from './tariffInput'
import { highOf, isTariffSwitch, singleStandHint, standKind, staysSum, switchAfter, tariffStart, tariffValue, withoutSwitch } from '../../shared/tariffs.ts'

// `newCalibratedUntil`: das Eichjahr des neuen Zählers beim Wechsel (Praxistest), als Text wie das Jahresfeld.
// `estimated` und `estimateReason` (#98): Der Stand ist geschätzt; die Begründung ist dann Pflicht und steht beim
// Verbrauch des Mieters.
// Zwei Tarife (#1023): `value` und `oldEndValue` sind dann die Stände HT, `lowValue` und `oldEndLowValue` die Stände NT.
// `newTwoTariffs`: Der neue Zähler hat zwei Tarife, der bisherige hatte einen.
export type ReadingForm = { date: string; value: string; replacement: boolean; oldEndValue: string; newCalibratedUntil: string; note: string; estimated: boolean; estimateReason: string; lowValue: string; oldEndLowValue: string; newTwoTariffs: boolean }

export const EMPTY_READING: ReadingForm = { date: '', value: '', replacement: false, oldEndValue: '', newCalibratedUntil: '', note: '', estimated: false, estimateReason: '', lowValue: '', oldEndLowValue: '', newTwoTariffs: false }

export type ReadingBody = {
  meterId: string
  date: string
  value: number
  replacement: true | undefined
  oldEndValue: number | null | undefined
  note: string | undefined
  newCalibratedUntil?: number
  lowValue?: number
  oldEndLowValue?: number
  newTwoTariffs?: true
  estimated?: true
  estimateReason?: string
}

// Ein leeres Feld ist kein Wert und nie 0 (#149). Vorher rechnete die Seite mit Number(''), und das
// ist 0: Ein leerer Endstand beim Zählerwechsel wurde zu 0 statt `null`, die Warnung „Endstand
// fehlt“ aus #83 entfiel, und ein falsches Segment verschob beim Verbrauchsschlüssel Geld zwischen
// Mietern. Deshalb: leerer Endstand heißt `null` (die Berechnung meldet es), leerer gewöhnlicher
// Stand ist eine Meldung. Gelesen wird wie jede Menge (#105): „1.234“ ist 1234 und nicht 1,234.
// Gemeldet werden alle Angaben auf einmal, je mit Feld (#346, Schritt 3): am Feld die kurze Fassung, in
// der Sammelmeldung der Satz.
//
// Eichjahr des neuen Zählers (Praxistest): Das Jahr am Zähler gilt für das heutige Gerät; nach dem Wechsel blieb
// sonst die Warnung des ausgebauten stehen. Gefragt nur beim Wechsel eines eichpflichtigen Zählers (`asksYear`, nie
// am Heizkostenverteiler); leer heißt „nicht bekannt“ und lässt das bisherige Jahr stehen, gesendet wird dann nichts.
// Geschätzt (#98): Ohne Haken geht nichts davon in den Rumpf, der Rumpf bleibt wie bisher.
export type ReadingField = 'date' | 'value' | 'oldEndValue' | 'newCalibratedUntil' | 'estimateReason' | 'lowValue' | 'oldEndLowValue'
// Welche Stände das Fenster zweimal fragt (HT und NT): der Stand dieses Tages und der Endstand des alten Zählers.
// `switched`: Die bearbeitete Ablesung ist die Umstellung auf zwei Tarife am selben Gerät; einen alten Endstand gibt es nicht.
// `isSum`: Die bearbeitete Ablesung kennt nur die Summe aus HT und NT; das Feld heißt so, und der Rumpf sagt es dazu.
// `laterLow`: die letzte Ablesung vor der Umstellung; NT ist freiwillig und rückt die Umstellung auf sie vor.
// `hint`: Vor der Umstellung oder dem Wechsel gibt es nur einen Wert, der Satz sagt welchen.
export type AskedTariffs = { value: boolean; oldEnd: boolean; switched?: true; isSum?: true; laterLow?: true; hint?: string }
export const ONE_TARIFF_ASKED: AskedTariffs = { value: false, oldEnd: false }
export const asksNewTwoTariffs = (meter: Pick<Meter, 'type' | 'twoTariffs'>): boolean => meter.type === 'strom' && meter.twoTariffs !== true
export function askedTariffs(form: Pick<ReadingForm, 'date' | 'replacement' | 'newTwoTariffs' | 'lowValue'>, meter: Pick<Meter, 'id' | 'type' | 'twoTariffs'>, readings: readonly Reading[], edited: Reading | null): AskedTariffs {
  const others = readings.filter((r) => r.meterId === meter.id && r.id !== edited?.id)
  const day = tariffDay(form.date)
  if (edited && isTariffSwitch(edited)) return { value: true, oldEnd: false, switched: true }
  if (meter.twoTariffs !== true) return { value: edited === null && form.replacement && form.newTwoTariffs && asksNewTwoTariffs(meter), oldEnd: false }
  const kind = standKind(meter, day, others)
  const hint = singleStandHint(kind)
  if (hint !== null) {
    if (edited !== null && edited.lowValue == null && kind.kind === 'highOnly' && switchAfter({ date: day }, others) !== null) return { value: form.lowValue.trim() !== '', oldEnd: false, laterLow: true }
    return { value: false, oldEnd: false, hint }
  }
  if (edited !== null && edited.lowValue == null && form.replacement === (edited.replacement === true) && (day === edited.date || staysSum(edited, day, others))) return { value: false, oldEnd: false, isSum: true }
  // Der Wechsel von einem Zähler mit einem Tarif: Sein Endstand hat nur einen Wert
  const isStart = edited !== null && tariffStart([...others, edited]) === edited
  return { value: true, oldEnd: form.replacement && !isStart }
}
// Die Rückfrage vergleicht mit dem, was nach dem Speichern gilt: Mit nachgetragenem NT ist die bisherige Umstellung eine
// gewöhnliche Ablesung mit HT und NT.
export function readingsForQuestion(readings: readonly Reading[], meterId: string, tariffs: AskedTariffs, date: string, editedId: string | undefined): readonly Reading[] {
  if (!tariffs.laterLow || !tariffs.value) return readings
  const from = switchAfter({ date }, readings.filter((r) => r.meterId === meterId && r.id !== editedId))
  return from === null ? readings : readings.map((r) => (r === from ? withoutSwitch(r) : r))
}

export function buildReadingBody(form: ReadingForm, meterId: string, asksYear = false, tariffs: AskedTariffs = ONE_TARIFF_ASKED): { problems: Problem<ReadingField>[] } | { body: ReadingBody } {
  const problems: Problem<ReadingField>[] = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) problems.push({ field: 'date', short: 'Datum fehlt', text: 'Bitte das Datum der Ablesung angeben.' })
  const both = tariffs.value ? parseTariffs(form.value, form.lowValue) : null
  const value = tariffs.value ? (both !== null && !isStandProblem(both) ? both.value : null) : form.value.trim() ? parseQuantity(form.value) : null
  if (tariffs.value) {
    if (both === null) problems.push({ field: 'value', short: 'Stand HT fehlt', text: 'Bitte tragen Sie beide Zählerstände ein, HT und NT.' }, { field: 'lowValue', short: 'Stand NT fehlt', text: 'Bitte tragen Sie auch den Stand NT ein.' })
    else if (isStandProblem(both)) problems.push({ field: both.tariff === 'low' ? 'lowValue' : 'value', short: both.short, text: both.text })
  } else if (!form.value.trim()) problems.push({ field: 'value', short: 'Zählerstand fehlt', text: 'Bitte den Zählerstand eintragen.' })
  else if (value === null || value < 0) problems.push({ field: 'value', short: 'Keine Zahl', text: 'Den Zählerstand bitte als Zahl angeben, z. B. 1.234,5.' })
  let oldEndValue: number | null | undefined
  let oldEndLowValue: number | undefined
  if (tariffs.switched) {
    // Der Stand HT endet und beginnt mit demselben Wert, auch wenn er hier berichtigt wird
    if (both !== null && !isStandProblem(both)) oldEndValue = highOf(both.value, both.lowValue ?? 0)
  } else if (form.replacement && tariffs.oldEnd) {
    const end = parseTariffs(form.oldEndValue, form.oldEndLowValue)
    if (isStandProblem(end)) problems.push({ field: end.tariff === 'low' ? 'oldEndLowValue' : 'oldEndValue', short: end.short, text: `Endstand alter Zähler: ${end.text}` })
    else {
      oldEndValue = end?.value ?? null
      oldEndLowValue = end?.lowValue
    }
  } else if (form.replacement) {
    if (!form.oldEndValue.trim()) oldEndValue = null
    else {
      oldEndValue = parseQuantity(form.oldEndValue)
      if (oldEndValue === null || oldEndValue < 0) {
        problems.push({ field: 'oldEndValue', short: 'Keine Zahl', text: 'Den Endstand des alten Zählers bitte als Zahl angeben oder leer lassen, wenn er fehlt.' })
      }
    }
  }
  const year = form.replacement && asksYear ? parseYearText(form.newCalibratedUntil) : null
  if (year?.kind === 'invalid') {
    problems.push({ field: 'newCalibratedUntil', short: year.short, text: `Eichjahr des neuen Zählers: ${year.text} Oder lassen Sie das Feld leer, wenn Sie es nicht kennen.` })
  }
  const reason = form.estimateReason.trim()
  if (form.estimated && reason === '') {
    problems.push({ field: 'estimateReason', short: 'Begründung fehlt', text: 'Bitte begründen Sie die Schätzung, etwa „Zähler defekt“ oder „Wohnung bei der Ablesung nicht zugänglich“. Die Begründung steht beim Verbrauch des Mieters.' })
  }
  if (problems.length > 0 || value === null) return { problems }
  return {
    body: {
      meterId,
      date: form.date,
      value,
      replacement: form.replacement || undefined,
      oldEndValue,
      note: form.note.trim() || undefined,
      ...(both !== null && !isStandProblem(both) ? { lowValue: both.lowValue } : {}),
      ...(oldEndLowValue !== undefined ? { oldEndLowValue } : {}),
      ...(tariffs.value && form.replacement && form.newTwoTariffs ? { newTwoTariffs: true as const } : {}),
      ...(year?.kind === 'year' ? { newCalibratedUntil: year.year } : {}),
      ...(form.estimated ? { estimated: true as const, estimateReason: reason } : {}),
    },
  }
}

// Das Datum einer neuen Ablesung ist nur dann mit heute vorbelegt, wenn heute im gewählten Abrechnungszeitraum liegt;
// sonst bleibt das Pflichtfeld leer und erzwingt die Eingabe. Grund (Durchsicht): Wer im Januar die Jahresablesung des
// abgelaufenen Zeitraums nachträgt und das vorbelegte Datum übersieht, verschiebt still Geld zwischen den Mietern
// (15.01. statt 31.12.: 979,87 € und 1.020,13 € statt je 1.000,00 € bei 2.000 € Wasser nach Zähler). Vorbelegt gilt
// nicht als geändert: Das Fenster merkt sich den Stand vor der ersten Eingabe (kein `changedFrom`).
export const newReadingForm = (today: string, period: { from: string; to: string }): ReadingForm =>
  ({ ...EMPTY_READING, date: period.from <= today && today <= period.to ? today : '' })

// Der Hinweis am Feld, solange das vorbelegte Datum unberührt ist.
export const PREFILLED_DATE_HINT = 'Vorbelegt ist das heutige Datum. Für die Ablesung zum Ende des Zeitraums tragen Sie den Ablesetag ein.'

// Die jüngste Ablesung einer Liste; am selben Tag die letzte der Liste, wie die Berechnung nach dem Sortieren die
// spätere als Vorgänger des nächsten Segments nimmt. Eine Stelle für den Anhalt unter dem Feld und die Rückfrage.
export { latestReading }

// Ein Stand als Text fürs Feld: deutsches Komma, ohne Tausenderpunkt, keine Stelle geht verloren.
const quantityText = (n: number): string => n.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 20 })

// Bearbeiten: das Formular aus der gespeicherten Ablesung. Das Eichjahr des neuen Zählers gehört nicht dazu (es steht
// am Zähler und geht nur beim Anlegen des Wechsels mit).
export function readingToForm(r: Reading): ReadingForm {
  return {
    date: r.date,
    value: quantityText(tariffValue(r, 'high') ?? r.value),
    lowValue: r.lowValue == null ? '' : quantityText(r.lowValue),
    oldEndLowValue: r.oldEndLowValue == null ? '' : quantityText(r.oldEndLowValue),
    newTwoTariffs: false,
    replacement: r.replacement === true,
    oldEndValue: r.oldEndValue == null ? '' : quantityText(r.oldEndLowValue == null ? r.oldEndValue : highOf(r.oldEndValue, r.oldEndLowValue)),
    newCalibratedUntil: '',
    note: r.note ?? '',
    estimated: r.estimated === true,
    estimateReason: r.estimateReason ?? '',
  }
}

// Was die Meldung „inzwischen an anderer Stelle geändert“ beim Namen nennt (staleRecord.ts), in der Reihenfolge des
// Formulars; der Stand mit dem Wert von jetzt, weil an ihm der Verbrauch und damit die Abrechnung hängt.
export const READING_STALE_FIELDS: StaleFields = {
  date: 'Datum',
  value: { label: 'Zählerstand', now: (v) => (typeof v === 'number' ? quantityText(v) : null) },
  lowValue: { label: 'Zählerstand NT', now: (v) => (typeof v === 'number' ? quantityText(v) : null) },
  replacement: 'Zählerwechsel',
  oldEndValue: 'Endstand alter Zähler',
  oldEndLowValue: 'Endstand NT alter Zähler',
  estimated: 'Schätzung',
  estimateReason: 'Begründung der Schätzung',
  note: 'Hinweis',
}

// Der Rumpf für PUT /api/readings/:id. Der Server lässt stehen, was im Rumpf fehlt; was abgewählt oder geleert ist,
// geht deshalb ausdrücklich hinaus, als `null` (der Server liest es als „keine Angabe“; ein `replacement: false`
// speicherte er als `false`, wo eine frisch angelegte Ablesung den Schlüssel gar nicht hat). Nie dabei: der Zähler (eine Ablesung wechselt ihn hier nicht) und
// `newCalibratedUntil` (im PUT eine 400).
export type ReadingUpdate = {
  date: string
  value: number
  replacement: true | null
  oldEndValue: number | null
  note: string | null
  lowValue?: number
  oldEndLowValue?: number | null
  valueIsSum?: true
  estimated: boolean
  estimateReason?: string
}
export function buildReadingUpdate(form: ReadingForm, tariffs: AskedTariffs = ONE_TARIFF_ASKED): { problems: Problem<ReadingField>[] } | { body: ReadingUpdate } {
  const built = buildReadingBody(form, '', false, tariffs)
  if ('problems' in built) return built
  const b = built.body
  return {
    body: {
      date: b.date,
      value: b.value,
      replacement: form.replacement ? true : null,
      oldEndValue: form.replacement ? b.oldEndValue ?? null : null,
      note: b.note ?? null,
      ...(b.lowValue !== undefined ? { lowValue: b.lowValue } : {}),
      ...(tariffs.isSum ? { valueIsSum: true as const } : {}),
      ...(tariffs.oldEnd ? { oldEndLowValue: b.oldEndLowValue ?? null } : {}),
      estimated: form.estimated,
      ...(b.estimateReason !== undefined ? { estimateReason: b.estimateReason } : {}),
    },
  }
}

// Rückfrage vor dem Speichern (Anlegen und Bearbeiten), kein Verbot: Der Vermieter darf speichern. Gefragt wird bei
// einem Datum nach heute und wenn das Segment zur Ablesung unmittelbar davor oder danach negativ wäre. **Verglichen wird
// so, wie die Berechnung die Segmente bildet** (`meterSegments` in server/src/calc.ts): Ist die spätere der beiden
// Ablesungen ein Zählerwechsel, zählt ihr Endstand des alten Zählers gegen den Stand davor (ohne Endstand entsteht kein
// Segment, also keine Frage), sonst Stand gegen Stand. Verglichen wird nur mit Ablesungen desselben Zählers an anderen
// Tagen; beim Bearbeiten zählt die Ablesung selbst nicht. Ein Heizkostenverteiler wird nicht getauscht, er setzt am
// Stichtag auf null: Der Rat nennt dort das Formular des Stichtagswerts (Beschriftungen wörtlich wie in
// CutoffReadingForm.tsx) statt des Hakens „Zählerwechsel“.
export type ReadingQuestion = { title: string; message: string; confirmLabel: string }
export function readingQuestion(
  candidate: { meterId: string; date: string; value: number; replacement: boolean; oldEndValue?: number | null; lowValue?: number | null; oldEndLowValue?: number | null },
  readings: readonly Reading[],
  // `elsewhere` (#761): gefragt außerhalb der Seite Zähler (Mieterwechsel); der Rat nennt dann die Seite, auf der Haken und
  // Stichtagswert stehen, statt eines Bedienelements, das es im Fenster nicht gibt.
  opts: { today: string; unit?: string; editingId?: string; meterType?: MeterType; elsewhere?: boolean },
): ReadingQuestion | null {
  // Die Sätze stehen in shared/readingQuestion.ts, weil das Einlesen aus einer Tabelle (#695) dieselben stellt.
  const lines = readingQuestionLines(candidate, readings, opts)
  if (lines.length === 0) return null
  const editing = opts.editingId !== undefined
  return { title: editing ? 'Ablesung trotzdem speichern?' : 'Ablesung trotzdem anlegen?', message: lines.join(' '), confirmLabel: editing ? 'Trotzdem speichern' : 'Trotzdem anlegen' }
}

// Das Eichjahr des neuen Geräts fragt das Fenster nach derselben Regel wie das Zählerformular (nie am
// Heizkostenverteiler).
export const asksReplacementCalibration = (meter: Pick<Meter, 'type'>): boolean => asksCalibration(meter)

// Was mit dem bisherigen Jahr geschieht: Es bleibt, wenn das Feld leer ist, und gilt dann weiter als das des Zählers.
export function replacementCalibrationHint(meter: Pick<Meter, 'calibratedUntil'>): string {
  return meter.calibratedUntil == null
    ? 'Leer lassen, wenn Sie es nicht kennen.'
    : `Bisher eingetragen: geeicht bis Ende ${meter.calibratedUntil}, das Jahr des ausgebauten Zählers. Leer gelassen bleibt es stehen.`
}

// Die Hilfe am Haken „geschätzt“ (#98): wann geschätzt werden darf, und dass sich keine Zahl ändert.
export const ESTIMATE_HELP = 'Haken Sie das an, wenn der Stand nicht abgelesen, sondern geschätzt ist, etwa weil der Zähler defekt oder die Wohnung nicht zugänglich war. Mietfuchs rechnet mit dem Stand wie mit einem abgelesenen und nennt die Schätzung mit Ihrer Begründung beim Verbrauch des Mieters. Bei Wärme und Warmwasser darf nur bei Geräteausfall oder aus anderen zwingenden Gründen geschätzt werden (§ 9a HeizkostenV).'
