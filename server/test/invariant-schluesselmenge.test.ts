// Die Menge je Kostenschlüssel (calc.ts `keyUsageOf`) gegen die Abrechnung, über Zufallsbestände (#1340, #1410, #1411). Zwei
// Aussagen, die für jede Position gelten müssen, gleich wie verwickelt der Bestand ist:
//   1. **Betrag je Menge ist bei allen Mietern einer Position gleich.** Die Abrechnung gibt jedem Mieter seinen Anteil, die
//      Besitzzeit misst jedem seine Menge (Tage mal Gewicht, Personentage, Gerätetage, Verbrauch). Stimmen beide Regeln überein,
//      ist das Verhältnis bei allen dasselbe, bis auf den Cent, um den die Abrechnung rundet.
//   2. **Ist die Besitzzeit das ganze Jahr, kommt die Abrechnung heraus:** Jeder Mieter behält seinen Anteil.
// Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, keyUsageOf } from '../src/calc.ts'
import { costDays, ownedShares, usageRanges, vacantRanges } from '../src/ownedWindow.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { BRANCH_STOCK_TODAY, ownershipDistributionStock, ownershipEdgeStock, overlapMeterStock, personGapStock } from '../testing/branchStocks.ts'
import { roomStock } from '../testing/distributionStocks.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'

// 200 Startwerte (rund 460 Bestände, 7 Sekunden): Die Wohnung, deren Zimmer im Kauf- oder Verkaufsjahr nach außerhalb wechseln
// (#1410), kommt zuerst bei Startwert 41 vor; mit 200 fängt die Invariante jede der Korrekturen #1406, #1410 und #1411 an
// Dutzenden Beständen, wenn man sie zurücknimmt.
const SEEDS = Number(process.env.INV_TO ?? 200)

type Finding = { rule: 1 | 2; text: string }
// Die beiden Aussagen an einem Schnappschuss über ein Kalenderjahr; gibt zurück, wie viele Vergleiche es waren.
function check(snapshot: Snapshot, where: string, findings: Finding[]): { ratios: number; shares: number } {
  const year = { from: snapshot.period.from, to: snapshot.period.to }
  const settlement = computeSettlement(snapshot, { asOf: BRANCH_STOCK_TODAY })
  let [ratios, shares] = [0, 0]
  // Überschneiden sich zwei Mietverhältnisse einer Wohnung (Hinweis `tenancy.overlap`), tragen beide die gemeinsamen Tage, zusammen
  // mehr als die Position; die Besitzzeit kürzt dann alle Anteile, damit sie zusammen nie mehr sind (ownedWindow.ts). Aussage 2
  // gilt dort nicht.
  const inYear = snapshot.tenancies.filter((t) => t.start <= year.to && (t.end === null || t.end >= year.from))
  const overlapping = inYear.some((a) => inYear.some((b) => a !== b && a.unitId === b.unitId && a.start <= (b.end ?? '9999-12-31') && b.start <= (a.end ?? '9999-12-31')))
  for (const item of snapshot.costItems) {
    // Die eigene Heizkostenabrechnung verteilt nach ihren eigenen Regeln; die Besitzzeit nähert sie nach Fläche und Tagen.
    if (item.key === 'heatingSystem') continue
    const usage = keyUsageOf(snapshot, item, year)
    const cents = new Map<string, number>()
    for (const st of settlement.statements) {
      if (st.scope === 'heating') continue
      for (const r of st.rows) if (r.costItemId === item.id) cents.set(st.tenancyId, (cents.get(st.tenancyId) ?? 0) + r.shareCents)
    }
    const landlord = settlement.landlord.rows.filter((r) => r.costItemId === item.id).flatMap((r) => r.landlordParts ?? [])
    // 2. Besitzzeit gleich Jahr. Das gilt auch für Einzelbeträge, deren Leistungszeitraum außerhalb liegt: Mit dem ganzen Jahr
    // als Besitzzeit bleibt jedem Mieter sein Betrag. (Dass ein Leistungszeitraum ganz außerhalb einer kürzeren Besitzzeit „dem
    // Jahr folgt“, ist eine Auslegung in ownedWindow.ts `coveredRange` und keine Aussage der Abrechnung; hier nicht geprüft.)
    if (!overlapping) {
      const whole = ownedShares({ item, year, owned: year, units: snapshot.units, tenancies: snapshot.tenancies, usage, shares: cents, landlord })
      for (const [id, c] of cents) {
        shares++
        if (Math.abs((whole.get(id) ?? 0) - c) > 1e-6 * Math.max(1, Math.abs(c))) findings.push({ rule: 2, text: `${where}, ${item.id} (${item.key}), ${id}: Abrechnung ${c} ct, Besitzzeit über das ganze Jahr ${whole.get(id)}` })
      }
    }
    // 1. Betrag je Menge. Nicht bei Einzelbeträgen (jeder Mieter hat seinen Betrag) und nicht bei vereinbarten Anteilen (feste
    // Prozente: Der Betrag folgt dem Prozentsatz und den Tagen, eine gemeinsame Menge gibt es nur je Einheit).
    if (item.key === 'amounts' || item.key === 'custom') continue
    // Auch nicht, wo der Anteil eines Mieters nicht allein dem Schlüssel folgt: Hauswarttätigkeit (seine Vergütung geht ab), nicht
    // vereinbarte Kostenart, ein nach eigenem Schlüssel verteilter Rest am Zähler.
    if (item.doneByCaretaker || (item.notAgreedTenancyIds ?? []).length > 0 || (item.meterRest && item.meterRest.key !== 'landlord')) continue
    const measured: { id: string; cents: number; amount: number }[] = []
    for (const t of snapshot.tenancies) {
      const c = cents.get(t.id) ?? 0
      if (c === 0) continue
      const u = snapshot.units.find((x) => x.id === t.unitId)
      const days = costDays(t, u, year)
      const amount = !u || days === null ? 0 : usage.amount(u, [days], t)
      if (!(amount > 0)) findings.push({ rule: 1, text: `${where}, ${item.id} (${item.key}), ${t.id}: Anteil ${c} ct, aber Menge ${amount}` })
      else measured.push({ id: t.id, cents: c, amount })
    }
    const [a] = measured
    // Dasselbe für Leerstand, Eigennutzung und den Teil außerhalb beim Vermieter, gegen den ersten Mieter. Nicht, wo der Rest des
    // Hauptzählers im Eigenanteil steckt (er hat keine eigene Menge je Einheit), und nicht bei einem negativen Rest.
    const affected = item.key === 'direct' ? snapshot.units.filter((u) => u.id === item.directUnitId) : item.participantUnitIds ? snapshot.units.filter((u) => item.participantUnitIds?.includes(u.id)) : snapshot.units
    const sumUnits = (of: (u: typeof affected[number]) => number): number => affected.reduce((x, u) => x + of(u), 0)
    const amountOf: Record<string, () => number> = {
      selfUse: () => sumUnits((u) => usage.amount(u, usageRanges(u, 'eigen', year), 'self')),
      vacancy: () => sumUnits((u) => usage.amount(u, vacantRanges(u, snapshot.tenancies, year, year), 'vacant')) + usage.unassigned(year),
      outsideUnit: () => usage.outside(year),
      noDevices: () => usage.noDevices(year),
    }
    const byReason = new Map<string, number>()
    for (const part of landlord) byReason.set(part.reason, (byReason.get(part.reason) ?? 0) + part.cents)
    if (a && usage.mainTotal === 0 && !overlapping) for (const [reason, c] of byReason) {
      const amount = amountOf[reason]?.()
      if (amount === undefined || Math.abs(c) < 2) continue
      ratios++
      if (Math.abs(a.cents * amount - c * a.amount) > 1.5 * (Math.abs(a.amount) + Math.abs(amount)) + 1e-6 * Math.abs(a.cents * amount)) {
        findings.push({ rule: 1, text: `${where}, ${item.id} (${item.key}): ${reason} ${c} ct bei Menge ${amount.toFixed(4)}, ${a.id} ${a.cents} ct bei Menge ${a.amount.toFixed(4)}` })
      }
    }
    for (const b of measured.slice(1)) {
      if (!a) break
      ratios++
      // Jeder Anteil ist auf ganze Cent gerundet: ein Cent Spielraum je Seite.
      const [left, right] = [a.cents * b.amount, b.cents * a.amount]
      if (Math.abs(left - right) > Math.abs(a.amount) + Math.abs(b.amount) + 1e-6 * Math.abs(left)) {
        findings.push({ rule: 1, text: `${where}, ${item.id} (${item.key}): ${a.id} ${a.cents} ct bei Menge ${a.amount.toFixed(4)}, ${b.id} ${b.cents} ct bei Menge ${b.amount.toFixed(4)}` })
      }
    }
  }
  return { ratios, shares }
}

