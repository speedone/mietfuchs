import { describe, expect, test } from 'vitest'
import type { Payment } from './types'
import { rentWithoutRowQuestion, rentWithoutRowConfirm, rentRefundForm, emptyPaymentForm, withPaymentTenancy, hasSettlementPayments, kindChangeQuestion, newPaymentForm, paymentChangeBody, noRentYearText, PAYMENT_BANK_LOCK_HINT, PAYMENT_KIND_OPTIONS, PAYMENT_TENANCY_FIXED_HINT, paymentBody, paymentEditNotes, paymentFormHints, paymentTenancyOptions, paymentToForm, paymentUpdateBody, rentOutsideYear, editSavedText, rentWithoutRow, savedText, SETTLEMENT_OFFSET_HINT, offsetMissedText } from './paymentForm'

const ledger = { rows: [{ tenancyId: 't1', tenantName: 'Müller', unitName: 'EG' }] } as const
const tenancies = [
  { id: 't1', tenantName: 'Müller', unitId: 'u1' },
  { id: 't0', tenantName: 'Schmidt', unitId: 'u1' }, // ausgezogen, keine Zeile im Jahr
]
const unitName = (id: string) => (id === 'u1' ? 'EG' : '-')

describe('Zahlung anlegen: die Art (#280)', () => {
  test('Voreinstellung ist Miete, und jede Art steht in der Auswahl', () => {
    const form = emptyPaymentForm('t1', '2025-06-15')
    expect(form.kind).toBe('rent')
    expect(PAYMENT_KIND_OPTIONS.map((o) => o.value)).toEqual(['rent', 'settlement', 'tenantClaim'])
  })

  test('der Rumpf trägt die Art, ein Guthaben negativ', () => {
    const built = paymentBody({ ...emptyPaymentForm('t1', '2025-06-15'), amount: '-200,00', kind: 'settlement' })
    expect(built).toEqual({ body: { tenancyId: 't1', date: '2025-06-15', amountCents: -20000, kind: 'settlement', note: undefined } })
    expect(paymentBody({ ...emptyPaymentForm('t1', '2025-06-15'), amount: '800' })).toEqual({
      body: { tenancyId: 't1', date: '2025-06-15', amountCents: 80000, kind: 'rent', note: undefined },
    })
  })

  test('ohne Betrag, Datum oder Mietverhältnis kein Rumpf', () => {
    const fields = (form: Parameters<typeof paymentBody>[0]) => {
      const r = paymentBody(form)
      return 'problems' in r ? r.problems.map((p) => p.field) : []
    }
    expect(fields({ ...emptyPaymentForm('t1', '2025-06-15'), amount: '0' })).toEqual(['amount'])
    expect(fields({ ...emptyPaymentForm('', '2025-06-15'), amount: '1' })).toEqual(['tenancyId'])
    expect(fields({ ...emptyPaymentForm('t1', '15.06.2025'), amount: '1' })).toEqual(['date'])
    // #346, Schritt 3 (UI-Durchsicht M5): jede fehlende Angabe mit ihrem Feld, kein Sammelsatz.
    expect(fields({ ...emptyPaymentForm('', ''), amount: '' })).toEqual(['tenancyId', 'date', 'amount'])
  })

  test('Miete bietet die Zeilen des Mietkontos an, die Abrechnung auch ausgezogene Mieter', () => {
    expect(paymentTenancyOptions('rent', ledger, tenancies, unitName, '').map((o) => o.value)).toEqual(['t1'])
    expect(paymentTenancyOptions('settlement', ledger, tenancies, unitName, '')).toEqual([
      { value: 't1', label: 'Müller · EG' },
      { value: 't0', label: 'Schmidt · EG' },
    ])
    // Wer nach der Wahl zurück auf Miete stellt, sieht weiter, was gewählt ist.
    expect(paymentTenancyOptions('rent', ledger, tenancies, unitName, 't0').map((o) => o.value)).toEqual(['t1', 't0'])
  })

  test('die Bestätigung nennt Nachzahlung und Guthaben', () => {
    expect(savedText({ amountCents: 15000, kind: 'settlement' })).toMatch(/^Nachzahlung aus der Abrechnung über 150,00/)
    expect(savedText({ amountCents: -20000, kind: 'settlement' })).toMatch(/^Guthaben aus der Abrechnung über 200,00/)
    expect(savedText({ amountCents: 80000, kind: 'rent' })).toMatch(/^Zahlung über 800,00/)
    // Neunte Durchsicht (#991): nach „Anlegen“ heißt es „angelegt“, wie bei „Monate als bezahlt erfassen“
    expect(savedText({ amountCents: 80000, kind: 'rent' })).toMatch(/ angelegt\.$/)
    expect(savedText({ amountCents: 15000, kind: 'settlement' })).toMatch(/ angelegt\.$/)
    // Bedienwege (#991): Eine Zahlung in einem anderen Jahr verschwand nach dem Anlegen ohne Hinweis und wurde doppelt erfasst
    expect(savedText({ amountCents: 80000, kind: 'rent', date: '2026-01-03' }, 2025)).toMatch(/^Zahlung über 800,00\s€ angelegt\. Sie steht im Jahr 2026 und erscheint unter 2025 nicht\.$/)
    expect(savedText({ amountCents: 80000, kind: 'rent', date: '2025-01-03' }, 2025)).toMatch(/^Zahlung über 800,00\s€ angelegt\.$/)
  })
})

