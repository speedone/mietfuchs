// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt. Nimmt eine Position wegen eines Fehlers
// keinen Mieter auf (fehlender Bewertungsfaktor, Zwischenzähler ohne Ablesung …), steht ihr Betrag beim Vermieter mit dem
// Grund `noBasis`, und aus den Vorauszahlungen entsteht ein scheinbares Guthaben. Welche Position das ist, mit welchem
// Betrag (samt Übertrag aus dem Vorrat) und wen sie beteiligt hätte, sagt die Berechnung (`Settlement.undistributed`,
// calc.ts); die Oberfläche baut keine eigene Regel nach (Durchsicht A6: vorher zählte jeder Teil `noBasis`, sobald
// irgendein Fehler bestand, und jeder Mieter galt als betroffen). Nur bei einer offenen Abrechnung: Abgeschlossen hat der
// Vermieter trotz der Fehler bestätigt (#319), und was zugestellt wurde, druckt weiter wie zugestellt.
import { blockingErrors } from '../../shared/notices.ts'
import { fmtDate, fmtEuro } from './api'
import { noticesOf } from './notices'
import { pageNotice } from './noticeParts'
import type { Notice, Settlement } from './types'

// `deadline`: Ende der Abrechnungsfrist (`Settlement.deadline`, § 556 Abs. 3 Satz 2 BGB), `null` ohne Angabe.
export type Undistributed = { cents: number; items: string[]; errors: Notice[]; deadline?: string | null }

// `tenancyId`: nur die Positionen, die dieses Mietverhältnis beteiligt hätten; ohne alle.
export function undistributedOf(data: Pick<Settlement, 'undistributed' | 'notices' | 'warnings' | 'closed'> & Partial<Pick<Settlement, 'deadline'>>, tenancyId?: string): Undistributed | null {
  if (data.closed) return null
  const list = (data.undistributed ?? []).filter((u) => tenancyId === undefined || u.tenancyIds.includes(tenancyId))
  const cents = list.reduce((a, u) => a + u.cents, 0)
  if (list.length === 0 || cents === 0) return null
  const items: string[] = []
  // Zeilen ohne Position (Übertrag aus dem Vorrat, Abgrenzung) tragen eine Kennung mit „:“; genannt werden die Positionen.
  for (const u of list) if (!u.costItemId.includes(':') && !items.includes(u.description)) items.push(u.description)
  const codes = new Set(list.flatMap((u) => u.codes))
  return { cents, items, errors: blockingErrors(noticesOf(data)).filter((n) => codes.has(n.code)), deadline: data.deadline ?? null }
}

// Die Positionen in Klammern, höchstens drei mit Namen.
export function undistributedItems(u: Pick<Undistributed, 'items'>): string {
  if (u.items.length === 0) return ''
  const named = u.items.slice(0, 3).map((d) => `„${d.trim() || 'ohne Beschreibung'}“`).join(', ')
  return ` (${named}${u.items.length > 3 ? ` und ${u.items.length - 3} weitere` : ''})`
}

// Der Satz der Rückfragen vor Druck und Abschluss.
export function undistributedSentence(u: Undistributed): string {
  return `Wegen dieser Fehler sind Kosten von ${fmtEuro(u.cents)} nicht auf die Mieter verteilt${undistributedItems(u)}. ` +
    'Sie stehen beim Vermieter, und das Ergebnis der betroffenen Mieter ist um diesen Teil zu günstig.'
}

// Rechtliche Ergänzung (#762): Was nach dem Fristende gilt, nur so weit, wie die Fundstellen tragen (gelesen und
// gegengelesen am 30.11.2026, scratchpad recht-abrechnung). Nicht gesagt wird, ob fehlende eigene Angaben „zu vertreten“
// sind (keine Entscheidung dazu), und nichts dazu, ob ein Schreiben ohne Ergebnis eine Abrechnung ist.
export function undistributedDeadlineSentence(u: Pick<Undistributed, 'deadline'>): string | null {
  if (!u.deadline) return null
  return `Die Abrechnung muss den Mietern bis zum ${fmtDate(u.deadline)} zugehen (§ 556 Abs. 3 Satz 2 BGB). ` +
    'Was bis dahin nicht abgerechnet ist, können Sie danach in der Regel nicht mehr nachfordern, denn eine spätere Berichtigung darf das Ergebnis der rechtzeitig zugegangenen Abrechnung nicht übersteigen (BGH, Urteil vom 12.12.2007, VIII ZR 190/06, Rn. 13). ' +
    'Ausgenommen ist eine Verspätung, die Sie nicht zu vertreten haben (§ 556 Abs. 3 Satz 3 BGB); dann fordern Sie in der Regel binnen drei Monaten nach Wegfall des Hindernisses nach (BGH, Urteil vom 05.07.2006, VIII ZR 220/05, Rn. 19).'
}

// Der Hinweis der Seite Abrechnung dazu (`pageChecks`), solange die Abrechnung offen ist; einmal je Abrechnung.
export const UNDISTRIBUTED_DEADLINE_CODE = 'page.undistributed-deadline'
// Gegliedert (#1014, pageNotices.ts): ganz Befund, denn jeder Satz nennt eine Frist oder eine Folge für Geld.
export function undistributedDeadlineNotice(u: Undistributed): Notice | null {
  const sentence = undistributedDeadlineSentence(u)
  if (!sentence) return null
  return pageNotice(
    { code: UNDISTRIBUTED_DEADLINE_CODE, level: 'warning', title: 'Abrechnungsfrist und nicht verteilte Kosten' },
    `Kosten von ${fmtEuro(u.cents)}${undistributedItems(u)} sind noch nicht auf die Mieter verteilt. ${sentence}`,
  )
}
