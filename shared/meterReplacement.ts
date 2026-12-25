// Einen Zählerwechsel zurücknehmen (#1334): die Ablesung löschen, den Haken „Zählerwechsel“ entfernen oder ihr Datum
// verschieben. Danach stünde der Stand des neuen Geräts gegen den des alten, und der Verbrauch wäre still falsch. Ob
// wirklich getauscht wurde, weiß nur der Vermieter: Sagt er ausdrücklich, dass es dasselbe Gerät ist (`sameDevice`), geht
// es, solange die Stände dem nicht widersprechen. Wie beim Übergang auf zwei Tarife (tariffs.ts, `tariffRemoval`); die
// Umstellung am selben Gerät ist kein Wechsel und bleibt bei jener Regel.
import { orderReadings } from './readingOrder.ts'
import { germanDate } from './law/register.ts'
import { isCutoffReading } from './readingQuestion.ts'
import { isTariffSwitch } from './tariffs.ts'
import type { MeterType, Reading } from './types.ts'

type Stand = Pick<Reading, 'date' | 'value'> & Partial<Pick<Reading, 'replacement' | 'oldEndValue' | 'lowValue' | 'oldEndLowValue'>>

/** `question`: Es geht nur mit der ausdrücklichen Angabe, dass nicht getauscht wurde. `problem`: Es geht so gar nicht. */
export type ReplacementUndo = { problem: string } | { question: string; needed: string }

const dayList = (rows: readonly Stand[]): string => {
  const days = [...new Set(rows.map((o) => o.date))].sort()
  return days.slice(0, 3).map(germanDate).join(', ') + (days.length > 3 ? ' und weitere' : '')
}
// Bis zu welchem Stand das Gerät von hier aus läuft: beim nächsten Wechsel dessen Endstand, ohne ihn unbekannt
const reached = (r: Stand): number | null => (r.replacement === true ? r.oldEndValue ?? null : r.value)

/** Löschen (`after` null) oder Ändern; null heißt: nichts zu fragen. `others`: die übrigen Ablesungen des Zählers. */
export function replacementUndo(type: MeterType, before: Stand, after: Stand | null, others: readonly Stand[]): ReplacementUndo | null {
  if (before.replacement !== true || isTariffSwitch(before)) return null
  const hca = isCutoffReading(type, before)
  const on = germanDate(before.date)
  const stays = after?.replacement === true
  if (stays) {
    if (after.date === before.date) return null
    // Wer dabei die Seite wechselt, gehörte danach zum anderen Gerät
    const passed = others.filter((o) => (after.date > before.date ? o.date > before.date && o.date <= after.date : o.date >= after.date && o.date < before.date))
    if (passed.length === 0) return null
    const one = passed.length === 1
    return { problem: `Zwischen dem ${on} und dem ${germanDate(after.date)} ${one ? 'gibt es eine Ablesung' : 'gibt es Ablesungen'} (${dayList(passed)}). Verschöben Sie ${hca ? 'den Stichtag' : 'den Zählerwechsel'} darüber hinweg, ${one ? 'zählte sie' : 'zählten sie'} zum falschen ${hca ? 'Zeitraum des Geräts' : 'Zähler'}. Stimmt das neue Datum, notieren und löschen Sie ${one ? 'diese Ablesung' : 'diese Ablesungen'} zuerst, ändern Sie dann das Datum und tragen Sie sie danach neu ein.` }
  }
  // Lief der Stand am Wechsel nahtlos weiter, ändert der Haken nichts am Verbrauch
  if (after !== null && before.oldEndValue === before.value && after.value === before.value && after.date === before.date) return null
  const at = after ?? before
  // Derselbe Wechsel zweimal eingetragen (ein falscher Wert wird so ersetzt): Der andere hält die Grenze. Nicht, wenn der eine
  // beim Stand des anderen weiterläuft, dann sind es zwei Wechsel an einem Tag.
  if (after === null && others.some((o) => o.date === at.date && o.replacement === true && o.oldEndValue !== at.value && o.value !== at.oldEndValue)) return null
  // Geordnet mit der Ablesung selbst, wie der Bestand heute gelesen wird (shared/readingOrder.ts), dann ohne sie: Ohne sie spränge
  // der Bestand womöglich schon zurück, und mehrere Wechsel eines Tages ließen sich nicht mehr ordnen (#1361).
  const sorted = orderReadings([...others, before]).filter((o) => o !== before)
  const previous = sorted.filter((o) => o.date <= at.date).at(-1)
  const next = sorted.find((o) => o.date > at.date)
  // Gelöscht am Rand steht nichts Falsches gegeneinander. Ohne Haken fehlt der Wechsel auch einem Stand, der erst später davor eingetragen wird
  if (after === null ? previous === undefined || next === undefined : others.length === 0) return null
  const end = next === undefined ? null : reached(next)
  const what = hca ? 'hat das Gerät auf null gesetzt' : 'wurde der Zähler getauscht'
  const start = after?.value ?? previous?.value ?? 0
  const backwards = (after !== null && previous !== undefined && after.value < previous.value) || (end !== null && end < start)
  const wrong = hca ? 'Ohne diesen Stichtagswert rechnete Mietfuchs die Stände danach gegen die davor.' : `${after === null ? 'Ohne diese Ablesung' : 'Ohne den Haken „Zählerwechsel“'} rechnete Mietfuchs den Stand des neuen Zählers gegen den des alten.`
  if (backwards) {
    return { problem: `Am ${on} ${what}. ${wrong} ${hca
      ? 'Ist der Wert oder der Tag falsch, tragen Sie zuerst den richtigen Stichtagswert ein und löschen danach diesen.'
      : after === null
        ? 'Ist ein Stand oder das Datum falsch, berichtigen Sie die Ablesung mit „Bearbeiten“. Gelöscht liefe der Zähler rückwärts, denn der Stand danach liegt unter dem davor. Wurde wirklich keiner getauscht, prüfen Sie zuerst diese beiden Ablesungen.'
        : 'Dass kein Zähler getauscht wurde, passt nicht zu den Ständen davor und danach, der Zähler liefe rückwärts. Wurde wirklich keiner getauscht, tragen Sie hier den Stand ein, den der Zähler an diesem Tag zeigte.'}` }
  }
  return {
    question: `Am ${on} ${hca ? 'steht ein Stichtagswert' : 'steht ein Zählerwechsel'}. ${wrong} Das stimmt nur, wenn ${hca ? 'das Gerät an diesem Tag nicht auf null gesetzt hat' : 'gar kein Zähler getauscht wurde und der Eintrag ein Versehen ist'}. ${hca ? 'Ist nur der Wert falsch, brechen Sie ab, tragen zuerst den richtigen ein und löschen danach diesen.' : `Ist nur ein Stand oder das Datum falsch, brechen Sie ab und ${after === null ? 'berichtigen die Ablesung mit „Bearbeiten“' : 'setzen den Haken wieder; Stand und Datum berichtigen Sie im selben Fenster'}.`}`,
    needed: `Am ${on} ${what}. ${wrong} ${hca ? 'Ist der Wert falsch, tragen Sie zuerst den richtigen Stichtagswert für diesen Tag ein und löschen danach diesen.' : 'Ist ein Stand oder das Datum falsch, berichtigen Sie die Ablesung mit „Bearbeiten“.'} War der Eintrag ein Versehen, laden Sie die Seite neu und versuchen Sie es noch einmal; Mietfuchs fragt dann danach.`,
  }
}