describe('Durchsicht von #280', () => {
  test('M1: bei einem Guthaben der Satz zur Verrechnung mit der Miete, volle Miete als Miete', () => {
    const form = { ...emptyPaymentForm('t1', '2025-06-15'), kind: 'settlement' as const }
    expect(paymentFormHints({ ...form, amount: '-200,00' })).toContain(SETTLEMENT_OFFSET_HINT)
    expect(SETTLEMENT_OFFSET_HINT).toMatch(/Miete in voller Höhe als „Miete“/)
    expect(SETTLEMENT_OFFSET_HINT).toMatch(/Guthaben mit Minus als „Abrechnung“/)
    expect(paymentFormHints({ ...form, amount: '150' })).not.toContain(SETTLEMENT_OFFSET_HINT)
    expect(paymentFormHints({ ...form, kind: 'rent', amount: '-200' })).toEqual([])
    // Der Grundsatz sagt nicht mehr, ein verrechnetes Guthaben sei allein mit Minus einzutragen.
    expect(paymentFormHints({ ...form, amount: '' }).join(' ')).not.toMatch(/verrechnetes Guthaben mit Minus/)
  })

  test('M2b: ohne Zeile im Mietkonto beginnt das Formular mit „Abrechnung“', () => {
    expect(newPaymentForm({ rows: [] }, '2026-03-01')).toMatchObject({ kind: 'settlement', tenancyId: '' })
    expect(newPaymentForm(null, '2026-03-01').kind).toBe('settlement')
    expect(newPaymentForm(ledger, '2025-03-01')).toMatchObject({ kind: 'rent', tenancyId: 't1' })
    expect(noRentYearText(2026)).toBe('In 2026 besteht kein Mietverhältnis; hier lassen sich nur Nachzahlungen oder Guthaben aus der Abrechnung erfassen.')
  })

  // Bedienwege (#991): Bei mehreren Mietern landete ein übersehener Betrag still beim ersten. Nur ein einziges
  // Mietverhältnis ist eindeutig und bleibt vorgewählt.
  test('mehrere Mietverhältnisse: eine neue Zahlung beginnt ohne Mieter, eines bleibt vorgewählt', () => {
    const two = { rows: [{ tenancyId: 't1' }, { tenancyId: 't2' }] }
    expect(newPaymentForm(two, '2025-03-01')).toMatchObject({ kind: 'rent', tenancyId: '' })
    expect(newPaymentForm(ledger, '2025-03-01').tenancyId).toBe('t1')
  })

  test('M2b: eine Miete für ein Mietverhältnis ohne Zeile wird erkannt, eine Abrechnung nicht', () => {
    expect(rentWithoutRow({ kind: 'rent', tenancyId: 't0' }, ledger)).toBe(true)
    expect(rentWithoutRow({ kind: 'settlement', tenancyId: 't0' }, ledger)).toBe(false)
    expect(rentWithoutRow({ kind: 'rent', tenancyId: 't1' }, ledger)).toBe(false)
    expect(rentWithoutRow({ kind: 'rent', tenancyId: '' }, ledger)).toBe(false)
  })

  test('#1288: Rückzahlung zu viel gezahlter Miete eines früheren Mieters: vorbelegt und ohne Rückfrage', () => {
    const l = { ...ledger, creditOnly: [{ tenancyId: 't0' }] }
    const form = rentRefundForm({ tenancyId: 't0', creditCents: 159000 }, '2026-02-20')
    expect(paymentBody(form)).toMatchObject({ body: { tenancyId: 't0', date: '2026-02-20', amountCents: -159000, kind: 'rent' } })
    expect(rentWithoutRow(form, l)).toBe(false)
    // Minus vergessen: gefragt wird nach der Rückzahlung, nicht nach der Art „Abrechnung“
    expect(rentWithoutRowConfirm({ ...form, amount: '200' }, l, 2026, 'Weg')).toMatchObject({ title: 'Rückzahlung? Dann mit Minus.', message: expect.stringMatching(/200,00\s€ .*„-200,00“/) })
    expect(rentWithoutRowConfirm({ ...form, amount: '200' }, ledger, 2026, 'Weg')).toMatchObject({ title: 'Miete ohne Mietverhältnis im Jahr?', message: rentWithoutRowQuestion(2026, 'Weg') })
    // Eine Einnahme und eine Rückzahlung ohne Guthaben fragen weiter
    expect(rentWithoutRow({ ...form, amount: '100,00' }, l)).toBe(true)
    expect(rentWithoutRow(form, ledger)).toBe(true)
    expect(savedText({ amountCents: -159000, kind: 'rent' })).toMatch(/^Rückzahlung über 1\.590,00\s€ angelegt\.$/)
  })

  test('N1: Zahlungen aus der Abrechnung zählen nach Vorhandensein, nicht nach Summe', () => {
    const payments = [
      { tenancyId: 't1', date: '2025-03-01', kind: 'settlement' as const },
      { tenancyId: 't1', date: '2025-04-01', kind: 'settlement' as const },
      { tenancyId: 't2', date: '2024-04-01', kind: 'settlement' as const },
      { tenancyId: 't2', date: '2025-04-01', kind: 'rent' as const },
    ]
    expect(hasSettlementPayments(payments, 2025)).toBe(true)
    expect(hasSettlementPayments(payments, 2025, 't1')).toBe(true)
    expect(hasSettlementPayments(payments, 2025, 't2')).toBe(false)
    expect(hasSettlementPayments(payments, 2026)).toBe(false)
  })
})

