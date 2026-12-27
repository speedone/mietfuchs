// Was SQLite sagt, in Worte fassen, mit denen ein Vermieter etwas anfangen kann (#55).
//
// **Der Anlass ist gemessen und nicht vermutet.** Drizzle verpackt jeden Fehler von SQLite in
// einen eigenen, und dessen Meldung lautet:
//
//   Failed query: insert into "prepayments" ("tenancy_id", "from", "monthly_cents") values (?, ?, ?)
//   params: t1,2024-01,200
//
// Darin steckt zweierlei, das nie zum Nutzer darf: das SQL, weil es ihm nichts sagt, und **die
// Werte seiner eigenen Daten**, weil eine Fehlermeldung kein Ort für Daten ist. Der wirkliche
// Grund steht nicht dort, sondern am Ende der `cause`-Kette („UNIQUE constraint failed:
// prepayments.tenancy_id, prepayments.from"). Wer die oberste Meldung weiterreicht, zeigt also
// genau das Falsche und verschweigt das Richtige.
//
// Dieselbe Haltung wie in open.ts: Jede Meldung sagt, was los ist und was zu tun ist; die
// Meldung von SQLite steht höchstens benannt am Ende und nie allein.

import { COST_KEYS } from './schema.ts'

// Der innerste Grund. Drizzle hängt ihn als `cause` an, und dort kann noch einer hängen.
function rootCause(err: unknown): string {
  let deepest = ''
  let current: unknown = err
  while (current instanceof Error) {
    if (current.message) deepest = current.message
    current = current.cause
  }
  return deepest
}

// Deutsche Namen für die Felder, die in einer Meldung auftauchen können. Nur die, die ein
// Nutzer auch in der Oberfläche sieht; alles andere steht mit seinem technischen Namen da, denn
// eine erfundene Übersetzung wäre schlechter als der echte Name.
const FIELD_NAMES: Record<string, string> = {
  area_m2: 'Wohnfläche',
  // Die Bedingung heißt `units_area_not_negative`, ohne das `_m2` der Spalte.
  units_area: 'die Wohnfläche',
  mea: 'Miteigentumsanteile',
  external_total: 'Summe in der Anlage',
  external_measure: 'Maßstab der Gemeinschaft',
  persons: 'Personenzahl',
  self_persons: 'Personen im eigenen Haushalt',
  rooms: 'Zimmerzahl',
  monthly_cents: 'Monatsbetrag',
  amount_cents: 'Betrag',
  percent: 'Anteil in Prozent',
  value: 'Zählerstand',
  old_end_value: 'Endstand des alten Zählers',
  low_value: 'Zählerstand NT',
  old_end_low_value: 'Endstand NT des alten Zählers',
  deposit_cents: 'Kaution',
  name: 'Name',
  tenant_name: 'Name des Mieters',
  description: 'Beschreibung',
  unit: 'Maßeinheit',
  date: 'Datum',
  start: 'Beginn',
  year: 'Jahr',
  // Abrechnungszeitraum (#208)
  period: 'Abrechnungszeitraum',
  requested_period: 'gewählten Abrechnungszeitraum',
  period_start_month: 'Beginnmonat der Abrechnungszeiträume',
  from_month: 'Monat des Wechsels',
  category: 'Kostenart',
  // Lieferungen (Heizung PR 7)
  fixed: 'festen Preisbestandteil',
  emissions: 'CO₂-Ausstoß',
  co2: 'CO₂-Kosten',
  energy: 'Energie',
  quantity: 'Menge',
  heating_value: 'Heizwert',
  key: 'Umlageschlüssel',
  // Bezugszähler und Rest (#98)
  scope: 'die Angabe, was der Zähler misst',
  target_kind: 'das Ziel des Zwischenzählers',
  target_key: 'den Schlüssel des Ziels',
  type: 'Zählertyp',
  deposit_status: 'Stand der Kaution',
  deposit_form: 'Form der Sicherheit',
  // Mieterhöhung (#191)
  // Nach Tabelle und Spalte, weil „reason“ auch bei Schätzungen und Zählerlücken vorkommt und dort etwas anderes meint.
  base_rents_reason: 'Art der Stufe',
  rent_kind: 'Art der Miete',
  from_cents: 'bisherige Miete',
  to_cents: 'neue Miete',
  deposit_hold_cents: 'Einbehalt',
  deposit_hold_note: 'Grund für den Einbehalt',
  purpose: 'Zweck der Verrechnung',
  state: 'Bundesland',
  block: 'den Baustein des Anschreibens',
  mode: 'die Anpassung der Vorauszahlung',
}

const fieldName = (column: string, table?: string): string => (table ? FIELD_NAMES[`${table}_${column}`] : undefined) ?? FIELD_NAMES[column] ?? `„${column}“`

// Der Feldname aus dem Namen einer Prüfbedingung. Die Namen sind durchgehend
// `<tabelle>_<feld>_not_negative`, `_known`, `_positive` oder `_complete`, und ein Test hält
// fest, dass das für jede Bedingung im Schema gilt: Die Meldung wird daraus abgeleitet, statt
// einen Katalog zu pflegen, den beim nächsten Feld jemand vergisst.
function fieldOfConstraint(name: string, suffix: string): string {
  const rest = name.slice(0, -suffix.length)
  // Die Tabelle steht vorn und ist für den Nutzer uninteressant; er sieht ohnehin die Maske,
  // in der er gerade arbeitet. Der längste passende Feldname gewinnt, weil manche Felder
  // Unterstriche enthalten (`old_end_value`).
  const treffer = Object.keys(FIELD_NAMES)
    .filter((feld) => rest === feld || rest.endsWith(`_${feld}`))
    .sort((a, b) => b.length - a.length)[0]
  return treffer ? fieldName(treffer) : `„${rest}“`
}

// ---------- Die einzelnen Lagen ----------

const FOREIGN_KEY =
  'Der Eintrag gehört zu etwas, das es nicht mehr gibt, etwa zu einer Wohnung oder einem ' +
  'Zähler, der inzwischen gelöscht wurde. Bitte laden Sie die Seite neu und versuchen Sie es ' +
  'noch einmal.'

// „UNIQUE constraint failed: prepayments.tenancy_id, prepayments.from“ und Verwandte.
function uniqueMessage(details: string): string {
  const spalten = details.split(',').map((eintrag) => eintrag.trim().split('.').pop() ?? '')
  if (spalten.includes('from')) {
    return (
      'Zu diesem Stichtag gibt es in dieser Staffel schon einen Eintrag. Je Stichtag kann es nur ' +
      'einen geben, sonst wäre nicht entscheidbar, welcher gilt. Bitte ändern Sie den ' +
      'vorhandenen Eintrag oder wählen Sie einen anderen Stichtag.'
    )
  }
  // Seit #208 sind abgeschlossene Abrechnungen und Jahreskorrekturen nach Zeitraum geschlüsselt;
  // solange die Oberfläche nur Kalenderjahre kennt, ist der Zeitraum dort ein Jahr.
  if (spalten.includes('year') || spalten.includes('period')) {
    return (
      'Für dieses Jahr ist bereits eine Abrechnung abgeschlossen. Es kann je Jahr nur eine ' +
      'geben. Heben Sie den Abschluss auf, wenn Sie ihn erneuern wollen.'
    )
  }
  return 'Diesen Datensatz gibt es schon. Bitte laden Sie die Seite neu.'
}

