// Hinweise der Seite Abrechnung gegliedert (#1014): Befund, „zu tun“, Begründung wie die Hinweise der Berechnung. Der
// Text bleibt Wort für Wort (die Erwartungen sind der Wortlaut vor #1014); unter vitest prüft `pageNotice` jeden Hinweis
// mit demselben Wächter wie der Server (`noticePartsProblems`) und wirft, so auch in jedem Test der Seite.
import { describe, expect, test } from 'vitest'
import type { Notice } from './types'
import { sentences } from '../../shared/noticeText.ts'
import { hasMarks, TODO } from '../../shared/noticeParts.ts'
import {
  addressFieldNotice, addressPageNotice, backPaymentDebitNotice, creditMovedOutNotice, ibanNotice, letterLongNotice, logoSpaceNotice,
  pageNotice, PAGE_NOTICE_STRICT, paperBrowserNotice, returnLineNotice, senderNotice, takenConflictPageNotice,
} from './pageNotices'
import { undistributedDeadlineNotice } from './undistributed'
import { BACK_PAYMENT_DEBIT_PAGE_TEXT, CREDIT_MOVED_OUT_PAGE_TEXT } from './letterForm'
import { IBAN_MISSING_CLOSED_TEXT, IBAN_MISSING_TEXT, SENDER_MISSING_CLOSED_TEXT, SENDER_MISSING_TEXT } from './letterView'
import { addressFieldWarning, addressNotice } from './landlord'
import { logoPrintNote } from './letterDesignView'
import { takenConflictNotice } from './prepaymentSteps'

const own = (t: string | undefined) => (t ? sentences(t).map((x) => x.trim()) : [])
function parts(n: Notice | null, todo: string | null): Notice {
  if (!n) return expect.fail('kein Hinweis')
  expect(n.finding?.trim(), `${n.code}: Befund`).toBeTruthy()
  expect(hasMarks(JSON.stringify(n)), `${n.code}: Marke`).toBe(false)
  expect([...own(n.finding), ...own(n.todo), ...own(n.reason)].sort(), `${n.code}: Sätze`).toEqual(own(n.text).sort())
  expect(n.todo ?? null, `${n.code}: zu tun`).toBe(todo)
  return n
}

