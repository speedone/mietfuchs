// Nicht gezahlte Vorauszahlung und die angerechnete Vorauszahlung (#133, #281 E6). Die Abrechnung rechnet die
// Vorauszahlung laut Staffel an, solange keine Jahreskorrektur gesetzt ist. Welcher Teil offen ist, sagt die Tilgung
// nach § 366 BGB (rentAllocation.ts, BGH VIII ZR 84/17 Rn. 56/57): zuerst die Vorauszahlungen, die ältesten zuerst.
// Der Hinweis nennt deshalb den offenen Betrag der Vorauszahlungen selbst; ist nur Kaltmiete offen, schweigt er.
// Umgerechnet wird nicht, die Jahreskorrektur bleibt Sache des Vermieters.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'

// Kennungen der Zahlungen (#281: Die Tilgung braucht sie als Nachrang beim Sortieren).
let paymentSeq = 0
const pid = (): string => `p${String(++paymentSeq).padStart(4, '0')}`


// Der Fall aus dem Issue: ab 01.03.2025, 450 € Kaltmiete und 80 € Vorauszahlung, also 530 € im
// Monat. Gebucht sind März bis November, der Dezember fehlt.
const tenancy = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-03-01', end: null,
  prepayments: [{ from: '2025-03', monthlyCents: 8000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2025-03', monthlyCents: 45000 }], ...over,
})
const paidMarchToNovember = (tenancyId = 't'): SnapshotPayment[] =>
  Array.from({ length: 9 }, (_, i) => ({ id: pid(), tenancyId, date: `2025-${String(i + 3).padStart(2, '0')}-03`, amountCents: 53000 }))

const settle = (s: Partial<SnapshotSource>, asOf?: string): ComputedSettlement => computeSettlement(snapshotOf({
  units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
  tenancies: [tenancy()],
  costItems: [{ id: 'g', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 73056, key: 'area' }],
  meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025), asOf ? { asOf } : {})

const arrears = (s: ComputedSettlement) => s.notices.filter((n) => n.code === 'prepayment.arrears')

test('Rückstand im Mietkonto ohne Jahreskorrektur: Hinweis mit offenem Betrag, der zum Mietverhältnis führt', () => {
  const s = settle({ payments: paidMarchToNovember() })
  const found = arrears(s)
  assert.equal(found.length, 1, `Hinweise: ${s.notices.map((n) => n.code).join(', ')}`)
  const [n] = found
  assert.equal(n.level, 'warning')
  // Der Knopf führt ins Mietkonto, dort steht der Rückstand und lässt sich eine Zahlung nachtragen.
  assert.deepEqual(n.subject, { kind: 'rentLedger', id: 't' })
  // Offen ist der Dezember (530 €); nach § 366 BGB davon die Vorauszahlung 80 €.
  assert.equal(n.text,
    'Von den Vorauszahlungen 2025 von Mieter (EG) sind 80,00 € nicht gezahlt. Zahlungen werden nach § 366 BGB zuerst auf die Vorauszahlungen angerechnet, die ältesten zuerst. ' +
    'Die Abrechnung rechnet die Vorauszahlung laut Vertrag an (800,00 €); maßgeblich ist, was tatsächlich gezahlt wurde. ' +
    'Fehlt nur eine Buchung, tragen Sie die Zahlung im Mietkonto nach. Sonst tragen Sie bei „abzüglich geleisteter Vorauszahlungen“ mit „✎ anpassen“ 720,00 € ein. Ob die Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen ansetzt, wird beim Abschließen festgelegt.')
  assert.ok(n.terms?.includes('prepayment'))
  // Nicht umgerechnet: angerechnet bleibt die Staffel.
  const st = s.statements.find((x) => x.tenancyId === 't')
  assert.equal(st?.prepaymentCents, 80000)
})

test('Rückstand mit gesetzter Jahreskorrektur: kein Hinweis, der Vermieter hat entschieden', () => {
  const s = settle({ tenancies: [tenancy({ prepaymentOverrides: { '2025-01': 72000 } })], payments: paidMarchToNovember() })
  assert.equal(arrears(s).length, 0)
})

test('Mietkonto ausgeglichen: kein Hinweis', () => {
  const s = settle({ payments: [...paidMarchToNovember(), { id: pid(), tenancyId: 't', date: '2025-12-03', amountCents: 53000 }] })
  assert.equal(arrears(s).length, 0)
})

test('Keine Zahlung im Jahr erfasst: kein Hinweis, das Mietkonto wird dann nicht geführt', () => {
  const s = settle({ payments: [] })
  assert.equal(arrears(s).length, 0)
})

test('Ein Mieter zahlt nichts, der andere ist gebucht: Hinweis für den, der nichts gezahlt hat', () => {
  const s = settle({
    units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }, { id: 'b', name: 'OG', areaM2: 50, participates: true }],
    tenancies: [tenancy(), tenancy({ id: 'u', unitId: 'b', tenantName: 'Zweiter' })],
    payments: [...paidMarchToNovember('t'), { id: pid(), tenancyId: 't', date: '2025-12-03', amountCents: 53000 }],
  })
  const found = arrears(s)
  assert.deepEqual(found.map((n) => n.subject?.id), ['u'])
})

