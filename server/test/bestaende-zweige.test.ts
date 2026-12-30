// Die Zufallsbestände aus server/testing/branchStocks.ts (#1340) erreichen die Zweige, für die sie gebaut sind: eigene
// Heizkostenabrechnung je Art der Anlage, hälftige Teilung nach § 5a CO2KostAufG, Vorwegabzug für Gewerbe, die Abrechnung
// nur über Heizkosten nach einem Auszug vor dem Abrechnungszeitraum, und die Kürzung bei verbilligter Vermietung mit Kauf
// oder Verkauf im Jahr. Geprüft wird hier nicht das Ergebnis (das tun die Handrechnungen und der Vergleich alt gegen
// neu, #1339), sondern dass der Zweig wirklich läuft und jede Position aufgeht. Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, rentSlicesOf, stockCarrySelfCents, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { CALENDAR_RULES, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { vatOfRate } from '../../shared/monthRate.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'
import { splitUsers, verifiedUsers } from '../testing/heatingUsers.ts'
import { dayByDay, eachDay, nextDay, personsOn, supports, usageOn } from '../testing/dayByDay.ts'
import { taxByDay } from '../testing/taxByDay.ts'
import { absorbedStock, caretakerOutsideStock, cheapOutsideStock, cheapNotAgreedStock, commercialStock, conversionBranch, halfSplitStock, heatingPeriodStock, installmentStock, meterGapBranch, meterGapEdgeBranch, ownDetailsStock, ownershipCommercialStock, ownershipDistributionStock, ownershipRestStock, ownershipEdgeStock, ownershipStock, overlapMeterStock, personGapStock, perUnitStock, selfHeatingStock, settleAll, vatStock, BRANCH_STOCK_TODAY, BRANCH_STOCKS, OWNERSHIP_KINDS, SELF_HEATING_KINDS, type BranchStock, type Settled, formerMeterBranch, roomConversionBranch, closedFuelStock, soldSpreadStock, heatingUserStock, USER_CASE_KINDS } from '../testing/branchStocks.ts'

const SEEDS = Number(process.env.INV_TO ?? 36)

// Was für jede Abrechnung jedes Bestands gilt: Jede Position geht auf, und jede Abrechnung ist die Summe ihrer Zeilen.
function sound(all: readonly Settled[], where: string): void {
  for (const { label, settlement, traces } of all) {
    for (const t of traces) assert.equal(t.lines.reduce((a, l) => a + l.cents, 0), t.amountCents, `${where}, ${label}: Position ${t.costItemId} geht nicht auf`)
    for (const st of settlement.statements) assert.equal(st.rows.reduce((a, r) => a + r.shareCents, 0), st.totalShareCents, `${where}, ${label}: Abrechnung ${st.tenancyId} ist nicht die Summe ihrer Zeilen`)
  }
}

test('Eigene Heizkostenabrechnung: jede Art der Anlage wird nach der Heizkostenverordnung verteilt', () => {
  const reached = new Map<string, number>()
  const seen = { interim: 0, noInterim: 0, vacancy: 0, selfUse: 0, flatRate: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, kind, year } = selfHeatingStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed} (${kind})`)
    const [{ settlement, traces, snapshot } = assert.fail('keine Abrechnung')] = all
    const own = traces.filter((t) => snapshot.costItems.find((c) => c.id === t.costItemId)?.key === 'heatingSystem')
    assert.ok(own.length > 0, `Startwert ${seed}: keine Position der eigenen Heizkostenabrechnung`)
    const errors = settlement.notices.filter((n) => n.level === 'error').map((n) => `${n.code}: ${n.text}`)
    assert.deepEqual(errors, [], `Startwert ${seed} (${kind}): Der Bestand ist nicht verteilbar`)
    assert.ok(own.every((t) => !t.forced), `Startwert ${seed} (${kind}): Heizpositionen nicht verteilt`)
    assert.ok((settlement.heating ?? []).some((h) => h.self), `Startwert ${seed} (${kind}): kein Ausweis der eigenen Heizkostenabrechnung`)
    reached.set(kind, (reached.get(kind) ?? 0) + 1)
    const reasons = new Set(settlement.landlord.rows.flatMap((r) => (r.landlordParts ?? []).filter((p) => p.cents !== 0).map((p) => p.reason)))
    if (source.readings.some((r) => r.meterId === 'wz-c' && r.date > `${year}-01-01` && r.date < `${year}-12-31`)) seen.interim++
    else seen.noInterim++
    if (reasons.has('vacancy')) seen.vacancy++
    if (reasons.has('selfUse')) seen.selfUse++
    if (reasons.has('flatRate')) seen.flatRate++
  }
  for (const kind of SELF_HEATING_KINDS) assert.ok((reached.get(kind) ?? 0) > 0, `${kind} kommt nicht vor: ${JSON.stringify([...reached])}`)
  assert.ok(Object.values(seen).every((n) => n > 0), `Mieterwechsel mit und ohne Zwischenablesung, Leerstand, Eigennutzung, Pauschale: ${JSON.stringify(seen)}`)
})

// Das Maß ist nicht der Kern von heute, sondern Version 0.29.0 am zerlegten Bestand (heatingUsers.ts): dort überschneidet sich
// nichts, und jeder vermietete Teil ist ein eigenes Mietverhältnis.
test('Eigene Heizkostenabrechnung mit Mietverhältnissen neben der Nutzung: jeder Mieter trägt die Summe seiner vermieteten Stücke', () => {
  const reached = new Map<string, number>()
  let [compared, zero, asked] = [0, 0, 0]
  for (let seed = 1; seed <= SEEDS * 2; seed++) {
    const { source, kind, year } = heatingUserStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed} (${kind})`)
    const [{ settlement, traces, snapshot } = assert.fail('keine Abrechnung')] = all
    const split = splitUsers(snapshot) ?? assert.fail(`Startwert ${seed} (${kind}): Der Bestand hat die Lage nicht`)
    reached.set(kind, (reached.get(kind) ?? 0) + 1)
    if (settlement.landlord.rows.some((r) => r.shareCents === 0 && (r.landlordParts ?? []).length > 1)) zero++
    // Fragt Mietfuchs nach einer Ablesung, ist nichts verteilt.
    if ((settlement.undistributed ?? []).length > 0) { asked++; continue }
    assert.notEqual(verifiedUsers(snapshot, [], traces), null, `Startwert ${seed} (${kind}): Ein Anteil ist nicht die Summe der Stücke`)
    compared++
    assert.ok(Object.values(split.lage).some(Boolean))
  }
  for (const kind of USER_CASE_KINDS) assert.ok((reached.get(kind) ?? 0) > 0, `${kind} kommt nicht vor`)
  assert.ok(compared > SEEDS && zero > 0, `verglichen ${compared}, Zeile über 0 € ${zero}, nachgefragt ${asked}`)
})

test('Hälftige Teilung nach § 5a CO2KostAufG: Die Entlastung steht in den Abrechnungen der Mieter', () => {
  let [relief, change] = [0, 0]
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source } = halfSplitStock(seed)
    const all = settleAll(source, { from: 2026, to: 2028 })
    sound(all, `Startwert ${seed}`)
    const rows = all.flatMap((a) => a.settlement.statements.flatMap((s) => s.rows.filter((r) => r.kind === 'gmodgRelief')))
    assert.ok(rows.every((r) => r.shareCents <= 0), `Startwert ${seed}: Eine Entlastung belastet`)
    relief += rows.filter((r) => r.shareCents < 0).length
    if (source.tenancies.length > 3) change++
  }
  assert.ok(relief > SEEDS && change > 0, `Zeilen der Entlastung ${relief}, Bestände mit Mieterwechsel ${change}`)
})

