// Der Verlauf (#318, Schritt 3): was der Server über eine Gruppe des Änderungsjournals liefert, und wie es
// lesbar wird. Die Spalten der Datenbank bekommen die Feldnamen der Oberfläche, wo es sie gibt; sonst steht der
// Spaltenname da. Logik ohne DOM, geprüft in journalView.test.ts.

import { fmtDate, fmtEuro } from './api'
import { DEPOSIT_FORM_LABELS, DEPOSIT_STATUS_LABELS, KEY_LABELS, METER_TYPE_LABELS, PROPERTY_KIND_LABELS } from './types'
import { COST_MODEL_LABELS, HEATING_MODEL_LABELS, RENT_DUE_LABELS } from './tenancyModel'
import { PAYMENT_KIND_LABELS } from './paymentForm'
import { DEMAND_LETTER_KINDS, DEMAND_LETTER_SETS } from '../../shared/demandLetterTexts.ts'
import { STORED_CLAIM_KIND_LABELS } from './tenantClaimForm'
import { monthLabel } from './monthText'
import { FINANCING_LABELS, LOAN_REPAYMENT_LABELS, LOAN_TERM_KIND_LABELS } from '../../shared/loans.ts'
import { DEPOSIT_KIND_LABELS, DEPOSIT_PURPOSE_LABELS } from './depositForm'
import { indexValueText, RENT_KIND_LABELS, RENT_REASON_LABELS } from './rentKindForm'
import { STATES } from '../../shared/states.ts'
import { BROWSER_LABELS } from '../../shared/browsers.ts'
import { UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { CONDITION_LABELS, OWNERSHIP_LABELS, RESPONSIBLE_LABELS } from '../../shared/equipment.ts'
import { DUTY_SPECS, EQUIPMENT_KINDS } from '../../shared/maintenance/catalog.ts'
import { LABOR_35A_LABELS } from '../../shared/labor35a.ts'
import { WORK_KIND_LABELS } from '../../shared/works.ts'
import { DAMAGE_CAUSE_LABELS, DAMAGE_INSURANCE_LABELS, DAMAGE_STATUS_LABELS } from '../../shared/damages.ts'
import { repeatOptions } from './dutyForm'
import type { JournalActor, JournalActorKind } from '../../shared/journal.ts'
import { reportTitle, settingsWords } from './reportViewState'
import { VAT_STATUS_OPTIONS } from './vatSettingsForm'
import { PAYMENT_METHOD_OPTIONS } from './paymentMethod'

export type JournalGroup = {
  // Die jüngste Gruppe des Eintrags; schrieb eine Anfrage in mehrere Gruppen, ist `firstId` die älteste (#318, Schritt 4).
  id: number
  firstId: number
  at: string
  method: string
  route: string
  description: string
  title: string
  // Die Objekte der Gruppe; `installationWide` heißt: betrifft alle (oder ein gelöschtes Objekt).
  propertyIds: string[]
  installationWide: boolean
  rows: number
  // Schritt 4: der Rücksprung, der den Eintrag zurückgenommen hat; eine Schranke (Backup, Vorversion, Umstieg); nur
  // lesbar (vor dem letzten Update oder vor einer Schranke).
  revertedBy: number | null
  barrier: 'restore' | 'priorVersion' | 'changeover' | null
  readOnly: boolean
  // Die neueste Gruppe überhaupt (Durchsicht von PR #439, K4): Nur dann gibt es „Rückgängig …“. Der oberste Eintrag der
  // Liste ist es nicht immer, denn sie zeigt nur das gewählte Objekt.
  newest: boolean
  // Der Auslöser (#1243), nur wenn es nicht der Mensch in Mietfuchs war.
  actor?: JournalActor
}

export type JournalChange = {
  id: number
  table: string
  key: Record<string, unknown>
  op: 'insert' | 'update' | 'delete'
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  changed: string[]
  // Bezeichnungen der Zeilen, auf die eine Spalte verweist, als `spalte=wert` → Name.
  refs: Record<string, string>
}

export type JournalDetail = JournalGroup & { changes: JournalChange[] }

// Was eine Tabelle für den Vermieter ist.
const DEMAND_KIND_LABELS = Object.fromEntries(DEMAND_LETTER_KINDS.map((k) => [k.id, k.label]))
const DEMAND_BLOCK_LABELS = Object.fromEntries(DEMAND_LETTER_SETS.rentReminder.blocks.map((b) => [b.id, b.label]))
const TABLE_LABELS: Record<string, string> = {
  properties: 'Objekt',
  units: 'Wohnung',
  tenancies: 'Mietverhältnis',
  cost_items: 'Kostenposition',
  meters: 'Zähler',
  readings: 'Ablesung',
  payments: 'Zahlung',
  deposit_entries: 'Kautionsbuchung',
  rent_increases: 'Mieterhöhung',
  rent_increase_rounds: 'Runde der Mieterhöhung',
  rent_increase_round_letters: 'Schreiben in einer Runde',
  bank_accounts: 'Bankkonto',
  bank_imports: 'Kontoauszug',
  bank_days: 'Buchungstag',
  bank_open_lines: 'Offener Umsatz',
  bank_refused_statements: 'Abgelehnter Auszug',
  bank_transactions: 'Kontoumsatz',
  bank_transaction_links: 'Zuordnung eines Kontoumsatzes',
  tenancy_payers: 'Zahler',
  person_history: 'Personenzahl',
  prepayments: 'Vorauszahlung',
  base_rents: 'Kaltmiete',
  flat_rates: 'Pauschale',
  heating_prepayments: 'Vorauszahlung Heizung',
  prepayment_overrides: 'Jahreskorrektur der Vorauszahlung',
  prepayment_paid_choices: 'Gezahlte Vorauszahlung beim Abschluss',
  cost_item_shares: 'Vereinbarter Anteil',
  cost_item_participants: 'Beteiligte Wohnung',
  cost_item_amounts: 'Einzelbetrag',
  cost_item_self_amounts: 'Eigenbetrag',
  cost_item_contract: 'Umlagevereinbarung',
  cost_item_caretaker: 'Vom Mieter als Hauswart erledigt',
  cost_item_financing: 'Zuordnung zur Finanzierung',
  cost_item_device: 'Art der Geräte (Schlüssel nach Geräten)',
  cost_item_key_agreed: 'Schlüssel nach Geräten vereinbart',
  cost_item_commercial_share: 'Vorwegabzug für Gewerbe',
  cost_sources: 'Aufgeteilte Rechnung',
  cost_item_meter_rest: 'Bezugszähler und Rest',
  cost_item_meter_rest_units: 'Empfänger des Rests',
  cost_item_meter_rest_behind: 'Zähler hinter dem Bezugszähler',
  cost_item_meter_rest_subs: 'Zwischenzähler',
  unit_no_connection: 'Ohne Anschluss',
  unit_usage_changes: 'Nutzungswechsel',
  unit_kind_changes: 'Art der Einheit ab Tag',
  unit_local_rents: 'Ortsübliche Miete',
  unit_vacancy_rents: 'Leerstandsmiete',
  unit_lock_keys: 'Schlüssel',
  property_lock_keys: 'Schlüssel',
  unit_features: 'Merkmal',
  tenancy_direct_charges: 'Direkt an Dritte gezahlt',
  tenancy_parking: 'Stellplatz',
  tenancy_parking_units: 'Zugeordneter Stellplatz',
  parking_rents: 'Miete des Stellplatzes',
  tenancy_caretaker_tasks: 'Hauswarttätigkeit',
  tenancy_caretaker_fees: 'Vergütung für Hauswarttätigkeiten',
  // #982: Kleinreparaturklausel am Mietverhältnis und die dem Mieter zugeordnete Reparatur an der Position.
  tenancy_small_repair: 'Kleinreparaturklausel',
  cost_item_small_repair: 'Kleinreparatur des Mieters',
  // #900: Schaden, Schlüssel, Mietrückstand aus einem anderen Programm, Sonstiges.
  tenant_claims: 'Forderung',
  claim_numbers: 'Nummer der Forderung',
  settings: 'Einstellungen',
  ai_slots: 'KI-Anbieter',
  closed_settlements: 'Abgeschlossene Abrechnung',
  closed_settlement_history: 'Früherer Abschluss',
  closed_heating_settlements: 'Abgeschlossene Heizkostenabrechnung',
  closed_heating_settlement_history: 'Früherer Abschluss der Heizkostenabrechnung',
  settlement_dispatches: 'Versand an einen Mieter',
  settlement_objections: 'Einwendung eines Mieters',
  supplementary_settlements: 'Nachberechnung',
  heating_plants: 'Heizanlage',
  heating_plant_units: 'Angeschlossene Wohnung',
  heating_periods: 'Heizperiode',
  fuel_deliveries: 'Lieferung',
  fuel_delivery_parts: 'Teilmenge',
  co2_statements: 'CO₂-Angaben',
  co2_tenant_reliefs: 'CO₂-Betrag je Mieter',
  co2_refunds: 'CO₂-Erstattung',
  uploads: 'Beleg',
  assessments: 'Auswertung eines Belegs',
  assessment_lines: 'Zeile einer Auswertung',
  law_overrides: 'Rechtswert',
  letter_texts: 'Text des Anschreibens',
  property_letter_texts: 'Text des Anschreibens (Objekt)',
  letter_adjust_rules: 'Vorgaben zur Anpassung der Vorauszahlung',
  property_letter_adjust_rules: 'Vorgaben zur Anpassung der Vorauszahlung (Objekt)',
  letter_dates: 'Termine des Anschreibens',
  property_letter_dates: 'Termine des Anschreibens (Objekt)',
  rent_letter_texts: 'Text des Schreibens zur Mieterhöhung',
  property_rent_letter_texts: 'Text des Schreibens zur Mieterhöhung (Objekt)',
  demand_letter_texts: 'Text der Zahlungserinnerung oder des Schreibens zur Forderung',
  property_demand_letter_texts: 'Text der Zahlungserinnerung oder des Schreibens zur Forderung (Objekt)',
  tenancy_letter_texts: 'Text des Anschreibens (Mieter)',
  tenancy_letter_adjustments: 'Anpassung im Anschreiben',
  period_changes: 'Wechsel des Abrechnungszeitraums',
  degree_day_values: 'Gradtagzahl',
  equipment: 'Gerät',
  equipment_units: 'Wohnung eines Energieausweises',
  equipment_duty_settings: 'Einstellung einer Prüfung',
  custom_reminders: 'Eigener Termin',
  report_views: 'Gespeicherte Ansicht',
  free_letter_templates: 'Briefvorlage',
  contractors: 'Dienstleister',
  filed_letters: 'Abgelegter Brief',
  works: 'Erledigte Arbeit',
  work_equipment: 'Gerät einer Arbeit',
  // Durchsicht S2: bisher ohne Namen (Wächter in journalView.test.ts).
  interim_reading_gaps: 'Fehlende Zwischenablesung',
  heating_period_changes: 'Wechsel der Heizperiode',
  heating_separate_spans: 'Zeitraum getrennter Heizkostenabrechnung',
  heating_self_spans: 'Zeitraum eigener Heizkostenabrechnung',
  heating_service_values: 'Wert des Ablesedienstes',
  heating_estimates: 'Geschätzter Verbrauch',
  // #891: die gespeicherte Schätzung des Betriebsstroms je Anlage und Heizperiode, ihre Geräte.
  operating_power_estimates: 'Schätzung des Betriebsstroms',
  operating_power_devices: 'Gerät der Betriebsstrom-Schätzung',
  heating_prepayment_overrides: 'Korrektur der Heizvorauszahlung',
  fuel_carry_frozen: 'Festgeschriebener Brennstoffübertrag',
  heating_monthly_info: 'Monatliche Verbrauchsinformation',
  documents: 'Dokument',
  document_folders: 'Ordner der Unterlagen',
  tenancy_letter_taken_steps: 'In die Staffel übernommen',
  tenancy_letter_offsets: 'Aufrechnung im Anschreiben gewählt',
  letter_offset_payments: 'Buchung aus der Aufrechnung',
  letter_design: 'Briefpapier',
  property_letter_designs: 'Briefpapier (Objekt)',
  work_cost_items: 'Kostenposition einer Arbeit',
  damages: 'Schaden',
  // Umsatzsteuer (#316, S1-4)
  vat_status: 'Status zur Umsatzsteuer',
  property_vat_status: 'Status zur Umsatzsteuer (Objekt)',
  tenancy_vat: 'Umsatzsteuer des Mietverhältnisses',
  tenancy_vat_confirmations: 'Bestätigung der Nutzung',
  tenancy_prepayment_invoiced: 'Rechnung über die Vorauszahlungen',
  issued_invoices: 'Ausgestellte Rechnung',
  // #1148: wie in der Karte „Darlehen“
  loans: 'Darlehen',
  loan_splits: 'Aufteilung eines Darlehens',
  loan_parts: 'Teil eines Darlehens',
  loan_terms: 'Konditionen eines Darlehens',
  loan_years: 'Jahreswerte eines Darlehens',
  loan_repayments: 'Sondertilgung, Tilgungszuschuss oder Ablösung',
  loan_files: 'Dokument eines Darlehens',
  // #988: wie im Fenster „Ratenvereinbarung“
  installment_plans: 'Ratenvereinbarung',
  installment_plan_rates: 'Rate einer Ratenvereinbarung',
  installment_plan_months: 'Monat einer Ratenvereinbarung',
}

// Die Beschriftungen der Felder, wie sie in den Formularen stehen.
const FIELD_LABELS: Record<string, string> = {
  // #1148: wie in den Fenstern des Darlehens; was dort anders heißt als sonst, steht unter seiner Tabelle
  loan_id: 'Darlehen', decision: 'Diese Position ist', new_loan_id: 'Neues Darlehen', first_payment_on: 'Erste Rate am', lender: 'Bank', split_id: 'Aufteilung', rate_milli: 'Sollzins', payment_cents: 'Rate (bei fester Tilgung: Tilgung ohne Zinsen)', repayment_kind: 'Art der Tilgung', fixed_until: 'Zinsbindung bis',
  interest_cents: 'Zinsen', principal_cents: 'Tilgung', balance_cents: 'Restschuld',
  // #1156
  feature: 'Merkmal',
  // #988: Ratenvereinbarung, wie im Fenster
  subject: 'Gegenstand',
  audience: 'Für wen',
  salutation: 'Anrede',
  body: 'Text',
  greeting: 'Gruß',
  document_id: 'Dokument',
  trade: 'Gewerk',
  emergency_phone: 'Notdienst',
  contact_person: 'Ansprechpartner',
  customer_number: 'Kundennummer',
  content: 'Inhalt',
  designation: 'Abrechnung oder Forderung',
  agreed_on: 'Vereinbart am',
  total_cents: 'Betrag',
  acceleration: 'Verfallklausel',
  plan_id: 'Ratenvereinbarung',
  // #982: Kleinreparaturklausel und Tag der Reparatur.
  per_repair_cents: 'Grenze je Reparatur',
  year_cents: 'Jahresgrenze',
  year_percent_tenths: 'Jahresgrenze in Prozent der Jahresmiete',
  year_basis: 'Jahresmiete',
  repaired_on: 'Repariert am',
  paid_cents: 'Bezahlter Betrag',
  // #947: Vorgaben zur Anpassung der Vorauszahlung, wie in der Vorlage des Anschreibens
  raise: 'Erhöhungen vorschlagen',
  lower: 'Senkungen vorschlagen',
  raise_min_cents: 'Erhöhung erst ab (€ im Monat)',
  lower_min_cents: 'Senkung erst ab (€ im Monat)',
  step_cents: 'Vorschlag runden auf',
  // #1038: Termine des Anschreibens, wie in der Vorlage
  credit_days: 'Erstattung nach Tagen',
  debit_days: 'Einzug per Lastschrift nach Tagen',
  adjust_from_months: 'Neue Vorauszahlung ab',
  // Umsatzsteuer (#316, S1-4), wie in den Formularen
  tax_number: 'Steuernummer',
  vat_id: 'USt-IdNr.',
  own_vat_entity: 'Eigener Status zur Umsatzsteuer',
  input_vat_cents: 'Enthaltene Umsatzsteuer',
  input_vat_by_rate: 'Umsatzsteuer je Satz',
  vat_cents: 'Darin Umsatzsteuer',
  opening_vat_cents: 'Umsatzsteuer des Anfangsbestands',
  treatment: 'Behandlung',
  on_top: 'Umsatzsteuer zuzüglich',
  amounts_basis: 'Beträge erfasst',
  opted_area_m2: 'Fläche mit Option',
  end_reason: 'Grund für das Ende',
  approved_on: 'Zustimmung des Finanzamts am',
  confirmed_on: 'Bestätigt am',
  code: 'Kurzzeichen',
  answer: 'Antwort',
  number: 'Rechnungsnummer',
  issued_at: 'Ausgestellt am',
  corrects: 'Berichtigt Rechnung',
  e_invoice: 'E-Rechnung',
  // Schäden (#801, PR 7), wie im Fenster „Schaden“; dazu der Verweis an Arbeit und Dokument
  damage_id: 'Zum Schaden',
  noticed_on: 'Bemerkt am',
  reported_by: 'Gemeldet von',
  insurance: 'Versicherung',
  // 15-%-Grenze am Objekt (#801, PR 7), wie im Formular „Objekt“
  building_acquisition_cost_cents: 'Anschaffungskosten des Gebäudes',
  acquisition_warn_percent: 'Warnen ab (% der Grenze)',
  // Kauf (#1148), wie im Formular „Objekt“
  purchase_price_cents: 'Kaufpreis gesamt',
  purchase_costs_cents: 'Kaufnebenkosten',
  rented_purchase_price_cents: 'Kaufpreis des vermieteten Teils',
  // Erledigte Arbeiten (#801, PR 5), wie im Fenster „Arbeit“
  contractor: 'Ausgeführt von',
  by_community: 'Durch die Gemeinschaft',
  work_id: 'Arbeit',
  // Prüfungen und eigene Termine (#801, PR 4), wie in den Fenstern „Prüfung einstellen“ und „Termin“
  equipment_id: 'Ausstattung',
  duty_key: 'Prüfung',
  interval_months: 'Eigener Abstand in Monaten',
  due_override: 'Termin laut Bescheid oder Prüfbuch',
  disabled_reason: 'Grund',
  last_done_on: 'Zuletzt erledigt am',
  last_due_month: 'Fälligkeitsmonat laut Prüfbuch',
  optimization_needed: 'Optimierungsbedarf festgestellt',
  due_on: 'Am',
  anchor_day: 'Tag im Monat',
  repeat_months: 'Wiederholung',
  done_on: 'Erledigt am',
  // Ausstattung (#801), wie im Seitenfenster
  manufacturer: 'Hersteller',
  // Einbau eines Zählers; an der Ausstattung „Eingebaut seit“ (TABLE_FIELD_LABELS).
  installed_on: 'Eingebaut am',
  // Menge einer Brennstofflieferung; an der Ausstattung „Anzahl“.
  quantity: 'Menge',
  count: 'Anzahl',
  removed_on: 'Ausgebaut am',
  replaces_id: 'Ersetzt',
  ownership: 'Eigentum',
  tenant_tenancy_id: 'Eingebaut von (Mietverhältnis)',
  tenant_reimbursed: 'Vom Vermieter erstattet',
  responsible: 'Zuständig für Prüfung und Wartung',
  condition: 'Zustand',
  answers: 'Antworten zu Prüfpflichten',
  report: 'Bericht',
  settings: 'Auswahl',
  // Dokumentenablage (#802)
  subject_label: 'Bezug',
  title: 'Titel',
  issued_invoice_number: 'Nummer der ausgestellten Rechnung',
  locked_until: 'Gesperrt bis',
  lock_rule: 'Grund der Sperre',
  retain_until: 'Aufbewahren bis',
  retain_rule: 'Grund der Aufbewahrung',
  in_tax_zip: 'In „Belege für die Steuer“ mitnehmen',
  // Unterlagen (#802, Entwurf 2026-12-05): Ordner, Belegnummer, „gilt dauerhaft“, Archivieren des Objekts
  folder_id: 'Ordner',
  parent_folder_id: 'Übergeordneter Ordner',
  serial: 'Belegnummer',
  permanent: 'Gilt dauerhaft',
  valid_until: 'Gilt bis',
  generated_ref: 'Von Mietfuchs erstellt',
  archived_on: 'Archiviert am',
  archive_reason: 'Grund des Archivierens',
  sale_contract_on: 'Tag des Kaufvertrags (Verkauf)',
  // E-Rechnung (#189)
  invoice_number: 'Rechnungsnummer',
  e_invoice_notes: 'Hinweise zur E-Rechnung',
  labor_guessed: 'Lohnanteil nur vorgeschlagen',
  print_payment_qr: 'QR-Code zum Bezahlen bei Nachzahlung',
  print_tenant_number: 'Mieternummer auf Brief und Aufstellung',
  print_landlord: 'Vermieter auf Berichten und Listen nennen',
  name: 'Bezeichnung',
  address: 'Adresse',
  kind: 'Art',
  area_m2: 'Wohnfläche (m²)',
  participates: 'Vermietet',
  self_used: 'Selbst genutzt',
  self_persons: 'Personen (selbst genutzt)',
  mea: 'Miteigentumsanteil',
  rooms: 'Zimmer',
  floor: 'Lage',
  notes: 'Notizen',
  note: 'Notiz',
  loan_statements_later: 'Jahresauszüge der Bank: Frage wieder ab',
  desktop_hint_dismissed: 'Hinweis aufs Programmfenster ausgeblendet (Version)',
  open_with: 'Mietfuchs öffnen mit',
  tenant_name: 'Mieter',
  tenant_number: 'Mieternummer',
  payment_method: 'Zahlungsweg',
  persons: 'Personen',
  start: 'Einzug',
  end: 'Auszug',
  returned_on: 'Wohnung zurückerhalten am',
  email: 'E-Mail',
  phone: 'Telefon',
  correspondence_address: 'Anschrift für den Schriftverkehr',
  iban: 'IBAN',
  contract_date: 'Mietvertrag vom',
  deposit_cents: 'Kaution',
  deposit_status: 'Stand der Kaution',
  deposit_form: 'Form der Sicherheit',
  // Mieterhöhung (#191)
  rent_kind: 'Art der Miete',
  rent_increase_excluded: 'Vertrag schließt Mieterhöhungen aus',
  rent_cap_reduced: 'Kappungsgrenzen-Verordnung',
  index_month: 'Indexmonat',
  index_tenths: 'Indexwert',
  index_base: 'Basisjahr des Index',
  created_on: 'Erstellt am',
  received_on: 'Zugang beim Mieter',
  effective_from: 'Neue Miete ab',
  from_cents: 'Bisherige Miete',
  to_cents: 'Neue Miete',
  basis: 'Grundlage (eingefroren)',
  agreed_cents: 'Zugestimmte Miete',
  decided_on: 'Antwort des Mieters am',
  deposit_hold_cents: 'Einbehalt',
  // #704: der Teil der eigenen Anpassung für Heizung und Warmwasser
  heating_cents: 'davon für Heizung und Warmwasser',
  // #712: an der Heizanlage, was die zweite Vorauszahlung deckt
  second_prepayment_covers_water: 'Zweite Vorauszahlung deckt auch Wasser/Abwasser',
  deposit_hold_note: 'Grund für den Einbehalt',
  purpose: 'Verrechnet mit',
  payment_id: 'Zahlung im Mietkonto',
  cost_model: 'Betriebskosten',
  heating_model: 'Heizkosten',
  category: 'Kostenart',
  description: 'Beschreibung',
  vendor: 'Rechnungssteller',
  amount_cents: 'Betrag',
  key: 'Umlageschlüssel',
  labor_35a_cents: 'Lohnanteil (§ 35a EStG)',
  labor_35a_kind: 'Art der Arbeitskosten (§ 35a EStG)',
  invoice_file: 'Beleg',
  period: 'Abrechnungszeitraum',
  service_from: 'Leistung von',
  service_to: 'Leistung bis',
  service_start: 'Leistungsbeginn (ohne Ende)',
  by_payment: 'Nach Zahlung gebucht',
  tax_year: 'Jahr der Zahlung',
  paid_on: 'Bezahlt am',
  // #262: die Verteilung nach § 82b EStDV an der Position und ihr vorzeitiges Ende am Objekt (Abs. 2)
  spread_years: 'Für die Steuer verteilen (§ 82b EStDV)',
  spread_rest_year: 'Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr',
  source_id: 'Aufgeteilte Rechnung',
  rule: 'Aufteilung',
  type: 'Zählertyp',
  meter_number: 'Zählernummer',
  market_location: 'Marktlokation',
  unit: 'Einheit',
  unit_id: 'Wohnung',
  meter_id: 'Zähler',
  tenancy_id: 'Mietverhältnis',
  increase_id: 'Mieterhöhung',
  round_id: 'Runde der Mieterhöhung',
  // #281: an der Zahlung, wie das Monatsfeld im Mietkonto
  designated_month: 'Für Monat (laut Verwendungszweck)',
  // #763: die bestimmte Abrechnung einer Zahlung, wie das Feld im Mietkonto; die Antwort beim Einlesen eines Kontoauszugs
  designated_settlement: 'Für Abrechnung',
  designated_claim: 'Für Forderung',
  // #900: an der Forderung, ob Zahlungen darauf in der Steuer als Einnahme zählen.
  taxable: 'Zahlungen zählen als Einnahme',
  designated_component: 'Getilgt wird',
  benefits_confirmed_on: 'Bezug von Bürgergeld oder Sozialhilfe verneint am',
  answer_tenancy_id: 'Beim Einlesen beantwortet: Mietverhältnis',
  answer_as: 'Beim Einlesen beantwortet: Art',
  // #96 PR 2: Kopf der Anlage V am Objekt und am Mietverhältnis, wie im Formular
  ground_tax_file_number: 'Aktenzeichen (Grundsteuer)',
  purchase_contract_on: 'Kaufvertrag vom',
  ownership_transfer_on: 'Eigentumsübergang am',
  building_application_on: 'Bauantrag vom',
  completed_on: 'Fertiggestellt am',
  relative: 'An Angehörige zu Wohnzwecken vermietet',
  // #334: Fälligkeit der Miete am Mietverhältnis, wie im Formular
  rent_due: 'Fälligkeit der Miete',
  rent_due_day: 'Tag des Monats',
  first_rent_at_start: 'Erste Miete schon bei Mietbeginn fällig',
  date: 'Datum',
  value: 'Wert',
  replacement: 'Zählerwechsel',
  old_end_value: 'Endstand des alten Zählers',
  two_tariffs: 'Zwei Tarife (HT und NT)',
  low_value: 'davon NT',
  old_end_low_value: 'Endstand des alten Zählers, davon NT',
  estimate_reason: 'Begründung der Schätzung',
  monthly_cents: 'Monatsbetrag',
  // #830: Art der Hauswarttätigkeit des Mieters
  task: 'Tätigkeit',
  from: 'Ab',
  until: 'Bis',
  percent: 'Anteil (%)',
  landlord_name: 'Vermieter',
  payment_deadline_days: 'Zahlungsfrist (Tage)',
  closed_at: 'Abgeschlossen am',
  sent_at: 'Versandt am',
  own_date: 'Eigenes Versanddatum',
  closed_id: 'Abrechnung',
  history_id: 'Frühere Abrechnung',
  heating_closed_id: 'Heizkostenabrechnung',
  heating_history_id: 'Frühere Heizkostenabrechnung',
  delivery: 'Wie zugestellt',
  reopened_at: 'Wieder geöffnet am',
  original_name: 'Dateiname',
  year: 'Jahr',
  invoice_date: 'Rechnungsdatum',
  label: 'Bezeichnung',
  calibrated_until: 'Geeicht bis',
  scope: 'Zähler für',
  reference_meter_id: 'Bezugszähler',
  unit_ids_all: 'Rest an alle Teilnehmer',
  behind_all: 'Alle Zähler der Wohnungen dahinter',
  target_kind: 'Ziel des Zwischenzählers',
  target_key: 'Schlüssel des Ziels',
  target_unit_ids: 'Wohnungen des Ziels',
  state: 'Bundesland',
  heating_plant_id: 'Heizanlage',
  plant_id: 'Heizanlage',
  // #946: Schalter am Objekt.
  combine_same_category: 'Positionen gleicher Kostenart zusammenfassen',
  // #1119: am Objekt.
  rent_elsewhere_from: 'Mieten in einem anderen Programm ab',
  // #891: Schätzung des Betriebsstroms und ihre Geräte.
  general_item_id: 'Stromrechnung',
  deduction_id: 'Abzug vom Allgemeinstrom',
  bill_kwh: 'kWh laut Stromrechnung',
  heating_days: 'Heiztage',
  measured_kwh: 'Gemessene kWh',
  own_cents: 'Eigener Betrag',
  estimate_id: 'Schätzung',
  position: 'Reihenfolge',
  watts: 'Leistung (Watt)',
  hours_per_day: 'Stunden am Tag',
  days: 'Tage',
  cost_item_id: 'Kostenposition',
  direct_unit_id: 'Direkt zugeordnet',
  // Zimmer einer Wohnung (#573)
  parent_unit_id: 'Liegt als Zimmer in der Wohnung',
  room_split: 'Zähler der Wohnung auf die Zimmer nach',
  includes_water: 'Betrag enthält auch Kaltwasser und Abwasser',
  meter_type: 'Zählertyp',
  // #801: die Art der Geräte beim Schlüssel nach Geräten (cost_item_device)
  device_kind: 'Art der Geräte',
  // #1015: Vorwegabzug für Gewerbe (cost_item_commercial_share)
  basis_points: 'Anteil (Hundertstel Prozent)',
  heating_part: 'Teil der Heizkosten',
  energy: 'Energieträger',
  block: 'Baustein',
  text: 'Text',
  // KI-Anbieter (ai_slots), wie in der Karte „KI-Belegauswertung“
  slot: 'Platz',
  provider: 'Anbieter',
  preset: 'Vorlage',
  url: 'Adresse',
  model: 'Modell',
  vision: 'Versteht Bilder',
  consent_url: 'Bestätigt für die Adresse',
  consent_model: 'Bestätigt für das Modell',
  consent_date: 'Bestätigt am',
  // Kontoauszug (#188)
  other_id: 'Kontokennung',
  rental_confirmed_at: 'Nur für die Vermietung bestätigt am',
  account_id: 'Konto',
  file_sha256: 'Prüfsumme der Datei',
  file_name: 'Dateiname',
  inner_name: 'Datei im ZIP',
  format: 'Format',
  from_date: 'Von',
  to_date: 'Bis',
  opening_balance_cents: 'Anfangssaldo',
  closing_balance_cents: 'Endsaldo',
  imported_at: 'Eingelesen am',
  skipped_days: 'Ausgelassene Tage',
  fingerprint_version: 'Fassung des Fingerabdrucks',
  import_id: 'Import',
  entry_count: 'Anzahl der Umsätze',
  same_as_import_id: 'Dieselbe Zahlung wie in Import',
  line_key: 'Stelle in der Datei',
  line_count: 'Anzahl gleicher Umsätze',
  credit_cents: 'Eingänge',
  debit_cents: 'Ausgänge',
  booking_date: 'Buchungstag',
  value_date: 'Wertstellung',
  counterparty_name: 'Gegenseite',
  counterparty_iban: 'IBAN der Gegenseite',
  ultimate_party_name: 'Abweichender Zahler',
  bank_reference: 'Bankreferenz',
  end_to_end_id: 'Ende-zu-Ende-Referenz',
  reversal: 'Rücklastschrift',
  fingerprint: 'Fingerabdruck',
  batch_reference: 'Referenz der Sammelbuchung',
  batch_part: 'Posten der Sammelbuchung',
  batch_parts: 'Posten insgesamt',
  batch_total_cents: 'Betrag der Sammelbuchung',
  set_aside: 'Beiseitegelegt',
  transaction_id: 'Kontoumsatz',
  deposit_entry_id: 'Kautionsbuchung',
  created: 'Aus dem Umsatz angelegt',
}

// Werte von Aufzählungen mit den Beschriftungen der Oberfläche (K4). Je Spalte, denn „settlement“ heißt bei
// einer Zahlung etwas anderes als beim Mietmodell.
const asLabels = (labels: Record<string, string>): Record<string, string> => labels
const STATE_LABELS = Object.fromEntries(STATES.map((s) => [s.code, s.name]))
const ENUM_LABELS: Record<string, Record<string, string>> = {
  key: asLabels(KEY_LABELS),
  labor_35a_kind: LABOR_35A_LABELS,
  type: asLabels(METER_TYPE_LABELS),
  meter_type: asLabels(METER_TYPE_LABELS),
  device_kind: Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k.kind, k.label])),
  cost_model: asLabels(COST_MODEL_LABELS),
  heating_model: asLabels(HEATING_MODEL_LABELS),
  rent_due: asLabels(RENT_DUE_LABELS),
  deposit_status: asLabels(DEPOSIT_STATUS_LABELS),
  deposit_form: asLabels(DEPOSIT_FORM_LABELS),
  rent_kind: asLabels(RENT_KIND_LABELS),
  purpose: asLabels(DEPOSIT_PURPOSE_LABELS),
  state: STATE_LABELS,
  scope: { common: 'einen Teil des Hauses', property: 'das ganze Haus' },
}
// Spalten, deren Aufzählung je Tabelle verschieden ist.
const TABLE_ENUM_LABELS: Record<string, Record<string, Record<string, string>>> = {
  settlement_objections: { status: { open: 'offen', done: 'erledigt' } },
  // #801: Art, Eigentum, Zuständigkeit und Zustand wie im Fenster „Ausstattung“.
  equipment: {
    kind: Object.fromEntries(EQUIPMENT_KINDS.map((k) => [k.kind, k.label])),
    ownership: asLabels(OWNERSHIP_LABELS),
    responsible: asLabels(RESPONSIBLE_LABELS),
    condition: asLabels(CONDITION_LABELS),
  },
  equipment_duty_settings: { duty_key: Object.fromEntries(Object.entries(DUTY_SPECS).map(([k, v]) => [k, v.title])) },
  works: { kind: asLabels(WORK_KIND_LABELS), duty_key: Object.fromEntries(Object.entries(DUTY_SPECS).map(([k, v]) => [k, v.title])) },
  // #801, PR 7: wie im Fenster „Schaden“.
  free_letter_templates: { audience: { tenant: 'Mieter', contractor: 'Dienstleister' } },
  damages: { cause: asLabels(DAMAGE_CAUSE_LABELS), insurance: asLabels(DAMAGE_INSURANCE_LABELS), status: asLabels(DAMAGE_STATUS_LABELS), kind: { request: 'Meldung' } },
  payments: { kind: asLabels(PAYMENT_KIND_LABELS), designated_component: { baseRent: 'Grundmiete' } },
  deposit_entries: { kind: asLabels(DEPOSIT_KIND_LABELS) },
  loan_terms: { repayment_kind: asLabels(LOAN_TERM_KIND_LABELS) },
  loan_repayments: { kind: asLabels(LOAN_REPAYMENT_LABELS) },
  cost_item_financing: { decision: asLabels(FINANCING_LABELS) },
  installment_plans: { subject: { settlement: 'Nachzahlung aus einer Abrechnung', arrears: 'Mietrückstand', claim: 'Sonstige Forderung' } },
  base_rents: { reason: asLabels(RENT_REASON_LABELS) },
  rent_increases: {
    kind: { comparison: 'Vergleichsmiete', index: 'Indexmiete' },
    status: { draft: 'Entwurf', sent: 'versandt', agreed: 'zugestimmt', partial: 'teilweise zugestimmt', refused: 'abgelehnt', withdrawn: 'zurückgezogen' },
  },
  demand_letter_texts: { kind: DEMAND_KIND_LABELS, block: DEMAND_BLOCK_LABELS },
  property_demand_letter_texts: { kind: DEMAND_KIND_LABELS, block: DEMAND_BLOCK_LABELS },
  bank_accounts: { kind: { mixed: 'Mischkonto', rental: 'nur für die Vermietung' } },
  bank_transactions: { purpose: {}, set_aside: { transfer: 'Umbuchung zwischen eigenen Konten', notRental: 'gehört nicht zur Vermietung', other: 'anderer Grund' }, answer_as: { rent: 'Miete', deposit: 'Kaution' } },
  properties: { kind: asLabels(PROPERTY_KIND_LABELS) },
  tenancy_small_repair: { year_basis: { cold: 'Nettokaltmiete', gross: 'Miete samt Vorauszahlungen' } },
  tenant_claims: { kind: STORED_CLAIM_KIND_LABELS },
  // #945: wie in der Auswahl „Zahlungsweg“; ohne Angabe (NULL) ist es Überweisung.
  tenancies: { payment_method: Object.fromEntries(PAYMENT_METHOD_OPTIONS.map((o) => [o.value, o.label])) },
  units: { kind: asLabels(UNIT_KIND_LABELS) },
  // Umsatzsteuer (#316, #890): Behandlung je Stufe des Mietverhältnisses, Status wie in den Einstellungen.
  tenancy_vat: { treatment: { exempt: 'ohne Umsatzsteuer', opted: 'mit Umsatzsteuer (Option)', parking: 'Stellplatz mit Umsatzsteuer' } },
  vat_status: { status: Object.fromEntries(VAT_STATUS_OPTIONS.map((o) => [o.value, o.label])) },
  property_vat_status: { status: Object.fromEntries(VAT_STATUS_OPTIONS.map((o) => [o.value, o.label])) },
  unit_kind_changes: { kind: asLabels(UNIT_KIND_LABELS) },
  settings: { open_with: BROWSER_LABELS },
  cost_sources: { rule: { days: 'Nach Tagen je Abrechnungszeitraum' } },
  // #1015: Vorwegabzug für Gewerbe
  cost_item_commercial_share: { mode: { amount: 'fester Betrag', percent: 'Prozentsatz' } },
  cost_items: { room_split: { area: 'Fläche', persons: 'Personentagen' } },
  assessments: { source: { ki: 'KI', 'e-rechnung': 'E-Rechnung' } },
  // Bezugszähler und Rest (#98): der Rest hat zusätzlich zwei Ziele beim Vermieter.
  cost_item_meter_rest: { key: { area: KEY_LABELS.area, persons: KEY_LABELS.persons, units: KEY_LABELS.units, meter: 'im Verhältnis der Zähler', landlord: 'Vermieter trägt (abziehbar)', selfUse: 'Eigenanteil des Vermieters (privat)', standard: 'wie bisher (wie ohne Bezugszähler)' } },
  cost_item_meter_rest_subs: {
    target_kind: { landlord: 'Vermieter trägt (abziehbar)', selfUse: 'Eigenanteil des Vermieters (privat)', excluded: 'zählt in dieser Position nicht', group: 'auf eine Gruppe von Wohnungen' },
    target_key: { area: KEY_LABELS.area, persons: KEY_LABELS.persons, units: KEY_LABELS.units, direct: KEY_LABELS.direct },
  },
}