describe('Monat laut Verwendungszweck (#281)', () => {
  test('beim Erfassen: leer heißt nach gesetzlicher Reihenfolge, ein Monat geht mit, Unlesbares wird gemeldet', () => {
    const base = { ...emptyPaymentForm('t1', '2025-03-03'), amount: '800' }
    expect(base.designatedMonth).toBe('')
    expect(paymentBody(base)).toEqual({ body: { tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'rent', note: undefined } })
    expect(paymentBody({ ...base, designatedMonth: '2025-02' })).toEqual({
      body: { tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'rent', note: undefined, designatedMonth: '2025-02' },
    })
    const bad = paymentBody({ ...base, designatedMonth: 'Febr' })
    expect('problems' in bad ? bad.problems.map((p) => p.field) : []).toEqual(['designatedMonth'])
    // Eine Zahlung aus der Abrechnung gilt dem Saldo: Ein stehengebliebener Monat geht nicht mit.
    expect(paymentBody({ ...base, kind: 'settlement', designatedMonth: '2025-02' })).toEqual({
      body: { tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'settlement', note: undefined },
    })
  })

  test('an einer erfassten Zahlung: nur, was sich geändert hat; leer entfernt den Monat; Abrechnung ohne Monat', () => {
    const p = { kind: 'rent' as const, designatedMonth: '2025-02' }
    expect(paymentChangeBody(p, { kind: 'rent', month: '2025-02' })).toEqual({ body: {} })
    expect(paymentChangeBody(p, { kind: 'rent', month: '3.2025' })).toEqual({ body: { designatedMonth: '2025-03' } })
    expect(paymentChangeBody(p, { kind: 'rent', month: '' })).toEqual({ body: { designatedMonth: null } })
    expect(paymentChangeBody(p, { kind: 'settlement', month: '2025-02' })).toEqual({ body: { kind: 'settlement', designatedMonth: null } })
    expect(paymentChangeBody({ kind: 'rent' }, { kind: 'rent', month: '2025-04' })).toEqual({ body: { designatedMonth: '2025-04' } })
    expect(paymentChangeBody({ kind: 'settlement' }, { kind: 'rent', month: '' })).toEqual({ body: { kind: 'rent' } })
    const bad = paymentChangeBody(p, { kind: 'rent', month: '13.2025' })
    expect('problem' in bad && bad.problem).toMatch(/^Für Monat: /)
  })

  test('die Rückfrage vor dem Umstellen der Art beschreibt die Tilgung nach § 366 BGB', () => {
    const q = kindChangeQuestion({ date: '2025-03-03', amountCents: 80000 }, 'rent', '03.03.2025')
    expect(q.message).toContain('nach § 366 BGB')
    expect(q.message).not.toContain('von Januar an')
  })
})