test('Vorwegabzug für Gewerbe: Gewerbe trägt den Abzug, die Wohnungen den Rest', () => {
  const sides = { commercial: 0, rest: 0, both: 0 }
  let [amount, percent] = [0, 0]
  const checked = { persons: 0, other: 0 }
  let general = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = commercialStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    for (const row of all.flatMap((a) => a.settlement.statements.flatMap((s) => s.rows))) if (row.commercialShare) sides[row.commercialShare.side]++
    // Gegenprobe mit dem unabhängigen Rechner, auch wo eine Einheit im Jahr zum Gewerbe wird (Personentage je Seite).
    const [{ snapshot, traces } = assert.fail('keine Abrechnung')] = all
    for (const item of snapshot.costItems) {
      if (!item.commercialShare || !supports(snapshot, item)) continue
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      if (own.kind !== 'shares') { assert.ok(trace.forced, `Startwert ${seed}, ${item.id}: Der Rechner findet keine Basis, der Kern verteilt`); continue }
      checked[item.key === 'persons' ? 'persons' : 'other']++
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, Position ${item.id} (${item.key}, ${JSON.stringify(item.commercialShare)}): ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct\n${JSON.stringify([...own.exact])}\n${JSON.stringify(trace.lines.map((l) => [l.recipient, l.exact]))}\n${JSON.stringify(snapshot.units)}\n${JSON.stringify(snapshot.tenancies.map((t) => [t.id, t.unitId, t.start, t.end, t.persons]))}`)
      }
    }
    for (const c of source.costItems) { if (c.commercialShare?.mode === 'amount') amount++; if (c.commercialShare?.mode === 'percent') percent++ }
    if (all.some((a) => a.settlement.statements.some((st) => st.rows.some((r) => r.costItemId === 'strom-abzug' && r.commercialShare)))) general++
  }
  assert.ok(sides.commercial > 0 && sides.rest > 0 && sides.both > 0 && amount > 0 && percent > 0, `Seiten ${JSON.stringify(sides)}, fester Betrag ${amount}, Prozent ${percent}`)
  assert.ok(checked.persons > SEEDS / 3 && checked.other > SEEDS / 3, `mit dem Rechner verglichen: ${JSON.stringify(checked)}`)
  assert.ok(general > SEEDS / 2, `Abzug des Betriebsstroms, der dem Vorwegabzug seiner Stromrechnung folgt: ${general} Bestände`)
})

// #1421: Tage, an denen keine Einheit der Position Personen trägt, bleiben beim Vermieter. Der unabhängige Rechner zählt sie Tag
// für Tag und kennt die Tagesspannen des Kerns nicht.
test('Personenschlüssel mit Tagen ohne Einheit: Jede Position wie Tag für Tag gerechnet, der Teil ohne Personen beim Vermieter', () => {
  const seen = { persons: 0, withGap: 0, without: 0, other: 0, notice: 0 }
  for (let seed = 1; seed <= SEEDS * 3; seed++) {
    const { source, year } = personGapStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const [{ snapshot, traces, settlement } = assert.fail('keine Abrechnung')] = all
    for (const item of snapshot.costItems) {
      if (!supports(snapshot, item)) continue
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      // Nach Fläche findet der Rechner keine Basis, sobald an einem Tag nur eine Einheit ohne Fläche mitrechnet (der Kern lässt
      // den Teil dieser Tage beim Vermieter); diese Positionen bleiben hier aus.
      if (own.kind !== 'shares') { assert.ok(trace.forced || item.key !== 'persons', `Startwert ${seed}, ${item.id}: Der Rechner findet keine Basis, der Kern verteilt`); continue }
      // Überschneiden sich zwei Mietverhältnisse, kennt der Rechner die Reste des Vermieters nur zusammen: dort nur die Mieter.
      const tenantIds = new Set(snapshot.tenancies.map((t) => t.id))
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        if (own.overlap && !tenantIds.has(recipient)) continue
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, Position ${item.id} (${item.key}): ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct`)
      }
      if (item.key !== 'persons') { seen.other++; continue }
      seen.persons++
      const said = settlement.notices.some((n) => n.code === 'persons.gap' && n.subject?.id === item.id)
      if (said) { seen.withGap++; seen.notice++ } else seen.without++
    }
  }
  assert.ok(seen.withGap > SEEDS && seen.without > SEEDS / 2 && seen.other > SEEDS, JSON.stringify(seen))
})

