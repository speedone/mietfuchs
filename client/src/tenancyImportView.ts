// Mietverhältnisse aus einer Tabelle einlesen (#695, zweite Stufe): was das Seitenfenster aus der Vorschau des Servers
// macht, ohne DOM prüfbar. Was angelegt, übersprungen oder abgelehnt wird, entscheidet der Server
// (server/src/tableImport/tenancyImport.ts); hier stehen nur Antworten, Beschriftungen und Sätze.
import { fmtDate, fmtEuro } from './api'
import type { TableImportChoice, TenancyImportDecisions, TenancyImportEntry, TenancyImportStatus, TenancyImportSummary } from './types'

// Die Wahl „Nicht einlesen“ im Auswahlfeld einer Wohnung; der Server bekommt dafür die leere Kennung.
export const SKIP_UNIT = '__skip'

// Die Antworten für den Server: je Wohnung der Tabelle die Wahl (ohne Wahl kein Eintrag) und die bestätigten
// Mietverhältnisse (erste Zeile). Bestätigungen zu Mietverhältnissen, die die Vorschau nicht (mehr) nennt, gehen nicht mit.
export function tenancyDecisionsOf(
  choices: readonly Pick<TableImportChoice, 'key'>[], entries: readonly Pick<TenancyImportEntry, 'lines'>[],
  answers: Readonly<Record<string, string>>, confirmed: readonly number[],
): TenancyImportDecisions {
  const units: Record<string, string> = {}
  for (const c of choices) {
    const a = answers[c.key]
    if (a !== undefined && a !== '') units[c.key] = a === SKIP_UNIT ? '' : a
  }
  const firsts = new Set(entries.map((e) => e.lines[0]))
  return { units, confirmed: confirmed.filter((l) => firsts.has(l)).sort((a, b) => a - b) }
}

// Das Kennzeichen eines Mietverhältnisses: Farbe und Wort, nie die Farbe allein.
export const TENANCY_STATUS_BADGE: Record<TenancyImportStatus, { className: string; text: string }> = {
  new: { className: 'badge green', text: 'wird angelegt' },
  question: { className: 'badge amber', text: 'Rückfrage' },
  choose: { className: 'badge amber', text: 'Wohnung wählen' },
  skipped: { className: 'badge gray', text: 'nicht einlesen' },
  duplicate: { className: 'badge gray', text: 'schon erfasst' },
  rejected: { className: 'badge red', text: 'abgelehnt' },
}

const tenanciesText = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Mietverhältnis' : 'Mietverhältnisse'}`

// Der Satz über der Vorschau: was „Einlesen“ täte, und was mit den übrigen ist.
export function tenancyPreviewText(s: TenancyImportSummary): string {
  const rest = [
    s.duplicates > 0 ? `${tenanciesText(s.duplicates)} ${s.duplicates === 1 ? 'ist' : 'sind'} schon erfasst` : '',
    s.rejected > 0 ? `${tenanciesText(s.rejected)} ${s.rejected === 1 ? 'wird' : 'werden'} abgelehnt` : '',
    s.skipped > 0 ? `${tenanciesText(s.skipped)} lassen Sie aus` : '',
  ].filter((p) => p !== '')
  const head = s.write > 0
    ? `${tenanciesText(s.write)} ${s.write === 1 ? 'wird' : 'werden'} angelegt (von ${s.total.toLocaleString('de-DE')})`
    : `Von ${tenanciesText(s.total)} wird nichts angelegt`
  return `${head}${rest.length > 0 ? `; ${rest.join(', ')}` : ''}. Gespeichert wird erst mit „Einlesen“.`
}

// Was noch fehlt oder liegen bleibt, als Sätze unter der Vorschau.
export function tenancyOpenText(s: TenancyImportSummary): string[] {
  return [
    s.open > 0 ? `Bitte wählen Sie zuerst oben die Wohnung für ${tenanciesText(s.open)}.` : '',
    s.unconfirmed > 0 ? `${tenanciesText(s.unconfirmed)} mit Rückfrage ${s.unconfirmed === 1 ? 'wird' : 'werden'} nur angelegt, wenn Sie „Trotzdem anlegen“ anhaken.` : '',
    s.open === 0 && s.write === 0 && s.unconfirmed === 0 ? 'In dieser Tabelle ist nichts einzulesen.' : '',
  ].filter((p) => p !== '')
}

// Die Mitteilung nach dem Einlesen, mit dem Rückweg.
export const tenancyDoneText = (written: number): string =>
  `${tenanciesText(written)} eingelesen. Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das Einlesen mit „Rückgängig …“ in einem Schritt zurück.`

const monthText = (m: string): string => `${m.slice(5, 7)}.${m.slice(0, 4)}`

// Was gelesen wurde, kurz in Worten: Zeitraum, Personen, Kaltmiete und Vorauszahlung samt Stufen.
export function entryDetails(e: Pick<TenancyImportEntry, 'start' | 'end' | 'personHistory' | 'baseRents' | 'prepayments'>): string[] {
  if (e.start === undefined) return []
  const steps = (list: readonly { from: string; monthlyCents: number }[] | undefined, label: string): string =>
    list && list.length > 0 ? `${label} ${list.map((s, i) => `${fmtEuro(s.monthlyCents)}${i === 0 ? '' : ` ab ${monthText(s.from)}`}`).join(', ')}` : ''
  return [
    e.end ? `${fmtDate(e.start)} bis ${fmtDate(e.end)}` : `ab ${fmtDate(e.start)}`,
    e.personHistory && e.personHistory.length > 0
      ? `Personen ${e.personHistory.map((p, i) => `${p.persons}${i === 0 ? '' : ` ab ${fmtDate(p.from)}`}`).join(', ')}`
      : '',
    steps(e.baseRents, 'Kaltmiete'),
    steps(e.prepayments, 'Vorauszahlung'),
  ].filter((p) => p !== '')
}