const BOOLEAN_COLUMNS = new Set(['by_payment', 'includes_water', 'labor_guessed', 'participates', 'self_used', 'replacement', 'vision', 'participants_limited', 'units_limited', 'estimated', 'unit_ids_all', 'behind_all', 'relative', 'first_rent_at_start', 'reversal', 'created', 'rent_increase_excluded', 'rent_cap_reduced', 'second_prepayment_covers_water', 'raise', 'lower', 'tenant_reimbursed', 'optimization_needed', 'by_community', 'acceleration', 'own_date'])

export const tableLabel = (table: string): string => TABLE_LABELS[table] ?? table
// Spalten, die je Tabelle etwas anderes bedeuten: `source` ist an der Auswertung die Herkunft (KI oder E-Rechnung, #189),
// an Rechtswert und ortsüblicher Miete die Quelle des Werts.
const TABLE_FIELD_LABELS: Record<string, Record<string, string>> = {
  settlement_objections: { received_on: 'Eingegangen am' },
  assessments: { source: 'Herkunft' },
  bank_transactions: { purpose: 'Verwendungszweck' },
  base_rents: { reason: 'Art der Stufe' },
  rent_increases: { status: 'Stand', kind: 'Art' },
  // #316: Art der Einheit, ihre Staffel ab Tag.
  units: { kind: 'Art der Einheit', address: 'Anschrift (Eingang)' },
  unit_kind_changes: { kind: 'Art der Einheit' },
  equipment: { installed_on: 'Eingebaut seit', quantity: 'Anzahl' },
  works: { done_on: 'Am', kind: 'Art der Arbeit', equipment_id: 'Gerät' },
  operating_power_estimates: { period: 'Heizperiode', basis: 'Grundlage' },
  // #988: `month` und `cents` nur hier beschriftet; an anderen Tabellen bedeuten sie anderes.
  installment_plan_rates: { due_on: 'Fällig am', cents: 'Betrag' },
  installment_plan_months: { month: 'Monat', cents: 'Offene Miete' },
  // #1148: wie in den Fenstern des Darlehens
  loans: { label: 'Bezeichnung', iban: 'IBAN des Darlehenskontos', amount_cents: 'Darlehensbetrag', paid_out_on: 'Ausgezahlt am', ends_on: 'Ende des Darlehens' },
  loan_splits: { valid_from: 'Gilt ab' },
  loan_parts: { amount_cents: 'Betrag des Teils', unit_id: 'Wohnung' },
  loan_terms: { valid_from: 'Gilt ab' },
  loan_years: { year: 'Jahr' },
  loan_repayments: { kind: 'Art', date: 'Datum', amount_cents: 'Betrag' },
  loan_files: { file: 'Datei', year: 'Jahresauszug für' },
  // #982: an der Kleinreparatur ist der Tag der Zahlung der des Mieters.
  cost_item_small_repair: { paid_on: 'Vom Mieter bezahlt am', paid_cents: 'Vom Mieter bezahlter Betrag' },
  cost_item_commercial_share: { mode: 'Vorwegabzug als' },
  custom_reminders: { damage_id: 'Zur Meldung oder zum Schaden' },
  contractors: { name: 'Name' },
  damages: { contractor: 'Beauftragt', title: 'Titel', status: 'Stand', cause: 'Ursache', equipment_id: 'Gerät', tenancy_id: 'Mietverhältnis', kind: 'Art' },
  free_letter_templates: { name: 'Name', subject: 'Betreff', body: 'Text' },
  filed_letters: { content: 'Brief' },
  claim_numbers: { number: 'Nummer', tenancy_id: 'Mietverhältnis' },
  tenant_claims: { date: 'Tag der Forderung', reason: 'Grund', damage_id: 'Schaden', tenancy_id: 'Mietverhältnis' },
}
// Ein abgelegter Brief (#1226) in einer Zeile: sein Betreff, der Rest steht im Brief
function filedLetterWords(value: unknown): string {
  try {
    const c: unknown = typeof value === 'string' ? JSON.parse(value) : value
    if (c !== null && typeof c === 'object' && 'subject' in c && typeof c.subject === 'string') return `„${c.subject}“`
  } catch { /* unlesbar */ }
  return 'unlesbar'
}
export const fieldLabel = (column: string, table?: string): string => (table ? TABLE_FIELD_LABELS[table]?.[column] : undefined) ?? FIELD_LABELS[column] ?? column