// Was aus dem Warmwasserhahn kommt, steckt auch in der Wasserrechnung des Hauses (eine Tatsache, keine Vorschrift): Beim Schlüssel
// nach Kaltwasserverbrauch zählt der Warmwasserzähler deshalb mit, auch der eines Zimmers neben dem Kaltwasserzähler seiner Wohnung. Er sitzt in einer eigenen Leitung.
test('Warmwasserzähler eines Zimmers neben dem Zähler der Wohnung: Der Kern rechnet wie Tag für Tag, von Hand 3,00 €/m³', () => {
  // Von Hand: 1.200 € für 400 m³ am Hauptzähler sind 3,00 €/m³. „a“ misst 60 m³. Die Wohnung mit Zimmern misst 60 m³ kalt (Zimmer
  // eigen 20 m², Zimmer vermietet 40 m²: 20 und 40 m³), dazu das eigene Zimmer 5 m³ warm. „ohne“ hat keinen Zähler, der Rest von
  // 275 m³ (825 €) bleibt beim Vermieter. a 180 €, Zimmer vermietet 120 €, eigenes Zimmer (20 + 5) × 3 = 75 €. Zusammen 1.200 €.
  const like = overlapMeterStock(1).source
  const [unit, tenancy, meter, item] = [like.units[0], like.tenancies[0], like.meters[0], like.costItems[0]]
  if (!unit || !tenancy || !meter || !item) assert.fail('Muster fehlt')
  const tenant = (unitId: string) => ({ ...tenancy, id: `t-${unitId}`, unitId, start: '2020-01-01', end: null })
  const uses: [string, string | null, 'kaltwasser' | 'warmwasser', number][] = [['haupt', null, 'kaltwasser', 400], ['za', 'a', 'kaltwasser', 60], ['zw', 'w', 'kaltwasser', 60], ['zwarm', 'w-eigen', 'warmwasser', 5]]
  const source = {
    ...like, costItems: [{ ...item, period: '2026-01', amountCents: 120000 }], tenancies: ['a', 'w-miete', 'ohne'].map(tenant),
    units: [{ ...unit, id: 'a' }, { ...unit, id: 'ohne' }, { ...unit, id: 'w', areaM2: 60, participates: false }, { ...unit, id: 'w-eigen', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true }, { ...unit, id: 'w-miete', areaM2: 40, parentUnitId: 'w' }],
    meters: uses.map(([id, unitId, type]) => ({ ...meter, id, unitId, type })), readings: uses.flatMap(([meterId, , , value]) => [{ meterId, date: '2025-12-31', value: 0 }, { meterId, date: '2026-12-31', value }]),
  } as typeof like
  const [{ traces, snapshot } = assert.fail('keine Abrechnung')] = settleAll(source, { from: 2026, to: 2026 })
  assert.deepEqual(Object.fromEntries((traces[0]?.lines ?? []).filter((l) => l.cents !== 0).map((l) => [l.recipient, l.cents])), { 't-a': 18000, 't-w-miete': 12000, selfUse: 7500, mainMeterRest: 82500 })
  const [costItem] = snapshot.costItems
  const own = costItem ? dayByDay(snapshot, costItem) : assert.fail('Position fehlt')
  assert.deepEqual(own.kind === 'shares' ? Object.fromEntries([...own.exact].map(([k, v]) => [k, Math.round(v)])) : own, { 't-a': 18000, 't-w-miete': 12000, selfUse: 7500, mainMeterRest: 82500 })

  let checked = 0
  for (let seed = 1; seed <= SEEDS * 3; seed++) {
    const { source: edge, year } = ownershipEdgeStock(seed)
    if (year === undefined) continue
    for (const { snapshot: snap, traces: all } of settleAll(edge, { from: year, to: year })) {
      const water = snap.costItems.find((c) => c.id === 'wasser')
      const trace = all.find((t) => t.costItemId === 'wasser')
      if (!water || !trace) continue
      const day = dayByDay(snap, water)
      if (day.kind !== 'shares') assert.fail(`Startwert ${seed}: Der Rechner findet keine Basis`)
      checked++
      for (const r of new Set([...day.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        const got = trace.lines.find((l) => l.recipient === r)?.exact ?? 0
        assert.ok(Math.abs(got - (day.exact.get(r) ?? 0)) < 1e-4, `Startwert ${seed}: ${r} trägt im Kern ${got} ct, Tag für Tag gerechnet ${day.exact.get(r) ?? 0} ct`)
      }
    }
  }
  assert.ok(checked > 0, 'kein Bestand mit Wasser hinter dem Hauptzähler')
})

test('Abweichende Heizperiode: Wer vor dem Abrechnungszeitraum auszieht, bekommt eine Abrechnung nur über seine Heizkosten', () => {
  const seen = { own: 0, separate: 0, heatingOnly: 0, heatingSettlements: 0, movedOutInHeatingSettlement: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, way } = heatingPeriodStock(seed)
    const all = settleAll(source)
    sound(all, `Startwert ${seed}`)
    seen[way]++
    const movedOut = source.tenancies[0]?.id ?? assert.fail('kein Mietverhältnis')
    for (const a of all) {
      seen.heatingOnly += a.settlement.statements.filter((s) => s.heatingOnly).length
      if (!a.label.startsWith('Heizung')) continue
      seen.heatingSettlements++
      if (a.settlement.statements.some((s) => s.tenancyId === movedOut && s.totalShareCents !== 0)) seen.movedOutInHeatingSettlement++
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen))
})

test('Kauf und Verkauf mit verbilligter Vermietung: Die Anlage V kürzt, und jede Abrechnung geht auf', () => {
  const cut = new Map<string, number>()
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, kind } = ownershipStock(seed)
    sound(settleAll(source), `Startwert ${seed} (${kind})`)
    for (const year of [2024, 2025, 2026, 2027, 2028]) {
      const report = taxReportFor(source, TAX_STOCK_PROPERTY, year)
      for (const item of report.expenses.items) assert.equal(item.privateCents + (item.gratuitousCents ?? 0) + (item.deferredCents ?? 0) + item.deductibleCents, item.amountCents, `Startwert ${seed}, ${year}: Zeile ${item.costItemId} der Werbungskosten geht nicht auf`)
      if (report.expenses.items.some((i) => (i.gratuitousCents ?? 0) !== 0)) cut.set(kind, (cut.get(kind) ?? 0) + 1)
    }
  }
  for (const kind of OWNERSHIP_KINDS) assert.ok((cut.get(kind) ?? 0) > 0, `${kind}: keine gekürzte Zeile: ${JSON.stringify([...cut])}`)
})

