// Zählerstände zu einem Stichtag (#1004): alle Zähler des Objekts mit einem Datum in einer Tabelle erfassen. Ohne React,
// damit Prüfung und Rückfrage ohne DOM getestet werden; das Fenster steht in components/ReadingsOnDateDrawer.tsx, die
// Route `POST /api/readings/on-date` schreibt den ganzen Lauf in einer Gruppe des Verlaufs (oder nichts).
//
// Eine leere Zeile ist kein Stand und wird übergangen (nicht 0, #149); Zählerwechsel, Schätzung und Stichtagswert gehen
// weiter über das Fenster der einzelnen Ablesung. Die Rückfrage stellt dieselben Sätze wie dort
// (`readingQuestionLines`), je Zähler mit seinem Namen, als eine Frage für den ganzen Lauf.
import { parseQuantity } from './costForm'
import type { Checked, Problem } from './formProblems'
import { isStandProblem, lowKey, parseTariffs } from './tariffInput'
import type { Meter, Reading } from './types'
import { readingQuestionLines } from '../../shared/readingQuestion.ts'
import { germanDate } from '../../shared/law/register.ts'

export type OnDateForm = { date: string; values: Record<string, string> }
export type OnDateField = 'date' | `value:${string}` | `low:${string}`
export type OnDateBody = { date: string; readings: { meterId: string; value: number; lowValue?: number }[] }

export function buildOnDateBody(form: OnDateForm, meters: readonly Pick<Meter, 'id' | 'name'>[], both: ReadonlySet<string> = new Set()): Checked<OnDateBody, OnDateField> {
  const problems: Problem<OnDateField>[] = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) problems.push({ field: 'date', short: 'Datum fehlt', text: 'Bitte das Datum der Ablesung angeben.' })
  const readings: OnDateBody['readings'] = []
  for (const m of meters) {
    if (both.has(m.id)) {
      const stand = parseTariffs(form.values[m.id] ?? '', form.values[lowKey(m.id)] ?? '')
      if (isStandProblem(stand)) problems.push({ field: `${stand.tariff === 'low' ? 'low' : 'value'}:${m.id}`, short: stand.short, text: `${m.name}: ${stand.text}` })
      else if (stand !== null) readings.push({ meterId: m.id, ...stand })
      continue
    }
    const raw = (form.values[m.id] ?? '').trim()
    if (raw === '') continue
    const value = parseQuantity(raw)
    if (value === null || value < 0) problems.push({ field: `value:${m.id}`, short: 'Keine Zahl', text: `${m.name}: Den Zählerstand bitte als Zahl angeben, z. B. 1.234,5.` })
    else readings.push({ meterId: m.id, value })
  }
  if (readings.length === 0 && !problems.some((p) => p.field !== undefined && p.field !== 'date')) problems.push({ text: 'Bitte tragen Sie mindestens einen Zählerstand ein.' })
  return problems.length > 0 ? { problems } : { body: { date: form.date, readings } }
}

export type OnDateQuestion = { title: string; lines: string[]; confirmLabel: string }
export function onDateQuestion(body: OnDateBody, meters: readonly Meter[], readings: readonly Reading[], today: string): OnDateQuestion | null {
  const lines = body.readings.flatMap((r) => {
    const meter = meters.find((m) => m.id === r.meterId)
    const found = readingQuestionLines({ meterId: r.meterId, date: body.date, value: r.value, lowValue: r.lowValue, replacement: false }, readings,
      { today, unit: meter?.unit, meterType: meter?.type, elsewhere: true })
    return found.length === 0 ? [] : [`${meter?.name ?? 'Zähler'}: ${found.join(' ')}`]
  })
  return lines.length === 0 ? null : { title: 'Zählerstände trotzdem anlegen?', lines, confirmLabel: 'Trotzdem anlegen' }
}

export const onDateCreatedText = (n: number, date: string): string =>
  `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zählerstand' : 'Zählerstände'} zum ${germanDate(date)} angelegt.`
