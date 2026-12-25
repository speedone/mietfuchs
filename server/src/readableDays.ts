// Gespeicherte Tage für die Berechnung lesbar machen (#1363). **Die eine Stelle vor dem Schnappschuss**: Was danach rechnet,
// bekommt nur Tage der Form JJJJ-MM-TT. Krumme Werte stammen aus einem bearbeiteten oder alten Bestand; Eingaben lehnen
// sie ab (dayGuard.ts). Gerechnet wurde mit ihnen bisher still falsch: Ein Einzug „2020-1-5“ ließ den Mieter aus der
// Verteilung fallen, eine Ablesung mit Uhrzeit ergab keinen Verbrauch.
//
// - Eindeutig Lesbares (2020-1-5, 05.01.2020, ein Datum mit Uhrzeit) zählt als dieses Datum, ein Tag, den es nicht gibt,
//   als der, auf den er überläuft (30.02. = 02.03., wie shared/time): Hinweis `stock.day-read`.
// - Unlesbares wird nicht geraten, sondern weggelassen: Hinweis `stock.day-dropped`, ein Fehler. Einzige Ausnahme ist der
//   Einzug: Ohne ihn stimmt keine Verteilung und keine Einnahme, das sagt `requireTenancyStarts` mit einem Satz.
// - Ein leerer Auszug heißt offen, ohne Hinweis. Der Einbau eines Geräts darf ein Jahr sein und geht durch `deviceSpan`.
//
// **Ein Bestand ohne krumme Tage kommt als derselbe Gegenstand zurück**, damit alles daran Gemerkte gilt.
import { isCalendarDay } from '../../shared/calendarDay.ts'
import type { NoticeSubject } from '../../shared/types.ts'
import type { SnapshotCostItem, SnapshotHeatingPlant, SnapshotMeter, SnapshotPayment, SnapshotReading, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'

// `read`: womit gerechnet wird; `null` heißt weggelassen, `consequence` sagt dann, was fehlt
export type DayNote = { stored: string; read: string | null; what: string; field: string; page: string; consequence: string; owner: string; subject?: NoticeSubject }
type Days = {
  units: SnapshotUnit[]; tenancies: SnapshotTenancy[]; costItems: SnapshotCostItem[]; meters: SnapshotMeter[]; readings: SnapshotReading[]; payments: SnapshotPayment[]
  heatingPlants?: SnapshotHeatingPlant[]
}

export function readDay(stored: unknown): string | null {
  if (typeof stored !== 'string') return null
  const text: string = stored.trim()
  if (isCalendarDay(stored)) return stored
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]\d.*)?$/.exec(text)
  if (iso) {
    const at = new Date(0)
    at.setUTCFullYear(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    const day = at.toISOString().slice(0, 10)
    return isCalendarDay(day) ? day : null
  }
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text)
  const day = german ? `${german[3]}-${(german[2] ?? '').padStart(2, '0')}-${(german[1] ?? '').padStart(2, '0')}` : null
  return isCalendarDay(day) ? day : null
}

const PLANT_DAYS = {
  endsOn: 'Letzter Betriebstag', captureInstalledOn: 'Erfassung der Wärmepumpe seit', heatPumpInstalledOn: 'Einbau der Wärmepumpe', gmodg43InstalledOn: 'Einbau nach § 43 GModG',
  newBuildingFirstUse: 'Erste Nutzung', heatDeliverySince: 'Umstellung auf Wärmelieferung', switchAnnouncedOn: 'Ankündigung der Umstellung',
} as const
const COST_DAYS = { serviceFrom: 'Beginn der Leistung', serviceTo: 'Ende der Leistung', paidOn: 'Zahlung' } as const

const fine = (v: unknown): boolean => v === null || v === undefined || isCalendarDay(v)
const named = (word: string, name: string | null | undefined): string => (name ? `${word} „${name}“` : word)
// Unverändert dieselbe Liste
function mapped<E extends object>(list: E[], change: (e: E) => E | null): E[] {
  let touched = false
  const out = list.flatMap((e) => {
    const next = change(e)
    if (next !== e) touched = true
    return next === null ? [] : [next]
  })
  if (!touched) return list
  return Object.isFrozen(list) ? Object.freeze(out) as E[] : out
}

const known = new WeakMap<object, { source: unknown; notes: DayNote[] }>()
export function withReadableDays<S extends Days>(source: S): { source: S; notes: DayNote[] } {
  // Gemerkt nur an einem eingefrorenen Bestand; ein anderer kann sich unter der Hand ändern
  const remembered = known.get(source)
  if (remembered) return remembered as { source: S; notes: DayNote[] }
  const result = read(source)
  if (Object.isFrozen(source)) known.set(source, result)
  return result
}

