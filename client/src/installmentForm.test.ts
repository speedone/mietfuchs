// Ratenvereinbarung (#988): Vorgaben, Vorschlag gleicher Raten, Prüfung wie der Server und Texte des Fensters.
import { expect, test } from 'vitest'
import {
  ACCELERATION_HINT, differenceText, installmentBody, installmentFormOf, lapsedText, newInstallmentForm, outsideText, planSummary, removeQuestion,
  subjectLabel, suggestRates, targetCents, withDesignation, withSubject,
} from './installmentForm'
import type { InstallmentOptions, InstallmentPlan } from './types'

const nb = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ')
const OPTIONS: InstallmentOptions = {
  settlements: [
    { designation: 'settlement:2025', label: 'Abrechnung 2025', openCents: 60000 },
    { designation: 'settlement:2024', label: 'Abrechnung 2024', openCents: 10000 },
  ],
  months: [{ month: '2026-10', cents: 80000 }, { month: '2026-11', cents: 50000 }],
  claims: [],
}

test('neu: Nachzahlung vorgewählt, Betrag der offene Rest, alle Monate angekreuzt, Verfallklausel nie vorgewählt', () => {
  const f = newInstallmentForm(OPTIONS, '2026-12-18')
  expect(f.subject).toBe('settlement')
  expect(f.designation).toBe('settlement:2025')
  expect(f.amount).toBe('600,00')
  expect(f.months).toEqual(['2026-10', '2026-11'])
  expect(f.agreedOn).toBe('2026-12-18')
  expect(f.firstDue).toBe('2027-01-01')
  expect(f.acceleration).toBe(false)
  expect(f.rates).toEqual([])
  expect(newInstallmentForm({ settlements: [], months: OPTIONS.months, claims: [] }, '2026-12-18').subject).toBe('arrears')
  expect(newInstallmentForm({ settlements: [], months: [], claims: [] }, '2026-12-18').subject).toBe('')
})

test('Wechsel der Abrechnung übernimmt deren offenen Rest', () => {
  const f = withDesignation(newInstallmentForm(OPTIONS, '2026-12-18'), OPTIONS, 'settlement:2024')
  expect(f.amount).toBe('100,00')
})

test('Ziel: Betrag der Nachzahlung oder Summe der angekreuzten Monate', () => {
  const f = newInstallmentForm(OPTIONS, '2026-12-18')
  expect(targetCents(f, OPTIONS)).toBe(60000)
  expect(targetCents({ ...f, subject: 'arrears' }, OPTIONS)).toBe(130000)
  expect(targetCents({ ...f, subject: 'arrears', months: ['2026-11'] }, OPTIONS)).toBe(50000)
  expect(targetCents({ ...f, subject: 'arrears', months: [] }, OPTIONS)).toBeNull()
})

test('Vorschlag: gleiche Raten im Monatsabstand, Rest-Cent auf der letzten', () => {
  const f = { ...newInstallmentForm(OPTIONS, '2026-12-18'), amount: '100,00', count: '3' }
  const r = suggestRates(f, targetCents(f, OPTIONS))
  if (!('body' in r)) return expect.fail(JSON.stringify(r.problems))
  expect(r.body).toEqual([
    { dueOn: '2027-01-01', amount: '33,33' },
    { dueOn: '2027-02-01', amount: '33,33' },
    { dueOn: '2027-03-01', amount: '33,34' },
  ])
})

test('Vorschlag: Anzahl und erste Fälligkeit werden geprüft', () => {
  const f = newInstallmentForm(OPTIONS, '2026-12-18')
  const r = suggestRates({ ...f, count: '0', firstDue: '2026-12-01' }, 60000)
  if (!('problems' in r)) return expect.fail('Vorschlag hätte scheitern müssen')
  expect(r.problems.map((p) => p.field)).toEqual(['count', 'firstDue'])
  const tooMany = suggestRates({ ...f, count: '5' }, 3)
  if (!('problems' in tooMany)) return expect.fail('mehr Raten als Cent')
  expect(tooMany.problems[0]?.field).toBe('count')
})