// Fälligkeit der Miete am Mietverhältnis (#334): dieselben Sätze im Repository und an den Bedingungen.
export const RENT_DUE_TEXTS = {
  rule: 'Die Fälligkeit der Miete ist „Wie im Gesetz“, „Zu Beginn, spätestens am 3. Werktag“, „An einem festen Tag des Monats“ oder „Nach Ablauf des Monats“. Bitte wählen Sie eine davon.',
  dayWithoutRule: 'Einen Tag des Monats gibt es nur bei einem festen Tag. Bitte wählen Sie bei der Fälligkeit der Miete „An einem festen Tag des Monats“ oder lassen Sie den Tag leer.',
  dayMissing: 'Bei einem festen Tag fehlt der Tag des Monats. Bitte tragen Sie ihn ein (1 bis 31).',
  dayRange: 'Der Tag des Monats liegt zwischen 1 und 31. Bitte tragen Sie eine ganze Zahl ein; in kürzeren Monaten gilt der letzte Tag.',
  day: 'Der Tag des Monats (zwischen 1 und 31) gehört genau zu einem festen Tag. Bitte prüfen Sie die Fälligkeit der Miete.',
  firstRent: 'Erste Miete schon bei Mietbeginn fällig ist ja oder nein. Bitte setzen oder entfernen Sie den Haken.',
} as const

// Mieterhöhung (#191): dieselben Sätze im Repository (Wächter am Mietverhältnis) und an den Bedingungen.
export const RENT_DATA_TEXTS = {
  kind: 'Die Art der Miete ist „nicht angegeben“, „nach Vertrag“, „Staffelmiete“ oder „Indexmiete“. Bitte wählen Sie eine davon.',
  reason: 'Die Art der Stufe ist unbekannt. Bitte wählen Sie sie aus der Liste: Vertragsbeginn oder Vereinbarung, Stufe einer Staffelmiete, Anpassung einer Indexmiete, Zustimmung zur Vergleichsmiete oder Modernisierung.',
  indexComplete: 'Zum Indexwert gehören Monat, Wert und Basisjahr. Bitte tragen Sie alle drei ein oder keinen.',
  indexValue: 'Der Indexwert ist eine Zahl größer als 0 mit höchstens einer Nachkommastelle, etwa 121,7.',
  indexMonth: 'Der Monat des Indexwerts ist kein Monat in der Form JJJJ-MM (etwa 2025-10). Bitte wählen Sie ihn im Kalender.',
  indexBase: 'Das Basisjahr des Index ist ein Jahr zwischen 1950 und 2100, etwa 2020 für „2020 = 100“.',
} as const

