import type { SettlementDispatch } from './types.ts'

// Ist ein Versanddatum plausibel (#337)? An ihm hängt die Frist nach § 556 Abs. 3 BGB: Ein Datum nach
// heute meldete die Frist als „gewahrt“, obwohl noch nichts versendet ist, und vor dem Ende des
// Abrechnungszeitraums kann keine Abrechnung über ihn hinausgegangen sein. Beide Grenzen gehören
// dazu (inklusiv): der letzte Tag des Zeitraums und heute. Verglichen werden Tage als JJJJ-MM-TT,
// Zeichen für Zeichen, ohne Uhrzeit und Zeitzone. Server und Oberfläche prüfen dieselbe Regel; welcher
// Tag „heute“ ist, reicht der Aufrufer hinein.
export type SentAtProblem = 'future' | 'before-end'

export function sentAtProblem(sentAt: string, periodTo: string, today: string): SentAtProblem | null {
  if (sentAt > today) return 'future'
  if (sentAt < periodTo) return 'before-end'
  return null
}

const germanDate = (date: string): string => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`

export function sentAtProblemText(problem: SentAtProblem, periodTo: string): string {
  return problem === 'future'
    ? 'Das Versanddatum liegt nach heute. Tragen Sie den Tag ein, an dem die Abrechnung an die Mieter ging.'
    : `Das Versanddatum liegt vor dem Ende des Abrechnungszeitraums am ${germanDate(periodTo)}. Tragen Sie den Tag ein, an dem die Abrechnung an die Mieter ging.`
}

// ---------- Versand je Mieter (#699) ----------
//
// Eine Abrechnung hat ein gemeinsames Versanddatum. Davon weicht ein Mieter nur ab, wo es eingetragen ist: ein eigenes Datum
// oder „noch nicht versendet“ (`ownDate`). Ohne Abweichung gilt das gemeinsame, wie immer. Die Fristen des § 556 Abs. 3 BGB
// laufen je Mieter, denn die Abrechnung ist „dem Mieter“ mitzuteilen; wer für einen Mieter rechnet, fragt deshalb
// `tenantSentAt` und nie das gemeinsame Datum.
export type SentSource = { sentAt: string | null; dispatches?: readonly SettlementDispatch[] | undefined }

export function tenantSentAt(closed: SentSource, tenancyId: string): string | null {
  const own = closed.dispatches?.find((d) => d.tenancyId === tenancyId && d.ownDate)
  // `?? null`: Fehlt das Feld (Stand ohne Versand), heißt das „nicht versendet“ und nie ein Datum `undefined`.
  return (own ? own.sentAt : closed.sentAt) ?? null
}

// Der Versand über alle Mieter der Abrechnung (`tenants` aus dem eingefrorenen Stand). `complete`: Jeder Mieter hat ein
// Datum; erst dann ist die Abrechnungsfrist erledigt. `partly`: Einigen fehlt es, obwohl andere eines haben oder das
// gemeinsame gesetzt ist; nur dann nennt die Oberfläche die fehlenden mit Namen (ohne jedes Datum ist es die ganze Abrechnung). `groups`: die Mieter je
// Versanddatum, das früheste zuerst; `last`: das späteste. Ohne lesbare Mieter zählt das gemeinsame Datum.
export type DispatchOverview<T> = { complete: boolean; partly: boolean; missing: T[]; last: string | null; groups: { sentAt: string; tenants: T[] }[] }

export function dispatchOverview<T extends { tenancyId: string }>(closed: SentSource, tenants: readonly T[]): DispatchOverview<T> {
  const common = closed.sentAt ?? null
  if (tenants.length === 0) {
    return { complete: common !== null, partly: false, missing: [], last: common, groups: common === null ? [] : [{ sentAt: common, tenants: [] }] }
  }
  const byDate = new Map<string, T[]>()
  const missing: T[] = []
  for (const t of tenants) {
    const date = tenantSentAt(closed, t.tenancyId)
    if (date === null) missing.push(t)
    else byDate.set(date, [...(byDate.get(date) ?? []), t])
  }
  // ISO-Daten, Zeichen für Zeichen
  const groups = [...byDate].map(([sentAt, list]) => ({ sentAt, tenants: list })).sort((a, b) => (a.sentAt < b.sentAt ? -1 : 1))
  return { complete: missing.length === 0, partly: missing.length > 0 && (groups.length > 0 || common !== null), missing, last: groups.at(-1)?.sentAt ?? null, groups }
}
