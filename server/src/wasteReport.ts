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
//   eine Einheit, die das an jedem Zähltag ist, fehlt. Zimmer heißen wie überall `roomName` („Zimmer 1 in der Wohnung WG“).
// - **Durchsicht**: Überschneiden sich zwei Mietverhältnisse am Zähltag (`tenancyOverlaps`), zählen beide und die Zelle
//   trägt `overlap`; ein Mietverhältnis einer Wohnung ohne Personenzahl heißt `personsMissing` (nicht „bewohnt mit 0“); ein
//   Mietverhältnis ohne Einzugsdatum zählt ab jedem Zähltag und steht im Vermerk. Den Eingang vergleicht `addressKey`
//   nach `splitAddress` (Komma, Umbruch oder kein Trennzeichen vor der Postleitzahl sind derselbe Eingang).
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import type { WasteCell, WasteGroup, WasteReport, WasteRow } from '../../shared/wasteReport.ts'
import { entranceOf, unitAddress } from '../../shared/landlord.ts'
import { splitAddress } from '../../shared/invoiceAddress.ts'
import { roomName } from '../../shared/rooms.ts'
import { tenancyOverlaps } from '../../shared/tenancyOverlap.ts'
import { isNonResidential, kindAt } from '../../shared/unitKind.ts'
import { usageAt } from '../../shared/unitUsage.ts'
import { csvField, textField } from './taxReceipts.ts'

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
  property: Pick<Property, 'id' | 'name' | 'address'>
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  year: number
  countDay: number
  includeSelf: boolean
}

export function wasteReport(input: WasteInput): WasteReport {
  const { property, year, countDay, includeSelf } = input
  const days = countDays(year, countDay)
  const units = input.units.filter((u) => u.propertyId === property.id)
  const byId = new Map(units.map((u) => [u.id, u]))
  const parents = new Set(units.map((u) => u.parentUnitId).filter((id): id is string => typeof id === 'string' && byId.has(id)))
  const groups: WasteGroup[] = []
  const groupOf = new Map<string, WasteGroup>()
  for (const u of units) {
    if (parents.has(u.id)) continue
    const parent = u.parentUnitId ? byId.get(u.parentUnitId) : undefined
    const tenancies = input.tenancies.filter((t) => t.unitId === u.id)
    const overlaps = tenancyOverlaps(tenancies)
    const cells: WasteCell[] = days.map((day) => {
      if (isNonResidential(kindAt(u, day, parent))) return { persons: 0, status: 'notDwelling' }
      const living = tenancies.filter((t) => t.start <= day && (t.end === null || t.end >= day))
      if (living.length > 0) {
        const persons = living.reduce((n, t) => n + personsOn(t, day), 0)
        const overlap = overlaps.some((o) => o.from <= day && (o.to === null || o.to >= day))
        return { persons, status: persons > 0 ? 'occupied' : 'personsMissing', ...(overlap ? { overlap: true as const } : {}) }
      }
      if (usageAt(u, day) === 'eigen') return includeSelf ? { persons: u.selfPersons ?? 0, status: 'self' } : { persons: 0, status: 'selfExcluded' }
      return { persons: 0, status: 'vacant' }
    })
    if (cells.every((c) => c.status === 'notDwelling')) continue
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
      if (c.status === 'occupied' || c.status === 'personsMissing' || c.status === 'self' || c.status === 'selfExcluded') group.empty[i] = false
    })
    group.personMonths += row.personMonths
  }
  const sums = Array.from({ length: 12 }, (_, i) => groups.reduce((n, g) => n + (g.sums[i] ?? 0), 0))
  return {
    propertyId: property.id, propertyName: property.name, year, countDay, includeSelf, days, groups, sums,
    personMonths: groups.reduce((n, g) => n + g.personMonths, 0),
  }
}

// Durchsicht K5: „keine Bewohner“ statt „ganz leer“, denn ein vermieteter Laden ohne Bewohner ist nicht leer.
// Monate als „MM.JJJJ“, zusammenhängende als Spanne („02.2025 bis 12.2025“), getrennt mit Komma.
export function monthSpans(year: number, months: readonly boolean[]): string {
  const out: string[] = []
  let start = -1
  for (let i = 0; i <= months.length; i++) {
    if (i < months.length && months[i]) { if (start < 0) start = i; continue }
    if (start < 0) continue
    const from = `${pad(start + 1)}.${year}`
    out.push(i - 1 === start ? from : `${from} bis ${pad(i)}.${year}`)
    start = -1
  }
  return out.join(', ')
}

const NOTE_LABELS: Record<Exclude<WasteCell['status'], 'occupied'>, string> = {
  personsMissing: 'Personenzahl fehlt',
  vacant: 'frei',
  self: 'selbst genutzt',
  selfExcluded: 'selbst genutzt, nicht gezählt',
  notDwelling: 'keine Wohnung',
}

export function rowNote(year: number, row: Pick<WasteRow, 'cells' | 'missingStart'>): string {
  const notes = (Object.keys(NOTE_LABELS) as (keyof typeof NOTE_LABELS)[])
    .map((status) => ({ status, spans: monthSpans(year, row.cells.map((c) => c.status === status)) }))
    .filter((x) => x.spans !== '')
    .map((x) => `${NOTE_LABELS[x.status]}: ${x.spans}`)
  const overlap = monthSpans(year, row.cells.map((c) => c.overlap === true))
  if (overlap !== '') notes.push(`Mietverhältnisse überschneiden sich: ${overlap}`)
  if (row.missingStart) notes.push('Einzugsdatum fehlt')
  return notes.join('; ')
}

// Die Datei für eine Tabellenkalkulation, wie die übrigen CSV-Dateien (taxReceipts.ts): BOM, Semikolon, CRLF, Textfelder
// gegen Formeln entschärft. Je Einheit eine Zeile mit den Personen als Zahl und dem Vermerk, darunter je Eingang seine
// Summe, am Ende die Summe gesamt.
export function wasteReportCsv(r: WasteReport): string {
  const head = ['Eingang', 'Einheit', ...r.days.map((d) => `${d.slice(5, 7)}.${r.year}`), 'Personenmonate', 'Vermerk']
  const lines = [head.join(';')]
  for (const g of r.groups) {
    const where = textField(g.address)
    for (const row of g.rows) lines.push([where, textField(row.unitName), ...row.cells.map((c) => String(c.persons)), String(row.personMonths), csvField(rowNote(r.year, row))].join(';'))
    const empty = monthSpans(r.year, g.empty)
    lines.push([where, 'Summe Eingang', ...g.sums.map(String), String(g.personMonths), empty === '' ? '' : csvField(`keine Bewohner: ${empty}`)].join(';'))
  }
  lines.push(['Alle Eingänge', 'Summe gesamt', ...r.sums.map(String), String(r.personMonths), ''].join(';'))
  return `\ufeff${lines.join('\r\n')}\r\n`
}
