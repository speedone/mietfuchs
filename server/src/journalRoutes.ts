// Die Sätze, mit denen eine schreibende Anfrage im Verlauf steht (#318, Schritt 2). Je Route ein
// Satz in der Sprache der Oberfläche, dazu die Tabelle, um die es der Route geht: Aus deren Zeile
// nimmt der Verlauf die Bezeichnung („Wohnung gelöscht: EG links“).
//
// Schlüssel ist die Methode und das Muster der Route, wie Express es kennt (`req.route.path`).
// Eine Route ohne Satz wird nicht erfasst (und die Konsole sagt es); journal-routes.test.ts verlangt
// für jede schreibende Route einen Satz.

export type RouteSentence = { text: string, table: string | null }

const COLLECTION_SENTENCES: Record<string, { noun: string, table: string, female?: boolean }> = {
  units: { noun: 'Wohnung', table: 'units', female: true },
  tenancies: { noun: 'Mietverhältnis', table: 'tenancies' },
  costItems: { noun: 'Kostenposition', table: 'cost_items', female: true },
  meters: { noun: 'Zähler', table: 'meters' },
  readings: { noun: 'Ablesung', table: 'readings', female: true },
  payments: { noun: 'Zahlung', table: 'payments', female: true },
}

const s = (text: string, table: string | null = null): RouteSentence => ({ text, table })

