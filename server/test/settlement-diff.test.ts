// Abgeschlossene Jahre gegen die heutige Berechnung (#56, Teil 1). Der eingefrorene Stand bleibt,
// wie er ist; Mietfuchs sagt nur, wenn die heutige Rechnung für einen Mieter etwas anderes ergibt,
// und in welche Richtung.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareWithFrozen, onlyRounded } from '../src/settlementDiff.ts'

const statement = (tenancyId: string, balanceCents: number) => ({ tenancyId, tenantName: tenancyId, unitName: 'EG', balanceCents })

test('Gleiche Salden: keine Abweichung', () => {
  const r = compareWithFrozen({ statements: [statement('t', 6667)] }, { statements: [statement('t', 6667)] }, '2026-12-31', '2026-10-01')
  assert.deepEqual(r, { comparable: true, deviations: [], valueChanges: [], deadline: '2026-12-31', deadlinePassed: false })
})

test('Mehr Guthaben heute: zugunsten des Mieters; weniger: zugunsten des Vermieters', () => {
  const r = compareWithFrozen(
    { statements: [statement('a', 6667), statement('b', -1000)] },
    { statements: [statement('a', 8000), statement('b', -2500)] },
    '2026-12-31', '2027-01-02',
  )
  assert.deepEqual(r.deviations.map((d) => [d.tenancyId, d.differenceCents, d.direction]), [['a', 1333, 'tenant'], ['b', -1500, 'landlord']])
  assert.equal(r.deadlinePassed, true)
})

test('Ein Mietverhältnis, das nur auf einer Seite steht, bekommt keine Richtung, sondern „hinzugekommen“ oder „entfallen“', () => {
  // Befund der Durchsicht: Wechselt eine Wohnung das Objekt oder wird ein Mietverhältnis gelöscht,
  // ist nichts nachgerechnet worden, und ein Urteil über die Richtung wäre sinnlos.
  const r = compareWithFrozen(
    { statements: [statement('a', 0), statement('weg', -300)] },
    { statements: [statement('a', 0), statement('neu', -500)] },
    '2026-12-31', '2026-01-01',
  )
  assert.deepEqual(r.deviations.map((d) => [d.tenancyId, d.frozenBalanceCents, d.currentBalanceCents, d.direction]), [
    ['weg', -300, null, 'removed'],
    ['neu', null, -500, 'added'],
  ])
})

test('Die heutige Berechnung darf die Ansicht nicht verhindern: scheitert sie, ist der Stand nicht vergleichbar', () => {
  const r = compareWithFrozen({ statements: [statement('a', 0)] }, () => { throw new Error('kaputt') }, '2026-12-31', '2026-01-01')
  assert.equal(r.comparable, false)
})

test('Ein eingefrorener Stand, der sich nicht lesen lässt, ist nicht vergleichbar statt „keine Abweichung“', () => {
  for (const kaputt of [null, 'Text', {}, { statements: 'nein' }, { statements: [{ tenancyId: 1 }] }]) {
    const r = compareWithFrozen(kaputt, { statements: [statement('a', 0)] }, '2026-12-31', '2026-01-01')
    assert.equal(r.comparable, false, JSON.stringify(kaputt))
    assert.deepEqual(r.deviations, [])
  }
})

// ---------- Rechtswerte (Heizung PR 1, Entwurf 4.4) ----------

const applied = (id: string, value: number, text: string) => ({ id, title: 'Kürzung bei nicht verbrauchsabhängiger Abrechnung', norm: '§ 12 Abs. 1 Satz 1 HeizkostenV', cite: '§ 12 Abs. 1 Satz 1 HeizkostenV', value, text })

