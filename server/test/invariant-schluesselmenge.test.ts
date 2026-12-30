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
import { costDays, ownedShares, sidedShares, usageRanges, vacantRanges } from '../src/ownedWindow.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { participantsOf } from '../../shared/allocation.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { BRANCH_STOCK_TODAY, ownershipCommercialStock, ownershipDistributionStock, ownershipEdgeStock, ownershipRestStock, overlapMeterStock, personGapStock } from '../testing/branchStocks.ts'
import { roomStock } from '../testing/distributionStocks.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'

// 200 Startwerte (rund 460 Bestände, 7 Sekunden): Die Wohnung, deren Zimmer im Kauf- oder Verkaufsjahr nach außerhalb wechseln
// (#1410), kommt zuerst bei Startwert 41 vor; mit 200 fängt die Invariante jede der Korrekturen #1406, #1410 und #1411 an
// Dutzenden Beständen, wenn man sie zurücknimmt.
const SEEDS = Number(process.env.INV_TO ?? 200)

// Derselbe Bestand als „nur Heizung“ einer Anlage mit freiem Schlüssel: Der Anteil der Zeit folgt dann den Gradtagen, auch bei
// Geräten und bei Zimmern am Zähler ihrer Wohnung (#1430). Dazu zwei Lagen, die sonst kein Bestand hat: Teilnehmer an einer
// Direktzuordnung, die sie nichts angehen (#1415), und je Position nach Verbrauch eine zweite, an der ein Zimmer nicht teilnimmt
// und deren Zähler der Wohnung nach Personen auf die Zimmer geht (#1412).
const heatingOnly = (s: Snapshot): Snapshot => {
  const flats = new Set(s.rooms?.roomsOf.keys() ?? [])
  const room = [...(s.rooms?.roomsOf.values() ?? [])].flat().at(-1)
  const others = s.units.filter((u) => !flats.has(u.id) && u.id !== room?.id).map((u) => u.id)
  const items = s.costItems.filter((c) => c.key !== 'heatingSystem' && !c.doneByCaretaker && !c.commercialShare && !c.operatingPower)
  return {
  ...s,
  heatingPlants: [{ id: 'nur-heizung', propertyId: TAX_STOCK_PROPERTY, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }] as unknown as NonNullable<Snapshot['heatingPlants']>,
  costItems: [
    ...items.map((c) => ({ ...c, category: HEATING_CATEGORY, heatingPlantId: 'nur-heizung', heatingTarget: 'heating' as const,
      ...(c.key === 'direct' || c.key === 'custom' ? { participantUnitIds: s.units.filter((u) => u.id !== c.directUnitId).slice(-1).map((u) => u.id) } : {}) })),
    ...(room ? items.filter((c) => c.key === 'meter').map(({ meterRest: _, ...c }) => ({ ...c, id: `${c.id}-ohne-zimmer`, roomSplit: 'persons' as const, participantUnitIds: others })) : []),
  ],
  }
}