// Bedingungen, deren Endung allein den falschen Satz ergäbe (#208): `_complete` spräche von der
// Gemeinschaftsabrechnung, `_valid` von einem Monat in der Form JJJJ-MM.
const OWN_CHECK_MESSAGES: Readonly<Record<string, string>> = {
  cost_items_service_complete: 'Zum Leistungszeitraum gehören Beginn und Ende. Bitte tragen Sie beide ein oder lassen Sie beide leer.',
  cost_items_service_from_valid: 'Der Beginn des Leistungszeitraums ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  cost_items_service_to_valid: 'Das Ende des Leistungszeitraums ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  cost_items_service_order_valid: 'Der Leistungszeitraum endet vor seinem Beginn. Bitte prüfen Sie die beiden Daten.',
  cost_items_tax_year_valid: 'Das Jahr der Zahlung liegt außerhalb dessen, was es geben kann. Bitte tragen Sie ein Jahr wie 2025 ein.',
  // #763: die Antwort beim Einlesen und die bestimmte Abrechnung einer Zahlung; die Routen prüfen vorher, die Bedingungen sind das Netz.
  bank_transactions_answer_complete: 'Zur Antwort beim Einlesen gehören Mietverhältnis und Art. Bitte laden Sie die Seite neu und lesen Sie den Auszug erneut ein.',
  // #1035: die bestimmte Forderung einer Zahlung der Art „Forderung“; die Routen prüfen vorher, die Bedingungen sind das Netz.
  payments_designated_claim_valid: 'Eine Zahlung lässt sich nur als „Forderung“ einer Forderung zuordnen. Bitte wählen Sie bei „Für Forderung“, auf welche Forderung der Mieter gezahlt hat.',
  payments_claim_fields_valid: 'Eine Zahlung auf eine Forderung gilt keinem Monat der Miete. Bitte lassen Sie „Für Monat“ leer.',
  payments_designated_settlement_valid: 'Eine Zahlung lässt sich nur als „Nachzahlung oder Guthaben aus der Abrechnung“ einer Abrechnung zuordnen. Bitte wählen Sie bei „Für Abrechnung“ eine abgeschlossene Abrechnung oder keine.',
  // #699: Versand je Mieter; die Routen prüfen vorher, die Bedingungen sind das Netz.
  settlement_dispatches_closing_valid: 'Der Versand gehört zu genau einer abgeschlossenen Abrechnung. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  settlement_dispatches_sent_at_valid: 'Das Versanddatum ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  settlement_dispatches_own_date_valid: 'Ohne eigenes Versanddatum gilt das gemeinsame Datum der Abrechnung. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  // #1021: Nachberechnung; die Route setzt beides selbst, die Bedingungen sind das Netz.
  supplementary_settlements_sent_at_valid: 'Das Versanddatum der Nachberechnung ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  supplementary_settlements_settlement_is_json: 'Die Nachberechnung ließ sich nicht speichern. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  // #1016: Einwendungen des Mieters; die Routen prüfen vorher, die Bedingungen sind das Netz.
  settlement_objections_closing_valid: 'Die Einwendung gehört zu genau einer abgeschlossenen Abrechnung. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  settlement_objections_received_on_valid: 'Der Tag des Eingangs ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  settlement_objections_status_valid: 'Eine Einwendung ist offen oder erledigt. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  cost_items_heating_part_category_valid: '„Brennstoff/Energie“ gibt es nur bei der Kostenart „Heizung und Warmwasser“.',
  // Logo und Briefpapier (#415, Teil 2b): die Route prüft vorher, die Bedingungen sind das Netz.
  letter_design_id_valid: 'Die Gestaltung der Installation hat genau eine Zeile. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  letter_design_paper_next_file_valid: 'Ein zweites Briefpapier gibt es nur, wenn die Folgeseiten „ein zweites“ bekommen.',
  letter_design_margins_valid: 'Die Ränder des Textbereichs sind ganze Millimeter: oben 10 bis 70, rechts 10 bis 40, unten 10 bis 60, links 15 bis 40.',
  property_letter_designs_paper_next_file_valid: 'Ein zweites Briefpapier gibt es nur, wenn die Folgeseiten „ein zweites“ bekommen.',
  property_letter_designs_margins_valid: 'Die Ränder des Textbereichs sind ganze Millimeter: oben 10 bis 70, rechts 10 bis 40, unten 10 bis 60, links 15 bis 40.',
  // Heizanlage (Heizung PR 4)
  heating_plants_source_method_valid:
    'Liefert die Gemeinschaft der Eigentümer die Heizkostenabrechnung, wird sie wie die eines Messdienstes übernommen. Bitte wählen Sie in der Einrichtung „Heizung“ dafür „Die Gemeinschaft (Hausverwaltung) rechnet ab“.',
  meters_heating_role_plant_valid:
    'Ein Zähler der Heizanlage braucht seine Rolle (Versorgung, Warmwasserspeicher oder Gesamtwärme), und nur ein Zähler der Anlage hat eine. Bitte wählen Sie beides oder keines.',
  meters_heating_plant_unit_valid: 'Ein Zähler der Heizanlage hängt an keiner Wohnung. Bitte wählen Sie entweder die Anlage oder eine Wohnung.',
  // Eichfrist (Heizung PR 21); repository.ts prüft vorher, die Bedingungen sind das Netz darunter.
  meters_calibrated_until_valid: 'Das Eichjahr ist keine Jahreszahl. Bitte tragen Sie das Jahr vierstellig ein oder lassen Sie das Feld leer.',
  meters_calibrated_until_hca_valid: 'Heizkostenverteiler sind keine eichpflichtigen Messgeräte; ein Eichjahr gibt es für sie nicht.',
  // Eigene Heizperiode und getrennte Heizkostenabrechnung (Heizung PR 5)
  heating_separate_spans_order_valid:
    'Die getrennte Heizkostenabrechnung endet vor ihrem Beginn. Bitte laden Sie die Seite neu; gespeichert wurde nichts.',
  heating_prepayment_overrides_provisional_complete:
    'Eine vorläufige Korrektur der Heizvorauszahlung nennt den ersten und den letzten Monat, eine endgültige keinen. Bitte laden Sie die Seite neu; gespeichert wurde nichts.',
  heating_prepayment_overrides_months_order_valid:
    'Die Monate der Korrektur der Heizvorauszahlung enden vor ihrem Beginn. Bitte laden Sie die Seite neu; gespeichert wurde nichts.',
  heating_periods_heat_pct_valid: 'Der Verbrauchsanteil der Heizkosten ist ein Anteil am Ganzen, also nicht negativ und nicht größer als das Ganze.',
  heating_periods_closing_measured_on_valid: 'Der Tag der Peilung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  heating_periods_water_pct_valid: 'Der Verbrauchsanteil der Warmwasserkosten ist ein Anteil am Ganzen, also nicht negativ und nicht größer als das Ganze.',
  // CO₂ beim Messdienst (Heizung PR 6)
  co2_statements_service_complete:
    'Zu den CO₂-Angaben des Messdienstes gehören die Summe der Kosten aller Nutzer, der CO₂-Anteil des Vermieters und die Zahl der Nutzeinheiten. Bitte tragen Sie alle drei ein.',
  co2_statements_permille_valid: 'Der Anteil des Vermieters an den CO₂-Kosten ist ein Anteil am Ganzen, also nicht negativ und nicht größer als das Ganze.',
  // Lieferungen (Heizung PR 7)
  heating_plants_ets_district_valid: 'Die Angabe zur Wärme aus dem Emissionshandel gibt es nur bei Fernwärme.',
  cost_items_fuel_delivery_category_valid: 'Eine Lieferung gehört nur zu einer Position der Kostenart „Heizung und Warmwasser“.',
  // Betriebsstrom (Heizung PR 15).
  cost_items_operating_power_included_valid: 'Betriebsstrom oder Strom zur Wärmeerzeugung, der auch im Allgemeinstrom steckt, gibt es nur bei der Kostenart „Heizung und Warmwasser“: Betriebsstrom beim Teil „Betrieb“ oder ohne Teil, Strom einer Wärmepumpe oder Stromheizung beim Teil „Brennstoff/Energie“.',
  cost_items_operating_power_deduction_valid: 'Ein Abzug des Betriebsstroms gehört zur Kostenart „Beleuchtung/Allgemeinstrom“ und hat einen negativen Betrag.',
  cost_items_operating_power_link_valid: 'Nur ein Abzug beim Allgemeinstrom zeigt auf eine Betriebsstrom-Position. Bitte laden Sie die Seite neu.',
  cost_items_operating_power_basis_valid: 'Eine Grundlage der Schätzung gibt es nur bei Betriebsstrom oder seinem Abzug.',
  // #891: die gespeicherte Schätzung des Betriebsstroms; über die Karte entsteht keine Verletzung (geprüft wird vorher).
  operating_power_estimates_method_known: 'Der Weg einer Schätzung des Betriebsstroms ist unbekannt.',
  operating_power_estimates_period_valid: 'Eine Schätzung des Betriebsstroms braucht eine Heizperiode in der Form JJJJ-MM.',
  operating_power_devices_watts_positive: 'Die Leistung eines Geräts muss größer als 0 Watt sein.',
  operating_power_devices_hours_valid: 'Die Laufzeit eines Geräts liegt zwischen 0 und 24 Stunden am Tag.',
  operating_power_devices_days_valid: 'Die Tage eines Geräts sind eine ganze Zahl von 1 bis 366.',
  // Merkmale der Wohnung (#1156): die Route bereinigt und lehnt Leeres vorher ab, die Bedingung ist das Netz.
  unit_features_feature_valid: 'Ein Merkmal der Wohnung darf nicht leer sein. Bitte tragen Sie einen Begriff ein, etwa „Balkon“.',
  // Ortsübliche Miete (#257). Die Route lehnt dasselbe vorher mit eigenem Satz ab (LocalRentError).
  unit_local_rents_source_valid: 'Zur ortsüblichen Miete gehört eine Quelle, etwa der Mietspiegel mit Jahr und Spanne.',
  unit_local_rents_source_date_valid: 'Zur ortsüblichen Miete gehört das Datum der Quelle in der Form JJJJ-MM-TT.',
  // Durchsicht von #252, G-K3.
  cost_items_operating_power_general_valid: 'Nur ein Abzug des Betriebsstroms zeigt auf eine Stromrechnung. Bitte laden Sie die Seite neu.',
  cost_items_operating_power_included_positive: 'Betriebsstrom, der auch im Allgemeinstrom steckt, hat einen positiven Betrag; eine Gutschrift ist kein Betriebsstrom.',
  cost_items_operating_power_source_complete: 'Ein Abzug des Betriebsstroms braucht die Stromrechnung, aus der er gerechnet wurde.',
  // #270
  cost_items_operating_power_reported_valid: 'Ob ein Abzug dem Messdienst gemeldet ist, lässt sich nur bei einem Abzug des Betriebsstroms ohne Verweis auf eine Heizposition angeben. Bitte laden Sie die Seite neu.',
  // Eigene Heizkostenabrechnung (Heizung PR 10)
  heating_plants_self_capture_complete: 'Für die eigene Heizkostenabrechnung braucht die Heizanlage die Angabe, womit der Verbrauch erfasst wird.',
  heating_self_spans_from_valid: 'Der Beginn eines Zeitraums der eigenen Heizkostenabrechnung ist keine Heizperiode.',
  heating_self_spans_until_valid: 'Das Ende eines Zeitraums der eigenen Heizkostenabrechnung ist keine Heizperiode.',
  heating_self_spans_order_valid: 'Ein Zeitraum der eigenen Heizkostenabrechnung muss nach seinem Beginn enden.',
  cost_items_heating_target_category_valid: 'Ein Ziel (Heizung, Warmwasser) gibt es nur bei der Kostenart „Heizung und Warmwasser“.',
  cost_items_heating_system_complete: 'Nach der Heizkostenverordnung verteilt nur eine Position mit Heizanlage, Teil und Ziel. Bitte wählen Sie alle drei.',
  interim_reading_gaps_date_valid: 'Das Datum der Grenze ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu.',
  // Pflichtangaben und Ausnahmen (Heizung PR 14)
  heating_periods_info_reference_positive: 'Der Vergleichswert ist eine Zahl größer als 0 (kWh je m² Wohnfläche in der Heizperiode).',
  heating_periods_info_reference_source_complete: 'Bitte nennen Sie die Quelle des Vergleichswerts, etwa Herausgeber, Titel und Jahr der Vergleichswerte oder die Vergleichsdaten Ihres Ablesedienstes. Ein Durchschnitt aus Ihrem eigenen Haus ist kein zulässiger Vergleich.',
  heating_periods_climate_factor_positive: 'Der Klimafaktor ist eine Zahl größer als 0.',
  heating_periods_climate_factor_source_complete: 'Bitte nennen Sie die Quelle der Klimafaktoren, etwa „Deutscher Wetterdienst, Klimafaktoren“ mit Postleitzahl und Zeitraum.',
  heating_periods_exemption_scope_valid: 'Ob die Ausnahme auch das Warmwasser betrifft, fragt Mietfuchs nur bei einer Ausnahme nach § 11 HeizkostenV. Bitte laden Sie die Seite neu.',
  heating_periods_exemption_billing_agreed_valid: 'Die vereinbarte Abrechnung nach § 2 Abs. 7 CO2KostAufG gibt es nur bei einer Ausnahme nach § 11 HeizkostenV. Bitte laden Sie die Seite neu.',
  // Schätzung nach § 9a (Heizung PR 13)
  heating_estimates_reason_complete: 'Zu einer Schätzung nach § 9a HeizkostenV gehört eine Begründung. Bitte nennen Sie, warum der Verbrauch nicht erfasst werden konnte.',
  fuel_deliveries_invoice_complete: 'Zum Rechnungszeitraum einer Lieferung gehören Beginn und Ende. Bitte tragen Sie beide ein.',
  fuel_deliveries_invoice_from_valid: 'Der Beginn des Rechnungszeitraums ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_deliveries_invoice_to_valid: 'Das Ende des Rechnungszeitraums ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_deliveries_invoice_date_valid: 'Das Rechnungsdatum ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_deliveries_delivered_at_valid: 'Das Lieferdatum ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_deliveries_invoice_order_valid: 'Der Rechnungszeitraum der Lieferung endet vor seinem Beginn. Bitte prüfen Sie die beiden Daten.',
  fuel_deliveries_share_valid: 'Der eingetragene Anteil einer Lieferung liegt zwischen 0 und 1000 ‰.',
  fuel_delivery_parts_from_valid: 'Der Beginn einer Teilmenge ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_delivery_parts_to_valid: 'Das Ende einer Teilmenge ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  fuel_delivery_parts_order_valid: 'Eine Teilmenge endet vor ihrem Beginn. Bitte prüfen Sie die beiden Daten.',
  // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18); die Prüfungen in db/heating.ts und repository.ts fangen das vorher ab.
  heating_plants_gmodg_energy_valid: '§ 43 Abs. 1 GModG betrifft nur eine Gas-, Öl- oder Flüssiggasheizung. Bei anderen Heizungen lassen Sie den Tag des Einbaus leer.',
  heating_plants_gmodg_date_valid: 'Der Tag des Einbaus ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  heating_plants_first_use_date_valid: 'Der Tag, an dem das neue Gebäude erstmals genutzt wurde, ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  heating_plants_gmodg_facts_valid: 'Notfalleinbau und Neubau gibt es nur bei einer Heizung nach § 43 Abs. 1 GModG mit Tag des Einbaus. Bitte tragen Sie zuerst den Tag des Einbaus ein.',
  heating_plants_prior_duty_valid: 'Die Frage nach der ausgefallenen Heizung gibt es nur bei einem Einbau nach irreparablem Ausfall. Bitte laden Sie die Seite neu.',
  heating_plants_application_valid: 'Die Frage nach dem Bauantrag gibt es nur bei einem Neubau. Bitte laden Sie die Seite neu.',
  properties_tight_market_dates_valid: 'Die Geltung der Verordnung zum angespannten Wohnungsmarkt gibt es nur bei „ja“. Bitte laden Sie die Seite neu.',
  properties_tight_market_from_valid: 'Der Beginn der Verordnung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  properties_tight_market_to_valid: 'Das Ende der Verordnung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  properties_tight_market_order_valid: 'Der Beginn der Verordnung liegt nach dem Ende. Bitte prüfen Sie beide Tage.',
  tenancies_half_split_notice_valid: 'Der Tag der Mitteilung nach § 5d Abs. 4 CO2KostAufG ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  // Kopf der Anlage V (#96 PR 2); repository.ts prüft vorher mit denselben Sätzen.
  properties_ground_tax_file_number_valid: 'Das Aktenzeichen laut Grundsteuermessbescheid hat höchstens 40 Zeichen. Bitte prüfen Sie, ob versehentlich mehr eingefügt wurde.',
  properties_purchase_contract_on_valid: 'Der Tag des Notar- oder Kaufvertrags ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  properties_ownership_transfer_on_valid: 'Der Tag des Eigentumsübergangs ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  properties_building_application_on_valid: 'Der Tag des Bauantrags, der Bauanzeige oder der Baubeginnsanzeige ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  properties_completed_on_valid: 'Der Tag der Fertigstellung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  // Bezugszähler und Rest (#98); db/meterRest.ts und das Repository prüfen vorher.
  meters_scope_valid: 'Ein Zähler für einen Teil des Hauses gehört zu keiner Wohnung und nicht zur Heizanlage.',
  cost_item_meter_rest_behind_all_valid: 'Nur beim Hauptzähler gelten alle Zähler der Wohnungen als dahinter. Bei einem anderen Bezugszähler nennen Sie bitte die Zähler, die hinter ihm hängen.',
  cost_item_meter_rest_subs_group_valid: 'Ein Zwischenzähler mit eigener Verteilung nennt Schlüssel und Wohnungen, die anderen Ziele nennen beides nicht. Bitte laden Sie die Seite neu.',
  // Zimmer einer Wohnung (#573); db/rooms.ts und das Repository prüfen vorher.
  units_parent_valid: 'Ein Zimmer kann nicht in sich selbst liegen. Bitte wählen Sie eine andere Wohnung.',
  cost_items_room_split_known: 'Der Zähler einer Wohnung geht nach Fläche oder nach Personen auf ihre Zimmer. Bitte laden Sie die Seite neu und wählen Sie es noch einmal.',
  tenancies_relative_known: 'An Angehörige vermietet ist ja oder nein. Bitte setzen oder entfernen Sie den Haken.',
  // Fälligkeit der Miete (#334); repository.ts prüft vorher mit denselben Sätzen.
  tenancies_rent_due_known: RENT_DUE_TEXTS.rule,
  tenancies_rent_due_day_valid: RENT_DUE_TEXTS.day,
  tenancies_first_rent_at_start_valid: RENT_DUE_TEXTS.firstRent,
  // Mieterhöhung (#191): Repository und Wächter fangen das vorher ab; die Bedingungen sind das Netz darunter.
  tenancies_rent_kind_known: RENT_DATA_TEXTS.kind,
  tenancies_rent_increase_excluded_known: 'Ob der Vertrag Mieterhöhungen ausschließt, ist ja, nein oder nicht angegeben. Bitte wählen Sie eins davon.',
  properties_rent_cap_reduced_known: 'Ob in der Gemeinde eine Kappungsgrenzen-Verordnung gilt, ist ja, nein oder „weiß nicht“. Bitte wählen Sie eins davon.',
  base_rents_reason_known: RENT_DATA_TEXTS.reason,
  base_rents_index_complete: RENT_DATA_TEXTS.indexComplete,
  base_rents_index_tenths_positive: RENT_DATA_TEXTS.indexValue,
  base_rents_index_month_valid: RENT_DATA_TEXTS.indexMonth,
  base_rents_index_base_valid: RENT_DATA_TEXTS.indexBase,
  rent_increases_created_on_valid: 'Der Tag, an dem die Mieterhöhung erstellt wurde, ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  rent_increases_received_on_valid: 'Der Tag des Zugangs beim Mieter ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  rent_increases_decided_on_valid: 'Der Tag der Antwort des Mieters ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  rent_increases_agreed_valid: 'Einen zugestimmten Betrag gibt es genau dann, wenn der Mieter teilweise zugestimmt hat. Bitte geben Sie ihn dort an und sonst nicht.',
  rent_increases_basis_is_json: 'Die Grundlage der Mieterhöhung ließ sich nicht speichern, weil sie unvollständig ist. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  rent_increase_rounds_name_valid: 'Bitte geben Sie der Runde einen Namen.',
  rent_increase_rounds_created_on_valid: 'Der Tag, an dem die Runde entstanden ist, ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  // Rechtswerte des Vermieters (Heizung PR 17); die Route prüft vorher, die Bedingungen sind das Netz darunter.
  law_overrides_valid_from_valid: 'Ein eingetragener Rechtswert gilt immer ab dem 1. Januar eines Jahres. Bitte laden Sie die Seite neu.',
  law_overrides_source_complete: 'Zu einem eingetragenen Rechtswert gehört die Quelle, etwa „UBA, Bekanntmachung vom …“.',
  law_overrides_value_is_json: 'Der eingetragene Rechtswert ließ sich nicht speichern. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  // Monatliche Verbrauchsinformation (Heizung PR 22); db/monthlyInfo.ts prüft vorher.
  heating_monthly_info_month_valid: 'Der Monat der Verbrauchsinformation ist kein Monat in der Form JJJJ-MM. Bitte laden Sie die Seite neu.',
  heating_monthly_info_reference_positive: 'Der Vergleichswert ist eine Zahl größer als 0 (kWh je m² Wohnfläche im Monat).',
  heating_monthly_info_reference_source_complete: 'Bitte nennen Sie die Quelle des Vergleichswerts, etwa Herausgeber, Titel und Jahr der Vergleichswerte oder die Vergleichsdaten Ihres Ablesedienstes. Ein Durchschnitt aus Ihrem eigenen Haus ist kein zulässiger Vergleich.',
  heating_monthly_info_sent_on_valid: 'Der Tag der Mitteilung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  // Anschreiben zur Abrechnung (#415); shared/letter.ts prüft vorher.
  tenancy_letter_texts_doc_complete: 'Zu welcher Abrechnung das Anschreiben gehört, fehlt. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  tenancy_letter_adjustments_doc_complete: 'Zu welcher Abrechnung die Anpassung der Vorauszahlung gehört, fehlt. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  tenancy_letter_taken_steps_doc_complete: 'Zu welcher Abrechnung die übernommene Vorauszahlung gehört, fehlt. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  tenancy_letter_taken_steps_from_valid: 'Der Monat der übernommenen Vorauszahlung ist ungültig. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  tenancy_letter_taken_steps_cents_valid: 'Der Betrag der übernommenen Vorauszahlung ist ungültig. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  tenancy_letter_adjustments_cents_valid: 'Einen eigenen Betrag für die Vorauszahlung gibt es nur bei „Eigenen Betrag ankündigen“, und er ist nicht negativ.',
  // Kautionsbuchungen (#228); db/deposits.ts prüft vorher.
  tenancies_deposit_hold_positive: 'Der Einbehalt ist ein Betrag größer als 0.',
  deposit_entries_amount_positive: 'Betrag der Kautionsbuchung ist ein Betrag größer als 0.',
  deposit_entries_purpose_valid: 'Womit verrechnet wurde, gehört zu einer Verrechnung und nur zu ihr. Bitte geben Sie an, womit Sie verrechnen.',
  deposit_entries_payment_valid: 'Eine Zahlung gehört nur zu einer Verrechnung. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  // #900: gespeicherte Forderungen; die Route prüft vorher (db/tenantClaims.ts), die Bedingungen sind das Netz.
  tenant_claims_kind_known: 'Diese Art der Forderung kennt Mietfuchs nicht. Bitte wählen Sie Schaden, Schlüssel, Mietrückstand oder Sonstiges.',
  tenant_claims_amount_positive: 'Der Betrag einer Forderung ist größer als 0. Bitte tragen Sie ihn ein, etwa 250,00.',
  tenant_claims_reason_complete: 'Zu einer Forderung gehört ein Grund. Bitte tragen Sie ihn ein, etwa „Brandfleck im Parkett“.',
  tenant_claims_taxable_known: 'Ob Zahlungen auf die Forderung als Einnahme zählen, ist ja oder nein. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  claim_numbers_designation_known: 'Diese Forderung kennt Mietfuchs nicht. Bitte laden Sie die Seite neu.',
  claim_numbers_number_valid: 'Die Nummer der Forderung fehlt oder ist länger als 40 Zeichen.',
  tenant_claims_date_valid: 'Der Tag der Forderung ist kein Datum in der Form JJJJ-MM-TT. Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.',
  deposit_entries_date_valid: 'Der Tag der Kautionsbuchung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  // Kontoauszug (#188); bank/importPlan.ts und db/bank.ts prüfen vorher, jede dieser Meldungen ist ein Fehler im Programm.
  bank_accounts_rental_valid: 'Ein Konto nur für die Vermietung braucht Ihre Bestätigung. Bitte stellen Sie es im Mietkonto im Reiter „Kontoauszug“ um.',
  bank_accounts_identity_complete: 'Ein Konto ohne IBAN und ohne Kontokennung lässt sich nicht speichern. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_imports_from_valid: 'Der Beginn des Auszugs ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_imports_to_valid: 'Das Ende des Auszugs ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_days_date_valid: 'Der Buchungstag ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_open_lines_booking_date_valid: 'Der Buchungstag des offenen Umsatzes ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_refused_statements_from_valid: 'Der Beginn des abgelehnten Auszugs ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_refused_statements_to_valid: 'Das Ende des abgelehnten Auszugs ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_transactions_amount_valid: 'Ein Umsatz über 0 € wird nicht gespeichert. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_transactions_booking_date_valid: 'Der Buchungstag des Umsatzes ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_transactions_value_date_valid: 'Die Wertstellung des Umsatzes ist kein Datum in der Form JJJJ-MM-TT. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  bank_transaction_links_target_valid: 'Eine Zuordnung gehört zu genau einer Zahlung oder einer Kautionsbuchung. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten. Bitte melden Sie ihn.',
  // CO₂-Erstattung an Mieter, die selbst heizen (Heizung PR 19); db/co2Refunds.ts prüft vorher.
  tenancies_self_supply_kind_valid: 'Welche Heizung der Mieter selbst betreibt, gibt es nur bei „Mieter heizt selbst“. Bitte laden Sie die Seite neu.',
  co2_refunds_settled_or_paid_valid: 'Eine CO₂-Erstattung wird entweder in einer Abrechnung verrechnet oder ausgezahlt, nicht beides.',
  co2_refunds_billed_complete: 'Zum Zeitraum des Lieferanten gehören Beginn und Ende. Bitte tragen Sie beide ein oder lassen Sie beide leer.',
  co2_refunds_billed_order_valid: 'Der Zeitraum des Lieferanten endet vor seinem Beginn. Bitte prüfen Sie die beiden Daten.',
  co2_refunds_metered_valid: 'Eine getrennte Messung des Wärmeverbrauchs gibt es nur bei gewerblicher Nutzung des Brennstoffs.',
  co2_refunds_billed_at_valid: 'Der Tag der Abrechnung des Lieferanten ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  co2_refunds_claimed_at_valid: 'Der Tag der Anzeige des Mieters ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  co2_refunds_paid_out_valid: 'Der Tag der Auszahlung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  co2_refunds_billed_from_valid: 'Der Beginn des Zeitraums des Lieferanten ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  co2_refunds_billed_to_valid: 'Das Ende des Zeitraums des Lieferanten ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  equipment_label_valid: 'Die Bezeichnung der Ausstattung fehlt oder ist länger als 120 Zeichen.',
  equipment_quantity_valid: 'Die Anzahl muss eine ganze Zahl von 1 bis 999 sein.',
  equipment_installed_on_valid: 'Für „Eingebaut seit“ ist ein Jahr (JJJJ), ein Monat (JJJJ-MM) oder ein Tag (JJJJ-MM-TT) zulässig.',
  equipment_removed_on_valid: 'Für „Ausgebaut am“ ist ein Jahr (JJJJ), ein Monat (JJJJ-MM) oder ein Tag (JJJJ-MM-TT) zulässig.',
  equipment_replaces_valid: 'Eine Ausstattung kann sich nicht selbst ersetzen.',
  equipment_tenant_valid: 'Angaben zum Mieter gibt es nur bei Ausstattung, die der Mieter eingebaut hat.',
  equipment_duty_settings_key_valid: 'Diese Prüfung kennt Mietfuchs nicht. Bitte laden Sie die Seite neu.',
  equipment_duty_settings_interval_valid: 'Der eigene Abstand muss eine ganze Zahl von 1 bis 240 Monaten sein.',
  equipment_duty_settings_due_override_valid: 'Der Termin laut Bescheid ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  equipment_duty_settings_last_done_on_valid: 'Die letzte Prüfung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie sie im Kalender.',
  equipment_duty_settings_reason_valid: 'Der Grund fehlt oder ist länger als 200 Zeichen.',
  equipment_duty_settings_due_month_valid: 'Der Fälligkeitsmonat laut Prüfbuch ist kein Monat in der Form JJJJ-MM.',
  custom_reminders_title_valid: 'Der Titel des Termins fehlt oder ist länger als 120 Zeichen.',
  custom_reminders_due_on_valid: 'Der Termin ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  custom_reminders_anchor_day_valid: 'Der Tag des Termins muss zwischen 1 und 31 liegen.',
  custom_reminders_repeat_valid: 'Die Wiederholung muss eine ganze Zahl von 1 bis 120 Monaten sein.',
  custom_reminders_note_valid: 'Die Notiz des Termins ist länger als 2.000 Zeichen.',
  custom_reminders_done_on_valid: 'Der Tag des Erledigens ist kein Datum in der Form JJJJ-MM-TT.',
  custom_reminders_scope_valid: 'Ein Termin für alle Objekte gehört zu keiner Wohnung und keinem Gerät.',
  custom_reminders_done_valid: 'Ein wiederkehrender Termin wird nicht als erledigt abgelegt, er rückt weiter.',
  free_letter_templates_audience_known: 'Für wen die Vorlage ist, fehlt (Mieter oder Dienstleister).',
  free_letter_templates_name_valid: 'Der Name der Vorlage fehlt oder ist länger als 80 Zeichen.',
  filed_letters_content_valid: 'Der abgelegte Brief ist unlesbar. Bitte legen Sie ihn noch einmal ab.',
  report_views_name_valid: 'Der Name der Ansicht fehlt oder ist länger als 80 Zeichen.',
  report_views_report_valid: 'Zu welchem Bericht gehört die Ansicht? Bitte laden Sie die Seite neu.',
  report_views_settings_valid: 'Die Einstellung der Ansicht ist unlesbar oder zu lang. Bitte wählen Sie weniger Objekte oder Filter.',
  loans_label_valid: 'Die Bezeichnung des Darlehens fehlt oder ist länger als 120 Zeichen.',
  loans_lender_valid: 'Der Name der Bank ist länger als 120 Zeichen.',
  loans_amount_valid: 'Der Darlehensbetrag muss größer als null sein.',
  loans_paid_out_on_valid: 'Der Tag der Auszahlung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  loans_ends_on_valid: 'Das Ende des Darlehens ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  loans_first_payment_on_valid: 'Der Tag der ersten Rate ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  loans_first_payment_order_valid: 'Die erste Rate liegt vor der Auszahlung. Bitte prüfen Sie beide Tage.',
  loans_term_valid: 'Das Ende des Darlehens liegt vor der Auszahlung. Bitte prüfen Sie beide Tage.',
  loans_note_valid: 'Die Notiz des Darlehens ist länger als 2.000 Zeichen.',
  loan_splits_valid_from_valid: 'Der Tag, ab dem eine Aufteilung gilt, ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  loan_parts_amount_valid: 'Der Betrag eines Teils muss größer als null sein.',
  loan_terms_valid_from_valid: 'Der Tag, ab dem Konditionen gelten, ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  loan_terms_rate_valid: 'Der Sollzins ist unlesbar oder zu hoch. Geben Sie ihn in Prozent ein, mit höchstens drei Nachkommastellen, etwa 3,125.',
  loan_terms_payment_valid: 'Die Rate muss null oder mehr sein.',
  loan_terms_repayment_kind_known: 'Bitte wählen Sie die Art der Tilgung aus der Liste.',
  loan_terms_fixed_until_valid: 'Das Ende der Zinsbindung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  loan_years_year_valid: 'Bitte geben Sie das Jahr vierstellig an, etwa 2025.',
  loan_years_interest_valid: 'Die Zinsen müssen null oder mehr sein.',
  loan_years_principal_valid: 'Die Tilgung muss null oder mehr sein.',
  loan_years_balance_valid: 'Die Restschuld muss null oder mehr sein.',
  loan_years_values_complete: 'Bitte tragen Sie mindestens einen Wert ein: Zinsen, Tilgung oder Restschuld.',
  loan_repayments_kind_known: 'Bitte wählen Sie „Sondertilgung“, „Tilgungszuschuss“ oder „Ablösung“.',
  loan_repayments_new_loan_valid: 'Ein neues Darlehen gehört nur zu einer Ablösung, und es ist ein anderes als das abgelöste.',
  loan_repayments_date_valid: 'Der Tag der Zahlung ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
  loan_repayments_amount_valid: 'Der Betrag der Zahlung muss größer als null sein.',
  cost_item_financing_decision_known: 'Bitte wählen Sie, was diese Position mit der Finanzierung zu tun hat.',
  cost_item_financing_loan_valid: 'Zu welchem Darlehen gehören die Zinsen? Bitte wählen Sie es aus.',
  loan_files_file_valid: 'Der Beleg am Darlehen hat keinen Dateinamen. Bitte laden Sie die Seite neu.',
  loan_files_year_valid: 'Bitte geben Sie das Jahr vierstellig an, etwa 2025.',
  works_kind_known: 'Bitte wählen Sie die Art der Arbeit aus der Liste.',
  works_done_on_valid: 'Das Datum der Arbeit ist kein Tag in der Form JJJJ-MM-TT. Bitte wählen Sie es im Kalender.',
  works_duty_valid: 'Eine Prüfpflicht erledigt nur eine Prüfung oder Wartung.',
  contractors_name_valid: 'Der Name des Dienstleisters fehlt oder ist länger als 120 Zeichen.',
  works_contractor_valid: 'Der Ausführende ist länger als 120 Zeichen.',
  works_by_community_known: '„Durch die Gemeinschaft“ ist ja oder nein.',
  works_description_valid: 'Die Beschreibung der Arbeit ist länger als 500 Zeichen.',
  works_note_valid: 'Die Notiz der Arbeit ist länger als 2.000 Zeichen.',
  co2_refunds_half_split_valid: 'Der Tag, ab dem § 5a CO2KostAufG gilt, ist kein Datum in der Form JJJJ-MM-TT. Bitte wählen Sie ihn im Kalender.',
}