test('Rechtswerte: ein heute anderer Wert steht mit beiden Texten da, die Salden bleiben davon getrennt', () => {
  const r = compareWithFrozen(
    { statements: [statement('t', 0)], legalBasis: { asOf: '2026-10-05', rules: [], values: [applied('hkv.cut.not-by-consumption', 15, '15 %')] } },
    { statements: [statement('t', 0)], legalBasis: { values: [applied('hkv.cut.not-by-consumption', 12, '12 %')] } },
    '2026-12-31', '2026-10-01',
  )
  assert.deepEqual(r.deviations, [])
  assert.deepEqual(r.valueChanges, [{ id: 'hkv.cut.not-by-consumption', title: 'Kürzung bei nicht verbrauchsabhängiger Abrechnung', frozenText: '15 %', currentText: '12 %' }])
})

test('Rechtswerte: gleiche Werte, Werte auf nur einer Seite und Abschlüsse vor 0.11.0 ergeben keine Änderung', () => {
  const now = { statements: [statement('t', 0)], legalBasis: { values: [applied('hkv.cut.not-by-consumption', 15, '15 %')] } }
  const same = compareWithFrozen({ statements: [statement('t', 0)], legalBasis: { values: [applied('hkv.cut.not-by-consumption', 15, '15 %')] } }, now, '2026-12-31', '2026-10-01')
  assert.deepEqual(same.valueChanges, [])
  const onlyThen = compareWithFrozen({ statements: [statement('t', 0)], legalBasis: { values: [applied('practice.vacancy-persons', 1, '1 Person je Leerstandstag')] } }, now, '2026-12-31', '2026-10-01')
  assert.deepEqual(onlyThen.valueChanges, [])
  const old = compareWithFrozen({ statements: [statement('t', 0)], legalBasis: { asOf: '2026-10-02', rules: [] } }, now, '2026-12-31', '2026-10-01')
  assert.deepEqual(old.valueChanges, [])
  assert.equal(old.comparable, true)
})

test('Rechtswerte: ein unlesbarer eingefrorener Eintrag fällt weg, statt eine Änderung zu behaupten', () => {
  const r = compareWithFrozen(
    { statements: [statement('t', 0)], legalBasis: { values: [null, { id: 'hkv.cut.not-by-consumption', value: 15 }, 'kaputt'] } },
    { statements: [statement('t', 0)], legalBasis: { values: [applied('hkv.cut.not-by-consumption', 12, '12 %')] } },
    '2026-12-31', '2026-10-01',
  )
  assert.deepEqual(r.valueChanges, [])
})

// Durchsicht von #221 (M1): Ein Zeitraum über eine Grenze benutzt zwei Fassungen desselben Werts. Sie
// werden je Fassung (Kennung und Beginn) verglichen, nicht die zweite eingefrorene mit der ersten
// heutigen.
test('Rechtswerte: zwei Fassungen desselben Werts werden je Fassung verglichen', () => {
  const v = (validFrom: string | undefined, value: number) => ({ ...applied('ustg.standard-rate', value, `${value} %`), ...(validFrom ? { validFrom } : {}) })
  const both = [v(undefined, 15), v('2020-07-01', 12)]
  const same = compareWithFrozen({ statements: [statement('t', 0)], legalBasis: { values: both } }, { statements: [statement('t', 0)], legalBasis: { values: both } }, '2026-12-31', '2026-10-01')
  assert.deepEqual(same.valueChanges, [])
  const changed = compareWithFrozen(
    { statements: [statement('t', 0)], legalBasis: { values: both } },
    { statements: [statement('t', 0)], legalBasis: { values: [v(undefined, 15), v('2020-07-01', 13)] } },
    '2026-12-31', '2026-10-01',
  )
  assert.deepEqual(changed.valueChanges.map((c) => `${c.frozenText}→${c.currentText}`), ['12 %→13 %'])
})

