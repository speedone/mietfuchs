// Logik der Seite „Kontoauszug“ (#188, Teil 3): Vorauswahl aus dem Vorschlag, Entscheidungen, grüne Zeilen, Sätze.
import { describe, expect, test } from 'vitest'
import {
  accountLabelProblem, accountRemoveBlock, ambiguousTenancies, BANK_TARGET_OPTIONS, coverageText, foreignDaysView, noSuggestionText, openDaysText, refusedView, importDoneText, importPreviewText, decisionsOf, greenRows, initialRow, isUntouched, importDecisionsOf, lineHintOf, lineQuestionView, questionProblems, removePart, rowProblem, greenKinds, showsAmounts, untouchedWithoutSuggestion, addPart, changePart, SET_ASIDE_OPTIONS, targetOptionsFor, untouchedGreen, suggestionText, importBlockText, prefilledText,
  type BankRow,
} from './bankView'
import type { BankAccountInfo, BankImportQuestion, BankSuggestion, BankTransactionView } from './types'

const tx = (id: string, amountCents: number, suggestion: BankSuggestion | null = null): BankTransactionView => ({
  id, bookingDate: '2025-06-02', valueDate: null, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: 'DE02120300000000202051',
  ultimatePartyName: null, purpose: 'Miete Juni', reversal: false, setAside: null, openCents: amountCents, links: [], suggestion,
})
const green: BankSuggestion = { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete' }

// Systemprüfung: Nach dem Einlesen stand „4 Umsätze übernommen“, obwohl noch nichts gebucht ist. Durchsicht: Die Vorschau
// davor benutzt dasselbe Wort; beide Sätze entstehen aus den Zahlen der Antwort, nie aus dem Satz des Servers.
describe('Vorschau und Mitteilung beim Einlesen', () => {
  const sum = (stored: number, knownDays = 0, pending = 0) => ({ stored, knownDays, pending })
  test('Mitteilung: was geschah (eingelesen, nichts gebucht) und was als Nächstes zu tun ist', () => {
    expect(importDoneText(sum(4)))
      .toBe('4 Umsätze eingelesen, gebucht ist noch nichts. Ordnen Sie sie unter „Offene Umsätze“ zu und klicken Sie dort auf „Buchen“.')
    expect(importDoneText(sum(1, 3, 2)))
      .toBe('1 Umsatz eingelesen, gebucht ist noch nichts (3 Tage sind schon eingelesen, 2 Umsätze kommen mit dem Tagesauszug). Ordnen Sie ihn unter „Offene Umsätze“ zu und klicken Sie dort auf „Buchen“.')
  })
  test('Vorschau: dasselbe Wort, in der Zukunft', () => {
    expect(importPreviewText(sum(4))).toBe('4 Umsätze werden eingelesen; gebucht wird dabei noch nichts.')
    expect(importPreviewText(sum(1, 1, 1))).toBe('1 Umsatz wird eingelesen; gebucht wird dabei noch nichts (1 Tag ist schon eingelesen, 1 Umsatz kommt mit dem Tagesauszug).')
  })
  test('ohne neuen Umsatz: kein „übernommen“, kein nächster Schritt', () => {
    expect(importPreviewText(sum(0, 1))).toBe('0 Umsätze werden eingelesen (1 Tag ist schon eingelesen).')
    expect(importDoneText(sum(0, 1))).toBe('0 Umsätze eingelesen (1 Tag ist schon eingelesen).')
    expect(importPreviewText(sum(0))).toBe('0 Umsätze werden eingelesen.')
    expect(importDoneText(sum(0))).toBe('0 Umsätze eingelesen.')
  })
  test('#1018: ausgelassene Tage nennen den Beginn der nächsten Datei, in Vorschau, Mitteilung und unter „Konten“', () => {
    const openDays = { days: ['2025-06-05'], from: '2025-06-05' }
    const next = 'Noch nicht eingelesen ist der 05.06.2025. Laden Sie die nächste Datei ab dem 05.06.2025 herunter, sonst fehlen Umsätze.'
    for (const text of [importPreviewText({ ...sum(1), openDays }, true), importDoneText({ ...sum(0), openDays }, true), importDoneText({ ...sum(0), alreadyImportedOn: '2025-06-08', openDays }, true)]) expect(text).toContain(next)
    expect(openDaysText(openDays)).toBe(next)
    expect(openDaysText({ days: ['2025-06-05', '2025-06-08'], from: '2025-06-03' })).toBe('Noch nicht eingelesen sind der 05.06.2025 und der 08.06.2025. Laden Sie die nächste Datei ab dem 03.06.2025 herunter, sonst fehlen Umsätze.')
  })
  test('ein schon eingelesener Auszug nennt den Tag', () => {
    const known = { ...sum(0), alreadyImportedOn: '2026-11-13' }
    expect(importPreviewText(known)).toBe('Dieser Auszug wurde am 13.11.2026 schon eingelesen.')
    expect(importDoneText(known)).toBe('Dieser Auszug wurde am 13.11.2026 schon eingelesen.')
  })
})

describe('Vorauswahl', () => {
  test('Vorschlag wird zur Vorauswahl', () => {
    expect(initialRow(tx('x', 85000, green)).parts).toEqual([{ key: 'x:0', tenancyId: 't1', target: 'rent', amountCents: 85000 }])
    const existing = initialRow(tx('x', 85000, { ...green, target: { type: 'existingPayment', paymentId: 'p1' } }))
    expect(existing.parts).toEqual([{ key: 'x:0', tenancyId: 't1', target: 'existingPayment', refId: 'p1', amountCents: 85000 }])
    const deposit = initialRow(tx('x', 85000, { ...green, target: { type: 'existingDeposit', depositEntryId: 'd1' } }))
    expect(deposit.parts[0]).toEqual({ key: 'x:0', tenancyId: 't1', target: 'existingDeposit', refId: 'd1', amountCents: 85000 })
  })
  test('#308: ein Vorschlag mit Teilen wird zur Aufteilung, gelb und noch unberührt', () => {
    const split: BankSuggestion = {
      tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement' }, light: 'yellow', reason: 'Miete und Nachzahlung',
      parts: [{ amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }, { amountCents: 30000, target: { type: 'newPayment', kind: 'settlement' } }],
    }
    const row = initialRow(tx('x', 115000, split))
    expect(row.parts).toEqual([
      { key: 'x:0', tenancyId: 't1', target: 'rent', amountCents: 85000 },
      { key: 'x:v1', tenancyId: 't1', target: 'settlement', amountCents: 30000 },
    ])
    expect(isUntouched(row)).toBe(true)
    expect(decisionsOf([{ ...row, selected: true }])).toEqual([{ transactionId: 'x', parts: [
      { tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } },
      { tenancyId: 't1', amountCents: 30000, target: { type: 'newPayment', kind: 'settlement' } },
    ] }])
  })
  test('#693: der Monat aus dem Vorschlag steht am Teil und geht mit der Entscheidung; ohne ihn bleibt die Entscheidung wie bisher', () => {
    const named: BankSuggestion = { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' }, light: 'yellow', reason: 'Der Verwendungszweck nennt Juni 2025. Bitte prüfen Sie den Monat.' }
    const row = initialRow(tx('x', 85000, named))
    expect(row.parts).toEqual([{ key: 'x:0', tenancyId: 't1', target: 'rent', amountCents: 85000, month: '2025-06' }])
    expect(isUntouched(row)).toBe(true)
    expect(untouchedGreen([row])).toEqual([])
    expect(decisionsOf([{ ...row, selected: true }])).toEqual([{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' } }] }])
    // Von Hand: gesetzt, geleert, an einer anderen Art wirkungslos.
    const part = initialRow(tx('y', 85000, green)).parts[0]!
    const by = (over: Partial<typeof part>): BankRow => ({ tx: tx('y', 85000, green), selected: true, setAside: null, parts: [{ ...part, ...over }] })
    expect(decisionsOf([by({ month: '2025-01' })])[0]).toEqual({ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-01' } }] })
    expect(decisionsOf([by({})])[0]).toEqual({ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] })
    expect(decisionsOf([by({ month: '2025-01', target: 'settlement' })])[0]).toEqual({ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'settlement' } }] })
    // Ein Text, der kein Monat ist, macht die Zeile unbuchbar, statt still ohne Monat zu buchen.
    expect(rowProblem(by({ month: 'Juni' }))).toBe('Bitte prüfen Sie den Monat laut Verwendungszweck.')
    expect(decisionsOf([by({ month: 'Juni' })])).toEqual([])
    expect(rowProblem(by({ month: 'Juni', target: 'settlement' }))).toBeNull()
  })
  test('ohne Vorschlag ist nichts gewählt und die Zeile nicht buchbar', () => {
    const row = initialRow(tx('x', 85000))
    expect(row.parts).toEqual([{ key: 'x:0', tenancyId: null, target: null, amountCents: 85000 }])
    expect(rowProblem(row)).toBe('Bitte wählen Sie Mietverhältnis und Art.')
  })
})

describe('Entscheidungen', () => {
  test('nur ausgewählte, vollständige Zeilen werden Entscheidungen', () => {
    const a: BankRow = { ...initialRow(tx('a', 85000, green)), selected: true }
    const b: BankRow = { ...initialRow(tx('b', 85000, green)), selected: false }
    const c: BankRow = { ...initialRow(tx('c', 85000)), selected: true }
    expect(decisionsOf([a, b, c])).toEqual([{ transactionId: 'a', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] }])
  })
  test('Ziel erfasste Zahlung trägt die Kennung, Kaution die Art', () => {
    const row: BankRow = { tx: tx('a', 85000), selected: true, setAside: null, parts: [{ key: 'a:0', tenancyId: 't1', target: 'existingPayment', refId: 'p1', amountCents: 85000 }] }
    expect(decisionsOf([row])[0]).toEqual({ transactionId: 'a', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'existingPayment', paymentId: 'p1' } }] })
    const refund: BankRow = { tx: tx('b', -85000), selected: true, setAside: null, parts: [{ key: 'b:0', tenancyId: 't1', target: 'depositRefunded', amountCents: -85000 }] }
    expect(decisionsOf([refund])[0]).toEqual({ transactionId: 'b', parts: [{ tenancyId: 't1', amountCents: -85000, target: { type: 'deposit', kind: 'refunded' } }] })
    const handedOver = initialRow(tx('c', -85000, { tenancyId: 't1', target: { type: 'deposit', kind: 'handedOver' }, light: 'yellow', reason: '' }))
    expect(handedOver.parts[0]?.target).toBe('depositHandedOver')
    expect(decisionsOf([{ ...handedOver, selected: true }])[0]).toMatchObject({ parts: [{ target: { type: 'deposit', kind: 'handedOver' } }] })
  })
  test('aufgeteilt: zwei Teile; beiseitegelegt: der Grund', () => {
    const split: BankRow = { tx: tx('a', 150000), selected: true, setAside: null, parts: [
      { key: 'a:0', tenancyId: 't1', target: 'rent', amountCents: 80000 }, { key: 'a:1', tenancyId: 't2', target: 'rent', amountCents: 70000 },
    ] }
    expect(decisionsOf([split])[0]).toEqual({ transactionId: 'a', parts: [
      { tenancyId: 't1', amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } },
      { tenancyId: 't2', amountCents: 70000, target: { type: 'newPayment', kind: 'rent' } },
    ] })
    const aside: BankRow = { ...initialRow(tx('b', 100)), selected: true, setAside: 'transfer' }
    expect(decisionsOf([aside])).toEqual([{ transactionId: 'b', setAside: 'transfer' }])
  })
  test('grüne Zeilen', () => {
    expect(greenRows([tx('a', 1, green), tx('b', 1, { ...green, light: 'yellow' }), tx('c', 1)]).map((t) => t.id)).toEqual(['a'])
  })
})