export const ROUTE_SENTENCES: Readonly<Record<string, RouteSentence>> = {
  ...Object.fromEntries(
    Object.entries(COLLECTION_SENTENCES).flatMap(([coll, { noun, table }]) => [
      [`POST /api/${coll}`, s(`${noun} angelegt`, table)],
      [`PUT /api/${coll}/:id`, s(`${noun} geändert`, table)],
      [`DELETE /api/${coll}/:id`, s(`${noun} gelöscht`, table)],
    ]),
  ),
  // #1156: Der Satz nennt danach Begriff und Zahl der Einheiten (`retitleCurrentGroup` in db/unitFeatures.ts).
  'POST /api/unit-features/rename': s('Merkmal umbenannt'),
  'POST /api/unit-features/delete': s('Merkmal gelöscht'),
  'PUT /api/settings': s('Einstellungen geändert'),
  'POST /api/ai/consent': s('Übermittlung an einen KI-Dienst bestätigt'),
  'DELETE /api/ai/consent/:slot': s('Bestätigung für einen KI-Dienst zurückgenommen'),
  'POST /api/costItems/split': s('Kostenposition aufgeteilt angelegt', 'cost_items'),
  'PUT /api/costItems/:id/split': s('Kostenposition aufgeteilt', 'cost_items'),
  'PUT /api/costItems/:id/financing': s('Zuordnung zur Finanzierung gespeichert', 'cost_items'),
  'DELETE /api/costItems/:id/financing': s('Zuordnung zur Finanzierung entfernt', 'cost_items'),
  'PUT /api/cost-items/input-vat': s('Umsatzsteuer nachgetragen', 'cost_items'),
  'PUT /api/cost-items/bulk': s('Kostenpositionen gemeinsam geändert', 'cost_items'),
  'POST /api/cost-items/delete': s('Kostenpositionen gelöscht', 'cost_items'),
  'POST /api/tenancies/:id/change': s('Mieterwechsel', 'tenancies'),
  'PUT /api/tenancies/:id/vat-convert': s('Beträge auf netto umgestellt', 'tenancies'),
  'POST /api/properties': s('Objekt angelegt', 'properties'),
  'PUT /api/properties/:id': s('Objekt geändert', 'properties'),
  'PUT /api/properties/:id/archive': s('Objekt archiviert oder wiederhergestellt', 'properties'),
  'DELETE /api/properties/:id': s('Objekt gelöscht', 'properties'),
  'PUT /api/law-overrides/:paramId/:year': s('Rechtswert eingetragen'),
  'DELETE /api/law-overrides/:paramId/:year': s('Rechtswert entfernt'),
  'POST /api/heating-plants': s('Heizanlage angelegt', 'heating_plants'),
  'POST /api/heating-plants/:id/replace': s('Kesseltausch', 'heating_plants'),
  'POST /api/heating-plants/:id/operating-power': s('Betriebsstrom der Heizung angelegt', 'cost_items'),
  'PUT /api/heating-plants/:id': s('Heizanlage geändert', 'heating_plants'),
  'DELETE /api/heating-plants/:id': s('Heizanlage gelöscht', 'heating_plants'),
  'PUT /api/heating-plants/:id/periods/:period/co2': s('CO₂-Angaben gespeichert'),
  'DELETE /api/heating-plants/:id/periods/:period/co2': s('CO₂-Angaben entfernt'),
  'PUT /api/heating-plants/:id/periods/:period/hot-water': s('Angaben zum Warmwasser gespeichert'),
  'PUT /api/heating-plants/:id/periods/:period/service-values': s('Werte des Ablesedienstes gespeichert'),
  'PUT /api/heating-plants/:id/periods/:period/estimates/:unitId/:part': s('Schätzung nach § 9a gespeichert'),
  'DELETE /api/heating-plants/:id/periods/:period/estimates/:unitId/:part': s('Schätzung nach § 9a gelöscht'),
  'PUT /api/heating-plants/:id/periods/:period/stock': s('Brennstoffvorrat gespeichert'),
  'DELETE /api/heating-plants/:id/periods/:period/stock': s('Brennstoffvorrat entfernt'),
  'PUT /api/heating-plants/:id/self': s('Eigene Heizkostenabrechnung eingerichtet', 'heating_plants'),
  'PUT /api/heating-plants/:id/periods/:period/distribution': s('Anteil nach Verbrauch gespeichert'),
  'PUT /api/heating-plants/:id/periods/:period/info': s('Angaben zur Abrechnung (§ 6a) gespeichert'),
  'PUT /api/heating-plants/:id/periods/:period/rules': s('Ausnahmen und Vereinbarungen gespeichert'),
  'PUT /api/heating-plants/:id/periods/:period/dhw-temperature': s('Warmwassertemperatur gespeichert'),
  'PUT /api/heating-plants/:id/monthly-info/:month': s('Monatliche Verbrauchsinformation gespeichert'),
  'PUT /api/units/:id/interim-gaps/:date': s('Antwort zu einer fehlenden Zwischenablesung gespeichert'),
  'DELETE /api/units/:id/interim-gaps/:date': s('Antwort zu einer fehlenden Zwischenablesung entfernt'),
  'POST /api/deposit-entries': s('Kautionsbuchung angelegt', 'deposit_entries'),
  'POST /api/deposit-entries/from-payment/:paymentId': s('Mietzahlung als Kaution umgebucht', 'deposit_entries'),
  'PUT /api/deposit-entries/:id': s('Kautionsbuchung geändert', 'deposit_entries'),
  'DELETE /api/deposit-entries/:id': s('Kautionsbuchung gelöscht', 'deposit_entries'),
  'POST /api/tenant-claims': s('Forderung angelegt', 'tenant_claims'),
  'PUT /api/tenant-claims/:id': s('Forderung geändert', 'tenant_claims'),
  'DELETE /api/tenant-claims/:id': s('Forderung gelöscht', 'tenant_claims'),
  'PUT /api/claim-numbers': s('Nummer der Forderung gespeichert', 'claim_numbers'),
  'POST /api/installment-plans': s('Ratenvereinbarung angelegt', 'installment_plans'),
  'PUT /api/installment-plans/:id': s('Ratenvereinbarung geändert', 'installment_plans'),
  'DELETE /api/installment-plans/:id': s('Ratenvereinbarung gelöscht', 'installment_plans'),
  'POST /api/documents': s('Dokument angelegt', 'documents'),
  'PUT /api/documents/:id': s('Dokument geändert', 'documents'),
  'DELETE /api/documents/:id': s('Dokument gelöscht', 'documents'),
  // Eigene Ordner der Unterlagen (#802)
  'POST /api/document-folders': s('Ordner angelegt', 'document_folders'),
  'PUT /api/document-folders/:id': s('Ordner geändert', 'document_folders'),
  'DELETE /api/document-folders/:id': s('Ordner gelöscht', 'document_folders'),
  'PUT /api/documents/:id/place': s('Dokument verschoben', 'documents'),
  'PUT /api/uploads/:file/place': s('Beleg verschoben', 'uploads'),
  'POST /api/uploads/:file/as-document': s('Beleg als Dokument abgelegt', 'documents'),
  'POST /api/documents/:id/attach-pdf': s('PDF an einen Eintrag von Mietfuchs gelegt', 'documents'),
  'POST /api/equipment': s('Gerät angelegt', 'equipment'),
  'POST /api/equipment/smoke-alarms': s('Rauchwarnmelder für die Wohnungen angelegt'),
  'PUT /api/equipment/:id': s('Gerät geändert', 'equipment'),
  'POST /api/equipment/:id/renew': s('Gerät erneuert', 'equipment'),
  'DELETE /api/equipment/:id': s('Gerät gelöscht', 'equipment'),
  // Prüfungen und eigene Termine (#801, PR 4)
  'PUT /api/equipment/:id/duties/:dutyKey': s('Prüfung eingestellt', 'equipment'),
  'POST /api/custom-reminders': s('Termin angelegt', 'custom_reminders'),
  'PUT /api/custom-reminders/:id': s('Termin geändert', 'custom_reminders'),
  'DELETE /api/custom-reminders/:id': s('Termin gelöscht', 'custom_reminders'),
  'POST /api/custom-reminders/:id/done': s('Termin erledigt', 'custom_reminders'),
  // Gespeicherte Ansichten der Berichte (#1147)
  'POST /api/letter-templates': s('Briefvorlage gespeichert', 'free_letter_templates'),
  'PUT /api/letter-templates/:id': s('Briefvorlage geändert', 'free_letter_templates'),
  'DELETE /api/letter-templates/:id': s('Briefvorlage gelöscht', 'free_letter_templates'),
  'POST /api/contractors': s('Dienstleister angelegt', 'contractors'),
  'POST /api/contractors/batch': s('Dienstleister übernommen', 'contractors'),
  'PUT /api/contractors/:id': s('Dienstleister geändert', 'contractors'),
  'DELETE /api/contractors/:id': s('Dienstleister gelöscht', 'contractors'),
  'POST /api/letters': s('Brief in den Unterlagen abgelegt', 'documents'),
  'POST /api/report-views': s('Ansicht gespeichert', 'report_views'),
  'PUT /api/report-views/:id': s('Ansicht geändert', 'report_views'),
  'DELETE /api/report-views/:id': s('Ansicht gelöscht', 'report_views'),
  // Darlehen (#1148)
  'POST /api/loans': s('Darlehen angelegt', 'loans'),
  'PUT /api/loans/:id': s('Darlehen geändert', 'loans'),
  'DELETE /api/loans/:id': s('Darlehen gelöscht', 'loans'),
  'PUT /api/loans/:id/years/:year': s('Jahreswert des Darlehens gespeichert', 'loans'),
  'DELETE /api/loans/:id/years/:year': s('Jahreswert des Darlehens gelöscht', 'loans'),
  'POST /api/loans/:id/repayments': s('Zahlung zum Darlehen angelegt', 'loans'),
  'PUT /api/loans/:id/repayments/:repaymentId': s('Zahlung zum Darlehen geändert', 'loans'),
  'DELETE /api/loans/:id/repayments/:repaymentId': s('Zahlung zum Darlehen gelöscht', 'loans'),
  'POST /api/loans/:id/files': s('Beleg an das Darlehen gelegt', 'loans'),
  'DELETE /api/loans/:id/files/:file': s('Beleg vom Darlehen entfernt', 'loans'),
  'POST /api/works': s('Arbeit angelegt', 'works'),
  'PUT /api/works/:id': s('Arbeit geändert', 'works'),
  'DELETE /api/works/:id': s('Arbeit gelöscht', 'works'),
  'POST /api/damages': s('Schaden angelegt', 'damages'),
  'PUT /api/damages/:id': s('Schaden geändert', 'damages'),
  'DELETE /api/damages/:id': s('Schaden gelöscht', 'damages'),
  // Mieterhöhung (#191, PR 3); die Antwort setzt ihren Satz selbst (Zustimmung, Ablehnung, Rücknahme).
  'POST /api/tenancies/:id/deposit-release': s('Schreiben zur Freigabe der Kaution als versendet markiert', 'tenancies'),
  'POST /api/tenancies/:id/rent-increases': s('Mieterhöhung als Entwurf angelegt', 'rent_increases'),
  // #1044: alle Entwürfe einer Gruppe in einem Schritt; ein Rücksprung nimmt sie zusammen zurück.
  'POST /api/rent-increase-group': s('Mieterhöhungen für mehrere Wohnungen als Entwurf angelegt', 'rent_increases'),
  // #1154: Der Satz nennt danach Runde und Zahl der Schreiben (db/rentIncreaseRounds.ts).
  'POST /api/rent-increase-rounds': s('Runde der Mieterhöhung gebildet'),
  'PUT /api/rent-increase-rounds/:id': s('Runde der Mieterhöhung umbenannt'),
  'POST /api/rent-increase-rounds/:id/letters': s('Schreiben einer Runde der Mieterhöhung geändert'),
  'DELETE /api/rent-increase-rounds/:id': s('Runde der Mieterhöhung aufgelöst'),
  'POST /api/rent-increases/:id/send': s('Mieterhöhung als versendet markiert', 'rent_increases'),
  'POST /api/rent-increases/:id/status': s('Antwort auf eine Mieterhöhung eingetragen', 'rent_increases'),
  'POST /api/rent-increases/:id/undo': s('Versand oder Antwort der Mieterhöhung zurückgesetzt', 'rent_increases'),
  'DELETE /api/rent-increases/:id': s('Entwurf einer Mieterhöhung gelöscht', 'rent_increases'),
  // Kontoauszug (#188); die Vorschau (…/import/plan) liest nur.
  'POST /api/bank/import': s('Kontoauszug eingelesen', 'bank_imports'),
  'PUT /api/bank/accounts/:id': s('Konto geändert', 'bank_accounts'),
  'PUT /api/bank/accounts/:id/foreign-days/:day': s('Hinweis zu fremder Währung erledigt', 'bank_accounts'),
  'DELETE /api/bank/accounts/:id': s('Konto entfernt', 'bank_accounts'),
  'DELETE /api/bank/imports/:id': s('Import zurückgenommen', 'bank_imports'),
  'DELETE /api/bank/refused-statements/:id': s('Hinweis auf einen abgelehnten Auszug erledigt', 'bank_refused_statements'),
  'DELETE /api/bank/payers/:id': s('Gemerkten Zahler gelöscht', 'tenancy_payers'),
  // Teil 2: Der Buchungslauf nennt die Zahl (retitleCurrentGroup in db/bank.ts); die Vorschau (…/links/plan) liest nur.
  'POST /api/bank/links': s('Umsätze aus dem Kontoauszug gebucht', 'bank_transaction_links'),
  'DELETE /api/bank/links/:id': s('Zuordnung gelöst', 'bank_transaction_links'),
  'PUT /api/bank/transactions/:id': s('Umsatz zurückgeholt', 'bank_transactions'),
  // #695: Der Satz nennt danach die Zahl („24 Zählerstände aus einer Tabelle eingelesen“, `retitleCurrentGroup`); die
  // Vorschau (…/plan) liest nur.
  'POST /api/import/readings': s('Zählerstände aus einer Tabelle eingelesen', 'readings'),
  'POST /api/readings/on-date': s('Zählerstände zu einem Stichtag erfasst', 'readings'),
  'POST /api/import/units': s('Wohnungen aus einer Tabelle eingelesen', 'units'),
  'POST /api/import/payments': s('Zahlungen aus einer Tabelle eingelesen', 'payments'),
  'POST /api/import/costs': s('Kosten aus einer Tabelle eingelesen', 'cost_items'),
  'POST /api/import/contractors': s('Dienstleister aus einer Tabelle eingelesen', 'contractors'),
  'POST /api/import/tenancies': s('Mietverhältnisse aus einer Tabelle eingelesen', 'tenancies'),
  'POST /api/co2-refunds': s('CO₂-Erstattung angelegt'),
  'PUT /api/co2-refunds/:id': s('CO₂-Erstattung geändert'),
  'DELETE /api/co2-refunds/:id': s('CO₂-Erstattung gelöscht'),
  'POST /api/heating-plants/:id/deliveries': s('Lieferung angelegt', 'fuel_deliveries'),
  'PUT /api/fuel-deliveries/:id': s('Lieferung geändert', 'fuel_deliveries'),
  'POST /api/fuel-deliveries/:id/reassign-credit': s('Gutschrift einer anderen Lieferung zugeordnet', 'fuel_deliveries'),
  'DELETE /api/fuel-deliveries/:id': s('Lieferung gelöscht', 'fuel_deliveries'),
  'PUT /api/properties/:id/degree-days': s('Gradtagzahlen gespeichert'),
  'PUT /api/heating-plants/:id/period': s('Zeitraum der Heizung geändert', 'heating_plants'),
  'PUT /api/heating-plants/:id/separate': s('Getrennte Heizkostenabrechnung umgestellt', 'heating_plants'),
  'POST /api/heating-settlement/:plant/:period/close': s('Heizkostenabrechnung abgeschlossen'),
  'PUT /api/heating-settlement/:plant/:period/close': s('Versanddatum der Heizkostenabrechnung gespeichert'),
  'PUT /api/heating-settlement/:plant/:period/dispatch/:tenancyId': s('Versand der Heizkostenabrechnung an einen Mieter gespeichert', 'settlement_dispatches'),
  'POST /api/heating-settlement/:plant/:period/objections': s('Einwendung gegen die Heizkostenabrechnung eingetragen', 'settlement_objections'),
  'PUT /api/heating-settlement/:plant/:period/objections/:id': s('Einwendung gegen die Heizkostenabrechnung geändert', 'settlement_objections'),
  'DELETE /api/heating-settlement/:plant/:period/objections/:id': s('Einwendung gegen die Heizkostenabrechnung gelöscht', 'settlement_objections'),
  'DELETE /api/heating-settlement/:plant/:period/close': s('Heizkostenabrechnung wieder geöffnet'),
  'PUT /api/properties/:id/period': s('Abrechnungszeitraum geändert', 'properties'),
  'PUT /api/letter-texts': s('Texte des Anschreibens geändert'),
  'PUT /api/properties/:id/letter-texts': s('Texte des Anschreibens für das Objekt geändert'),
  'PUT /api/rent-letter-texts/:kind': s('Texte des Schreibens zur Mieterhöhung geändert'),
  'PUT /api/properties/:id/rent-letter-texts/:kind': s('Texte des Schreibens zur Mieterhöhung für das Objekt geändert'),
  'PUT /api/demand-letter-texts/:kind': s('Texte eines Schreibens an Mieter geändert'),
  'PUT /api/properties/:id/demand-letter-texts/:kind': s('Texte eines Schreibens an Mieter für das Objekt geändert'),
  // #415, Teil 2b: Logo und Briefpapier; Dateien kommen mit derselben Anfrage (hochladen, ersetzen, entfernen).
  'PUT /api/letter-design': s('Logo und Briefpapier geändert'),
  'PUT /api/properties/:id/letter-design': s('Logo und Briefpapier für das Objekt geändert', 'properties'),
  'PUT /api/settlement/:period/letters/:tenancyId': s('Anschreiben an einen Mieter angepasst'),
  'PUT /api/heating-settlement/:plant/:period/letters/:tenancyId': s('Anschreiben an einen Mieter angepasst'),
  // #317: die angekündigte Vorauszahlung als Stufe der Staffel. Der Plan (…/prepayment-steps/plan) liest nur.
  'POST /api/settlement/:period/prepayment-steps': s('Angekündigte Vorauszahlung in die Staffel übernommen', 'tenancies'),
  'POST /api/heating-settlement/:plant/:period/prepayment-steps': s('Angekündigte Heizvorauszahlung in die Staffel übernommen', 'tenancies'),
  // #608: Der Satz nennt danach die Zahl („12 Mietzahlungen als bezahlt erfasst“, `retitleCurrentGroup`); die Vorschau
  // (…/mark-paid/plan) liest nur.
  'POST /api/rentledger/:year/mark-paid': s('Mietzahlungen als bezahlt erfasst', 'payments'),
  'POST /api/settlement/:period/close': s('Abrechnung abgeschlossen', 'closed_settlements'),
  'PUT /api/settlement/:period/close': s('Versanddatum der Abrechnung gespeichert', 'closed_settlements'),
  'PUT /api/settlement/:period/dispatch/:tenancyId': s('Versand der Abrechnung an einen Mieter gespeichert', 'settlement_dispatches'),
  // #1021: Nachberechnung zu einer Abrechnung unter Vorbehalt; die Vorschau liest nur.
  'POST /api/settlement/:period/supplements': s('Nachberechnung angelegt', 'supplementary_settlements'),
  'PUT /api/settlement/:period/supplements/:id': s('Versanddatum der Nachberechnung gespeichert', 'supplementary_settlements'),
  'DELETE /api/settlement/:period/supplements/:id': s('Nachberechnung gelöscht', 'supplementary_settlements'),
  'POST /api/settlement/:period/objections': s('Einwendung gegen die Abrechnung eingetragen', 'settlement_objections'),
  'PUT /api/settlement/:period/objections/:id': s('Einwendung gegen die Abrechnung geändert', 'settlement_objections'),
  'DELETE /api/settlement/:period/objections/:id': s('Einwendung gegen die Abrechnung gelöscht', 'settlement_objections'),
  'DELETE /api/settlement/:period/close': s('Abrechnung wieder geöffnet', 'closed_settlements'),
  // #316 (S1-7.1): Rechnungen nach dem Abschluss ausstellen und ihre lesbare Fassung ablegen.
  'POST /api/settlement/:period/invoices': s('Rechnung ausgestellt', 'issued_invoices'),
  // #316 (S1-7.3): Rechnung H der getrennten Heizkostenabrechnung nachträglich ausstellen.
  'POST /api/heating-settlement/:plant/:period/invoices': s('Rechnung ausgestellt', 'issued_invoices'),
  'POST /api/invoices/:number/pdf': s('Lesbare Fassung einer Rechnung abgelegt', 'documents'),
  'POST /api/upload': s('Beleg hochgeladen', 'uploads'),
  // #1247: Der Verlauf nennt dazu den Zugang.
  'POST /api/v1/readings': s('Ablesung angelegt', 'readings'),
  'POST /api/v1/receipts': s('Beleg abgelegt', 'uploads'),
  // Der Abbruch entfernt den eben hochgeladenen Beleg wieder (`cancel` in index.ts).
  'POST /api/ai/cancel/:id': s('Auswertung eines Belegs abgebrochen', 'uploads'),
  'POST /api/extract': s('Beleg mit KI ausgewertet', 'uploads'),
  'POST /api/intake': s('Beleg mit KI ausgewertet', 'uploads'),
  'POST /api/heating-plants/:id/service-statement': s('Messdienstabrechnung hochgeladen', 'uploads'),
  'POST /api/heating-plants/:id/fuel-invoice': s('Lieferantenrechnung hochgeladen', 'uploads'),
  'PUT /api/assessments/:id': s('Auswertung eines Belegs geändert'),
  // Der Satz nennt danach, was gebucht wurde („Beleg gebucht (13 Zeilen verknüpft)“, `bookingTitle`, `retitleCurrentGroup`).
  'POST /api/assessments/:id/book': s('Beleg gebucht', 'cost_items'),
  'PUT /api/uploads/:file': s('Objekt oder Jahr eines Belegs geändert', 'uploads'),
  'DELETE /api/uploads/:file': s('Beleg gelöscht', 'uploads'),
  // #1294: Der Satz nennt danach den Beleg oder das Dokument (`retitleCurrentGroup`).
  'DELETE /api/missing-files/:store/:file': s('Eintrag ohne Datei entfernt'),
  // #974: mehrere Belege in einem Schritt. Der Satz nennt danach die Zahl („30 Belege gelöscht“) bzw. bei einem den Namen
  // (`retitleCurrentGroup`); ohne Tabelle, sonst hängte der Titel den Namen des ersten Belegs an.
  'POST /api/uploads/delete': s('Belege gelöscht'),
  // #318, Schritt 4: Der Satz wird nach dem Rücksprung durch den genauen ersetzt („Rückgängig: …“, „Zurückgekehrt zum
  // Stand vor …“, db/revert.ts).
  'POST /api/journal/:id/revert': s('Rücksprung im Verlauf'),
}