function checkMessage(name: string): string {
  const own = OWN_CHECK_MESSAGES[name]
  if (own !== undefined) return own
  if (name.endsWith('_not_negative')) {
    return `Für ${fieldOfConstraint(name, '_not_negative')} ist ein negativer Wert angekommen. Das ergibt hier keinen Sinn; bitte tragen Sie null oder mehr ein.`
  }
  if (name.endsWith('_known')) {
    const feld = fieldOfConstraint(name, '_known')
    const beispiel = name === 'cost_items_key_known' ? ` Zulässig sind: ${COST_KEYS.join(', ')}.` : ''
    return `Für ${feld} ist ein Wert angekommen, den Mietfuchs nicht kennt.${beispiel} Bitte wählen Sie einen aus der Liste.`
  }
  // Zwei Endungen aus #94. `_positive`: eine Zahl, durch die geteilt wird. `_complete`: mehrere
  // Spalten, die nur zusammen einen Wert ergeben.
  if (name.endsWith('_positive')) {
    return `Für ${fieldOfConstraint(name, '_positive')} muss eine Zahl größer als null stehen, sonst lässt sich der Anteil nicht berechnen.`
  }
  if (name.endsWith('_complete')) {
    return 'Die Angaben aus der Abrechnung der Gemeinschaft sind unvollständig: Maßstab, Summe in der Anlage und Gesamtkosten gehören zusammen. Bitte tragen Sie alle drei ein oder keine.'
  }
  if (name.endsWith('_is_json')) {
    // Anders als die beiden oben ist das **kein** Fehler in einer Eingabe. Der eingefrorene
    // Berechnungsstand entsteht in Mietfuchs selbst; ist er kein gültiges JSON, ist unterwegs
    // etwas verstümmelt worden. Genau dafür steht die Bedingung am Schema, siehe die Begründung
    // dort: Eine abgeschnittene Zeichenkette soll sofort auffallen und nicht erst Jahre später
    // beim Öffnen der alten Abrechnung.
    return (
      'Der eingefrorene Berechnungsstand dieser Abrechnung ließ sich nicht speichern, weil er ' +
      'unvollständig ist. Das ist ein Fehler in Mietfuchs und keiner in Ihren Daten; an der ' +
      'gespeicherten Abrechnung hat sich nichts geändert. Bitte melden Sie ihn.'
    )
  }
  // Zwei Endungen aus #208. `_valid`: ein Wert mit fester Form, hier der Zeitraumschlüssel
  // 'JJJJ-MM' oder ein Monat von 1 bis 12. `_with_property`: ein Wert, der nur an einem Objekt
  // bestimmt ist.
  if (name.endsWith('_valid')) {
    const feld = fieldOfConstraint(name, '_valid')
    return name.endsWith('_period_start_month_valid')
      ? `Für den ${feld} ist nur ein Monat von 1 bis 12 zulässig.`
      : `Für ${feld} ist ein Wert angekommen, der kein Monat in der Form JJJJ-MM ist (etwa 2025-05). Bitte laden Sie die Seite neu und versuchen Sie es noch einmal.`
  }
  if (name.endsWith('_with_property')) {
    return `Einen ${fieldOfConstraint(name, '_with_property')} gibt es nur zusammen mit einem Objekt, denn jedes Objekt hat seine eigenen Zeiträume. Bitte ordnen Sie den Beleg zuerst einem Objekt zu.`
  }
  if (name === 'settings_single_row') {
    // Die einzige Bedingung ohne Endung, und sie ist eine echte Ausnahme: Sie beschreibt kein
    // Feld, sondern die Tabelle selbst. Die Einstellungen sind genau eine Zeile; wer eine
    // zweite anlegen will, hat einen Fehler im Programm und keinen in seinen Daten.
    return (
      'Die Einstellungen ließen sich nicht speichern. Es gibt sie genau einmal, und hier wurde ' +
      'versucht, sie ein zweites Mal anzulegen. Das ist ein Fehler in Mietfuchs und keiner in ' +
      'Ihren Daten. Bitte melden Sie ihn.'
    )
  }
  // Kommt eine Bedingung mit anderer Endung hinzu, fällt das im Test auf, nicht erst hier.
  return `Ein Wert ist nicht zulässig (${name}).`
}

