// Sicht „Kann weg“ (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md 5.1a; Regel und
// Fundstellen: Rechtsgrundlagen 2026-12-05 Abschnitt 5.2). Ab wann ein Ordner eines beendeten Mietverhältnisses angeboten
// wird: am Tag nach dem spätesten der Fristenden, und nur, wenn jedes bestimmbar ist. Mietfuchs löscht nichts von selbst;
// die Sicht listet nur. Ohne Uhr und Datenzugriff; die Fakten sammelt der Server (`GET /api/archive/discardable`).
//
// Bewusst nicht: Ablaufhemmungen (§ 171 AO, die Rückfrage sagt es), § 147a AO (ebenso), ein Streit oder Verfahren
// (Mietfuchs kennt keinen Vermerk dafür).
import { bgbRegularLimitationYears, bgbReturnClaimsMonths } from './law/bgb-betrkv.ts'
import { aoAssessmentStartLatestYears, aoAssessmentYears } from './law/ao.ts'
import { valueAt } from './law/register.ts'
import { shiftMonths } from './time/month.ts'

export type DiscardFacts = {
  // Ende des Mietverhältnisses; `null`: läuft
  end: string | null
  // Versanddatum jeder abgerechneten Periode des Mietverhältnisses; `null`: ohne Versanddatum. Leer: keine Abrechnung,
  // dann ist der letzte Zugang nicht bestimmbar.
  settlementsSentAt: readonly (string | null)[]
  // Kaution: `null` ohne Kaution; `settledOn: null`, solange ein Stand über 0 bleibt
  deposit: { settledOn: string | null } | null
  // offene Posten aus Abrechnungen und Mietkonto, dazu offene Einwendungen (#1016) (Zahl)
  openClaims: number
  // Tag der letzten Zahlung des Mieters (Einnahme), sonst `null`
  lastIncomeOn: string | null
  // `locked_until` der Dokumente im Ordner
  lockedUntil: readonly string[]
  // „Aufbewahren bis“ (`retain_until`) der Dokumente im Ordner: Das späteste verschiebt das Ende auf den Tag danach
  retainUntil: readonly string[]
  // Tag jeder Verrechnung aus der Kaution (`applied`): Einbehaltene Kaution ist Einnahme im Jahr der Verrechnung (BFH
  // IX R 48/96, wie die Anleitung in shared/guides.ts); vorsichtig jede, auch die mit Miete oder Abrechnung verrechnete
  depositAppliedOn: readonly string[]
  // lief beim Übergang eines archivierten Objekts (§ 566a Satz 2 BGB: die Kaution haftet weiter)
  transferred: boolean
}

const yearEnd = (year: number): string => `${String(year).padStart(4, '0')}-12-31`
const dayAfter = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const yearOf = (iso: string): number => Number(iso.slice(0, 4))

export function mayBeDiscardedFrom(f: DiscardFacts, today: string): string | null {
  if (f.end === null || f.transferred || f.openClaims > 0) return null
  if (f.lockedUntil.some((d) => d >= today)) return null
  if (f.settlementsSentAt.length === 0 || f.settlementsSentAt.some((d) => d === null)) return null
  if (f.deposit !== null && f.deposit.settledOn === null) return null
  const ends: string[] = []
  // Rückgabe + 6 Monate (§ 548 BGB); gerechnet ab dem Ende des Mietverhältnisses
  ends.push(shiftMonths(f.end, valueAt(bgbReturnClaimsMonths, f.end)))
  // Ansprüche aus der letzten Abrechnung und der Kaution: Schluss des Jahres + 3 (§§ 195, 199 BGB)
  const sent = (f.settlementsSentAt as string[]).reduce((a, b) => (b > a ? b : a))
  ends.push(yearEnd(yearOf(sent) + valueAt(bgbRegularLimitationYears, sent)))
  if (f.deposit?.settledOn) ends.push(yearEnd(yearOf(f.deposit.settledOn) + valueAt(bgbRegularLimitationYears, f.deposit.settledOn)))
  // Steuer: letztes Jahr mit Einnahmen (frühestens das Jahr des Auszugs) + spätester Beginn + Festsetzungsfrist (§§ 169, 170 AO)
  const taxYear = Math.max(yearOf(f.end), f.lastIncomeOn ? yearOf(f.lastIncomeOn) : 0, ...f.depositAppliedOn.map(yearOf))
  const start = `${taxYear}-01-01`
  ends.push(yearEnd(taxYear + valueAt(aoAssessmentStartLatestYears, start) + valueAt(aoAssessmentYears, start)))
  // Selbst gesetztes „Aufbewahren bis“
  ends.push(...f.retainUntil)
  return dayAfter(ends.reduce((a, b) => (b > a ? b : a)))
}

// Der Satz der Sicht und der Rückfrage vor dem Löschen (Rechtsgrundlagen 5.2)
export const DISCARD_INTRO = 'Die Fristen, die Mietfuchs kennt, sind abgelaufen. Ob Sie die Unterlagen noch brauchen, entscheiden Sie; Mietfuchs löscht nichts von selbst. Daten früherer Mieter sollen Sie löschen, sobald Sie sie nicht mehr brauchen (Art. 17 DSGVO).'
export const DISCARD_CAVEAT = 'Läuft für eines dieser Jahre ein Einspruch, eine Prüfung oder steht ein Bescheid unter Vorbehalt der Nachprüfung, bewahren Sie länger auf. Wer mehr als 500.000 € (ab 2027 750.000 €) Überschusseinkünfte hat, bewahrt sechs Jahre auf (§ 147a AO).'