test('Differenz unter den Raten', () => {
  expect(differenceText([], 100)).toBeNull()
  expect(nb(differenceText([{ dueOn: '2027-01-01', amount: '50' }, { dueOn: '2027-02-01', amount: '50' }], 10000))).toBe('Die Raten ergeben 100,00 €, wie vereinbart.')
  expect(nb(differenceText([{ dueOn: '2027-01-01', amount: '40' }], 10000))).toContain('Es fehlen 60,00 €')
  expect(nb(differenceText([{ dueOn: '2027-01-01', amount: '140' }], 10000))).toContain('40,00 € zu viel')
})

test('Anlegen: Rumpf der Nachzahlung, Notiz nur wenn ausgefüllt', () => {
  const f = { ...newInstallmentForm(OPTIONS, '2026-12-18'), rates: [{ dueOn: '2027-01-01', amount: '300' }, { dueOn: '2027-02-01', amount: '300,00' }] }
  expect(installmentBody(f, { tenancyId: 't', options: OPTIONS })).toEqual({
    body: { tenancyId: 't', subject: 'settlement', designation: 'settlement:2025', agreedOn: '2026-12-18', rates: [{ dueOn: '2027-01-01', cents: 30000 }, { dueOn: '2027-02-01', cents: 30000 }], acceleration: false },
  })
})

test('Anlegen: Mietrückstand schickt die Monate mit ihrem Betrag', () => {
  const f = { ...newInstallmentForm(OPTIONS, '2026-12-18'), subject: 'arrears' as const, months: ['2026-11'], acceleration: true, note: ' Telefonat ', rates: [{ dueOn: '2027-01-01', amount: '500' }] }
  expect(installmentBody(f, { tenancyId: 't', options: OPTIONS })).toEqual({
    body: { tenancyId: 't', subject: 'arrears', months: [{ month: '2026-11', cents: 50000 }], agreedOn: '2026-12-18', rates: [{ dueOn: '2027-01-01', cents: 50000 }], acceleration: true, note: 'Telefonat' },
  })
})

test('Prüfung: alle Meldungen auf einmal, je mit Feld', () => {
  const f = { ...newInstallmentForm(OPTIONS, '2026-12-18'), amount: '700', rates: [{ dueOn: '2026-12-01', amount: '' }, { dueOn: '', amount: '5' }] }
  const r = installmentBody(f, { tenancyId: 't', options: OPTIONS })
  if (!('problems' in r)) return expect.fail('hätte scheitern müssen')
  expect(r.problems.map((p) => p.field)).toEqual(['amount', 'due-0', 'cents-0', 'due-1'])
  expect(nb(r.problems[0]?.text ?? '')).toContain('600,00 €')
})

test('Prüfung: Summe passt nicht, Reihenfolge, keine Raten', () => {
  const f = newInstallmentForm(OPTIONS, '2026-12-18')
  const none = installmentBody(f, { tenancyId: 't', options: OPTIONS })
  if (!('problems' in none)) return expect.fail('ohne Raten')
  expect(none.problems.map((p) => p.field)).toEqual(['rates'])
  const sum = installmentBody({ ...f, rates: [{ dueOn: '2027-01-01', amount: '100' }] }, { tenancyId: 't', options: OPTIONS })
  if (!('problems' in sum)) return expect.fail('Summe')
  expect(sum.problems.map((p) => p.field)).toEqual(['rates'])
  const order = installmentBody({ ...f, rates: [{ dueOn: '2027-02-01', amount: '300' }, { dueOn: '2027-01-01', amount: '300' }] }, { tenancyId: 't', options: OPTIONS })
  if (!('problems' in order)) return expect.fail('Reihenfolge')
  expect(order.problems.map((p) => p.field)).toEqual(['due-1'])
})

const PLAN: InstallmentPlan = {
  id: 'p', tenancyId: 't', subject: 'arrears', agreedOn: '2026-12-01', createdOn: '2026-12-02', totalCents: 50000,
  rates: [{ dueOn: '2027-01-01', cents: 25000 }, { dueOn: '2027-02-01', cents: 25000 }],
  months: [{ month: '2026-11', cents: 50000 }], acceleration: true, note: 'per Brief',
}