describe('Zahlung berichtigen: Datum, Betrag, Notiz (#764)', () => {
  const saved: Payment = { id: 'p1', tenancyId: 't1', date: '2025-06-15', amountCents: 93000, kind: 'rent', note: 'Juni' }

  test('das Formular zeigt die gespeicherten Werte, der Betrag in deutscher Schreibweise', () => {
    expect(paymentToForm(saved)).toEqual({ tenancyId: 't1', date: '2025-06-15', amount: '930,00', note: 'Juni', kind: 'rent', designatedMonth: '', designatedSettlement: '', designatedClaim: '' })
    expect(paymentToForm({ ...saved, amountCents: -120050, note: undefined }).amount).toBe('-1.200,50')
  })

  test('ohne Änderung geht nichts hinaus', () => {
    expect(paymentUpdateBody(saved, paymentToForm(saved), { lockedAmountDate: false })).toEqual({ body: {} })
  })

  test('gesendet wird nur, was sich geändert hat; eine geleerte Notiz geht als null hinaus', () => {
    const form = { ...paymentToForm(saved), date: '2025-06-20', amount: '900', note: '' }
    expect(paymentUpdateBody(saved, form, { lockedAmountDate: false })).toEqual({ body: { date: '2025-06-20', amountCents: 90000, note: null } })
  })

  test('dieselbe Prüfung wie beim Anlegen, je Feld', () => {
    const form = { ...paymentToForm(saved), date: '', amount: '0' }
    const built = paymentUpdateBody(saved, form, { lockedAmountDate: false })
    expect('problems' in built && built.problems.map((p) => p.field)).toEqual(['date', 'amount'])
  })

  test('einem Kontoumsatz zugeordnet: Betrag und Datum bleiben, die Notiz nicht', () => {
    const form = { ...paymentToForm(saved), date: '2025-06-20', amount: '900', note: 'neu' }
    expect(paymentUpdateBody(saved, form, { lockedAmountDate: true })).toEqual({ body: { note: 'neu' } })
  })

  test('die Sperre nennt den Weg mit dem Wortlaut des Knopfs', () => {
    expect(paymentEditNotes({ fromBank: true })).toEqual([PAYMENT_TENANCY_FIXED_HINT, PAYMENT_BANK_LOCK_HINT])
    expect(PAYMENT_BANK_LOCK_HINT).toContain('„Lösen …“')
    expect(PAYMENT_BANK_LOCK_HINT).toContain('Reiter „Kontoauszug“')
    expect(paymentEditNotes({})).toEqual([PAYMENT_TENANCY_FIXED_HINT])
  })
})