test('Pauschale statt Abrechnung: kein Hinweis, es wird keine Vorauszahlung angerechnet', () => {
  const s = settle({
    tenancies: [tenancy({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: [], flatRates: [{ from: '2025-03', monthlyCents: 8000 }] })],
    payments: paidMarchToNovember(),
  })
  assert.equal(arrears(s).length, 0)
})

test('Gemischtes Modell (kalt pauschal, Heizung abgerechnet): der Text behauptet nicht, die Vorauszahlung fehle', () => {
  const s = settle({
    tenancies: [tenancy({
      costModel: 'flatRate', flatRates: [{ from: '2025-03', monthlyCents: 5000 }],
      baseRents: [{ from: '2025-03', monthlyCents: 40000 }],
    })],
    costItems: [{ id: 'h', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 73056, key: 'area' }],
    // Soll 400 + 80 + 50 = 530 € je Monat von März bis Dezember; gezahlt neun Mal 530 €.
    payments: paidMarchToNovember(),
  })
  const [n] = arrears(s)
  if (!n) return assert.fail(`kein Hinweis: ${s.notices.map((x) => x.code).join(', ')}`)
  // Offen ist der Dezember; Kaltmiete und Pauschale sind die sicherere Klasse, offen bleibt die Vorauszahlung (80 €).
  assert.match(n.text, /^Von den Vorauszahlungen 2025 von Mieter \(EG\) sind 80,00 € nicht gezahlt\. /)
  assert.doesNotMatch(n.text, /Pauschale|Kaltmiete/)
})

test('Nur Kaltmiete offen: kein Hinweis, die Vorauszahlung ist nach § 366 BGB bezahlt (#281 E6)', () => {
  // Im Dezember gehen nur 80 € ein: Sie tilgen die Vorauszahlung Dezember, offen bleiben 450 € Kaltmiete.
  const s = settle({ payments: [...paidMarchToNovember(), { id: pid(), tenancyId: 't', date: '2025-12-03', amountCents: 8000 }] })
  assert.equal(arrears(s).length, 0, s.notices.map((n) => n.text).join(' | '))
})

test('Nach Ende des Zeitraums nachgezahlt: die Vorauszahlung ist geleistet, kein Hinweis (#281 E6)', () => {
  // Die Zahlung vom 10.01.2026 tilgt zuerst die offenen Vorauszahlungen Dezember und Januar, die älteste zuerst.
  const late = { id: pid(), tenancyId: 't', date: '2026-01-10', amountCents: 53000 }
  assert.equal(arrears(settle({ payments: [...paidMarchToNovember(), late] }, '2026-02-01')).length, 0)
  // Zum Stichtag davor war sie noch offen.
  assert.equal(arrears(settle({ payments: [...paidMarchToNovember(), late] }, '2026-01-05')).length, 1)
})

test('Zwei Monate offen, dann eine Teilzahlung: offen ist, was die älteste Vorauszahlung zuerst getilgt übrig lässt (Rn. 57)', () => {
  // März bis September gezahlt, am 03.12. 100 €: Sie tilgen die Vorauszahlungen Oktober (80 €) und November (20 €).
  const s = settle({ payments: [...paidMarchTo(9), { id: pid(), tenancyId: 't', date: '2025-12-03', amountCents: 10000 }] })
  const [n] = arrears(s)
  if (!n) return assert.fail('kein Hinweis')
  // Offen: Vorauszahlung November 60 € und Dezember 80 €.
  assert.match(n.text, /sind 140,00 € nicht gezahlt/)
  assert.match(n.text, /„✎ anpassen“ 660,00 € ein\. Ob die Abrechnung die gezahlten oder die vereinbarten Vorauszahlungen ansetzt, wird beim Abschließen festgelegt\./)
})

// Laufendes Jahr (#133, Durchsicht): Das Mietkonto führt das Soll für alle zwölf Monate, auch für
// die noch nicht fälligen. Mit Stichtag zählt ein Monat ab dem Tag nach dem erwarteten Eingang (#334): Der Oktober 2025
// ist ohne Bundesland am Mo 06.10. fällig (Fr 03.10. Feiertag), erwartet bis Fr 10.10., Rückstand ab Sa 11.10.
const paidMarchTo = (lastMonth: number): SnapshotPayment[] =>
  Array.from({ length: lastMonth - 2 }, (_, i) => ({ id: pid(), tenancyId: 't', date: `2025-${String(i + 3).padStart(2, '0')}-03`, amountCents: 53000 }))

