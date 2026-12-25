// Hauswarttätigkeiten eines Mieters (#830): was er selbst übernehmen kann, mit dem Wortlaut für die Oberfläche. Beide
// Seiten brauchen dieselbe Liste (Prüfung beim Speichern, Auswahl im Formular, Berechnung).
import type { CaretakerTask, CaretakerTaskSpan } from './types.ts'
import { days as spanDays, daysIn } from './time/span.ts'

// Die Kostenart der Arbeit und wie die Oberfläche sie nennt. Nur Arbeiten, deren Kosten nach § 2 BetrKV umlagefähig sind
// und die ein Mieter üblicherweise selbst erledigt: Straßenreinigung samt Winterdienst (Nr. 8), Gebäudereinigung (Nr. 9)
// und Gartenpflege (Nr. 10). **Die Kostenart umfasst mehr als die Tätigkeit**: Nr. 8 auch die Gebühren der Gemeinde für
// Straßenreinigung (und Mietfuchs führt dort auch Müll), Nr. 9 auch die Ungezieferbekämpfung und die Glasreinigung durch
// eine Firma, Nr. 10 auch den Baumschnitt einer Firma. Nach § 1 Abs. 1 BetrKV entfallen nur Kosten, die durch die
// Eigenleistung nicht anfallen. Deshalb befreit die Tätigkeit nicht je Kostenart, sondern nur bei Positionen, die als
// vom Mieter erledigt markiert sind (`CostItem.doneByCaretaker`, Durchsicht M2). Müll bereitstellen ist bewusst keine
// Tätigkeit der Liste (Durchsicht K2).
export const CARETAKER_TASKS: readonly { task: CaretakerTask; label: string }[] = [
  { task: 'Gebäudereinigung', label: 'Treppenhaus und Flure reinigen' },
  { task: 'Straßenreinigung', label: 'Gehweg reinigen und Winterdienst' },
  { task: 'Gartenpflege', label: 'Gartenpflege' },
]

export const isCaretakerTask = (value: unknown): value is CaretakerTask => CARETAKER_TASKS.some((x) => x.task === value)

export const caretakerTaskLabel = (task: CaretakerTask): string => CARETAKER_TASKS.find((x) => x.task === task)?.label ?? task

// Der erste und letzte Tag einer Tätigkeit (#830, Durchsicht M3): ab dem Ersten von `from`, bis zum Letzten von `until`.
export const caretakerSpanFrom = (span: Pick<CaretakerTaskSpan, 'from'>): string => `${span.from}-01`
export function caretakerSpanUntil(span: Pick<CaretakerTaskSpan, 'until'>): string | null {
  if (span.until === undefined) return null
  const [y, m] = span.until.split('-').map(Number)
  const last = new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate()
  return `${span.until}-${String(last).padStart(2, '0')}`
}

// An wie vielen Tagen von `from` bis `to` (inklusiv, ISO) der Mieter die Tätigkeit erledigt. Einträge derselben Tätigkeit
// überschneiden sich nicht (Prüfung beim Speichern); die Summe ist trotzdem auf die Tage der Spanne begrenzt.
export function caretakerDays(spans: readonly CaretakerTaskSpan[] | undefined, task: string, from: string, to: string): number {
  const days = (spans ?? []).filter((s) => s.task === task).reduce((a, s) => a + daysIn({ from: caretakerSpanFrom(s), to: caretakerSpanUntil(s) }, { from, to }), 0)
  return Math.min(days, spanDays({ from, to }))
}

// Überschneiden sich zwei Einträge derselben Tätigkeit? Für die Prüfung beim Speichern und das Formular.
export function overlappingCaretakerSpans(spans: readonly CaretakerTaskSpan[]): CaretakerTaskSpan | null {
  const sorted = [...spans].sort((a, b) => (a.task === b.task ? (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) : a.task < b.task ? -1 : 1))
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]
    if (prev && cur && prev.task === cur.task && (prev.until === undefined || prev.until >= cur.from)) return cur
  }
  return null
}