describe('Auswahllisten', () => {
  test('Beschriftungen', () => {
    expect(Object.fromEntries(BANK_TARGET_OPTIONS.map((o) => [o.value, o.label]))).toEqual({
      rent: 'Miete', settlement: 'Nachzahlung oder Guthaben', claim: 'Forderung (Kleinreparatur, Schaden …)', depositReceived: 'Kaution erhalten', depositRefunded: 'Kaution zurückgezahlt', depositHandedOver: 'Kaution an den Erwerber übergeben',
      existingPayment: 'mit erfasster Zahlung verknüpfen', existingDeposit: 'mit erfasster Kautionsbuchung verknüpfen',
    })
    expect(SET_ASIDE_OPTIONS.map((o) => o.label)).toEqual(['Umbuchung zwischen eigenen Konten', 'gehört nicht zur Vermietung', 'Sonstiges'])
  })
  test('je Richtung nur die passenden Arten; verknüpfen nur mit Vorschlag, und der gewählte Wert steht immer darin', () => {
    expect(targetOptionsFor(tx('a', 85000)).map((o) => o.value)).toEqual(['rent', 'settlement', 'claim', 'depositReceived'])
    expect(targetOptionsFor(tx('a', -85000)).map((o) => o.value)).toEqual(['rent', 'settlement', 'depositRefunded'])
    // #1169: nur beim Ausgang und nur, wo eine Übergabe möglich ist
    expect(targetOptionsFor(tx('a', -85000), null, false, false, true).map((o) => o.value)).toEqual(['rent', 'settlement', 'depositRefunded', 'depositHandedOver'])
    expect(targetOptionsFor(tx('a', 85000), null, false, false, true).map((o) => o.value)).not.toContain('depositHandedOver')
    expect(targetOptionsFor(tx('a', 85000, { ...green, target: { type: 'existingPayment', paymentId: 'p1' } })).map((o) => o.value)).toContain('existingPayment')
  })
})

