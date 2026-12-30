// Unabhängiger Rechner für die Anlage V: der private Teil einer Position und der Anteil jeder verbilligten Wohnung, Tag für Tag (#1338).
//
// Er baut nur auf dayByDay.ts auf und teilt mit dem Kern keine Zeile. Die Regeln stehen in docs/entwicklung/steuer.md, „Verbilligte
// Vermietung“: Jeder Tag der Besitzzeit wiegt gleich viel (nach Verbrauch zählt die ganze Zeit zusammen). An Tagen mit einer Einheit außerhalb gehen
// deren Teil nach Fläche (oder vereinbartem Anteil) vorweg, den Rest teilen die übrigen, auch die eigene Wohnung (#1529), im Verhältnis der Abrechnung;
// fehlt ein vereinbarter Anteil, geht der ganze Tag nach Fläche. Was Anteile, Beträge
// oder Zähler niemandem zuordnen, gehört nach Fläche an jeden Tag jeder Wohnung (#1509), ebenso ein Tag, an dem niemand Personen hat (#1508). Ein Einzelbetrag gilt
// für die vermieteten Tage seines Mietverhältnisses; was alle offen lassen, geht nach Fläche an jeden Tag jeder Wohnung ohne Betrag.
//
// **Was er nicht kann** (`null`; dort bindet der Vergleich nur, was sich ohne ihn sagen lässt): Zimmer, Vorwegabzug für Gewerbe, ein Rest des
// Hauptzählers mit eigenem Schlüssel, Einzelbeträge bei Heizkosten und Eigenbeträge im Jahr von Kauf oder Verkauf, Geräte, die im Jahr wechseln oder überall fehlen, unvollständige Miteigentumsanteile, Betriebsstrom, Heizkosten nach Anlage oder Gradtagen,
// überschneidende Mietverhältnisse nach Personen, Verbrauch oder Einzelbeträgen, Zeiträume, die nicht das Kalenderjahr sind, und Kosten nach dem Verkauf, dazu rückwärts laufende Zähler, Lücken in den Ablesungen
// und eine eigene Wohnung ohne Zähler neben dem Hauptzähler.
import type { Snapshot, SnapshotCostItem } from '../src/snapshot.ts'
import { consumptionByDay, dayByDay, eachDay, holdersOn, personsOn, tenanciesOn, usageOn, byDegreeDays, type Usage } from './dayByDay.ts'

export type TaxShares = { privateShare: number; shares: Map<string, number> }
const KEYS: readonly string[] = ['area', 'units', 'persons', 'custom', 'direct', 'meter', 'amounts', 'devices', 'external']
const total = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)