// Nach diesen beiden fragt der Rücksprung (`goneBefore` in db/revert.ts).
export const REVERT_ROUTE = '/api/journal/:id/revert'
export const MISSING_FILE_ROUTE = '/api/missing-files/:store/:file'

// Vorschauen schreiben in der Schlange, rollen aber immer zurück (dryRun.ts); ihre Gruppe bliebe leer.
// Sie haben bewusst keinen Satz, und `journalMeta` übergeht sie still. Dieselbe Liste nimmt der Wächter
// in journal-routes.test.ts aus.
export const DRY_RUN_ROUTES: ReadonlySet<string> = new Set([
  // #188: Vorschau eines Kontoauszugs; schreibt nichts.
  'POST /api/bank/import/plan',
  'POST /api/bank/links/plan',
  // #695: Vorschau einer Tabelle mit Zählerständen; schreibt nichts.
  'POST /api/import/readings/plan',
  'POST /api/import/tenancies/plan',
  'POST /api/import/contractors/plan',
  'POST /api/import/costs/plan', 'POST /api/import/payments/plan', 'POST /api/import/units/plan',
  'POST /api/heating-plants/:id/period/preview',
  'POST /api/heating-plants/:id/separate/preview',
  'POST /api/properties/:id/period/preview',
  'POST /api/settlement/:period/supplements/preview',
  'POST /api/journal/:id/revert/preview',
  // #318: Einspielen einer Sicherung, geprüft an einer Kopie; schreibt nichts.
  'POST /api/prior-versions/:name/restore/preview',
])