describe('Sätze', () => {
  const account = (coverage: BankAccountInfo['coverage']): BankAccountInfo => ({ id: 'a', iban: 'DE89', otherId: null, label: 'Giro', kind: 'mixed', rentalConfirmedAt: null, coverage, imports: [] })
  test('Satz zur Lückenlosigkeit', () => {
    expect(coverageText(account({ from: '2025-01-01', to: '2025-03-31' }))).toBe('Konto lückenlos eingelesen vom 01.01.2025 bis 31.03.2025.')
    expect(coverageText(account({ gapAfter: '2025-01-31', gapBefore: '2025-02-02' }))).toBe('Zwischen 31.01.2025 und 02.02.2025 fehlt ein Auszug oder die Salden schließen nicht an.')
    expect(coverageText(account({ gapAfter: '2025-06-08', gapBefore: '2025-06-10', overlapping: true }))).toBe('Zwei Auszüge überschneiden sich vom 08.06.2025 bis 10.06.2025, ihre Salden passen aber nicht zu den eingelesenen Umsätzen. Fehlt dort ein Umsatz, lesen Sie einen Auszug ein, der diese Tage ganz enthält, etwa den Monatsauszug. Steht einer doppelt da, nennt Mietfuchs ihn bei diesem Konto eigens, mit dem Auszug, den Sie dafür zurücknehmen.')
    // #1403: Der Import, der die Tage brachte, ist zurückgenommen
    const lost = (...days: string[]) => coverageText(account({ lost: { days, fileName: 'juni.xml' } }))
    expect(lost('2025-06-03')).toBe('Das Konto ist nicht lückenlos: Die Umsätze vom 03.06.2025 kamen aus einem Import, den Sie zurückgenommen haben. Lesen Sie „juni.xml“ noch einmal ein, die Datei enthält sie.')
    expect(lost('2025-06-03', '2025-06-04', '2025-06-09')).toMatch(/vom 03\.06\.2025, 04\.06\.2025 und 09\.06\.2025 kamen/)
    expect(lost('2025-06-03', '2025-06-04', '2025-06-09', '2025-06-15')).toMatch(/Die Umsätze von 4 Tagen zwischen 03\.06\.2025 und 15\.06\.2025 kamen/)
    expect(coverageText(account({ gapAfter: '2025-06-08', gapBefore: '2025-06-08', overlapping: true }))).toMatch(/überschneiden sich am 08\.06\.2025,/)
    // #1387: Mit einer Buchung in fremder Währung dazwischen ist das Konto nicht lückenlos
    const foreignDays = [{ day: '2025-02-09', count: 1 }]
    expect(coverageText({ ...account({ from: '2025-01-01', to: '2025-03-31' }), foreignDays })).toBe('Die Auszüge vom 01.01.2025 bis 31.03.2025 schließen aneinander an, aber es ist noch ein Hinweis zu fremder Währung offen.')
    expect(coverageText({ ...account({ from: '2025-01-01', to: '2025-03-31' }), foreignDays: [{ day: '2025-02-09', count: 1, done: true as const }] })).toMatch(/^Konto lückenlos/)
    expect(coverageText({ ...account({ from: '2025-02-10', to: '2025-03-31' }), foreignDays })).toMatch(/^Konto lückenlos/)
    // Der Tag liegt vor dem Auszug, in dessen Salden die Buchung steckt
    expect(coverageText({ ...account({ from: '2025-02-10', to: '2025-03-31' }), foreignDays: [{ day: '2025-02-09', count: 1, rest: { fromDate: '2025-02-10', toDate: '2025-02-28', cents: -4321 } }] })).toMatch(/noch ein Hinweis zu fremder Währung offen/)
    expect(importDoneText({ stored: 1, knownDays: 0, pending: 0, foreign: 1 })).toMatch(/ Eine Buchung in fremder Währung ist nicht dabei; der Hinweis dazu steht in der Karte „Konten“\.$/)
    expect(importDoneText({ stored: 0, knownDays: 0, pending: 0, foreign: 2 })).toMatch(/ 2 Buchungen in fremder Währung sind nicht dabei; die Hinweise dazu stehen in der Karte „Konten“\.$/)
    const rest = { fromDate: '2025-02-01', toDate: '2025-02-28', cents: -8642 }
    const plainLines = (days: Parameters<typeof foreignDaysView>[0]) => foreignDaysView(days)?.lines.map((l) => l.text.replace(/\u00a0/g, ' '))
    expect(foreignDaysView([])).toBeNull()
    expect(foreignDaysView(foreignDays)).toEqual({
      text: 'Ein Auszug zeigt einen Umsatz in fremder Währung, den Mietfuchs daraus nicht in Euro übernehmen konnte:',
      lines: [{ day: '2025-02-09', text: '09.02.2025: ein Umsatz, Betrag in Euro noch nicht bekannt' }],
      way: 'Gehört er zur Vermietung, sehen Sie zuerst nach, ob er unter „Offene Umsätze“ oder „Erledigte Umsätze“ schon in Euro dasteht. Fehlt er, erfassen Sie ihn von Hand mit dem Betrag in Euro: Mieteingänge im Mietkonto mit „+ Zahlung anlegen“, Ausgaben auf der Seite „Kosten“, wenn sie dort nicht schon als Kostenposition stehen. Klicken Sie danach auf „Erledigt“, ebenso, wenn er nicht zur Vermietung gehört. Ist der Betrag noch nicht bekannt, lesen Sie zuerst einen Auszug mit Anfangs- und Endsaldo (MT940 oder camt.053) ein: Er kann den Umsatz noch in Euro bringen.',
      done: [],
    })
    expect(plainLines([{ day: '2025-02-09', count: 1, rest }, { day: '2025-02-10', count: 2, rest }, { day: '2025-02-11', count: 1, rest: { ...rest, shared: true } }, { day: '2025-02-12', count: 1, done: true }])).toEqual([
      '09.02.2025: laut den Salden ein Ausgang von 86,42 €', '10.02.2025: 2 Umsätze, laut den Salden zusammen ein Ausgang von 86,42 €',
      '11.02.2025: ein Umsatz, laut den Salden mit den übrigen in fremder Währung vom 01.02.2025 bis 28.02.2025 zusammen ein Ausgang von 86,42 €'])
    expect(foreignDaysView([{ day: '2025-02-12', count: 1, done: true }])).toMatchObject({ lines: [], done: ['2025-02-12'] })
    // #1437: Der Auszug bringt nur seine Salden
    expect(importPreviewText({ stored: 0, knownDays: 2, pending: 0, balances: true })).toBe('0 Umsätze werden eingelesen (2 Tage sind schon eingelesen). Neu sind Anfangs- und Endsaldo: Damit prüft Mietfuchs, ob das Konto lückenlos eingelesen ist.')
    expect(importDoneText({ stored: 0, knownDays: 2, pending: 0, balances: true })).toBe('0 Umsätze eingelesen (2 Tage sind schon eingelesen). Anfangs- und Endsaldo sind jetzt gemerkt; ob das Konto lückenlos eingelesen ist, steht in der Karte „Konten“.')
    // #1409: abgelehnte Auszüge
    expect(importDoneText({ stored: 1, knownDays: 0, pending: 0, refused: 1 })).toMatch(/ Ein Auszug ist nicht übernommen; der Hinweis dazu steht in der Karte „Konten“\.$/)
    expect(importDoneText({ stored: 0, knownDays: 0, pending: 0, refused: 2 })).toMatch(/ 2 Auszüge sind nicht übernommen; die Hinweise dazu stehen in der Karte „Konten“\.$/)
    const refused = [{ id: 'r1', fileName: 'mai.zip', innerName: 'mai.xml', fromDate: '2025-05-01', toDate: '2025-05-31' }, { id: 'r2', fileName: 'tag.xml', innerName: null, fromDate: '2025-06-03', toDate: '2025-06-03' }]
    expect(refusedView(refused.slice(0, 1))).toMatchObject({ text: 'Diesen Auszug hat Mietfuchs nicht übernommen, weil Anfangssaldo, Umsätze und Endsaldo nicht zusammenpassten. Umsätze daraus können fehlen:', lines: [{ id: 'r1', text: '01.05.2025 bis 31.05.2025, aus „mai.xml“ in „mai.zip“' }] })
    expect(refusedView(refused).text).toMatch(/^Diese Auszüge hat/)
    expect(refusedView(refused).lines[1]?.text).toBe('03.06.2025, aus „tag.xml“')
    // #1384: Die Auszüge schließen an, aber in einem passen die Umsätze nicht zum Endsaldo
    const off = (differenceCents: number, toDate = '2025-06-30') => ({ unbalanced: { fromDate: '2025-06-01', toDate, fileName: 'juni.xml', differenceCents }, chain: { from: '2025-01-01', to: '2025-06-30' } })
    const way = ' Lesen Sie die Datei zuerst noch einmal ein: Das holt einen fehlenden Umsatz nach und ändert sonst nichts. Bleibt der Hinweis, sichern Sie Ihre Daten, lösen Sie die Zuordnungen dieses Auszugs mit „Lösen, Zahlung behalten“, nehmen Sie ihn unten mit „Zurücknehmen …“ zurück und lesen Sie ihn neu ein; die Anleitung „Kontoauszug einlesen und Mieteingänge zuordnen“ nennt die Schritte.'
    const plain = (a: BankAccountInfo) => coverageText(a).replace(/\u00a0/g, ' ')
    // Die Richtung der Differenz sagt nicht, ob etwas fehlt oder doppelt dasteht: Ein fehlender Ausgang macht sie positiv
    for (const cents of [-85000, 85000]) {
      expect(plain(account(off(cents)))).toBe(`Im Auszug vom 01.06.2025 bis 30.06.2025 („juni.xml“) weichen die eingelesenen Umsätze um 850,00 € von den Salden ab: Dort fehlt ein Umsatz, oder einer steht doppelt da.${way}`)
    }
    expect(plain(account(off(100, '2025-06-01')))).toMatch(/^Im Auszug vom 01\.06\.2025 \(„juni\.xml“\) weichen die eingelesenen Umsätze um 1,00 € von den Salden ab/)
    // Anhaltspunkt: der eine eingelesene Umsatz über genau den Betrag
    const hinted = (differenceCents: number, count: number) => { const o = off(differenceCents); return account({ ...o, unbalanced: { ...o.unbalanced, candidate: { bookingDate: '2025-06-09', count } } }) }
    expect(plain(hinted(85000, 2))).toBe(`Im Auszug vom 01.06.2025 bis 30.06.2025 („juni.xml“) weichen die eingelesenen Umsätze um 850,00 € von den Salden ab: Dort fehlt ein Umsatz, oder einer steht doppelt da. Ein Anhaltspunkt: Am 09.06.2025 steht ein Eingang über genau diesen Betrag zweimal mit demselben Text da. Prüfen Sie am Auszug Ihrer Bank, ob es wirklich zwei waren.${way}`)
    expect(plain(hinted(-85000, 3))).toMatch(/Am 09\.06\.2025 steht ein Ausgang über genau diesen Betrag 3-mal mit demselben Text da\. Prüfen Sie am Auszug Ihrer Bank, ob es wirklich 3 waren\. Lesen Sie/)
    // #1404: Der doppelte kam aus einer CSV-Datei; zurückzunehmen ist sie, nicht der Auszug
    const fromCsv = (count: number) => { const o = off(85000); return account({ ...o, unbalanced: { ...o.unbalanced, candidate: { bookingDate: '2025-06-09', count, fileName: 'umsaetze.csv' } } }) }
    expect(plain(fromCsv(2))).toBe('Im Auszug vom 01.06.2025 bis 30.06.2025 („juni.xml“) weichen die eingelesenen Umsätze um 850,00 € von den Salden ab: Am 09.06.2025 steht ein Eingang über genau diesen Betrag zweimal da, mindestens einmal aus „umsaetze.csv“. Prüfen Sie am Auszug Ihrer Bank, ob es wirklich zwei Zahlungen waren. Steht dort eine weniger, sichern Sie Ihre Daten, lösen Sie die Zuordnungen der Umsätze aus „umsaetze.csv“ mit „Lösen, Zahlung behalten“ und nehmen Sie diesen Import unten mit „Zurücknehmen …“ zurück. Lesen Sie danach zuerst „juni.xml“ und dann „umsaetze.csv“ neu ein. Fragt die Vorschau nach diesem Umsatz, antworten Sie „Das ist eine Zahlung“ oder „Nein, weglassen“. Löschen Sie zuletzt im Mietkonto die Zahlung, die doppelt erfasst ist.')
    expect(plain(fromCsv(3))).toMatch(/3-mal da, .* ob es wirklich 3 Zahlungen waren\./)
    expect(coverageText(account(off(-85000)))).not.toMatch(/lückenlos/)
    expect(coverageText({ ...account(off(-85000)), openLines: [{ id: 'o', bookingDate: '2025-06-03', amountCents: 85000, count: 1, fileName: 'juni.xml' }] })).toBe('Die Auszüge vom 01.01.2025 bis 30.06.2025 schließen aneinander an, aber es sind noch Umsätze offen.')
    expect(coverageText(account(null))).toBe('Ob das Konto lückenlos eingelesen ist, lässt sich erst mit Auszügen sagen, die Anfangs- und Endsaldo nennen.')
    for (const c of [null, { from: '2025-01-01', to: '2025-03-31' }]) expect(coverageText(account(c))).not.toMatch(/vollständig|GoBD|revisionssicher/)
  })
  test('Rückfragen brauchen Antworten, ein Mieteingang ein Mietverhältnis', () => {
    const questions = [
      { type: 'account' as const, iban: 'DE89', otherId: null },
      { type: 'entry' as const, key: 'k1', bookingDate: '2025-06-02', amountCents: 50000, counterpartyName: 'Neu', counterpartyIban: null, purpose: 'Miete' },
    ]
    expect(questionProblems(questions, {}).map((p) => p.field)).toEqual(['account:DE89', 'entry:k1'])
    // #769: Ohne „als Zahler merken“ ist das Mietverhältnis keine Pflicht („später zuordnen“); mit Haken schon.
    expect(questionProblems(questions, { 'account:DE89': { accept: true }, 'entry:k1': { as: 'rent' } })).toEqual([])
    expect(questionProblems(questions, { 'account:DE89': { accept: true }, 'entry:k1': { as: 'deposit', rememberPayer: false } })).toEqual([])
    expect(questionProblems(questions, { 'account:DE89': { accept: true }, 'entry:k1': { as: 'rent', rememberPayer: true } }).map((p) => p.text))
      .toEqual(['Zum Merken des Kontos wählen Sie bitte das Mietverhältnis zum Eingang vom 02.06.2025, oder nehmen Sie den Haken bei „Dieses Konto als Zahler merken“ weg.'])
    expect(questionProblems(questions, { 'account:DE89': { accept: true }, 'entry:k1': { as: 'private', rememberPayer: true } })).toEqual([])
    expect(questionProblems(questions, { 'account:DE89': { accept: true }, 'entry:k1': { as: 'rent', tenancyId: 't1' } })).toEqual([])
  })
})