function read<S extends Days>(source: S): { source: S; notes: DayNote[] } {
  const notes: DayNote[] = []
  // `owner`: Kennung des Mietverhältnisses, Zählers, der Wohnung, Position oder Anlage; danach wird aufs Objekt eingegrenzt
  const take = (stored: unknown, at: Pick<DayNote, 'what' | 'field' | 'page' | 'owner' | 'subject'>, consequence: string): string | null => {
    const day = readDay(stored)
    if (day !== stored) notes.push({ stored: String(stored ?? ''), read: day, consequence, ...at })
    return day
  }

  const tenancies = mapped(source.tenancies, (t) => {
    const at = { what: named('Mietverhältnis', t.tenantName), page: 'Stammdaten', owner: t.id, subject: { kind: 'tenancy' as const, id: t.id } }
    const steps = t.personHistory
    const badSteps = Array.isArray(steps) && steps.some((e) => !isCalendarDay(e.from))
    if (isCalendarDay(t.start) && t.end !== undefined && fine(t.end) && !badSteps) return t
    // Unlesbar bleibt er stehen, für `requireTenancyStarts`
    const start = readDay(t.start) === null ? t.start : take(t.start, { ...at, field: 'Einzug' }, '') ?? t.start
    const end = t.end === undefined || t.end === null || String(t.end).trim() === '' ? null : take(t.end, { ...at, field: 'Auszug' }, 'Das Mietverhältnis zählt als laufend.')
    const personHistory = !badSteps ? steps : steps.flatMap((e) => {
      if (isCalendarDay(e.from)) return [e]
      const field = `Personenzahl ${e.persons} gültig ab`
      // Ohne Tag steht die Stufe vorn, und die erste gilt ab Einzug; ebenso die einzige
      if (readDay(e.from) === null && (steps.length === 1 || String(e.from ?? '').trim() === '')) {
        notes.push({ stored: String(e.from ?? ''), read: start, consequence: '', ...at, field })
        return [{ ...e, from: start }]
      }
      const from = take(e.from, { ...at, field }, 'Diese Personenzahl zählt nicht.')
      return from === null ? [] : [{ ...e, from }]
    })
    return { ...t, start, end, personHistory }
  })

  const units = mapped(source.units, (u) => {
    if ((u.usageChanges ?? []).every((c) => isCalendarDay(c.from)) && (u.kindChanges ?? []).every((c) => isCalendarDay(c.from))) return u
    const at = { what: named('Wohnung', u.name), page: 'Stammdaten', owner: u.id, subject: { kind: 'unit' as const, id: u.id } }
    const steps = <E extends { from: string }>(list: E[], field: string): E[] => list.flatMap((c) => {
      const from = take(c.from, { ...at, field }, 'Dieser Wechsel zählt nicht.')
      return from === null ? [] : [from === c.from ? c : { ...c, from }]
    })
    return { ...u, ...(u.usageChanges ? { usageChanges: steps(u.usageChanges, 'Nutzung gültig ab') } : {}), ...(u.kindChanges ? { kindChanges: steps(u.kindChanges, 'Art der Einheit gültig ab') } : {}) }
  })

  let meterNames: Map<string, string | undefined> | undefined
  const readings = mapped(source.readings, (r) => {
    if (isCalendarDay(r.date)) return r
    meterNames ??= new Map(source.meters.map((m) => [m.id, m.name]))
    const date = take(r.date, { what: named('Zähler', meterNames.get(r.meterId)), field: `Ablesung mit Stand ${r.value.toLocaleString('de-DE')}`, page: 'Zähler', owner: r.meterId, subject: { kind: 'meter', id: r.meterId } }, 'Diese Ablesung zählt nicht.')
    return date === null ? null : { ...r, date }
  })

  let tenantNames: Map<string, string> | undefined
  const payments = mapped(source.payments, (p) => {
    if (isCalendarDay(p.date)) return p
    tenantNames ??= new Map(source.tenancies.map((t) => [t.id, t.tenantName]))
    const date = take(p.date, { what: named('Mietverhältnis', tenantNames.get(p.tenancyId)), field: `Zahlung über ${(p.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €`, page: 'Mietkonto', owner: p.tenancyId, subject: { kind: 'tenancy', id: p.tenancyId } }, 'Diese Zahlung zählt nicht.')
    return date === null ? null : { ...p, date }
  })

  const costItems = mapped(source.costItems, (c) => {
    if (fine(c.serviceFrom) && fine(c.serviceTo) && fine(c.paidOn)) return c
    const at = { what: named('Kostenposition', c.description || c.category), page: 'Kosten', owner: c.id, subject: { kind: 'costItem' as const, id: c.id } }
    const next = { ...c }
    for (const key of ['serviceFrom', 'serviceTo', 'paidOn'] as const) {
      if (fine(c[key])) continue
      const day = String(c[key]).trim() === '' ? null : take(c[key], { ...at, field: COST_DAYS[key] }, key === 'paidOn' ? 'Es zählt das Jahr der Abrechnung.' : 'Die Position zählt ohne Leistungszeitraum.')
      if (day === null) delete next[key]
      else next[key] = day
    }
    // Ein halber Leistungszeitraum ist keiner
    if (next.serviceFrom === undefined || next.serviceTo === undefined) { delete next.serviceFrom; delete next.serviceTo }
    return next
  })

  const heatingPlants = source.heatingPlants === undefined ? undefined : mapped(source.heatingPlants, (p) => {
    const keys = (Object.keys(PLANT_DAYS) as (keyof typeof PLANT_DAYS)[]).filter((key) => !fine(p[key]))
    if (keys.length === 0) return p
    const next = { ...p }
    for (const key of keys) {
      next[key] = String(p[key]).trim() === '' ? null
        : take(p[key], { what: named('Heizanlage', p.name), field: PLANT_DAYS[key], page: 'Heizkosten', owner: p.id, subject: { kind: 'heatingPlant', id: p.id } }, 'Die Anlage zählt ohne diese Angabe.')
    }
    return next
  })

  if (tenancies === source.tenancies && units === source.units && readings === source.readings && payments === source.payments && costItems === source.costItems && heatingPlants === source.heatingPlants) return { source, notes }
  const changed = { ...source, tenancies, units, readings, payments, costItems, ...(heatingPlants === undefined ? {} : { heatingPlants }) }
  return { source: Object.isFrozen(source) ? Object.freeze(changed) : changed, notes }
}