// Routen, die bei einer Anfrage mehr als einmal schreiben (#318, Schritt 4). Fachlich ist das eine Aktion; schreibt
// zwischen den Teilen eine andere Anfrage, entstehen mehrere Gruppen, die die gemeinsame Anfrage-Kennung
// (`change_groups.request_id`) zu einem Eintrag im Verlauf verbindet. Ein Rücksprung nimmt einen Eintrag immer ganz
// zurück (ab seiner ältesten Gruppe). journal-routes.test.ts verlangt für jede Route mit mehr als einem Schreibvorgang
// einen Eintrag hier, mit Grund; die Liste soll nur kürzer werden.
export const MULTI_WRITE_ROUTES: Readonly<Record<string, string>> = {
  'POST /api/extract': 'Beleg speichern, dann die KI-Auswertung (bis zu Minuten), dann Rechnungsdatum und Auswertung; ein Abbruch entfernt den Beleg wieder.',
  'POST /api/intake': 'Wie /api/extract, dazu die Kennzeichnung als Zählerfoto.',
  'POST /api/heating-plants/:id/service-statement': 'Beleg speichern, dann die KI-Auswertung; ein Abbruch entfernt den Beleg wieder.',
  'POST /api/heating-plants/:id/fuel-invoice': 'Beleg speichern, dann die KI-Auswertung, dann das Rechnungsdatum.',
}

