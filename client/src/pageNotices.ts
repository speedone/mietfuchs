// Die Hinweise, die die Seite Abrechnung selbst baut (`page.*`: Anschrift, Länge von Anschreiben und Anschrift, Absender,
// Bankverbindung, Druck), gegliedert wie die Hinweise der Berechnung (#1014): Befund, „zu tun“, Begründung. Die Texte
// stehen, wo sie auch sonst gebraucht werden (landlord.ts, letterView.ts …), und nehmen die Marken als Parameter
// (`NOTICE_MARKS`); ohne Marken bleiben sie Wort für Wort, wie sie waren. `pageNotice` zerlegt daran
// (shared/noticeParts.ts, `pageNotice` in noticeParts.ts) und prüft unter vitest mit demselben Wächter wie der Server: Ein schlecht gegliederter Hinweis
// wirft, so prüft jeder Test der Seite jeden Hinweis, den sie baut. Im Browser wirft nichts.
import type { Notice, TakenConflict } from './types'
import { NOTICE_MARKS, TODO } from '../../shared/noticeParts.ts'
import { pageNotice } from './noticeParts'
import { addressFieldWarning, addressNotice, type AddressCheck } from './landlord'
import { ibanMissingText, IBAN_MISSING_TITLE, RETURN_LINE_MAX, senderMissingText } from './letterView'
import { backPaymentDebitPageText, creditMovedOutPageText } from './letterForm'
import { takenConflictNotice } from './prepaymentSteps'
import { logoPrintNote, type LogoSpace } from './letterDesignView'

export { pageNotice, PAGE_NOTICE_STRICT } from './noticeParts'

export function addressPageNotice(check: Exclude<AddressCheck, null>, tenantName: string, unitName: string, tenancyId: string): Notice {
  const a = addressNotice(check, tenantName, unitName, NOTICE_MARKS)
  return pageNotice({ code: 'page.address', level: 'warning', title: a.title, ...(check === 'former' ? { subject: { kind: 'tenancy', id: tenancyId } } : {}) }, a.text)
}

// `who`: Mieter und Wohnung im Titel, für „Zu prüfen“ und das Fenster „Drucken“; in der Vorschau des Mieters ohne.
export const letterLongNotice = (who: string | null): Notice => pageNotice(
  { code: 'page.letter-long', level: 'warning', title: who ? `Anschreiben länger als eine Seite (${who})` : 'Anschreiben länger als eine Seite' },
  `Das Anschreiben ist voraussichtlich länger als eine Seite und druckt auf der nächsten weiter. ${TODO}Soll es auf eine Seite passen, kürzen Sie die Texte über „Anschreiben bearbeiten“.`,
)

export const returnLineNotice = (line: string): Notice => pageNotice(
  { code: 'page.return-line', level: 'warning', title: 'Rücksendeangabe zu lang' },
  `Die Rücksendeangabe über der Anschrift hat ${line.trim().length} Zeichen; im Fensterfeld passen rund ${RETURN_LINE_MAX} in zwei kleine Zeilen, der Rest würde abgeschnitten. ${TODO}Kürzen Sie den Namen oder die Anschrift des Vermieters (Einstellungen bzw. beim Objekt).`,
)

export function addressFieldNotice(who: string | null, lines: readonly string[]): Notice | null {
  const text = addressFieldWarning(lines, NOTICE_MARKS)
  const title = who ? `Anschrift zu lang für das Fensterfeld (${who})` : 'Anschrift zu lang für das Fensterfeld'
  return text === null ? null : pageNotice({ code: 'page.address-field', level: 'warning', title }, text)
}

export const senderNotice = (closed: boolean): Notice =>
  pageNotice({ code: 'page.sender', level: 'warning', title: 'Absender fehlt' }, senderMissingText(closed, NOTICE_MARKS))

export const ibanNotice = (closed: boolean): Notice =>
  pageNotice({ code: 'page.iban', level: 'warning', title: IBAN_MISSING_TITLE }, ibanMissingText(closed, NOTICE_MARKS))

export function takenConflictPageNotice(c: TakenConflict): Notice {
  const n = takenConflictNotice(c, NOTICE_MARKS)
  return pageNotice({ code: 'page.taken-step', level: 'warning', title: n.title, subject: { kind: 'tenancy', id: c.tenancyId } }, n.text)
}

export const creditMovedOutNotice = (who: string): Notice => pageNotice(
  { code: 'page.credit-moved-out', level: 'hint', title: `Eigener Text zum Guthaben gilt nicht nach dem Auszug (${who})` },
  creditMovedOutPageText(NOTICE_MARKS),
)

export const backPaymentDebitNotice = (who: string): Notice => pageNotice(
  { code: 'page.back-payment-debit', level: 'hint', title: `Eigener Text zur Nachzahlung gilt nicht bei Lastschrift (${who})` },
  backPaymentDebitPageText(NOTICE_MARKS),
)

export const paperBrowserNotice = (): Notice => pageNotice(
  { code: 'page.paper-browser', level: 'info', title: 'Briefpapier druckt dieser Browser nicht' },
  `Dieser Browser (etwa Safari) kann die Ränder nicht je Druckseite unterscheiden; mit Briefpapier stünde der Text der Folgeseiten im Kopf oder Fuß des Papiers. Gedruckt wird deshalb wie ohne Briefpapier: mit Seitenrand und Absender oben, die Fußzeile mit Kontakt und Bank nur, wenn sie eingeschaltet ist. ${TODO}Mit Briefpapier drucken Sie in einem aktuellen Chrome, Edge oder Firefox.`,
)

export function logoSpaceNotice(space: LogoSpace): Notice | null {
  const note = logoPrintNote(space, NOTICE_MARKS)
  return note ? pageNotice({ code: 'page.logo-space', level: 'info', title: note.title }, note.text) : null
}
