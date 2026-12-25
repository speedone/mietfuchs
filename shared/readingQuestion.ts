// Die Rückfrage zu einer Ablesung (#663), als Sätze: Datum nach heute, oder das Segment zur Ablesung unmittelbar davor
// oder danach wäre negativ. Kein Verbot, der Vermieter darf speichern. In shared/, seit das Einlesen aus einer Tabelle
// (#695) auf dem Server dieselbe Frage je Zeile stellt wie das Fenster der Ablesung (client/src/readingForm.ts).
//
// **Verglichen wird so, wie die Berechnung die Segmente bildet** (`meterSegments` in server/src/calc.ts): Ist die
// spätere der beiden Ablesungen ein Zählerwechsel, zählt ihr Endstand des alten Zählers gegen den Stand davor (ohne
// Endstand entsteht kein Segment, also keine Frage), sonst Stand gegen Stand. Verglichen wird nur mit Ablesungen
// desselben Zählers an anderen Tagen; beim Bearbeiten zählt die Ablesung selbst nicht. Ein Heizkostenverteiler wird
// nicht getauscht, er setzt am Stichtag auf null: Der Rat nennt dort das Formular des Stichtagswerts (Beschriftungen
// wörtlich wie in CutoffReadingForm.tsx) statt des Hakens „Zählerwechsel“.
import { latestOf, orderReadings } from './readingOrder.ts'
import { germanDate } from './law/register.ts'
import { isTariffSwitch, TARIFF_LABELS, TARIFFS, tariffOldEnd, tariffValue } from './tariffs.ts'
import type { MeterType, Reading } from './types.ts'

// Die jüngste Ablesung eines Zählers; am selben Tag die letzte in der Reihenfolge, in der gerechnet wird (shared/readingOrder.ts):
// die später gespeicherte, bei mehreren Zählerwechseln des Tages der letzte der Folge (#1361). Eine Stelle für den Anhalt unter dem Feld und die Rückfrage.
export const latestReading = <R extends Pick<Reading, 'date' | 'value'> & Partial<Pick<Reading, 'meterId' | 'replacement' | 'oldEndValue'>>>(readings: readonly R[]): R | null => latestOf(readings)

// Ist eine Ablesung ein Stichtagswert (Rücksetzen auf 0 mit dem Wert davor)?
export const isCutoffReading = (type: MeterType, r: { replacement?: boolean; value: number }): boolean => type === 'hkv' && r.replacement === true && r.value === 0

export type ReadingCandidate = { meterId: string; date: string; value: number; replacement: boolean; oldEndValue?: number | null; lowValue?: number | null; oldEndLowValue?: number | null }
// Was die Frage von den vorhandenen Ablesungen braucht; `id` nur, um beim Bearbeiten die Ablesung selbst auszunehmen.
export type ReadingNeighbor = Pick<Reading, 'meterId' | 'date' | 'value' | 'replacement' | 'oldEndValue' | 'lowValue' | 'oldEndLowValue'> & { id?: string }

// `tableImport`: Die Zeile kommt aus einer Tabelle; dort gibt es keinen Haken „Zählerwechsel“ und kein Formular des
// Stichtagswerts, der Rat nennt deshalb den Weg über die Seite Zähler. `elsewhere` (#761): gefragt außerhalb der Seite
// Zähler (Mieterwechsel); der Rat nennt dann die Seite, auf der Haken und Stichtagswert stehen, und dass das Feld hier
// leer bleibt.
type QuestionOptions = { today: string; unit?: string; editingId?: string; meterType?: MeterType; tableImport?: boolean; elsewhere?: boolean }
export const readingQuestionLines = (candidate: ReadingCandidate, readings: readonly ReadingNeighbor[], opts: QuestionOptions): string[] =>
  [...readingQuestions(candidate, readings, opts).map((q) => q.text), ...sumAsTariff(candidate, readings, opts)]

