// Gespeicherte Tage, die es nicht gibt, etwa der 30.02., oder die krumm geschrieben sind, etwa 2020-1-5 (#1363). Sie stammen aus einem bearbeiteten oder alten Backup oder von
// vor der Prüfung. **Sie bleiben, wie sie sind** (krumm, nicht kaputt): Nichts wird umgerechnet und kein Backup deswegen
// abgelehnt. Genannt werden sie nach dem Einspielen und in den Einstellungen, mit der Seite, auf der man sie berichtigt.
//
// `DAY_COLUMNS` nennt jede Spalte mit einem Tag, den jemand eingibt, dazu jede mit einem Monat, deren Form die Datenbank
// nicht prüft (`MONTHS`, #1374); api-kalendertag.test.ts vergleicht mit dem Schema.
import { inArray, sql } from 'drizzle-orm'
import { getTableConfig, SQLiteTable, type SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { ImpossibleDay } from '../../../shared/types.ts'
import { impossibleDayText } from '../../../shared/calendarDay.ts'
import type { Executor } from './client.ts'
import * as schema from './schema.ts'

// `what`: SQL für den Gegenstand; `x` ist die Zeile
type DayTable = { page: string; what: string; columns: Readonly<Record<string, string>> }
const nameOf = (word: string, table: string, name: string, id: string): string => `(SELECT '${word}' || CASE WHEN n.${name} IS NULL OR n.${name} = '' THEN '' ELSE ' „' || n.${name} || '“' END FROM "${table}" n WHERE n."id" = ${id})`
const tenancy = (id = 'x."tenancy_id"'): string => nameOf('Mietverhältnis', 'tenancies', 'tenant_name', id)
const unit = (id = 'x."unit_id"'): string => nameOf('Wohnung', 'units', 'name', id)
const property = (id = 'x."property_id"'): string => nameOf('Objekt', 'properties', 'name', id)
const plant = (id = 'x."plant_id"'): string => nameOf('Heizanlage', 'heating_plants', 'name', id)
const loan = (id = 'x."loan_id"'): string => nameOf('Darlehen', 'loans', 'label', id)
const cost = (id = 'x."id"'): string => nameOf('Kostenposition', 'cost_items', 'description', id)
const own = (word: string, column: string): string => `'${word}' || CASE WHEN x.${column} IS NULL OR x.${column} = '' THEN '' ELSE ' „' || x.${column} || '“' END`
const word = (text: string): string => `'${text}'`

const [MASTER, METERS, COSTS, INBOX, RENTS, HEATING, SETTLEMENT, FILES, UPKEEP, SETTINGS] = ['Stammdaten', 'Zähler', 'Kosten', 'Eingang', 'Mietkonto', 'Heizkosten', 'Abrechnung', 'Unterlagen', 'Ausstattung & Wartung', 'Einstellungen'] as const

export const DAY_COLUMNS: Readonly<Record<string, DayTable>> = {
  tenancies: { page: MASTER, what: tenancy('x."id"'), columns: { start: 'Einzug', end: 'Auszug', returned_on: 'Rückgabe der Wohnung', contract_date: 'Vertragsdatum', half_split_notice_on: 'Mitteilung nach § 5d Abs. 4 CO2KostAufG' } },
  person_history: { page: MASTER, what: tenancy(), columns: { from: 'Personenzahl gültig ab' } },
  prepayments: { page: MASTER, what: tenancy(), columns: { from: 'Vorauszahlung gültig ab' } },
  base_rents: { page: MASTER, what: tenancy(), columns: { from: 'Kaltmiete gültig ab' } },
  flat_rates: { page: MASTER, what: tenancy(), columns: { from: 'Pauschale gültig ab' } },
  tenancy_vat: { page: MASTER, what: tenancy(), columns: { approved_on: 'Zustimmung des Finanzamts' } },
  tenancy_vat_confirmations: { page: MASTER, what: tenancy(), columns: { confirmed_on: 'Bestätigung der Nutzung' } },
  tenancy_letter_offsets: { page: SETTLEMENT, what: tenancy(), columns: { benefits_confirmed_on: 'Bestätigung im Anschreiben' } },
  unit_usage_changes: { page: MASTER, what: unit(), columns: { from: 'Nutzung gültig ab' } },
  unit_kind_changes: { page: MASTER, what: unit(), columns: { from: 'Art der Einheit gültig ab' } },
  unit_local_rents: { page: MASTER, what: unit(), columns: { source_date: 'Stand der ortsüblichen Miete' } },
  properties: {
    page: MASTER, what: property('x."id"'), columns: {
      tight_market_from: 'Beginn der Verordnung', tight_market_to: 'Ende der Verordnung', purchase_contract_on: 'Kaufvertrag', ownership_transfer_on: 'Übergang von Nutzen und Lasten',
      building_application_on: 'Bauantrag', completed_on: 'Fertigstellung', archived_on: 'Archiviert zum', sale_contract_on: 'Kaufvertrag des Verkaufs',
      rent_elsewhere_from: 'Mieteinzug in einem anderen Programm ab',
    },
  },
  property_vat_status: { page: MASTER, what: property(), columns: { from: 'Umsatzsteuer gültig ab' } },
  vat_status: { page: SETTINGS, what: word('Umsatzsteuer des Vermieters'), columns: { from: 'gültig ab' } },
  law_overrides: { page: SETTINGS, what: word('Eigener Rechtswert'), columns: { valid_from: 'gültig ab' } },
  meters: { page: METERS, what: nameOf('Zähler', 'meters', 'name', 'x."id"'), columns: { installed_on: 'Einbau' } },
  readings: { page: METERS, what: nameOf('Zähler', 'meters', 'name', 'x."meter_id"'), columns: { date: 'Ablesung', interim_for: 'Ablesung zum Mieterwechsel' } },
  interim_reading_gaps: { page: HEATING, what: unit(), columns: { date: 'fehlende Zwischenablesung' } },
  payments: { page: RENTS, what: tenancy(), columns: { date: 'Zahlung' } },
  deposit_entries: { page: RENTS, what: tenancy(), columns: { date: 'Kaution' } },
  tenant_claims: { page: RENTS, what: tenancy(), columns: { date: 'Forderung' } },
  installment_plans: { page: RENTS, what: tenancy(), columns: { agreed_on: 'Ratenvereinbarung' } },
  installment_plan_rates: { page: RENTS, what: `(SELECT ${tenancy('p."tenancy_id"')} FROM "installment_plans" p WHERE p."id" = x."plan_id")`, columns: { due_on: 'Rate fällig' } },
  bank_open_lines: { page: RENTS, what: word('Kontoauszug, offener Umsatz'), columns: { booking_date: 'Buchung' } },
  bank_refused_statements: { page: RENTS, what: own('Kontoauszug, abgelehnt', 'file_name'), columns: { from_date: 'Beginn', to_date: 'Ende' } },
  bank_transactions: { page: RENTS, what: word('Kontoauszug'), columns: { booking_date: 'Buchung', value_date: 'Wertstellung' } },
  bank_days: { page: RENTS, what: word('Kontoauszug'), columns: { date: 'Tag im Auszug' } },
  bank_imports: { page: RENTS, what: own('Kontoauszug', 'file_name'), columns: { from_date: 'Beginn', to_date: 'Ende' } },
  rent_increases: { page: MASTER, what: tenancy(), columns: { created_on: 'Mieterhöhung erstellt', received_on: 'Mieterhöhung zugegangen', decided_on: 'Mieterhöhung entschieden' } },
  cost_items: { page: COSTS, what: cost(), columns: { service_from: 'Beginn der Leistung', service_to: 'Ende der Leistung', paid_on: 'Zahlung', invoice_date: 'Rechnungsdatum' } },
  cost_item_small_repair: { page: COSTS, what: cost('x."cost_item_id"'), columns: { repaired_on: 'Tag der Reparatur' } },
  assessments: { page: INBOX, what: own('Beleg', 'vendor'), columns: { service_from: 'Beginn der Leistung', service_to: 'Ende der Leistung', service_start: 'Beginn der Leistung', paid_on: 'Zahlung', invoice_date: 'Rechnungsdatum' } },
  assessment_lines: { page: INBOX, what: own('Beleg, Zeile', 'description'), columns: { service_from: 'Beginn der Leistung', service_to: 'Ende der Leistung' } },
  uploads: { page: INBOX, what: own('Beleg', 'original_name'), columns: { invoice_date: 'Rechnungsdatum' } },
  documents: { page: FILES, what: own('Dokument', 'title'), columns: { date: 'Datum', retain_until: 'Aufbewahren bis', valid_until: 'Gilt bis' } },
  heating_plants: {
    page: HEATING, what: plant('x."id"'), columns: {
      capture_installed_on: 'Erfassung der Wärmepumpe seit', ends_on: 'Letzter Betriebstag', heat_pump_installed_on: 'Einbau der Wärmepumpe', heat_delivery_since: 'Umstellung auf Wärmelieferung',
      switch_announced_on: 'Ankündigung der Umstellung', gmodg43_installed_on: 'Einbau nach § 43 GModG', new_building_first_use: 'Erste Nutzung',
    },
  },
  heating_periods: { page: HEATING, what: plant(), columns: { closing_measured_on: 'Endbestand gemessen' } },
  heating_monthly_info: { page: HEATING, what: plant(), columns: { sent_on: 'Verbrauchsinformation gesendet' } },
  heating_service_values: { page: HEATING, what: unit(), columns: { from: 'Werte des Messdienstes ab', to: 'Werte des Messdienstes bis' } },
  fuel_deliveries: { page: HEATING, what: plant(), columns: { invoice_date: 'Rechnungsdatum', delivered_at: 'Lieferung', invoice_from: 'Beginn der Rechnung', invoice_to: 'Ende der Rechnung' } },
  fuel_delivery_parts: { page: HEATING, what: `(SELECT ${plant('d."plant_id"')} FROM "fuel_deliveries" d WHERE d."id" = x."delivery_id")`, columns: { from: 'Beginn der Teilmenge', to: 'Ende der Teilmenge' } },
  co2_refunds: { page: HEATING, what: tenancy(), columns: { supplier_billed_at: 'Abrechnung des Lieferanten', claimed_at: 'Anzeige der CO₂-Erstattung', paid_out_on: 'Auszahlung der CO₂-Erstattung', billed_from: 'Beginn der CO₂-Erstattung', billed_to: 'Ende der CO₂-Erstattung', half_split_from: 'Hälftige Teilung ab' } },
  ...Object.fromEntries(['closed_settlements', 'closed_settlement_history'].map((t) => [t, { page: SETTLEMENT, what: word('Abrechnung'), columns: { sent_at: 'Versanddatum' } }])),
  ...Object.fromEntries(['closed_heating_settlements', 'closed_heating_settlement_history'].map((t) => [t, { page: HEATING, what: word('Heizkostenabrechnung'), columns: { sent_at: 'Versanddatum' } }])),
  settlement_dispatches: { page: SETTLEMENT, what: tenancy(), columns: { sent_at: 'Versanddatum' } },
  settlement_objections: { page: SETTLEMENT, what: own('Einwendung', 'tenant_name'), columns: { received_on: 'Eingang' } },
  supplementary_settlements: { page: SETTLEMENT, what: word('Nachberechnung'), columns: { sent_at: 'Versanddatum' } },
  equipment: { page: UPKEEP, what: own('Gerät', 'label'), columns: { installed_on: 'Einbau', removed_on: 'Ausbau' } },
  equipment_duty_settings: { page: UPKEEP, what: nameOf('Gerät', 'equipment', 'label', 'x."equipment_id"'), columns: { due_override: 'Fällig', last_done_on: 'Zuletzt erledigt' } },
  custom_reminders: { page: UPKEEP, what: own('Termin', 'title'), columns: { due_on: 'Fällig', done_on: 'Erledigt' } },
  works: { page: UPKEEP, what: word('Arbeit'), columns: { done_on: 'Erledigt' } },
  damages: { page: UPKEEP, what: own('Schaden', 'title'), columns: { noticed_on: 'Bemerkt', done_on: 'Behoben' } },
  loans: { page: MASTER, what: loan('x."id"'), columns: { paid_out_on: 'Auszahlung', first_payment_on: 'Erste Rate', ends_on: 'Ende' } },
  loan_splits: { page: MASTER, what: loan(), columns: { valid_from: 'Aufteilung gültig ab' } },
  loan_terms: { page: MASTER, what: loan(), columns: { valid_from: 'Konditionen gültig ab', fixed_until: 'Zinsbindung bis' } },
  loan_repayments: { page: MASTER, what: loan(), columns: { date: 'Sondertilgung' } },
}

// Der deutsche Name eines Felds, wenn er überall derselbe ist (`from` und `date` heißen je nach Tabelle anders)
const FIELD_NAMES = new Map<string, Set<string>>()
for (const { columns } of Object.values(DAY_COLUMNS)) {
  for (const [column, name] of Object.entries(columns)) {
    const field = column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
    FIELD_NAMES.set(field, (FIELD_NAMES.get(field) ?? new Set()).add(name))
  }
}
export function dayFieldName(field: string): string | undefined {
  const names = [...(FIELD_NAMES.get(field) ?? [])]
  // „Auszahlung“ passt auch für „Auszahlung der CO₂-Erstattung“
  return names.find((name) => names.every((n) => n.startsWith(name)))
}

const FORM = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
// Spalten ohne Prüfung der Form in der Datenbank: Hier kann jeder Text stehen. Welche das sind, sagt das Schema
// (api-kalendertag.test.ts); eine neue Spalte ohne Prüfung gehört hierher, sonst bliebe ein krummer Wert ungenannt.
export const ANY_TEXT: ReadonlySet<string> = new Set([
  'assessment_lines.service_from', 'assessment_lines.service_to', 'assessments.service_from', 'assessments.service_to', 'assessments.service_start', 'assessments.paid_on', 'assessments.invoice_date',
  'base_rents.from', 'flat_rates.from', 'prepayments.from', 'properties.rent_elsewhere_from',
  'closed_heating_settlement_history.sent_at', 'closed_heating_settlements.sent_at', 'closed_settlement_history.sent_at', 'closed_settlements.sent_at',
  'heating_plants.capture_installed_on', 'heating_plants.ends_on', 'heating_plants.heat_pump_installed_on', 'meters.installed_on', 'payments.date', 'person_history.from',
  'properties.archived_on', 'properties.sale_contract_on', 'readings.date', 'readings.interim_for',
  'tenancies.start', 'tenancies.end', 'tenancies.returned_on', 'tenancies.contract_date', 'tenancy_letter_offsets.benefits_confirmed_on', 'uploads.invoice_date',
])
// Hier steht ein Monat, kein Tag
export const MONTHS: ReadonlySet<string> = new Set(['prepayments.from', 'base_rents.from', 'flat_rates.from', 'properties.rent_elsewhere_from'])
// Ohne diese Tage geht es nicht; überall sonst heißt leer: keine Angabe
const REQUIRED = new Set(['tenancies.start', 'person_history.from', 'readings.date', 'payments.date', 'prepayments.from', 'base_rents.from', 'flat_rates.from'])
// Hier genügt ein Jahr oder ein Monat (`isPartialDate`); `equipment` prüft die Form in der Datenbank
const COARSE = new Set(['meters.installed_on', 'equipment.installed_on', 'equipment.removed_on'])
const YEAR = '[0-9][0-9][0-9][0-9]'
const condition = (key: string, column: string): string => {
  const x = `x."${column}"`
  const wrong = `date(${x}) IS NOT ${x}`
  const noMonth = `NOT (${x} GLOB '${YEAR}-[0-9][0-9]' AND date(${x} || '-01') IS ${x} || '-01')`
  if (MONTHS.has(key)) return REQUIRED.has(key) ? noMonth : `${x} <> '' AND ${noMonth}`
  if (COARSE.has(key)) return `${x} <> '' AND ${x} NOT GLOB '${YEAR}' AND ${noMonth} AND ${wrong}`
  if (!ANY_TEXT.has(key)) return `${x} GLOB '${FORM}' AND ${wrong}`
  return REQUIRED.has(key) ? wrong : `${x} <> '' AND ${wrong}`
}
const SELECTS = Object.entries(DAY_COLUMNS).flatMap(([table, { what, columns }]) => Object.keys(columns).map((column) =>
  // `date()` von SQLite rechnet den 30.02. wie JavaScript weiter; ein Monat 13 ergibt dort `NULL`
  `SELECT '${table}', '${column}', x."${column}", ${what} FROM "${table}" x WHERE ${condition(`${table}.${column}`, column)}`))

export async function impossibleDays(db: Executor): Promise<ImpossibleDay[]> {
  const out: ImpossibleDay[] = []
  for (const text of SELECTS) {
    for (const [table, column, day, what] of await db.all<[string, string, string, string | null]>(sql.raw(text))) {
      const place = DAY_COLUMNS[table]
      if (place) out.push({ day, field: place.columns[column] ?? column, subject: what ?? 'Eintrag', page: place.page })
    }
  }
  return out
}

// Wo ein Tag schon so gespeichert ist, für die Prüfung der Eingaben (dayGuard.ts): Tabelle, Feld und die Kennungen des
// Eintrags. Eine Zeile mit eigener `id` nennt auch die des Eintrags, zu dem sie gehört (Konditionen eines Darlehens).
export type StoredDay = { table: string; field: string; day: string; ids: string[] }
const TABLES = Object.values(schema).flatMap((table) => {
  if (!(table instanceof SQLiteTable)) return []
  const { name } = getTableConfig(table)
  const known = DAY_COLUMNS[name]?.columns
  if (known === undefined) return []
  const columns = Object.entries(table as unknown as Record<string, SQLiteColumn>).filter(([, c]) => typeof c?.getSQLType === 'function')
  return [{ name, table, days: columns.filter(([, c]) => c.name in known), ids: columns.filter(([p, c]) => /^id$|Id$|^file$/.test(p) && c.getSQLType() === 'text').map(([p]) => p) }]
})
export const isDayTable = (name: string): boolean => name !== '' && TABLES.some((t) => t.name.endsWith(name))
export async function storedDays(db: Executor, days: readonly string[]): Promise<StoredDay[]> {
  const out: StoredDay[] = []
  for (const { name, table, days: columns, ids } of TABLES) {
    for (const [field, column] of columns) {
      const rows: Record<string, unknown>[] = await db.select().from(table).where(inArray(column, [...days]))
      for (const row of rows) out.push({ table: name, field, day: String(row[field]), ids: ids.map((k) => row[k]).filter((v): v is string => typeof v === 'string' && v !== '') })
    }
  }
  return out
}

// Der Hinweis nach dem Einspielen eines Backups; ohne solche Tage keiner.
const NAMED = 5
export function impossibleDaysNote(days: readonly ImpossibleDay[]): string | null {
  if (days.length === 0) return null
  const one = days.length === 1
  const named = days.slice(0, NAMED).map((d) => `${impossibleDayText(d)} (Seite „${d.page}“)`).join('; ')
  const more = days.length - NAMED
  return `${one ? 'Ein Datum im Backup stimmt' : `${days.length} Daten im Backup stimmen`} nicht: ${named}${more > 0 ? ` und ${more === 1 ? 'ein weiteres' : `${more} weitere`}` : ''}. ` +
    `Übernommen ${one ? 'ist es' : 'sind sie'} unverändert. Bitte berichtigen Sie ${one ? 'es auf der genannten Seite' : 'sie auf den genannten Seiten'}, denn Berechnungen damit können falsch sein.`
}