const OP_LABELS: Record<JournalChange['op'], string> = { insert: 'angelegt', update: 'geändert', delete: 'gelöscht' }
export const opLabel = (op: JournalChange['op']): string => OP_LABELS[op]

// Spalten, die nur Verweise oder Buchführung sind und in den Einzelheiten nicht stehen müssen.
const HIDDEN = new Set(['id', 'property_id'])
// Zu welchem Abschluss eine Zeile gehört (`closingRef` in schema.ts, #699): nur Kennungen, die sich nicht benennen lassen.
const CLOSING_REFS = new Set(['closed_id', 'history_id', 'heating_closed_id', 'heating_history_id'])
const LOCK_KEY_TABLES = new Set(['unit_lock_keys', 'property_lock_keys'])

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
// Spalten mit einem Monat als 'JJJJ-MM' (#764); `period` ist der Beginn eines Abrechnungszeitraums.
const ISO_MONTH = /^\d{4}-\d{2}$/
const MONTH_COLUMNS = new Set(['from', 'effective_from', 'index_month', 'designated_month', 'from_month', 'period'])
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const isOmitted = (value: unknown): boolean => value !== null && typeof value === 'object' && '$omitted' in value
const isBlob = (value: unknown): boolean => value !== null && typeof value === 'object' && '$blob' in value

