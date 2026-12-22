// Karte „Sonstige Forderungen“ im Mietkonto (#1035, #900): Auswahl je Jahr, Stand und das vorbelegte Formular.
import { describe, expect, it } from 'vitest'
import { claimDesignationOptions, paymentFormHints, paymentKindOptions, paymentBody, paymentChangeBody, PAYMENT_KIND_OPTIONS, rowKindOptions, savedText } from './paymentForm'
import { arrearsOffsetHint, claimLabelOf, claimsFolderIntro, otherClaimsIntro, claimsLedgerYear, claimsTotalText, claimTargetText, claimPaymentFormOf, claimRowView, depositClaimOptions, otherClaimsForYear, tenantClaimsOf, limitationText } from './tenantClaimsView'
import type { TenantClaimView } from './types'

const plain = (s: string): string => s.replace(/\u00a0/g, ' ')
const claim = (over: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'kleinreparatur:k1', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', kind: 'smallRepair',
  label: 'Kleinreparatur: Hahn vom 01.03.2025', date: '2025-03-01', amountCents: 8000, paidCents: 0, openCents: 8000, payments: [], costItemId: 'k1', ...over,
})

describe('Sonstige Forderungen (#1035)', () => {
  it('zeigt offene und im Jahr berührte, nicht längst beglichene', () => {
    const paid = claim({ designation: 'kleinreparatur:k2', paidCents: 8000, openCents: 0, payments: [{ paymentId: 'p', date: '2025-04-01', cents: 8000 }] })
    expect(otherClaimsForYear([claim(), paid], 2026).map((c) => c.designation)).toEqual(['kleinreparatur:k1'])
    expect(otherClaimsForYear([claim(), paid], 2025).map((c) => c.designation)).toEqual(['kleinreparatur:k1', 'kleinreparatur:k2'])
  })
  it('Stand: offen, beglichen, zu viel gezahlt; Zahlungen mit Tag', () => {
    expect(plain(claimRowView(claim()).badge.text)).toBe('offen 80,00 €')
    expect(claimRowView(claim()).badge.tone).toBe('red')
    const done = claimRowView(claim({ paidCents: 8000, openCents: 0, payments: [{ paymentId: 'p', date: '2025-04-01', cents: 8000 }] }))
    expect(done.badge).toEqual({ text: 'beglichen', tone: 'green' })
    expect(plain(done.paid ?? '')).toBe('gezahlt 80,00 € am 01.04.2025')
    expect(plain(claimRowView(claim({ openCents: -500 })).badge.text)).toBe('zu viel gezahlt, zu erstatten 5,00 €')
  })
  // #1083: Was die Kaution getilgt hat, heißt so, in Mietkonto und Unterlagen.
  it('Stand: mit der Kaution verrechnet, ganz oder zum Teil; die Zeile nennt die Verrechnung', () => {
    const deposit = { paymentId: 'k', date: '2026-05-01', cents: 5000, fromDeposit: true as const }
    const own = { paymentId: 'p', date: '2026-05-03', cents: 3000 }
    const whole = claimRowView(claim({ paidCents: 8000, openCents: 0, payments: [{ ...deposit, cents: 8000 }] }))
    expect(whole.badge).toEqual({ text: 'mit der Kaution verrechnet', tone: 'green' })
    expect(plain(whole.paid ?? '')).toBe('mit der Kaution verrechnet 80,00 € am 01.05.2026')
    const mixed = claimRowView(claim({ paidCents: 8000, openCents: 0, payments: [deposit, own] }))
    expect(mixed.badge).toEqual({ text: 'beglichen, teils mit der Kaution verrechnet', tone: 'green' })
    expect(plain(mixed.paid ?? '')).toBe('mit der Kaution verrechnet 50,00 € am 01.05.2026, gezahlt 30,00 € am 03.05.2026')
    // Offen bleibt offen, auch wenn ein Teil aus der Kaution kam.
    expect(plain(claimRowView(claim({ paidCents: 5000, openCents: 3000, payments: [deposit] })).badge.text)).toBe('offen 30,00 €')
  })
  // Durchsicht #1083 S4: Reihenfolge umgekehrt, und ein abgelöster Rückstand bleibt abgelöst, auch mit Verrechnung darauf.
  it('Stand: erst gezahlt, dann verrechnet; abgelöst bleibt abgelöst', () => {
    const own = { paymentId: 'p', date: '2026-04-03', cents: 3000 }
    const deposit = { paymentId: 'k', date: '2026-05-01', cents: 5000, fromDeposit: true as const }
    const v = claimRowView(claim({ paidCents: 8000, openCents: 0, payments: [own, deposit] }))
    expect(plain(v.paid ?? '')).toBe('gezahlt 30,00 € am 03.04.2026, mit der Kaution verrechnet 50,00 € am 01.05.2026')
    expect(v.badge.text).toBe('beglichen, teils mit der Kaution verrechnet')
    expect(claimRowView(claim({ openCents: 0, payments: [deposit], superseded: true })).badge).toEqual({ text: 'abgelöst', tone: 'neutral' })
  })
  // Durchsicht #1083 S1: „Im Mietkonto öffnen“ führt in das Jahr, in dem sich zuletzt etwas tat; offene stehen dort ohnehin.
  it('Jahr für das Mietkonto: das späteste Jahr einer Forderung oder Zahlung', () => {
    expect(claimsLedgerYear([claim({ date: '2023-02-01' }), claim({ date: '2022-05-01', payments: [{ paymentId: 'p', date: '2024-01-03', cents: 1 }] })])).toBe(2024)
    expect(claimsLedgerYear([])).toBeNull()
  })
  // Bedienprüfung #1083: Wer den Ordner eines Mieters öffnet, will wissen, was er insgesamt noch schuldet.
  it('Summe im Ordner des Mieters: offen ohne abgelöste, zu viel gezahlt getrennt; ohne beides nichts', () => {
    expect(plain(claimsTotalText([claim({ openCents: 2500 }), claim({ openCents: 60000 }), claim({ openCents: 0 }), claim({ openCents: 90000, superseded: true })]) ?? '')).toBe('Noch offen: 625,00 €')
    expect(plain(claimsTotalText([claim({ openCents: 2500 }), claim({ openCents: -500 })]) ?? '')).toBe('Noch offen: 25,00 €. Zu viel gezahlt, zu erstatten: 5,00 €')
    expect(plain(claimsTotalText([claim({ openCents: -500 })]) ?? '')).toBe('Zu viel gezahlt, zu erstatten: 5,00 €')
    expect(claimsTotalText([claim({ openCents: 0 })])).toBeNull()
  })
  it('„Zahlung anlegen“ belegt Art, Forderung und offenen Rest vor; ohne Rest keins', () => {
    expect(claimPaymentFormOf(claim({ openCents: 3000 }), '2026-01-10')).toEqual({
      tenancyId: 't1', date: '2026-01-10', amount: '30,00', note: 'Kleinreparatur: Hahn vom 01.03.2025', kind: 'tenantClaim', designatedMonth: '', designatedClaim: 'kleinreparatur:k1',
    })
    expect(claimPaymentFormOf(claim({ openCents: 0 }), '2026-01-10')).toBeNull()
    // In Raten vereinbart: der fällige Teil, nicht der ganze Rest
    expect(claimPaymentFormOf(claim({ installmentPlanId: 'r', installmentSuggestedCents: 2000 }), '2026-01-10')?.amount).toBe('20,00')
  })
  it('zu viel gezahlt: „Erstattung anlegen“ belegt den negativen Betrag vor, gespeichert als Erstattung', () => {
    const refund = claimPaymentFormOf(claim({ openCents: -3000 }), '2026-01-10') ?? expect.unreachable()
    expect(refund).toEqual({
      tenancyId: 't1', date: '2026-01-10', amount: '-30,00', note: 'Erstattung: Kleinreparatur: Hahn vom 01.03.2025', kind: 'tenantClaim', designatedMonth: '', designatedClaim: 'kleinreparatur:k1',
    })
    const body = paymentBody(refund)
    expect('body' in body && body.body.amountCents).toBe(-3000)
    expect(plain(savedText({ amountCents: -3000, kind: 'tenantClaim' }))).toBe('Erstattung auf die Forderung über 30,00 € angelegt.')
  })
  it('Beschriftung an der Zahlung und Form der Antwort', () => {
    const claims = { claims: [claim()], stale: [] }
    expect(claimLabelOf(claims, { tenancyId: 't1', designatedClaim: 'kleinreparatur:k1' })).toBe('Kleinreparatur: Hahn vom 01.03.2025')
    expect(claimLabelOf(claims, { tenancyId: 't2', designatedClaim: 'kleinreparatur:k1' })).toBeNull()
    expect(tenantClaimsOf(null)).toBeNull()
    expect(tenantClaimsOf(claims)).toBe(claims)
    // #1035 K1: ohne geladene Forderungen neutral, nicht „gibt es nicht mehr“.
    expect(claimTargetText(claims, { tenancyId: 't1', designatedClaim: 'kleinreparatur:k1' })).toBe('für Kleinreparatur: Hahn vom 01.03.2025')
    expect(claimTargetText(claims, { tenancyId: 't2', designatedClaim: 'kleinreparatur:k1' })).toBe('für eine Forderung, die es so nicht mehr gibt')
    expect(claimTargetText(null, { tenancyId: 't1', designatedClaim: 'kleinreparatur:k1' })).toBe('für eine Forderung')
  })
})