describe('Durchsicht Teil 3', () => {
  test('#1512: nach dem Entfernen eines Teils steht bei einer Rückgabe mit Entgelt wieder der vorgeschlagene Betrag', () => {
    const target = { type: 'newPayment', kind: 'rent' } as const
    const row = initialRow(tx('a', -85350, { tenancyId: 't1', target, light: 'yellow', reason: '', parts: [{ amountCents: -85000, target }] }))
    expect(row.parts.map((p) => p.amountCents)).toEqual([-85000])
    expect(removePart(addPart(row, 'a:1'), 1).parts.map((p) => p.amountCents)).toEqual([-85000])
  })
  test('W1: nach dem Entfernen eines Teils trägt der übrige wieder den ganzen offenen Betrag', () => {
    const row: BankRow = { tx: tx('a', 85000), selected: true, setAside: null, parts: [
      { key: 'a:0', tenancyId: 't1', target: 'rent', amountCents: 60000 }, { key: 'a:1', tenancyId: 't2', target: 'rent', amountCents: 25000 },
    ] }
    expect(removePart(row, 1).parts).toEqual([{ key: 'a:0', tenancyId: 't1', target: 'rent', amountCents: 85000 }])
    expect(removePart(row, 0).parts).toEqual([{ key: 'a:1', tenancyId: 't2', target: 'rent', amountCents: 85000 }])
  })
  // #791: „+ weiterer Teil“ bei vollem erstem Teil ergab Teil 2 mit 0,00, der auch nach dem Kürzen von Teil 1 so blieb.
  test('ein neuer Teil folgt dem Rest, bis er selbst einen Betrag bekommt', () => {
    const start = initialRow(tx('a', 85000, green))
    const two = addPart(start, 'a:1')
    expect(two.parts.map((p) => p.amountCents)).toEqual([85000, 0])
    const cut = changePart(two, 0, { amountCents: 60000 })
    expect(cut.parts.map((p) => p.amountCents)).toEqual([60000, 25000])
    const own = changePart(cut, 1, { amountCents: 20000 })
    expect(changePart(own, 0, { amountCents: 50000 }).parts.map((p) => p.amountCents)).toEqual([50000, 20000])
    // Ein Teil mit Rest wird mit dem vollen Rest angelegt.
    expect(addPart(cut, 'a:2').parts.map((p) => p.amountCents)).toEqual([60000, 25000, 0])
    expect(addPart(own, 'a:2').parts.map((p) => p.amountCents)).toEqual([60000, 20000, 5000])
    // Ein unlesbarer Text im Folgeteil beendet das Folgen ebenso.
    const typed = changePart(cut, 1, { amountText: '2x' })
    expect(changePart(typed, 0, { amountCents: 40000 }).parts.map((p) => p.amountCents)).toEqual([40000, 25000])
  })
  test('ein Folgeteil bei einer Auszahlung trägt das Vorzeichen des Umsatzes', () => {
    const two = addPart(initialRow(tx('a', -30000)), 'a:1')
    expect(changePart(two, 0, { amountCents: -10000 }).parts.map((p) => p.amountCents)).toEqual([-10000, -20000])
  })
  // Durchsicht #791, SOLL 1: Teil 1 über den Umsatz hinaus ergab einen Folgeteil mit umgekehrtem Vorzeichen (−150,00),
  // angezeigt als „150,00“; erst der Server lehnte ab.
  test('der Folgeteil wird nie negativ, und ein Teil gegen das Vorzeichen des Umsatzes ist nicht buchbar', () => {
    const two = addPart(initialRow(tx('a', 85000, green)), 'a:1')
    const over = changePart(two, 0, { amountCents: 100000 })
    expect(over.parts.map((p) => p.amountCents)).toEqual([100000, 0])
    const pay = changePart(two, 0, { amountCents: -10000 })
    expect(rowProblem({ ...pay, parts: pay.parts.map((p) => ({ ...p, tenancyId: 't1', target: 'rent' as const })) })).toBe('Ein Teil hat ein anderes Vorzeichen als der Umsatz. Bitte prüfen Sie die Beträge.')
    const out = addPart(initialRow(tx('b', -30000)), 'b:1')
    expect(changePart(out, 0, { amountCents: -40000 }).parts.map((p) => p.amountCents)).toEqual([-40000, 0])
  })
  test('entfernt bei drei Teilen ein anderer Teil, rechnet der unberührte Folgeteil neu', () => {
    const three = addPart(changePart(addPart(initialRow(tx('a', 85000, green)), 'a:1'), 0, { amountCents: 50000 }), 'a:2')
    const set = changePart(three, 1, { amountCents: 20000 })
    expect(set.parts.map((p) => p.amountCents)).toEqual([50000, 20000, 15000])
    expect(removePart(set, 1).parts.map((p) => p.amountCents)).toEqual([50000, 35000])
    // Ein von Hand gesetzter Betrag bleibt.
    const own = changePart(set, 2, { amountCents: 10000 })
    expect(removePart(addPart(own, 'a:3'), 0).parts.map((p) => p.amountCents)).toEqual([20000, 10000, 55000])
  })
  test('W2: ein unlesbarer Betrag macht die Zeile unbuchbar', () => {
    const row: BankRow = { tx: tx('a', 85000), selected: true, setAside: null, parts: [
      { key: 'a:0', tenancyId: 't1', target: 'rent', amountCents: 60000, amountText: '60,0x' }, { key: 'a:1', tenancyId: 't2', target: 'rent', amountCents: 25000 },
    ] }
    expect(rowProblem(row)).toBe('Bitte prüfen Sie den Betrag eines Teils.')
    expect(decisionsOf([row])).toEqual([])
  })
  test('W3: „Alle grünen“ nimmt nur grüne Zeilen, die noch wie vorgeschlagen stehen', () => {
    const a = initialRow(tx('a', 85000, green))
    const b: BankRow = { ...initialRow(tx('b', 85000, green)), setAside: 'notRental' }
    const c: BankRow = { ...initialRow(tx('c', 85000, green)), parts: [{ ...initialRow(tx('c', 85000, green)).parts[0]!, tenancyId: 't2' }] }
    expect(untouchedGreen([a, b, c]).map((r) => r.tx.id)).toEqual(['a'])
  })
})