// ---------- Die Meldung ----------

// **Der Status gehört zur Meldung und wird deshalb hier entschieden.** Eine verletzte Zusicherung
// kommt aus der Anfrage: Der Verweis zeigt ins Leere, der Stichtag ist doppelt, der Wert ist
// negativ. Das ist eine 400 und keine 500, denn am Server ist nichts kaputt, und eine 500 lüde
// den Nutzer dazu ein, es einfach noch einmal zu versuchen. Schreibschutz und volle Platte sind
// dagegen 503: vorübergehend nicht möglich, und an der Anfrage lag es nicht.
export type DatabaseProblem = { status: number, message: string }

const withFinding = (status: number, text: string, grund: string): DatabaseProblem => ({
  status,
  message: `${text}\n\nTechnischer Befund: ${grund}`,
})

const LOCKED = /database (table )?is locked|SQLITE_BUSY|SQLITE_LOCKED/i

// Was SQLite gemeldet hat, eingeordnet. `null` heißt: keine der bekannten Lagen.
function classify(grund: string): DatabaseProblem | null {
  if (/FOREIGN KEY constraint failed/i.test(grund)) return withFinding(400, FOREIGN_KEY, grund)

  const unique = /UNIQUE constraint failed:\s*(.+)/i.exec(grund)
  if (unique) return withFinding(400, uniqueMessage(unique[1]), grund)

  const check = /CHECK constraint failed:\s*([a-z0-9_]+)/i.exec(grund)
  if (check) return withFinding(400, checkMessage(check[1]), grund)

  const notNull = /NOT NULL constraint failed:\s*(\w+)\.(\w+)/i.exec(grund)
  if (notNull) return withFinding(400, `Das Feld ${fieldName(notNull[2], notNull[1])} muss ausgefüllt sein.`, grund)

  // Kein Fehler in den Daten, sondern am Rechner. Beide kommen vor, wenn jemand seinen
  // Datenordner auf einen vollen oder schreibgeschützten Datenträger legt.
  if (/readonly|read-only/i.test(grund)) {
    return withFinding(
      503,
      'In die Datenbank lässt sich nicht schreiben; sie ist schreibgeschützt. Ihre Eingabe ist ' +
        'nicht gespeichert. Bitte geben Sie die Datei im Datenordner zum Schreiben frei.',
      grund,
    )
  }
  // Gesperrt (#758): Ein zweites Mietfuchs oder ein Sicherungsprogramm hält die Datei einen Augenblick; meist hilft Warten.
  if (LOCKED.test(grund)) {
    return withFinding(
      503,
      'Mietfuchs ist gerade mit den Daten beschäftigt oder die Datenbank wird von einem anderen Programm benutzt, ' +
        'deshalb ging es jetzt nicht. Ihre Eingabe ist nicht gespeichert. Bitte warten Sie einen Moment und versuchen Sie es noch einmal. ' +
        'Bleibt es dabei, prüfen Sie, ob ein zweites Mietfuchs mit denselben Daten geöffnet ist.',
      grund,
    )
  }
  if (/disk (is )?full|no space|SQLITE_FULL/i.test(grund)) {
    return withFinding(
      503,
      'Auf dem Datenträger ist kein Platz mehr, deshalb ist Ihre Eingabe nicht gespeichert. ' +
        'Bitte schaffen Sie Platz und versuchen Sie es noch einmal.',
      grund,
    )
  }
  return null
}