describe('Hinweise der Seite Abrechnung (#1014)', () => {
  test('Anschrift nach dem Auszug und nach dem Abschluss', () => {
    const former = parts(addressPageNotice('former', 'Erika', 'EG', 't1'), 'Tragen Sie beim Mietverhältnis eine Anschrift für den Schriftverkehr ein.')
    expect(former).toMatchObject({ code: 'page.address', level: 'warning', title: 'Anschrift nach dem Auszug fehlt', subject: { kind: 'tenancy', id: 't1' } })
    expect(former.text).toBe('Erika ist ausgezogen; gedruckt würde die Anschrift der Wohnung EG. Tragen Sie beim Mietverhältnis eine Anschrift für den Schriftverkehr ein. Die Frist nach § 556 Abs. 3 BGB läuft auch gegenüber dem bisherigen Mieter; gewahrt ist sie nur, wenn ihm die Abrechnung rechtzeitig zugeht, und an die geräumte Wohnung geschickt erreicht sie ihn in der Regel nicht.')
    expect(former.text).toBe(addressNotice('former', 'Erika', 'EG').text)
    const outdated = parts(addressPageNotice('outdated', 'Erika', 'EG', 't1'), 'Soll die neue im Anschriftfeld stehen, öffnen Sie die Abrechnung wieder und schließen sie erneut ab.')
    expect(outdated.subject).toBeUndefined()
    expect(outdated.text).toBe('Die Anschrift von Erika lautet heute anders als beim Abschluss. Gedruckt wird die eingefrorene Anschrift. Soll die neue im Anschriftfeld stehen, öffnen Sie die Abrechnung wieder und schließen sie erneut ab.')
  })

  test('Anschreiben zu lang, Rücksendeangabe, Anschriftfeld', () => {
    const long = parts(letterLongNotice('Erika, EG'), 'Soll es auf eine Seite passen, kürzen Sie die Texte über „Anschreiben bearbeiten“.')
    expect(letterLongNotice(null).title).toBe('Anschreiben länger als eine Seite')
    expect([long.title, long.text]).toEqual(['Anschreiben länger als eine Seite (Erika, EG)', 'Das Anschreiben ist voraussichtlich länger als eine Seite und druckt auf der nächsten weiter. Soll es auf eine Seite passen, kürzen Sie die Texte über „Anschreiben bearbeiten“.'])
    const back = parts(returnLineNotice('x'.repeat(130)), 'Kürzen Sie den Namen oder die Anschrift des Vermieters (Einstellungen bzw. beim Objekt).')
    expect(back.text).toMatch(/^Die Rücksendeangabe über der Anschrift hat 130 Zeichen; im Fensterfeld passen rund \d+ in zwei kleine Zeilen, der Rest würde abgeschnitten\. Kürzen Sie den Namen oder die Anschrift des Vermieters \(Einstellungen bzw\. beim Objekt\)\.$/)
    const lines = ['Erika Mustermann', 'Eine sehr lange Zeile mit einem Zusatz, der nicht mehr in das Feld passt', 'c/o Hausverwaltung', 'Hauptstr. 5', 'Hinterhaus', '12345 Musterstadt']
    const field = parts(addressFieldNotice('Erika, EG', lines), 'Kürzen Sie die Anschrift.')
    expect([field.title, field.text]).toEqual(['Anschrift zu lang für das Fensterfeld (Erika, EG)', addressFieldWarning(lines)])
    expect(field.text).toMatch(/^Die Zeile „Eine sehr lange Zeile .*“ ist länger als rund 45 Zeichen und bricht um; im Anschriftfeld passen 6 Zeilen, was darüber hinausgeht, wird im Druck abgeschnitten\. Kürzen Sie die Anschrift\.$/)
    expect(addressFieldNotice(null, lines)?.title).toBe('Anschrift zu lang für das Fensterfeld')
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(parts(addressFieldNotice('Erika, EG', many), 'Kürzen Sie die Anschrift.').text).toBe('Die Anschrift hat 7 Zeilen; im Anschriftfeld passen 6, was darüber hinausgeht, wird im Druck abgeschnitten. Kürzen Sie die Anschrift.')
    expect(addressFieldNotice('Erika, EG', ['a', 'b'])).toBeNull()
  })

  test('Absender und Bankverbindung, offen und abgeschlossen', () => {
    expect(parts(senderNotice(false), 'Tragen Sie Ihren Namen in den Einstellungen unter „Name des Vermieters“ ein oder, nur für dieses Objekt, in den Stammdaten beim Objekt.').text).toBe(SENDER_MISSING_TEXT)
    expect(parts(senderNotice(true), 'Absender und Unterschrift sind mit der Abrechnung eingefroren: Bitte wieder öffnen, Ihren Namen eintragen und erneut abschließen.').text).toBe(SENDER_MISSING_CLOSED_TEXT)
    expect(SENDER_MISSING_TEXT).toBe('Im Anschreiben steht kein Name des Vermieters: Gedruckt werden weder Absender noch Unterschrift. Eine Anpassung der Vorauszahlungen nach § 560 Abs. 4 BGB braucht Textform, und dafür muss die Person des Erklärenden genannt sein (§ 126b BGB). Tragen Sie Ihren Namen in den Einstellungen unter „Name des Vermieters“ ein oder, nur für dieses Objekt, in den Stammdaten beim Objekt.')
    expect(senderNotice(false)).toMatchObject({ code: 'page.sender', level: 'warning', title: 'Absender fehlt' })
    expect(parts(ibanNotice(false), 'Tragen Sie die IBAN in den Einstellungen ein oder, nur für dieses Objekt, in den Stammdaten beim Objekt. Zahlt der Mieter bar oder per Lastschrift, ändern Sie stattdessen den Satz zur Nachzahlung über „Anschreiben bearbeiten“.').text).toBe(IBAN_MISSING_TEXT)
    expect(parts(ibanNotice(true), 'Der Satz ist mit der Abrechnung eingefroren: Bitte wieder öffnen, die IBAN eintragen und erneut abschließen, oder nennen Sie dem Mieter das Konto auf anderem Weg.').text).toBe(IBAN_MISSING_CLOSED_TEXT)
    expect(IBAN_MISSING_CLOSED_TEXT).toBe('Das abgeschlossene Anschreiben bittet um Überweisung der Nachzahlung, nennt aber kein Konto. Der Satz ist mit der Abrechnung eingefroren: Bitte wieder öffnen, die IBAN eintragen und erneut abschließen, oder nennen Sie dem Mieter das Konto auf anderem Weg.')
    expect(ibanNotice(false)).toMatchObject({ code: 'page.iban', level: 'warning', title: 'Bankverbindung fehlt' })
  })

  test('übernommene Stufe weicht ab, beide Fassungen', () => {
    const base = { tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', takenFrom: '2026-05', takenCents: 5000, newCents: 6000, newFrom: '2026-05', stageGone: false }
    const todo = 'Passen Sie die Stufe in den Stammdaten beim Mietverhältnis an, oder wählen Sie über „Anschreiben bearbeiten“ Betrag und Monat.'
    for (const c of [base, { ...base, newFrom: '2026-07', stageGone: true }]) {
      const n = parts(takenConflictPageNotice(c), todo)
      expect([n.title, n.text]).toEqual([takenConflictNotice(c).title, takenConflictNotice(c).text])
      expect(n).toMatchObject({ code: 'page.taken-step', subject: { kind: 'tenancy', id: 't1' } })
    }
  })

  test('eigene Texte, die nicht gelten', () => {
    expect(parts(creditMovedOutNotice('Erika, EG'), 'Soll Ihr Wortlaut auch hier stehen: Text für „Guthaben nach dem Auszug“ anpassen, in den Einstellungen unter „Anschreiben zur Abrechnung“ oder unter „Mehr“ mit „Vorlage für dieses Objekt bearbeiten“.').text).toBe(CREDIT_MOVED_OUT_PAGE_TEXT)
    expect(creditMovedOutNotice('Erika, EG')).toMatchObject({ code: 'page.credit-moved-out', level: 'hint', title: 'Eigener Text zum Guthaben gilt nicht nach dem Auszug (Erika, EG)' })
    expect(parts(backPaymentDebitNotice('Erika, EG'), 'Soll Ihr Wortlaut auch hier stehen: Text für „Nachzahlung bei Lastschrift“ anpassen, in den Einstellungen unter „Anschreiben zur Abrechnung“, unter „Mehr“ mit „Vorlage für dieses Objekt bearbeiten“ oder beim Mieter mit „Anschreiben bearbeiten“.').text).toBe(BACK_PAYMENT_DEBIT_PAGE_TEXT)
    expect(backPaymentDebitNotice('Erika, EG')).toMatchObject({ code: 'page.back-payment-debit', level: 'hint' })
  })

  test('Druck: Briefpapier im Browser, Platz für das Logo', () => {
    const paper = parts(paperBrowserNotice(), 'Mit Briefpapier drucken Sie in einem aktuellen Chrome, Edge oder Firefox.')
    expect([paper.code, paper.level, paper.title]).toEqual(['page.paper-browser', 'info', 'Briefpapier druckt dieser Browser nicht'])
    expect(paper.text).toBe('Dieser Browser (etwa Safari) kann die Ränder nicht je Druckseite unterscheiden; mit Briefpapier stünde der Text der Folgeseiten im Kopf oder Fuß des Papiers. Gedruckt wird deshalb wie ohne Briefpapier: mit Seitenrand und Absender oben, die Fußzeile mit Kontakt und Bank nur, wenn sie eingeschaltet ist. Mit Briefpapier drucken Sie in einem aktuellen Chrome, Edge oder Firefox.')
    for (const space of ['none', 'small'] as const) {
      const n = parts(logoSpaceNotice(space), 'Den Rand oben ändern Sie im Fenster „Logo und Briefpapier“: in den Einstellungen, für ein einzelnes Objekt auf der Seite Abrechnung unter „Mehr“.')
      expect([n.code, n.level, n.title, n.text]).toEqual(['page.logo-space', 'info', logoPrintNote(space)?.title, logoPrintNote(space)?.text])
    }
    expect(logoSpaceNotice(null)).toBeNull()
  })

  test('Abrechnungsfrist und nicht verteilte Kosten: ganz Befund', () => {
    const n = parts(undistributedDeadlineNotice({ cents: 10000, items: ['Heizung'], errors: [], deadline: '2026-12-31' }), null)
    expect(n.finding).toBe(n.text)
    expect(n.text).toMatch(/^Kosten von 100,00\s€ \(„Heizung“\) sind noch nicht auf die Mieter verteilt\. Die Abrechnung muss den Mietern bis zum 31\.12\.2026 zugehen/)
  })

  test('Wächter: unter vitest scharf, ein schlecht gegliederter Hinweis wirft', () => {
    expect(PAGE_NOTICE_STRICT).toBe(true)
    expect(() => pageNotice({ code: 'page.x', level: 'warning', title: 'X' }, `${TODO}Tragen Sie es ein.`)).toThrow(/Befund ist leer/)
    expect(() => pageNotice({ code: 'page.x', level: 'warning', title: 'X' }, 'Befund. Tragen Sie es ein.')).toThrow(/Aufforderung im Befund/)
  })
})