// Die Hinweise einer E-Rechnung (#189) stehen als JSON-Liste in der Spalte; gezeigt werden die Sätze.
function notesText(raw: string): string {
  try {
    const list: unknown = JSON.parse(raw)
    if (Array.isArray(list)) return list.length === 0 ? 'keine' : list.map(String).join(' ')
  } catch {
    // kein JSON: wie es dasteht
  }
  return raw
}

// Ausgelassene Tage einer Datei der Bank (#1018), als JSON-Liste mit `day`. Mit `foreign` (#1387) ist der Tag eingelesen, nur
// Umsätze in fremder Währung fehlen. Mit `known` (#1403) hatte ihn schon ein anderer Import gebracht.
function skippedDaysWords(value: string): string {
  try {
    const days = JSON.parse(value) as { day: string; foreign?: number; done?: true; known?: true }[]
    const known = days.filter((d) => d.known).map((d) => fmtDate(d.day))
    const left = days.filter((d) => !d.known).map((d) => `${fmtDate(d.day)}${d.foreign ? ` (nur ${d.foreign === 1 ? 'ein Umsatz' : `${d.foreign} Umsätze`} in fremder Währung${d.done ? ', erledigt' : ''})` : ''}`).join(', ')
    return [left, known.length > 0 ? `schon aus einem anderen Import vorhanden: ${known.join(', ')}` : ''].filter(Boolean).join('; ') || value
  } catch {
    return value
  }
}

