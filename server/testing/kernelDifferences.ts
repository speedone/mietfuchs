// Die gewollten Abweichungen zwischen einem festgehaltenen Stand des Rechenkerns und dem Kern von heute (#1339).
//
// **Für `kernBasis` steht hier nichts.** Der Umbau ändert keine Zahl. Ändert ein Schritt eine bewusst, weil die alte
// Rechnung nachweislich falsch war, kommt ein Eintrag mit seinem Issue dazu.
//
// **Für `kern029` stehen hier die Geldänderungen seit 0.29.0** (CHANGELOG, „Unveröffentlicht“). Der Prüfbericht des
// Updates zeigt dem Vermieter zu jeder solchen Stelle den alten und den neuen Betrag und den Satz von hier.
//
// Ein Eintrag deckt eine Abweichung nur, wenn alle drei zutreffen: die Ausgabe (`kinds`), der Pfad (`path`) und die
// Bedingung (`when`). **Die Bedingung bindet an Jahr und Betrag**: Sie verlangt die Lage im Bestand (welches Objekt,
// welches Jahr, welches Mietverhältnis) und prüft den neuen Wert gegen etwas, das nicht aus derselben Rechnung kommt,
// nämlich eine Zahl, die der alte Kern schon ausgab, eine Summe, die gleich bleiben muss, oder die Formel, nach der der
// Wert definiert ist. Wo das nicht geht, steht es beim Eintrag unter „Offen“; dort bindet nur eine Schranke.
// kernel-compare.test.ts verlangt, dass jeder Eintrag an seinem Bestand greift, hält fest, wie viele Abweichungen er über
// die Startwerte der CI deckt, und baut zu jedem Eintrag falsche Werte ein, die er nicht decken darf.
import { differencesOf, type AllowedDifference, type Difference, type DifferenceContext } from './kernelCompare.ts'
import { baseCompareStock, branchCase, crookedCase, distributionCase, orderedOf, sameDaySwapCase, straightOf, withCheapRent, withLateClosing, withPurchase, withRentGap, type CompareStock } from './kernelStocks.ts'
import { heatingSnapshotFor, snapshotFor, type Snapshot, type SnapshotCostItem } from '../src/snapshot.ts'
import { parsePeriodKey, periodOfKey, periodsBetween, rulesOf } from '../../shared/period.ts'
import { dayByDay, eachDay, personsOn, supports } from './dayByDay.ts'
import { orderReadings } from '../../shared/readingOrder.ts'

type Loose = Record<string, unknown>
const listOf = (stock: CompareStock, key: string): Loose[] => ((stock as Loose)[key] as Loose[] | undefined) ?? []
const isRecord = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const records = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const num = (root: unknown, key: string): number => (isRecord(root) && typeof root[key] === 'number' ? root[key] : 0)
const sum = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)

// Der Wert unter einem Pfad wie `.expenses.items[3]`; `undefined`, wo es ihn nicht gibt.
function at(root: unknown, inner: string): unknown {
  let current: unknown = root
  for (const m of inner.matchAll(/\.([^.[\]]+)|\[(\d+)\]/g)) {
    if (current === null || typeof current !== 'object') return undefined
    current = m[1] !== undefined ? (current as Loose)[m[1]] : (current as unknown[])[Number(m[2])]
  }
  return current
}
const parentOf = (inner: string): string => inner.slice(0, Math.max(inner.lastIndexOf('.'), 0))
// `steuer/objekt-1/2026`, `mietkonto/objekt-1/2026` und `auszug/objekt-1/2026/<Mietverhältnis>` nennen Objekt und Jahr.
const propertyOf = (c: DifferenceContext): string => c.at.split('/')[1] ?? ''
const yearOf = (c: DifferenceContext): string => c.at.split('/')[2] ?? ''
const wasMissing = (d: Difference): boolean => d.old === undefined && d.now !== undefined
const tenancyOf = (stock: CompareStock, id: unknown): Loose | undefined => listOf(stock, 'tenancies').find((t) => t.id === id)
const firstRentMonth = (t: Loose): string => records(t.baseRents).map((b) => String(b.from)).sort()[0] ?? '9999-12'
const monthBefore = (month: string): string => {
  const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 2
  return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
}

// ---------- Anlage V im Jahr von Kauf oder Verkauf ----------

// Kauf oder Verkauf des Objekts im Jahr der Ausgabe. Nach einem Verkauf auch jedes spätere Jahr: Dort nennt die Anlage V
// die Quoten des letzten Jahres im Besitz (#1161), also die des Verkaufsjahres.
function ownedPartOfYear(stock: CompareStock, c: DifferenceContext): boolean {
  const p = listOf(stock, 'properties').find((x) => x.id === propertyOf(c))
  if (p === undefined) return false
  const year = yearOf(c)
  const bought = typeof p.ownershipTransferOn === 'string' && p.ownershipTransferOn.slice(0, 4) === year
  const sold = p.archiveReason === 'verkauft' && typeof p.archivedOn === 'string' && p.archivedOn.slice(0, 4) <= year
  return bought || sold
}

// Um wie viel sich die Umlagen der Quote höchstens ändern dürfen: 6 % des Betrags, mindestens 2 Cent. Gemessen über
// 700 Startwerte (200 Bestände mit Kauf oder Verkauf, 1.351 Steuerjahre mit Quote) lag die größte Änderung bei 3,0 %.
// Für die Kürzung einer einzelnen Position gibt es keine solche Schranke: Sie änderte sich dort um bis zu 42 % des
// Betrags der Position (Kosten nach Verbrauch oder Personen, deren Anteil im Besitzzeitraum ein anderer ist).
const SHIFT_LIMIT = 0.06
const within = (before: number, after: number, basis: number): boolean => Math.abs(after - before) <= Math.max(2, Math.abs(basis) * SHIFT_LIMIT)
// Eine Kürzung liegt zwischen 0 und dem Betrag, den sie kürzt, mit dessen Vorzeichen.
const cutInRange = (x: unknown): boolean => {
  const [cut, rest] = [num(x, 'gratuitousCents'), num(x, 'deductibleCents')]
  return cut * rest >= 0 && Math.abs(cut) <= Math.abs(cut + rest)
}

// Die Quote eines Mietverhältnisses nach ihrer Definition (cheapRent.ts): Entgelt = Kaltmiete + Stellplatz + Umlagen +
// Einzelkosten, Quote = Entgelt durch ortsübliche Miete, auf zwei Stellen abgeschnitten, Einordnung nach den Grenzen des
// § 21 Abs. 2 EStG, die das Blatt selbst nennt.
function quoteHolds(t: Loose, law: unknown): boolean {
  const entgelt = num(t, 'baseRentCents') + num(t, 'parkingRentCents') + num(t, 'chargesCents') + num(t, 'directChargesCents')
  if (num(t, 'entgeltCents') !== entgelt) return false
  const comparison = num(t, 'comparisonCents')
  if (comparison <= 0) return true
  const percent = (entgelt / comparison) * 100
  if (Math.abs(num(t, 'quotePercent') - percent) > 0.0100001) return false
  const [split, paid] = [num(law, 'split'), num(law, 'paid')]
  const verdict = percent < split ? 'split' : percent >= paid ? 'paid' : null
  return verdict === null || t.verdict === verdict || (verdict === 'paid' && t.verdict !== 'split')
}

// Die Summenproben der Kürzung im Blatt von heute: Abziehbares und Gekürztes ergeben auf jeder Ebene denselben Betrag wie
// in 0.29.0 (die Kürzung verschiebt nur zwischen beiden), die Ebenen gehen ineinander auf, und die Kürzung aller
// Positionen ist die Kürzung aller Wohnungen.
function taxSumsHold(old: unknown, now: unknown): boolean {
  const [eo, en] = [at(old, '.expenses'), at(now, '.expenses')]
  const both = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'gratuitousCents')
  const [io, inow] = [records(at(eo, '.items')), records(at(en, '.items'))]
  const [go, gn] = [records(at(eo, '.groups')), records(at(en, '.groups'))]
  if (both(eo) !== both(en) || io.length !== inow.length || go.length !== gn.length) return false
  if (!inow.every((x, i) => both(x) === both(io[i]) && cutInRange(x) && ['costItemId', 'amountCents', 'privateCents'].every((f) => Object.is(x[f], io[i]?.[f])))) return false
  for (const [i, g] of gn.entries()) {
    const [co, cn] = [records(go[i]?.categories), records(g.categories)]
    if (both(g) !== both(go[i]) || co.length !== cn.length || !cn.every((x, k) => both(x) === both(co[k]))) return false
    if (sum(cn.map((x) => num(x, 'gratuitousCents'))) !== num(g, 'gratuitousCents') || sum(cn.map((x) => num(x, 'deductibleCents'))) !== num(g, 'deductibleCents')) return false
  }
  const cut = num(en, 'gratuitousCents')
  if (sum(inow.map((x) => num(x, 'gratuitousCents'))) !== cut || sum(gn.map((x) => num(x, 'gratuitousCents'))) !== cut) return false
  if (sum(inow.map((x) => num(x, 'deductibleCents'))) !== num(en, 'deductibleCents')) return false
  return sum(records(at(now, '.cheapRent.units')).map((u) => num(u, 'gratuitousCents'))) === cut
}

// `chargesHold`: wie weit sich die Umlagen eines Mietverhältnisses ändern dürfen (Voreinstellung `SHIFT_LIMIT`).
// `mayFlip`: Die Einordnung darf wechseln (aufgeteilt oder nicht), weil sich die Umlagen stark ändern; dann gibt es auf einer
// Seite keinen unentgeltlichen Teil, und es bindet nur, dass der entgeltliche Anteil genau dann unter 1 liegt, wenn heute
// aufgeteilt wird.
function cheapRentHolds(old: unknown, now: unknown, chargesHold: (before: number, after: number) => boolean = (before, after) => within(before, after, after), mayFlip = false): boolean {
  const [uo, un] = [records(at(old, '.cheapRent.units')), records(at(now, '.cheapRent.units'))]
  if (uo.length !== un.length) return false
  const law = at(now, '.cheapRent.law')
  return un.every((u, i) => {
    const [to, tn] = [records(uo[i]?.tenancies), records(u.tenancies)]
    if (to.length !== tn.length || !tn.every((t) => quoteHolds(t, law))) return false
    // Miete und ortsübliche Miete sind dieselben; nur die Umlagen zählen nach anderem Zeitmaß, und das nur begrenzt.
    if (!tn.every((t, k) => ['tenancyId', 'days', 'baseRentCents', 'parkingRentCents', 'directChargesCents', 'comparisonCents', 'chargesSource'].every((f) => Object.is(t[f], to[k]?.[f])) && chargesHold(num(to[k], 'chargesCents'), num(t, 'chargesCents')))) return false
    // Der entgeltliche Anteil der Wohnung: 1 abzüglich des unentgeltlichen Teils jedes aufgeteilten Mietverhältnisses,
    // gewichtet mit seinen Tagen an den Tagen der Wohnung. Die Tage der Wohnung nennt das Blatt nicht; sie sind auf
    // beiden Seiten dieselben und fallen heraus, wenn man den unentgeltlichen Teil von heute durch den von 0.29.0 teilt.
    const lost = (list: Loose[]): number => sum(list.filter((t) => t.verdict === 'split' && num(t, 'comparisonCents') > 0).map((t) => num(t, 'days') * (1 - num(t, 'entgeltCents') / num(t, 'comparisonCents'))))
    const [before, after] = [lost(to), lost(tn)]
    const factor = num(u, 'paidFactor')
    if (factor < 0 || factor > 1) return false
    if (mayFlip && (before <= 0) !== (after <= 0)) return (after > 0) === (factor < 1)
    if (before <= 0 || after <= 0) return Object.is(u.paidFactor, uo[i]?.paidFactor) || (before <= 0) === (after <= 0)
    return Math.abs((1 - factor) * before - (1 - num(uo[i], 'paidFactor')) * after) <= 1e-9 * Math.max(before, after)
  })
}

// ---------- Offene Posten aus Abrechnungen ----------