test('Bearbeiten: Formular aus der Vereinbarung, Rumpf nur mit Tag, Raten, Klausel und Notiz', () => {
  const f = installmentFormOf(PLAN)
  expect(f.rates).toEqual([{ dueOn: '2027-01-01', amount: '250,00' }, { dueOn: '2027-02-01', amount: '250,00' }])
  expect(f.months).toEqual(['2026-11'])
  // Der Monat steht nicht mehr in den Optionen (er ist schon vereinbart); geprüft wird gegen den vereinbarten Betrag.
  const r = installmentBody({ ...f, note: '' }, { tenancyId: 't', options: { settlements: [], months: [], claims: [] }, plan: PLAN })
  expect(r).toEqual({ body: { agreedOn: '2026-12-01', rates: [{ dueOn: '2027-01-01', cents: 25000 }, { dueOn: '2027-02-01', cents: 25000 }], acceleration: true, note: '' } })
})

test('Texte: Stand, Verfall, Rückfrage, Hinweis zur Klausel', () => {
  const view = { agreedOn: '2026-12-01', totalCents: 50000, rates: [], paidCents: 10000, openCents: 40000, overdueCents: 15000 }
  expect(nb(planSummary({ ...view, rates: [{ dueOn: '2027-01-01', cents: 25000, paidCents: 10000, state: 'overdue' }, { dueOn: '2027-02-01', cents: 25000, paidCents: 0, state: 'open' }] })))
    .toBe('Vereinbart am 01.12.2026: 500,00 € in 2 Raten. Gezahlt 100,00 €, offen 400,00 €, davon überfällig 150,00 €.')
  expect(lapsedText({ openCents: 40000 })).toBeNull()
  expect(nb(lapsedText({ lapsedOn: '2027-01-01', openCents: 40000 }))).toContain('ganze offene Rest von 400,00 €')
  expect(nb(removeQuestion({ label: 'Mietrückstand 11/2026', agreedOn: '2026-12-01', totalCents: 50000 }).message)).toContain('Mietrückstand 11/2026 (500,00 €, vom 01.12.2026)')
  expect(ACCELERATION_HINT).not.toContain('Im Zweifel ohne.')
  expect(ACCELERATION_HINT).toContain('„Geraten Sie mit einer Rate ganz oder teilweise in Verzug (§ 286 BGB), wird der gesamte noch offene Betrag sofort fällig.“')
  expect(ACCELERATION_HINT).not.toMatch(/\b(ich|wir)\b/i)
})

test('Durchsicht S1 (#1093): Zeile der Vereinbarung im Mietkonto mit Gesamtbetrag, gezahlt und Rest', async () => {
  const { arrearsPlanLine } = await import('./installmentForm')
  const v = { label: 'Mietrückstand März 2026', totalCents: 60000, paidCents: 20000, openCents: 40000, overdueCents: 0 }
  expect(nb(arrearsPlanLine(v))).toBe('Ratenvereinbarung: Mietrückstand März 2026, gesamt 600,00 €, gezahlt 200,00 €, Rest 400,00 €')
  expect(nb(arrearsPlanLine({ ...v, overdueCents: 15000 }))).toBe('Ratenvereinbarung: Mietrückstand März 2026, gesamt 600,00 €, gezahlt 200,00 €, Rest 400,00 €, davon überfällig 150,00 €')
  expect(nb(arrearsPlanLine({ ...v, paidCents: 60000, openCents: 0 }))).toBe('Ratenvereinbarung: Mietrückstand März 2026, gesamt 600,00 €, alles bezahlt')
  // Integrationsdurchsicht C1: In einem vergangenen Jahr zeigen die Kacheln das Jahresende, die Zeile den Stand heute
  expect(nb(arrearsPlanLine(v, { today: true }))).toBe('Ratenvereinbarung: Mietrückstand März 2026, gesamt 600,00 €, gezahlt 200,00 €, Rest 400,00 € (Stand heute)')
  expect(nb(arrearsPlanLine({ ...v, paidCents: 60000, openCents: 0 }, { today: true }))).toBe('Ratenvereinbarung: Mietrückstand März 2026, gesamt 600,00 €, alles bezahlt (Stand heute)')
})

// #1036: Raten über eine sonstige Forderung (Schaden, Schlüssel, Sonstiges, Kleinreparatur).
const CLAIMS: InstallmentOptions = { settlements: [], months: [], claims: [
  { designation: 'forderung:c1', label: 'Schaden: Brandfleck vom 10.05.2026', openCents: 30000 },
  { designation: 'forderung:c2', label: 'Schlüssel: verloren vom 01.06.2026', openCents: 5000 },
] }