// `table` und `refs` sind optional, damit sich ein einzelner Wert auch ohne Zusammenhang lesen lässt.
export function formatValue(column: string, value: unknown, table?: string, refs?: Record<string, string>): string {
  // Meldungen (#893): ohne Art ist der Eintrag ein Schaden.
  if ((value === null || value === undefined) && column === 'kind' && table === 'damages') return 'Schaden'
  if (value === null || value === undefined || value === '') return 'leer'
  if (isOmitted(value)) return 'eingefrorener Stand (nicht im Verlauf)'
  if (isBlob(value)) return 'Binärdaten'
  const ref = refs?.[`${column}=${String(value)}`]
  if (ref) return ref
  if (typeof value === 'number' && column.endsWith('_cents')) return fmtEuro(value)
  // #988: Raten und Monate einer Ratenvereinbarung tragen ihren Betrag in `cents`, den Monat in `month`.
  if (typeof value === 'number' && column === 'cents' && table?.startsWith('installment_plan_')) return fmtEuro(value)
  if (typeof value === 'string' && column === 'month' && table === 'installment_plan_months' && ISO_MONTH.test(value)) return monthLabel(value)
  if (typeof value === 'number' && BOOLEAN_COLUMNS.has(column)) return value ? 'ja' : 'nein'
  // Der Indexwert einer Stufe (#191) steht in Zehnteln.
  if (typeof value === 'number' && column === 'index_tenths') return indexValueText(value / 10)
  // Der Sollzins eines Darlehens (#1148) steht in Tausendstel Prozent.
  if (typeof value === 'number' && column === 'rate_milli') return `${(value / 1000).toLocaleString('de-DE', { maximumFractionDigits: 3 })} %`
  // Eine Jahreszahl ohne Tausenderpunkt
  if (typeof value === 'number' && column === 'year' && table?.startsWith('loan_')) return String(value)
  // Die Jahresgrenze der Kleinreparaturklausel (#982) steht in Zehntelprozent.
  if (typeof value === 'number' && column === 'year_percent_tenths') return `${(value / 10).toLocaleString('de-DE')} %`
  // Die Wiederholung eines eigenen Termins wie in seinem Fenster (Durchsicht K2).
  if (typeof value === 'number' && column === 'repeat_months') return repeatOptions(String(value)).find((o) => o.value === String(value))?.label ?? String(value)
  if (column === 'content' && table === 'filed_letters') return filedLetterWords(value)
  if (column === 'report' && table === 'report_views') return reportTitle(String(value))
  if (column === 'settings' && table === 'report_views' && typeof value === 'string') return settingsWords(value)
  if (column === 'e_invoice_notes' && typeof value === 'string') return notesText(value)
  if (column === 'skipped_days' && typeof value === 'string') return skippedDaysWords(value)
  if (typeof value === 'string' && ISO_MONTH.test(value) && MONTH_COLUMNS.has(column)) return column === 'period' ? `ab ${monthLabel(value)}` : monthLabel(value)
  if (typeof value === 'string') {
    const labels = (table ? TABLE_ENUM_LABELS[table]?.[column] : undefined) ?? ENUM_LABELS[column]
    const label = labels?.[value]
    if (label) return label
    if (ISO_DAY.test(value)) return fmtDate(value)
    if (ISO_TIME.test(value)) return journalWhen(value)
  }
  if (typeof value === 'number') return value.toLocaleString('de-DE')
  return String(value)
}

