// Müllmeldung (#964): wie viele Personen je Einheit und Monat in einem Objekt wohnen, mit Summe je Eingang und gesamt, für
// die Meldung an den Entsorger. Rein, ohne Datenzugriff; die Route steht in index.ts (`GET /api/waste-report`).
//
// Entscheidungen (Recherche im Issue, 17 Gebührensatzungen):
// - **Ein Zähltag je Monat**, Vorgabe der Erste: Eine Änderung zählt dann ab dem Folgemonat, wie es die meisten Satzungen
//   vorsehen; wählbar ist ein anderer Tag (etwa der 15.), in kürzeren Monaten gilt der letzte Tag. Kleinste Einheit ist
//   überall der volle Monat, taggenau rechnet keine Satzung.
// - **Personen aus der Staffel des Mietverhältnisses** am Zähltag (`personHistory`, wie `personsAt` in calc.ts: die erste
//   Stufe gilt ab Einzug), nicht aus dem Melderegister; das sagt die Oberfläche.
// - **Eingang** ist die Anschrift der Wohnung (`unitAddress`), ohne sie die des Objekts; nie die abweichende Anschrift am
//   Mietverhältnis, die nach dem Auszug die neue Anschrift des Mieters ist. Verglichen ohne Groß, Klein und Leerraum.
// - **Frei** steht mit 0 da und erhöht die Summe nicht; eine Mindestzahl für leere Wohnungen ist Sache der Satzung und wird
//   nicht eingerechnet. Je Eingang ist kenntlich, in welchen Monaten dort niemand wohnte (`empty`).
// - **Selbst genutzt** (Nutzung am Zähltag `eigen`, kein Mietverhältnis) zählt mit `selfPersons`, abschaltbar.
// - **Zimmer** (#573) stehen je für sich unter der Anschrift ihrer Wohnung; die Wohnung mit Zimmern selbst nicht (ihre
//   Bewohner sind die der Zimmer). **Gewerbe, Stellplatz und Lager** (`isNonResidential` am Zähltag) sind keine Wohnung;
//   eine Einheit, die das an jedem Zähltag ist, fehlt. **Ohne gewählte Art** (#1204) gilt `garageLike` mit der Vermutung
//   `neverInhabited`: 0 m² und nie Bewohner, vermietet wie leer; die Antwort nennt sie (`omitted`). Zimmer heißen wie überall `roomName` („Zimmer 1 in der Wohnung WG“).
// - **Durchsicht**: Überschneiden sich zwei Mietverhältnisse am Zähltag (`tenancyOverlaps`), zählen beide und die Zelle
//   trägt `overlap`; ein Mietverhältnis einer Wohnung ohne Personenzahl heißt `personsMissing` (nicht „bewohnt mit 0“); ein
//   Mietverhältnis ohne Einzugsdatum zählt ab jedem Zähltag und steht im Vermerk. Den Eingang vergleicht `addressKey`
//   nach `splitAddress` (Komma, Umbruch oder kein Trennzeichen vor der Postleitzahl sind derselbe Eingang).
// - **Vor dem Eigentumsübergang und nach dem Archivieren** (#1144) zählt kein Monat (`countWindow`, wie der Leerstand, aber
//   nicht nur bis heute): Zelle `outside`, weder „frei“ noch „keine Bewohner“. Ohne gezählten Monat keine Zeilen (`counted: null`).
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import { countWindow } from '../../shared/countWindow.ts'
import type { WasteCell, WasteGroup, WasteReport, WasteRow } from '../../shared/wasteReport.ts'
import { entranceOf, unitAddress } from '../../shared/landlord.ts'
import { splitAddress } from '../../shared/invoiceAddress.ts'
import { roomName } from '../../shared/rooms.ts'
import { tenancyOverlaps } from '../../shared/tenancyOverlap.ts'
import { garageLike, isNonResidential, kindAt } from '../../shared/unitKind.ts'
import { baseUsage, usageAt, usageChangesOf } from '../../shared/unitUsage.ts'
import { everInhabited } from '../../shared/personStages.ts'
import { requireTenancyStarts } from './snapshot.ts'

export const WASTE_COUNT_DAY_DEFAULT = 1

const pad = (n: number): string => String(n).padStart(2, '0')
const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()