describe('Satz ohne Vorschlag (#769)', () => {
  const list = [{ id: 't1', label: 'Erika Beispiel, EG' }, { id: 't2', label: 'Erika Beispiel, Garage' }, { id: 't3', label: 'Max Muster, OG' }, { id: 't4', label: 'Zora Zeta, DG' }]
  const IN = 85000
  test('je Grund ein eigener Satz, gesiezt, mit den vorhandenen Wegen', () => {
    // #1374: Der Umsatz könnte zu einem Mietverhältnis gehören, dessen Objekt sich nicht rechnen lässt
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'unreadableStart', tenancyIds: ['t1'] } }, list)).toBe(`Kein Vorschlag: Die IBAN steht bei ${list[0]?.label}, und für dessen Objekt lässt sich nichts berechnen, weil bei einem Mietverhältnis der Einzug fehlt oder kein Datum ist. Tragen Sie ihn in den Stammdaten ein, oder wählen Sie das Mietverhältnis selbst.`)
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'noIban' } }, list)).toBe('Der Umsatz nennt keine IBAN. Bitte wählen Sie das Mietverhältnis.')
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'unknownIban' } }, list)).toBe('Diese IBAN steht bei keinem Mietverhältnis. Wählen Sie das Mietverhältnis aus; die IBAN tragen Sie in den Stammdaten beim Mietverhältnis unter „Weitere Angaben“ bei „Mieter-IBAN“ ein, dann erkennt Mietfuchs sie künftig.')
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'ambiguous', tenancyIds: ['t1', 't2'] } }, list))
      .toBe('Diese IBAN steht bei mehreren Mietverhältnissen: Erika Beispiel, EG; Erika Beispiel, Garage. Der Betrag entscheidet nicht eindeutig. Bitte wählen Sie. Wenn Sie ihn als Miete buchen, schlägt Mietfuchs einen späteren Eingang über genau denselben Betrag beim selben Mietverhältnis vor.')
  })
  test('ohne jedes Mietverhältnis rät der Satz, es anzulegen, statt aus einer leeren Auswahl zu wählen', () => {
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'unknownIban' } }, []))
      .toBe('Diese IBAN steht bei keinem Mietverhältnis. Legen Sie in den Stammdaten das Mietverhältnis an und tragen Sie die IBAN dort unter „Weitere Angaben“ bei „Mieter-IBAN“ ein, dann erkennt Mietfuchs sie.')
  })
  test('ab drei Mietverhältnissen nur die Zahl, die Auswahl der Zeile nennt sie', () => {
    expect(noSuggestionText({ amountCents: IN, noSuggestion: { reason: 'ambiguous', tenancyIds: ['t1', 't2', 't3', 't4'] } }, list))
      .toBe('Diese IBAN steht bei 4 Mietverhältnissen. Der Betrag entscheidet nicht eindeutig. Bitte wählen Sie. Wenn Sie ihn als Miete buchen, schlägt Mietfuchs einen späteren Eingang über genau denselben Betrag beim selben Mietverhältnis vor.')
    // Ein Ausgang ist nie Vorbild (#769, Stufe 3): ohne den Satz zum Merken.
    expect(noSuggestionText({ amountCents: -IN, noSuggestion: { reason: 'ambiguous', tenancyIds: ['t1', 't2', 't3', 't4'] } }, list))
      .toBe('Diese IBAN steht bei 4 Mietverhältnissen. Der Betrag entscheidet nicht eindeutig. Bitte wählen Sie.')
  })
  test('ein Ausgang rät nie zur „Mieter-IBAN“, sondern zum Beiseitelegen', () => {
    const text = 'Ausgang ohne Bezug zu einem Mietverhältnis. Gehört er nicht zur Vermietung, legen Sie ihn unter „Beiseitelegen“ beiseite.'
    expect(noSuggestionText({ amountCents: -4999, noSuggestion: { reason: 'unknownIban' } }, list)).toBe(text)
    expect(noSuggestionText({ amountCents: -4999, noSuggestion: { reason: 'noIban' } }, list)).toBe(text)
    expect(noSuggestionText({ amountCents: -4999, noSuggestion: { reason: 'unknownIban' } }, list)).not.toMatch(/Mieter-IBAN/)
  })
  test('ohne die Angabe ein neutraler Satz, ohne Behauptung über die IBAN', () => {
    expect(noSuggestionText({ amountCents: IN }, list)).toBe('Kein Mietverhältnis vorgeschlagen. Bitte wählen Sie das Mietverhältnis.')
  })
  test('nur bei „mehrdeutig“ gibt es bevorzugte Mietverhältnisse', () => {
    expect(ambiguousTenancies({ noSuggestion: { reason: 'ambiguous', tenancyIds: ['t3', 't1'] } }, list).map((t) => t.id)).toEqual(['t1', 't3'])
    expect(ambiguousTenancies({ noSuggestion: { reason: 'unknownIban' } }, list)).toEqual([])
    expect(ambiguousTenancies({}, list)).toEqual([])
  })
})