// #1023: Viele Zähler zeigen neben beiden Tarifen die Summe (Kennzahl 1.8.0). Als HT oder NT eingetragen, zählte der andere
// Tarif doppelt. Auffällig ist ein Stand ab der vorigen Summe und nicht weit darüber, der nach Abzug des anderen Tarifs zum
// vorigen Stand passt und dessen Anstieg der andere Tarif erklären kann; ein junger Zähler mit normalem Verbrauch fällt so nicht auf.
// Nur eine Frage an Menschen: Die Schnittstelle lehnte sonst einen richtigen Stand ab, den niemand bestätigen kann.
const NEAR_SUM = 1.5
function sumAsTariff(candidate: ReadingCandidate, readings: readonly ReadingNeighbor[], opts: QuestionOptions): string[] {
  if (candidate.replacement || candidate.lowValue == null) return []
  const previous = orderReadings(readings.filter((r) => r.meterId === candidate.meterId && (opts.editingId === undefined || r.id !== opts.editingId))).filter((r) => r.date < candidate.date).at(-1)
  if (!previous || !(previous.value > 0)) return []
  const text = (n: number) => `${n.toLocaleString('de-DE', { maximumFractionDigits: 20 })}${opts.unit ? ` ${opts.unit}` : ''}`
  return TARIFFS.flatMap((tariff) => {
    const own = tariffValue(candidate, tariff) ?? 0
    const other = tariffValue(candidate, tariff === 'high' ? 'low' : 'high') ?? 0
    const before = tariffValue(previous, tariff)
    if (other <= 0 || own < previous.value || own > previous.value * NEAR_SUM) return []
    if (before !== null && (own - other < before || own - before > 2 * other)) return []
    return [`Der Stand ${TARIFF_LABELS[tariff]} ${text(own)} sieht aus wie die Summe aus HT und NT; am ${germanDate(previous.date)} war sie ${text(previous.value)}. Die Summe zeigt der Zähler oft unter 1.8.0; sie gehört in keines der beiden Felder.`]
  })
}