// Durchsicht #891, S4: Mit `replace` ändert die Karte „Betriebsstrom“ eine vorhandene Buchung; der Verlauf soll das
// nicht „angelegt“ nennen. Der Satz hängt hier am Rumpf der Anfrage.
const OPERATING_POWER_ROUTE = 'POST /api/heating-plants/:id/operating-power'
const OPERATING_POWER_CHANGED = s('Betriebsstrom der Heizung geändert', 'cost_items')

// #947, Durchsicht K4: Ändert die Anfrage nur die Vorgaben der Anpassung (keine Texte, keine weiteren Angaben), heißt der
// Eintrag danach; mit Texten bleibt der Satz der Texte.
const LETTER_TEXT_ROUTES: Readonly<Record<string, RouteSentence>> = {
  'PUT /api/letter-texts': s('Vorgaben zur Anpassung der Vorauszahlung geändert'),
  'PUT /api/properties/:id/letter-texts': s('Vorgaben zur Anpassung der Vorauszahlung für das Objekt geändert'),
}
// #1038: ebenso, wenn die Anfrage nur die Termine ändert.
const LETTER_DATE_ROUTES: Readonly<Record<string, RouteSentence>> = {
  'PUT /api/letter-texts': s('Termine des Anschreibens geändert'),
  'PUT /api/properties/:id/letter-texts': s('Termine des Anschreibens für das Objekt geändert'),
}
const onlyPart = (body: object, part: 'adjustRules' | 'letterDates'): boolean => {
  const texts: unknown = Reflect.get(body, 'texts')
  const noTexts = texts === undefined || (texts !== null && typeof texts === 'object' && Object.keys(texts).length === 0)
  return Reflect.get(body, part) !== undefined && noTexts && Object.keys(body).every((k) => k === 'texts' || k === part)
}