export type FieldLine = { column: string, label: string, before: string | null, after: string | null }

// Die Felder einer Änderung: bei einer Änderung nur die geänderten mit alt und neu, beim Anlegen und Löschen die
// ausgefüllten.
export function fieldLines(change: JournalChange): FieldLine[] {
  // Die Reihenfolge der Schlüssel ist nur die der Eingabe (#1198); welcher es ist, sagt die Überschrift
  const columns = change.changed.filter((c) => !HIDDEN.has(c) && !CLOSING_REFS.has(c) && !(c === 'position' && LOCK_KEY_TABLES.has(change.table)))
  const lines: FieldLine[] = []
  for (const column of columns) {
    const before = change.before?.[column] ?? null
    const after = change.after?.[column] ?? null
    if (change.op !== 'update' && (before ?? after) === null) continue
    lines.push({
      column,
      label: fieldLabel(column, change.table),
      before: change.op === 'insert' ? null : formatValue(column, before, change.table, change.refs),
      after: change.op === 'delete' ? null : formatValue(column, after, change.table, change.refs),
    })
  }
  return lines
}

// Die Überschrift einer Änderung in den Einzelheiten: „Mietverhältnis gelöscht: Müller“.
const NAME_COLUMNS = ['name', 'tenant_name', 'description', 'label', 'original_name']
export function changeTitle(change: JournalChange): string {
  const image = change.after ?? change.before ?? {}
  const column = [...NAME_COLUMNS, ...(LOCK_KEY_TABLES.has(change.table) ? ['kind'] : [])].find((c) => typeof image[c] === 'string' && String(image[c]).trim() !== '')
  const table = change.table === 'damages' && image.kind === 'request' ? 'Meldung' : tableLabel(change.table)
  const base = `${table} ${opLabel(change.op)}`
  return column ? `${base}: ${String(image[column])}` : base
}

// Zeitpunkt in der Zeit des Rechners, auf dem die Oberfläche läuft.
export function journalWhen(iso: string): string {
  const d = new Date(iso)
  const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  return `${date}, ${time} Uhr`
}

// Wer den Eintrag ausgelöst hat; beim Menschen in Mietfuchs steht nichts da.
const ACTOR_LABELS: Record<JournalActorKind, string> = { key: 'Anderes Programm', ai: 'KI' }
export const actorText = (actor: JournalActor): string => (actor.name.trim() ? `${ACTOR_LABELS[actor.kind]}: ${actor.name.trim()}` : ACTOR_LABELS[actor.kind])

export const changesText = (n: number): string => (n === 1 ? '1 Änderung' : `${n} Änderungen`)
