// Invarianten der Umsatzsteuer in der Abrechnung (#316, Plan S1-6a.1, Spezifikation 6.2) über 500 Zufallsbestände mit
// festem Startwert: Fall C mit zufälligen Beträgen und enthaltener Steuer, Gutschriften, Option ab einem zufälligen Monat
// (auch im Satzwechsel 2020), zuzüglich oder enthalten, Vorauszahlungen teils offen.
// I1 Σ Mieteranteile + Vermieteranteil = Gesamtkosten. I2 (nur bei Zuschlag) costs − Σ Anteile − (Steuer − Vorsteuer) = 0.
// I3 Steuer je Zeile zwischen 0 und Anteil, Σ Steuer der Mieter höchstens die der Position. I4 Saldo = Soll − costs, netto
// + Steuer der Teile, Vorauszahlung vereinnahmt + offen = Soll.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { chargeInvariantProblems } from '../../shared/vat.ts'
import { caseCOption } from '../testing/vatCases.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 500)

test('I1 bis I4 über Zufallsbestände mit Umsatzsteuer', () => {
  let withCharge = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const rnd = makeRng(seed)
    const int = (n: number): number => Math.floor(rnd() * n)
    const year = rnd() < 0.2 ? 2020 : 2025
    const onTop = rnd() < 0.7
    const from = `${rnd() < 0.5 ? 2020 : year}-${String(1 + int(12)).padStart(2, '0')}`
    const items: SnapshotCostItem[] = Array.from({ length: 1 + int(5) }, (_, i) => {
      const amount = (rnd() < 0.15 ? -1 : 1) * (1 + int(300000))
      const vat = rnd() < 0.3 ? 0 : Math.trunc(amount * rnd() * 0.2)
      const keys: SnapshotCostItem['key'][] = ['area', 'units', 'persons']
      return { id: `z${i}`, period: calendarPeriod(year), category: 'Hauswart', description: `z${i}`, amountCents: amount, key: keys[int(3)] ?? 'area', inputVatCents: vat }
    })
    const unpaid = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter(() => rnd() < 0.15)
    const source = caseCOption({
      year, items, unpaid, prepaymentCents: 1000 * (1 + int(40)),
      vat: [{ from, treatment: 'opted', onTop: onTop ? 'yes' : 'no', amountsBasis: onTop ? 'net' : 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
    })
    const s = computeSettlement(snapshotOf(source, year))
    const where = `Startwert ${seed}`
    // I1
    const total = source.costItems.reduce((a, c) => a + c.amountCents, 0)
    const shares = s.statements.reduce((a, st) => a + st.rows.reduce((b, r) => b + r.shareCents, 0), 0) + s.landlord.rows.reduce((a, r) => a + r.shareCents, 0)
    assert.equal(shares, total, `${where}: I1`)
    // I3
    for (const c of source.costItems) {
      const rows = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === c.id))
      for (const r of rows) {
        const v = r.inputVatCents ?? 0
        assert.ok(r.shareCents >= 0 ? v >= 0 && v <= r.shareCents : v <= 0 && v >= r.shareCents, `${where}: I3 Zeile ${c.id}`)
      }
      const sum = rows.reduce((a, r) => a + (r.inputVatCents ?? 0), 0)
      assert.ok(Math.abs(sum) <= Math.abs(c.inputVatCents ?? 0), `${where}: I3 Summe ${c.id}`)
      // Durchsicht Geld S1/K-c: Mit der Zeile des Vermieters ergibt die Steuer der Zeilen genau die der Position.
      const landlordVat = s.landlord.rows.filter((r) => r.costItemId === c.id).reduce((a, r) => a + (r.inputVatCents ?? 0), 0)
      assert.equal(sum + landlordVat, (c.inputVatCents ?? 0) || 0, `${where}: I3 Summe mit Vermieter ${c.id}`)
    }
    for (const st of s.statements) {
      // I4
      assert.equal(st.balanceCents, st.prepaymentCents - (st.charge?.costsCents ?? st.totalShareCents), `${where}: I4 ${st.tenancyId}`)
      if (!st.charge) continue
      withCharge++
      const c = st.charge
      assert.deepEqual(chargeInvariantProblems({ ...st, charge: c }), [], `${where}: I4 ${st.tenancyId}`)
      assert.equal(c.costsCents, c.netCents + c.exemptCents + c.outputVatCents, `${where}: costs = netto + steuerfrei + Steuer`)
      // I2
      if (onTop) assert.equal(c.costsCents - st.totalShareCents - (c.outputVatCents - c.assignedInputVatCents), 0, `${where}: I2`)
      else assert.equal(c.costsCents, st.totalShareCents, `${where}: ohne Zuschlag brutto = Σ Anteile`)
    }
  }
  assert.ok(withCharge > 300, `zu wenige Mieter mit Umsatzsteuer (${withCharge})`)
})