/**
 * Eine Ablesung, deren neues Datum auf der anderen Seite eines Zählerwechsels liegt: Ihr Stand zählt danach zum anderen Gerät, oft
 * ohne dass etwas auffällt. Eine Datumsberichtigung sieht genauso aus, deshalb wird gefragt und nie abgelehnt; `otherDevice` ist
 * die Bestätigung. Gefragt auch, wenn der Stand zugleich geändert ist, und am Tag des Wechsels selbst. Die Umstellung auf zwei
 * Tarife ist kein anderes Gerät; dort verlangt `tariffProblem` die passenden Stände. Null heißt: nichts zu fragen.
 */
export function crossedReplacement(type: MeterType, before: Stand, after: Stand, others: readonly Stand[], unit = ''): { question: string; needed: string } | null {
  if (after.date === before.date) return null
  const [from, to] = after.date < before.date ? [after.date, before.date] : [before.date, after.date]
  const swaps = others.filter((o) => o.replacement === true && !isTariffSwitch(o) && o.date >= from && o.date <= to)
  if (swaps.length === 0) return null
  const hca = type === 'hkv'
  const one = swaps.length === 1
  const value = `${after.value.toLocaleString('de-DE', { maximumFractionDigits: 20 })}${unit ? ` ${unit}` : ''}`
  const place = hca ? 'gilt danach für einen anderen Zeitraum des Geräts' : `zählt danach zu${one ? `m ${after.date > before.date ? 'neuen' : 'alten'}` : ' einem anderen'} Zähler`
  const fact = `Zwischen dem ${germanDate(before.date)} und dem ${germanDate(after.date)} ${one ? 'steht' : 'stehen'} ${hca ? (one ? 'ein Stichtag, an dem das Gerät auf null gesetzt hat' : 'Stichtage, an denen das Gerät auf null gesetzt hat') : `${one ? 'ein ' : ''}Zählerwechsel`} (${dayList(swaps)}). Der Stand ${value} ${place}.`
  return {
    question: `${fact} Stimmt er dort? ${hca ? 'Sonst brechen Sie ab und prüfen Datum und Stand.' : 'Hat ihn der andere Zähler gezeigt, brechen Sie ab und prüfen Datum und Stand.'}`,
    needed: `${fact} Stimmt er dort, laden Sie die Seite neu und versuchen Sie es noch einmal; Mietfuchs fragt dann danach. Sonst prüfen Sie Datum und Stand.`,
  }
}

export const CROSSED_TITLE = 'Stand vom anderen Zähler?'
export const CROSSED_TITLE_HCA = 'Stand aus dem anderen Zeitraum?'
export const CROSSED_LABEL = 'Stand stimmt, speichern'
export const UNDO_TITLE = 'War das ein Versehen?'
export const SAME_DEVICE_LABEL = 'Kein Zähler getauscht, speichern'
