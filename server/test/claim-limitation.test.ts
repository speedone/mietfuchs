// Verjährung einer offenen Forderung gegen den Mieter (#1071), rein (shared/claimLimitation.ts): sechs Monate ab Rückgabe
// für Ersatzansprüche wegen Veränderung oder Verschlechterung (§ 548 Abs. 1 BGB), sonst drei Jahre ab Schluss des Jahres
// der Entstehung (§§ 195, 199 Abs. 1 BGB).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claimLimitation } from '../../shared/claimLimitation.ts'

test('Schaden und Schlüssel: § 548 BGB, sechs Monate ab Rückgabe, der Tag der Rückgabe zählt nicht (§§ 187, 188 BGB)', () => {
  for (const kind of ['damage', 'key'] as const) {
    const l = claimLimitation(kind, '2026-03-01', { end: '2026-03-31', returnedOn: '2026-03-15' })
    assert.equal(l.rule, 'return')
    assert.equal(l.returnFrom, '2026-03-15')
    assert.equal(l.returnBasis, 'returned')
    assert.equal(l.returnUntil, '2026-09-15', 'Fristende am Tag, der dem Tag der Rückgabe durch seine Zahl entspricht')
  }
})

test('§ 548 BGB: ohne Tag der Rückgabe ab dem Mietende, ohne Ende kein Datum', () => {
  const fromEnd = claimLimitation('damage', '2026-03-01', { end: '2026-08-31' })
  assert.equal(fromEnd.returnBasis, 'end')
  assert.equal(fromEnd.returnFrom, '2026-08-31')
  assert.equal(fromEnd.returnUntil, '2027-02-28', 'fehlt der Tag im Monat, endet die Frist am Monatsletzten (§ 188 Abs. 3 BGB)')
  const running = claimLimitation('damage', '2026-03-01', { end: null })
  assert.equal(running.returnFrom, null)
  assert.equal(running.returnBasis, null)
  assert.equal(running.returnUntil, null)
  // Rückgabe vor dem Mietende (BGH: die Verjährung beginnt mit dem Rückerhalt, auch vor dem Ende des Vertrags)
  const early = claimLimitation('key', '2026-03-01', { end: null, returnedOn: '2026-02-10' })
  assert.equal(early.returnUntil, '2026-08-10')
})

test('Kleinreparatur und Sonstiges: beide Daten, denn ob die Forderung den Zustand der Wohnung betrifft, weiß Mietfuchs nicht', () => {
  for (const kind of ['smallRepair', 'other'] as const) {
    const l = claimLimitation(kind, '2025-06-20', { end: '2026-01-31' })
    assert.equal(l.rule, 'either')
    assert.equal(l.returnUntil, '2026-07-31')
    assert.equal(l.regularUntil, '2028-12-31', 'drei Jahre ab Schluss des Jahres der Entstehung')
  }
})

test('Mietrückstand aus einem anderen Programm: regelmäßige Verjährung je Monat, deshalb kein Datum', () => {
  const l = claimLimitation('arrears', '2026-04-30', { end: '2026-04-30' })
  assert.equal(l.rule, 'regular')
  assert.equal(l.regularUntil, null)
  assert.equal(l.returnUntil, null)
})

test('Schaden und Schlüssel haben kein Datum der regelmäßigen Verjährung (die kürzere geht vor)', () => {
  assert.equal(claimLimitation('damage', '2026-03-01', { end: '2026-03-31' }).regularUntil, null)
})

test('§ 548 (Durchsicht #1071): Monatsende und Schaltjahr nach § 188 Abs. 3 BGB', () => {
  for (const [returnedOn, until] of [['2025-08-31', '2026-02-28'], ['2023-08-31', '2024-02-29'], ['2026-03-15', '2026-09-15']] as const) {
    assert.equal(claimLimitation('damage', '2026-01-01', { end: '2026-12-31', returnedOn })?.returnUntil, until, returnedOn)
  }
})

// #1374: Auszug und Rückgabe kommen, wie sie gespeichert sind. Gelesen wird wie an der Grenze: Ein Monat 13 hat die
// Form eines Tages und ist keiner (vorher warf die Frist), ein lesbar-krummer Tag zählt als der gelesene.
test('Auszug oder Rückgabe unlesbar: kein Datum statt eines Fehlers; lesbar-krumm zählt der gelesene Tag', () => {
  for (const bad of ['2025-13-01', '2025-00-10', '2025-07', '', 'im Sommer']) {
    assert.deepEqual(claimLimitation('damage', '2025-01-10', { end: bad }), { rule: 'return', returnFrom: null, returnBasis: null, returnUntil: null, regularUntil: null }, bad)
    assert.equal(claimLimitation('damage', '2025-01-10', { end: '2025-06-30', returnedOn: bad }).returnUntil, '2025-12-30', `Rückgabe ${bad}: es gilt das Mietende`)
    assert.equal(claimLimitation('other', bad, { end: '2025-06-30' }).regularUntil, null, `Tag der Forderung ${bad}`)
  }
  assert.deepEqual(claimLimitation('damage', '2025-01-10', { end: '2025-6-30', returnedOn: '02.07.2025' }), { rule: 'return', returnFrom: '2025-07-02', returnBasis: 'returned', returnUntil: '2026-01-02', regularUntil: null })
})