// `null`: Die Route hat keinen Satz und wird nicht erfasst (index.ts, `journalMeta`). `body`: der Rumpf der Anfrage, für
// Routen, deren Satz davon abhängt.
const PROPERTY_ARCHIVED = s('Objekt archiviert', 'properties')
const PROPERTY_RESTORED = s('Objekt wiederhergestellt', 'properties')
const SEPARATE_ON = s('Getrennte Heizkostenabrechnung eingeschaltet', 'heating_plants')
const SEPARATE_OFF = s('Getrennte Heizkostenabrechnung ausgeschaltet', 'heating_plants')

export function routeSentence(method: string, route: string, body?: unknown): RouteSentence | null {
  const key = `${method} ${route}`
  if (key === OPERATING_POWER_ROUTE && body !== null && typeof body === 'object') {
    const replace: unknown = Reflect.get(body, 'replace')
    if (typeof replace === 'string' && replace !== '') return OPERATING_POWER_CHANGED
  }
  // #991: Der Verlauf sagt, was geschah, wie Knopf und Mitteilung (die Rückfrage zu gleichem Zeitraum benennt index.ts um)
  if (body !== null && typeof body === 'object') {
    if (key === 'PUT /api/properties/:id/archive') return Reflect.get(body, 'archivedOn') === null ? PROPERTY_RESTORED : PROPERTY_ARCHIVED
    if (key === 'PUT /api/heating-plants/:id/separate') {
      const on: unknown = Reflect.get(body, 'separate')
      if (on === true) return SEPARATE_ON
      if (on === false) return SEPARATE_OFF
    }
  }
  const rulesOnly = LETTER_TEXT_ROUTES[key]
  if (rulesOnly && body !== null && typeof body === 'object' && onlyPart(body, 'adjustRules')) return rulesOnly
  const datesOnly = LETTER_DATE_ROUTES[key]
  if (datesOnly && body !== null && typeof body === 'object' && onlyPart(body, 'letterDates')) return datesOnly
  return ROUTE_SENTENCES[key] ?? null
}