// Die zwölf Zähltage eines Jahres: der Tag `day` jedes Monats, in kürzeren Monaten der letzte.
export function countDays(year: number, day: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${pad(i + 1)}-${pad(Math.min(day, daysInMonth(year, i + 1)))}`)
}

const personsOn = (t: Pick<Tenancy, 'persons' | 'personHistory'>, day: string): number => {
  const history = [...(t.personHistory ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  if (history.length === 0) return t.persons
  let persons = history[0]?.persons ?? 0
  for (const e of history) if (e.from <= day) persons = e.persons
  return persons
}

// Die Vermutung für `garageLike` (#1204): keine Fläche und nie Bewohner, wie `isDwelling` in calc.ts, aber über alle Jahre
// statt über den Zeitraum. Sonst verschwände eine Wohnung mit vergessener Fläche im ersten leeren Jahr nach dem Auszug.
// Eigennutzung heißt bewohnt, solange die eigenen Personen nicht ausdrücklich 0 sind. Ein Zimmer ist nie eine Garage.
function neverInhabited(u: Unit, tenancies: readonly Tenancy[]): boolean {
  if (u.areaM2 > 0 || u.parentUnitId) return false
  const everSelf = baseUsage(u) === 'eigen' || usageChangesOf(u).some((c) => c.usage === 'eigen')
  if (everSelf && u.selfPersons !== 0) return false
  return !tenancies.some(everInhabited)
}

// Derselbe Eingang ohne Rücksicht auf Groß, Klein, Leerraum und die Trennung der Zeilen (Durchsicht S4): alle Teile der
// Anschrift (`splitAddress` kürzt für die Rechnung auf drei Zeilen, Nachprüfung), Postleitzahl und Ort wie dort erkannt und
// ans Ende gestellt, „D-“ vor der Postleitzahl ohne Bedeutung, „10 a“ wie „10a“.
const keyText = (s: string): string => s.replace(/[\n,]+/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase('de-DE')
  .replace(/(\d) ([a-zäöü])(?= |$)/g, '$1$2')
const addressKey = (address: string): string => {
  const text = keyText(address.replace(/(^|[\s,])D-(?=\d{5}\b)/g, '$1'))
  const a = splitAddress(text)
  const place = a.postcode === '' ? '' : keyText(`${a.postcode} ${a.city}`)
  const at = place === '' ? -1 : text.indexOf(place)
  return at < 0 ? text : `${keyText(text.slice(0, at) + ' ' + text.slice(at + place.length))}|${place}`
}
// Für die Anzeige in einer Zeile
const oneLine = (address: string): string => address.split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '').join(', ')

export type WasteInput = {
  property: Pick<Property, 'id' | 'name' | 'address' | 'ownershipTransferOn' | 'archivedOn'>
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  year: number
  countDay: number
  includeSelf: boolean
}

export function wasteReport(input: WasteInput): WasteReport {
  const { property, year, countDay, includeSelf } = input
  const days = countDays(year, countDay)
  const window = countWindow(property, year, null)
  const inside = days.map((d) => window !== null && d >= window.from && d <= window.to)
  const counted = inside.every(Boolean) ? {} : { counted: inside.some(Boolean) ? window : null }
  const units = input.units.filter((u) => u.propertyId === property.id)
  const byId = new Map(units.map((u) => [u.id, u]))
  // Ein Einzug, der dasteht und sich nicht lesen lässt: der eine Satz statt einer Meldung, in der die Wohnung still als
  // leer gilt (#1374). Ein leerer Einzug bleibt beim Vermerk an der Zeile (`missingStart`, Durchsicht K4): Er zählt in
  // jedem Monat bis zum Auszug, und das sagt die Meldung selbst.
  requireTenancyStarts(input.tenancies.filter((t) => byId.has(t.unitId) && t.start.trim() !== ''), units)
  const parents = new Set(units.map((u) => u.parentUnitId).filter((id): id is string => typeof id === 'string' && byId.has(id)))
  const groups: WasteGroup[] = []
  const omitted: string[] = []
  const groupOf = new Map<string, WasteGroup>()
  for (const u of inside.some(Boolean) ? units : []) {
    if (parents.has(u.id)) continue
    const parent = u.parentUnitId ? byId.get(u.parentUnitId) : undefined
    const tenancies = input.tenancies.filter((t) => t.unitId === u.id)
    const overlaps = tenancyOverlaps(tenancies)
    const presumed = neverInhabited(u, tenancies)
    const cells: WasteCell[] = days.map((day, i) => {
      if (!inside[i]) return { persons: 0, status: 'outside' }
      const kind = kindAt(u, day, parent)
      if (isNonResidential(kind)) return { persons: 0, status: 'notDwelling' }
      const living = tenancies.filter((t) => t.start <= day && (t.end === null || t.end >= day))
      const self = living.length === 0 && usageAt(u, day) === 'eigen'
      if (!self && garageLike(kind, presumed, u.areaM2)) return { persons: 0, status: 'notDwelling' }
      if (living.length > 0) {
        const persons = living.reduce((n, t) => n + personsOn(t, day), 0)
        const overlap = overlaps.some((o) => o.from <= day && (o.to === null || o.to >= day))
        return { persons, status: persons > 0 ? 'occupied' : 'personsMissing', ...(overlap ? { overlap: true as const } : {}) }
      }
      if (self) return includeSelf ? { persons: u.selfPersons ?? 0, status: 'self' } : { persons: 0, status: 'selfExcluded' }
      return { persons: 0, status: 'vacant' }
    })
    if (cells.every((c) => c.status === 'notDwelling' || c.status === 'outside')) {
      if (presumed && days.some((day, i) => inside[i] && kindAt(u, day, parent) === null)) omitted.push(u.name)
      continue
    }
    const row: WasteRow = {
      unitId: u.id, unitName: parent ? roomName(u, parent) : u.name, cells, personMonths: cells.reduce((n, c) => n + c.persons, 0),
      ...(tenancies.some((t) => t.start.trim() === '') ? { missingStart: true as const } : {}),
    }
    const address = oneLine(unitAddress(entranceOf(u, units), property)) || property.name
    const key = addressKey(address)
    let group = groupOf.get(key)
    if (group === undefined) {
      group = { address, rows: [], sums: Array<number>(12).fill(0), empty: Array<boolean>(12).fill(true), personMonths: 0 }
      groupOf.set(key, group)
      groups.push(group)
    }
    group.rows.push(row)
    cells.forEach((c, i) => {
      group.sums[i] = (group.sums[i] ?? 0) + c.persons
      if (c.status !== 'vacant' && c.status !== 'notDwelling') group.empty[i] = false
    })
    group.personMonths += row.personMonths
  }
  const sums = Array.from({ length: 12 }, (_, i) => groups.reduce((n, g) => n + (g.sums[i] ?? 0), 0))
  return {
    propertyId: property.id, propertyName: property.name, year, countDay, includeSelf, days, ...counted, ...(omitted.length > 0 ? { omitted } : {}), groups, sums,
    personMonths: groups.reduce((n, g) => n + g.personMonths, 0),
  }
}

// Die Datei steht in shared/, weil seit #1144 auch die Seite „Berichte“ sie schreibt
export { wasteReportCsv } from '../../shared/wasteReportCsv.ts'