// Dieselben Fragen mit ihrer Art, für die Schnittstelle (#1247): Sie lehnt ab, statt zu fragen, und ihr Satz nennt die
// vorhandenen Stände nicht, denn ein Zugang darf schreiben, ohne lesen zu dürfen.
export type ReadingQuestionKind = 'future' | 'belowPrevious' | 'aboveNext'
export function readingQuestions(
  candidate: ReadingCandidate,
  readings: readonly ReadingNeighbor[],
  opts: QuestionOptions,
): { kind: ReadingQuestionKind; text: string }[] {
  const text = (n: number) => `${n.toLocaleString('de-DE', { maximumFractionDigits: 20 })}${opts.unit ? ` ${opts.unit}` : ''}`
  const hca = opts.meterType === 'hkv'
  const negative = '; der Verbrauch dazwischen wäre negativ.'
  const others = readings.filter((r) => r.meterId === candidate.meterId && (opts.editingId === undefined || r.id !== opts.editingId))
  // Nachbarn in der Reihenfolge, in der gerechnet wird: An einem Tag mit mehreren Wechseln davor der letzte, danach der erste.
  const ordered = orderReadings(others)
  const previous = ordered.filter((r) => r.date < candidate.date).at(-1) ?? null
  const next = ordered.find((r) => r.date > candidate.date) ?? null
  const questions: { kind: ReadingQuestionKind; text: string }[] = []
  const ask = (kind: ReadingQuestionKind, text: string) => void questions.push({ kind, text })
  if (candidate.date > opts.today) ask('future', `Das Datum ${germanDate(candidate.date)} liegt in der Zukunft.`)
  if (previous) {
    const before = `dem vorigen Stand ${text(previous.value)} vom ${germanDate(previous.date)}`
    if (candidate.replacement) {
      if (candidate.oldEndValue != null && candidate.oldEndValue < previous.value) {
        ask('belowPrevious', `${isTariffSwitch(candidate) ? 'Der Stand HT' : 'Der Endstand des alten Zählers'} ${text(candidate.oldEndValue)} liegt unter ${before}${negative}`)
      }
    } else if (candidate.value < previous.value) {
      const advice = opts.tableImport
        ? hca
          ? 'Hat der Heizkostenverteiler am Stichtag auf null gesetzt, erfassen Sie den Stichtagswert auf der Seite „Zähler“ von Hand.'
          : 'Wurde der Zähler getauscht, erfassen Sie den Zählerwechsel auf der Seite „Zähler“ von Hand.'
        : opts.elsewhere
          ? hca
            ? 'Hat der Heizkostenverteiler am Stichtag auf null gesetzt, tragen Sie den Wert davor auf der Seite „Zähler“ unter den Ablesungen bei „Stichtagswert laut Anzeige“ ein; hier lassen Sie das Feld dann leer.'
            : 'Wurde der Zähler getauscht, erfassen Sie den Wechsel auf der Seite „Zähler“ als Ablesung mit dem Haken „Zählerwechsel“; hier lassen Sie das Feld dann leer.'
        : hca
          ? 'Hat der Heizkostenverteiler am Stichtag auf null gesetzt, tragen Sie den Wert davor unter den Ablesungen bei „Stichtagswert laut Anzeige“ ein und klicken Sie auf „Speichern“.'
          : 'Wurde der Zähler getauscht, haken Sie „Zählerwechsel“ an.'
      ask('belowPrevious', `Der Stand ${text(candidate.value)} liegt unter ${before}${negative} ${advice}`)
    }
  }
  if (next) {
    if (next.replacement === true) {
      if (next.oldEndValue != null && next.oldEndValue < candidate.value) {
        ask('aboveNext', isCutoffReading(opts.meterType ?? 'sonstig', next)
          ? `Der Stand ${text(candidate.value)} liegt über dem Stichtagswert ${text(next.oldEndValue)} vom ${germanDate(next.date)}${negative}`
          : isTariffSwitch(next)
            ? `Der Stand ${text(candidate.value)} liegt über dem folgenden Stand HT ${text(next.oldEndValue)} vom ${germanDate(next.date)}${negative}`
            : `Der Stand ${text(candidate.value)} liegt über dem Endstand des alten Zählers ${text(next.oldEndValue)} beim Zählerwechsel am ${germanDate(next.date)}${negative}`)
      }
    } else if (next.value < candidate.value) {
      ask('aboveNext', `Der Stand ${text(candidate.value)} liegt über dem folgenden Stand ${text(next.value)} vom ${germanDate(next.date)}${negative}`)
    }
  }
  // #1023: Bei zwei Tarifen kann die Summe steigen und ein Zählwerk trotzdem rückwärts laufen, etwa wenn HT und NT
  // vertauscht sind. Gefragt nur, wenn die Summe selbst nicht schon auffällt.
  const asked = new Set(questions.map((q) => q.kind))
  const swapped = 'Prüfen Sie, ob HT und NT vertauscht sind.'
  for (const tariff of TARIFFS) {
    const label = TARIFF_LABELS[tariff]
    const own = tariffValue(candidate, tariff)
    const start = previous && tariffValue(previous, tariff)
    const reached = candidate.replacement ? tariffOldEnd(candidate, tariff) : own
    if (previous && start !== null && reached !== null && reached < start && !asked.has('belowPrevious')) {
      ask('belowPrevious', `Der ${candidate.replacement ? 'Endstand' : 'Stand'} ${label} ${text(reached)} liegt unter dem vorigen Stand ${label} ${text(start)} vom ${germanDate(previous.date)}. ${swapped}`)
    }
    const end = next && (next.replacement === true ? tariffOldEnd(next, tariff) : tariffValue(next, tariff))
    if (next && end !== null && own !== null && own > end && !asked.has('aboveNext')) {
      ask('aboveNext', `Der Stand ${label} ${text(own)} liegt über dem ${next.replacement === true ? 'Endstand' : 'folgenden Stand'} ${label} ${text(end)} vom ${germanDate(next.date)}. ${swapped}`)
    }
  }
  return questions
}