describe('Konto umbenennen und entfernen (#764)', () => {
  test('die Bezeichnung braucht Zeichen, höchstens 100, wie der Server', () => {
    expect(accountLabelProblem('Mietkonto')).toBeNull()
    expect(accountLabelProblem('   ')).toBe('Bitte geben Sie dem Konto eine Bezeichnung mit höchstens 100 Zeichen.')
    expect(accountLabelProblem('x'.repeat(101))).toBe('Bitte geben Sie dem Konto eine Bezeichnung mit höchstens 100 Zeichen.')
  })
  test('entfernen geht erst ohne Importe; sonst sagt der Satz, was zuerst zu tun ist', () => {
    const imp = { id: 'i1', fileName: 'juni.xml', format: 'camt.053', fromDate: '2025-06-01', toDate: '2025-06-30', importedAt: '2025-07-01T08:00:00Z' } as const
    expect(accountRemoveBlock({ imports: [] })).toBeNull()
    expect(accountRemoveBlock({ imports: [imp] })).toBe('Es hängt noch 1 eingelesener Auszug daran. Nehmen Sie zuerst alle Importe mit „Zurücknehmen …“ zurück; sind Umsätze daraus zugeordnet, lösen Sie diese Zuordnungen auf dieser Seite vorher.')
    expect(accountRemoveBlock({ imports: [imp, { ...imp, id: 'i2' }] })).toMatch(/^Es hängen noch 2 eingelesene Auszüge daran\./)
  })
})

describe('Mehrere Mietverhältnisse mit derselben IBAN (#769)', () => {
  const labels = [{ id: 't1', label: 'Erika Beispiel, Wohnung (Haus A)' }, { id: 't2', label: 'Erika Beispiel, Stellplatz 3 (Haus B)' }, { id: 't3', label: 'Erika Beispiel, Keller' }]
  const collective: BankSuggestion = {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow', reason: 'Betrag wie die Monatsmieten dieser Mietverhältnisse zusammen. Bitte prüfen Sie.',
    parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }, { tenancyId: 't2', amountCents: 5950, target: { type: 'existingPayment', paymentId: 'p2' } }],
  }
  test('Stufe 2: die Sammelüberweisung wird zur Aufteilung, jeder Teil mit seinem Mietverhältnis; gelb, also nicht bei den grünen', () => {
    const row = initialRow(tx('x', 90950, collective))
    expect(row.parts).toEqual([
      { key: 'x:0', tenancyId: 't1', target: 'rent', amountCents: 85000 },
      { key: 'x:v1', tenancyId: 't2', target: 'existingPayment', refId: 'p2', amountCents: 5950 },
    ])
    expect(decisionsOf([{ ...row, selected: true }])).toEqual([{ transactionId: 'x', parts: [
      { tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } },
      { tenancyId: 't2', amountCents: 5950, target: { type: 'existingPayment', paymentId: 'p2' } },
    ] }])
    expect(untouchedGreen([row])).toEqual([])
  })
  test('Stufe 2: der Grund nennt die Mietverhältnisse mit ihren Beschriftungen', () => {
    expect(suggestionText(tx('x', 90950, collective), labels)).toBe('Betrag wie die Monatsmieten von Erika Beispiel, Wohnung (Haus A) und Erika Beispiel, Stellplatz 3 (Haus B) zusammen. Bitte prüfen Sie.')
    const three: BankSuggestion = { ...collective, parts: [...(collective.parts ?? []), { tenancyId: 't3', amountCents: 3000, target: { type: 'newPayment', kind: 'rent' } }] }
    expect(suggestionText(tx('x', 93950, three), labels)).toBe('Betrag wie die Monatsmieten von Erika Beispiel, Wohnung (Haus A); Erika Beispiel, Stellplatz 3 (Haus B) und Erika Beispiel, Keller zusammen. Bitte prüfen Sie.')
    // Ohne eigene Mietverhältnisse der Teile (#308) und ohne Teile gilt der Satz des Servers.
    expect(suggestionText(tx('x', 85000, green), labels)).toBe('IBAN bekannt, Betrag wie Monatsmiete')
  })
})

describe('Gelb, weil der Betrag auch zu einem anderen Mietverhältnis gehören kann (#769, Nachprüfung 3)', () => {
  const labels = [{ id: 't1', label: 'Erika Beispiel, Wohnung' }, { id: 't2', label: 'Erika Beispiel, Stellplatz' }, { id: 't3', label: 'Erika Beispiel, Keller' }]
  const doubtful = (tenancyIds: string[]): BankSuggestion => ({
    tenancyId: 't3', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow',
    reason: 'IBAN bekannt, Betrag wie Monatsmiete. Die IBAN steht auch bei einem anderen Mietverhältnis, und der Betrag könnte zu diesem gehören, etwa als Miete eines anderen Monats, Kaution, Nachzahlung oder Rückstand. Bitte prüfen Sie.',
    doubt: { reason: 'IBAN bekannt, Betrag wie Monatsmiete', tenancyIds },
  })
  test('der Satz nennt das erste andere Mietverhältnis, bei mehreren „oder einem weiteren“', () => {
    expect(suggestionText(tx('x', 90950, doubtful(['t1'])), labels)).toBe('IBAN bekannt, Betrag wie Monatsmiete. Der Betrag könnte auch zu Erika Beispiel, Wohnung gehören. Bitte prüfen Sie.')
    expect(suggestionText(tx('x', 90950, doubtful(['t1', 't2'])), labels)).toBe('IBAN bekannt, Betrag wie Monatsmiete. Der Betrag könnte auch zu Erika Beispiel, Wohnung oder einem weiteren gehören. Bitte prüfen Sie.')
    // Unbekannte Beschriftung: der Satz des Servers.
    expect(suggestionText(tx('x', 90950, doubtful(['t9'])), labels)).toBe(doubtful(['t9']).reason)
  })
})