test('G-K6 (#246): ein Wert, der nur der Prüfung dient, ist als solcher gekennzeichnet', () => {
  const v = (value: number, text: string) => ({ id: 'co2.price', title: 'CO₂-Preis je Tonne (Plausibilität)', norm: '§ 4', cite: 'UBA', value, text, validFrom: '2027-01-01', validTo: '2027-12-31' })
  const r = compareWithFrozen(
    { statements: [statement('t', 0)], legalBasis: { asOf: '2026-10-05', rules: [], values: [v(64.2, '64,20 €/t')] } },
    { statements: [statement('t', 0)], legalBasis: { values: [v(65.1, '65,10 €/t')] } },
    '2028-12-31', '2028-06-01',
  )
  assert.deepEqual(r.valueChanges, [{ id: 'co2.price', title: 'CO₂-Preis je Tonne (Plausibilität)', frozenText: '64,20 €/t', currentText: '65,10 €/t', checkOnly: true }])
})

// Durchsicht von S1-3 (S1, #316): Der Regelsatz der Umsatzsteuer ist kein `checkOnly` mehr, weil Mietfuchs mit ihm Steuer
// rechnet. Wer nur geprüft hat (CO₂-Plausibilität), hält das am eingefrorenen Wert fest; ein alter Stand ohne Kennzeichen
// stammt aus der Zeit, als der Satz nur der Prüfung diente.
test('S1-3: Regelsatz aus der CO₂-Prüfung bleibt ein Prüfwert, auch in einem alten Stand ohne Kennzeichen', () => {
  const rate = (value: number, checkOnly?: boolean) => ({ ...applied('ustg.standard-rate', value, `${value} %`), validFrom: '2021-01-01', ...(checkOnly === undefined ? {} : { checkOnly }) })
  const compare = (frozen: ReturnType<typeof rate>, now: ReturnType<typeof rate>) => compareWithFrozen(
    { statements: [statement('t', 0)], legalBasis: { values: [frozen] } },
    { statements: [statement('t', 0)], legalBasis: { values: [now] } },
    '2026-12-31', '2026-10-01',
  ).valueChanges.map((c) => c.checkOnly === true)
  assert.deepEqual(compare(rate(19), rate(20, true)), [true], 'alter Stand ohne Kennzeichen')
  assert.deepEqual(compare(rate(19, true), rate(20, true)), [true], 'eingefroren aus der Prüfung')
  assert.deepEqual(compare(rate(19, false), rate(20, false)), [false], 'gerechnet (Steuer, ab S1-6)')
})

// #691: Ein beschreibendes Feld, das erst nach dem Abschluss hinzukam (`suggestionScaling` an der Mieterabrechnung, `ended`
// am Anschreiben), fehlt im eingefrorenen Stand. Verglichen werden nur Salden; die Abrechnung erscheint nicht als abweichend.
test('#691: ein neu hinzugekommenes beschreibendes Feld macht keine Abweichung', () => {
  // Die heutige Berechnung trägt das Feld, der eingefrorene Stand (wie aus der Datenbank gelesen: `unknown`) nicht
  const current = { ...statement('t', 6667), suggestionScaling: 'days' as const }
  const r = compareWithFrozen(
    { statements: [statement('t', 6667)] },
    { statements: [current] },
    '2026-12-31', '2026-10-01',
  )
  assert.deepEqual(r, { comparable: true, deviations: [], valueChanges: [], deadline: '2026-12-31', deadlinePassed: false })
})