// Sätze, die eine Umbenennung abgelöst hat (#490: Schnellerfassung und Belegordner sind die Seite „Belege“). Gespeichert
// bleibt der alte Satz; der Verlauf zeigt den neuen (`currentDescription`), damit kein Eintrag eine Seite nennt, die es
// nicht mehr gibt. Die Suche im Verlauf findet ältere Einträge weiter unter dem alten Wortlaut.
export const RENAMED_SENTENCES: Readonly<Record<string, string>> = {
  'Beleg in der Schnellerfassung ausgewertet': 'Beleg mit KI ausgewertet',
  'Beleg im Posteingang geändert': 'Objekt oder Jahr eines Belegs geändert',
  // #991: Der Verlauf spricht die Wörter der Knöpfe („+ Gerät anlegen“, „Löschen …“, „Als versendet markieren …“)
  'Ausstattung angelegt': 'Gerät angelegt',
  'Ausstattung geändert': 'Gerät geändert',
  'Ausstattung erneuert': 'Gerät erneuert',
  'Ausstattung gelöscht': 'Gerät gelöscht',
  'Arbeit eingetragen': 'Arbeit angelegt',
  'Schaden erfasst': 'Schaden angelegt',
  'Heizanlage entfernt': 'Heizanlage gelöscht',
  'Dokument abgelegt': 'Dokument angelegt',
  'Mieterhöhung als versendet gespeichert': 'Mieterhöhung als versendet markiert',
  'Schreiben zur Freigabe der Kaution vermerkt': 'Schreiben zur Freigabe der Kaution als versendet markiert',
  'Schätzung nach § 9a entfernt': 'Schätzung nach § 9a gelöscht',
  'Gemerkten Zahler entfernt': 'Gemerkten Zahler gelöscht',
  'Heizperiode der Anlage umgestellt': 'Zeitraum der Heizung geändert',
}
export const currentDescription = (description: string): string => RENAMED_SENTENCES[description] ?? description