test('Forderung: vorgewählt, wenn es nur sie gibt; Wechsel des Gegenstands nimmt den Betrag des ersten Postens', () => {
  const f = newInstallmentForm(CLAIMS, '2026-06-20')
  expect(f.subject).toBe('claim')
  expect(f.designation).toBe('forderung:c1')
  expect(f.amount).toBe('300,00')
  expect(withDesignation(f, CLAIMS, 'forderung:c2').amount).toBe('50,00')
  const both: InstallmentOptions = { ...OPTIONS, claims: CLAIMS.claims }
  const start = newInstallmentForm(both, '2026-06-20')
  expect(start.subject).toBe('settlement')
  const switched = withSubject(start, both, 'claim')
  expect(switched.designation).toBe('forderung:c1')
  expect(switched.amount).toBe('300,00')
  expect(withSubject(switched, both, 'settlement').designation).toBe('settlement:2025')
  expect(targetCents(switched, both)).toBe(30000)
})

test('Forderung: Prüfung wie der Server, Rumpf mit Bestimmung der Forderung', () => {
  const f = { ...newInstallmentForm(CLAIMS, '2026-06-20'), rates: [{ dueOn: '2026-07-01', amount: '150,00' }, { dueOn: '2026-08-01', amount: '150,00' }] }
  const ok = installmentBody(f, { tenancyId: 't', options: CLAIMS })
  expect(ok).toEqual({ body: { tenancyId: 't', subject: 'claim', designation: 'forderung:c1', agreedOn: '2026-06-20', rates: [{ dueOn: '2026-07-01', cents: 15000 }, { dueOn: '2026-08-01', cents: 15000 }], acceleration: false } })
  const tooMuch = installmentBody({ ...f, amount: '400,00' }, { tenancyId: 't', options: CLAIMS })
  expect('problems' in tooMuch && tooMuch.problems.map((p) => p.field)).toContain('amount')
  const gone = installmentBody({ ...f, designation: 'forderung:weg' }, { tenancyId: 't', options: CLAIMS })
  expect('problems' in gone && gone.problems.map((p) => p.field)).toContain('designation')
})

test('#1119, S6: Mit einem Mietrückstand aus einem anderen Programm sagen die Punkte, welcher Rückstand wo steht', () => {
  expect(subjectLabel('arrears', CLAIMS)).toBe('Mietrückstand')
  expect(subjectLabel('claim', CLAIMS)).toBe('Sonstige Forderung (Schaden, Schlüssel …)')
  const withArrears = { claims: [...CLAIMS.claims, { designation: 'forderung:c3', label: 'Mietrückstand', openCents: 1, arrears: true as const }] }
  expect(subjectLabel('arrears', withArrears)).toBe('Mietrückstand (Monate im Mietkonto)')
  expect(subjectLabel('claim', withArrears)).toBe('Sonstige Forderung (auch Mietrückstand aus einem anderen Programm)')
  expect(subjectLabel('settlement', withArrears)).toBe('Nachzahlung aus einer Abrechnung')
})

// #1185: Monate, die das Mietkonto nicht mehr führt, sind weder bezahlt noch offen; die Vereinbarung sagt, was damit ist.
test('nicht mehr geführte Monate: nie „alles bezahlt“, mit Grund und was zu tun ist', async () => {
  const { arrearsPlanLine, untrackedText } = await import('./installmentForm')
  const gone = { totalCents: 100000, paidCents: 0, openCents: 0, overdueCents: 0, untracked: [{ reason: 'acquirer' as const, from: '2026-11', cents: 100000 }] }
  expect(nb(planSummary({ ...gone, agreedOn: '2026-12-01', rates: [{ dueOn: '2027-01-15', cents: 100000, paidCents: 0, untrackedCents: 100000, state: 'untracked' }] })))
    .toBe('Vereinbart am 01.12.2026: 1.000,00 € in einer Rate. Gezahlt 0,00 €, offen 0,00 €, nicht mehr im Mietkonto 1.000,00 €.')
  expect(nb(arrearsPlanLine({ ...gone, label: 'Mietrückstand 11/2026' }))).toBe('Ratenvereinbarung: Mietrückstand 11/2026, gesamt 1.000,00 €, gezahlt 0,00 €, Rest 0,00 €, nicht mehr im Mietkonto 1.000,00 €')
  expect(nb(untrackedText(gone))).toBe('1.000,00 € betreffen Mieten ab November 2026, die nach dem Übergang des Objekts in der Regel dem Erwerber gebühren. Dieser Betrag zählt hier weder als gezahlt noch als offen. Löschen Sie die Vereinbarung.')
  expect(nb(untrackedText({ openCents: 30000, untracked: [{ reason: 'elsewhere', from: '2026-11', cents: 50000 }] })))
    .toBe('500,00 € betreffen Mieten ab November 2026, die in einem anderen Programm geführt werden. Dieser Betrag zählt hier weder als gezahlt noch als offen. Löschen Sie die Vereinbarung und legen Sie über den offenen Rest von 300,00 € eine neue an.')
  expect(untrackedText({ openCents: 0 })).toBeNull()
})