// #1547: Seitdem kann jede Position, die bei einem anderen Mieter nicht vereinbart ist, einen Cent anders gerundet sein.
test('#1547: Je Position mit „nicht vereinbart“ zählt ein Cent als Runden, an anderen bleibt es bei einem insgesamt', () => {
  const st = (shares: number[]) => ({
    ...statement('t', 0 - shares.reduce((a, x) => a + x, 0)), prepaymentCents: 0,
    rows: shares.map((shareCents, i) => ({ costItemId: `p${i}`, totalCents: 10001, shareCents })),
  })
  // `agreed`: an welchen Positionen beim Vermieter heute ein Teil „nicht vereinbart“ steht.
  const rounding = (now: number[], agreed: number[], reason = 'notAgreed', balance = 0) => compareWithFrozen({ statements: [st([5000, 5000, 5000, 5000])] },
    { statements: [{ ...st(now), balanceCents: st(now).balanceCents - balance }], landlord: { rows: agreed.map((i) => ({ costItemId: `p${i}`, landlordParts: [{ reason, cents: 5000 }] })) } }, '2026-12-31', '2026-10-01').deviations.map((d) => d.rounding === true)
  assert.deepEqual(rounding([5001, 5001, 5000, 5000], [0, 1]), [true])
  assert.deepEqual(rounding([5001, 5001, 5001, 5001], [0, 1, 2, 3]), [true])
  assert.deepEqual(rounding([5001, 5001, 5000, 5000], []), [false], 'zwei gewöhnliche Positionen')
  assert.deepEqual(rounding([5001, 5001, 5000, 5000], [2, 3]), [false], 'die Cent liegen an anderen Positionen')
  assert.deepEqual(rounding([5001, 5001, 5001, 5000], [0]), [false], 'zwei von drei an anderen')
  assert.deepEqual(rounding([5002, 5000, 5000, 5000], [0, 1]), [false], 'zwei Cent an einer Position')
  assert.deepEqual(rounding([5001, 5001, 5000, 5000], [0, 1], 'vacancy'), [false], 'Leerstand')
  assert.deepEqual(rounding([5001, 5001, 5000, 5000], [0, 1], 'notAgreed', 2), [false], 'der Saldo weicht weiter ab als die Positionen')
})

// Die Nachberechnung fragt `onlyRounded` ohne den Saldo: Die Grenze über alle Positionen muss es selbst ziehen.
test('#1547: Zwei gewöhnliche Positionen mit je einem Cent sind nicht nur gerundet', () => {
  const parts = (...shares: number[]) => new Map(shares.map((shareCents, i) => [`p${i}`, { totalCents: 10001, shareCents, laborCents: 0 }]))
  assert.equal(onlyRounded(parts(5000, 5000), parts(5001, 5001)), false)
  assert.equal(onlyRounded(parts(5000, 5000), parts(4999, 4999)), false)
  assert.equal(onlyRounded(parts(5000, 5000), parts(5001, 5001), new Set(['p0'])), true, 'einer davon nicht vereinbart')
  assert.equal(onlyRounded(parts(5000, 5000), parts(5001, 4999)), true, 'hebt sich auf')
})

// #1373: Runden heißt höchstens ein Cent an jeder Position und insgesamt, bei Anteil und Lohnanteil
test('#1373: Ein Cent zählt nur als Runden, wenn auch jede Position und ihr Lohnanteil höchstens einen Cent abweicht', () => {
  const st = (rows: [string, number, number][]) => ({
    ...statement('t', 0 - rows.reduce((a, r) => a + r[1], 0)), prepaymentCents: 0,
    rows: rows.map(([costItemId, shareCents, labor35aCents]) => ({ costItemId, totalCents: 90000, shareCents, labor35aCents })),
  })
  const rounding = (a: [string, number, number][], b: [string, number, number][]) =>
    compareWithFrozen({ statements: [st(a)] }, { statements: [st(b)] }, '2026-12-31', '2026-10-01').deviations.map((d) => d.rounding === true)
  assert.deepEqual(rounding([['w', 30000, 0], ['m', 20000, 0]], [['w', 30001, 0], ['m', 20000, 0]]), [true])
  assert.deepEqual(rounding([['w', 30000, 0], ['m', 20000, 0]], [['w', 35001, 0], ['m', 15000, 0]]), [false], 'gegengleich 50 €')
  assert.deepEqual(rounding([['w', 30000, 0]], [['w', 30001, 30000]]), [false], 'Lohnanteil 300 €')
  assert.deepEqual(rounding([['w', 30000, 10000]], [['w', 30001, 10001]]), [true])
})
