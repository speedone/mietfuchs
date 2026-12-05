// Jahresplan im Reiter „Anstehend“ der Seite „Ausstattung & Wartung“ (#801, Entwurf 2026-12-05-archiv-und-wartung-ui-
// design.md, 9.3) ohne React: dieselben Zeilen wie die Liste (gleiche Prüfungen mehrerer Wohnungen als eine Zeile,
// `DutyBundle`), Monate eines Jahres als Spalten.
//
// - **Fällig** ist der nächste Termin des Servers (`nextDue`) und, mit festem Abstand, jeder weitere Termin danach; ein
//   Jahr vor dem nächsten Termin zeigt keinen. Vor heute heißt er überfällig (Farbe wie die Liste).
// - **Erledigt** ist eine eingetragene Arbeit mit derselben Pflicht an einem Gerät der Zeile; sie geht im selben Monat vor.
// - **Nie rot wegen eines unbekannten Datums**: Fehlt das Datum der letzten Prüfung oder ist eine Frage offen, steht die
//   Zeile ohne Termin mit dem Grund da (`missing`); Ausgeschaltetes steht nicht im Plan.
// - Eigene Termine stehen nur in der Liste darunter, nicht im Plan.
import { DUTY_GROUP_TITLES, type DutyBundle, type DutyGroup } from './dutyView'
import type { WorkEntry } from '../../shared/types.ts'

export type YearPlanState = 'due' | 'overdue' | 'done'
export type YearPlanCell = { month: number; state: YearPlanState; ref: { kind: 'duty' | 'work'; id: string } }
export type YearPlanRow = { key: string; label: string; where: string; missing: string | null; bundle: DutyBundle; months: YearPlanCell[] }

const addMonthsIso = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  const total = y * 12 + (m - 1) + n
  const year = Math.floor(total / 12)
  const month = (total % 12) + 1
  // Ein Tag über dem Monatsende (31.01. plus ein Monat) wird der letzte Tag des Monats, in UTC.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

function dueDates(nextDue: string, intervalMonths: number | null, year: number): string[] {
  const out: string[] = []
  let at = nextDue
  // Höchstens so viele Schritte, wie Monate bis zum Ende des Jahres vergehen (ein Abstand von 0 bleibt ein Termin).
  for (let i = 0; i < 1200 && Number(at.slice(0, 4)) <= year; i++) {
    if (Number(at.slice(0, 4)) === year) out.push(at)
    if (!intervalMonths || intervalMonths <= 0) break
    at = addMonthsIso(at, intervalMonths)
  }
  return out
}

const MISSING: Readonly<Partial<Record<DutyGroup['key'], string>>> = {
  missingDate: 'Datum fehlt',
  unknown: 'Angabe fehlt',
  noDate: DUTY_GROUP_TITLES.noDate,
}

export function yearPlan(groups: readonly DutyGroup[], works: readonly WorkEntry[], year: number, today: string): YearPlanRow[] {
  const rows: YearPlanRow[] = []
  for (const group of groups) {
    if (group.key === 'off') continue
    const missing = MISSING[group.key] ?? null
    for (const bundle of group.bundles) {
      const cells = new Map<number, YearPlanCell>()
      const first = bundle.rows[0]?.item
      if (first && missing === null && first.nextDue) {
        for (const due of dueDates(first.nextDue, first.intervalMonths, year)) {
          const month = Number(due.slice(5, 7))
          cells.set(month, { month, state: due < today ? 'overdue' : 'due', ref: { kind: 'duty', id: bundle.id } })
        }
      }
      // Erledigt: dieselbe Pflicht an einem Gerät der Zeile, im gewählten Jahr; die jüngste Arbeit des Monats zählt.
      const keys = new Set(bundle.rows.map((r) => `${r.item.equipmentId ?? ''}|${r.item.dutyKey}`))
      const done = works
        .filter((w) => w.dutyKey !== null && w.doneOn.startsWith(`${year}-`))
        .filter((w) => [w.equipmentId, ...w.dutyEquipmentIds].some((e) => e !== null && keys.has(`${e}|${w.dutyKey}`)))
        .sort((a, b) => (a.doneOn < b.doneOn ? -1 : a.doneOn > b.doneOn ? 1 : a.id < b.id ? -1 : 1))
      for (const w of done) {
        const month = Number(w.doneOn.slice(5, 7))
        cells.set(month, { month, state: 'done', ref: { kind: 'work', id: w.id } })
      }
      rows.push({
        key: bundle.id, label: bundle.title, where: bundle.where, missing, bundle,
        months: [...cells.values()].sort((a, b) => a.month - b.month),
      })
    }
  }
  return rows
}

// Liste oder Jahresplan, gemerkt je Browser (Entwurf 9.3: „Gewählte Ansicht bleibt gespeichert; Voreinstellung Liste“).
export type YearPlanView = 'list' | 'plan'
export const YEAR_PLAN_VIEW_KEY = 'mietfuchs.wartung.ansicht'
export function readYearPlanView(storage: Pick<Storage, 'getItem'>): YearPlanView {
  try {
    return storage.getItem(YEAR_PLAN_VIEW_KEY) === 'plan' ? 'plan' : 'list'
  } catch {
    return 'list'
  }
}