test('Laufendes Jahr, bis zum Vormonat pünktlich gezahlt: kein Hinweis', () => {
  const s = settle({ payments: paidMarchTo(9) }, '2025-10-10')
  assert.equal(arrears(s).length, 0, s.notices.map((n) => n.text).join(' | '))
  // Einen Tag später ist der Oktober Rückstand, offen davon nach § 366 BGB die Vorauszahlung.
  const [n] = arrears(settle({ payments: paidMarchTo(9) }, '2025-10-11'))
  if (!n) return assert.fail('kein Hinweis am 11.10.')
  assert.match(n.text, /sind 80,00 € nicht gezahlt/)
})

test('Laufendes Jahr, ein fälliger Monat fehlt: Hinweis mit genau diesem Betrag', () => {
  const s = settle({ payments: paidMarchTo(8) }, '2025-10-10')
  const [n] = arrears(s)
  if (!n) return assert.fail('kein Hinweis')
  // September fehlt; offen davon nach § 366 BGB die Vorauszahlung.
  assert.match(n.text, /sind 80,00 € nicht gezahlt/)
})

test('Stichtag nach dem Abrechnungsjahr: das ganze Jahr zählt', () => {
  const s = settle({ payments: paidMarchToNovember() }, '2026-02-01')
  assert.equal(arrears(s).length, 1)
})

// #790, Durchsicht S2: Abgeschlossen vor Ende des Zeitraums. Gezahlt ist nur, was tatsächlich eingegangen ist; ein noch
// nicht fälliger, unbezahlter Monat zählt nicht als gezahlt (BGH VIII ZR 240/10, Rn. 16: die geleisteten Vorauszahlungen).
test('#790 S2: Vor Ende des Zeitraums zählen nur eingegangene Vorauszahlungen als gezahlt', () => {
  // März bis August gezahlt, Stichtag 20.10.2025: September und Oktober fällig und offen, November und Dezember noch nicht.
  const s = settle({ payments: paidMarchTo(8) }, '2025-10-20')
  assert.deepEqual((s.prepaymentArrears ?? []).map((x) => [x.agreedCents, x.paidCents, x.openCents]), [[80000, 48000, 32000]])
  const [n] = arrears(s)
  if (!n) return assert.fail('kein Hinweis')
  // Der Hinweis nennt weiter den fälligen offenen Betrag; eintragen ließe sich das tatsächlich Gezahlte.
  assert.match(n.text, /sind 160,00 € nicht gezahlt/)
  assert.match(n.text, /„✎ anpassen“ 480,00 € ein\./)
  // Nach Ende des Zeitraums bleibt alles wie bisher: gezahlt = vereinbart minus offen.
  const after = settle({ payments: paidMarchToNovember() })
  assert.deepEqual((after.prepaymentArrears ?? []).map((x) => [x.agreedCents, x.paidCents, x.openCents]), [[80000, 72000, 8000]])
})

// #790, Durchsicht M1: Eine Jahreskorrektur unter dem, was laut Mietkonto gezahlt ist (etwa nach einer nachgetragenen
// Zahlung), nimmt dem Mieter Geleistetes. Ein Hinweis nennt beide Beträge; gerechnet wird weiter mit der Korrektur.
test('#790 M1: Jahreskorrektur unter dem laut Mietkonto Gezahlten: Warnung mit beiden Beträgen', () => {
  const december = { id: pid(), tenancyId: 't', date: '2026-01-05', amountCents: 53000 }
  const s = settle({ tenancies: [tenancy({ prepaymentOverrides: { '2025-01': 72000 } })], payments: [...paidMarchToNovember(), december] }, '2026-02-01')
  const below = s.notices.filter((n) => n.code === 'prepayment.override-below-paid')
  assert.equal(below.length, 1, s.notices.map((n) => n.code).join(', '))
  const [n] = below
  if (!n) return assert.fail('kein Hinweis')
  assert.equal(n.level, 'warning')
  assert.deepEqual(n.subject, { kind: 'rentLedger', id: 't' })
  assert.match(n.text, /720,00 €/)
  assert.match(n.text, /800,00 €/)
  assert.ok(n.terms?.includes('prepayment'))
  assert.equal(s.statements.find((x) => x.tenancyId === 't')?.prepaymentCents, 72000)
  // Gleich oder darüber: kein Hinweis (darüber ist eine Entscheidung des Vermieters, etwa eine Zahlung außerhalb).
  for (const cents of [80000, 90000]) {
    const ok = settle({ tenancies: [tenancy({ prepaymentOverrides: { '2025-01': cents } })], payments: [...paidMarchToNovember(), december] }, '2026-02-01')
    assert.equal(ok.notices.filter((x) => x.code === 'prepayment.override-below-paid').length, 0)
  }
  // Ohne geführtes Mietkonto: kein Hinweis.
  const noLedger = settle({ tenancies: [tenancy({ prepaymentOverrides: { '2025-01': 10000 } })] })
  assert.equal(noLedger.notices.filter((x) => x.code === 'prepayment.override-below-paid').length, 0)
})