// Alles als Bruchteil der Position. `cheap`: die Mietverhältnisse, deren Wohnung gekürzt wird.
export function taxByDay(snapshot: Snapshot, item: SnapshotCostItem, cheap: ReadonlySet<string>, owned: { from: string; to: string } = snapshot.period): TaxShares | null {
  const { units, tenancies, period } = snapshot
  const allocable = item.category !== 'Nicht umlagefähig'
  if (!KEYS.includes(item.key) || units.some((u) => u.parentUnitId || (item.key !== 'amounts' && !(u.areaM2 > 0))) || item.commercialShare || item.operatingPower || item.roomSplit || byDegreeDays(snapshot, item)) return null
  if (!period.from.endsWith('-01-01') || !period.to.endsWith('-12-31') || (item.meterRest && item.meterRest.key !== 'landlord')) return null
  if (item.serviceFrom || item.serviceTo || units.some((u) => u.kind && u.kind !== 'wohnung')) return null
  // Geräte und Miteigentumsanteile nur, wo sie das ganze Jahr dieselben sind; sie wiegen dann wie die Fläche oder die Einheiten.
  const devices = (item.key === 'devices' ? snapshot.equipment ?? [] : []).filter((e) => e.kind === item.deviceKind && e.ownership !== 'tenant')
  if (devices.some((e) => !e.installedOn || e.installedOn >= period.from.slice(0, 4) || e.removedOn)) return null
  const heavy = (u: (typeof units)[number]): number => (item.key === 'devices' ? total(devices.filter((e) => e.unitId === u.id).map((e) => e.quantity ?? 0)) : u.mea ?? 0)
  if (item.key === 'devices' && !units.some((u) => heavy(u) > 0)) return null
  if (item.key === 'external' && (item.externalBasis?.measure !== 'mea' || units.some((u) => !(heavy(u) > 0)))) return null
  const days = eachDay(period.from, period.to)
  const use = units.map((u) => days.map((d): Usage => usageOn(u, d)))
  const held = units.map((u) => days.map((d) => tenanciesOn(snapshot, u.id, d)))
  // Zwei Mietverhältnisse am selben Tag: Nach Fläche, Einheiten und Anteil zählt die Wohnung einmal, für das früher begonnene (#1514).
  if (!['area', 'units', 'custom', 'devices', 'external'].includes(item.key) && held.some((list) => list.some((x) => x.length > 1))) return null
  for (const list of held) for (const x of list) x.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  const inside = days.map((d) => owned.from <= d && d <= owned.to)
  const length = inside.filter(Boolean).length
  if (length === 0) return null
  const only = item.key === 'custom' || item.key === 'direct' ? null : item.participantUnitIds ?? null
  const takes = units.map((u) => only === null || only.includes(u.id))

  // Der Teil einer Wohnung nach Fläche: über alle Einheiten der Position, bei Direktzuordnung die eine Wohnung
  const area = total(units.map((u, i) => (takes[i] ? u.areaM2 : 0)))
  const byArea = units.map((u, i) => (item.key === 'direct' ? (u.id === item.directUnitId ? 1 : 0) : takes[i] && area > 0 ? u.areaM2 / area : 0))
  const agreed = units.map((u) => (item.key === 'custom' ? Math.max(0, item.customShares?.[u.id] ?? 0) : 0))
  const share = (list: readonly number[], test: (i: number, d: number) => boolean): number => total(list.map((x, i) => (x * days.filter((_, d) => inside[d] && test(i, d)).length) / length))
  const shares = new Map([...cheap].map((id) => [id, 0]))
  const holder = (i: number, d: number): string | undefined => held[i]?.[d]?.[0]?.id
  // Ein Maßstab für alle Einheiten (#1497): die Anteile, wenn jede einen hat, auch 0 %, oder sie 100 % ergeben, sonst die Fläche
  const allAgreed = allocable && total(agreed) > 0 && !(total(agreed.filter((_, i) => use[i]?.some((x) => x !== 'ausgenommen'))) > 100.0001) && (total(agreed) > 99.9999 || units.every((u) => Object.hasOwn(item.customShares ?? {}, u.id)))
  const portion = allAgreed ? agreed.map((x) => x / Math.max(100, total(agreed))) : byArea
  const areaOnly = (): TaxShares => {
    const loose = Math.max(0, 1 - total(portion))
    const all = portion.map((x, i) => x + (allAgreed ? loose * (byArea[i] ?? 0) : 0))
    for (const id of cheap) shares.set(id, share(all, (i, d) => holder(i, d) === id && use[i]?.[d] !== 'eigen'))
    return { privateShare: share(all, (i, d) => use[i]?.[d] === 'eigen'), shares }
  }
  if (!allocable) return areaOnly()
  // Über 100 % für die Wohnungen der Abrechnung verteilt sie nichts: Fläche
  if (total(agreed.filter((_, i) => use[i]?.some((x) => x !== 'ausgenommen'))) > 100.0001) return areaOnly()

  if (item.key === 'amounts') return byAmounts()
  // Einzelbeträge: `paid` je Mietverhältnis mit einem vermieteten Tag, der Rest an die offenen Tage
  function byAmounts(): TaxShares | null {
    const amount = item.amountCents
    const [given, selfGiven] = [item.tenancyAmounts ?? {}, item.selfAmounts ?? {}]
    if (amount <= 0 || item.category === 'Heizung und Warmwasser' || [...Object.values(given), ...Object.values(selfGiven)].some((x) => x < 0)) return null
    const selfPaid = total(units.map((u, i) => (takes[i] && use[i]?.includes('eigen') ? selfGiven[u.id] ?? 0 : 0)))
    if (total(Object.values(given)) + selfPaid > amount) return area > 0 ? areaOnly() : null
    const paid = new Map<string, { cents: number; part: number; billed: boolean }>()
    const unbooked = { cents: 0, within: 0 }
    for (const [i, u] of units.entries()) for (const t of tenancies.filter((x) => x.unitId === u.id && takes[i] && Object.hasOwn(given, x.id))) {
      const rented = days.map((_, k) => k).filter((k) => holder(i, k) === t.id && use[i]?.[k] === 'vermietet')
      if (rented.length === 0) {
        // Nicht gebucht: Der Betrag steht im offenen Rest, in der Besitzzeit mit dem Teil seiner Tage außerhalb (sonst der in der Eigennutzung), der in ihr liegt (#1501).
        const held = days.map((_, k) => k).filter((k) => holder(i, k) === t.id)
        const away = held.some((k) => use[i]?.[k] === 'ausgenommen') ? held.filter((k) => use[i]?.[k] === 'ausgenommen') : held
        if (away.length > 0) { unbooked.cents += given[t.id] ?? 0; unbooked.within += ((given[t.id] ?? 0) * away.filter((k) => inside[k]).length) / away.length }
        continue
      }
      const bills = new Set(rented.map((k) => { const d = days[k]; return d !== undefined && holdersOn(snapshot, item, u, d).some((h) => h.tenancy !== null && h.recipient === t.id) }))
      if (bills.size > 1) return null
      // Der Betrag gilt für alle Tage des Mietverhältnisses außer denen der Eigennutzung, auch für die außerhalb.
      const lived = days.map((_, k) => k).filter((k) => holder(i, k) === t.id && use[i]?.[k] !== 'eigen')
      paid.set(t.id, { cents: given[t.id] ?? 0, part: lived.filter((k) => inside[k]).length / lived.length, billed: bills.has(true) })
    }
    const list = [...paid.values()]
    const [billed, within] = [list.filter((x) => x.billed), total(list.map((x) => x.cents * x.part))]
    // Der Rest folgt den Mietern, die ihren Betrag zahlen; gibt es keinen, den Tagen.
    const base = total(billed.map((x) => x.cents))
    const loose = (amount - total(list.map((x) => x.cents)) - selfPaid - unbooked.cents) * (base > 0 ? total(billed.map((x) => x.cents * x.part)) / base : length / days.length) + unbooked.within
    // Der Eigenbetrag bleibt, wie er eingetragen ist; das Übrige teilen die anderen nach ihren Beträgen in der Besitzzeit (#1507).
    const [all, others] = [within + loose, (amount - selfPaid) / amount]
    const open = { own: 0, all: 0, of: new Map<string, number>() }
    const uncovered = (i: number, k: number): boolean => { const id = holder(i, k); return takes[i] === true && inside[k] === true && !(use[i]?.[k] === 'eigen' ? Object.hasOwn(selfGiven, units[i]?.id ?? '') : id !== undefined && paid.has(id)) }
    // Hat jeder Tag einen Betrag, gehört der Rest allen Tagen (#1509).
    const everyDay = !units.some((_, i) => days.some((_day, k) => uncovered(i, k)))
    const isOpen = (i: number, k: number): boolean => (everyDay ? takes[i] === true && inside[k] === true : uncovered(i, k))
    // Hat keine Einheit mit offenen Tagen eine Fläche, zählen sie zu gleichen Teilen (#1502).
    const sized = units.some((_, i) => (byArea[i] ?? 0) > 0 && days.some((_day, k) => isOpen(i, k)))
    for (const i of units.keys()) for (const k of days.keys()) {
      if (!isOpen(i, k)) continue
      const [id, x] = [holder(i, k), sized ? byArea[i] ?? 0 : 1]
      const own = use[i]?.[k] === 'eigen'
      open.all += x
      if (own) open.own += x
      else if (id !== undefined) open.of.set(id, (open.of.get(id) ?? 0) + x)
    }
    const left = open.all === 0 ? 0 : (others * (all > 0 ? loose / all : 1)) / open.all
    for (const id of cheap) { const x = paid.get(id); shares.set(id, (x === undefined || all <= 0 ? 0 : (others * x.cents * x.part) / all) + (open.of.get(id) ?? 0) * left) }
    return { privateShare: selfPaid / amount + open.own * left, shares }
  }

  // Was jeder Tag jeder Einheit wiegt, und der Rest, der zu keiner gehört
  const missing = units.map(() => false)
  const rest = days.map(() => 0)
  let mass: number[][]
  let hasMain = false
  if (item.key === 'meter') {
    const backwards = snapshot.meters.some((m) => { const list = snapshot.readings.filter((r) => r.meterId === m.id).toSorted((a, b) => (a.date < b.date ? -1 : 1)); return list.some((r, i) => i > 0 && r.value < (list[i - 1]?.value ?? 0)) })
    if (backwards) return null
    const flows = units.map((u, i) => {
      const own = takes[i] ? snapshot.meters.filter((m) => m.unitId === u.id && m.type === item.meterType) : []
      const flow = own.map((m) => consumptionByDay(snapshot.readings.filter((r) => r.meterId === m.id)))
      missing[i] = takes[i] === true && flow.every((f) => f.size === 0) && !(u.noConnection ?? []).includes(item.meterType ?? 'kaltwasser')
      return days.map((d) => total(flow.map((f) => f.get(d) ?? 0)))
    })
    const main = only === null ? snapshot.meters.filter((m) => m.unitId === null && m.type === item.meterType) : []
    if (main.length > 1) return null
    const all = main.map((m) => consumptionByDay(snapshot.readings.filter((r) => r.meterId === m.id)))[0]
    hasMain = all !== undefined && all.size > 0
    if (all && all.size > 0) days.forEach((d, k) => { rest[k] = (all.get(d) ?? 0) - total(flows.map((f) => f[k] ?? 0)) })
    if (total(rest) < 0 || total(days.map((_, k) => (inside[k] ? rest[k] ?? 0 : 0))) < 0) return null
    if (total(rest) < 1e-9) rest.fill(0)
    // Der Rest einer eigenen Wohnung ohne Zähler ist Eigenanteil; das rechnet er nicht.
    else if (missing.some((x, i) => x && use[i]?.includes('eigen'))) return null
    // Führt die Abrechnung den Rest nicht (Lücken in den Ablesungen), verteilt sie nur, was die Wohnungszähler messen; das rechnet er nicht.
    if (total(rest) > 0 && !missing.includes(true)) { const bill = dayByDay(snapshot, item); if (bill.kind !== 'shares' || (bill.exact.get('mainMeterRest') ?? 0) === 0) return null }
    if (total(flows.map(total)) + total(rest) <= 0) return areaOnly()
    mass = flows
  } else if (item.key === 'persons') {
    // Leerstand zählt eine Person, in der Zeit außerhalb niemand; der Mieter zählt auch nach einer Zeit außerhalb mit seinen Personen.
    mass = units.map((u, i) => days.map((d, k) => {
      const t = held[i]?.[k]?.[0]
      return !takes[i] || use[i]?.[k] === 'ausgenommen' ? 0 : use[i]?.[k] === 'eigen' ? u.selfPersons ?? 0 : t ? personsOn(t, d) : 1
    }))
    if (units.some((u, i) => u.selfPersons == null && use[i]?.includes('eigen'))) return null
    // Tage, an denen niemand Personen hat, gehen nach Fläche an die Wohnungen (#1502), alle übrigen nach Personentagen. Nur im ganzen Jahr ohne
    // Einheit außerhalb; sonst rechnet er es nicht.
    const carried = days.map((_, k) => total(mass.map((m) => m[k] ?? 0)) > 0)
    if (carried.includes(false)) {
      if (length < days.length || use.some((x) => x.includes('ausgenommen'))) return null
      if (!carried.includes(true)) return areaOnly()
      const perPerson = carried.filter(Boolean).length / days.length / total(mass.map(total))
      let privateShare = 0
      units.forEach((_, i) => days.forEach((_day, k) => {
        const [x, id] = [carried[k] ? (mass[i]?.[k] ?? 0) * perPerson : (byArea[i] ?? 0) / days.length, holder(i, k)]
        if (use[i]?.[k] === 'eigen') privateShare += x
        else if (id !== undefined && cheap.has(id)) shares.set(id, (shares.get(id) ?? 0) + x)
      }))
      return { privateShare, shares }
    }
  } else if (item.key === 'direct') mass = units.map((u) => days.map(() => (u.id === item.directUnitId ? 1 : 0)))
  else if (item.key === 'custom') {
    if (agreed.every((x, i) => x === 0 || use[i]?.every((y) => y === 'ausgenommen'))) return areaOnly()
    mass = agreed.map((x) => days.map(() => x))
    rest.fill(Math.max(0, 100 - total(agreed)))
  } else {
    const weight = units.map((u, i) => (!takes[i] ? 0 : item.key === 'area' ? u.areaM2 : item.key === 'units' ? 1 : heavy(u)))
    mass = units.map(() => days.map(() => 0))
    days.forEach((_, k) => {
      const all = total(weight.map((x, i) => (use[i]?.[k] === 'ausgenommen' ? 0 : x)))
      if (all === 0) rest[k] = 1
      else weight.forEach((x, i) => { const row = mass[i]; if (row && use[i]?.[k] !== 'ausgenommen') row[k] = x / all })
    })
    if (rest.every((x) => x === 1)) return areaOnly()
    // Tage, an denen niemand der Abrechnung ein Gerät hat, rechnet er nicht.
    if (item.key === 'devices' && rest.includes(1)) return null
  }
  const settled = (i: number, k: number): boolean => { const u = units[i], d = days[k]; return u !== undefined && d !== undefined && holdersOn(snapshot, item, u, d).some((h) => h.tenancy !== null) }
  if (item.key === 'persons' && !units.some((_, i) => days.some((_, k) => (mass[i]?.[k] ?? 0) > 0 && (use[i]?.[k] === 'eigen' || settled(i, k))))) return null
  const all = total(days.map((_, k) => (inside[k] ? (rest[k] ?? 0) + total(mass.map((m) => m[k] ?? 0)) : 0)))
  if (all <= 0) return areaOnly()

  const out = (i: number, k: number): boolean => use[i]?.[k] === 'ausgenommen'
  const own = (i: number, k: number): boolean => use[i]?.[k] === 'eigen'
  const spread = item.key !== 'meter' && item.key !== 'direct'
  const window = days.map((_, k) => k).filter((k) => inside[k])
  const outDay = days.map((_, k) => spread && units.some((_, i) => (takes[i] || (agreed[i] ?? 0) > 0) && out(i, k)))

  // Gruppen von Tagen: alle ohne Einheit außerhalb zusammen, sonst jeder Abschnitt mit gleicher Lage für sich. Jede wiegt so viel wie ihre Tage.
  const state = (k: number): string => units.map((_, i) => ((portion[i] ?? 0) > 0 ? use[i]?.[k] : '')).join()
  const groups: number[][] = [window.filter((k) => !outDay[k])]
  let before: number | null = null
  for (const k of window) {
    if (outDay[k]) { if (before === k - 1 && outDay[k - 1] && state(k - 1) === state(k)) groups.at(-1)?.push(k); else groups.push([k]) }
    before = k
  }
  let privateShare = 0
  const give = (i: number, k: number, x: number): void => { const id = holder(i, k); if (id !== undefined && cheap.has(id)) shares.set(id, (shares.get(id) ?? 0) + x) }
  const each = (list: readonly number[], f: (i: number, k: number) => void): void => { for (const k of list) for (const i of units.keys()) f(i, k) }
  for (const [g, list] of groups.entries()) {
    if (list.length === 0) continue
    const byDay = (i: number): number => (portion[i] ?? 0) / length
    const sumOver = (f: (i: number, k: number) => number): number => { let x = 0; each(list, (i, k) => { x += f(i, k) }); return x }
    let left = list.length / length
    if (g > 0 && item.key === 'custom' && !allAgreed) { each(list, (i, k) => { if (own(i, k)) privateShare += byDay(i); else give(i, k, byDay(i)) }); continue }
    if (g > 0) each(list, (i, k) => { if (out(i, k)) { give(i, k, byDay(i)); left -= byDay(i) } })
    const weighs = (i: number, k: number): boolean => g === 0 || !out(i, k)
    const loose = total(list.map((k) => (['area', 'units', 'devices', 'external'].includes(item.key) ? 0 : rest[k] ?? 0)))
    const sum = sumOver((i, k) => (weighs(i, k) ? mass[i]?.[k] ?? 0 : 0)) + loose
    if (sum === 0) {
      // Niemand trägt etwas: nach Fläche
      const present = sumOver((i, k) => (weighs(i, k) ? byDay(i) : 0))
      each(list, (i, k) => { if (!weighs(i, k)) return; const x = present > 0 ? (byDay(i) * left) / present : 0; if (own(i, k)) privateShare += x; else give(i, k, x) })
      continue
    }
    // Ohne Kauf und ohne Zeit außerhalb steht der Eigenanteil in der Abrechnung fest; ein Mieter nach ihrem Abschnitt zählt dort als eine Person.
    const fixed = item.key === 'persons' && length === days.length && groups.length === 1
    const billed = (i: number, k: number): number => (fixed && !own(i, k) && !settled(i, k) && holder(i, k) !== undefined ? 1 : mass[i]?.[k] ?? 0)
    const self = (left * sumOver((i, k) => (weighs(i, k) && own(i, k) ? mass[i]?.[k] ?? 0 : 0))) / (sumOver((i, k) => (weighs(i, k) ? billed(i, k) : 0)) + loose)
    privateShare += self
    left -= self
    // Hinter einem Hauptzähler zählen nur bewohnte Tage: Eine leere Wohnung verbraucht kaum etwas (#1509).
    const lacks = (i: number, k: number): boolean => missing[i] === true && !own(i, k) && (!hasMain || holder(i, k) !== undefined)
    const nominal = sumOver((i, k) => (lacks(i, k) ? byDay(i) : 0))
    const others = sumOver((i, k) => (weighs(i, k) && !own(i, k) ? mass[i]?.[k] ?? 0 : 0))
    // Wem der Zähler fehlt, bekommt den Rest des Hauptzählers, ohne Hauptzähler seinen Teil nach Fläche.
    const needed = nominal === 0 ? 0 : others + loose === 0 ? 0 : hasMain ? (left * loose) / (others + loose) : others === 0 ? left : Math.min(left, nominal)
    // Der Teil, der zu keiner Wohnung gehört: nach Fläche an alle Tage dieser Gruppe; neben einer Einheit außerhalb und ohne vereinbarte Anteile nur an die übrigen.
    const shared = nominal === 0 && loose > 0 && others + loose > 0 ? (left * loose) / (others + loose) : 0
    const joins = (i: number, k: number): boolean => takes[i] === true && (g === 0 || allAgreed || weighs(i, k))
    const areas = shared > 0 ? sumOver((i, k) => (joins(i, k) ? byArea[i] ?? 0 : 0)) : 0
    if (areas > 0) each(list, (i, k) => { if (!joins(i, k)) return; const x = (shared * (byArea[i] ?? 0)) / areas; if (own(i, k)) privateShare += x; else give(i, k, x) })
    left -= shared
    const carried = others
    each(list, (i, k) => {
      if (lacks(i, k)) give(i, k, (byDay(i) / nominal) * needed)
      else if (weighs(i, k) && !own(i, k) && carried > 0) give(i, k, ((mass[i]?.[k] ?? 0) / carried) * (left - needed))
    })
  }
  return { privateShare, shares }
}