describe('Zahlung berichtigen: Art, Monat, Jahr, Hinweise (#764, Nacharbeit)', () => {
  const saved: Payment = { id: 'p1', tenancyId: 't1', date: '2025-06-15', amountCents: 93000, kind: 'rent', note: 'Juni', designatedMonth: '2025-06' }
  const open = { lockedAmountDate: false }

  test('Art und Monat sind Teil des Fensters und gehen mit, wenn sie sich ändern', () => {
    const form = { ...paymentToForm(saved), designatedMonth: '2025-05' }
    expect(paymentUpdateBody(saved, form, open)).toEqual({ body: { designatedMonth: '2025-05' } })
    expect(paymentUpdateBody(saved, { ...paymentToForm(saved), designatedMonth: '' }, open)).toEqual({ body: { designatedMonth: null } })
    expect(paymentUpdateBody(saved, { ...paymentToForm(saved), kind: 'settlement' }, open)).toEqual({ body: { kind: 'settlement', designatedMonth: null } })
  })

  test('ein Text, der kein Monat ist, steht am Feld „Für Monat“', () => {
    const built = paymentUpdateBody(saved, { ...paymentToForm(saved), designatedMonth: 'bald' }, open)
    expect('problems' in built && built.problems.map((p) => p.field)).toEqual(['designatedMonth'])
  })

  test('Miete in ein Jahr ohne Mietverhältnis: Rückfrage wie beim Anlegen, nur wenn Datum oder Art sich ändern', () => {
    const t = { start: '2025-01-01', end: '2025-12-31' }
    expect(rentOutsideYear({ kind: 'rent', date: '2026-01-05' }, t)).toBe(true)
    expect(rentOutsideYear({ kind: 'rent', date: '2025-12-31' }, t)).toBe(false)
    expect(rentOutsideYear({ kind: 'settlement', date: '2026-01-05' }, t)).toBe(false)
    expect(rentOutsideYear({ kind: 'rent', date: '2024-12-31' }, { start: '2025-01-01', end: null })).toBe(true)
  })

  test('die Meldung nennt das Jahr, wenn die Zahlung aus der gezeigten Liste verschwindet', () => {
    expect(editSavedText({ date: '2026-01-05' }, 2025)).toBe('Zahlung gespeichert. Sie steht jetzt im Jahr 2026 und erscheint unter 2025 nicht mehr.')
    expect(editSavedText({ date: '2025-07-01' }, 2025)).toBe('Zahlung gespeichert.')
    expect(editSavedText({}, 2025)).toBe('Zahlung gespeichert.')
  })

  test('der Hinweis zur Sperre nennt den Weg mit den Beschriftungen des Reiters „Kontoauszug“', () => {
    expect(PAYMENT_BANK_LOCK_HINT).toContain('„Lösen …“')
    expect(PAYMENT_BANK_LOCK_HINT).toContain('„Lösen und Zahlung löschen“')
    expect(PAYMENT_BANK_LOCK_HINT).toContain('bei Bedarf aufgeteilt')
  })
})