// Eine frühere Abrechnung des Objekts wurde nach einer späteren abgeschlossen.
function closedOutOfOrder(stock: CompareStock, propertyId: string): boolean {
  const closed = listOf(stock, 'closedSettlements').filter((c) => c.propertyId === propertyId)
  return closed.some((a) => closed.some((b) => String(a.period) < String(b.period) && String(a.closedAt) > String(b.closedAt)))
}

// Was an den offenen Posten gleich bleiben muss, wenn nur die Reihenfolge der Tilgung anders ist, und was die Ansicht von
// heute für sich erfüllen muss:
//   - dieselben Posten mit derselben Forderung;
//   - je Posten ist offen, was gefordert ist, abzüglich der nachgezahlten Vorauszahlungen und der angerechneten Teile;
//   - jede Zahlung ist auf beiden Seiten mit demselben Betrag verteilt (auf Posten oder als nicht zugeordnet), keine
//     Zahlung zählt mehr, als im Bestand steht, und eine Zahlung mit Zuordnung liegt genau wie in 0.29.0;
//   - je Mietverhältnis ist zusammen genauso viel offen;
//   - die Regel selbst: Geht ein Teil einer Zahlung ohne Zuordnung an einen Posten, den es bei ihrem Eingang noch nicht
//     gab, ist an keinem Posten desselben Mietverhältnisses, den es schon gab, in derselben Richtung noch etwas offen.
function claimsHold(stock: CompareStock, old: unknown, now: unknown): boolean {
  const [co, cn] = [records(at(old, '.claims')), records(at(now, '.claims'))]
  const facts = (list: Loose[]): string => JSON.stringify(list.map((c) => [c.key, c.dueCents, c.laterPrepaymentCents ?? 0, c.closedOn]).sort())
  if (facts(co) !== facts(cn)) return false
  const parts = (c: Loose): Loose[] => records(c.payments)
  if (!cn.every((c) => num(c, 'openCents') === num(c, 'dueCents') - num(c, 'laterPrepaymentCents') - sum(parts(c).map((p) => num(p, 'cents'))))) return false
  const spread = (view: unknown, claims: Loose[]): Map<string, number> => {
    const by = new Map<string, number>()
    for (const p of [...claims.flatMap(parts), ...records(at(view, '.unassigned'))]) by.set(String(p.paymentId), (by.get(String(p.paymentId)) ?? 0) + num(p, 'cents'))
    return by
  }
  const [so, sn] = [spread(old, co), spread(now, cn)]
  if (JSON.stringify([...so].sort()) !== JSON.stringify([...sn].sort())) return false
  const payments = new Map(listOf(stock, 'payments').map((p) => [String(p.id), p]))
  for (const [id, cents] of sn) {
    const p = payments.get(id)
    if (p === undefined || Math.abs(cents) > Math.abs(num(p, 'amountCents')) || cents * num(p, 'amountCents') < 0) return false
  }
  const placed = (claims: Loose[], id: string): string => JSON.stringify(claims.flatMap((c) => parts(c).filter((p) => p.paymentId === id).map((p) => [c.key, p.cents])).sort())
  for (const [id, p] of payments) if (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|') && placed(co, id) !== placed(cn, id)) return false
  const open = (claims: Loose[]): string => {
    const by = new Map<string, number>()
    for (const c of claims) by.set(String(c.tenancyId), (by.get(String(c.tenancyId)) ?? 0) + num(c, 'openCents'))
    return JSON.stringify([...by].sort())
  }
  if (open(co) !== open(cn)) return false
  for (const c of cn) {
    for (const part of parts(c)) {
      const p = payments.get(String(part.paymentId))
      if (p === undefined || (typeof p.designatedMonth === 'string' && p.designatedMonth.includes('|')) || String(c.closedOn) <= String(part.date)) continue
      const direction = Math.sign(num(part, 'cents'))
      const left = cn.some((e) => e !== c && e.tenancyId === c.tenancyId && String(e.closedOn) <= String(part.date) && Math.sign(num(e, 'openCents')) === direction && Math.sign(num(e, 'dueCents')) === direction)
      if (left) return false
    }
  }
  return true
}

// ---------- Mietkonto ----------

// Die Zeile des Mietkontos oder der Auszug, an dem ein Kennzeichen steht: Mietverhältnis und die Salden, wie der **alte**
// Kern sie ausgab (er kannte das Kennzeichen nicht, die Salden schon).
function ledgerPlace(c: DifferenceContext): { tenancyId: unknown; row: unknown; account: unknown } {
  if (c.at.startsWith('auszug/')) return { tenancyId: c.at.split('/')[3], row: at(c.old, '.row'), account: at(c.old, '.account') }
  const row = at(c.old, parentOf(c.inner))
  return { tenancyId: isRecord(row) ? row.tenancyId : undefined, row, account: at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(isRecord(row) ? row.tenancyId : '')}`], '.account') }
}

// ---------- Verteilung, geprüft am unabhängigen Rechner ----------

// Was der unabhängige Rechner (dayByDay.ts, #1338) zu einer Abrechnung sagt, in der sich die Verteilung einzelner
// Positionen gegenüber 0.29.0 geändert hat. Er teilt mit dem Kern keine Zeile und rechnet Tag für Tag aus dem Bestand.
type Trace = { costItemId: string; amountCents: number; lines: { recipient: string; landlord: boolean; exact: number; cents: number }[] }
type Verified = {
  snapshot: Snapshot
  // Die Positionen, deren Verteilung in 0.29.0 anders war, mit der Spur von damals und von heute.
  changed: Map<string, { item: SnapshotCostItem; old: Trace | undefined; now: Trace }>
  // Jede davon verteilt heute an jeden Mieter genau, was der Rechner sagt, und in Summe den Betrag.
  right: boolean
  // Der größte Unterschied in Cent, den ein Mieter an einer dieser Positionen gegenüber 0.29.0 hat.
  tenantShift: number
}
const noise = (amountCents: number): number => 1e-6 * Math.max(1, Math.abs(amountCents) / 100)

// Was an einer Position gilt, die der unabhängige Rechner nicht rechnet: Gegenüber 0.29.0 ist nur zwischen den Gründen
// „außerhalb der Abrechnung“, „Leerstand“ und „Rest des Hauptzählers“ etwas gewandert, jeder andere Grund des Vermieters
// und die Summe aller genauen Anteile sind dieselben, und die Mieter tragen entweder
//   - genau dasselbe (dann wechselt beim Vermieter nur der Grund), oder
//   - zusammen genau das mehr, was in 0.29.0 als Leerstand am Rest hinter den Unterzählern stand, jeder im Verhältnis
//     seines bisherigen Anteils (#1367, #1371: Der Rest verteilt sich nur noch auf die abgerechnete Zeit). Die Höhe
//     folgt damit aus den Zahlen von 0.29.0: Faktor = (Mieter zusammen + Leerstand) durch Mieter zusammen; Leerstand
//     ist danach 0, „außerhalb“ und „Rest des Hauptzählers“ bleiben.
function sameOrScaled(before: Trace | undefined, now: Trace, tenantIds: ReadonlySet<string>): boolean {
  if (before === undefined) return false
  const moving = ['outsideUnit', 'vacancy', 'mainMeterRest']
  const exact = (t: Trace, recipient: string): number => t.lines.filter((l) => l.recipient === recipient).reduce((a, l) => a + l.exact, 0)
  const recipients = [...new Set([...before.lines, ...now.lines].map((l) => l.recipient))]
  const slack = noise(now.amountCents)
  const total = (t: Trace): number => t.lines.reduce((a, l) => a + l.exact, 0)
  if (Math.abs(total(before) - total(now)) > slack) return false
  if (recipients.some((r) => !tenantIds.has(r) && !moving.includes(r) && Math.abs(exact(before, r) - exact(now, r)) > slack)) return false
  const tenants = recipients.filter((r) => tenantIds.has(r))
  if (tenants.every((r) => Math.abs(exact(before, r) - exact(now, r)) <= slack)) return true
  const together = tenants.reduce((a, r) => a + exact(before, r), 0)
  const vacancy = exact(before, 'vacancy')
  if (together <= slack || vacancy <= slack || tenants.some((r) => Math.abs(exact(before, r)) <= slack)) return false
  const factor = (together + vacancy) / together
  return tenants.every((r) => Math.abs(exact(now, r) - exact(before, r) * factor) <= slack * 10)
    && Math.abs(exact(now, 'vacancy')) <= slack && ['outsideUnit', 'mainMeterRest'].every((r) => Math.abs(exact(now, r) - exact(before, r)) <= slack)
}
const verifiedCache = new WeakMap<object, Map<string, Verified | null>>()

// `at` ist `abrechnung|rohwerte|export/<Objekt>/<Zeitraum>` oder `…/<Objekt>/anlage:<Anlage>/<Heizperiode>`.
function verifiedAt(stock: CompareStock, c: DifferenceContext): Verified | null {
  const key = c.at.slice(c.at.indexOf('/') + 1)
  const known = verifiedCache.get(stock) ?? new Map<string, Verified | null>()
  verifiedCache.set(stock, known)
  if (known.has(key)) return known.get(key) ?? null
  const compute = (): Verified | null => {
    const parts = key.split('/')
    const propertyId = parts[0] ?? ''
    const plantId = parts.length === 3 ? (parts[1] ?? '').replace(/^anlage:/, '') : null
    const periodKeyText = parts[parts.length - 1] ?? ''
    const property = (stock.properties ?? []).find((p) => p.id === propertyId)
    let snapshot: Snapshot | null = null
    if (c.snapshot !== undefined) snapshot = c.snapshot
    else if (plantId === null) {
      const parsed = parsePeriodKey(periodKeyText)
      const period = parsed === null ? null : periodOfKey(rulesOf(property), parsed)
      snapshot = period ? snapshotFor(stock, propertyId, period) : null
    } else {
      const plant = (stock.heatingPlants ?? []).find((p) => p.id === plantId)
      const rules = { startMonth: plant?.periodStartMonth ?? rulesOf(property).startMonth, changes: [...(plant?.periodChanges ?? (plant?.periodStartMonth ? [] : rulesOf(property).changes))] }
      const year = Number(periodKeyText.slice(0, 4))
      const h = periodsBetween(rules, `${year - 1}-01-01`, `${year + 1}-12-31`).find((p) => p.key === periodKeyText)
      snapshot = h ? heatingSnapshotFor(stock, propertyId, plantId, h) : null
    }
    if (snapshot === null) return null
    const traces = (side: unknown): Trace[] => (Array.isArray(side) ? side as Trace[] : [])
    const [old, now] = [traces(c.all.old[`rohwerte/${key}`]), traces(c.all.now[`rohwerte/${key}`])]
    const changed: Verified['changed'] = new Map()
    let right = true
    let tenantShift = 0
    const tenantIds = new Set(snapshot.tenancies.map((t) => t.id))
    for (const trace of now) {
      const before = old.find((t) => t.costItemId === trace.costItemId)
      if (before !== undefined && JSON.stringify(before) === JSON.stringify(trace)) continue
      const item = snapshot.costItems.find((x) => x.id === trace.costItemId)
      if (!item) return null
      changed.set(item.id, { item, old: before, now: trace })
      if (trace.lines.reduce((a, l) => a + l.cents, 0) !== item.amountCents) { right = false; continue }
      const own = supports(snapshot, item) ? dayByDay(snapshot, item) : null
      if (own === null || own.kind !== 'shares') {
        // Hier rechnet der Rechner nicht (Rest des Hauptzählers hinter Unterzählern oder nach einem eigenen Schlüssel,
        // Position ohne Verteilbasis). Dann bindet, was sich ohne ihn sagen lässt (`sameOrScaled`).
        if (!sameOrScaled(before, trace, tenantIds)) right = false
        tenantShift = Math.max(tenantShift, ...[...tenantIds].map((id) => Math.abs((trace.lines.find((l) => l.recipient === id)?.cents ?? 0) - (before?.lines.find((l) => l.recipient === id)?.cents ?? 0))))
        continue
      }
      for (const id of tenantIds) {
        const line = trace.lines.find((l) => l.recipient === id)
        const expected = own.exact.get(id) ?? 0
        if (Math.abs((line?.exact ?? 0) - expected) > noise(item.amountCents) || Math.abs((line?.cents ?? 0) - expected) >= 1 + noise(item.amountCents)) right = false
        tenantShift = Math.max(tenantShift, Math.abs((line?.cents ?? 0) - (before?.lines.find((l) => l.recipient === id)?.cents ?? 0)))
      }
      // Die Gründe des Vermieters einzeln: jeder genau, was der Rechner sagt. Zwei Lagen kennt der Rechner nur zusammen:
      // bei überschneidenden Mietverhältnissen alle Reste des Vermieters, und an einer Position nach Verbrauch „Rest des
      // Hauptzählers“ mit „Leerstand“ (der Kern führt dort einen Teil des Rests in der Spur doppelt, #1351).
      const landlord = trace.lines.filter((l) => !tenantIds.has(l.recipient))
      const folded = own.overlap ? ['outsideUnit', 'customRest', 'mainMeterRest', 'noDevices', 'vacancy'] : item.key === 'meter' ? ['mainMeterRest', 'vacancy'] : []
      const expectedOf = (recipients: readonly string[]): number => recipients.reduce((a, r) => a + (own.exact.get(r) ?? 0), 0)
      const exactOf = (recipients: readonly string[]): number => landlord.filter((l) => recipients.includes(l.recipient)).reduce((a, l) => a + l.exact, 0)
      const single = [...new Set([...landlord.map((l) => l.recipient), ...[...own.exact.keys()].filter((r) => !tenantIds.has(r))])].filter((r) => !folded.includes(r))
      const slack = noise(item.amountCents) + (own.overlap ? 0.5 : 0)
      if (single.some((r) => Math.abs(exactOf([r]) - expectedOf([r])) > slack) || Math.abs(exactOf(folded) - expectedOf(folded)) > slack) right = false
    }
    if (old.some((t) => !now.some((n) => n.costItemId === t.costItemId))) return null
    return { snapshot, changed, right, tenantShift }
  }
  let result: Verified | null = null
  try {
    result = compute()
  } catch {
    result = null
  }
  known.set(key, result)
  return result
}

// Die Position, zu der eine Abweichung gehört, wenn sie in einer Zeile einer Position steht (Zeile eines Mieters, des
// Vermieters oder der Rohwerte, auch im Export); `null` für eine Summe über Positionen.
function itemOfDifference(c: DifferenceContext): string | null {
  const notice = /^\.notices\{\+item\.no-basis@costItem:([^}]+)\}$/.exec(c.inner)
  if (notice) return notice[1] ?? ''
  const m = /^((?:\.json)?\.(?:statements\[\d+\]|landlord)\.rows\[\d+\]|\[\d+\])/.exec(c.inner)
  if (!m) return null
  const row = at(c.now, m[1] ?? '') ?? at(c.old, m[1] ?? '')
  return isRecord(row) && typeof row.costItemId === 'string' ? row.costItemId : ''
}

// Die Lagen, in denen sich die Verteilung einer Position seit 0.29.0 geändert hat, je Issue: woran man die Position und
// die Abrechnung erkennt. Eine Abrechnung kann mehrere davon zugleich tragen.
const hasRoom = (v: Verified): boolean => v.snapshot.units.some((u) => typeof u.parentUnitId === 'string')
const restKey = (item: SnapshotCostItem): string | null => (item.key === 'meter' && isRecord(item.meterRest) && typeof item.meterRest.key === 'string' ? item.meterRest.key : null)
const stepsBeforeStart = (v: Verified): boolean => v.snapshot.tenancies.some((t) => t.start > v.snapshot.period.from && (t.personHistory ?? []).filter((p) => p.from <= t.start).length > 1)
const carries = (x: { now: Trace }, recipient: string): boolean => x.now.lines.some((l) => l.recipient === recipient && Math.abs(l.exact) > 1e-9)
const ISSUE_ITEMS: Record<number, (x: { item: SnapshotCostItem; old: Trace | undefined; now: Trace }, v: Verified) => boolean> = {
  // #1362: nach Personen verteilt (auch der Rest des Hauptzählers nach Personen), ein Einzug im Zeitraum mit mehreren
  // Personenstufen davor.
  1362: (x, v) => (x.item.key === 'persons' || restKey(x.item) === 'persons') && stepsBeforeStart(v),
  // #1367: Verbrauch mit verteiltem Rest des Hauptzählers, und ein Teil der Position liegt außerhalb der Abrechnung.
  1367: (x) => restKey(x.item) !== null && carries(x, 'outsideUnit'),
  // #1368: Verbrauch in einem Haus mit einzeln vermieteten Zimmern.
  1368: (x, v) => x.item.key === 'meter' && hasRoom(v),
  // #1421: nach Personen verteilt, und an mindestens einem Tag des Zeitraums trägt keine Einheit der Position Personen
  // (Tag für Tag vom unabhängigen Rechner gezählt). Dazu die Richtung: Kein Mieter trägt mehr als in 0.29.0, und was beim
  // Vermieter als Leerstand und Eigenanteil steht, wächst zusammen (bei einer Gutschrift umgekehrt). Der Eigenanteil allein
  // kann sinken (sein Teil an den Tagen mit Personen) oder wachsen (Tage nur mit Eigennutzung ohne Personenzahl).
  1421: (x, v) => {
    if (x.item.key !== 'persons' || x.old === undefined || !supports(v.snapshot, x.item)) return false
    const own = dayByDay(v.snapshot, x.item)
    if (own.kind !== 'shares' || !((own.daysWithoutPersons ?? 0) > 0)) return false
    const sign = Math.sign(x.item.amountCents) || 1
    const exact = (t: Trace, recipient: string): number => t.lines.filter((l) => l.recipient === recipient).reduce((a, l) => a + l.exact, 0)
    const recipients = [...new Set([...x.old.lines, ...x.now.lines].map((l) => l.recipient))]
    const slack = noise(x.item.amountCents)
    const landlord = (t: Trace): number => exact(t, 'vacancy') + exact(t, 'selfUse')
    // Trägt im ganzen Zeitraum niemand Personen, ändert sich nur der Grund beim Vermieter: Leerstand wird Eigenanteil, die
    // Summe bleibt, und kein Mieter hat an der Position einen Anteil.
    const relabelled = Math.abs(landlord(x.now) - landlord(x.old)) <= slack && sign * (exact(x.now, 'selfUse') - exact(x.old, 'selfUse')) > slack
      && recipients.every((r) => r === 'vacancy' || r === 'selfUse' || (Math.abs(exact(x.now, r)) <= slack && Math.abs(exact(x.old as Trace, r)) <= slack))
    return relabelled || (sign * (landlord(x.now) - landlord(x.old)) > slack && recipients.every((r) => r === 'vacancy' || r === 'selfUse' || sign * (exact(x.old as Trace, r) - exact(x.now, r)) >= -slack))
  },
}
const issuesOf = (x: { item: SnapshotCostItem; old: Trace | undefined; now: Trace }, v: Verified): number[] => Object.keys(ISSUE_ITEMS).map(Number).filter((issue) => ISSUE_ITEMS[issue]?.(x, v))

// Was an einer Abrechnung abweichen darf, wenn sich die Verteilung einzelner Positionen geändert hat: die Zeilen dieser
// Positionen und die Summen darüber. Verlangt wird: Jede geänderte Position liegt in einer der Lagen oben, der
// unabhängige Rechner bestätigt ihre Verteilung von heute, und die Summe jedes Mieters ist die seiner Zeilen. Der Eintrag
// zu `issue` deckt die Zeilen der Positionen seiner Lage; eine Summe deckt der Eintrag der ersten Lage, die vorkommt.
function distributionChange(issue: number, stock: CompareStock, c: DifferenceContext, limit: (v: Verified) => boolean = () => true): boolean {
  const v = verifiedAt(stock, c)
  if (v === null || v.changed.size === 0 || !v.right || !limit(v)) return false
  const issues = [...v.changed.values()].map((x) => issuesOf(x, v))
  if (issues.some((list) => list.length === 0)) return false
  const own = itemOfDifference(c)
  const changed = own === null ? undefined : v.changed.get(own)
  if (own !== null ? changed === undefined || !issuesOf(changed, v).includes(issue) : Math.min(...issues.flat()) !== issue) return false
  // Abrechnung und Export nennen je Mieter genau die Cent der Rohwerte, und seine Summe ist die seiner Zeilen.
  const settlement = c.at.startsWith('export/') ? at(c.now, '.json') : c.at.startsWith('abrechnung/') ? c.now : null
  return settlement === null || records(at(settlement, '.statements')).every((st) =>
    sum(records(st.rows).map((r) => num(r, 'shareCents'))) === num(st, 'totalShareCents')
    && records(st.rows).every((r) => {
      const x = v.changed.get(String(r.costItemId))
      return x === undefined || num(r, 'shareCents') === (x.now.lines.find((l) => l.recipient === st.tenancyId)?.cents ?? 0)
    }))
    // Und beim Vermieter je Grund die Cent der Rohwerte; nur „Rest des Hauptzählers“ und „Leerstand“ stehen zusammen
    // (die Abrechnung nennt den Leerstand beim Namen, die Spur führt ihn dort als Rest, #1331).
    && records(at(settlement, '.landlord.rows')).every((r) => {
      const x = v.changed.get(String(r.costItemId))
      // Der Export nennt beim Vermieter nur die Summe der Position, keine Gründe.
      if (x === undefined || !Array.isArray(r.landlordParts)) return true
      const together = ['mainMeterRest', 'vacancy']
      const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
      const parts = new Map(records(r.landlordParts).map((p) => [String(p.reason), num(p, 'cents')]))
      const lines = new Map(x.now.lines.filter((l) => !tenants.has(l.recipient)).map((l) => [l.recipient, l.cents]))
      const reasons = [...new Set([...parts.keys(), ...lines.keys()])].filter((reason) => !together.includes(reason))
      const both = (m: Map<string, number>): number => sum(together.map((reason) => m.get(reason) ?? 0))
      return reasons.every((reason) => (parts.get(reason) ?? 0) === (lines.get(reason) ?? 0)) && both(parts) === both(lines)
    })
}
const DISTRIBUTION_PATH = (extra: string): RegExp => new RegExp(`^(abrechnung|export|rohwerte)/[^/]+/(anlage:[^/]+/)?[^/.]+(\\.json)?(\\[\\d+\\]\\.lines(\\.length|\\[\\d+\\]\\.(exact|cents|laborExact|laborCents|recipient|landlord))|\\.(statements\\[\\d+\\]|landlord)\\.rows\\[\\d+\\]\\..+|\\.statements\\[\\d+\\]\\.(totalShareCents|total35aCents|balanceCents|suggestedMonthlyCents|charge\\..+${extra})|\\.landlord\\.(totalCents|parts\\[\\d+\\]\\..+)|\\.(selfUsedShareCents|vacancyShareCents)|\\.notices\\{\\+item\\.no-basis@costItem:[^}]+\\})$`)

// ---------- Personenschlüssel: Tage, an denen keine Einheit Personen trägt (#1421) ----------

// Die Abrechnungen, an denen eine Ausgabe hängt: die des Zeitraums, für die Anlage V und den Probelauf des Jahres alle, die
// das Kalenderjahr berühren. Jede muss sich nachrechnen lassen.
function personGapSettlements(stock: CompareStock, c: DifferenceContext): Verified[] | null {
  // Abrechnung, Export und Rohwerte: genau dieser Fall (auch die Heizkostenabrechnung einer Anlage).
  if (/^(abrechnung|export|rohwerte)\//.test(c.at)) { const v = verifiedAt(stock, c); return v === null ? null : [v] }
  const rules = rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c)))
  const text = yearOf(c).replace(/\.json$/, '')
  const keys = /^\d{4}$/.test(text) ? periodsBetween(rules, `${text}-01-01`, `${text}-12-31`).map((p) => p.key) : [text]
  const list = keys.map((key) => verifiedAt(stock, { ...c, at: `abrechnung/${propertyOf(c)}/${key}`, old: c.all.old[`abrechnung/${propertyOf(c)}/${key}`], now: c.all.now[`abrechnung/${propertyOf(c)}/${key}`] }))
  return list.every((v): v is Verified => v !== null) ? list : null
}
// Jede Abrechnung ist vom unabhängigen Rechner bestätigt, geändert sind nur Positionen dieser Lage, und mindestens eine ist es.
function personGapOnly(stock: CompareStock, c: DifferenceContext): Verified[] | null {
  const list = personGapSettlements(stock, c)
  if (list === null || list.some((v) => !v.right) || list.every((v) => v.changed.size === 0)) return null
  return list.every((v) => [...v.changed.values()].every((x) => ISSUE_ITEMS[1421]?.(x, v) === true)) ? list : null
}
// Um wie viele Cent die Anteile der Mieter an den geänderten Positionen zusammen höchstens anders sind (für Summen und Salden).
const personGapShift = (list: readonly Verified[]): number => sum(list.flatMap((v) => [...v.changed.values()].flatMap((x) => {
  const tenants = new Set(v.snapshot.tenancies.map((t) => t.id))
  return [...tenants].map((id) => Math.abs((x.now.lines.find((l) => l.recipient === id)?.cents ?? 0) - (x.old?.lines.find((l) => l.recipient === id)?.cents ?? 0)))
})))

// Die Summenproben der Anlage V, wenn sich auch der Eigenanteil einzelner Positionen ändern darf (#1421: Tage nur mit
// Eigennutzung ohne Personenzahl sind Eigenanteil): Privat, abziehbar und gekürzt ergeben je Position, Kostenart, Gruppe und im
// Ganzen denselben Betrag wie in 0.29.0; der private Teil ändert sich nur an den Positionen in `privateShift` und genau um den
// dort genannten Betrag; die Ebenen gehen ineinander auf, und die Kürzung aller Positionen ist die aller Wohnungen.
// **Die Höhe folgt der Zuordnung der Position** (`allocation` im Blatt): „laut Abrechnung“ ändert sich der private Teil genau
// um die Cent des Eigenanteils der Abrechnung, „nach Fläche“ (Einheiten außerhalb der Abrechnungseinheit, das ganze Gebäude
// zählt) gar nicht. Bei jeder anderen Zuordnung bindet der Eintrag nur Ort und Richtung.
function taxSumsHoldWithPrivate(old: unknown, now: unknown, privateShift: ReadonlyMap<string, number>): boolean {
  // Nach der Zuordnung der Position: „laut Abrechnung“ ist der private Teil genau der Eigenanteil der Abrechnung, „nach
  // Fläche“ hängt er nicht an ihr und ändert sich nicht; sonst gilt die Richtung.
  const fits = (got: number, most: number, allocation: unknown): boolean => (allocation === 'settlement' ? got === most : allocation === 'area' ? got === 0 : got === 0 || got * most > 0)
  const [eo, en] = [at(old, '.expenses'), at(now, '.expenses')]
  const three = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'gratuitousCents') + num(x, 'privateCents')
  const [io, inow] = [records(at(eo, '.items')), records(at(en, '.items'))]
  const [go, gn] = [records(at(eo, '.groups')), records(at(en, '.groups'))]
  if (three(eo) !== three(en) || io.length !== inow.length || go.length !== gn.length) return false
  if (!inow.every((x, i) => three(x) === three(io[i]) && ['costItemId', 'amountCents'].every((f) => Object.is(x[f], io[i]?.[f]))
    && fits(num(x, 'privateCents') - num(io[i], 'privateCents'), privateShift.get(String(x.costItemId)) ?? 0, x.allocation))) return false
  for (const [i, g] of gn.entries()) {
    const [co, cn] = [records(go[i]?.categories), records(g.categories)]
    if (three(g) !== three(go[i]) || co.length !== cn.length || !cn.every((x, k) => three(x) === three(co[k]))) return false
    if (sum(cn.map((x) => num(x, 'gratuitousCents'))) !== num(g, 'gratuitousCents') || sum(cn.map((x) => num(x, 'deductibleCents'))) !== num(g, 'deductibleCents')) return false
  }
  const cut = num(en, 'gratuitousCents')
  if (sum(inow.map((x) => num(x, 'gratuitousCents'))) !== cut || sum(gn.map((x) => num(x, 'gratuitousCents'))) !== cut) return false
  if (sum(inow.map((x) => num(x, 'deductibleCents'))) !== num(en, 'deductibleCents') || sum(inow.map((x) => num(x, 'privateCents'))) !== num(en, 'privateCents')) return false
  return sum(records(at(now, '.cheapRent.units')).map((u) => num(u, 'gratuitousCents'))) === cut
}

// Die Personentage eines Mietverhältnisses im Zeitraum, Tag für Tag gezählt.
function personDaysOf(snapshot: Snapshot, tenancyId: unknown): number | null {
  const t = snapshot.tenancies.find((x) => x.id === tenancyId)
  if (!t) return null
  return sum(eachDay(snapshot.period.from, snapshot.period.to).filter((day) => day >= t.start && (t.end === null || day <= t.end)).map((day) => personsOn(t, day)))
}

// Die Einträge zu Hinweisen greifen an mitgeschriebenen Aufrufen der Tests (server/test/fixtures/kern/aufrufe.jsonl.gz),
// nicht an einem erzeugten Bestand; `exampleCall` sagt es, und kernel-compare-aufrufe.test.ts verlangt, dass jeder dort
// etwas deckt.
const EMPTY_NOTICE_STOCK: CompareStock = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }

const sameAsReference = new WeakMap<object, { reference: object; same: boolean }>()
// Liest der Kern an einem Zähler mehrere Wechsel eines Tages in anderer Reihenfolge, als sie gespeichert sind (#1361)? Das tut
// er nur, wo die gespeicherte Reihenfolge einen Rücksprung ergibt und genau ein anderes Ergebnis ohne Rücksprung bleibt
// (shared/readingOrder.ts). Ein Tag mit zwei Wechseln allein genügt nicht: Richtig eingetragen deckt der Eintrag nichts.
function swapsOutOfOrder(stock: CompareStock): boolean {
  const byMeter = new Map<string, { date: string; value: number; replacement?: boolean; oldEndValue?: number | null }[]>()
  for (const r of stock.readings) byMeter.set(r.meterId, [...(byMeter.get(r.meterId) ?? []), r])
  return [...byMeter.values()].some((own) => {
    const stored = own.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    return orderReadings(own).some((r, i) => r !== stored[i])
  })
}

// ---------- Hauptzähler mit überschneidenden Mietverhältnissen (#1408) ----------

// Das Objekt hat einen Hauptzähler (Zähler ohne Wohnung und ohne Anlage) und eine Position nach Verbrauch, und im Zeitraum der
// Ausgabe zählen die bewohnten Tage einer Wohnung anders als in 0.29.0. Zwei Lagen, je mit ihrer Richtung:
//   - `overlap`: Zwei Mietverhältnisse einer Wohnung überschneiden sich im Zeitraum. 0.29.0 zählte die gemeinsamen Tage doppelt
//     und sah eine Lücke, die es nicht gibt: Der Hinweis entfällt, der Rest wird Eigenanteil.
//   - `change`: Eine Wohnung mit Mietverhältnis wechselt im Lauf des Zeitraums ihre Nutzung, gleich in welche Richtung (nach
//     außerhalb der Abrechnungseinheit, von dort herein, zeitweise selbstgenutzt). 0.29.0 zählte dort nur die Kostentage der
//     Mietverhältnisse; wohnt ein Mieter länger dort, sind es jetzt mehr Tage: Der Hinweis kommt dazu, der Eigenanteil sinkt.
//     Ein Wechsel am ersten Tag des Zeitraums ist keiner (die Nutzung ist dann den ganzen Zeitraum dieselbe).
// **Gemessen am Zeitraum des verglichenen Falls**, nicht am Kalenderjahr seines Schlüssels: Bei Mai bis April liegt der Februar
// des Folgejahres darin. Für die Anlage V zählen alle Zeiträume, die das Steuerjahr berühren (aus ihnen kommen ihre Teile).
// Fremd ist der Eintrag an jedem Bestand ohne eine dieser Lagen, und in einer Lage an allem, was in die andere Richtung geht.
type OccupiedCase = { overlap: boolean, change: boolean }
function occupiedDaysCase(stock: CompareStock, c: DifferenceContext): OccupiedCase | null {
  if (!listOf(stock, 'meters').some((m) => (m.unitId ?? null) === null && (m.heatingPlantId ?? null) === null)) return null
  if (!listOf(stock, 'costItems').some((x) => x.key === 'meter')) return null
  const rules = rulesOf((stock.properties ?? []).find((p) => p.id === propertyOf(c)))
  const text = yearOf(c).replace(/\.json$/, '')
  let periods: { from: string, to: string }[] = []
  if (c.at.startsWith('steuer/')) {
    if (/^\d{4}$/.test(text)) periods = periodsBetween(rules, `${text}-01-01`, `${text}-12-31`)
  } else {
    const parsed = parsePeriodKey(text)
    const period = parsed === null ? null : periodOfKey(rules, parsed)
    if (period) periods = [period]
  }
  const open = '9999-12-31'
  const endOf = (t: Record<string, unknown>): string => (t.end === null || t.end === undefined || t.end === '' ? open : String(t.end))
  const found = { overlap: false, change: false }
  for (const { from, to } of periods) {
    const inPeriod = listOf(stock, 'tenancies').filter((t) => String(t.start) <= to && endOf(t) >= from)
    // Die gemeinsamen Tage selbst liegen im Zeitraum.
    if (inPeriod.some((a) => inPeriod.some((b) => a !== b && a.unitId === b.unitId
      && (String(a.start) > String(b.start) ? String(a.start) : String(b.start)) <= (endOf(a) < endOf(b) ? endOf(a) : endOf(b))
      && (String(a.start) > String(b.start) ? String(a.start) : String(b.start)) <= to && (endOf(a) < endOf(b) ? endOf(a) : endOf(b)) >= from))) found.overlap = true
    if (listOf(stock, 'units').some((u) => records(u.usageChanges).some((x) => String(x.from) > from && String(x.from) <= to) && inPeriod.some((t) => t.unitId === u.id))) found.change = true
  }
  return found.overlap || found.change ? found : null
}
// Die Richtung einer Abweichung des Eigenanteils (oder des privaten Teils): gesunken gehört zum Nutzungswechsel, gestiegen zur
// Überschneidung. Gleich geblieben ist keine Richtung.
const directionFits = (lage: OccupiedCase, delta: number): boolean => (delta < 0 ? lage.change : delta > 0 ? lage.overlap : true)

export const ALLOWED_DIFFERENCES: readonly AllowedDifference[] = [
  {
    id: 'anlage-v-besitzzeit',
    issue: 1317,
    kernel: 'kern029',
    kinds: ['steuer'],
    // Die Kürzung bei verbilligter Vermietung und alles, was aus ihr folgt: je Position, Kostenart und Gruppe der
    // abziehbare und der gekürzte Teil, die Summe der Werbungskosten, der Überschuss.
    path: /^steuer\/[^/]+\/\d{4}\.(cheapRent\.units\[\d+\]\.(gratuitousCents|paidFactor|tenancies\[\d+\]\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|gratuitousCents)|surplus(Paid|Received|Soll)Cents)$/,
    // Dazu gehören die späteren Korrekturen an derselben Aufteilung: #1405 (Zimmer hinter dem Hauptzähler), #1406 (Zeit ohne
    // Einheit in der Basis), #1410 (Wohnung mit Zimmern zeitweise außerhalb) und #1411 (Wohnung beim Personenschlüssel).
    // Nur im Jahr eines Kaufs oder Verkaufs (nach dem Verkauf auch später, siehe `ownedPartOfYear`) und nur mit
    // verbilligter Vermietung. In der Sache, am ganzen Blatt des Jahres: die Summenproben der Kürzung (`taxSumsHold`), die
    // Quote nach ihrer Definition (`cheapRentHolds`), und der Überschuss ändert sich genau um das, was an Werbungskosten
    // anders abziehbar ist.
    // Offen: Wie viel die Umlagen der Quote und die Kürzung einer Position im Besitzzeitraum richtig betragen, rechnet
    // hier nichts nach. Die Umlagen bindet `SHIFT_LIMIT`, die Kürzung je Position nur ihr Bereich und die Summenproben:
    // Eine Verschiebung zwischen zwei Positionen, die jede Summe einhält (auch die je Wohnung), deckt der Eintrag. Die
    // Nachrechnung je Tag gehört zum unabhängigen Rechner (#1338).
    when: (d, stock, c) => {
      if (!ownedPartOfYear(stock, c) || !isRecord(c.now) || !isRecord(c.now.cheapRent) || !taxSumsHold(c.old, c.now) || !cheapRentHolds(c.old, c.now)) return false
      if (!/\.surplus\w+Cents$/.test(c.inner)) return true
      return typeof d.old === 'number' && typeof d.now === 'number' && d.now - d.old === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
    },
    sentence: 'Anlage V im Jahr des Kaufs oder Verkaufs bei verbilligter Vermietung: Der abziehbare Betrag war in Version 0.29.0 zu hoch oder zu niedrig. Jetzt zählt jeder Tag Ihres Besitzes so, wie ihn die Abrechnung verteilt, und Miete und Umlagen zählen für die Quote nach demselben Zeitmaß; eine Position, die einer Wohnung direkt zugeordnet ist, zählt nur für diese Wohnung (#1317, #1319, #1323, #1326, #1327, #1330, #1331, #1380). Bitte sehen Sie die Anlage V dieses Jahres neu an.',
    example: () => withPurchase(withCheapRent(baseCompareStock(7)), 7),
  },
  {
    id: 'abrechnung-bleibt-bezahlt',
    issue: 1336,
    kernel: 'kern029',
    kinds: ['offene-posten'],
    path: /^offene-posten\/[^/]+\.claims\[\d+\]\.(openCents|payments(\.length|\[\d+\]\.(cents|date|paymentId|vatCents))?)$/,
    // Nur wo eine frühere Abrechnung nach einer späteren abgeschlossen wurde, und nur wenn die Ansicht von heute alles
    // einhält, was die neue Reihenfolge der Tilgung nicht ändern darf (`claimsHold`).
    // Offen: Unter mehreren Posten, die es beim Eingang der Zahlung schon gab, prüft die Bedingung nicht, dass der zuerst
    // entstandene zuerst getilgt wird.
    when: (_d, stock, c) => closedOutOfOrder(stock, c.at.split('/')[1] ?? '') && claimsHold(stock, c.old, c.now),
    sentence: 'Nachzahlungen und Guthaben aus Abrechnungen: Eine Zahlung ohne Zuordnung gleicht jetzt zuerst aus, was es bei ihrem Eingang schon gab. Weil Sie eine ältere Abrechnung nach einer jüngeren abgeschlossen haben, verteilt sich auf beide anders, was offen ist; insgesamt bleibt es gleich (#1336).',
    example: () => withLateClosing(baseCompareStock(6)),
  },
  {
    id: 'guthaben-nach-auszug',
    issue: 1288,
    kernel: 'kern029',
    kinds: ['mietkonto'],
    path: /^mietkonto\/[^/]+\/\d{4}\.creditOnly$/,
    // Das Feld gab es in 0.29.0 nicht. Jeder Eintrag nennt ein Mietverhältnis, das vor dem Jahr geendet hat, mit seinem
    // Ende, und als Guthaben genau den Endsaldo, den der **Auszug von 0.29.0** für dieses Mietverhältnis und Jahr ausgab;
    // die Jahre der Herkunft liegen zwischen Beginn der Mietzeit und dem Jahr der Ausgabe.
    when: (d, stock, c) => wasMissing(d) && Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
      const t = tenancyOf(stock, entry.tenancyId)
      const account = at(c.all.old[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.account')
      const years = Array.isArray(entry.years) ? entry.years : []
      return t !== undefined && typeof t.end === 'string' && t.end < `${yearOf(c)}-01-01` && entry.end === t.end
        && num(entry, 'creditCents') > 0 && isRecord(account) && entry.creditCents === account.closingBalanceCents
        && years.length > 0 && years.every((y) => typeof y === 'number' && y >= Number(String(t.start).slice(0, 4)) - 1 && y <= Number(yearOf(c)))
    }),
    sentence: 'Mietkonto: Ein Guthaben aus zu viel gezahlter Miete nach dem Auszug steht jetzt auch in späteren Jahren da, mit dem Jahr, aus dem es stammt. Version 0.29.0 zeigte es nur in der Akte des Mieters (#1288).',
    example: () => baseCompareStock(5),
  },
  {
    id: 'kaltmiete-fehlt',
    issue: 1295,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rows\[\d+\]|auszug\/[^/]+\/\d{4}\/[^/.]+\.(row|account))\.(rentUnknown|zeroRent)$/,
    // Zwei neue Kennzeichen, vorher nicht vorhanden, je nach ihrer Definition (calc.ts, `rentUnknownOf`) am
    // Mietverhältnis der Zeile und an den Salden, die 0.29.0 für sie ausgab:
    //   - „Kaltmiete fehlt“: Die Mietzeit beginnt vor der ersten hinterlegten Kaltmiete und spätestens im Jahr, und das
    //     Konto steht am Anfang oder Ende des Jahres im Guthaben.
    //   - „keine Miete vereinbart“: Das Soll des Jahres ist 0, und bis zum Jahr ist eine Kaltmiete hinterlegt.
    when: (d, stock, c) => {
      if (!wasMissing(d) || d.now !== true) return false
      const place = ledgerPlace(c)
      const t = tenancyOf(stock, place.tenancyId)
      if (t === undefined) return false
      if (c.inner.endsWith('.zeroRent')) return isRecord(place.row) && place.row.sollYearCents === 0 && firstRentMonth(t) <= `${yearOf(c)}-12`
      const credit = num(place.row, 'openingBalanceCents') > 0 || num(place.row, 'closingBalanceCents') > 0 || num(place.account, 'closingBalanceCents') > 0
      return credit && String(t.start).slice(0, 7) < firstRentMonth(t) && String(t.start).slice(0, 4) <= yearOf(c)
    },
    sentence: 'Mietkonto: Wo für einen Teil der Mietzeit keine Kaltmiete hinterlegt ist, steht jetzt, dass sie fehlt, statt „vorausbezahlt“. Rückstand und Summen sind dieselben (#1295).',
    example: () => withRentGap(baseCompareStock(1)),
  },
  {
    id: 'rueckstand-evtl-mehr',
    issue: 1297,
    kernel: 'kern029',
    kinds: ['mietkonto', 'auszug'],
    path: /^(mietkonto\/[^/]+\/\d{4}\.rentGaps|auszug\/[^/]+\/\d{4}\/[^/.]+\.rentGap)$/,
    // Ein neues Feld, vorher nicht vorhanden. Am Auszug: Der Zeitraum endet im Monat vor der ersten hinterlegten
    // Kaltmiete (höchstens am Tag der Rechnung, am Jahresende oder mit dem Auszug) und beginnt nicht vor der Mietzeit. In der Liste des
    // Mietkontos: jeder Eintrag ist der Auszug desselben Mietverhältnisses und Jahres, und nur mit einem Betrag über 0.
    // Offen: „etwa mehr offen“ ist der Unterschied zu einer zweiten Tilgung ab der ersten bekannten Kaltmiete; die rechnet
    // hier nichts nach. Gebunden ist der Betrag nur nach oben, durch die Mietzahlungen des Mietverhältnisses bis zum Tag.
    when: (d, stock, c) => {
      if (!wasMissing(d)) return false
      const gapHolds = (gap: unknown, tenancyId: unknown): boolean => {
        const t = tenancyOf(stock, tenancyId)
        if (t === undefined || !isRecord(gap) || typeof gap.from !== 'string' || typeof gap.to !== 'string') return false
        const first = firstRentMonth(t)
        const until = [monthBefore(first), c.asOf.slice(0, 7), `${yearOf(c)}-12`, ...(typeof t.end === 'string' ? [t.end.slice(0, 7)] : [])].sort()[0]
        const paid = sum(listOf(stock, 'payments').filter((p) => p.tenancyId === t.id && (p.kind ?? 'rent') === 'rent' && String(p.date) <= c.asOf).map((p) => Math.max(0, num(p, 'amountCents'))))
        return String(t.start).slice(0, 7) < first && gap.from <= gap.to && gap.to === until && gap.from >= String(t.start).slice(0, 7)
          && Number.isInteger(gap.possiblyMoreCents) && num(gap, 'possiblyMoreCents') >= 0 && num(gap, 'possiblyMoreCents') <= paid
      }
      if (c.at.startsWith('auszug/')) return gapHolds(d.now, c.at.split('/')[3])
      return Array.isArray(d.now) && d.now.length > 0 && records(d.now).length === d.now.length && records(d.now).every((entry) => {
        const own = at(c.all.now[`auszug/${propertyOf(c)}/${yearOf(c)}/${String(entry.tenancyId)}`], '.rentGap')
        return num(entry, 'possiblyMoreCents') > 0 && gapHolds(entry, entry.tenancyId) && isRecord(own) && own.from === entry.from && own.to === entry.to && own.possiblyMoreCents === entry.possiblyMoreCents
      })
    },
    sentence: 'Mietkonto: Ist für den Anfang der Mietzeit keine Kaltmiete eingetragen, nennt Mietfuchs jetzt, wie viel etwa mehr offen sein kann. Rückstand, Summen und Steuer ändern sich dadurch nicht (#1297).',
    example: () => withRentGap(baseCompareStock(1)),
  },
  {
    id: 'personentage-vor-einzug',
    issue: 1362,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte'],
    path: DISTRIBUTION_PATH('|personDays'),
    // Nur Positionen nach Personen (auch der Rest des Hauptzählers nach Personen), und nur in einer Abrechnung mit einem
    // Mietverhältnis, vor dessen Einzug im Zeitraum mehr als eine Stufe der Personenzahl liegt (`ISSUE_ITEMS`). Die Verteilung jeder geänderten Position bestätigt der unabhängige
    // Rechner Tag für Tag; die Personentage eines Mieters sind die Tag für Tag gezählten.
    when: (d, stock, c) => {
      // Die Personentage stehen auch an einer Abrechnung, in der keine Position nach Personen verteilt wird (etwa der
      // getrennten Heizkostenabrechnung); dort bindet allein die Zählung Tag für Tag.
      if (c.inner.endsWith('.personDays')) {
        const v = verifiedAt(stock, c)
        const statement = at(c.now, parentOf(c.inner))
        return v !== null && stepsBeforeStart(v) && isRecord(statement) && d.now === personDaysOf(v.snapshot, statement.tenancyId)
      }
      return distributionChange(1362, stock, c)
    },
    sentence: 'Kosten nach Personen: Standen für einen Mieter mehrere Personenzahlen aus der Zeit vor seinem Einzug im Zeitraum, zählte Version 0.29.0 Tage vor dem Einzug mit. Sein Anteil war dadurch zu hoch, der der übrigen Mieter zu niedrig (#1362). Bitte sehen Sie die Abrechnung dieses Zeitraums neu an.',
    example: () => distributionCase(3).stock,
    exampleOptions: () => distributionCase(3).options,
  },
  {
    id: 'rest-nach-den-zaehlern',
    issue: 1367,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte'],
    path: DISTRIBUTION_PATH(''),
    // Nur Positionen nach Verbrauch, deren Rest des Hauptzählers verteilt wird, und nur wo ein Teil außerhalb der Abrechnung
    // liegt (`ISSUE_ITEMS`). Die Verteilung jeder geänderten Position bestätigt der unabhängige Rechner Tag für Tag.
    when: (_d, stock, c) => distributionChange(1367, stock, c),
    sentence: 'Verbrauchskosten mit verteiltem Rest des Hauptzählers: Gehörte eine Wohnung zeitweise nicht zur Abrechnung, bekam diese Zeit in Version 0.29.0 einen Teil des Rests, den die Zähler der Wohnungen nicht erfassen. Jetzt verteilt sich der Rest nur auf die abgerechnete Zeit; die Anteile der Mieter sind dadurch höher, Ihr Anteil niedriger (#1367). Bitte sehen Sie die Abrechnung dieses Zeitraums neu an.',
    example: () => distributionCase(75).stock,
    exampleOptions: () => distributionCase(75).options,
  },
  {
    id: 'leeres-zimmer-leerstand',
    issue: 1368,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte'],
    path: DISTRIBUTION_PATH(''),
    // Nur Positionen nach Verbrauch in einem Bestand mit einzeln vermieteten Zimmern. Die leeren Tage eines Zimmers am
    // Zähler seiner Wohnung stehen jetzt unter Leerstand statt unter „außerhalb“; beides trägt der Vermieter. Der Anteil
    // jedes Mieters ist der des unabhängigen Rechners und weicht von 0.29.0 um höchstens einen Cent ab (der Restcent kann
    // wandern, weil über andere Zeilen gerundet wird).
    when: (_d, stock, c) => distributionChange(1368, stock, c, (v) => v.tenantShift <= 1),
    sentence: 'Verbrauchskosten bei einzeln vermieteten Zimmern: Stand ein Zimmer leer, das am Zähler seiner Wohnung hängt, nannte Version 0.29.0 seinen Anteil „außerhalb der Abrechnung“. Jetzt steht er unter Leerstand. Beides tragen Sie; für einen Mieter kann sich dadurch höchstens ein Cent verschieben (#1368).',
    example: () => distributionCase(1, 'Zimmer').stock,
    exampleOptions: () => distributionCase(1, 'Zimmer').options,
  },
  {
    id: 'leerstand-statt-rest-des-hauptzaehlers',
    issue: 1331,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.landlord\.rows\[\d+\]\.landlordParts(\.length|\[\d+\]\.(cents|reason))$/,
    // Nur die Gründe des Vermieteranteils einer Position nach Verbrauch, und nur zwischen „Rest des Hauptzählers“ und
    // „Leerstand“: Der Anteil des Vermieters an der Position, jeder andere Grund und die Verteilung selbst (Rohwerte) sind
    // dieselben wie in 0.29.0; der Rest ist höchstens so groß wie damals, und was er abgibt, steht beim Leerstand.
    when: (_d, stock, c) => {
      const rowPath = c.inner.slice(0, c.inner.indexOf('.landlordParts'))
      const [before, after] = [at(c.old, rowPath), at(c.now, rowPath)]
      if (!isRecord(before) || !isRecord(after) || before.costItemId !== after.costItemId || before.shareCents !== after.shareCents) return false
      if (!(stock.costItems as { id: string; key?: string }[]).some((x) => x.id === after.costItemId && x.key === 'meter')) return false
      const by = (row: Loose): Map<string, number> => new Map(records(row.landlordParts).map((p) => [String(p.reason), num(p, 'cents')]))
      const [o, n] = [by(before), by(after)]
      const moved = ['mainMeterRest', 'vacancy']
      const rest = (m: Map<string, number>): string => JSON.stringify([...m].filter(([reason]) => !moved.includes(reason)).sort())
      const total = (m: Map<string, number>): number => sum(moved.map((reason) => m.get(reason) ?? 0))
      const key = c.at.slice(c.at.indexOf('/') + 1)
      const trace = (side: unknown): string => JSON.stringify((Array.isArray(side) ? side as Loose[] : []).find((t) => t.costItemId === after.costItemId))
      return rest(o) === rest(n) && total(o) === total(n) && Math.abs(n.get('mainMeterRest') ?? 0) < Math.abs(o.get('mainMeterRest') ?? 0)
        && trace(c.all.old[`rohwerte/${key}`]) === trace(c.all.now[`rohwerte/${key}`])
    },
    sentence: 'Vermieteranteil bei Kosten nach Verbrauch: Steht eine Wohnung leer und wird eine andere ohne eigenen Zähler hinter dem Hauptzähler selbst genutzt, heißt der Leerstand jetzt auch so und nicht mehr „Rest des Hauptzählers“. Die Beträge für Mieter und Vermieter bleiben gleich (#1331).',
    example: () => distributionCase(6).stock,
    exampleOptions: () => distributionCase(6).options,
  },
  {
    id: 'heizinfo-nur-abgerechnete',
    issue: 1286,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export'],
    path: /^(abrechnung|export)\/[^/]+\/(anlage:[^/]+\/)?[^/.]+(\.json)?\.heating\[\d+\]\.info\.(users(\.length|\[\d+\]\..+)|(uncertain|missing)(\.length|\[\d+\]))$/,
    // Die Angaben nach § 6a HeizkostenV nennen nur noch Mieter, denen Heizkosten abgerechnet werden. Die Liste von heute
    // ist die von 0.29.0 ohne einzelne Nutzer, jeder verbliebene Eintrag unverändert und in derselben Reihenfolge; und
    // jeder weggefallene Nutzer hat in der Abrechnung von 0.29.0 keine Zeile mit einem Betrag der Heizkosten.
    when: (_d, _stock, c) => {
      // Die Listen der unsicheren und fehlenden Angaben nennen nur noch, was einem Abgerechneten fehlt: Die von heute
      // ist die von 0.29.0 ohne einzelne Einträge, in derselben Reihenfolge.
      const list = /^(.*\.info\.(?:uncertain|missing))(\.length|\[\d+\])$/.exec(c.inner)
      if (list) {
        const [before, after] = [at(c.old, list[1] ?? ''), at(c.now, list[1] ?? '')]
        if (!Array.isArray(before) || !Array.isArray(after) || after.length >= before.length) return false
        let from = 0
        return after.every((x) => { const found = before.indexOf(x, from); from = found + 1; return found >= 0 })
      }
      const usersPath = c.inner.slice(0, c.inner.indexOf('.users') + '.users'.length)
      const [before, after] = [records(at(c.old, usersPath)), records(at(c.now, usersPath))]
      const kept = new Set(after.map((u) => u.tenancyId))
      if (after.length >= before.length || JSON.stringify(before.filter((u) => kept.has(u.tenancyId))) !== JSON.stringify(after)) return false
      const settlement = c.at.startsWith('export/') ? at(c.old, '.json') : c.old
      const heated = new Set(records(at(settlement, '.statements')).filter((st) => records(st.rows).some((r) => r.key === 'heatingSystem' && num(r, 'shareCents') !== 0)).map((st) => st.tenancyId))
      return before.filter((u) => !kept.has(u.tenancyId)).every((u) => !heated.has(u.tenancyId))
    },
    sentence: 'Heizkostenabrechnung: Der Hinweis zu den Angaben nach § 6a HeizkostenV nennt nur noch Mieter, denen Heizkosten abgerechnet werden. Mieter mit Pauschale oder Warmmiete stehen dort nicht mehr; kein Betrag ändert sich (#1286).',
    example: () => branchCase('eigene Heizkostenabrechnung', 4).stock,
    exampleOptions: () => branchCase('eigene Heizkostenabrechnung', 4).options,
  },
  {
    id: 'zwei-tarife-verbrauch',
    issue: 1023,
    kernel: 'kern029',
    kinds: ['verbrauch'],
    path: /^verbrauch\/[^/]+\/[^/.]+\[\d+\]\.tariffs$/,
    // Ein neues Feld an einem Zähler mit zwei Zählwerken: HT und NT. Zusammen sind sie der Verbrauch, den 0.29.0 für
    // diesen Zähler nannte (dort stand nur die Summe, auf zwei Stellen gerundet).
    when: (d, stock, c) => {
      const row = at(c.old, parentOf(c.inner))
      const meter = isRecord(row) ? (stock.meters as unknown as Loose[]).find((m) => m.id === row.meterId) : undefined
      return wasMissing(d) && isRecord(d.now) && isRecord(row) && meter?.twoTariffs === true && typeof row.consumption === 'number'
        && Math.abs(num(d.now, 'high') + num(d.now, 'low') - row.consumption) <= 0.0051
    },
    sentence: 'Verbrauch: Bei einem Stromzähler mit zwei Tarifen nennt die Übersicht jetzt HT und NT einzeln. Verteilt wird wie bisher die Summe (#1023).',
    example: () => distributionCase(1).stock,
    exampleOptions: () => distributionCase(1).options,
  },
  // ---------- Was 0.29.0 nicht kennt: Hinweise, die es dort nicht gab ----------
  // Je Issue ein Eintrag, und nur für genau die Codes: ein Hinweis, den nur der Kern von heute nennt. Ein Hinweis, der
  // wegfällt, oder ein anderer neuer Code ist eine Abweichung.
  {
    id: 'hinweis-heizposition-ohne-anlage',
    issue: 1315,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+heating\.item-without-plant@costItem:[^}]+\}$/,
    // Nur an einer Heizposition ohne Heizanlage, in einem Objekt mit mehr als einer Anlage.
    when: (d, stock, c) => {
      const item = (c.snapshot?.costItems ?? stock.costItems).find((x) => c.inner.endsWith(`@costItem:${x.id}}`))
      const plants = c.snapshot?.heatingPlants ?? stock.heatingPlants ?? []
      return wasMissing(d) && item !== undefined && !item.heatingPlantId && plants.length > 1
    },
    sentence: 'Abrechnung: Heizen in einem Objekt mehrere Heizanlagen, warnt die Abrechnung jetzt bei jeder Heizposition ohne Heizanlage. An der Verteilung ändert sich nichts (#1315).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Heizposition ohne Anlage',
  },
  {
    id: 'hinweis-monatliche-information',
    issue: 1291,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(notices\{\+heating\.monthly-info@[^}]+\}|legalBasis\.values\{\+hkv\.(monthly-info|cut\.information|dhw\.volume-formula)\})$/,
    // Der Hinweis auf die monatliche Verbrauchsinformation und die Rechtswerte, die er nennt; die Rechtswerte nur in einer
    // Abrechnung, in der auch der Hinweis neu ist.
    when: (d, _stock, c) => wasMissing(d) && records(at(c.now, '.notices')).some((n) => n.code === 'heating.monthly-info') && !records(at(c.old, '.notices')).some((n) => n.code === 'heating.monthly-info'),
    sentence: 'Heizkosten bei Pauschale und Warmmiete: Sind Zähler oder Heizkostenverteiler fernablesbar und bekommt niemand im Haus die Heizkosten abgerechnet, steht jetzt der Hinweis auf die monatliche Verbrauchsinformation da. Kein Betrag ändert sich (#1291).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit fernablesbaren Geräten und Pauschale',
  },
  {
    id: 'mietverhaeltnis-ohne-abrechnung',
    issue: 1287,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.(notices\{\+usage\.tenancy-(self-use|outside|conflict)@[^}]+\}|notSettled(\.length|\[\d+\]\..+))$/,
    // Ein Mietverhältnis in einer Wohnung, die als selbstgenutzt oder nicht beteiligt geführt wird, bekam in 0.29.0 ohne
    // ein Wort keine Abrechnung. Jetzt steht es unter den nicht Abgerechneten und im Hinweis. Kein Betrag ändert sich:
    // Wer heute neu unter „nicht abgerechnet“ steht, hat auf keiner Seite eine Abrechnung.
    when: (d, _stock, c) => {
      const settled = (side: unknown): Set<unknown> => new Set(records(at(side, '.statements')).map((st) => st.tenancyId))
      const [was, is] = [records(at(c.old, '.notSettled')), records(at(c.now, '.notSettled'))]
      const fresh = is.filter((x) => !was.some((y) => y.tenancyId === x.tenancyId))
      if (was.some((x) => !is.some((y) => y.tenancyId === x.tenancyId)) || fresh.some((x) => settled(c.old).has(x.tenancyId) || settled(c.now).has(x.tenancyId))) return false
      return c.inner.includes('.notices{') ? wasMissing(d) : fresh.length > 0 && fresh.every((x) => isRecord(x.usageConflict))
    },
    sentence: 'Abrechnung: Zieht jemand in eine Wohnung ein, die als selbstgenutzt oder nicht beteiligt geführt wird, sagt die Abrechnung jetzt, dass für das Mietverhältnis keine Abrechnung entsteht und wie Sie die Nutzung umstellen. Bisher fehlte der Mieter ohne ein Wort; kein Betrag ändert sich (#1287).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Mieter in selbstgenutzter Wohnung',
  },
  {
    id: 'hinweis-datum-im-bestand',
    issue: 1363,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+stock\.day-(dropped|read)@[^}]+\}$/,
    // Nur wo der Schnappschuss selbst sagt, dass beim Lesen ein Datum aufgefallen ist (`dayNotes`, seit #1363; 0.29.0
    // liest das Feld nicht).
    when: (d, stock, c) => {
      const notes: unknown = Reflect.get(c.snapshot ?? stock, 'dayNotes')
      return wasMissing(d) && Array.isArray(notes) && notes.length > 0
    },
    sentence: 'Abrechnung: Steht im Bestand ein Datum, das es nicht gibt, sagt die Abrechnung das jetzt und nennt die Stelle (#1363).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit krummem Datum',
  },
  {
    id: 'hinweis-tarife-gemischt',
    issue: 1023,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/(anlage:[^/]+\/)?[^/.]+\.notices\{\+meter\.tariffs-mixed@meter:[^}]+\}$/,
    // Nur an einem Zähler, dessen Ablesungen zum Teil einen Stand NT tragen und zum Teil nicht (0.29.0 liest das Feld nicht).
    when: (d, stock, c) => {
      const readings = ((c.snapshot?.readings ?? stock.readings) as unknown as Loose[]).filter((r) => c.inner.endsWith(`@meter:${String(r.meterId)}}`))
      return wasMissing(d) && readings.some((r) => typeof r.lowValue === 'number') && readings.some((r) => typeof r.lowValue !== 'number')
    },
    sentence: 'Abrechnung: Steht bei einem Stromzähler mit zwei Tarifen der Stand NT erst ab einer späteren Ablesung, sagt die Abrechnung das jetzt. Verteilt wird wie bisher die Summe (#1023).',
    example: () => EMPTY_NOTICE_STOCK,
    exampleCall: 'computeSettlement mit Zähler, dessen Stand NT erst später beginnt',
  },
  // ---------- Personenschlüssel: Tage ohne Personen (#1421), Zimmer ohne Personenzahl (#1416) ----------
  {
    id: 'personen-tage-ohne-einheit',
    issue: 1421,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'rohwerte', 'probelauf', 'steuer'],
    path: new RegExp(`${DISTRIBUTION_PATH('').source.slice(0, -1)}|^(abrechnung|export)/[^/]+/(anlage:[^/]+/)?[^/.]+(\\.json)?\\.landlord\\.rows\\.length$|^abrechnung/[^/]+/(anlage:[^/]+/)?[^/.]+\\.notices\\{\\+persons\\.gap@costItem:[^}]+\\}$|^probelauf/[^/]+/[^/.]+\\.(claimsCents|tenants\\[\\d+\\]\\.balanceCents)$|^steuer/[^/]+/\\d{4}\\.(cheapRent\\.units\\[\\d+\\]\\.(gratuitousCents|paidFactor|tenancies\\[\\d+\\]\\.(chargesCents|entgeltCents|quotePercent|verdict))|expenses\\.((items|groups)\\[\\d+\\]\\.(categories\\[\\d+\\]\\.)?)?(deductibleCents|gratuitousCents|privateCents)|expenses\\.items\\[\\d+\\]\\.(steps\\.length|deductiblePercent|settlementPrivateCents)|selfUsedShareCents|surplus(Paid|Received|Soll)Cents)$`),
    // Nur wo eine Position nach Personen an mindestens einem Tag des Zeitraums niemanden hat, der Personen trägt
    // (`ISSUE_ITEMS[1421]`, Tag für Tag gezählt), und nur in ihrer Richtung: Die Mieter tragen weniger, Leerstand und
    // Eigenanteil beim Vermieter zusammen mehr. Jede geänderte Position der Abrechnung liegt in dieser Lage, und der unabhängige Rechner
    // bestätigt ihre Verteilung von heute (`personGapOnly`). Was daraus folgt:
    //   - die Zeilen der Position bei Mietern, Vermieter und in den Rohwerten, und die Summen darüber (`distributionChange`);
    //   - beim Vermieter eine Zeile mehr, wenn die Position dort bisher nichts hatte; jede Zeile einer anderen Position
    //     steht unverändert da;
    //   - der Hinweis `persons.gap` an einer solchen Position kommt dazu;
    //   - im Probelauf Salden und Forderungen, höchstens um die Cent, die an diesen Positionen bei den Mietern anders sind;
    //   - in der Anlage V, was aus dem kleineren Anteil des Mieters und einem anderen Eigenanteil folgt: Privat, abziehbar und
    //     gekürzt ergeben überall denselben Betrag, der private Teil ändert sich nur an den geänderten Positionen und genau um
    //     die Cent ihres Eigenanteils in der Abrechnung, die Quote stimmt nach ihrer Definition, und der Überschuss ändert
    //     sich genau um das anders Abziehbare.
    when: (d, stock, c) => {
      const list = personGapOnly(stock, c)
      if (list === null) return false
      const numbers = typeof d.old === 'number' && typeof d.now === 'number'
      const delta = numbers ? (d.now as number) - (d.old as number) : 0
      if (c.at.startsWith('steuer/')) {
        // Der Eigenanteil je geänderter Position, heute gegen 0.29.0, aus den Rohwerten der Abrechnungen des Jahres.
        const selfOf = (t: Trace | undefined): number => (t?.lines ?? []).filter((l) => l.recipient === 'selfUse').reduce((a, l) => a + l.cents, 0)
        const privateShift = new Map<string, number>()
        for (const v of list) for (const [id, x] of v.changed) privateShift.set(id, (privateShift.get(id) ?? 0) + selfOf(x.now) - selfOf(x.old))
        // Die Umlagen der Quote sind der Anteil des Mieters an den Positionen: Sie ändern sich hier um mehr als sonst
        // (`SHIFT_LIMIT`), aber höchstens um die Beträge der geänderten Positionen.
        const most = sum(list.flatMap((v) => [...v.changed.values()].map((x) => Math.abs(x.item.amountCents)))) + 2
        if (!isRecord(c.now) || !taxSumsHoldWithPrivate(c.old, c.now, privateShift)) return false
        if (isRecord(c.now.cheapRent) && !cheapRentHolds(c.old, c.now, (before, after) => Math.abs(after - before) <= most, true)) return false
        if (c.inner === '.selfUsedShareCents') { const most = sum([...privateShift.values()]); return numbers && delta * most > 0 }
        if (!/\.surplus\w+Cents$/.test(c.inner)) return true
        return numbers && delta === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents')
      }
      if (c.at.startsWith('probelauf/')) return numbers && Math.abs((d.now as number) - (d.old as number)) <= personGapShift(list)
      const [v] = list
      if (v === undefined) return false
      const notice = /^\.notices\{\+persons\.gap@costItem:([^}]+)\}$/.exec(c.inner)
      if (notice) return d.old === undefined && v.changed.has(notice[1] ?? '')
      if (/\.landlord\.rows(\.length|\[\d+\]\.)/.test(c.inner)) {
        // Eine neue Zeile verschiebt die folgenden: verglichen wird je Position, nicht je Platz. Die Zeilen der geänderten
        // Positionen prüft `distributionChange` gegen die Rohwerte (hier über die Summe des Vermieters gefragt).
        const rowsOf = (side: unknown): Loose[] => records(at(c.at.startsWith('export/') ? at(side, '.json') : side, '.landlord.rows'))
        const [before, after] = [rowsOf(c.old), rowsOf(c.now)]
        const same = (id: unknown): boolean => JSON.stringify(before.find((r) => r.costItemId === id)) === JSON.stringify(after.find((r) => r.costItemId === id))
        const ids = [...new Set([...before, ...after].map((r) => r.costItemId))]
        return ids.every((id) => v.changed.has(String(id)) || same(id)) && before.every((r) => after.some((x) => x.costItemId === r.costItemId))
          && distributionChange(1421, stock, { ...c, inner: `${c.at.startsWith('export/') ? '.json' : ''}.landlord.totalCents` })
      }
      return distributionChange(1421, stock, c)
    },
    sentence: 'Kosten nach Personen: Gehörte an einzelnen Tagen des Zeitraums keine Wohnung zur Abrechnung, für die Personen zählen (etwa weil die einzige Wohnung der Position ab einem Tag außerhalb der Abrechnungseinheit war), trugen die Mieter in Version 0.29.0 auch die Kosten dieser Tage. Jetzt bleibt deren Teil bei Ihnen, wie bei der Verteilung nach Wohnfläche; die Anteile der Mieter sind dadurch niedriger. Dasselbe gilt für Tage, an denen der einzige Mieter mit 0 Personen eingetragen war. Stand an solchen Tagen nur Ihre selbst genutzte Wohnung ohne eingetragene Personenzahl in der Abrechnung, ist der Teil jetzt Ihr Eigenanteil und in der Anlage V privat (#1421). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 1).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 1).options,
  },
  {
    id: 'hinweis-zimmer-ohne-personenzahl',
    issue: 1416,
    kernel: 'kern029',
    kinds: ['abrechnung'],
    path: /^abrechnung\/[^/]+\/[^/.]+\.notices\{\+basis\.self-no-persons@unit:[^}]+\}$/,
    // Nur der Hinweis, an einem selbst genutzten Zimmer ohne Personenzahl (auch mit ausdrücklicher 0) in einem Bestand, in dem
    // eine Position nach Verbrauch den Zähler der Wohnung nach Personen auf die Zimmer teilt. Kein Betrag hängt daran.
    when: (d, stock, c) => {
      const id = /@unit:([^}]+)\}$/.exec(c.inner)?.[1]
      const room = listOf(stock, 'units').find((u) => u.id === id)
      return d.old === undefined && room !== undefined && typeof room.parentUnitId === 'string' && !(Number(room.selfPersons) > 0)
        && listOf(stock, 'costItems').some((x) => x.key === 'meter' && x.roomSplit === 'persons')
    },
    sentence: 'Zähler nach Personen auf Zimmer geteilt: Fehlt beim selbst genutzten Zimmer die Personenzahl, sagt die Abrechnung das jetzt. Verteilt wird wie bisher; die Mieter der übrigen Zimmer tragen den Verbrauch dieses Zimmers mit, bis Sie die Personenzahl eintragen (#1416).',
    example: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 10).stock,
    exampleOptions: () => branchCase('Personenschlüssel mit Tagen ohne Einheit und Zimmer ohne Personenzahl', 10).options,
  },
  // ---------- Hauptzähler mit überschneidenden Mietverhältnissen ----------
  {
    id: 'zaehler-lueckenlos-bei-ueberschneidung',
    issue: 1408,
    kernel: 'kern029',
    kinds: ['abrechnung', 'export', 'probelauf', 'rohwerte', 'steuer'],
    path: /^(abrechnung|export|probelauf|rohwerte|steuer)\/[^/]+\/[^/.[{]+(\.json)?(\[\d+\]\.lines\[\d+\]\.(cents|exact)|\.notices\{[-+]meter\.unit-partial@[^}]+\}|\.selfUsedShareCents|\.landlord\.(totalCents|rows\[\d+\]\.(shareCents|landlordParts(\.length|\[\d+\]\.(cents|reason))))|\.statements\[\d+\]\.(balanceCents|totalShareCents|rows\[\d+\]\.(shareCents|steps\[\d+\]\.term)|charge\.(costsCents|exemptCents|balance\.(grossCents|netCents)))|\.claimsCents|\.tenants\[\d+\]\.balanceCents|\.expenses\.((items|groups)\[\d+\]\.(categories\[\d+\]\.)?)?(deductibleCents|privateCents|deductiblePercent)|\.surplus(Paid|Received|Soll)Cents)$/,
    // Nur an einem Bestand mit Hauptzähler und einer Position nach Verbrauch, in dem sich im Zeitraum der Ausgabe zwei
    // Mietverhältnisse einer Wohnung überschneiden oder eine Wohnung mit Mietverhältnis im Lauf des Zeitraums ihre Nutzung wechselt
    // (`occupiedDaysCase`). **Jede Lage deckt nur ihre Richtung:** Bei der Überschneidung entfällt der Hinweis, und der Eigenanteil
    // steigt; beim Nutzungswechsel kommt der Hinweis dazu, und der Eigenanteil sinkt; nur wo beides im Zeitraum liegt, beides. Ein
    // Fehler, der bei einem Nutzungswechsel den Eigenanteil erhöht, bleibt so unerklärt. Und nur, was daraus folgt:
    //   - der Hinweis `meter.unit-partial` entfällt (Überschneidung) oder kommt dazu (Nutzungswechsel);
    //   - beim Vermieter wechselt der Grund einer Position nach Verbrauch (Rest des Hauptzählers, Eigenanteil, Leerstand), die
    //     Summe seiner Gründe bleibt bis auf einen Cent, der Eigenanteil darin geht in die Richtung der Lage;
    //   - die Rohwerte ändern sich nur in Zeilen des Vermieters, die eines Mieters höchstens um den Rest-Cent;
    //   - Anteile, Summen und Salden der Mieter weichen höchstens um einen Cent ab;
    //   - in der Anlage V wandert nur zwischen abziehbar und privat (ihre Summe bleibt je Position, Kostenart, Gruppe und im
    //     Ganzen), und der Überschuss ändert sich genau um das, was anders abziehbar ist.
    when: (d, stock, c) => {
      const lage = occupiedDaysCase(stock, c)
      if (lage === null) return false
      const numbers = typeof d.old === 'number' && typeof d.now === 'number'
      const delta = numbers ? (d.now as number) - (d.old as number) : 0
      const cent = numbers && Math.abs((d.now as number) - (d.old as number)) <= 1
      const meterItem = (id: unknown): boolean => (stock.costItems as { id: string; key?: string }[]).some((x) => x.id === id && x.key === 'meter')
      if (c.inner.includes('.notices{')) {
        // Der Hinweis hängt an der ersten Wohnung seiner Liste: Kommt eine davor dazu oder fällt sie weg, erscheint er als
        // „entfallen“ und „neu“ zugleich. Das ist derselbe Hinweis mit längerer oder kürzerer Liste.
        const has = (side: unknown): boolean => records(isRecord(side) ? side.notices : []).some((n) => n.code === 'meter.unit-partial')
        return c.inner.includes('.notices{-') ? d.now === undefined && (lage.overlap || has(c.now)) : d.old === undefined && (lage.change || has(c.old))
      }
      if (c.at.startsWith('steuer/')) {
        if (c.inner === '.selfUsedShareCents') return numbers && directionFits(lage, delta)
        // Mehr Überschuss heißt weniger abziehbar, also mehr privat.
        if (/\.surplus\w+Cents$/.test(c.inner)) return numbers && delta === num(at(c.old, '.expenses'), 'deductibleCents') - num(at(c.now, '.expenses'), 'deductibleCents') && directionFits(lage, delta)
        const [before, after] = [at(c.old, parentOf(c.inner)), at(c.now, parentOf(c.inner))]
        const both = (x: unknown): number => num(x, 'deductibleCents') + num(x, 'privateCents')
        return both(before) === both(after) && directionFits(lage, num(after, 'privateCents') - num(before, 'privateCents'))
      }
      if (c.at.startsWith('rohwerte/')) {
        const trace = at(c.now, c.inner.slice(0, c.inner.indexOf('.lines')))
        const line = at(c.now, parentOf(c.inner))
        return isRecord(trace) && meterItem(trace.costItemId) && isRecord(line) && (line.landlord === true || (c.inner.endsWith('.cents') && cent))
      }
      if (c.inner.endsWith('.selfUsedShareCents')) return numbers && directionFits(lage, delta)
      if (c.inner.includes('.landlordParts')) {
        const rowPath = c.inner.slice(0, c.inner.indexOf('.landlordParts'))
        const [before, after] = [at(c.old, rowPath), at(c.now, rowPath)]
        const total = (row: unknown): number => sum(records(isRecord(row) ? row.landlordParts : []).map((x) => num(x, 'cents')))
        const self = (row: unknown): number => sum(records(isRecord(row) ? row.landlordParts : []).filter((x) => x.reason === 'selfUse').map((x) => num(x, 'cents')))
        return isRecord(before) && isRecord(after) && before.costItemId === after.costItemId && meterItem(after.costItemId) && Math.abs(total(before) - total(after)) <= 1
          // Ein Cent mehr oder weniger im Eigenanteil ist die Rundung, keine Richtung.
          && (Math.abs(self(after) - self(before)) <= 1 || directionFits(lage, self(after) - self(before)))
      }
      if (c.inner.endsWith('.term')) { const row = at(c.now, c.inner.slice(0, c.inner.indexOf('.steps'))); return isRecord(row) && meterItem(row.costItemId) }
      return cent
    },
    sentence: 'Kosten nach Verbrauch hinter einem Hauptzähler: Überschnitten sich zwei Mietverhältnisse einer Wohnung, hielt Version 0.29.0 ihren Zähler für lückenhaft und ließ den Rest des Hauptzählers als abziehbaren Anteil beim Vermieter. Jetzt zählt jeder Tag je Wohnung einmal: Der Rest ist Eigenanteil der selbstgenutzten Wohnung ohne Zähler, der private Anteil in der Anlage V steigt, und der Anteil eines Mieters an der Position kann sich um einen Cent verschieben. Umgekehrt bei einer Wohnung, deren Nutzung im Lauf des Zeitraums wechselte (zeitweise außerhalb der Abrechnungseinheit oder selbstgenutzt), während dort ein Mieter wohnte: Version 0.29.0 verlangte vom Zähler nur die Tage, für die der Mieter Kosten trägt. Jetzt muss er die ganze bewohnte Zeit decken; fehlt ein Teil, erscheint der Hinweis dazu, der Rest bleibt als abziehbarer Anteil beim Vermieter, und der private Anteil in der Anlage V sinkt (#1408). Bitte sehen Sie Abrechnung und Anlage V dieses Zeitraums neu an.',
    example: () => branchCase('Hauptzähler mit überschneidenden Mietverhältnissen', 1).stock,
    exampleOptions: () => branchCase('Hauptzähler mit überschneidenden Mietverhältnissen', 1).options,
  },
  // ---------- Zwei Zählerwechsel am selben Tag ----------
  {
    id: 'zaehlerwechsel-selber-tag',
    issue: 1361,
    kernel: 'kern029',
    kinds: ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'steuer', 'nachberechnung', 'abschluss-leser'],
    path: /^(abrechnung|rohwerte|export|rechnung|probelauf|verbrauch|verbrauch-wohnung|co2-blatt|steuer|nachberechnung|abschluss-leser)\/.+$/,
    // Nur an einem Bestand, in dem ein Zähler an einem Tag mehrfach gewechselt wurde und die gespeicherte Reihenfolge der
    // Wechsel einen Rücksprung ergibt, den genau eine andere behebt (der Fall, den 0.29.0 falsch las). Derselbe Bestand
    // richtig eingetragen und der Wiedereinbau des alten Geräts laufen eigens gegen 0.29.0 und brauchen keinen Eintrag
    // (kernelStocks.ts, `sameDayOrderedCase`, `sameDayBackCase`).
    // Gedeckt ist eine Abweichung nur, wenn der Kern von heute dort **dasselbe ausgibt wie an demselben Bestand mit den
    // Wechseln in der wirklichen Reihenfolge** (`reference`): jede Zahl, jede Kennung, jeder Hinweis.
    when: (_d, stock, c) => {
      if (c.reference === undefined || orderedOf(stock) === undefined || !swapsOutOfOrder(stock)) return false
      const key = typeof c.now === 'object' && c.now !== null ? c.now : null
      const cached = key === null ? undefined : sameAsReference.get(key)
      if (cached !== undefined && cached.reference === c.reference) return cached.same
      const same = c.at in c.reference && differencesOf(c.reference[c.at], c.now, { limit: 1 }).length === 0
      if (key !== null) sameAsReference.set(key, { reference: c.reference, same })
      return same
    },
    sentence: 'Verbrauch: Wurde ein Zähler an einem Tag zweimal gewechselt und der zweite Wechsel zuerst eingetragen, rechnete Version 0.29.0 einen negativen Verbrauch und ließ eine weitere Menge unverteilt. Jetzt gilt in diesem Fall die Reihenfolge, in der kein Stand zurückspringt; Verbrauch und Anteile in offenen Abrechnungen ändern sich entsprechend (#1361).',
    example: () => sameDaySwapCase(1).stock,
    exampleOptions: () => sameDaySwapCase(1).options,
  },
  // ---------- Krumm gespeicherte Tage und Monate ----------
  {
    id: 'krumme-daten',
    issue: 1363,
    kernel: 'kern029',
    kinds: ['abrechnung', 'rohwerte', 'export', 'rechnung', 'probelauf', 'verbrauch', 'verbrauch-wohnung', 'co2-blatt', 'mietkonto', 'auszug', 'steuer', 'offene-posten', 'nachberechnung', 'abschluss-leser'],
    path: /^(abrechnung|rohwerte|export|rechnung|probelauf|verbrauch|verbrauch-wohnung|co2-blatt|mietkonto|auszug|steuer|offene-posten|nachberechnung|abschluss-leser)\/.+$/,
    // Steht im Bestand ein Tag oder Monat in einer Schreibweise, die 0.29.0 nicht las (2025-7-1, 01.07.2025, ein 30.02.,
    // der Monat 2025-7, ein leerer Auszug), rechnete 0.29.0 falsch oder brach ab; was es dort ausgab, ist kein Maß.
    // Gedeckt ist eine Abweichung in einer Ausgabe deshalb nur, wenn der Kern von heute dort **dasselbe ausgibt wie am
    // von Hand richtig geschriebenen Bestand** (`reference`): jede Zahl und jede Kennung, nur die Hinweise auf die
    // krummen Werte kommen dazu. Der Eintrag steht am Ende der Liste; was ein anderer Eintrag erklärt, erklärt der.
    when: (_d, stock, c) => {
      if (c.reference === undefined || straightOf(stock) === undefined) return false
      // Gemerkt je Ausgabe von heute (derselbe Gegenstand wird für jede seiner Abweichungen gefragt).
      const key = typeof c.now === 'object' && c.now !== null ? c.now : null
      const cached = key === null ? undefined : sameAsReference.get(key)
      if (cached !== undefined && cached.reference === c.reference) return cached.same
      const same = c.at in c.reference && differencesOf(c.reference[c.at], c.now, { numbersOnly: true, limit: 2000 }).every((x) => /\.notices\{\+stock\.day-(read|dropped|ignored)[^}]*\}$/.test(x.path))
      if (key !== null) sameAsReference.set(key, { reference: c.reference, same })
      return same
    },
    sentence: 'In Ihrem Bestand steht ein Datum oder ein Monat in einer Schreibweise, die Version 0.29.0 nicht gelesen hat (etwa 2025-7 statt 2025-07, oder ein 30.02.). Damit rechnete 0.29.0 falsch oder gar nicht: Eine Vorauszahlung ab „2025-7“ zählte still nicht mit. Mietfuchs liest den Wert jetzt und nennt ihn in der Abrechnung; die Beträge sind dieselben, als stünde das Datum richtig geschrieben da (#1363, #1374). Bitte berichtigen Sie die genannten Stellen.',
    example: () => crookedCase(2).stock,
    exampleOptions: () => crookedCase(2).options,
  },
]