// Kauf und Verkauf im Jahr, Tag für Tag nachgerechnet (docs/entwicklung/steuer.md, „Kauf oder Verkauf im Jahr“): Statt des
// Jahres zählt die Besitzzeit, vom Übergang von Nutzen und Lasten bis zum Ende des letzten eigenen Monats. Jeder
// Empfänger der unveränderten Abrechnung zählt mit dem Teil seiner Menge in der Besitzzeit; das Verhältnis dieser Teile
// ist sein Anteil an der Position, und gekürzt wird dieser Anteil mal (1 − Quote). Die Quote (Entgelt durch ortsübliche
// Miete) kommt aus dem Bericht; **die Tage und Mengen der Besitzzeit rechnet der unabhängige Rechner**. Ein Tag zu früh
// oder zu spät verschiebt den Anteil um rund ein 365stel der Position und fällt damit auf.
test('Kauf und Verkauf: Gekürzt wird je Position der Anteil des Mieters in der Besitzzeit, Tag für Tag gezählt', () => {
  const seen = { checked: 0, negativeRest: 0, cut: 0, bought: 0, sold: 0, firstOfMonth: 0, midMonth: 0, keys: new Set<string>(), rest: 0, commercial: 0, outside: 0, bounded: 0, missing: 0, unasked: 0, rebuilt: 0 }
  const failures: string[] = []
  for (let seed = 1; seed <= SEEDS * 5; seed++) {
    const { source: drawn, year, bought, sold } = seed > SEEDS * 4 ? ownershipRestStock(seed) : seed > SEEDS * 3 ? ownershipCommercialStock(seed) : ownershipDistributionStock(seed)
    // In jedem Monat 0 € direkt gezahlt: Damit ist auch für Zeit außerhalb der Abrechnung beantwortet, was der Mieter an Umlagen
    // zahlt, und die Quote ist keine Untergrenze (#1423).
    const answered = Array.from({ length: 12 }, (_, m) => ({ from: `${year}-${String(m + 1).padStart(2, '0')}`, monthlyCents: 0 }))
    const source = { ...drawn, tenancies: drawn.tenancies.map((t) => ({ ...t, directCharges: answered })) }
    const period = calendarYearPeriod(year)
    // Verkauf am Monatsersten: Die Miete des Monats war noch nicht fällig, er gehört dem Erwerber. Ab dem 8.: Sie war
    // fällig (dritter Werktag, § 556b Abs. 1 BGB), der Monat bleibt.
    const lastOwned = sold === null ? period.to : sold.endsWith('-01') ? nextDay(sold, -1) : nextDay(`${nextDay(`${sold.slice(0, 7)}-28`, 4).slice(0, 7)}-01`, -1)
    const window = { from: bought ?? period.from, to: lastOwned }
    const snapshot = snapshotFor(source, TAX_STOCK_PROPERTY, period)
    const report = taxReportFor(source, TAX_STOCK_PROPERTY, year)
    const split = (report.cheapRent?.units ?? []).flatMap((u) => u.tenancies.filter((t) => t.verdict === 'split'))
    // Pauschale und Inklusivmiete kürzt die Steuer nach Fläche und Tagen statt nach dem Anteil der Abrechnung; solche Bestände
    // bleiben hier aus.
    if (split.some((t) => { const own = source.tenancies.find((x) => x.id === t.tenancyId); return own?.costModel === 'flatRate' || own?.costModel === 'inclusive' })) continue
    for (const item of snapshot.costItems) {
      // Nur Positionen, deren Anteil nach der Regel der Menge folgt: die gewöhnlichen Schlüssel ohne Sonderfall, die
      // Direktzuordnung und der Verbrauch (#1380), auch mit einem nach Zählern, Fläche, Personen oder Einheiten verteilten Rest
      // und mit Vorwegabzug für Gewerbe (#1418).
      if (!['area', 'units', 'persons', 'custom', 'devices', 'external', 'direct', 'meter'].includes(item.key)) continue
      // Den Abzug des Betriebsstroms hebt eine Ausgleichszeile auf, er wird nicht gekürzt (steuer.md).
      if (item.operatingPower === 'deduction' || item.doneByCaretaker || (item.notAgreedTenancyIds ?? []).length > 0 || item.serviceFrom !== undefined) continue
      const row = report.expenses.items.find((r) => r.costItemId === item.id)
      const own = dayByDay(snapshot, item, window)
      const whole = dayByDay(snapshot, item)
      if (!row || own.kind !== 'shares' || whole.kind !== 'shares' || whole.overlap) continue
      // Misst der Hauptzähler im Jahr oder in der Besitzzeit weniger als die Wohnungszähler, ist der Rest negativ. Die
      // Steuer zählt ihn dann als 0 (steuer.md); der Rechner hier zöge ihn von der Basis ab. Diese Bestände bleiben aus:
      // Über 1.500 Startwerte waren sie die einzigen Abweichungen beim Verbrauch.
      const negativeRest = (r: typeof own): boolean => (r.exact.get('mainMeterRest') ?? 0) * item.amountCents < 0 || r.selfRest * item.amountCents < 0
      if (item.key === 'meter' && (own.negativeRest || whole.negativeRest || negativeRest(own) || negativeRest(whole))) { seen.negativeRest++; continue }
      // Fehlt der verbilligten Wohnung jeder Zähler, teilt die Abrechnung ihr nichts zu, und die Steuer kürzt nach Fläche (#1451); eine
      // Wohnung mit Zähler darf hier nicht landen.
      if (item.key === 'meter' && split.some((t) => own.exact.get(t.tenancyId) === undefined || !(snapshot.meters ?? []).some((m) => m.unitId === source.tenancies.find((x) => x.id === t.tenancyId)?.unitId))
        && row.steps.some((s) => String(s.value).includes('fehlt eine Angabe'))) { seen.missing++; continue }
      // Ebenso ein verbilligter Mieter ohne Personenzahl beim Schlüssel nach Personen (#1617): Sein Teil geht nach Fläche und Tagen. Nachgerechnet in steuer-anteile.test.ts und steuer-verteilung-kern.test.ts.
      if (item.key === 'persons' && snapshot.tenancies.some((t) => { if (!split.some((x) => x.tenancyId === t.id)) return false; const u = snapshot.units.find((x) => x.id === t.unitId); const days = eachDay(period.from, period.to).filter((d) => t.start <= d && (t.end === null || d <= t.end)); return u !== undefined && u.areaM2 > 0 && days.length > 0 && days.every((d) => personsOn(t, d) === 0) })) { seen.unasked++; continue }
      // Die Quote, wie der Bericht sie nennt (auf zwei Stellen abgeschnitten); unentgeltlich ist höchstens alles, auch wenn
      // das Entgelt durch Gutschriften unter 0 fällt.
      const raw = split.reduce((a, t) => a + (own.exact.get(t.tenancyId) ?? 0) * Math.min(1, 1 - (t.quotePercent ?? 100) / 100), 0)
      // Die Kürzung kommt aus dem abziehbaren Teil und ist darauf begrenzt.
      const limit = row.amountCents - row.privateCents
      const expected = limit >= 0 ? Math.min(Math.max(Math.round(raw), 0), limit) : Math.max(Math.min(Math.round(raw), 0), limit)
      const got = row.gratuitousCents ?? 0
      seen.checked++
      if (got !== 0) { seen.cut++; if (item.meterRest && item.meterRest.key !== 'landlord') seen.rest++; if (item.commercialShare) seen.commercial++; seen.keys.add(item.key); if (bought) seen[bought.endsWith('-01') ? 'firstOfMonth' : 'midMonth']++; if (bought) seen.bought++; if (sold) seen.sold++ }
      // Quote auf zwei Stellen und Cent je Mietverhältnis: ein paar Cent Spielraum, weit unter einem Tag der Position.
      const slack = Math.max(15, Math.abs(item.amountCents) * 0.0002)
      // Liegt eine betroffene Wohnung in der Besitzzeit an einem Tag außerhalb der Abrechnung, geht ihr Teil dort nach Fläche (#1442). Den Wert
      // rechnet taxByDay.ts, Tag für Tag; wo es nichts sagt (Vorwegabzug, Rest mit eigenem Schlüssel, Geräte), gilt nur die Schranke des Abziehbaren.
      const only = item.key === 'direct' ? [item.directUnitId] : item.key === 'custom' ? null : item.participantUnitIds ?? null
      const affected = snapshot.units.filter((u) => !only || only.includes(u.id))
      // Ebenso, was vereinbarte Anteile oder die Wohnungszähler keiner Wohnung zuordnen: nach Fläche an alle (#1509).
      const unassigned = item.key === 'custom' || Math.abs(own.exact.get('mainMeterRest') ?? 0) > 1e-9
      // Vorwegabzug, und eine Einheit wechselt im Jahr zwischen Wohnung und Laden: Der Betrag jeder Seite liegt gleichmäßig auf den Tagen des Jahres,
      // an denen es sie gibt; in der Besitzzeit zählen ihre Tage darin, gemessen an höchstens so vielen, wie die Besitzzeit hat, und auf der Seite teilen die Mengen dieser Tage (#1528). Nach Fläche und Einheiten steht der Wert hier, sonst gilt nur die Schranke des Abziehbaren.
      // Ebenso, wenn auf einer Seite niemand Personen hat: Ihr Teil geht nach Fläche an diese Seite (#1508).
      const personsIn = (u: (typeof affected)[number], d: string): number => {
        const t = snapshot.tenancies.find((x) => x.unitId === u.id && x.start <= d && (x.end === null || d <= x.end))
        return usageOn(u, d) === 'eigen' ? u.selfPersons ?? 0 : t ? personsOn(t, d) : 1
      }
      const rebuilt = affected.some((u) => (u.kindChanges ?? []).some((k) => k.from > period.from))
// Leerstand allein zählt nicht als Person: Dann misst der Schlüssel auf dieser Seite nichts.
      const measured = (side: typeof affected): boolean => side.some((u) => eachDay(window.from, window.to).some((d) => (usageOn(u, d) === 'eigen' || snapshot.tenancies.some((x) => x.unitId === u.id && x.start <= d && (x.end === null || d <= x.end))) && personsIn(u, d) > 0))
      const nobody = item.key === 'persons' && !rebuilt && [true, false].some((shop) => { const side = affected.filter((u) => (u.kind === 'gewerbe') === shop); return side.length > 0 && !measured(side) })
      if (item.commercialShare && (rebuilt || nobody) && !affected.some((u) => eachDay(window.from, window.to).some((d) => usageOn(u, d) === 'ausgenommen'))) {
        seen.rebuilt++
        const part = item.commercialShare.mode === 'percent' ? item.commercialShare.basisPoints / 10000 : item.commercialShare.amountCents / item.amountCents
        const isShop = (u: (typeof affected)[number], d: string): boolean => ((u.kindChanges ?? []).filter((k) => k.from <= d).sort((a, b) => (a.from < b.from ? -1 : 1)).at(-1)?.kind ?? u.kind) === 'gewerbe'
        const list = eachDay(window.from, window.to)
        const sides = [true, false].map((shop) => {
          const on = (d: string): typeof affected => affected.filter((u) => isShop(u, d) === shop)
          const own = list.filter((d) => on(d).length > 0)
          // Die Gewerbeseite teilt nie nach Personen, sondern nach Fläche; ohne eine einzige Person auch die andere.
          const lives = (u: (typeof affected)[number], d: string): boolean => usageOn(u, d) === 'eigen' || snapshot.tenancies.some((x) => x.unitId === u.id && x.start <= d && (x.end === null || d <= x.end))
          const idle = item.key === 'persons' && (shop || !own.some((d) => on(d).some((u) => lives(u, d) && personsIn(u, d) > 0)))
          const size = (u: (typeof affected)[number], d: string): number => (item.key === 'area' || idle ? u.areaM2 : item.key === 'persons' ? personsIn(u, d) : 1)
          const all = eachDay(period.from, period.to).filter((d) => on(d).length > 0).length
          return { shop, size, weight: all === 0 ? 0 : ((shop ? part : 1 - part) * own.length) / Math.min(all, list.length), base: own.reduce((x, d) => x + on(d).reduce((y, u) => y + size(u, d), 0), 0) }
        })
        const weights = sides.reduce((x, side) => x + side.weight, 0)
        let want = 0
        for (const d of list) for (const t of split) {
          const s = source.tenancies.find((x) => x.id === t.tenancyId)
          const flat = affected.find((u) => u.id === s?.unitId)
          if (!s || !flat || s.start > d || (s.end !== null && s.end < d)) continue
          const side = sides.find((x) => x.shop === isShop(flat, d))
          if (side) want += (item.amountCents * (side.weight / weights) * side.size(flat, d) * Math.min(1, 1 - (t.quotePercent ?? 100) / 100)) / side.base
        }
        if (nobody || ['area', 'units'].includes(item.key) ? Math.abs(got - want) > slack : Math.abs(got) > Math.abs(limit)) failures.push(`Startwert ${seed}, ${item.id} (${item.key}), Umbau mit Vorwegabzug: gekürzt ${got} ct statt ${want} ct`)
        continue
      }
      if (item.key !== 'amounts' && (unassigned || affected.some((u) => eachDay(window.from, window.to).some((d) => usageOn(u, d) === 'ausgenommen')))) {
        seen.outside++
        const byDay = taxByDay(snapshot, item, new Set(split.map((t) => t.tenancyId)), window)
        if (byDay) seen.bounded++
        const want = byDay ? split.reduce((a, t) => a + (byDay.shares.get(t.tenancyId) ?? 0) * item.amountCents * Math.min(1, 1 - (t.quotePercent ?? 100) / 100), 0) : null
        if (want === null ? Math.abs(got) > Math.abs(limit) : Math.abs(got - want) > slack) failures.push(`Startwert ${seed}, ${item.id} (${item.key}), Zeit außerhalb oder Rest ohne Wohnung: gekürzt ${got} ct statt ${want} ct`)
        continue
      }
      if (Math.abs(got - expected) > slack) failures.push(`Startwert ${seed}, ${item.id} (${item.amountCents} ct, ${item.key}), Kauf ${bought ?? '-'}, Verkauf ${sold ?? '-'}, Besitzzeit ${window.from} bis ${window.to}: gekürzt ${got} ct, Tag für Tag gerechnet ${expected} ct`)
    }
  }
  if (process.env.INV_SHOW) console.log(failures.join("\n"))
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} Abweichungen`)
  assert.ok(seen.cut > SEEDS && seen.bought > 0 && seen.sold > 0 && seen.firstOfMonth > 0 && seen.midMonth > 0 && seen.keys.size >= 8 && seen.rest > SEEDS && seen.commercial > SEEDS && seen.negativeRest < seen.checked / 20 && seen.bounded > SEEDS && seen.missing > 0 && seen.missing < seen.checked / 20 && seen.unasked > 0 && seen.unasked < seen.checked / 20 && seen.outside < seen.checked / 2 && seen.rebuilt > SEEDS, `negativer Rest ${seen.negativeRest}, geprüft ${seen.checked}, mit Zeit außerhalb ${seen.outside}, davon mit engen Schranken ${seen.bounded}, ohne Zähler ${seen.missing}, ohne Personenzahl ${seen.unasked}, gekürzt ${seen.cut}, Kauf ${seen.bought}, Verkauf ${seen.sold}, Monatserster ${seen.firstOfMonth}, im Monat ${seen.midMonth}, verteilter Rest ${seen.rest}, Vorwegabzug ${seen.commercial}, Schlüssel ${[...seen.keys]}`)
})

// Umsatzsteuer auf die Miete je Monat, eigens gerechnet: Der Regelsatz ist 19 % (§ 12 Abs. 1 UStG). Bemessungsgrundlage ist
// das Entgelt (§ 10 Abs. 1 UStG): Bei „zuzüglich Umsatzsteuer“ kommt die Steuer zur Rate hinzu (Rate × 19 %), sonst steckt
// sie in der Rate (Rate × 19/119, UStAE 10.1 Abs. 3). Je Bestandteil und Monat kaufmännisch auf den Cent, im angebrochenen
// Monat von der Rate nach Kalendertagen (docs/entwicklung/verteilung.md, „Die Monatsregel“).
test('Umsatzsteuer auf die Miete: Die Steuer im Soll jedes Monats ist 19 % der Rate, hinzu oder darin, auf den Cent gerundet', () => {
  const seen = { onTop: 0, included: 0, ended: 0, laterStep: 0, partialMonth: 0, months: 0, roundsUp: 0, baseRent: 0, prepayment: 0, heating: 0, flatRate: 0, parking: 0 }
  const rateIn = (steps: readonly { from: string, monthlyCents: number }[], month: string): number => steps.reduce((a, x) => (x.from <= month ? x.monthlyCents : a), 0)
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = vatStock(seed)
    const period = calendarYearPeriod(year)
    const ledger = rentLedger(snapshotFor(source, TAX_STOCK_PROPERTY, period), { asOf: BRANCH_STOCK_TODAY })
    for (const t of source.tenancies) {
      if ((t.vat ?? []).length === 0) continue
      const row = ledger.rows.find((r) => r.tenancyId === t.id) ?? assert.fail(`Startwert ${seed}: keine Zeile im Mietkonto für ${t.id}`)
      if ((t.vat ?? []).length > 1) seen.laterStep++
      for (const m of row.months) {
        const month = `${year}-${String(m.month).padStart(2, '0')}`
        const all = eachDay(`${month}-01`, period.to).filter((d) => d.startsWith(month))
        const mine = all.filter((d) => t.start <= d && (t.end === null || d <= t.end))
        // Die Stufe der Steuerstaffel, die im Monat gilt; nach dem Ende der Option ist der Monat steuerfrei.
        const step = (t.vat ?? []).reduce<NonNullable<typeof t.vat>[number] | null>((a, x) => (x.from <= month ? x : a), null)
        const taxed = step !== null && step.treatment === 'opted'
        const components: [keyof typeof seen, readonly { from: string, monthlyCents: number }[]][] = [
          ['baseRent', t.baseRents ?? []], ['prepayment', t.prepayments ?? []], ['heating', t.heatingPrepayments ?? []], ['flatRate', t.flatRates ?? []],
          ['parking', t.parking === 'separate' ? t.parkingRents ?? [] : []],
        ]
        let [vat, gross] = [0, 0]
        for (const [name, steps] of components) {
          const net = Math.round((rateIn(steps, month) * mine.length) / all.length)
          const exact = !taxed ? 0 : step.onTop === 'yes' ? (net * 19) / 100 : (net * 19) / 119
          const tax = Math.round(exact)
          if (tax > exact) seen.roundsUp++
          if (tax !== 0) seen[name]++
          vat += tax
          gross += taxed && step.onTop === 'yes' ? net + tax : net
        }
        const where: string = `Startwert ${seed}, ${t.id}, ${month} (${mine.length} von ${all.length} Tagen, Staffel ${JSON.stringify(t.vat)}, Kaltmiete ${JSON.stringify(t.baseRents)}, Vorauszahlung ${JSON.stringify(t.prepayments)})`
        assert.equal(m.sollVatCents ?? 0, vat, `${where}: Umsatzsteuer im Soll`)
        assert.equal(m.sollCents, gross, `${where}: Soll brutto`)
        seen.months++
        if (mine.length > 0 && mine.length < all.length) seen.partialMonth++
        if (mine.length > 0 && !taxed) seen.ended++
        if (mine.length > 0 && taxed) seen[step.onTop === 'yes' ? 'onTop' : 'included']++
      }
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen))
})

// Ein steuerpflichtiger Teil der Rate (Option nur für einen Teil der Räume, § 9 UStG): Nur
// dieser Teil trägt Steuer. Kein Bestand erreicht das, weil die Staffel die Teiloption noch nicht kennt (`share` ist dort
// immer 1); geprüft wird die Rechnung selbst. 1.000,01 € zu 40 %: steuerpflichtig 400,00 €, Steuer 76,00 €; die Steuer
// im Betrag: 400,00 € × 19/119 = 63,87 €.
test('Umsatzsteuer auf einen Teil der Rate: Nur der steuerpflichtige Teil trägt Steuer', () => {
  const partial = { month: '2025-01', taxable: true, rate: 19, share: 0.4, fallback: null, wouldBeRate: 19 }
  assert.deepEqual(vatOfRate(100001, { ...partial, onTop: 'yes' }), { grossCents: 107601, vatCents: 7600 })
  assert.deepEqual(vatOfRate(100001, { ...partial, onTop: 'no' }), { grossCents: 100001, vatCents: 6387 })
  assert.deepEqual(vatOfRate(-100001, { ...partial, onTop: 'yes' }), { grossCents: -107601, vatCents: -7600 }, 'Gutschrift spiegelbildlich')
})

// Tilgung unter einer Ratenvereinbarung über einen Mietrückstand, von Hand nach der Regel (docs/entwicklung/
// kaution-raten.md, „Stundung in der Tilgung“; § 366 Abs. 2 BGB: die fällige Schuld zuerst): Miete 500,00 € ab Januar 2025,
// gezahlt nur der Januar. Am 01.04. Vereinbarung über Februar und März, zwei Raten zu 500,00 € am 15.05. und 15.06.
//   - Zahlung am 03.04.: Keine Rate ist fällig, also tilgt sie die Miete für April, nicht den Februar.
//   - Zahlung am 16.05.: Die Rate vom 15.05. ist fällig, die Miete für Mai auch; unter fälligen Schulden die ältere: der Februar.
//   - Zahlung am 20.05.: Die zweite Rate ist erst im Juni fällig, also die Miete für Mai.
//   - Zahlung am 16.06. über 1.000,00 €: die Rate für März, dann die Miete für Juni.
// Maßgeblich ist der Tag der Fälligkeit der Rate, nicht ihr Monat (§ 366 Abs. 2 BGB).
test('Ratenvereinbarung: Eine Zahlung tilgt gestundete Monate erst mit ihrer Rate, vorher die laufende Miete', () => {
  const period = calendarYearPeriod(2025)
  const pay = (id: string, date: string, amountCents: number) => ({ id, tenancyId: 't', date, amountCents, kind: 'rent' as const })
  const paidAt = (asOf: string, payments: ReturnType<typeof pay>[]): number[] => {
    const source: BranchStock = {
      properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null }],
      units: [{ id: 'w', propertyId: TAX_STOCK_PROPERTY, name: 'Wohnung', areaM2: 60, participates: true }],
      tenancies: [{ id: 't', unitId: 'w', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] }],
      costItems: [], meters: [], readings: [], payments, closedSettlements: [],
      installmentPlans: [{
        id: 'raten', tenancyId: 't', subject: 'arrears', agreedOn: '2025-04-01', createdOn: '2025-04-01', totalCents: 100000, acceleration: false,
        rates: [{ dueOn: '2025-05-15', cents: 50000 }, { dueOn: '2025-06-15', cents: 50000 }], months: [{ month: '2025-02', cents: 50000 }, { month: '2025-03', cents: 50000 }],
      }],
    }
    const row = rentLedger(snapshotFor(source, TAX_STOCK_PROPERTY, period), { asOf }).rows.find((r) => r.tenancyId === 't') ?? assert.fail('keine Zeile im Mietkonto')
    return row.months.slice(0, 6).map((m) => m.paidCents)
  }
  const january = pay('p1', '2025-01-03', 50000)
  const april = pay('p2', '2025-04-03', 50000)
  const may = pay('p3', '2025-05-16', 50000)
  const may2 = pay('p4', '2025-05-20', 50000)
  const june = pay('p5', '2025-06-16', 100000)
  //                                                                      Jan    Feb    Mär    Apr    Mai    Jun
  assert.deepEqual(paidAt('2025-04-30', [january, april]), [50000, 0, 0, 50000, 0, 0])
  assert.deepEqual(paidAt('2025-05-17', [january, april, may]), [50000, 50000, 0, 50000, 0, 0])
  assert.deepEqual(paidAt('2025-05-31', [january, april, may, may2]), [50000, 50000, 0, 50000, 50000, 0])
  assert.deepEqual(paidAt('2025-06-30', [january, april, may, may2, june]), [50000, 50000, 50000, 50000, 50000, 50000])
})

test('Etagenheizungen: Eingestuft wird über die vermieteten Wohnungen mit Rechnung, und ihre CO₂-Kosten sind die der Rechnungen', () => {
  let [relief, vacancy, noInvoice] = [0, 0, 0]
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = perUnitStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const [{ settlement } = assert.fail('keine Abrechnung')] = all
    const co2 = settlement.heating?.[0]?.co2 ?? assert.fail(`Startwert ${seed}: kein CO₂-Ausweis`)
    // § 5 Abs. 1 Satz 2 CO2KostAufG: die vermieteten Wohnungen mit gesonderter Versorgung zusammen.
    const counted = (source.fuelDeliveries ?? []).filter((d) => source.units.some((u) => u.id === d.unitId && u.participates))
    assert.equal(co2.totalCents, counted.reduce((a, d) => a + (d.co2CostCents ?? 0), 0), `Startwert ${seed}: CO₂-Kosten der Einstufung`)
    assert.equal(co2.areaM2, counted.reduce((a, d) => a + (source.units.find((u) => u.id === d.unitId)?.areaM2 ?? 0), 0), `Startwert ${seed}: Fläche der Einstufung`)
    relief += settlement.statements.flatMap((s) => s.rows.filter((r) => r.kind === 'co2Relief' && r.shareCents < 0)).length
    if (source.tenancies.length > source.units.length - 1) vacancy++
    if (counted.length < source.units.filter((u) => u.participates).length) noInvoice++
  }
  assert.ok(relief > SEEDS && vacancy > 0 && noInvoice > 0, `Abzugszeilen ${relief}, Mieterwechsel ${vacancy}, Wohnung ohne Rechnung ${noInvoice}`)
})

test('Ratenvereinbarung im Zufallsbestand: Mit Vereinbarung tilgen die Zahlungen anders als ohne, und Gestundetes ist nicht Rückstand', () => {
  let [different, deferred] = [0, 0]
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = installmentStock(seed)
    sound(settleAll(source, { from: year, to: year }), `Startwert ${seed}`)
    const period = calendarYearPeriod(year)
    // Der Stand am Tag vor der ersten Rate: nur die Zahlungen bis dahin (das Mietkonto zeigt je Monat alles Gezahlte).
    const before = nextDay((source.installmentPlans ?? [])[0]?.rates[0]?.dueOn ?? assert.fail('keine Rate'), -1)
    const months = (stock: BranchStock) => (rentLedger(snapshotFor({ ...stock, payments: stock.payments.filter((p) => p.date <= before) }, TAX_STOCK_PROPERTY, period), { asOf: before }).rows.find((r) => r.tenancyId === 't0') ?? assert.fail('keine Zeile')).months
    const withPlan = months(source)
    const without = months({ ...source, installmentPlans: [] })
    // Gezahlt ist mit und ohne Vereinbarung gleich viel, nur anders auf die Monate verteilt: Ohne tilgt die Zahlung im
    // Juni den ältesten Rückstand, mit ihr die Miete für Juni, und der Rückstand bleibt gestundet.
    assert.equal(withPlan.reduce((a, m) => a + m.paidCents, 0), without.reduce((a, m) => a + m.paidCents, 0), `Startwert ${seed}: Summe des Gezahlten`)
    if (withPlan.some((m, k) => m.paidCents !== without[k]?.paidCents)) different++
    if (withPlan.some((m) => (m.deferredCents ?? 0) > 0)) deferred++
  }
  assert.ok(different > SEEDS / 2 && deferred > SEEDS / 2, `anders getilgt in ${different} von ${SEEDS} Beständen, Gestundetes in ${deferred}`)
})

// Vorauszahlungen im Saldo einer abgeschlossenen Abrechnung (#790): Was eine Zahlung ohne Bestimmung darauf tilgt, geht je
// Monat erst auf die Vorauszahlung und dann auf die Heizvorauszahlung, ältester Monat zuerst (rentAllocation.ts, Schritt 3b;
// die Reihenfolge steht **nur im Code**).
test('Vorauszahlungen im Saldo einer Abrechnung: Eine späte Zahlung tilgt sie, je Monat die Vorauszahlung vor der Heizvorauszahlung', () => {
  let [reached, splitMonth] = [0, 0]
  for (let seed = 1; seed <= SEEDS * 2; seed++) {
    const { source, year } = absorbedStock(seed)
    sound(settleAll(source, { from: year, to: year + 1 }), `Startwert ${seed}`)
    const snapshot = snapshotFor(source, TAX_STOCK_PROPERTY, calendarYearPeriod(year + 1))
    const t = source.tenancies[0] ?? assert.fail('kein Mietverhältnis')
    const late = rentSlicesOf(snapshot, 't0').filter((s) => s.paymentId.startsWith('p-spaet') && (s.component === 'prepayment' || s.component === 'heatingPrepayment'))
    if (late.length === 0) continue
    reached++
    const paid = (month: string, component: string): number => rentSlicesOf(snapshot, 't0').filter((s) => s.month === month && s.component === component).reduce((a, s) => a + s.cents, 0)
    for (const s of late.filter((x) => x.component === 'heatingPrepayment')) {
      // Bekommt die Heizvorauszahlung eines Monats etwas, ist seine Vorauszahlung schon ganz getilgt.
      assert.equal(paid(s.month ?? '', 'prepayment'), t.prepayments[0]?.monthlyCents, `Startwert ${seed}, ${s.month}: Heizvorauszahlung vor der Vorauszahlung getilgt`)
    }
    // Der Monat, in dem das Geld ausgeht: Vorauszahlung getilgt oder angefangen, Heizvorauszahlung offen.
    const last = late.at(-1)
    if (last && last.component === 'prepayment') { splitMonth++; assert.equal(paid(last.month ?? '', 'heatingPrepayment') < (t.heatingPrepayments?.[0]?.monthlyCents ?? 0), true, `Startwert ${seed}: ${last.month}`) }
  }
  assert.ok(reached > SEEDS / 2 && splitMonth > 0, `erreicht in ${reached} Beständen, davon endet die Zahlung in ${splitMonth} bei der Vorauszahlung`)
})

test('Umbau zwischen Wohnen und Gewerbe mit Zeit außerhalb: Tage ohne Seite bleiben beim Vermieter, die fehlende Personenzahl wird Eigenanteil', () => {
  const seen = { away: 0, noBasis: 0, moved: 0, partial: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = conversionBranch(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const [{ settlement, traces } = assert.fail('keine Abrechnung')] = all
    if (settlement.notices.some((n) => n.code === 'commercial-share.kind-changed') && source.units.some((u) => (u.usageChanges ?? []).some((x) => x.usage === 'ausgenommen'))) seen.away++
    for (const row of settlement.landlord.rows) {
      const self = (row.landlordParts ?? []).filter((p) => p.reason === 'selfUse').reduce((a, p) => a + p.cents, 0)
      const traced = traces.find((t) => t.costItemId === row.costItemId)?.lines.filter((l) => l.recipient === 'selfUse').reduce((a, l) => a + l.cents, 0) ?? 0
      if (row.selfWithoutBasisCents !== undefined) seen.noBasis++
      if (self !== traced) { seen.moved++; if ((row.landlordParts ?? []).some((p) => p.reason === 'vacancy')) seen.partial++ }
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 0), `Lagen: ${JSON.stringify(seen)}`)
})

test('Umbau neben einer Wohnung mit Zimmern außerhalb: jede Position wie Tag für Tag gerechnet (#1468)', () => {
  const seen = { shop: 0, third: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = roomConversionBranch(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const [{ snapshot, traces } = assert.fail('keine Abrechnung')] = all
    for (const item of snapshot.costItems) {
      const own = supports(snapshot, item) ? dayByDay(snapshot, item) : assert.fail(`Startwert ${seed}, ${item.id}: nicht gerechnet`)
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      if (own.kind !== 'shares') assert.fail(`Startwert ${seed}, ${item.id}: keine Basis`)
      for (const l of trace.lines) assert.ok(Math.abs(l.exact - (own.exact.get(l.recipient) ?? 0)) < 1e-4, `Startwert ${seed}, ${item.id}: ${l.recipient} trägt ${l.exact} ct, Tag für Tag gerechnet ${own.exact.get(l.recipient) ?? 0} ct`)
    }
    if (source.units.some((u) => u.id === 'z3')) seen.third++; else seen.shop++
  }
  assert.ok(seen.shop > 0 && seen.third > 0, JSON.stringify(seen))
})

test('Fehlende Angaben bei der eigenen Wohnung: jede Lage kommt vor, und die Rechnung geht auf', () => {
  const seen = { umbau: 0, geraete: 0, hauptzaehler: 0, zimmer: 0, kaufjahr: 0 }
  for (let seed = 1; seed <= 90; seed++) {
    const { source, year } = ownDetailsStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const own = (id: string): number => (all[0]?.settlement.landlord.rows.find((r) => r.costItemId === id)?.landlordParts ?? []).filter((p) => p.reason === 'selfUse').reduce((a, p) => a + p.cents, 0)
    if (own('personen') > 0) seen.umbau++
    if (all[0]?.settlement.notices.some((n) => n.code === 'devices.gap')) seen.geraete++
    if (source.meters.some((m) => m.id === 'haupt') && own('wasser') > 0) seen.hauptzaehler++
    if (source.units.some((u) => u.parentUnitId === 'w') && own('wasser') > 0) { seen.zimmer++; if (source.properties?.[0]?.ownershipTransferOn) seen.kaufjahr++ }
  }
  assert.ok(Object.values(seen).every((n) => n > 5), `Lagen: ${JSON.stringify(seen)}`)
})

test('Verbilligte Wohnung zeitweise außerhalb: jede Einordnung kommt vor, die Kürzung ist nie mehr als abziehbar', () => {
  const seen = new Map<string, number>()
  const count = (key: string): void => { seen.set(key, (seen.get(key) ?? 0) + 1) }
  for (let seed = 1; seed <= SEEDS * 2; seed++) {
    const { source, year } = cheapOutsideStock(seed)
    const report = taxReportFor(source, TAX_STOCK_PROPERTY, year)
    for (const i of report.expenses.items) assert.ok((i.gratuitousCents ?? 0) >= 0 && i.deductibleCents >= 0 && (i.gratuitousCents ?? 0) + i.deductibleCents === i.amountCents, `Startwert ${seed}: ${i.costItemId}`)
    for (const u of report.cheapRent?.units ?? []) {
      for (const n of u.notes ?? []) count(n.includes('zählt deshalb ein anderer Betrag') ? 'gemindert' : n.includes('fehlt eine Angabe') ? 'ohne Angabe' : 'nach Fläche')
      for (const t of u.tenancies) { if (t.unbilled) count(`ohne Umlagen, ${t.verdict}`); if (t.prepaidOutsideCents) count('Vorauszahlung') }
    }
    if (report.expenses.items.some((i) => i.steps.some((s) => String(s.value).includes('gemessener Verbrauch in der übrigen Zeit')))) count('gemessen')
  }
  for (const key of ['gemindert', 'nach Fläche', 'ohne Umlagen, lowerBound', 'ohne Umlagen, split', 'Vorauszahlung', 'gemessen']) assert.ok((seen.get(key) ?? 0) > 0, `${key} kommt nicht vor: ${JSON.stringify([...seen])}`)
})

test('Verbilligte Wohnung mit nicht vereinbarten Kosten: gekürzt wird auch, was der Mieter nicht trägt (#1458)', () => {
  let [cut, kept] = [0, 0]
  for (let seed = 1; seed <= SEEDS * 2; seed++) {
    const { source, year } = cheapNotAgreedStock(seed)
    const report = taxReportFor(source, TAX_STOCK_PROPERTY, year)
    for (const u of report.cheapRent?.units ?? []) for (const t of u.tenancies.filter((x) => x.verdict === 'split')) {
      for (const c of source.costItems.filter((x) => (x.notAgreedTenancyIds ?? []).includes(t.tenancyId) && x.amountCents > 10000)) {
        const item = report.expenses.items.find((x) => x.costItemId === c.id)
        if (!item || item.deductibleCents + (item.gratuitousCents ?? 0) === 0) continue
        if ((item.gratuitousCents ?? 0) > 0) cut++; else kept++
      }
    }
  }
  assert.ok(cut > 0 && kept === 0, `gekürzt ${cut}, ungekürzt ${kept}`)
})

// #1476: Selbst erledigte Tage zählen nur in der abgerechneten Zeit. Der unabhängige Rechner zählt sie Tag für Tag.
test('Arbeit selbst erledigt und Wohnung zeitweise außerhalb: Jede Position wie Tag für Tag gerechnet (#1476)', () => {
  const seen = { whole: 0, part: 0, none: 0, persons: 0 }
  for (let seed = 1; seed <= SEEDS * 3; seed++) {
    const { source, year } = caretakerOutsideStock(seed)
    const all = settleAll(source, { from: year, to: year })
    sound(all, `Startwert ${seed}`)
    const [{ snapshot, traces } = assert.fail('keine Abrechnung')] = all
    for (const item of snapshot.costItems.filter((c) => c.doneByCaretaker === true && supports(snapshot, c))) {
      const own = dayByDay(snapshot, item)
      const trace = traces.find((t) => t.costItemId === item.id) ?? assert.fail('keine Verteilung')
      if (own.kind !== 'shares') continue
      for (const recipient of new Set([...own.exact.keys(), ...trace.lines.map((l) => l.recipient)])) {
        const got = trace.lines.find((l) => l.recipient === recipient)?.exact ?? 0
        assert.ok(Math.abs(got - (own.exact.get(recipient) ?? 0)) < 1e-4, `Startwert ${seed}, Position ${item.id}: ${recipient} trägt im Kern ${got} ct, Tag für Tag gerechnet ${own.exact.get(recipient) ?? 0} ct`)
      }
      if (item.key === 'persons') seen.persons++
      for (const t of snapshot.tenancies.filter((x) => (x.caretakerTasks ?? []).length > 0 && (snapshot.units.find((u) => u.id === x.unitId)?.usageChanges ?? []).length > 0)) {
        const free = dayByDay(snapshot, { ...item, doneByCaretaker: undefined })
        const [now, before] = [own.exact.get(t.id) ?? 0, free.kind === 'shares' ? free.exact.get(t.id) ?? 0 : 0]
        if (before > 0) seen[now < 1e-6 ? 'whole' : before - now < 1e-6 ? 'none' : 'part']++
      }
    }
  }
  assert.ok(Object.values(seen).every((n) => n > 5), `ganz, teilweise und gar nicht in der abgerechneten Zeit, nach Personen: ${JSON.stringify(seen)}`)
})

test('Abgeschlossene Abrechnung mit Brennstoffvorrat: Die meisten Bestände haben am Übertrag einen Eigenanteil, der nach dem Abschluss heute anders ausfiele', () => {
  let differs = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { source, year } = closedFuelStock(seed)
    const frozen = source.closedSettlements[0]?.selfUseByItem ?? assert.fail('kein Stand')
    const period = periodOfKey(CALENDAR_RULES, periodKey(`${year}-01`)) ?? assert.fail('kein Zeitraum')
    const kept = Object.entries(frozen as Record<string, { selfCents: number }>).reduce((a, [id, x]) => a + (id.startsWith('stock:') ? x.selfCents : 0), 0)
    if (kept !== 0 && kept !== stockCarrySelfCents(computeSettlement(snapshotFor(source, TAX_STOCK_PROPERTY, period), {}))) differs++
    assert.equal(taxReportFor(source, TAX_STOCK_PROPERTY, year).expenses.stockCarrySelfCents ?? 0, kept, `Startwert ${seed}`)
  }
  assert.ok(differs > SEEDS / 2, `${differs} von ${SEEDS}`)
})

test('Jeder Erzeuger steht in der Liste für den Vergleich alt gegen neu, mit dem einen Objekt', () => {
  assert.deepEqual(Object.values(BRANCH_STOCKS), [selfHeatingStock, halfSplitStock, commercialStock, heatingPeriodStock, ownershipStock, ownershipEdgeStock, ownershipCommercialStock, ownershipRestStock, overlapMeterStock, personGapStock, heatingUserStock, conversionBranch, roomConversionBranch, ownDetailsStock, meterGapBranch, meterGapEdgeBranch, formerMeterBranch, vatStock, perUnitStock, installmentStock, absorbedStock, cheapOutsideStock, cheapNotAgreedStock, caretakerOutsideStock, closedFuelStock, soldSpreadStock])
  for (const [name, make] of Object.entries(BRANCH_STOCKS)) {
    const { source } = make(1)
    assert.deepEqual((source.properties ?? []).map((p) => p.id), [TAX_STOCK_PROPERTY], name)
    assert.ok(source.units.every((u) => u.propertyId === TAX_STOCK_PROPERTY) && source.costItems.every((c) => c.propertyId === TAX_STOCK_PROPERTY), name)
  }
})