test('Invariante: Betrag je Menge ist bei allen Mietern einer Position gleich, und die Besitzzeit über das ganze Jahr ergibt die Abrechnung', () => {
  const findings: Finding[] = []
  const seen = { ratios: 0, shares: 0, stocks: 0 }
  const run = (snapshot: Snapshot, where: string): void => {
    const n = check(snapshot, where, findings)
    seen.ratios += n.ratios
    seen.shares += n.shares
    seen.stocks++
  }
  for (let seed = 1; seed <= SEEDS; seed++) {
    // Jeder Schlüssel mit Mieterwechsel, Leerstand, Nutzungswechsel, Zählern und Hauptzähler, im Kalenderjahr
    const all = ownershipDistributionStock(seed)
    run(snapshotFor(all.source, TAX_STOCK_PROPERTY, calendarYearPeriod(all.year)), `alle Schlüssel, Startwert ${seed}`)
    // Wohnung mit einzeln vermieteten Zimmern
    const rooms = roomStock(seed)
    if (rooms.period.from.endsWith('-01-01') && rooms.period.to.endsWith('-12-31')) run(rooms.snapshot, `Zimmer, Startwert ${seed}`)
    // Die Lagen aus #1405, #1406 und #1408
    const edge = ownershipEdgeStock(seed)
    if (edge.year !== undefined) run(snapshotFor(edge.source, TAX_STOCK_PROPERTY, calendarYearPeriod(edge.year)), `Kauf und Verkauf mit Zimmern, Startwert ${seed}`)
    const overlap = overlapMeterStock(seed)
    run(snapshotFor(overlap.source, TAX_STOCK_PROPERTY, calendarYearPeriod(overlap.year)), `überschneidende Mietverhältnisse, Startwert ${seed}`)
    // Personenschlüssel mit Tagen, an denen keine Einheit Personen trägt (#1421)
    const gap = personGapStock(seed)
    run(snapshotFor(gap.source, TAX_STOCK_PROPERTY, calendarYearPeriod(gap.year)), `Tage ohne Personen, Startwert ${seed}`)
  }
  assert.deepEqual(findings.slice(0, 8).map((f) => `Aussage ${f.rule}: ${f.text}`), [], `${findings.length} Treffer in ${seen.stocks} Beständen`)
  assert.ok(seen.ratios > SEEDS * 20 && seen.shares > SEEDS * 40, `nur ${seen.ratios} Verhältnisse und ${seen.shares} Anteile verglichen`)
})