test('#763 M1: die vom Vorschlag bestimmte Abrechnung geht mit „Buchen“ mit, nur bei Art Abrechnung', () => {
  const row = initialRow(tx('u1', 5000, { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' }, light: 'yellow', reason: 'Betrag wie die offene Nachzahlung aus der Abrechnung 2025' }))
  const picked = { ...row, selected: true }
  const partsOf = (d: ReturnType<typeof decisionsOf>[number] | undefined) => (d && 'parts' in d ? d.parts : [])
  expect(partsOf(decisionsOf([picked])[0])[0]?.target).toEqual({ type: 'newPayment', kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' })
  const asRent = { ...picked, parts: row.parts.map((p) => ({ ...p, target: 'rent' as const })) }
  expect(partsOf(decisionsOf([asRent])[0])[0]?.target).toEqual({ type: 'newPayment', kind: 'rent' })
})

describe('Forderung als Ziel im Kontoauszug (#1035)', () => {
  test('Vorschlag mit Forderung wird ein Teil „Forderung“ mit Bestimmung, die Entscheidung trägt sie weiter', () => {
    const t = tx('x', 8000, { tenancyId: 't1', target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }, light: 'yellow', reason: 'Betrag wie die offene Forderung' })
    const row = { ...initialRow(t), selected: true }
    expect(row.parts[0]).toMatchObject({ target: 'claim', claim: 'kleinreparatur:k1' })
    expect(rowProblem(row)).toBeNull()
    expect(decisionsOf([row])).toEqual([{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 8000, target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' } }] }])
  })
  test('ohne gewählte Forderung nicht buchbar, mit Satz; nur bei einem Eingang angeboten', () => {
    const row = changePart(initialRow(tx('x', 8000)), 0, { tenancyId: 't1', target: 'claim' })
    expect(rowProblem(row)).toBe('Bitte wählen Sie bei „Für Forderung“, auf welche Forderung der Mieter gezahlt hat.')
    expect(targetOptionsFor(tx('x', 8000)).map((o) => o.value)).toContain('claim')
    expect(targetOptionsFor(tx('y', -8000)).map((o) => o.value)).not.toContain('claim')
    expect(BANK_TARGET_OPTIONS.find((o) => o.value === 'claim')?.label).toBe('Forderung (Kleinreparatur, Schaden …)')
  })
  test('#1119, S6: Mit einem Mietrückstand aus einem anderen Programm sagt die Art, dass er darunter steht', () => {
    const label = (cents: number, withArrears: boolean) => targetOptionsFor(tx('x', cents), null, true, withArrears).find((o) => o.value === 'claim')?.label
    expect(label(8000, true)).toBe('Sonstige Forderung (auch Mietrückstand aus einem anderen Programm)')
    expect(label(-8000, true)).toBe('Forderung: Erstattung des zu viel Gezahlten')
  })
  // Integrationsdurchsicht 0.27.0, S1 (#1086): Die Erstattung einer zu viel gezahlten Forderung ist ein Ausgang.
  test('Ausgang: „Forderung“ nur, wenn das Mietverhältnis eine zu viel gezahlte hat; der Satz sagt „erstatten“', () => {
    const options = targetOptionsFor(tx('y', -3000), null, true)
    expect(options.map((o) => o.value)).toEqual(['rent', 'settlement', 'claim', 'depositRefunded'])
    expect(options.find((o) => o.value === 'claim')?.label).toBe('Forderung: Erstattung des zu viel Gezahlten')
    expect(targetOptionsFor(tx('x', 8000), null, true).find((o) => o.value === 'claim')?.label).toBe('Forderung (Kleinreparatur, Schaden …)')
    const row = changePart(initialRow(tx('y', -3000)), 0, { tenancyId: 't1', target: 'claim' })
    expect(rowProblem(row)).toBe('Bitte wählen Sie bei „Für Forderung“, welche zu viel gezahlte Forderung Sie erstatten.')
    expect(decisionsOf([{ ...changePart(row, 0, { claim: 'kleinreparatur:k1' }), selected: true }])).toEqual([{ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: -3000, target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' } }] }])
  })
})

test('#1035 Durchsicht S2: ein anderes Mietverhältnis am Teil lässt die gewählte Forderung fallen', () => {
  const row = changePart(initialRow(tx('x', 8000)), 0, { tenancyId: 't1', target: 'claim', claim: 'kleinreparatur:k1' })
  expect(changePart(row, 0, { tenancyId: 't2' }).parts[0]?.claim).toBeUndefined()
  expect(changePart(row, 0, { tenancyId: 't1' }).parts[0]?.claim).toBe('kleinreparatur:k1')
})

test('Miete in einem anderen Programm (#1119): der Grund nennt den Weg', () => {
  const list = [{ id: 't1', label: 'Muster (EG)' }]
  expect(noSuggestionText({ amountCents: 80000, noSuggestion: { reason: 'rentElsewhere', tenancyIds: ['t1'] } }, list)).toMatch(/^Vermutlich eine Miete von Muster \(EG\)\. .*Beiseitelegen/)
  expect(noSuggestionText({ amountCents: -80000, noSuggestion: { reason: 'rentElsewhere', tenancyIds: ['t1'] } }, list)).toMatch(/^Vermutlich eine Rücklastschrift/)
})

describe('Rückfrage zu gleichen Zahlungen (#1449)', () => {
  const line = (over: Partial<Extract<BankImportQuestion, { type: 'line' }>>): Extract<BankImportQuestion, { type: 'line' }> => ({
    type: 'line', key: 'k', bookingDate: '2025-06-03', amountCents: 85000, count: 1, counterpartyName: 'Erika Beispiel', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'Auszug 1', other: null, ...over,
  })
  test('sagt, wie oft Mietfuchs die Zahlung schon hat', () => {
    expect(lineQuestionView(line({ counted: 2 })).text).toContain('Mietfuchs hat diese Zahlung schon 2-mal, diese Datei mitgerechnet.')
    expect(lineQuestionView(line({ counted: 2 })).hint).toContain('Eine Zahl von 2 bis 3.')
  })
  test('sagt, was einzutragen ist, wenn auf dem Konto mehr stehen, als die Dateien zeigen', () => {
    const problem = (extra: string) => questionProblems([line({ counted: 1, count: 2 })], { 'line:k': { extra } })[0]?.text
    expect(problem('4')).toBe('Bitte eine ganze Zahl von 1 bis 3. Stehen mehr auf Ihrem Konto, tragen Sie 3 ein; die übrigen kommen mit einer späteren Datei.')
    expect(problem('0')).toBe('Bitte eine ganze Zahl von 1 bis 3. Eine hat Mietfuchs schon, diese Datei mitgerechnet.')
    expect(problem('zwei')).toBe('Bitte eine ganze Zahl von 1 bis 3.')
    expect(problem('3')).toBeUndefined()
  })
  test('Zahlung eines Mieters neben der Tagessumme des Privaten: Gefragt wird, ob sie übernommen werden soll (#1459)', () => {
    const other = { counterpartyName: null, counterpartyIban: null, purpose: '', parts: 0, place: 'schon eingelesen, in der Tagessumme der privaten Umsätze' }
    const view = lineQuestionView(line({ other, privateSum: true }))
    expect(view.text).toContain('Soll sie einzeln übernommen werden?')
    expect(view.options).toEqual([{ separate: true, label: 'Ja, übernehmen' }, { separate: false, label: 'Nein, sie ist privat' }])
    // Nachzuzählen hilft hier nicht: Auf dem Konto steht die Miete einmal, und das ist richtig
    expect(lineHintOf([line({ other, privateSum: true })])).not.toContain('wie oft')
    expect(lineHintOf([line({ other, privateSum: true }), line({ counted: 1 })])).toContain('wie oft die Zahlung dort steht')
    const several = line({ other, privateSum: true, count: 2 })
    expect(lineQuestionView(several).field).toBe('Wie viele davon sollen einzeln übernommen werden?')
    expect(importDecisionsOf([several], { 'line:k': { extra: '2' } })).toEqual([{ type: 'line', key: 'k', separate: true, extra: 2 }])
  })
  test('Posten einer Sammelbuchung (#1570): Die Frage nennt sie, denn auf dem Konto steht der Betrag nicht für sich', () => {
    const other = { counterpartyName: 'Erika Beispiel', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'schon eingelesen', batchCents: 170300 }
    expect(lineQuestionView(line({ other, counted: 1 })).text).toBe('Dieser Umsatz steht an zwei Stellen. Ist es derselbe? Auf Ihrem Konto kann der Betrag in der Sammelbuchung über 1.703,00\u00a0€ stecken.')
    expect(lineQuestionView(line({ other, counted: 1, count: 2 })).text).toContain('in der Sammelbuchung über 1.703,00\u00a0€')
  })
  test('Summe hier, einzelne Beträge dort (#1570)', () => {
    const others = [85000, 85300].map((amountCents) => ({ counterpartyName: 'Erika Beispiel', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'schon eingelesen', amountCents }))
    const total = lineQuestionView(line({ amountCents: 170300, counterpartyName: null, counted: 0, others }))
    expect(total.places).toHaveLength(3)
    expect(total.places[0]).toBe('schon eingelesen: Erika Beispiel, Miete (850,00\u00a0€)')
    expect(total.options.map((o) => o.separate)).toEqual([false, true])
    const sum = { ...others[0]!, counterpartyName: null, purpose: 'Sammler', amountCents: 170300 }
    expect(lineQuestionView(line({ counted: 0, others: [sum] })).text).toContain('genau die Buchung über 1.703,00\u00a0€')
    // Mehrere gleiche: gefragt wird, wie viele dazukommen
    const twice = line({ counted: 0, count: 2, others: [sum] })
    expect(lineQuestionView(twice).field).toBe('Wie viele davon sind zusätzliche Zahlungen?')
    expect(importDecisionsOf([twice], { 'line:k': { extra: '0' } })).toEqual([{ type: 'line', key: 'k', separate: false }])
  })
  test('nennt bei einem Gegenstück in der Tagessumme nur die Stelle', () => {
    const place = 'schon eingelesen, in der Tagessumme der privaten Umsätze'
    const view = lineQuestionView(line({ other: { counterpartyName: null, counterpartyIban: null, purpose: '', parts: 0, place } }))
    expect(view.places).toEqual([place, 'Auszug 1: Erika Beispiel, Miete'])
    expect(view.options).toHaveLength(2)
  })
})

describe('Rückgabe einer Zahlung (#1512)', () => {
  const list = [{ id: 't1', label: 'Erika Beispiel, EG' }]
  const returned = (cents: number, rest?: true): BankTransactionView => ({ ...tx('r', cents), noSuggestion: { reason: 'returned', tenancyIds: ['t1'], ...(rest ? { rest } : {}) } })
  test('Rückfrage statt Vorschlag: Satz, vorgewähltes Mietverhältnis, Art offen', () => {
    expect(noSuggestionText(returned(-85000), list)).toMatch(/ging vermutlich zurück, aber keine erfasste Miete passt eindeutig/)
    expect(noSuggestionText(returned(-350, true), list)).toMatch(/^Rest einer Rückgabe, vermutlich das Entgelt der Bank/)
    expect(noSuggestionText(returned(85000), list)).toMatch(/Das ist keine Miete.*Kam ein Guthaben zurück, wählen Sie danach im Mietkonto bei der Zahlung unter „Für Abrechnung“ die Abrechnung/)
    expect(noSuggestionText({ ...tx('r', 85000), noSuggestion: { reason: 'returned', tenancyIds: ['t1'], recordedRentOn: '2025-06-05' } }, list)).toMatch(/Am 05\.06\.2025 ist eine Miete über denselben Betrag erfasst/)
    expect(noSuggestionText({ ...tx('r', -85000), reversal: true, noSuggestion: { reason: 'unknownIban' } }, list)).toMatch(/ging vermutlich zurück/)
    const row = initialRow(returned(-85000))
    expect([row.parts[0]?.tenancyId, row.parts[0]?.target, rowProblem(row)]).toEqual(['t1', null, 'Bitte wählen Sie Mietverhältnis und Art.'])
  })
  test('„Alle Ausgänge ohne Vorschlag beiseitelegen“ nimmt keine Rückgabe mit', () => {
    const plain: BankTransactionView = { ...tx('p', -5000), noSuggestion: { reason: 'unknownIban' } }
    // Nur im Zweck genannt und ohne IBAN: Das Kennzeichen kommt vom Server
    const named: BankTransactionView = { ...tx('n', -85000), noSuggestion: { reason: 'noIban', returned: true } }
    expect(untouchedWithoutSuggestion([initialRow(named)])).toEqual([])
    // #1558: Der Satz sagt, ob die IBAN fehlt oder nur bei keinem Mietverhältnis steht
    expect(noSuggestionText(named, list)).toBe('Eine Zahlung an Sie ging vermutlich zurück. Der Umsatz nennt keine IBAN. War es eine Miete, wählen Sie das Mietverhältnis und die Art „Miete“.')
    expect(noSuggestionText({ ...tx('u', -85000), reversal: true, noSuggestion: { reason: 'unknownIban' } }, list)).toBe('Eine Zahlung an Sie ging vermutlich zurück. Ihre IBAN steht bei keinem Mietverhältnis. War es eine Miete, wählen Sie das Mietverhältnis und die Art „Miete“.')
    expect(untouchedWithoutSuggestion([returned(-85000), { ...plain, id: 'q', reversal: true }, plain].map(initialRow)).map((r) => r.tx.id)).toEqual(['p'])
  })
  test('Entgelt der Bank: Gebucht wird nur die Miete, der Betrag steht da', () => {
    const target = { type: 'newPayment', kind: 'rent' } as const
    const row = initialRow(tx('r', -85350, { tenancyId: 't1', target, light: 'yellow', reason: 'x', parts: [{ amountCents: -85000, target }] }))
    expect(showsAmounts(row)).toBe(true)
    expect(decisionsOf([{ ...row, selected: true }])).toEqual([{ transactionId: 'r', parts: [{ tenancyId: 't1', amountCents: -85000, target }] }])
    expect(showsAmounts(initialRow(tx('a', 85000, green)))).toBe(false)
  })
})

test('#1517: Die Rückfrage zu „Alle grünen“ nennt je Art Anzahl und Betrag', () => {
  const linked: BankSuggestion = { tenancyId: 't1', target: { type: 'existingDeposit', depositEntryId: 'd' }, light: 'green', reason: 'x' }
  expect(greenKinds([tx('a', 85000, green), tx('b', 85000, linked), tx('c', 90000, green)].map(initialRow)).map((s) => s.replace(/\s/g, ' ')))
    .toEqual(['Miete: 2 Umsätze, 1.750,00 €', 'mit erfasster Kautionsbuchung verknüpfen: 1 Umsatz, 850,00 €'])
})

// #1524: Was vor „Einlesen“ noch fehlt, und was Mietfuchs schon eingetragen hat
describe('Einlesefenster: offene Stelle und eingetragene Vorschläge', () => {
  const account: BankImportQuestion = { type: 'account', iban: 'DE02120300000000202051', otherId: null }
  const entry = (key: string, suggested = false): BankImportQuestion => ({ type: 'entry', key, bookingDate: '2026-01-02', amountCents: 93000, counterpartyName: 'Anna Becker', counterpartyIban: null, purpose: '',
    ...(suggested ? { suggestion: { tenancyId: 't1', reason: 'Name und Betrag passen zu Anna Becker.' } } : {}) })
  const why = (questions: BankImportQuestion[], answers = {}, more = {}) => importBlockText({ columnsOpen: false, fileOpen: false, questions, answers, ...more })
  test('der Satz am Fuß nennt die wirklich offene Stelle', () => {
    expect(why([account], {}, { columnsOpen: true })).toBe('Bitte prüfen Sie zuerst die Spalten.')
    expect(why([], {}, { fileOpen: true })).toBe('Bitte beantworten Sie zuerst die Rückfragen zur Datei.')
    expect(why([entry('1', true), account], { 'entry:1': { as: 'rent', tenancyId: 't1' } })).toBe('Bitte wählen Sie noch unter „Konto“, ob DE02 1203 0000 0000 2020 51 Ihr Konto für Mieteingänge ist.')
    const accepted = { [`account:${'DE02120300000000202051'}`]: { accept: true } }
    expect(why([account, entry('1')], accepted)).toBe('Bitte sagen Sie noch, was der Eingang vom 02.01.2026 ist.')
    expect(why([account, entry('1'), entry('2')], accepted)).toBe('Bitte sagen Sie noch, was die 2 offenen Eingänge sind.')
    expect(why([entry('1')], { 'entry:1': { as: 'rent', rememberPayer: true } })).toMatch(/^Zum Merken des Kontos wählen Sie bitte das Mietverhältnis/)
    expect(why([])).toBe('In dieser Datei ist nichts einzulesen.')
  })
  test('eingetragene Vorschläge werden gezählt, solange sie unverändert sind', () => {
    const questions = [account, entry('1', true), entry('2', true), entry('3')]
    const kept = { as: 'rent' as const, tenancyId: 't1' }
    expect(prefilledText(questions, { 'entry:1': kept, 'entry:2': kept, 'entry:3': kept })).toMatch(/^2 Eingänge hat Mietfuchs schon beantwortet\. .*„Offene Umsätze“/)
    expect(prefilledText(questions, { 'entry:1': kept, 'entry:2': { as: 'private' } })).toMatch(/^Einen Eingang hat Mietfuchs schon beantwortet\./)
    expect(prefilledText(questions, { 'entry:1': { ...kept, tenancyId: 't2' } })).toBeNull()
  })
})