// Drizzles Verpackung, an der sich ein Fehler der Datenbank auch dann erkennen lässt, wenn der
// Grund darunter keiner der bekannten ist. Die Kette wird ganz abgegangen, weil die Verpackung
// je nach Weg außen oder weiter innen sitzt.
function wrappedByDrizzle(err: unknown): boolean {
  let current: unknown = err
  while (current instanceof Error) {
    if (/^Failed query:/i.test(current.message)) return true
    current = current.cause
  }
  return false
}

// **Ist das überhaupt ein Fehler der Datenbank?** `null` heißt nein, und dann fasst diese Datei
// ihn nicht an. Ein abgebrochener Upload ist kein Fehler beim Speichern, und ihn als einen zu
// bezeichnen wäre eine Falschauskunft. Die Fehlerbehandlung in index.ts fragt hier zuerst und
// bleibt sonst bei ihrer eigenen Meldung.
//
// **Die Frage steht vor dem Einordnen und nicht dahinter**, und das war einmal andersherum.
// Zwei der Muster in `classify` sind nicht datenbankeigen: Ein schreibgeschützter Datenträger
// meldet `EROFS` auch beim Ablegen eines Belegs, eine volle Platte `ENOSPC`. Eingeordnet wurde
// das als „In die Datenbank lässt sich nicht schreiben“, und der Vermieter las eine Auskunft
// über die Datenbank, während in Wahrheit sein Beleg nicht abgelegt werden konnte.
export function databaseProblem(err: unknown): DatabaseProblem | null {
  // Ohne die Hülle von Drizzle (ein Lesen, ein Aufruf am Treiber) kommt die Meldung von SQLite roh: Auch sie nur eingeordnet.
  if (!wrappedByDrizzle(err)) return err instanceof Error && LOCKED.test(rootCause(err)) ? classify(rootCause(err)) : null
  const grund = rootCause(err)
  // Erkennbar von der Datenbank, aber keine der bekannten Lagen: Die oberste Meldung darf
  // trotzdem nicht hinaus, denn gerade sie trägt das SQL und die Werte.
  return classify(grund) ?? { status: 500, message: unknownMessage(grund, err) }
}

const unknownMessage = (grund: string, err: unknown): string =>
  'Beim Speichern ist etwas schiefgegangen, das Mietfuchs nicht einordnen kann. Ihre Eingabe ' +
  'ist möglicherweise nicht gespeichert. Bitte melden Sie diesen Fehler.' +
  `\n\nTechnischer Befund: ${grund || String(err)}`