describe('Formular „Zahlung anlegen“ mit Art „Forderung“ (#1035)', () => {
  const base = { tenancyId: 't1', date: '2026-01-10', amount: '30,00', note: '', kind: 'tenantClaim' as const, designatedMonth: '2026-01' }
  it('verlangt die Forderung, schickt keinen Monat und keine Abrechnung mit', () => {
    const missing = paymentBody(base)
    expect('problems' in missing && missing.problems.map((p) => p.field)).toEqual(['designatedClaim'])
    expect(paymentBody({ ...base, designatedClaim: 'kleinreparatur:k1', designatedSettlement: 'objekt:o|2025-01' })).toEqual({
      body: { tenancyId: 't1', date: '2026-01-10', amountCents: 3000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' },
    })
    expect(plain(savedText({ amountCents: 3000, kind: 'tenantClaim' }))).toBe('Zahlung auf die Forderung über 30,00 € angelegt.')
  })
  it('Auswahl „Für Forderung“: nur offene des Mietverhältnisses, die gewählte bleibt sichtbar', () => {
    const list = [claim(), claim({ designation: 'kleinreparatur:k2', openCents: 0 }), claim({ designation: 'kleinreparatur:k3', tenancyId: 't2' })]
    expect(claimDesignationOptions(list, 't1', '').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1'])
    expect(claimDesignationOptions(list, 't1', 'kleinreparatur:k2').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1', 'kleinreparatur:k2'])
    expect(claimDesignationOptions(list, 't1', 'kleinreparatur:weg').at(-1)).toEqual({ value: 'kleinreparatur:weg', label: 'eine Forderung, die es so nicht mehr gibt' })
    // Integrationsdurchsicht 0.27: eine zu viel gezahlte steht zur Wahl (für die Erstattung) und sagt, dass zu erstatten ist.
    expect(claimDesignationOptions([claim({ openCents: -3000 })], 't1', '').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1'])
    const over = claimDesignationOptions([claim({ openCents: -3000 })], 't1', 'kleinreparatur:k1').at(-1)
    expect(plain(over?.label ?? '')).toBe('Kleinreparatur: Hahn vom 01.03.2025 (zu viel gezahlt, zu erstatten 30,00 €)')
  })
  // Integrationsdurchsicht 0.27.0, K4 und S1: Im Kontoauszug zahlt ein Eingang nur auf eine offene Forderung, ein Ausgang
  // erstattet nur eine zu viel gezahlte. Die gewählte bleibt sichtbar.
  it('Auswahl „Für Forderung“ im Kontoauszug: Eingang nur offene, Ausgang nur zu viel gezahlte', () => {
    const list = [claim(), claim({ designation: 'kleinreparatur:k2', openCents: -3000 }), claim({ designation: 'kleinreparatur:k3', openCents: 0 })]
    expect(claimDesignationOptions(list, 't1', '', 'in').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1'])
    expect(claimDesignationOptions(list, 't1', '', 'out').map((o) => o.value)).toEqual(['', 'kleinreparatur:k2'])
    expect(claimDesignationOptions(list, 't1', 'kleinreparatur:k1', 'out').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1', 'kleinreparatur:k2'])
    expect(claimDesignationOptions(list, 't1', '').map((o) => o.value)).toEqual(['', 'kleinreparatur:k1', 'kleinreparatur:k2'])
  })
  it('Umstellen der Art: auf „Forderung“ nur mit Forderung, weg davon entfernt sie', () => {
    expect(paymentChangeBody({ kind: 'rent', designatedMonth: '2026-01' }, { kind: 'tenantClaim', month: '' })).toEqual({ problem: 'Für Forderung: Wählen Sie, auf welche Forderung der Mieter gezahlt hat.' })
    expect(paymentChangeBody({ kind: 'rent', designatedMonth: '2026-01' }, { kind: 'tenantClaim', month: '', claim: 'kleinreparatur:k1' })).toEqual({ body: { kind: 'tenantClaim', designatedMonth: null, designatedClaim: 'kleinreparatur:k1' } })
    expect(paymentChangeBody({ kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }, { kind: 'rent', month: '' })).toEqual({ body: { kind: 'rent', designatedClaim: null } })
    expect(paymentChangeBody({ kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }, { kind: 'tenantClaim', month: '' })).toEqual({ body: {} })
  })
  it('in der Zeile der Tabelle keine Forderung ohne Auswahl (Durchsicht des Entwurfs S9)', () => {
    expect(rowKindOptions('rent').map((o) => o.value)).toEqual(['rent', 'settlement'])
    expect(rowKindOptions('tenantClaim').map((o) => o.value)).toEqual(PAYMENT_KIND_OPTIONS.map((o) => o.value))
  })
})

describe('Gespeicherte Forderungen (#900)', () => {
  const arrears = claim({ designation: 'forderung:f1', kind: 'arrears', label: 'Mietrückstand aus einem anderen Programm: Stand vom 30.04.2026', costItemId: undefined, claimId: 'f1' })
  it('auf einen Mietrückstand aus einem anderen Programm wird hier nichts gezahlt', () => {
    expect(claimPaymentFormOf(arrears, '2026-05-01')).toBeNull()
    expect(claimDesignationOptions([arrears], 't1', '').map((o) => o.value)).toEqual([''])
    expect(depositClaimOptions([arrears], 't1', '').map((o) => o.value)).toEqual([''])
  })
  it('mit der Angabe am Objekt (payable) lässt er sich zahlen und mit der Kaution verrechnen, dort nur unter „Mietrückstand“ (#1119)', () => {
    const payable = { ...arrears, payable: true as const, openCents: 90000 }
    const damage = claim({ designation: 'forderung:f2', kind: 'damage', openCents: 5000 })
    expect(claimPaymentFormOf(payable, '2026-05-01')).toMatchObject({ kind: 'tenantClaim', designatedClaim: 'forderung:f1', amount: '900,00' })
    expect(claimDesignationOptions([payable], 't1', '').map((o) => o.value)).toEqual(['', 'forderung:f1'])
    expect(depositClaimOptions([payable, damage], 't1', '', 'rent').map((o) => o.value)).toEqual(['', 'forderung:f1'])
    expect(depositClaimOptions([payable, damage], 't1', '', 'damage').map((o) => o.value)).toEqual(['', 'forderung:f2'])
    expect(depositClaimOptions([arrears, damage], 't1', '', 'rent').map((o) => o.value)).toEqual([''])
    expect(arrearsOffsetHint([payable], 't1')).toMatch(/wählen Sie ihn bei „Für Forderung“/)
    expect(arrearsOffsetHint([payable], 't1', 'forderung:f1')).toBeNull()
  })
  it('ein abgelöster Mietrückstand heißt „abgelöst“, nicht „beglichen“ (Durchsicht S1)', () => {
    expect(claimRowView({ ...arrears, openCents: 0, superseded: true }).badge).toEqual({ text: 'abgelöst', tone: 'neutral' })
  })
  it('der Hinweis beim Verrechnen mit Mietrückstand steht nur bei offenem, nicht abgelöstem Rückstand (Durchsicht M1)', () => {
    expect(arrearsOffsetHint([arrears], 't1')).toMatch(/mindert ihn nicht/)
    expect(arrearsOffsetHint([{ ...arrears, superseded: true }], 't1')).toBeNull()
    expect(arrearsOffsetHint([arrears], 't2')).toBeNull()
  })
  it('eine gespeicherte Wahl bleibt sichtbar, auch beglichen oder verschwunden', () => {
    const damage = claim({ designation: 'forderung:f2', kind: 'damage', openCents: 0, label: 'Schaden: Fleck vom 10.05.2026' })
    expect(depositClaimOptions([damage], 't1', 'forderung:f2').map((o) => o.label)).toEqual(['keine Forderung', 'Schaden: Fleck vom 10.05.2026'])
    expect(depositClaimOptions([], 't1', 'forderung:weg').map((o) => o.label)).toEqual(['keine Forderung', 'eine Forderung, die es so nicht mehr gibt'])
    expect(depositClaimOptions([claim({ designation: 'forderung:f3', kind: 'key', openCents: 9000, label: 'Schlüssel: Haustür vom 01.06.2026' })], 't1', '').map((o) => plain(o.label)))
      .toEqual(['keine Forderung', 'Schlüssel: Haustür vom 01.06.2026 (offen 90,00 €)'])
  })
})

// #1071: Verjährung an der Forderung
it('limitationText: § 548 mit Tag und Grundlage, vor der Rückgabe, beide Wege, Rückstand, abgelaufen', () => {
  expect(limitationText(undefined, '2026-08-01')).toBeNull()
  expect(limitationText({ rule: 'return', returnFrom: '2026-06-20', returnBasis: 'returned', returnUntil: '2026-12-20', regularUntil: null }, '2026-08-01'))
    .toEqual({ text: 'Verjährt mit Ablauf des 20.12.2026: sechs Monate nach der Rückgabe der Wohnung am 20.06.2026 (§ 548 Abs. 1 BGB).', soon: false })
  expect(limitationText({ rule: 'return', returnFrom: '2026-06-30', returnBasis: 'end', returnUntil: '2026-12-30', regularUntil: null }, '2026-11-01'))
    .toEqual({ text: 'Verjährt mit Ablauf des 30.12.2026: sechs Monate nach dem Mietende am 30.06.2026 (§ 548 Abs. 1 BGB). Ist die Wohnung an einem anderen Tag zurückgegeben worden, tragen Sie ihn am Mietverhältnis ein.', soon: true })
  expect(limitationText({ rule: 'return', returnFrom: null, returnBasis: null, returnUntil: null, regularUntil: null }, '2026-08-01')?.text)
    .toBe('Verjährt sechs Monate nach der Rückgabe der Wohnung (§ 548 Abs. 1 BGB); die Frist beginnt erst mit der Rückgabe.')
  expect(limitationText({ rule: 'either', returnFrom: '2026-06-30', returnBasis: 'end', returnUntil: '2026-12-30', regularUntil: '2029-12-31' }, '2026-08-01')?.text)
    .toMatch(/^Betrifft die Forderung den Zustand der Wohnung, verjährt sie mit Ablauf des 30\.12\.2026 \(§ 548 Abs\. 1 BGB\), sonst mit Ablauf des 31\.12\.2029 \(§§ 195, 199 BGB\)\./)
  expect(limitationText({ rule: 'regular', returnFrom: null, returnBasis: null, returnUntil: null, regularUntil: null }, '2026-08-01')?.text)
    .toBe('Verjährt je Monat drei Jahre nach Ende des Jahres, in dem die Miete fällig war (§§ 195, 199 BGB).')
  const past = limitationText({ rule: 'return', returnFrom: '2026-01-31', returnBasis: 'returned', returnUntil: '2026-07-31', regularUntil: null }, '2026-08-01')
  expect(past?.text).toMatch(/^Verjährungsfrist am 31\.07\.2026 abgelaufen, sofern sie nicht gehemmt war \(§§ 203, 204 BGB\)/)
  expect(past?.soon).toBe(true)
})

// Durchsicht #1071: Mietende in der Zukunft, Rückgabe noch nicht eingetragen
it('limitationText: künftiges Mietende ist nur der voraussichtliche Beginn', () => {
  const l = { rule: 'return' as const, returnFrom: '2027-02-28', returnBasis: 'end' as const, returnUntil: '2027-08-28', regularUntil: null }
  expect(limitationText(l, '2026-12-22')?.text).toBe('Verjährt voraussichtlich mit Ablauf des 28.08.2027: sechs Monate nach dem Mietende am 28.02.2027, wenn die Wohnung dann zurückgegeben wird (§ 548 Abs. 1 BGB). Ist die Wohnung an einem anderen Tag zurückgegeben worden, tragen Sie ihn am Mietverhältnis ein.')
})

it('#1036: eine Forderung in Raten nennt ihre Vereinbarung und den überfälligen Teil', () => {
  expect(plain(claimRowView(claim({ installmentPlanId: 'ip', installmentOverdueCents: 2000 })).installment ?? '')).toBe('In Raten vereinbart, überfällig: 20,00 €.')
  expect(claimRowView(claim()).installment).toBeUndefined()
  expect(claimRowView(claim({ installmentPlanId: 'ip', installmentOverdueCents: 0, openCents: 0 })).installment).toBeUndefined()
})

// #1119, Durchsicht der zweiten Stufe
describe('Mietrückstand aus einem anderen Programm, der Zahlungen annimmt', () => {
  const arrears = claim({ designation: 'forderung:f1', kind: 'arrears', payable: true })
  it('S6: Die Art „Forderung“ sagt, dass er darunter steht; ohne ihn oder bei einem anderen Mieter wie bisher', () => {
    const label = (claims: TenantClaimView[], tenancyId: string) => paymentKindOptions(claims, tenancyId).find((o) => o.value === 'tenantClaim')?.label
    expect(label([arrears], 't1')).toBe('Sonstige Forderung (auch Mietrückstand aus einem anderen Programm)')
    expect(label([arrears], '')).toBe('Sonstige Forderung (auch Mietrückstand aus einem anderen Programm)')
    expect(label([arrears], 't2')).toBe('Forderung (Kleinreparatur, Schaden …)')
    expect(label([claim({ kind: 'arrears' })], 't1')).toBe('Forderung (Kleinreparatur, Schaden …)')
  })
  it('S2: Der Hinweis zur Zahlung sagt nicht, sie sei keine Vorauszahlung', () => {
    const form = { kind: 'tenantClaim' as const, amount: '100', designatedClaim: 'forderung:f1' }
    expect(paymentFormHints(form, [arrears]).join(' ')).toMatch(/Sind darin Vorauszahlungen, prüfen Sie in der Abrechnung/)
    expect(paymentFormHints({ ...form, designatedClaim: 'kleinreparatur:k1' }, [arrears, claim()]).join(' ')).toMatch(/zählt sie nicht als Vorauszahlung/)
  })
  it('K5: Die Einleitung sagt mit ihm nicht „außer Miete“', () => {
    expect(otherClaimsIntro([claim()])).toMatch(/außer Miete und Abrechnung/)
    expect(claimsFolderIntro([claim()])).toMatch(/außer Miete und Abrechnung/)
    for (const text of [otherClaimsIntro([claim(), arrears]), claimsFolderIntro([arrears])]) expect(text).not.toMatch(/außer Miete/)
    expect(otherClaimsIntro([arrears])).toMatch(/ein Mietrückstand aus einem anderen Programm/)
  })
})