// Derselbe Bestand mit einem Hauptzähler, der 100 mehr misst als alle Zähler zusammen, einem Zwischenzähler und einem verteilten
// Rest an jeder Position nach Verbrauch (#1418): So kommt der Rest auch auf Zimmer am Zähler ihrer Wohnung.
const withRest = (s: Snapshot, seed: number): Snapshot => {
  const [before, last] = [`${Number(s.period.from.slice(0, 4)) - 1}-12-31`, s.period.to]
  const cold = s.meters.filter((m) => m.type === 'kaltwasser')
  const others = s.meters.filter((m) => !(m.type === 'kaltwasser' && m.unitId === null))
  const main = { id: 'v-haupt', propertyId: TAX_STOCK_PROPERTY, unitId: null, type: 'kaltwasser', name: 'Haupt', unit: 'm³' }
  const read = (meterId: string, value: number) => [{ id: `${meterId}-0`, meterId, date: before, value: 0 }, { id: `${meterId}-1`, meterId, date: last, value }]
  // Reichlich: alle Stände zusammen, damit der Rest nie negativ ist
  const top = cold.reduce((a, m) => a + Math.max(0, ...s.readings.filter((r) => r.meterId === m.id).map((r) => r.value + (r.oldEndValue ?? 0))), 0) + 1000
  const key = (['standard', 'meter', 'area', 'persons', 'units', 'selfUse'] as const)[seed % 6] ?? 'area'
  return {
    ...s,
    meters: [...others, main, { ...main, id: 'v-zwischen', name: 'Zwischen', scope: 'common' }] as Snapshot['meters'],
    readings: [...s.readings, ...read('v-haupt', top), ...read('v-zwischen', 40)] as Snapshot['readings'],
    costItems: s.costItems.filter((c) => c.key === 'meter' && c.meterType === 'kaltwasser' && c.category !== HEATING_CATEGORY && !(key === 'standard' && c.participantUnitIds))
      .map((c) => ({ ...c, meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [{ meterId: 'v-zwischen', target: 'landlord' as const }] } })),
  }
}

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
      const input = { item, year, owned: year, units: snapshot.units, tenancies: snapshot.tenancies, usage, shares: cents, landlord }
      // Ebenso der Vergleichswert beim Vorwegabzug (#1601)
      for (const whole of [ownedShares(input), ...(usage.sides ? [sidedShares(input)] : [])]) for (const [id, c] of cents) {
        shares++
        if (Math.abs((whole?.get(id) ?? 0) - c) > 1e-6 * Math.max(1, Math.abs(c))) findings.push({ rule: 2, text: `${where}, ${item.id} (${item.key}), ${id}: Abrechnung ${c} ct, Besitzzeit über das ganze Jahr ${whole?.get(id)}` })
      }
    }
    // 1. Betrag je Menge. Nicht bei Einzelbeträgen (jeder Mieter hat seinen Betrag) und nicht bei vereinbarten Anteilen (feste
    // Prozente: Der Betrag folgt dem Prozentsatz und den Tagen, eine gemeinsame Menge gibt es nur je Einheit).
    if (item.key === 'amounts' || item.key === 'custom') continue
    // Auch nicht, wo der Anteil eines Mieters nicht allein dem Schlüssel folgt: Hauswarttätigkeit (seine Vergütung geht ab), nicht
    // vereinbarte Kostenart. Ein nach eigenem Schlüssel verteilter Rest am Zähler und der Vorwegabzug für Gewerbe gehören dazu (#1418).
    if (item.doneByCaretaker || (item.notAgreedTenancyIds ?? []).length > 0) continue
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
    // Dasselbe für Leerstand, Eigennutzung und den Teil außerhalb beim Vermieter, gegen den ersten Mieter. Der Rest des
    // Hauptzählers zählt mit seinem eigenen Teil zur Eigennutzung (`ownRest`, #1469).
    const participants = participantsOf(item)
    const affected = item.key === 'direct' ? snapshot.units.filter((u) => u.id === item.directUnitId) : participants ? snapshot.units.filter((u) => participants.includes(u.id)) : snapshot.units
    const sumUnits = (of: (u: typeof affected[number]) => number): number => affected.reduce((x, u) => x + of(u), 0)
    const amountOf: Record<string, () => number> = {
      selfUse: () => sumUnits((u) => usage.amount(u, usageRanges(u, 'eigen', year), 'self')) + (usage.selfMore ?? 0) + usage.ownRest(year) * usage.mainRest([year]),
      mainMeterRest: () => (1 - usage.ownRest(year)) * usage.mainRest([year]) + (usage.landlordMore ?? 0),
      vacancy: () => sumUnits((u) => usage.amount(u, vacantRanges(u, snapshot.tenancies, year, year), 'vacant')) + usage.unassigned(year),
      outsideUnit: () => usage.outside(year),
      noDevices: () => usage.noDevices(year),
    }
    const byReason = new Map<string, number>()
    for (const part of landlord) byReason.set(part.reason, (byReason.get(part.reason) ?? 0) + part.cents)
    if (a && !overlapping) for (const [reason, c] of byReason) {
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
  const runOne = (snapshot: Snapshot, where: string): void => {
    const n = check(snapshot, where, findings)
    seen.ratios += n.ratios
    seen.shares += n.shares
    seen.stocks++
  }
  const run = (snapshot: Snapshot, where: string): void => {
    runOne(snapshot, where)
    runOne(heatingOnly(snapshot), `nur Heizung, ${where}`)
    runOne(withRest(snapshot, seen.stocks), `mit verteiltem Rest, ${where}`)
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
    // Vorwegabzug für Gewerbe mit Umbau, Rest des Hauptzählers mit Schlüssel und Zwischenzählern (#1418)
    for (const [name, x] of [['Vorwegabzug', ownershipCommercialStock(seed)], ['verteilter Rest', ownershipRestStock(seed)]] as const) runOne(snapshotFor(x.source, TAX_STOCK_PROPERTY, calendarYearPeriod(x.year)), `${name}, Startwert ${seed}`)
  }
  assert.deepEqual(findings.slice(0, 8).map((f) => `Aussage ${f.rule}: ${f.text}`), [], `${findings.length} Treffer in ${seen.stocks} Beständen`)
  assert.ok(seen.ratios > SEEDS * 20 && seen.shares > SEEDS * 40, `nur ${seen.ratios} Verhältnisse und ${seen.shares} Anteile verglichen`)
})