// #1188
test('nicht erfasste Monate haben ihren eigenen Grund', async () => {
  const { untrackedText } = await import('./installmentForm')
  expect(nb(untrackedText({ openCents: 0, untracked: [{ reason: 'unrecorded', from: '2026-03', cents: 100000 }] }))).toContain('1.000,00 € betreffen Mieten ab März 2026, die vor dem Beginn der erfassten Mieten liegen.')
})

// #1289: 150 € sind in die Abrechnung übergegangen, gezahlt wurde nichts
test('Gezahlt nennt nur, was Zahlungen belegen; anders Erledigtes steht getrennt mit Grund', async () => {
  const { arrearsPlanLine, otherwiseText, rateStateLabel } = await import('./installmentForm')
  const v = {
    subject: 'arrears' as const, label: 'Mietrückstand 11/2025', agreedOn: '2026-02-01', totalCents: 95000, paidCents: 15000, explainedCents: 0, viaStatementCents: 15000, capped: true as const, openCents: 80000, overdueCents: 25000,
    rates: [{ dueOn: '2026-02-10', cents: 40000, paidCents: 15000, state: 'overdue' as const }, { dueOn: '2026-03-16', cents: 55000, paidCents: 0, state: 'open' as const }],
  }
  expect(nb(planSummary(v))).toBe('Vereinbart am 01.02.2026: 950,00 € in 2 Raten. Gezahlt 0,00 €, anders erledigt 150,00 €, offen 800,00 €, davon überfällig 250,00 €.')
  expect(nb(arrearsPlanLine(v))).toBe('Ratenvereinbarung: Mietrückstand 11/2025, gesamt 950,00 €, gezahlt 0,00 €, anders erledigt 150,00 €, Rest 800,00 €, davon überfällig 250,00 €')
  expect(nb(arrearsPlanLine({ ...v, paidCents: 95000, openCents: 0, overdueCents: 0 }))).toBe('Ratenvereinbarung: Mietrückstand 11/2025, gesamt 950,00 €, gezahlt 0,00 €, anders erledigt 950,00 €, Rest 0,00 €')
  expect(nb(otherwiseText(v))).toBe('150,00 € sind nicht gezahlt, aber hier erledigt: Diese Vorauszahlungen lassen sich nur noch über die Abrechnung verlangen, nicht mehr einzeln.')
  expect(nb(otherwiseText({ ...v, viaStatementCents: 0 }))).toContain('150,00 € sind erledigt, ohne dass eine Zahlung seit der Vereinbarung sie belegt.')
  expect(nb(otherwiseText({ ...v, viaStatementCents: 10000 }))).toMatch(/^100,00 € .* 50,00 € sind erledigt/)
  expect(otherwiseText({ subject: 'arrears', paidCents: 100 })).toBeNull()
  expect([rateStateLabel('paid', { paid: 100, otherwise: 0 }), rateStateLabel('paid', { paid: 0, otherwise: 100 }), rateStateLabel('partial', { paid: 10, otherwise: 5 }), rateStateLabel('overdue', { paid: 0, otherwise: 5 })]).toEqual(['bezahlt', 'erledigt', 'teilweise erledigt', 'überfällig'])
})

test('#1552: nennt, was in den Monaten neben den Raten offen ist, sonst nichts', () => {
  expect(outsideText({})).toBeNull()
  expect(outsideText({ outsideCents: 50000 })).toBe('Für diese Monate sind außerdem 500,00\u00a0€ offen, etwa nach einer Rücklastschrift. Dieser Betrag gehört nicht zur Ratenvereinbarung und steht im Mietkonto als Rückstand.')
})
