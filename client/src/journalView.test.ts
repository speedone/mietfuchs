// Wächter zu den Beschriftungen im Verlauf (#318, eingeführt mit #281): Jede Spalte aus server/src/db/schema.ts hat in
// journalView.ts eine Beschriftung wie im Formular, oder sie steht hier mit Grund. Ohne Beschriftung zeigt der Verlauf
// den Spaltennamen („designated_month“), und den versteht kein Vermieter.
//
// Die Lücken von vor dem Wächter stehen in `BACKLOG`; die Liste darf nur kürzer werden. Wer eine neue Spalte anlegt,
// gibt ihr eine Beschriftung (#96 PR 2 und #262 PR 1 erweitern den Wächter um ihre Spalten).
import { describe, expect, test } from 'vitest'
import { changeTitle, fieldLabel, fieldLines, formatValue, tableLabel } from './journalView'
import type { JournalChange } from './journalView'
import { fmtEuro } from './api'

// Gelesen mit node:fs wie in uiRules.test.ts.
const fsModule = 'node:fs'
const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
const schema = fs.readFileSync(new URL('../../server/src/db/schema.ts', import.meta.url), 'utf8')
const columns = new Set([...schema.matchAll(/\b(?:text|integer|real|blob)\(\s*'([a-z0-9_]+)'/g)].map((m) => m[1] ?? ''))

// Mit eigenem Grund.
const EXCEPTIONS: Record<string, string> = {
  id: 'Kennung, steht im Verlauf nicht (HIDDEN in journalView.ts).',
  property_id: 'Verweis aufs Objekt, steht im Verlauf nicht (HIDDEN in journalView.ts).',
  actor_kind: 'Auslöser am Eintrag selbst (change_groups, #1243), keine erfasste Tabelle; der Verlauf zeigt ihn über `actorText`.',
  actor_name: 'Wie actor_kind.',
  next: 'Zähler der Belegnummern (serial_counter, #802), steht nicht im Verlauf (NOT_JOURNALED in server/src/db/journal.ts).',
  added: 'Liste der aus Paperless-ngx geholten Dokumente (fetched_documents, #1246), steht nicht im Verlauf (NOT_JOURNALED).',
  upload: 'Wie added.',
  fetched_at: 'Wie added.',
  outcome: 'Wie added.',
  tagged: 'Wie added.',
  key_id: 'Gedächtnis der Schnittstelle für wiederholte Sendungen (api_sendings, #1247), steht nicht im Verlauf (NOT_JOURNALED).',
  sending_id: 'Wie key_id.',
  record_id: 'Wie key_id.',
}

// Noch ohne Beschriftung (Stand #281); der Verlauf zeigt dort den Spaltennamen. Nur streichen, nie ergänzen.
const BACKLOG: readonly string[] = [
  'above_70_agreed', 'after', 'agreed_otherwise', 'ai_extra_instructions', 'ai_json_mode', 'ai_max_output_tokens',
  'ai_num_ctx', 'ai_page_image_edge', 'ai_reasoning_effort', 'ai_timeout_seconds', 'amounts_adjusted',
  'area_basis_heat', 'assessment_id', 'at', 'barrier', 'before', 'billed_from', 'billed_to', 'bio_cost_cents',
  'booking', 'building_application_before_2026_05_13', 'building_with', 'cable_built_before_dec_2021', 'capture',
  'capture_installed_on', 'captured_on_2024_10_01', 'category_guessed', 'cause', 'cents', 'change_split',
  'claimed_at', 'climate_factor', 'climate_factor_prev', 'climate_factor_source', 'closing_measured_on',
  'closing_quantity', 'co2_cents', 'co2_cost_cents', 'commercial_metered', 'commercial_use', 'confirmed',
  'consumer_contract', 'contracting', 'created_at', 'credit_note_kind', 'delivered_at', 'delivery_id',
  'detected_year', 'devices_installed_after_2021_12', 'devices_remote', 'dhw_heat_kwh', 'dhw_method', 'dhw_temp_c',
  'dhw_unmeasurable', 'dhw_volume_m3', 'dismissed', 'district_ets_new', 'doc', 'emergency_install',
  'emergency_prior_duty', 'emission_factor', 'emissions_kg', 'ends_on', 'energy_kwh', 'entered_at', 'estimated',
  'exemption', 'exemption_billing_agreed', 'exemption_scope', 'external_measure', 'external_total',
  'external_total_cents', 'file', 'fixed_cents', 'from_month', 'from_period', 'fuel_delivery_id', 'fuel_grade',
  'gas_basis', 'gmodg43_installed_on', 'grid_fee_cents', 'group_id', 'half_split_from', 'half_split_notice_on',
  'hca_scale', 'heat_consumption_pct', 'heat_delivery_since', 'heat_generation',
  'heat_pump_installed_on', 'heat_pump_majority', 'heat_unit', 'heat_value', 'heated_area_m2', 'heating_period_id',
  'heating_role', 'heating_target', 'heating_value', 'hot_water', 'house_name', 'idx', 'in_contract',
  'info_comparison_source', 'info_contacts_confirmed', 'info_district_ghg', 'info_district_pef',
  'info_reference_kwh_per_m2', 'info_reference_source', 'info_taxes_text', 'insulation_rule',
  'interim_for', 'invoice_from', 'invoice_to', 'labor_from_total', 'landlord_address', 'landlord_contact',
  'letter_salutation', 'logo_file', 'margin_bottom', 'margin_left', 'margin_right', 'margin_top', 'method',
  'mime_type', 'mode', 'month', 'monthly_info_elsewhere', 'new_building_first_use', 'new_devices_install',
  'next_idx', 'non_residential', 'ollama_model', 'ollama_url', 'op', 'opening_already_settled', 'opening_co2_cents',
  'opening_cost_cents', 'opening_emissions_kg', 'opening_invoiced_before_2023', 'opening_quantity',
  'operating_power', 'operating_power_basis', 'operating_power_general_id', 'operating_power_handling',
  'operating_power_item_id', 'operating_power_reported', 'own_appliances', 'paid_out_on', 'paper_file', 'paper_next',
  'paper_next_file', 'param_id', 'part', 'participants_limited', 'period_start_month', 'previous_supply',
  'print_adjust_suggestion', 'print_attachments', 'print_fold_marks', 'print_footer', 'print_letter', 'provisional',
  'quantity_unit', 'rating_factor', 'reason', 'reassessed', 'reference_kwh_per_m2', 'reference_source',
  'remote_readable', 'replaces_plant_id', 'request_id', 'requested_period', 'requested_year', 'restriction',
  'reverted_by', 'route', 'row_key', 'schema_steps', 'self_supply_kind', 'sent_on', 'separate_settlement',
  'service_area_m2', 'service_cost_item_id', 'service_emissions_kg', 'service_fuel_gross_cents',
  'service_fuel_net_cents', 'service_kg_per_m2', 'service_landlord_cents', 'service_landlord_permille',
  'service_self_landlord_cents', 'service_total_cents', 'service_units_count', 'service_users_total_approx',
  'service_users_total_cents', 'settle_period', 'settlement', 'sha256', 'share_permille', 'size_bytes', 'source',
  'source_date', 'statement_id', 'status', 'stock_unit', 'subject_table', 'supplier_billed_at', 'supply',
  'switch_announced_on', 'table_name', 'takes_over_stock', 'tight_market', 'tight_market_from', 'tight_market_to',
  'to', 'to_month', 'total_gross_cents', 'total_heat_kwh', 'units_limited', 'until_period', 'update_check',
  'update_dismissed', 'uploaded_at', 'usage', 'used_by_service', 'valid_from', 'value_json', 'value_unit',
  'volume_m3', 'warm_rent_average_2022_2024', 'water_consumption_pct', 'water_value',
]
const BACKLOG_SIZE = 230

describe('Verlauf: jede Spalte hat eine Beschriftung (#281)', () => {
  test('der Wächter sieht das Schema', () => {
    expect(columns.size).toBeGreaterThan(200)
    expect(columns).toContain('designated_month')
  })

  test('jede Spalte hat eine Beschriftung oder steht mit Grund in einer Ausnahmeliste', () => {
    const missing = [...columns].filter((c) => fieldLabel(c) === c && !Object.hasOwn(EXCEPTIONS, c) && !BACKLOG.includes(c))
    expect(missing, 'Beschriftung in FIELD_LABELS (journalView.ts) ergänzen').toEqual([])
  })

  test('die Ausnahmeliste wird nur kürzer: kein Eintrag mit Beschriftung, keiner ohne Spalte, keiner dazu', () => {
    const stale = [...BACKLOG, ...Object.keys(EXCEPTIONS)].filter((c) => !columns.has(c) || (fieldLabel(c) !== c && !Object.hasOwn(EXCEPTIONS, c)))
    expect(stale, 'beschriftet oder entfallen: aus der Liste streichen').toEqual([])
    expect(new Set(BACKLOG).size).toBe(BACKLOG.length)
    expect(BACKLOG.length).toBeLessThanOrEqual(BACKLOG_SIZE)
    for (const [c, reason] of Object.entries(EXCEPTIONS)) expect(reason.trim(), c).not.toBe('')
  })

  // #802, Durchsicht: Ende einer Dauerunterlage heißt im Verlauf wie im Formular (DocumentDrawer)
  test('„gilt dauerhaft“ und sein Ende heißen wie am Feld', () => {
    expect(fieldLabel('permanent')).toBe('Gilt dauerhaft')
    expect(fieldLabel('valid_until')).toBe('Gilt bis')
  })

  test('der Monat laut Verwendungszweck heißt wie am Feld', () => {
    expect(fieldLabel('designated_month')).toBe('Für Monat (laut Verwendungszweck)')
  })

  // #96 PR 2 (Entwurf B2, Release-Plan „FIELD_LABELS“): die Kopfangaben der Anlage V und das Kennzeichen am Mietverhältnis.
  test('die Kopfangaben der Anlage V heißen wie im Plan', () => {
    expect(columns).toContain('ground_tax_file_number')
    expect(columns).toContain('relative')
    expect(fieldLabel('ground_tax_file_number')).toBe('Aktenzeichen (Grundsteuer)')
    expect(fieldLabel('purchase_contract_on')).toBe('Kaufvertrag vom')
    expect(fieldLabel('ownership_transfer_on')).toBe('Eigentumsübergang am')
    expect(fieldLabel('building_application_on')).toBe('Bauantrag vom')
    expect(fieldLabel('completed_on')).toBe('Fertiggestellt am')
    expect(fieldLabel('relative')).toBe('An Angehörige zu Wohnzwecken vermietet')
  })
})

describe('Verlauf: die Verteilung nach § 82b EStDV (#262)', () => {
  test('beide Spalten heißen wie im Entwurf und im Formular', () => {
    expect(columns).toContain('spread_years')
    expect(columns).toContain('spread_rest_year')
    expect(fieldLabel('spread_years')).toBe('Für die Steuer verteilen (§ 82b EStDV)')
    expect(fieldLabel('spread_rest_year')).toBe('Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr')
  })
})

describe('Verlauf: Werte von Zahlungsweg und Umsatzsteuer (#945, #890)', () => {
  test('Zahlungsweg, Behandlung und Status stehen in Worten, nicht roh', () => {
    expect(formatValue('payment_method', 'lastschrift', 'tenancies')).toBe('Lastschrift (SEPA-Mandat)')
    expect(formatValue('treatment', 'parking', 'tenancy_vat')).toBe('Stellplatz mit Umsatzsteuer')
    expect(formatValue('treatment', 'opted', 'tenancy_vat')).toBe('mit Umsatzsteuer (Option)')
    expect(formatValue('treatment', 'exempt', 'tenancy_vat')).toBe('ohne Umsatzsteuer')
    expect(formatValue('status', 'smallBusiness', 'vat_status')).toBe('Kleinunternehmer (§ 19 UStG)')
    expect(formatValue('status', 'regular', 'property_vat_status')).toBe('Regelbesteuert')
    expect(formatValue('status', 'none', 'vat_status')).toBe('Keine Umsatzsteuer (nur steuerfreie Vermietung)')
  })
})

describe('Verlauf: Werte von Bezugszähler und Rest (#98)', () => {
  test('Aufzählungen und Ja/Nein stehen in Worten, nicht roh', () => {
    expect(formatValue('scope', 'common', 'meters')).toBe('einen Teil des Hauses')
    expect(formatValue('target_kind', 'selfUse', 'cost_item_meter_rest_subs')).toBe('Eigenanteil des Vermieters (privat)')
    expect(formatValue('target_key', 'direct', 'cost_item_meter_rest_subs')).toBe('Direktzuordnung')
    expect(formatValue('key', 'landlord', 'cost_item_meter_rest')).toBe('Vermieter trägt (abziehbar)')
    expect(formatValue('key', 'area', 'cost_item_meter_rest')).toBe('nach Wohnfläche')
    // #735: der Browser als Name, nicht als Kennung
    expect(formatValue('open_with', 'chrome', 'settings')).toBe('Google Chrome')
    expect(formatValue('key', 'standard', 'cost_item_meter_rest')).toBe('wie bisher (wie ohne Bezugszähler)')
    expect(formatValue('unit_ids_all', 1, 'cost_item_meter_rest')).toBe('ja')
    expect(formatValue('behind_all', 0, 'cost_item_meter_rest')).toBe('nein')
  })
})

// Integrationsdurchsicht S1 (Daten, #334): Häkchen am Mietverhältnis stehen im Verlauf als ja/nein, nicht als 1.
test('Verlauf: erste Miete bei Mietbeginn und an Angehörige vermietet als ja oder nein', () => {
  expect(formatValue('first_rent_at_start', 1)).toBe('ja')
  expect(formatValue('relative', 1)).toBe('ja')
  expect(formatValue('relative', 0)).toBe('nein')
  expect(formatValue('rent_due', 'dayOfMonth')).toBe('An einem festen Tag des Monats')
})

test('Verlauf: die Angaben der E-Rechnung stehen lesbar da (#189)', () => {
  // Nur an der Auswertung: `source` heißt an anderen Tabellen die Quelle eines Werts (Durchsicht)
  expect(fieldLabel('source', 'assessments')).toBe('Herkunft')
  expect(fieldLabel('source', 'law_overrides')).toBe('source')
  expect(formatValue('source', 'e-rechnung', 'assessments')).toBe('E-Rechnung')
  expect(formatValue('source', 'ki', 'assessments')).toBe('KI')
  expect(formatValue('labor_guessed', 1, 'assessment_lines')).toBe('ja')
  expect(formatValue('labor_guessed', 0, 'assessment_lines')).toBe('nein')
  expect(formatValue('e_invoice_notes', '["Bereits gezahlt: 10,00 €.","Korrigiert Rechnung R-1."]', 'assessments')).toBe('Bereits gezahlt: 10,00 €. Korrigiert Rechnung R-1.')
  expect(formatValue('e_invoice_notes', '[]', 'assessments')).toBe('keine')
  expect(formatValue('skipped_days', '[{"day":"2025-06-05"},{"day":"2025-06-08","pendingOnly":true}]', 'bank_imports')).toBe('05.06.2025, 08.06.2025')
  expect(formatValue('skipped_days', '[{"day":"2025-06-09","foreign":2,"rest":-4321},{"day":"2025-06-10","foreign":1,"done":true}]', 'bank_imports')).toBe('09.06.2025 (nur 2 Umsätze in fremder Währung), 10.06.2025 (nur ein Umsatz in fremder Währung, erledigt)')
  // #1403: Tage, die schon ein anderer Import gebracht hatte
  expect(formatValue('skipped_days', '[{"day":"2025-06-09","foreign":1},{"day":"2025-06-03","known":true},{"day":"2025-06-09","known":true}]', 'bank_imports')).toBe('09.06.2025 (nur ein Umsatz in fremder Währung); schon aus einem anderen Import vorhanden: 03.06.2025, 09.06.2025')
  expect(formatValue('skipped_days', '[{"day":"2025-06-03","known":true}]', 'bank_imports')).toBe('schon aus einem anderen Import vorhanden: 03.06.2025')
})

test('Verlauf: die Angaben zur Mieterhöhung stehen lesbar da (#191)', () => {
  expect(fieldLabel('reason', 'base_rents')).toBe('Art der Stufe')
  expect(formatValue('reason', 'modernization', 'base_rents')).toBe('Modernisierung (§§ 559 ff. BGB)')
  expect(fieldLabel('index_tenths')).toBe('Indexwert')
  expect(formatValue('index_tenths', 1061, 'base_rents')).toBe('106,1')
  expect(fieldLabel('rent_kind')).toBe('Art der Miete')
  expect(formatValue('rent_kind', 'staggered', 'tenancies')).toBe('Staffelmiete')
  expect(formatValue('rent_increase_excluded', 0, 'tenancies')).toBe('nein')
  expect(formatValue('rent_cap_reduced', 1, 'properties')).toBe('ja')
  expect(fieldLabel('status', 'rent_increases')).toBe('Stand')
  expect(formatValue('status', 'partial', 'rent_increases')).toBe('teilweise zugestimmt')
  expect(formatValue('kind', 'index', 'rent_increases')).toBe('Indexmiete')
})

// #712, Durchsicht S2: die Angabe zur zweiten Vorauszahlung als ja/nein, nicht als 0/1
test('#712: der Verlauf zeigt die Angabe zur zweiten Vorauszahlung als ja oder nein', () => {
  expect(formatValue('second_prepayment_covers_water', 1, 'heating_plants')).toBe('ja')
  expect(formatValue('second_prepayment_covers_water', 0, 'heating_plants')).toBe('nein')
})

describe('Monate und Zeiträume in den Einzelheiten (#764)', () => {
  test('ein Monat steht mit Namen, nie als Schlüssel', () => {
    expect(formatValue('from', '2026-09', 'base_rents')).toBe('September 2026')
    expect(formatValue('effective_from', '2027-02', 'rent_increases')).toBe('Februar 2027')
    expect(formatValue('index_month', '2026-10', 'base_rents')).toBe('Oktober 2026')
    expect(formatValue('designated_month', '2025-03', 'payments')).toBe('März 2025')
  })
  test('ein Tag bleibt ein Tag, ein Abrechnungszeitraum nennt seinen Beginn', () => {
    expect(formatValue('from', '2026-09-01', 'base_rents')).toBe('01.09.2026')
    expect(formatValue('period', '2025-01', 'closed_settlements')).toBe('ab Januar 2025')
  })
})

test('#790: der Vermerk zu „Gezahlte ansetzen“ hat einen Namen im Verlauf', () => {
  expect(tableLabel('prepayment_paid_choices')).toBe('Gezahlte Vorauszahlung beim Abschluss')
})

// Durchsicht S4 (#801): Die Ausstattung steht im Verlauf mit den Wörtern der Seite „Ausstattung & Wartung“.
test('Verlauf der Ausstattung: Felder und Werte wie im Fenster', () => {
  expect(fieldLabel('installed_on', 'equipment')).toBe('Eingebaut seit')
  expect(fieldLabel('quantity', 'equipment')).toBe('Anzahl')
  expect(fieldLabel('installed_on')).toBe('Eingebaut am')
  expect(fieldLabel('quantity')).toBe('Menge')
  expect(formatValue('kind', 'smokeAlarm', 'equipment')).toBe('Rauchwarnmelder')
  expect(formatValue('ownership', 'tenant', 'equipment')).toBe('Vom Mieter eingebaut')
  expect(formatValue('responsible', 'community', 'equipment')).toBe('Eigentümergemeinschaft')
  expect(formatValue('condition', 'poor', 'equipment')).toBe('Erneuerungsbedürftig')
  expect(formatValue('tenant_reimbursed', 1, 'equipment')).toBe('ja')
  expect(formatValue('tenant_reimbursed', 0, 'equipment')).toBe('nein')
  expect(formatValue('installed_on', '2016', 'equipment')).toBe('2016')
  expect(formatValue('quantity', 3, 'equipment')).toBe('3')
})

// Durchsicht K2: Der Verlauf nennt die Felder der Prüfungen und eigenen Termine so, wie sie in den Fenstern stehen.
test('Verlauf: Felder der Prüfungen und Termine wie in den Fenstern', () => {
  expect(fieldLabel('last_done_on', 'equipment_duty_settings')).toBe('Zuletzt erledigt am')
  expect(fieldLabel('due_override', 'equipment_duty_settings')).toBe('Termin laut Bescheid oder Prüfbuch')
  expect(fieldLabel('disabled_reason', 'equipment_duty_settings')).toBe('Grund')
  expect(fieldLabel('interval_months', 'equipment_duty_settings')).toBe('Eigener Abstand in Monaten')
  expect(fieldLabel('due_on', 'custom_reminders')).toBe('Am')
  expect(fieldLabel('repeat_months', 'custom_reminders')).toBe('Wiederholung')
  expect(formatValue('repeat_months', 12, 'custom_reminders')).toBe('Jährlich')
  expect(formatValue('repeat_months', 7, 'custom_reminders')).toBe('Alle 7 Monate')
  expect(formatValue('repeat_months', null, 'custom_reminders')).toBe('leer')
})

// #1147: Die Auswahl einer gespeicherten Ansicht steht als JSON in der Datenbank
test('Verlauf: gespeicherte Ansicht mit Bericht und Auswahl in Worten', () => {
  expect(fieldLabel('settings', 'report_views')).toBe('Auswahl')
  expect(formatValue('report', 'openItems', 'report_views')).toBe('Offene Posten')
  expect(formatValue('settings', JSON.stringify({ v: 1, properties: { kind: 'all' }, time: { kind: 'year', year: 2024 }, filters: ['item:rent', 'age:older'], choices: { items: true } }), 'report_views')).toBe('Alle Objekte, immer 2024, 2 Filter, mit einzelnen Posten')
  expect(formatValue('settings', 'x', 'report_views')).toBe('unlesbar')
})

// Durchsicht S2 (#801): Die Geräte einer Arbeit (Sammelerledigung) standen im Verlauf als „work_equipment“. Jede Tabelle,
// die das Journal kennt, hat einen Namen.
// Das Journal des Servers über einen Pfad in einer Variablen: vitest lädt es, die Typprüfung des Clients folgt ihm nicht.
const JOURNAL = new URL('../../server/src/db/journal.ts', import.meta.url).href
test('jede Tabelle des Journals hat einen Namen im Verlauf', async () => {
  const { TABLE_KINDS } = (await import(/* @vite-ignore */ JOURNAL)) as { TABLE_KINDS: Readonly<Record<string, string>> }
  expect(tableLabel('work_equipment')).toBe('Gerät einer Arbeit')
  expect(Object.keys(TABLE_KINDS).filter((t) => tableLabel(t) === t)).toEqual([])
})

test('#988: Ratenvereinbarung im Verlauf mit Namen, Betrag, Monat und Verfallklausel', () => {
  expect(tableLabel('installment_plans')).toBe('Ratenvereinbarung')
  expect(tableLabel('installment_plan_rates')).toBe('Rate einer Ratenvereinbarung')
  expect(tableLabel('installment_plan_months')).toBe('Monat einer Ratenvereinbarung')
  expect(fieldLabel('due_on', 'installment_plan_rates')).toBe('Fällig am')
  expect(fieldLabel('cents', 'installment_plan_rates')).toBe('Betrag')
  expect(fieldLabel('month', 'installment_plan_months')).toBe('Monat')
  expect(formatValue('cents', 15000, 'installment_plan_rates').replace(/\u00a0/g, ' ')).toBe('150,00 €')
  expect(formatValue('month', '2026-11', 'installment_plan_months')).toBe('November 2026')
  expect(formatValue('acceleration', 0, 'installment_plans')).toBe('nein')
  expect(formatValue('subject', 'arrears', 'installment_plans')).toBe('Mietrückstand')
})

test('Verlauf: Kleinreparatur, gezahlter Betrag und Jahresgrenze in Prozent (#982, Durchsicht)', () => {
  expect(fieldLabel('paid_cents', 'cost_item_small_repair')).toBe('Vom Mieter bezahlter Betrag')
  expect(formatValue('paid_cents', 5000, 'cost_item_small_repair')).toBe(fmtEuro(5000))
  expect(fieldLabel('year_percent_tenths')).toBe('Jahresgrenze in Prozent der Jahresmiete')
  expect(formatValue('year_percent_tenths', 65, 'tenancy_small_repair')).toBe('6,5 %')
})

// #893: Art und Stand einer Meldung lesbar, die Überschrift nennt die Meldung.
test('Meldung im Verlauf: Art „Meldung“ bzw. „Schaden“, Stand „abgelehnt oder zurückgezogen“, Überschrift', () => {
  expect(fieldLabel('kind', 'damages')).toBe('Art')
  expect(formatValue('kind', 'request', 'damages')).toBe('Meldung')
  expect(formatValue('kind', null, 'damages')).toBe('Schaden')
  expect(formatValue('status', 'declined', 'damages')).toBe('abgelehnt oder zurückgezogen')
  const change = { table: 'damages', op: 'insert', rowId: 'm1', changed: ['title', 'kind'], before: null, after: { title: 'Abfluss', kind: 'request' } } as unknown as JournalChange
  expect(changeTitle(change)).toBe('Meldung angelegt')
  expect(fieldLines(change).map((l) => [l.label, l.after])).toEqual([['Titel', 'Abfluss'], ['Art', 'Meldung']])
})

test('Schlüssel (#1198): die Überschrift nennt die Art, die Reihenfolge steht nicht da', () => {
  const change = {
    table: 'unit_lock_keys', op: 'update', changed: ['count', 'position'], refs: {},
    before: { id: 'k', unit_id: 'u', kind: 'Wohnungstür', count: 3, position: 0 }, after: { id: 'k', unit_id: 'u', kind: 'Wohnungstür', count: 4, position: 1 },
  } as unknown as Parameters<typeof changeTitle>[0]
  expect(changeTitle(change)).toBe('Schlüssel geändert: Wohnungstür')
  expect(fieldLines(change).map((l) => [l.label, l.before, l.after])).toEqual([['Anzahl', '3', '4']])
})
