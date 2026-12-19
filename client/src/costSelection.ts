// Mehrere Kostenpositionen gemeinsam (#1012, Entwurf docs/superpowers/specs/2026-12-19-kosten-mehrfachauswahl-design.md):
// was eine Aktion an der Auswahl ändert, was außen vor bleibt und warum, die Rückfrage zum Löschen und die Sätze danach.
// Welche Position eine Änderung zulässt, sagt shared/costBulk.ts, dieselbe Regel wie der Server. Die Auswahl selbst
// (`toggleAll`, `keepPresent` …) teilt sich die Seite mit dem Eingang (inboxSelection.ts); die Seite (pages/Kosten.tsx,
// components/CostBulk.tsx) zeigt nur.
import type { CostItem, PeriodKey } from './types'
import { KEY_LABELS } from './types'
import { fmtEuro } from './api'
import { costItemMark, deductionSources, keyBlocker, skipReasonText, taxYearBlocker, type BulkChange, type BulkKey, type BulkSkip, type YearSpan } from '../../shared/costBulk.ts'

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)
const NAMES = 5

export type BulkPlan = { change: CostItem[]; skip: { item: CostItem; reason: BulkSkip }[] }

function planOf(selected: readonly CostItem[], blocker: (i: CostItem) => BulkSkip | null): BulkPlan {
  const plan: BulkPlan = { change: [], skip: [] }
  for (const item of selected) {
    const reason = blocker(item)
    if (reason === null) plan.change.push(item)
    else plan.skip.push({ item, reason })
  }
  return plan
}

// `all`: alle Positionen des Objekts, damit eine Stromrechnung mit Abzug erkannt wird, auch wenn der Abzug nicht
// ausgewählt oder ausgeblendet ist.
export function keyPlan(selected: readonly CostItem[], all: readonly CostItem[], key?: BulkKey): BulkPlan {
  const sources = deductionSources(all)
  return planOf(selected, (i) => keyBlocker(i, sources) ?? (key !== undefined && i.key === key ? 'unchanged' : null))
}

// Nur Positionen des Zeitraums der Seite: Eine Heizposition mit eigener Heizperiode hat eigene Jahre (Gegenprüfung M1).
export function taxYearPlan(selected: readonly CostItem[], pageKey: PeriodKey, span: YearSpan, year: number): BulkPlan {
  return planOf(selected, (i) => (i.period !== pageKey ? 'otherPeriod' : taxYearBlocker(i, span, year) ?? (i.taxYear === year ? 'unchanged' : null)))
}

const nameList = (items: readonly CostItem[]): string => {
  const shown = items.slice(0, NAMES).map((i) => `„${i.description}“`).join(', ')
  return items.length > NAMES ? `${shown} und ${items.length - NAMES} weitere` : shown
}

// „2 Positionen bleiben außen vor: „A“ (Grund); „B“ (Grund).“, gruppiert nach Grund in der Reihenfolge der Auswahl.
export function planSkipText(skip: BulkPlan['skip']): string {
  if (skip.length === 0) return ''
  const groups = new Map<BulkSkip, CostItem[]>()
  for (const s of skip) groups.set(s.reason, [...(groups.get(s.reason) ?? []), s.item])
  const parts = [...groups].map(([reason, items]) => `${nameList(items)} (${skipReasonText(reason)})`)
  return `${skip.length} ${plural(skip.length, 'Position bleibt', 'Positionen bleiben')} außen vor: ${parts.join('; ')}.`
}

export const selectedPositionsText = (n: number): string => `${n} ${plural(n, 'Position', 'Positionen')} ausgewählt`

// Die Rückfrage vor dem Löschen: Zahl, Summe, Namen, und was eine einzelne Löschung auch sagt (`spreadDeleteText`).
export function costDeleteQuestion(items: readonly CostItem[], consequences: readonly string[]): { title: string; message: string } {
  const n = items.length
  const sum = fmtEuro(items.reduce((a, i) => a + i.amountCents, 0))
  const extra = consequences.length > 0 ? ` ${consequences.join(' ')}` : ''
  // Nur, wo ein Beleg hängt (Durchsicht K10)
  const receipts = items.filter((i) => i.invoiceFile).length
  const kept = receipts === 0 ? '' : receipts === 1 ? ' Der Beleg bleibt erhalten.' : ' Die Belege bleiben erhalten.'
  if (n === 1) {
    return { title: 'Kostenposition löschen?', message: `${nameList(items)} (${sum}) wird gelöscht.${kept}${extra} Zurückholen können Sie sie im Verlauf.` }
  }
  return {
    title: `${n} Kostenpositionen löschen?`,
    message: `${nameList(items)} (zusammen ${sum}) werden gelöscht.${kept}${extra} Zurückholen können Sie sie im Verlauf mit einem Schritt.`,
  }
}

export function bulkDoneText(change: BulkChange | 'delete', n: number): string {
  if (change === 'delete') {
    return n === 1 ? 'Kostenposition gelöscht. Der Verlauf holt sie zurück.' : `${n} Kostenpositionen gelöscht. Der Verlauf holt sie mit einem Schritt zurück.`
  }
  const what = `${n} ${plural(n, 'Position', 'Positionen')}`
  return 'key' in change ? `${what} auf „${KEY_LABELS[change.key]}“ umgestellt.` : `${what} mit Jahr der Zahlung ${change.taxYear} gespeichert.`
}

// Der Rumpf: je Position Kennung und Stand aus der Liste (der Server lehnt ab, wenn sich die Position inzwischen geändert
// hat). Als kurzer Prüfwert, damit auch 1000 Positionen mit langen Notizen unter der Grenze des Rumpfs bleiben.
export const bulkRows = (items: readonly CostItem[]): { id: string; mark: string }[] => items.map((i) => ({ id: i.id, mark: costItemMark(i) }))

export const BULK_KEY_OPTIONS: readonly { value: BulkKey; label: string }[] = (['area', 'persons', 'units'] as const).map((k) => ({ value: k, label: KEY_LABELS[k] }))