// #763 M1: die bestimmte Abrechnung einer Zahlung der Art „Abrechnung“
test('#763: „Für Abrechnung“ geht nur an einer Zahlung der Art Abrechnung mit; Umstellen auf Miete entfernt sie', async () => {
  const { paymentBody, paymentChangeBody, settlementDesignationOptions, NO_SETTLEMENT_DESIGNATION } = await import('./paymentForm')
  const form = { tenancyId: 't1', date: '2026-03-10', amount: '50,00', note: '', kind: 'settlement' as const, designatedMonth: '', designatedSettlement: 'objekt:h|2025-01' }
  const built = paymentBody(form)
  expect('body' in built && built.body.designatedSettlement).toBe('objekt:h|2025-01')
  const rent = paymentBody({ ...form, kind: 'rent' })
  expect('body' in rent && rent.body.designatedSettlement).toBeUndefined()
  expect(paymentChangeBody({ kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' }, { kind: 'rent', month: '' })).toEqual({ body: { kind: 'rent', designatedSettlement: null } })
  expect(paymentChangeBody({ kind: 'settlement', designatedSettlement: 'objekt:h|2025-01' }, { kind: 'settlement', month: '', settlement: '' })).toEqual({ body: { designatedSettlement: null } })
  expect(paymentChangeBody({ kind: 'settlement' }, { kind: 'settlement', month: '' })).toEqual({ body: {} })
  const claims = [
    { tenancyId: 't1', designation: 'objekt:h|2024-01', label: 'Abrechnung 2024', openCents: 10000, dueCents: 10000 },
    { tenancyId: 't1', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: 0, dueCents: 5000 },
    { tenancyId: 't2', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: 700, dueCents: 700 },
  ]
  const opts = settlementDesignationOptions(claims, 't1', 'objekt:h|2023-01').map((o) => [o.value, o.label.replace(/ /g, ' ')])
  expect(opts).toEqual([['', NO_SETTLEMENT_DESIGNATION], ['objekt:h|2024-01', 'Abrechnung 2024 (offen 100,00 €)'], ['objekt:h|2025-01', 'Abrechnung 2025 (beglichen)'], ['objekt:h|2023-01', 'eine Abrechnung, die nicht mehr abgeschlossen ist']])
})

test('#790 dritte Durchsicht S3: ein Posten ohne eigenes Ergebnis steht nicht in „Für Abrechnung“', async () => {
  const { settlementDesignationOptions } = await import('./paymentForm')
  const claims = [{ tenancyId: 't1', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: -10000, dueCents: 0 }]
  expect(settlementDesignationOptions(claims, 't1', '').map((o) => o.value)).toEqual([''])
})

// Durchsicht des Zweigs, B4: Ergebnis 0 nach dem Wiederöffnen. Der Posten bleibt, solange eine zugeordnete Zahlung auf
// ihn zeigt; das Auswahlfeld zeigt ihn dann, statt „nicht mehr abgeschlossen“ zu behaupten.
test('B4: eine gespeicherte Zuordnung zu einem Posten mit Ergebnis 0 steht mit ihrem Namen da', async () => {
  const { settlementDesignationOptions, NO_SETTLEMENT_DESIGNATION } = await import('./paymentForm')
  const claims = [{ tenancyId: 't1', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: 11900, dueCents: 0 }]
  expect(settlementDesignationOptions(claims, 't1', 'objekt:h|2025-01').map((o) => [o.value, o.label.replace(/[\u00a0\u202f]/g, ' ')]))
    .toEqual([['', NO_SETTLEMENT_DESIGNATION], ['objekt:h|2025-01', 'Abrechnung 2025 (zurückzufordern 119,00 €)']])
  expect(settlementDesignationOptions(claims, 't1', '').map((o) => o.value)).toEqual([''])
  // Zweite Durchsicht 1: Zeigt eine Zahlung auf den Posten, lässt er sich auch neu wählen.
  expect(settlementDesignationOptions([{ tenancyId: 't1', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: 11900, dueCents: 0, designatedPayment: true }], 't1', '').map((o) => o.value)).toEqual(['', 'objekt:h|2025-01'])
})

test('B1: die Auswahl nennt einen Rest gegen das Ergebnis zurückzufordern bzw. zu erstatten', async () => {
  const { settlementDesignationOptions } = await import('./paymentForm')
  const claims = [
    { tenancyId: 't1', designation: 'objekt:h|2024-01', label: 'Abrechnung 2024', openCents: -20000, dueCents: 10000 },
    { tenancyId: 't1', designation: 'objekt:h|2025-01', label: 'Abrechnung 2025', openCents: 6900, dueCents: -5000 },
    { tenancyId: 't1', designation: 'objekt:h|2023-01', label: 'Abrechnung 2023', openCents: -12000, dueCents: -12000 },
  ]
  expect(settlementDesignationOptions(claims, 't1', '').slice(1).map((o) => o.label.replace(/[\u00a0\u202f]/g, ' ')))
    .toEqual(['Abrechnung 2024 (zu erstatten 200,00 €)', 'Abrechnung 2025 (zurückzufordern 69,00 €)', 'Abrechnung 2023 (offen 120,00 €)'])
})

// Durchsicht des Zweigs, B2: Eine zugeordnete Zahlung zählt ganz. Widerspricht ihre Richtung dem, was beim Posten ohne sie
// offen ist, fragt das Mietkonto vorher; die Rückzahlung eines zu viel ausgezahlten Guthabens fragt nicht.
test('B2: Rückfrage, wenn die Zahlung gegen den offenen Rest ihres Postens geht', async () => {
  const { designationDirectionQuestion } = await import('./paymentForm')
  const credit = { label: 'Abrechnung 2025', tenantName: 'Jonas Hartmann', openCents: -12000, payments: [] }
  const q = designationDirectionQuestion(credit, { amountCents: 5000 })
  expect(q?.confirmLabel).toBe('Trotzdem zuordnen')
  expect(q?.message.replace(/[\u00a0\u202f]/g, ' ')).toBe('Für die Abrechnung 2025 schulden Sie Jonas Hartmann noch 120,00 €. Die Zahlung von Jonas Hartmann über 50,00 € zählt dort ganz; danach schulden Sie Jonas Hartmann 170,00 €. Gehört sie zu einer anderen Abrechnung oder ist sie eine Miete, wählen Sie bei „Für Abrechnung“ eine andere oder keine. Wurde die Abrechnung nach dieser Zahlung wieder geöffnet und neu abgeschlossen, ist die Zuordnung richtig.')
  const back = { label: 'Abrechnung 2024', tenantName: 'Jonas Hartmann', openCents: 10000, payments: [] }
  expect(designationDirectionQuestion(back, { amountCents: -5000 })?.message.replace(/[\u00a0\u202f]/g, ' ')).toBe('Für die Abrechnung 2024 schuldet Jonas Hartmann Ihnen noch 100,00 €. Die Auszahlung an Jonas Hartmann über 50,00 € zählt dort ganz; danach schuldet Jonas Hartmann Ihnen 150,00 €. Gehört sie zu einer anderen Abrechnung oder ist sie eine Miete, wählen Sie bei „Für Abrechnung“ eine andere oder keine. Wurde die Abrechnung nach dieser Zahlung wieder geöffnet und neu abgeschlossen, ist die Zuordnung richtig.')
  const settled = { label: 'Abrechnung 2024', tenantName: 'Jonas Hartmann', openCents: 0, payments: [] }
  expect(designationDirectionQuestion(settled, { amountCents: 3000 })?.message).toContain('ist sie ausgeglichen')
  // In Richtung des Rests: keine Frage (Nachzahlung zahlen, Guthaben auszahlen, zu viel Ausgezahltes zurückzahlen).
  expect(designationDirectionQuestion(back, { amountCents: 10000 })).toBeNull()
  expect(designationDirectionQuestion(credit, { amountCents: -12000 })).toBeNull()
  expect(designationDirectionQuestion({ ...credit, openCents: 6900 }, { amountCents: 6900 })).toBeNull()
  // Beim Bearbeiten zählt der Rest ohne die Zahlung selbst: Die schon angerechnete Nachzahlung fragt nicht erneut.
  const paid = { ...back, openCents: 0, payments: [{ paymentId: 'n', date: '2026-03-01', cents: 10000 }] }
  expect(designationDirectionQuestion(paid, { id: 'n', amountCents: 10000 })).toBeNull()
  expect(designationDirectionQuestion(undefined, { amountCents: 10000 })).toBeNull()
})

// Zweite Durchsicht, 8: Übersteigt eine zugeordnete Zahlung in derselben Richtung den offenen Rest, wird der Überschuss zu
// erstatten bzw. zurückzufordern; das fragt vorher. Genau der Rest fragt nicht.
test('Zweite Durchsicht 8: Rückfrage, wenn die Zahlung den offenen Rest übersteigt', async () => {
  const { designationDirectionQuestion } = await import('./paymentForm')
  const back = { label: 'Abrechnung 2024', tenantName: 'Jonas Hartmann', openCents: 10000, payments: [] }
  expect(designationDirectionQuestion(back, { amountCents: 15000 })?.message.replace(/[\u00a0\u202f]/g, ' '))
    .toContain('Für die Abrechnung 2024 schuldet Jonas Hartmann Ihnen noch 100,00 €. Die Zahlung von Jonas Hartmann über 150,00 € zählt dort ganz; danach schulden Sie Jonas Hartmann 50,00 €.')
  const credit = { label: 'Abrechnung 2025', tenantName: 'Jonas Hartmann', openCents: -12000, payments: [] }
  expect(designationDirectionQuestion(credit, { amountCents: -15000 })?.message.replace(/[\u00a0\u202f]/g, ' ')).toContain('danach schuldet Jonas Hartmann Ihnen 30,00 €')
  expect(designationDirectionQuestion(back, { amountCents: 10000 })).toBeNull()
  expect(designationDirectionQuestion(back, { amountCents: 4000 })).toBeNull()
})

// #1013, Durchsicht S2: Eine Aufrechnung gegen einen Monat, der beim Versand schon bezahlt war, nennt das Mietkonto.
test('offsetMissedText nennt Monat und Betrag je Aufrechnung, die ins Leere ging', () => {
  expect(offsetMissedText([])).toBe(null)
  expect(offsetMissedText([{ month: '2026-01', cents: 60000 }])).toMatch(/^Die Aufrechnung für Januar 2026 ging ins Leere, der Monat war beim Versand schon bezahlt \(600,00\s€\)\./)
  expect(offsetMissedText([{ month: '2026-01', cents: 60000 }, { month: '2026-02', cents: 10000 }])).toMatch(/Januar 2026 \(600,00\s€\) und Februar 2026 \(100,00\s€\)/)
})

describe('Mietverhältnis wechseln (#1035, Durchsicht S2)', () => {
  test('die gewählte Forderung gehört zum bisherigen Mietverhältnis und fällt weg', () => {
    const form = { ...emptyPaymentForm('t1', '2026-03-10'), kind: 'tenantClaim' as const, designatedClaim: 'kleinreparatur:k1' }
    expect(withPaymentTenancy(form, 't2').designatedClaim).toBe('')
    expect(withPaymentTenancy(form, 't2').tenancyId).toBe('t2')
    expect(withPaymentTenancy(form, 't1').designatedClaim).toBe('kleinreparatur:k1')
  })
})
