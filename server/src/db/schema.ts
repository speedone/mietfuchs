// Das Schema der Datenbank (#55). Eine Tabelle je Sammlung der bisherigen db.json, dazu die
// Tabellen, in die verschachtelte Listen auseinandergelegt sind.
//
// Das maßgebliche Datenmodell bleibt `shared/types.ts`, von Hand geschrieben, weil der Browser
// es benutzt und nichts von Drizzle wissen darf. Dass beide Seiten zueinander passen, hält
// `server/test/schema.test.ts` zur Übersetzungszeit fest.
//
// Zwei Dinge gelten durchgehend:
//   Geld ist immer ein ganzzahliger Cent-Betrag, nie eine Gleitkommazahl in Euro.
//   Zeitangaben sind ISO-Zeichenketten mit inklusiven Grenzen, gerechnet in UTC.

import { sql } from 'drizzle-orm'
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import type {
  ArchiveReason,
  Labor35aKind,
  PaymentMethod,
  CaretakerTask,
  RentLetterBlock, DemandLetterBlock, DemandLetterKind, FreeLetterAudience, FiledLetterContent,
  InvoiceKind,
  LandlordVatStatus,
  VatByRate,
  VatEndReason,
  VatOnTop,
  VatTreatmentKind,
  UnitKind,
  UnitUsage,
  BrowserId,
  AgreedOtherwise,
  AiJsonMode,
  AiProviderKind,
  AiSlotName,
  AreaBasisHeat,
  AssessmentBooking,
  AssessmentSource,
  ChangeSplit,
  Co2Method,
  Co2Restriction,
  CaptureMethod,
  CostKey,
  CostModel,
  HeatingModel,
  SelfSupplyKind,
  DepositEntryKind,
  InstallmentSubject,
  DocumentKind,
  DepositForm,
  DepositPurpose,
  DepositStatus,
  PaymentKind,
  StoredClaimKind,
  DevicesInstalledAfter,
  DevicesRemote,
  DhwMethod,
  EstimateCause,
  ExemptionScope,
  EstimateMethod,
  EstimatePart,
  EstimateValueUnit,
  ExternalMeasure,
  FederalState,
  FuelGrade,
  FuelQuantityUnit,
  CreditNoteKind,
  GasBasis,
  HcaScale,
  ServiceHeatUnit,
  SourceRule,
  HeatGeneration,
  HeatingExemption,
  HeatPumpMajority,
  HeatingEnergy,
  HeatingMethod,
  EquipmentCondition,
  EquipmentOwnership,
  ReportViewSettings,
  WorkKind,
  DamageCause,
  DamageInsurance,
  DamageStatus,
  EquipmentResponsible,
  HeatingPart,
  OperatingPower,
  OperatingPowerHandling,
  OperatingPowerMethod,
  PreviousSupply,
  HeatingRole,
  HeatingSource,
  HeatingSupply,
  HeatingTarget,
  HotWater,
  InsulationRule,
  InterimGapStatus,
  LetterAdjustmentMode,
  LetterBlock,
  NewDevicesInstall,
  MeterType,
  PeriodKey,
  SpreadYears,
  PropertyKind,
  RentDueRule,
  RentChangeReason,
  RentIncreaseKind,
  RentIncreaseStatus,
  ParkingMode,
  RentKind,
  Settings,
  StoredAssessment,
  UploadKind,
  StockUnit,
  SmallRepairYearBasis, FinancingDecision, LoanRepaymentKind, LoanTermKind,
} from '../../../shared/types.ts'
import type { JournalActorKind } from '../../../shared/journal.ts'

// Die Werte der Aufzählungstypen stehen hier noch einmal, weil `shared/types.ts` bewusst keinen
// Laufzeitanteil hat und eine Prüfbedingung einen solchen braucht. Ausgeführt werden sie, weil
// der Validator (validate.ts) dieselben Listen braucht: Er prüft genau das, was die Datenbank
// gleich verlangen wird, und eine zweite Abschrift liefe irgendwann davon weg.
//
// Dass sie doppelt stehen, ist deshalb unvermeidlich, aber nicht ungesichert: `exactly<T>()`
// unten bindet jede Liste an ihren Domänentyp, und zwar **in beide Richtungen**. Ein Wert zu
// viel fällt ohnehin auf, weil er nicht in den Typ passt. Der gefährlichere Fall ist der
// fehlende Wert, denn den bemerkt kein Typ von selbst: Die Spalte nähme ihn weiterhin an, aber
// die Prüfbedingung wiese ihn ab, und die Datenbank verweigerte plötzlich gültige Daten. Ein
// neuer Zählertyp in shared/types.ts, der hier vergessen wird, ließe sich also nicht mehr
// speichern. Genau das fängt die zweite Richtung ab.
const exactly =
  <T extends string>() =>
  <L extends readonly T[]>(values: L & ([T] extends [L[number]] ? unknown : never)): L =>
    values

export const COST_KEYS = exactly<CostKey>()(['area', 'persons', 'units', 'direct', 'meter', 'custom', 'external', 'amounts', 'heatingSystem', 'devices'] as const)
export const EXTERNAL_MEASURES = exactly<ExternalMeasure>()(['mea', 'area', 'units'] as const)
// Was ein Zähler ohne Wohnung misst (#98). Gespeichert wird nur `common`; der Hauptzähler des Objekts hat keinen Eintrag
// (`Meter.scope` kennt `property` zusätzlich, für den Aufrufer, nie in der Datei), deshalb nicht über `exactly`.
export const METER_SCOPES = ['common'] as const
export const ROOM_SPLITS = ['area', 'persons'] as const
export const REST_KEYS = ['area', 'persons', 'units', 'meter', 'landlord', 'selfUse', 'standard'] as const
export const REST_GROUP_KEYS = ['area', 'persons', 'units', 'direct'] as const
export const REST_TARGET_KINDS = ['landlord', 'selfUse', 'excluded', 'group'] as const
export const COST_MODELS = exactly<CostModel>()(['settlement', 'flatRate', 'inclusive'] as const)
// Für die Heizung zusätzlich „Mieter heizt selbst“ (Heizung PR 19, #97).
export const HEATING_MODELS = exactly<HeatingModel>()([...COST_MODELS, 'selfSupply'] as const)
// Zahlungsweg des Mieters (#945); gespeichert wird nur 'lastschrift', NULL heißt Überweisung.
export const PAYMENT_METHODS = exactly<PaymentMethod>()(['ueberweisung', 'lastschrift'] as const)
export const SELF_SUPPLY_KINDS = exactly<SelfSupplyKind>()(['perUnit', 'central'] as const)
// Die Nutzung einer Einheit ab einem Tag (#259).
export const UNIT_USAGES = exactly<UnitUsage>()(['vermietet', 'eigen', 'ausgenommen'] as const)
// Die Art einer Einheit (#316, #697; shared/unitKind.ts); `NULL` heißt nicht gewählt.
export const UNIT_KINDS = exactly<UnitKind>()(['wohnung', 'gewerbe', 'stellplatz', 'lager'] as const)
export const METER_TYPES = exactly<MeterType>()(['kaltwasser', 'warmwasser', 'strom', 'waerme', 'hkv', 'sonstig'] as const)
export const HEATING_PARTS = exactly<HeatingPart>()(['fuel', 'operating', 'metering'] as const)
// Betriebsstrom der Heizung (Heizung PR 15, #212): an Heizkosten `included`, am Allgemeinstrom `deduction`.
export const OPERATING_POWER = exactly<OperatingPower>()(['included', 'deduction'] as const)
// Wie der Betriebsstrom einer Heizanlage erfasst ist (#266); Beschriftungen in shared/operatingPower.ts.
export const OPERATING_POWER_HANDLINGS = exactly<OperatingPowerHandling>()(['ownMeter', 'deducted', 'landlordPays'] as const)
// Der Weg einer Schätzung des Betriebsstroms (#891): nach Geräten, mit Zwischenzähler, Betrag selbst geschätzt.
export const OPERATING_POWER_METHODS = exactly<OperatingPowerMethod>()(['estimate', 'measured', 'own'] as const)
// Wer vor der Umstellung auf Wärmelieferung versorgte (Heizung PR 16, #213).
export const PREVIOUS_SUPPLIES = exactly<PreviousSupply>()(['landlord', 'tenant'] as const)
// Die Art einer Zahlung (#280): Miete oder Nachzahlung/Guthaben aus der Abrechnung.
export const PAYMENT_KINDS = exactly<PaymentKind>()(['rent', 'settlement', 'tenantClaim'] as const)
// Die Fälligkeit der Miete laut Vertrag (#334); NULL heißt gesetzlich. Beschriftungen in client/src/tenancyModel.ts.
export const RENT_DUE_RULES = exactly<RentDueRule>()(['startWorkday', 'dayOfMonth', 'inArrears'] as const)
// Mieterhöhung (#191): Art einer Stufe der Kaltmiete, Art der Miete, Art und Stand eines Verlangens; Beschriftungen im Client
// (client/src/tenancyModel.ts).
export const RENT_CHANGE_REASONS = exactly<RentChangeReason>()(['agreement', 'staggered', 'index', 'comparison', 'modernization'] as const)
export const RENT_KINDS = exactly<RentKind>()(['free', 'staggered', 'index'] as const)
// Stellplatz am Mietverhältnis (#829): mit der Wohnung (in der Miete enthalten) oder als eigener Posten.
export const PARKING_MODES = exactly<ParkingMode>()(['included', 'separate'] as const)
export const RENT_INCREASE_KINDS = exactly<RentIncreaseKind>()(['comparison', 'index'] as const)
export const RENT_INCREASE_STATUS = exactly<RentIncreaseStatus>()(['draft', 'sent', 'agreed', 'partial', 'refused', 'withdrawn'] as const)
export const DEPOSIT_STATUS = exactly<DepositStatus>()(['offen', 'erhalten', 'teilweise', 'zurückgezahlt'] as const)
// Kautionsbuchungen (#228): Art, Zweck einer Verrechnung und Form der Sicherheit; Beschriftungen im Client.
export const DEPOSIT_ENTRY_KINDS = exactly<DepositEntryKind>()(['received', 'interest', 'applied', 'refunded', 'handedOver'] as const)
export const DEPOSIT_PURPOSES = exactly<DepositPurpose>()(['rent', 'settlement', 'damage', 'other'] as const)
export const DEPOSIT_FORMS = exactly<DepositForm>()(['account', 'pledged', 'guarantee', 'other'] as const)
// Kleinreparaturklausel (#982): Bezug des Anteils der Jahresmiete. Die Grenzen der Eingabe stehen in shared/smallRepair.ts
// (`SMALL_REPAIR_MAX_CENTS`, `SMALL_REPAIR_MAX_PERCENT_TENTHS`); schema.ts nimmt aus shared/ nur Typen, deshalb die Zahlen
// hier noch einmal (api-kleinreparatur.test.ts hält beide gleich).
export const SMALL_REPAIR_YEAR_BASES = exactly<SmallRepairYearBasis>()(['cold', 'gross'] as const)
export const SMALL_REPAIR_MAX_CENTS = 1_000_000
export const SMALL_REPAIR_MAX_PERCENT_TENTHS = 1000
export const CARETAKER_TASKS = exactly<CaretakerTask>()(['Gebäudereinigung', 'Straßenreinigung', 'Gartenpflege'] as const)
const AI_PROVIDERS = exactly<AiProviderKind>()(['ollama', 'openai'] as const)
const AI_JSON_MODES = exactly<AiJsonMode>()(['auto', 'schema', 'object', 'prompt'] as const)
const AI_SLOT_NAMES = exactly<AiSlotName>()(['text', 'images'] as const)
// Die Bausteine des Anschreibens und die Wahl der Anpassung (#415); Beschriftungen in shared/letter.ts.
export const LETTER_BLOCKS = exactly<LetterBlock>()(['subject', 'salutation', 'intro', 'credit', 'creditMovedOut', 'creditOffset', 'backPayment', 'backPaymentDebit', 'balanced', 'adjustSuggestion', 'adjustCustom', 'receipts', 'attachments', 'closing', 'greeting', 'signature', 'paymentPurpose'] as const)
// Die freien Texte des Schreibens einer Mieterhöhung (#793); Beschriftungen in shared/rentLetterTexts.ts.
export const RENT_LETTER_BLOCKS = exactly<RentLetterBlock>()(['subject', 'salutation', 'intro', 'closing', 'greeting'] as const)
// Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225); Beschriftungen in shared/demandLetterTexts.ts.
export const DEMAND_LETTER_KINDS = exactly<DemandLetterKind>()(['rentReminder', 'settlementReminder', 'claimStatement', 'claimReminder'] as const)
export const FREE_LETTER_AUDIENCES = exactly<FreeLetterAudience>()(['tenant', 'contractor'] as const)
export const DEMAND_LETTER_BLOCKS = exactly<DemandLetterBlock>()(['subject', 'salutation', 'intro', 'purpose', 'closing', 'greeting'] as const)
export const LETTER_ADJUSTMENT_MODES = exactly<LetterAdjustmentMode>()(['none', 'suggestion', 'custom'] as const)
// Die Regel, nach der eine aufgeteilte Rechnung ihre Teile ergibt (#455); weitere kommen in 1.x mit eigener Bedingung.
export const SOURCE_RULES = exactly<SourceRule>()(['days'] as const)
export const UPDATE_CHECK = exactly<NonNullable<Settings['updateCheck']>>()(['on', 'off'] as const)

// Prüfbedingung „dieser Betrag ist nicht negativ“. Als Helfer, damit an jeder Stelle dasselbe
// steht und der Grund je Spalte daneben als Kommentar auftaucht statt als Wiederholung.
const notNegative = (name: string, column: string) => check(name, sql.raw(`"${column}" >= 0`))

// Prüfbedingung „dieser Wert ist einer aus der Liste“.
//
// Nötig, weil `text(..., { enum: [...] })` allein **nur den Übersetzer** bindet und im
// erzeugten SQL nichts hinterlässt. Für den Browser und für unseren Code reicht das, für die
// Datenbank nicht: Ein fremder Wert käme unbemerkt hinein, etwa über ein Backup aus einer
// späteren Version oder durch Bearbeiten der Datei von Hand. Ein unbekannter Umlageschlüssel
// verteilte dann gar nichts, und die Position fiele still dem Vermieter zu.
//
// NULL lässt die Bedingung durch; ob die Spalte leer sein darf, sagt `notNull` und sonst
// niemand. SQLite wertet eine Prüfbedingung nur als verletzt, wenn sie falsch ist, und ein
// Vergleich mit NULL ist unbekannt, nicht falsch.
const oneOf = (name: string, column: string, values: readonly string[]) =>
  check(name, sql.raw(`"${column}" IN (${values.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')})`))

// Prüfbedingung „ein Tag JJJJ-MM-TT“ nach der Form; NULL lässt sie durch.
const dayCheck = (name: string, column: string) => check(name, sql.raw(`"${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`))

// Prüfbedingung „ein Zeitraumschlüssel 'JJJJ-MM' mit Monat 01 bis 12“ (#208, G-C3). Ob es diesen
// Zeitraum für das Objekt gibt, weiß die Datenbank nicht; das prüft repository.ts beim Schreiben,
// und `orphanPeriodKeys` fragt es beim Wiederherstellen über den ganzen Bestand ab. NULL lässt sie
// durch wie `oneOf`.
const periodKeyCheck = (name: string, column: string) =>
  check(name, sql.raw(`"${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("${column}", 6, 2) AS INTEGER) BETWEEN 1 AND 12`))

// ---------- Objekte ----------

// Die Arten eines Objekts (#92). Sie steuern später Voreinstellungen und Oberfläche (#94); in
// Teil 1 werden sie nur gespeichert und angezeigt.
export const PROPERTY_KINDS = exactly<PropertyKind>()(['mfh', 'etw', 'efh', 'zfh', 'sonstiges'] as const)

// Die 16 Länder (Fristen und Feiertage, shared/holidays.ts). Dieselbe Liste steht dort mit den Namen;
// `exactly` hält beide am Typ fest.
// Gründe für das Archivieren eines Objekts (#802, Entwurf 2026-12-05 Abschnitt 15); nur für Hinweise.
export const ARCHIVE_REASONS = exactly<ArchiveReason>()(['verkauft', 'uebertragen', 'selbstgenutzt', 'sonstiges'] as const)

export const FEDERAL_STATES = exactly<FederalState>()(['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] as const)

// Ein Objekt ist zugleich die Abrechnungseinheit: ein Mehrfamilienhaus, eine vermietete
// Eigentumswohnung, ein Einfamilienhaus. Mehrere Gebäude, die gemeinsam abrechnen, sind *ein*
// Objekt (BGH VIII ZR 73/10); eine Rechnung für mehrere Objekte wird vorverteilt (#95).
//
// Vermieter, Bankverbindung und Zahlungsfrist dürfen je Objekt abweichen, etwa beim Haus der
// Eltern oder einer Erbengemeinschaft. `null` heißt „die Vorgabe aus den Einstellungen gilt“,
// eine leere Zeichenkette dagegen „bewusst keine“.
export const properties = sqliteTable(
  'properties',
  {
    id: text('id').primaryKey().notNull(),
    name: text('name').notNull(),
    kind: text('kind', { enum: PROPERTY_KINDS }).notNull(),
    address: text('address').notNull(),
    landlordName: text('landlord_name'),
    iban: text('iban'),
    paymentDeadlineDays: integer('payment_deadline_days'),
    // Anschrift und Kontakt des Vermieters und „Anschreiben mitdrucken“ (#415, Teil 2), abweichend von den
    // Einstellungen wie Vermieter und IBAN: null heißt „die Vorgabe gilt“.
    landlordAddress: text('landlord_address'),
    landlordContact: text('landlord_contact'),
    printLetter: integer('print_letter', { mode: 'boolean' }),
    // Positionen gleicher Kostenart in der Aufstellung des Mieters zusammenfassen (#946); NULL heißt nein (bisheriges
    // Verhalten), gespeichert wird nur ja. Ohne Bedingung.
    combineSameCategory: integer('combine_same_category', { mode: 'boolean' }),
    // Kabelanlage vor dem 01.12.2021 errichtet (#121); null heißt unbekannt.
    cableBuiltBeforeDec2021: integer('cable_built_before_dec_2021', { mode: 'boolean' }),
    // Beginnmonat der Abrechnungszeiträume von Anfang an (#208): 1 heißt Kalenderjahr. Die Zeiträume
    // werden berechnet (shared/period.ts), zusammen mit den Wechseln in `period_changes`.
    periodStartMonth: integer('period_start_month').notNull().default(1),
    // Angespannter Wohnungsmarkt (§ 5d CO2KostAufG, Heizung PR 18); null heißt unbekannt. Bei „ja“ die
    // Geltung der Verordnung (Abweichung 4 des Plans). Bedingungen im zweiten Schritt.
    tightMarket: integer('tight_market', { mode: 'boolean' }),
    tightMarketFrom: text('tight_market_from'),
    tightMarketTo: text('tight_market_to'),
    // Das Bundesland für Fristen nach Werktagen und die Feiertage am Ort (shared/deadlines.ts); null heißt
    // unbekannt, dann gelten nur die Feiertage aller Länder. Bedingung im zweiten Schritt.
    state: text('state', { enum: FEDERAL_STATES }),
    // Kopf der Anlage V (#96 PR 2): Aktenzeichen laut Grundsteuermessbescheid (Z. 6) und die vier Daten zu Kauf und Bau
    // (Z. 7 ab 2025). NULL heißt nicht eingetragen; jeder vorhandene Bestand bekommt NULL. Bedingungen im zweiten Schritt.
    groundTaxFileNumber: text('ground_tax_file_number'),
    purchaseContractOn: text('purchase_contract_on'),
    ownershipTransferOn: text('ownership_transfer_on'),
    buildingApplicationOn: text('building_application_on'),
    completedOn: text('completed_on'),
    // Vorzeitiges Ende der Verteilung nach § 82b Abs. 2 EStDV (#262): das Jahr, in dem der noch nicht abgezogene Rest
    // aller verteilten Positionen des Objekts abgezogen wird (Verkauf, Schenkung, Erbfall, Ende der Vermietung). NULL
    // heißt kein Ende. Bedingung im zweiten Schritt.
    spreadRestYear: integer('spread_rest_year'),
    // Kappungsgrenzen-Verordnung nach § 558 Abs. 3 Satz 2, 3 BGB (#191): ja (15 %), nein (20 %), NULL unbekannt (rechnet mit
    // 15 %). Getrennt von `tight_market`. Bedingung im zweiten Schritt.
    rentCapReduced: integer('rent_cap_reduced', { mode: 'boolean' }),
    // Hinweis zu anschaffungsnahen Herstellungskosten (#261, #801 PR 7, Schritt 0122): Anschaffungskosten des Gebäudes
    // ohne Grund und Boden und ohne Umsatzsteuer in Cent, und ab welchem Anteil der Grenze gewarnt wird (Prozent). NULL
    // heißt nicht eingetragen. **Ohne Bedingung**: Eine Bedingung an einer neuen Spalte verlangte einen zweiten Schritt
    // mit Neubau von `properties`; die Grenzen prüft das Repository (`mergeProperty`).
    buildingAcquisitionCostCents: integer('building_acquisition_cost_cents'),
    acquisitionWarnPercent: integer('acquisition_warn_percent'),
    // Kauf (#1148): was das ganze Objekt mit Grund und Boden gekostet hat, die Nebenkosten des Kaufs und, bei Eigennutzung,
    // der Kaufpreis des vermieteten Teils, in Cent. Etwas anderes als `building_acquisition_cost_cents` (nur Gebäude, für
    // die 15-%-Grenze). NULL heißt nicht eingetragen. **Ohne Bedingung** wie Schritt 0122, geprüft in `mergeProperty`.
    purchasePriceCents: integer('purchase_price_cents'),
    purchaseCostsCents: integer('purchase_costs_cents'),
    rentedPurchasePriceCents: integer('rented_purchase_price_cents'),
    // Objekte archivieren (#802, Entwurf 2026-12-05 Abschnitt 15, Schritt 0124): Übergang von Nutzen und Lasten, Grund
    // und, beim Verkauf freiwillig, der Tag des Kaufvertrags. NULL heißt nicht archiviert. Der Schalter wirkt nur auf
    // Auswahllisten und Erinnerungen nach dem Übergang, nie auf eine Rechnung. **Ohne Bedingung** wie die Angaben aus
    // Schritt 0122: Eine Bedingung verlangte einen Neubau von `properties`; Datum und Grund prüft das Repository.
    archivedOn: text('archived_on'),
    archiveReason: text('archive_reason', { enum: ARCHIVE_REASONS }),
    saleContractOn: text('sale_contract_on'),
    // Umsatzsteuer (#316, Stufe 1, Schritt 0129): Steuernummer und USt-IdNr. am Objekt (NULL: die der Einstellungen
    // gelten), eigener Status am Objekt (`own_vat_entity`, dann zählt `property_vat_status` statt `vat_status`) und
    // das Kurzzeichen für die Rechnungsnummer (vier Zeichen aus `CODE_ALPHABET`, shared/invoiceNumber.ts, eindeutig).
    taxNumber: text('tax_number'),
    vatId: text('vat_id'),
    ownVatEntity: integer('own_vat_entity', { mode: 'boolean' }),
    code: text('code'),
    // Mieteinzug in einem anderen Programm ab diesem Monat 'JJJJ-MM' (#1119, Schritt 0162); NULL: Mietfuchs führt die Mieten.
    // Ohne Bedingung: read.ts übergeht einen Wert, der kein Monat ist.
    rentElsewhereFrom: text('rent_elsewhere_from'),
  },
  (t) => [
    uniqueIndex('properties_code_unique').on(t.code),
    oneOf('properties_kind_known', 'kind', PROPERTY_KINDS),
    // Wie `settings_deadline_not_negative`: Eine negative Frist datierte die Fälligkeit vor die
    // Abrechnung.
    notNegative('properties_deadline_not_negative', 'payment_deadline_days'),
    check('properties_period_start_month_valid', sql.raw('"period_start_month" BETWEEN 1 AND 12')),
    // Angespannter Wohnungsmarkt (Heizung PR 18, Abweichung 4 des Plans): Geltung nur bei „ja“, als Datum, geordnet.
    // `IS 1` statt `= 1`: Bei „unbekannt“ (NULL) ergäbe `=` NULL, und eine Bedingung mit NULL gilt als erfüllt.
    check('properties_tight_market_dates_valid', sql.raw(`("tight_market_from" IS NULL AND "tight_market_to" IS NULL) OR "tight_market" IS 1`)),
    check('properties_tight_market_from_valid', sql.raw(`"tight_market_from" IS NULL OR "tight_market_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('properties_tight_market_to_valid', sql.raw(`"tight_market_to" IS NULL OR "tight_market_to" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('properties_tight_market_order_valid', sql.raw(`"tight_market_from" IS NULL OR "tight_market_to" IS NULL OR "tight_market_from" <= "tight_market_to"`)),
    oneOf('properties_state_known', 'state', FEDERAL_STATES),
    // Kopf der Anlage V (#96 PR 2): Daten als Tag, das Aktenzeichen höchstens 40 Zeichen (Schutz gegen versehentlich
    // Eingefügtes; eine Prüfung der Form wäre geraten, die Formate sind je Land verschieden). `length` zählt Zeichen.
    check('properties_ground_tax_file_number_valid', sql.raw(`"ground_tax_file_number" IS NULL OR length("ground_tax_file_number") <= 40`)),
    // Kappungsgrenzen-Verordnung (#191): ja oder nein, NULL unbekannt.
    check('properties_rent_cap_reduced_known', sql.raw(`"rent_cap_reduced" IS NULL OR "rent_cap_reduced" IN (0, 1)`)),
    isoDate('properties_purchase_contract_on_valid', 'purchase_contract_on'),
    isoDate('properties_ownership_transfer_on_valid', 'ownership_transfer_on'),
    isoDate('properties_building_application_on_valid', 'building_application_on'),
    isoDate('properties_completed_on_valid', 'completed_on'),
    // § 82b Abs. 2 EStDV (#262): ein Jahr, das es geben kann, wie `cost_items_tax_year_valid`.
    check('properties_spread_rest_year_valid', sql.raw('"spread_rest_year" IS NULL OR "spread_rest_year" BETWEEN 1900 AND 2200')),
    // Umsatzsteuer (#316, Schritt 0130, Neubau): Kurzzeichen aus vier Zeichen des Alphabets ohne 0, 1, O, I (die GLOB-Klasse
    // ist weiter als `CODE_ALPHABET`, die Ziffern 0 und 1 schließt sie aus; den Rest prüft das Repository), eigener Status ja/nein.
    check('properties_code_valid', sql.raw(`"code" IS NULL OR "code" GLOB '[A-Z2-9][A-Z2-9][A-Z2-9][A-Z2-9]'`)),
    check('properties_own_vat_entity_known', sql.raw(`"own_vat_entity" IS NULL OR "own_vat_entity" IN (0, 1)`)),
  ],
)

// Wechsel des Rhythmus (#208): Ab `from_month` ('JJJJ-MM') beginnt jeder Zeitraum in diesem Monat;
// der letzte Zeitraum davor endet am Tag vor dem Wechsel (Rumpfzeitraum). Gehört zum Objekt und
// fällt mit ihm.
export const periodChanges = sqliteTable(
  'period_changes',
  {
    propertyId: text('property_id').notNull().references(() => properties.id, { onDelete: 'cascade' }),
    fromMonth: text('from_month').notNull(),
  },
  (t) => [primaryKey({ columns: [t.propertyId, t.fromMonth] }), periodKeyCheck('period_changes_from_month_valid', 'from_month')],
)

// Wurzeln eines Objekts sind Wohnungen, Zähler (auch Hauptzähler ohne Wohnung), Kostenpositionen
// und abgeschlossene Abrechnungen. Alles Übrige erbt das Objekt über sie; eine zweite Spalte
// wäre eine zweite Wahrheit, die auseinanderlaufen kann.
//
// `RESTRICT` und nicht `CASCADE`: Ein Objekt mit Inhalt darf nicht verschwinden, schon gar nicht
// samt Mietverhältnissen, Zahlungen und bezahlten Rechnungen. Gelöscht wird nur ein leeres.
const propertyRef = () => text('property_id').notNull().references(() => properties.id, { onDelete: 'restrict' })

// ---------- Wohnungen ----------

export const units = sqliteTable(
  'units',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    name: text('name').notNull(),
    areaM2: real('area_m2').notNull(),
    participates: integer('participates', { mode: 'boolean' }).notNull(),
    // Selbstgenutzt: kein Mietverhältnis, aber Teil der Verteilbasis.
    selfUsed: integer('self_used', { mode: 'boolean' }),
    selfPersons: integer('self_persons'),
    mea: real('mea'),
    rooms: integer('rooms'),
    floor: text('floor'),
    notes: text('notes'),
    // Anschrift des Eingangs (#964), etwa „Lindenweg 12a“; NULL heißt die des Objekts. Ohne Bedingung, getrimmt vom Repository.
    address: text('address'),
    // Die Wohnung, in der die Einheit als Zimmer liegt (#573); NULL heißt keine. `RESTRICT`: Eine Wohnung mit Zimmern wird
    // nicht still gelöscht (das Repository sagt vorher mit einem Satz, 409). Fremdschlüssel und Bedingung im zweiten Schritt.
    parentUnitId: text('parent_unit_id').references((): AnySQLiteColumn => units.id, { onDelete: 'restrict' }),
    // Art der Einheit (#316, #697), erste Stufe der Staffel `unit_kind_changes`; `NULL` heißt nicht gewählt und rechnet
    // wie bisher (Vermutung „garagenähnlich“ in calc.ts). Keine Datenanweisung: Kein Schritt setzt eine Art.
    kind: text('kind', { enum: UNIT_KINDS }),
  },
  (t) => [
    // Eine negative Wohnfläche verkleinerte die Verteilbasis und triebe damit die Mieteranteile
    // über 100 Prozent. calc.ts wehrt das heute mit `u.areaM2 || 0` ab; hier kann es gar nicht
    // erst entstehen.
    notNegative('units_area_not_negative', 'area_m2'),
    // Gleicher Grund, gleiche Abwehr in calc.ts (`selfPersonsOf`).
    notNegative('units_self_persons_not_negative', 'self_persons'),
    notNegative('units_rooms_not_negative', 'rooms'),
    notNegative('units_mea_not_negative', 'mea'),
    // Ein Zimmer liegt nie in sich selbst (#573); die übrigen Regeln (Objekt, Ebene, Mietverhältnis) kennt nur das Repository.
    check('units_parent_valid', sql.raw('"parent_unit_id" IS NULL OR "parent_unit_id" <> "id"')),
    // Art der Einheit (#316): nur bekannte Werte oder nicht gewählt. Eigener Schritt nach der Spalte (Neubau, #94).
    check('units_kind_known', sql.raw(`"kind" IS NULL OR "kind" IN (${UNIT_KINDS.map((k) => `'${k}'`).join(', ')})`)),
  ],
)

// ---------- Mietverhältnisse ----------

export const tenancies = sqliteTable(
  'tenancies',
  {
    id: text('id').primaryKey().notNull(),
    // Ein Mietverhältnis ohne Wohnung ergibt keinen Sinn, und calc.ts wirft es beim Rechnen
    // ohnehin weg. Beim Löschen der Wohnung fällt es deshalb mit.
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    tenantName: text('tenant_name').notNull(),
    // Mieternummer (#902), frei vergeben vom Vermieter; NULL heißt keine. Ohne Bedingung und ohne Eindeutigkeit: Dieselbe
    // Nummer an zwei Mietverhältnissen ist erlaubt (das Formular sagt es an), die Länge prüft das Repository.
    tenantNumber: text('tenant_number'),
    // Zahlungsweg (#945): 'lastschrift', wenn der Mieter ein SEPA-Lastschriftmandat erteilt hat; NULL heißt Überweisung (wie
    // bisher). Ohne Bedingung: Das Repository schreibt nur 'lastschrift' oder NULL, read.ts liest anderes als Überweisung.
    paymentMethod: text('payment_method', { enum: PAYMENT_METHODS }),
    // Die aktuelle Personenzahl, abgeleitet aus der Staffel. Sie bleibt als Feld erhalten, weil
    // calc.ts auf sie zurückfällt, wenn die Staffel leer ist.
    persons: integer('persons').notNull(),
    start: text('start').notNull(),
    // Offenes Mietverhältnis: kein Ende.
    end: text('end'),
    // Tag, an dem der Vermieter die Wohnung zurückerhalten hat (#1071): Beginn der Verjährung nach § 548 Abs. 1 Satz 2 BGB.
    // NULL heißt keine Angabe, dann rechnet Mietfuchs ab dem Mietende. Ohne Bedingung (kein Neubau der Tabelle): Form und
    // „nicht vor dem Einzug“ prüft das Repository, read.ts liest nur ein gültiges Datum.
    returnedOn: text('returned_on'),
    email: text('email'),
    phone: text('phone'),
    correspondenceAddress: text('correspondence_address'),
    // Die Anrede im Anschreiben (#415, Teil 2); ohne Angabe „Guten Tag {Name},“.
    letterSalutation: text('letter_salutation'),
    iban: text('iban'),
    contractDate: text('contract_date'),
    depositCents: integer('deposit_cents'),
    depositStatus: text('deposit_status', { enum: DEPOSIT_STATUS }),
    // Form der Sicherheit (#228); NULL heißt keine Angabe.
    depositForm: text('deposit_form', { enum: DEPOSIT_FORMS }),
    // Einbehalt beim Auszug (#228, Teil 2): Betrag und Grund, keine Buchung. NULL heißt keiner.
    depositHoldCents: integer('deposit_hold_cents'),
    depositHoldNote: text('deposit_hold_note'),
    notes: text('notes'),
    // Nebenkostenmodell (#93), getrennt für kalte Kosten und Heizung. NULL heißt Abrechnung.
    costModel: text('cost_model', { enum: COST_MODELS }),
    // Heizung PR 19: dazu `selfSupply`, der Mieter bezieht Brennstoff oder Wärme selbst.
    heatingModel: text('heating_model', { enum: HEATING_MODELS }),
    // Durchsicht S-2: welche Heizung der Mieter selbst betreibt; nur bei `selfSupply`.
    selfSupplyKind: text('self_supply_kind', { enum: SELF_SUPPLY_KINDS }),
    // Mitteilung nach § 5d Abs. 4 CO2KostAufG in Textform (Heizung PR 18, Abweichung 3 des Plans).
    halfSplitNoticeOn: text('half_split_notice_on'),
    // An Angehörige zu Wohnzwecken vermietet (#96 PR 2, Anlage V Z. 10, Kz. 62); NULL heißt nein, wie bisher.
    // Bedingung im zweiten Schritt.
    relative: integer('relative', { mode: 'boolean' }),
    // Fälligkeit der Miete laut Vertrag (#334): NULL heißt gesetzlich. Der Tag (1 bis 31) nur beim festen Tag, die erste
    // Miete bei Mietbeginn nur „ja“. Bedingungen im zweiten Schritt.
    rentDue: text('rent_due', { enum: RENT_DUE_RULES }),
    rentDueDay: integer('rent_due_day'),
    firstRentAtStart: integer('first_rent_at_start', { mode: 'boolean' }),
    // Art der Miete und Ausschluss von Erhöhungen (§ 557 Abs. 3 BGB) für die Mieterhöhung (#191); NULL heißt nicht
    // beantwortet. Bedingungen im zweiten Schritt.
    rentKind: text('rent_kind', { enum: RENT_KINDS }),
    rentIncreaseExcluded: integer('rent_increase_excluded', { mode: 'boolean' }),
    // Umsatzsteuer (#316, Schritt 0129): Kurzzeichen für die Rechnungsnummer, vier Zeichen, eindeutig; NULL heißt noch
    // keines (es entsteht mit der ersten Rechnung).
    code: text('code'),
  },
  (t) => [
    uniqueIndex('tenancies_code_unique').on(t.code),
    notNegative('tenancies_persons_not_negative', 'persons'),
    // Eine vereinbarte Kaution ist ein Betrag, den der Mieter hinterlegt; negativ ergibt er
    // keinen Sinn.
    notNegative('tenancies_deposit_not_negative', 'deposit_cents'),
    oneOf('tenancies_deposit_status_known', 'deposit_status', DEPOSIT_STATUS),
    oneOf('tenancies_deposit_form_known', 'deposit_form', DEPOSIT_FORMS),
    check('tenancies_deposit_hold_positive', sql.raw('"deposit_hold_cents" IS NULL OR "deposit_hold_cents" > 0')),
    oneOf('tenancies_cost_model_known', 'cost_model', COST_MODELS),
    oneOf('tenancies_heating_model_known', 'heating_model', HEATING_MODELS),
    // Durchsicht S-2: die Art der Selbstversorgung, nur bei „Mieter heizt selbst“.
    oneOf('tenancies_self_supply_kind_known', 'self_supply_kind', SELF_SUPPLY_KINDS),
    check('tenancies_self_supply_kind_valid', sql.raw(`"self_supply_kind" IS NULL OR "heating_model" IS 'selfSupply'`)),
    // Mitteilung nach § 5d Abs. 4 (Heizung PR 18): ein Datum.
    check('tenancies_half_split_notice_valid', sql.raw(`"half_split_notice_on" IS NULL OR "half_split_notice_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    // An Angehörige vermietet (#96 PR 2): ja oder nein; `mode: 'boolean'` bindet nur den Übersetzer.
    check('tenancies_relative_known', sql.raw(`"relative" IS NULL OR "relative" IN (0, 1)`)),
    // Fälligkeit der Miete (#334): eine Regel aus der Liste, der Tag genau beim festen Tag, ganzzahlig und zwischen 1 und 31, die erste
    // Miete bei Mietbeginn nur 1. Mit IS, weil alle drei Spalten NULL sein dürfen.
    check('tenancies_rent_due_known', sql.raw(`"rent_due" IS NULL OR "rent_due" IN ('startWorkday', 'dayOfMonth', 'inArrears')`)),
    check('tenancies_rent_due_day_valid', sql.raw(`("rent_due" IS 'dayOfMonth') = ("rent_due_day" IS NOT NULL) AND ("rent_due_day" IS NULL OR (typeof("rent_due_day") = 'integer' AND "rent_due_day" BETWEEN 1 AND 31))`)),
    check('tenancies_first_rent_at_start_valid', sql.raw(`"first_rent_at_start" IS NULL OR "first_rent_at_start" IS 1`)),
    // Mieterhöhung (#191): Art der Miete aus der Liste, Ausschluss ja oder nein; NULL heißt nicht beantwortet.
    oneOf('tenancies_rent_kind_known', 'rent_kind', RENT_KINDS),
    check('tenancies_rent_increase_excluded_known', sql.raw(`"rent_increase_excluded" IS NULL OR "rent_increase_excluded" IN (0, 1)`)),
    // Umsatzsteuer (#316, Schritt 0130, Neubau): Kurzzeichen wie am Objekt.
    check('tenancies_code_valid', sql.raw(`"code" IS NULL OR "code" GLOB '[A-Z2-9][A-Z2-9][A-Z2-9][A-Z2-9]'`)),
  ],
)

// Die drei Staffeln und die Jahreskorrektur bekommen eigene Tabellen statt einer Spalte mit
// JSON. Der Grund steht in server/src/db/CLAUDE.md ausführlich; kurz: In einer Spalte kann nichts davon
// zugesichert werden, was hier selbstverständlich ist: kein negativer Betrag, kein zweiter
// Eintrag zum selben Stichtag, kein Eintrag ohne Mietverhältnis.

// Personenzahl ab einem Tag (`from` ist 'YYYY-MM-DD', anders als bei den beiden Geld-Staffeln).
export const personHistory = sqliteTable(
  'person_history',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    persons: integer('persons').notNull(),
  },
  (t) => [
    // Zwei Personenzahlen ab demselben Tag: Welche gilt, entschiede sonst die Reihenfolge beim
    // Sortieren, also der Zufall.
    primaryKey({ columns: [t.tenancyId, t.from] }),
    notNegative('person_history_persons_not_negative', 'persons'),
  ],
)

// Vorauszahlung ab einem Monat ('YYYY-MM').
export const prepayments = sqliteTable(
  'prepayments',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    // Eine negative monatliche Vorauszahlung gibt es nicht: Der Mieter zahlt voraus, er bekommt
    // nicht monatlich etwas ausgezahlt.
    notNegative('prepayments_monthly_not_negative', 'monthly_cents'),
  ],
)

// Pauschale ab einem Monat ('YYYY-MM', #93). Eine eigene Tabelle und nicht die der Vorauszahlung:
// Das Mietkonto führt sie im Soll, die Abrechnung rechnet sie nie an. In derselben Staffel würde
// sie bei einem gemischten Modell gegen die abgerechneten Kosten gutgeschrieben.
export const flatRates = sqliteTable(
  'flat_rates',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    notNegative('flat_rates_monthly_not_negative', 'monthly_cents'),
  ],
)

// Stellplatz am Mietverhältnis (#829): höchstens eine Zeile je Mietverhältnis, ohne Zeile kein Stellplatz. Eine eigene
// Tabelle statt Spalten an `tenancies`, damit Spalte und Bedingung in einem Schritt entstehen (ein Neubau von `tenancies`
// wäre ein eigener Schritt). Die Bezeichnung ist frei („Garage 3“), höchstens 100 Zeichen.
export const tenancyParking = sqliteTable(
  'tenancy_parking',
  {
    tenancyId: text('tenancy_id')
      .primaryKey()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    mode: text('mode', { enum: PARKING_MODES }).notNull(),
    label: text('label'),
  },
  () => [
    oneOf('tenancy_parking_mode_known', 'mode', PARKING_MODES),
    check('tenancy_parking_label_valid', sql.raw(`"label" IS NULL OR (typeof("label") = 'text' AND length("label") BETWEEN 1 AND 100)`)),
  ],
)

// Der Stellplatz am Mietverhältnis als angelegte Einheit (#1313), höchstens eine Zeile je Mietverhältnis, nur mit einer in
// `tenancy_parking`. Eigene Tabelle: Eine Spalte dort verlöre beim Ergänzen ihr `ON DELETE`. Fällt die Einheit weg, bleibt der
// Stellplatz mit seiner Bezeichnung. Objekt, Art und Doppelbelegung prüft das Repository (db/parkingUnits.ts).
export const tenancyParkingUnits = sqliteTable(
  'tenancy_parking_units',
  {
    tenancyId: text('tenancy_id')
      .primaryKey()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
  },
  (t) => [index('tenancy_parking_units_unit').on(t.unitId)],
)

// Miete des Stellplatzes als eigener Posten ab einem Monat ('YYYY-MM', #829). Wie die Pauschale eine eigene Staffel:
// Das Mietkonto führt sie im Soll, die Abrechnung der Nebenkosten liest sie nie. Ob sie zählt, sagt `tenancy_parking`
// (nur bei `separate`); das Repository schreibt sie nur dann.
export const parkingRents = sqliteTable(
  'parking_rents',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    periodKeyCheck('parking_rents_from_valid', 'from'),
    notNegative('parking_rents_monthly_not_negative', 'monthly_cents'),
  ],
)

// Umlagefähige Kosten, die der Mieter unmittelbar an Dritte zahlt, ab einem Monat ('YYYY-MM', #257). Nur für die Quote
// der verbilligten Vermietung nach § 21 Abs. 2 EStG; keine Abrechnung und kein Mietkonto liest sie.
export const tenancyDirectCharges = sqliteTable(
  'tenancy_direct_charges',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    periodKeyCheck('tenancy_direct_charges_from_valid', 'from'),
    notNegative('tenancy_direct_charges_monthly_not_negative', 'monthly_cents'),
  ],
)

// Hauswarttätigkeiten des Mieters (#830): die Kostenarten, deren Arbeit er selbst erledigt (Abrechnung: er trägt sie nicht).
export const tenancyCaretakerTasks = sqliteTable(
  'tenancy_caretaker_tasks',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    task: text('task', { enum: CARETAKER_TASKS }).notNull(),
    // Ab dem Monat ('YYYY-MM') und bis einschließlich (`null`: offen), Durchsicht M3: Eine Tätigkeit ohne Zeitraum wirkte
    // rückwirkend auf jeden offenen oder wiedergeöffneten Zeitraum.
    from: text('from').notNull(),
    until: text('until'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.task, t.from] }),
    oneOf('tenancy_caretaker_tasks_task_known', 'task', CARETAKER_TASKS),
    periodKeyCheck('tenancy_caretaker_tasks_from_valid', 'from'),
    check('tenancy_caretaker_tasks_until_valid', sql`"until" IS NULL OR ("until" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("until", 6, 2) AS INTEGER) BETWEEN 1 AND 12 AND "until" >= "from")`),
  ],
)

// Die Vergütung dafür ab einem Monat ('YYYY-MM', #830), mit der Miete verrechnet: Mietkonto und Steuer führen sie als
// Tilgung der Miete (caretaker.ts); umgelegt wird sie nur über eine Kostenposition.
export const tenancyCaretakerFees = sqliteTable(
  'tenancy_caretaker_fees',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    periodKeyCheck('tenancy_caretaker_fees_from_valid', 'from'),
    notNegative('tenancy_caretaker_fees_monthly_not_negative', 'monthly_cents'),
  ],
)

// Kaltmiete ab einem Monat ('YYYY-MM'). Gleiche Mechanik wie die Vorauszahlung, aber bewusst
// eine eigene Tabelle: Ein gemeinsamer Tisch mit einer Spalte „welche Art“ spart nichts und
// zwänge jede Abfrage, die Art mitzufiltern.
export const baseRents = sqliteTable(
  'base_rents',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
    // Art der Stufe (#191); NULL heißt `agreement` (Vertragsbeginn oder Vereinbarung), die sichere Seite für die Fristen.
    reason: text('reason', { enum: RENT_CHANGE_REASONS }),
    // Indexwert der Stufe bei einer Indexmiete (#191): Monat 'JJJJ-MM', Wert in Zehnteln, Basisjahr; alle drei oder keiner.
    // Dass er nur bei einer Indexmiete steht, prüft `guardTenancy`. Bedingungen im zweiten Schritt.
    indexMonth: text('index_month'),
    indexTenths: integer('index_tenths'),
    indexBase: integer('index_base'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    // Eine negative Kaltmiete gibt es nicht.
    notNegative('base_rents_monthly_not_negative', 'monthly_cents'),
    // Mieterhöhung (#191): die Art aus der Liste; der Indexwert ganz oder gar nicht, Monat 'JJJJ-MM', Wert über 0, Basisjahr
    // vierstellig. Mit IS, weil alle Spalten NULL sein dürfen.
    oneOf('base_rents_reason_known', 'reason', RENT_CHANGE_REASONS),
    check('base_rents_index_complete', sql.raw(`("index_month" IS NULL) = ("index_tenths" IS NULL) AND ("index_month" IS NULL) = ("index_base" IS NULL)`)),
    check('base_rents_index_month_valid', sql.raw(`"index_month" IS NULL OR ("index_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("index_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12)`)),
    check('base_rents_index_tenths_positive', sql.raw(`"index_tenths" IS NULL OR (typeof("index_tenths") = 'integer' AND "index_tenths" > 0)`)),
    check('base_rents_index_base_valid', sql.raw(`"index_base" IS NULL OR (typeof("index_base") = 'integer' AND "index_base" BETWEEN 1950 AND 2100)`)),
  ],
)

// Tatsächlich gezahlte Vorauszahlung eines Abrechnungszeitraums (#208). Sie hat Vorrang vor der
// Staffel, weil rechtlich zählt, was geflossen ist. Anders als die Staffeln ist sie nach **Zeitraum**
// geschlüsselt und nicht nach Datum; der zusammengesetzte Primärschlüssel sagt genau das.
export const prepaymentOverrides = sqliteTable(
  'prepayment_overrides',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    period: text('period').$type<PeriodKey>().notNull(),
    amountCents: integer('amount_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.period] }),
    periodKeyCheck('prepayment_overrides_period_valid', 'period'),
    // Was ein Mieter in einem Jahr insgesamt an Vorauszahlungen geleistet hat, ist kein
    // negativer Betrag.
    //
    // Das steht bewusst anders als bei `payments.amount_cents`, das ohne Bedingung bleibt, und
    // der Unterschied ist echt: Dort steht eine **einzelne** Buchung, und eine davon kann eine
    // Rücklastschrift sein, also ein negativer Eingang. Hier steht die **Summe des Zeitraums**, und die
    // fällt auch mit Rücklastschriften nicht unter null: Mehr zurückgeholt werden kann nicht,
    // als vorher geflossen ist.
    notNegative('prepayment_overrides_amount_not_negative', 'amount_cents'),
  ],
)

// #790, Durchsicht M1: Welche Jahreskorrektur Mietfuchs beim Abschließen mit „Gezahlte ansetzen“ selbst eingetragen hat,
// mit dem Betrag von damals. Sie gehört zum Abschluss: Wiederöffnen nimmt sie zurück, wenn sie noch so dasteht (sonst hat
// der Vermieter sie seitdem von Hand geändert, und sie bleibt). Eine eigene Tabelle und keine Spalte an der Korrektur,
// weil das Speichern eines Mietverhältnisses alle Korrekturen neu schreibt.
export const prepaymentPaidChoices = sqliteTable(
  'prepayment_paid_choices',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    period: text('period').$type<PeriodKey>().notNull(),
    amountCents: integer('amount_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.period] }),
    periodKeyCheck('prepayment_paid_choices_period_valid', 'period'),
    notNegative('prepayment_paid_choices_amount_not_negative', 'amount_cents'),
  ],
)

// ---------- Heizanlage (Heizung PR 4, Entwurf 5.3) ----------

export const HEATING_ENERGIES = exactly<HeatingEnergy>()(['gas', 'oil', 'lpg', 'pellets', 'wood', 'districtHeating', 'heatPump', 'electric', 'coal', 'other'] as const)
export const HEATING_SUPPLIES = exactly<HeatingSupply>()(['central', 'perUnit'] as const)
export const HEATING_METHODS = exactly<HeatingMethod>()(['service', 'self', 'manual'] as const)
export const DEVICES_REMOTE = exactly<DevicesRemote>()(['all', 'none', 'partial', 'unknown'] as const)
export const DEVICES_INSTALLED_AFTER = exactly<DevicesInstalledAfter>()(['all', 'some', 'none', 'unknown'] as const)
export const NEW_DEVICES_INSTALLS = exactly<NewDevicesInstall>()(['single', 'whole'] as const)
export const HEATING_SOURCES = exactly<HeatingSource>()(['building', 'homeowners'] as const)
export const CHANGE_SPLITS = exactly<ChangeSplit>()(['degreeDays', 'time'] as const)
export const HEATING_ROLES = exactly<HeatingRole>()(['supply', 'dhwHeat', 'totalHeat'] as const)
// Skala eines Heizkostenverteilers (Heizung PR 12).
export const HCA_SCALES = exactly<HcaScale>()(['unit', 'product'] as const)
// Worin ein Ablesedienst die Heizung nennt (Durchsicht von #241, Recht-I4).
export const SERVICE_HEAT_UNITS = exactly<ServiceHeatUnit>()(['units', 'kWh'] as const)
export const INSULATION_RULES = exactly<InsulationRule>()(['applies', 'notApplies', 'unknown'] as const)
export const DHW_METHODS = exactly<DhwMethod>()(['heatMeter', 'volumeFormula', 'areaFormula'] as const)
// Heizung PR 14: Ausnahme nach § 11 und Vereinbarung nach § 2 HeizkostenV je Heizperiode.
export const HEATING_EXEMPTIONS = exactly<HeatingExemption>()(['none', 'lowDemand', 'disproportionate', 'pre1981', 'renewable', 'chp', 'authority'] as const)
export const EXEMPTION_SCOPES = exactly<ExemptionScope>()(['heat', 'both'] as const)
export const AGREED_OTHERWISE = exactly<AgreedOtherwise>()(['none', 'area', 'fixedPercent', 'consumption'] as const)
// Warmwasser ohne Wärmezähler (Heizung PR 11): Zeile der Heizwerttabelle und Erzeuger der Anlage.
export const FUEL_GRADE_VALUES = exactly<FuelGrade>()(['heatingOilEL', 'heavyFuelOil', 'naturalGasH', 'naturalGasL', 'lpg', 'coke', 'lignite', 'hardCoal', 'firewood', 'woodPellets', 'woodChips'] as const)
export const HEAT_GENERATIONS = exactly<HeatGeneration>()(['single', 'mixed'] as const)
export const HEAT_PUMP_MAJORITIES = exactly<HeatPumpMajority>()(['yes', 'no', 'unknown'] as const)
// CO₂-Merkmale der Anlage und Mengen einer Lieferung (Heizung PR 7).
export const CO2_RESTRICTIONS = exactly<Co2Restriction>()(['none', 'building', 'supply', 'both'] as const)
export const FUEL_QUANTITY_UNITS = exactly<FuelQuantityUnit>()(['l', 'kg', 'm3', 'kWh', 'srm'] as const)
export const GAS_BASES = exactly<GasBasis>()(['hs', 'hi'] as const)
// #251: Antwort auf „Was ist diese Gutschrift?“, gespeichert nur „Gutschrift, deren Rechnung nicht in Mietfuchs steht“.
export const CREDIT_NOTE_KINDS = exactly<CreditNoteKind>()(['standalone'] as const)
// Eigene Heizkostenabrechnung (Heizung PR 10).
export const HEATING_TARGETS = exactly<HeatingTarget>()(['both', 'heating', 'water'] as const)
export const HOT_WATER = exactly<HotWater>()(['combined', 'separate', 'none'] as const)
export const CAPTURE_METHODS = exactly<CaptureMethod>()(['heatMeter', 'hca', 'serviceValues'] as const)
export const AREA_BASES_HEAT = exactly<AreaBasisHeat>()(['area', 'heatedArea', 'volume'] as const)
export const INTERIM_GAP_STATUS = exactly<InterimGapStatus>()(['impossible', 'missed', 'imprecise', 'useReading'] as const)

// Die Heizanlage eines Objekts. Spalten späterer PRs kommen mit ihnen (CO₂-Merkmale mit PR 7, §§ 5a
// bis 5d mit PR 18, Erfassung und Ausnahmen mit PR 10 und 14); was PR 4 schon anlegt, aber erst
// später rechnet (`separate_settlement`, `period_start_month`), lehnt der Server bis dahin ab.
export const heatingPlants = sqliteTable(
  'heating_plants',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    // Ab der zweiten Anlage Pflicht (PR 9); bis dahin darf er leer sein.
    name: text('name').notNull().default(''),
    energy: text('energy', { enum: HEATING_ENERGIES }).notNull(),
    supply: text('supply', { enum: HEATING_SUPPLIES }).notNull().default('central'),
    method: text('method', { enum: HEATING_METHODS }).notNull().default('manual'),
    separateSettlement: integer('separate_settlement', { mode: 'boolean' }),
    devicesRemote: text('devices_remote', { enum: DEVICES_REMOTE }).notNull().default('unknown'),
    devicesInstalledAfter2021: text('devices_installed_after_2021_12', { enum: DEVICES_INSTALLED_AFTER }).notNull().default('unknown'),
    // Einzeln ersetzt oder als Ganzes neu (§ 5 Abs. 2 Satz 1 und 4 HeizkostenV); NULL heißt unbeantwortet.
    newDevicesInstall: text('new_devices_install', { enum: NEW_DEVICES_INSTALLS }),
    source: text('source', { enum: HEATING_SOURCES }).notNull().default('building'),
    captureInstalledOn: text('capture_installed_on'),
    capturedOnOct2024: integer('captured_on_2024_10_01', { mode: 'boolean' }),
    warmRentAverageCents: integer('warm_rent_average_2022_2024'),
    changeSplit: text('change_split', { enum: CHANGE_SPLITS }).notNull().default('degreeDays'),
    periodStartMonth: integer('period_start_month'),
    // Ob die Anlage eine Liste der angeschlossenen Wohnungen hat; ohne Liste alle (siehe
    // heating_plant_units). Eigens gespeichert wie `participants_limited` (#94).
    unitsLimited: integer('units_limited', { mode: 'boolean' }).notNull().default(false),
    // CO₂-Merkmale (Heizung PR 7): § 8, § 9 und § 2 Abs. 4 Satz 2 CO2KostAufG.
    nonResidential: integer('non_residential', { mode: 'boolean' }).notNull().default(false),
    restriction: text('restriction', { enum: CO2_RESTRICTIONS }).notNull().default('none'),
    districtEtsNew: integer('district_ets_new', { mode: 'boolean' }).notNull().default(false),
    // #712: Deckt die zweite Vorauszahlung (Heizstaffel) neben Heizung und Warmwasser auch die Kostenart „Wasser/Abwasser“?
    // Nur bei gemeinsamer Abrechnung (H = P, aufgeteilte Vorauszahlung); ändert Ausweis und Anteil je Teil bei der
    // Anpassung, nie eine Summe. Die Voreinstellung 0 ist das bisherige Verhalten.
    secondPrepaymentCoversWater: integer('second_prepayment_covers_water', { mode: 'boolean' }).notNull().default(false),
    // Kesseltausch (Heizung PR 9): letzter Betriebstag der alten Anlage und an der neuen die Anlage,
    // die sie ersetzt. Ohne Bedingung im SQL (README der Migrationen: neue Spalten und Bedingungen nie
    // in einem Schritt); das Datum prüft heating.ts.
    endsOn: text('ends_on'),
    // Ohne Fremdschlüssel: drizzle-kit schreibt beim Hinzufügen einer Spalte kein ON DELETE, und eine
    // ersetzte Anlage wird ohnehin nicht entfernt (sie hält ihre Lieferungen). heating.ts prüft den Verweis.
    replacesPlantId: text('replaces_plant_id'),
    // Im selben Gebäude wie eine andere Anlage (deren Kennung) oder `'own'`; NULL nicht gefragt.
    buildingWith: text('building_with'),
    // Kesseltausch mit demselben Vorratsbrennstoff (Nachprüfung von #238): Verheizt die neue Anlage den
    // Brennstoff im Tank weiter? NULL nicht gefragt (kein solcher Tausch), sonst die Antwort.
    takesOverStock: integer('takes_over_stock', { mode: 'boolean' }),
    // Eigene Heizkostenabrechnung (Heizung PR 10, Entwurf 5.3). Bedingungen im zweiten Schritt.
    hotWater: text('hot_water', { enum: HOT_WATER }).notNull().default('combined'),
    capture: text('capture', { enum: CAPTURE_METHODS }),
    areaBasisHeat: text('area_basis_heat', { enum: AREA_BASES_HEAT }).notNull().default('area'),
    heatPumpInstalledOn: text('heat_pump_installed_on'),
    // Ein Erzeuger oder mehrere (Heizung PR 11); NULL heißt: nicht beantwortet.
    heatGeneration: text('heat_generation', { enum: HEAT_GENERATIONS }),
    // Wärmepumpe: Liefert sie mehr als die Hälfte der Wärme des Gebäudes? (§ 11 Abs. 1 Nr. 3 Buchst. a
    // HeizkostenV in der Fassung bis 30.09.2024, Heizung PR 11); NULL heißt: nicht beantwortet.
    heatPumpMajority: text('heat_pump_majority', { enum: HEAT_PUMP_MAJORITIES }),
    // Wie der Betriebsstrom erfasst ist (#266); NULL heißt keine Angabe, der Hinweis verhält sich dann wie zuvor.
    // Die Bedingung kommt im zweiten Schritt (README der Migrationen).
    operatingPowerHandling: text('operating_power_handling', { enum: OPERATING_POWER_HANDLINGS }),
    // Wärmelieferung (Heizung PR 16, #213): Contracting, Tag der Umstellung, wer vorher versorgte, Zugang der
    // Umstellungsankündigung. Die Bedingungen kommen im zweiten Schritt (README der Migrationen).
    contracting: integer('contracting', { mode: 'boolean' }).notNull().default(false),
    heatDeliverySince: text('heat_delivery_since'),
    previousSupply: text('previous_supply', { enum: PREVIOUS_SUPPLIES }),
    switchAnnouncedOn: text('switch_announced_on'),
    // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18, #215). Die Bedingungen kommen im zweiten Schritt.
    gmodg43InstalledOn: text('gmodg43_installed_on'),
    emergencyInstall: integer('emergency_install', { mode: 'boolean' }),
    emergencyPriorDuty: integer('emergency_prior_duty', { mode: 'boolean' }),
    newBuildingFirstUse: text('new_building_first_use'),
    buildingApplicationBefore20260513: integer('building_application_before_2026_05_13', { mode: 'boolean' }),
  },
  () => [
    oneOf('heating_plants_energy_known', 'energy', HEATING_ENERGIES),
    oneOf('heating_plants_supply_known', 'supply', HEATING_SUPPLIES),
    oneOf('heating_plants_method_known', 'method', HEATING_METHODS),
    oneOf('heating_plants_devices_remote_known', 'devices_remote', DEVICES_REMOTE),
    oneOf('heating_plants_devices_installed_known', 'devices_installed_after_2021_12', DEVICES_INSTALLED_AFTER),
    oneOf('heating_plants_new_devices_install_known', 'new_devices_install', NEW_DEVICES_INSTALLS),
    oneOf('heating_plants_source_known', 'source', HEATING_SOURCES),
    oneOf('heating_plants_change_split_known', 'change_split', CHANGE_SPLITS),
    check('heating_plants_period_start_month_valid', sql.raw('"period_start_month" BETWEEN 1 AND 12')),
    // Die Gemeinschaft liefert eine fertige Abrechnung; übernommen wird sie wie die eines
    // Messdienstes (Entwurf 8.9, D-F2).
    check('heating_plants_source_method_valid', sql.raw(`"source" <> 'homeowners' OR "method" = 'service'`)),
    notNegative('heating_plants_warm_rent_not_negative', 'warm_rent_average_2022_2024'),
    oneOf('heating_plants_restriction_known', 'restriction', CO2_RESTRICTIONS),
    // § 2 Abs. 4 Satz 2 CO2KostAufG betrifft nur Wärmelieferungen (Heizung PR 7).
    check('heating_plants_ets_district_valid', sql.raw(`"district_ets_new" = 0 OR "energy" = 'districtHeating'`)),
    // Eigene Heizkostenabrechnung (Heizung PR 10).
    oneOf('heating_plants_hot_water_known', 'hot_water', HOT_WATER),
    oneOf('heating_plants_capture_known', 'capture', CAPTURE_METHODS),
    oneOf('heating_plants_area_basis_heat_known', 'area_basis_heat', AREA_BASES_HEAT),
    // Die eigene Heizkostenabrechnung braucht die Art der Erfassung (Entwurf 5.3).
    check('heating_plants_self_capture_complete', sql.raw(`"method" <> 'self' OR "capture" IS NOT NULL`)),
    // Warmwasser ohne Wärmezähler (Heizung PR 11).
    oneOf('heating_plants_heat_generation_known', 'heat_generation', HEAT_GENERATIONS),
    oneOf('heating_plants_heat_pump_majority_known', 'heat_pump_majority', HEAT_PUMP_MAJORITIES),
    // Angabe zum Betriebsstrom (#266).
    oneOf('heating_plants_operating_power_handling_known', 'operating_power_handling', OPERATING_POWER_HANDLINGS),
    // Wärmelieferung (Heizung PR 16, #213): Contracting nicht bei Fernwärme (sie ist ohne Merkmal
    // Wärmelieferung), nur zentral; Angaben zur Umstellung nur bei Fernwärme oder Contracting; eine Ankündigung
    // nur mit Tag der Umstellung.
    check('heating_plants_contracting_energy_valid', sql.raw(`"contracting" = 0 OR "energy" <> 'districtHeating'`)),
    check('heating_plants_contracting_central_valid', sql.raw(`"contracting" = 0 OR "supply" = 'central'`)),
    check('heating_plants_delivery_only_valid', sql.raw(`("heat_delivery_since" IS NULL AND "previous_supply" IS NULL AND "switch_announced_on" IS NULL) OR "contracting" = 1 OR "energy" = 'districtHeating'`)),
    check('heating_plants_delivery_since_valid', sql.raw(`"heat_delivery_since" IS NULL OR "heat_delivery_since" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('heating_plants_announced_valid', sql.raw(`"switch_announced_on" IS NULL OR "switch_announced_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    oneOf('heating_plants_previous_supply_known', 'previous_supply', PREVIOUS_SUPPLIES),
    check('heating_plants_announced_since_valid', sql.raw('"switch_announced_on" IS NULL OR "heat_delivery_since" IS NOT NULL')),
    // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18, #215): nur Gas, Öl, Flüssiggas; die übrigen Merkmale nur mit Tag
    // des Einbaus; die vorherige Pflicht nur beim Notfalleinbau, der Bauantrag nur beim Neubau. Contracting ist
    // erlaubt (Abweichung 11 des Plans; `energy` ist dann der Brennstoff des Lieferanten). `IS 1` statt `= 1`, weil
    // ein Vergleich mit NULL die Bedingung bestehen ließe.
    check('heating_plants_gmodg_energy_valid', sql.raw(`"gmodg43_installed_on" IS NULL OR "energy" IN ('gas', 'oil', 'lpg')`)),
    check('heating_plants_gmodg_date_valid', sql.raw(`"gmodg43_installed_on" IS NULL OR "gmodg43_installed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('heating_plants_first_use_date_valid', sql.raw(`"new_building_first_use" IS NULL OR "new_building_first_use" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('heating_plants_gmodg_facts_valid', sql.raw(`"gmodg43_installed_on" IS NOT NULL OR ("emergency_install" IS NULL AND "emergency_prior_duty" IS NULL AND "new_building_first_use" IS NULL AND "building_application_before_2026_05_13" IS NULL)`)),
    check('heating_plants_prior_duty_valid', sql.raw(`"emergency_prior_duty" IS NULL OR "emergency_install" IS 1`)),
    check('heating_plants_application_valid', sql.raw(`"building_application_before_2026_05_13" IS NULL OR "new_building_first_use" IS NOT NULL`)),
  ],
)

// Die angeschlossenen Wohnungen einer Anlage. Eine gelöschte Wohnung fällt heraus; die Anlage
// behält über `units_limited` ihre Liste, auch wenn sie leer wird.
export const heatingPlantUnits = sqliteTable(
  'heating_plant_units',
  {
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    heatedAreaM2: real('heated_area_m2'),
    // #322: der umbaute Raum in m³ für die Grundkosten der Heizung (§ 7 Abs. 1 Satz 5 HeizkostenV).
    volumeM3: real('volume_m3'),
  },
  (t) => [
    primaryKey({ columns: [t.plantId, t.unitId] }),
    check('heating_plant_units_heated_area_positive', sql.raw('"heated_area_m2" > 0')),
    check('heating_plant_units_volume_positive', sql.raw('"volume_m3" > 0')),
  ],
)

// Eine Zeile je Anlage und Heizperiode (Entwurf 5.3), ohne die Spalten des Vorrats (PR 7, 8). In
// PR 4 ist die Heizperiode der Abrechnungszeitraum des Objekts; eine eigene kommt mit PR 5.
// Einheiten eines Vorrats (Heizung PR 8, Entwurf 5.3).
export const STOCK_UNITS = exactly<StockUnit>()(['l', 'kg', 'srm'] as const)

export const heatingPeriods = sqliteTable(
  'heating_periods',
  {
    id: text('id').primaryKey().notNull(),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    period: text('period').$type<PeriodKey>().notNull(),
    // Verteilung (§§ 6 Abs. 4, 7, 8, 10 HeizkostenV)
    heatConsumptionPct: real('heat_consumption_pct'),
    waterConsumptionPct: real('water_consumption_pct'),
    above70Agreed: integer('above_70_agreed', { mode: 'boolean' }),
    insulationRule: text('insulation_rule', { enum: INSULATION_RULES }),
    // Warmwasser (§ 9 HeizkostenV)
    dhwMethod: text('dhw_method', { enum: DHW_METHODS }),
    dhwHeatKwh: real('dhw_heat_kwh'),
    totalHeatKwh: real('total_heat_kwh'),
    dhwVolumeM3: real('dhw_volume_m3'),
    dhwTempC: real('dhw_temp_c'),
    dhwUnmeasurable: integer('dhw_unmeasurable', { mode: 'boolean' }),
    // Abrechnungsinformationen (§ 6a Abs. 3 HeizkostenV)
    infoTaxesText: text('info_taxes_text'),
    infoDistrictGhg: real('info_district_ghg'),
    infoDistrictPef: real('info_district_pef'),
    climateFactor: real('climate_factor'),
    climateFactorPrev: real('climate_factor_prev'),
    consumerContract: text('consumer_contract'),
    infoContactsConfirmed: integer('info_contacts_confirmed', { mode: 'boolean' }),
    // Vorrat (Heizung PR 8, Entwurf 5.3, 8.2). Eingetragen wird der Anfangsbestand nur in der ersten
    // Heizperiode mit Vorrat; danach ist er der Endbestand der Vorperiode (db/fuelStock.ts).
    stockUnit: text('stock_unit', { enum: STOCK_UNITS }),
    openingQuantity: real('opening_quantity'),
    openingCostCents: integer('opening_cost_cents'),
    openingEmissionsKg: real('opening_emissions_kg'),
    openingCo2Cents: integer('opening_co2_cents'),
    openingInvoicedBefore2023: integer('opening_invoiced_before_2023', { mode: 'boolean' }),
    // Wurde der Anfangsbestand schon mit einer früheren Abrechnung umgelegt (nach Lieferung, vor dem
    // ersten Vorrat)? Dann zählt er mit 0 € (Befund C1 der Durchsicht von #237).
    openingAlreadySettled: integer('opening_already_settled', { mode: 'boolean' }),
    // Umsatzsteuer (#316, S1-6d, Spezifikation 6.5): die im Wert des Anfangsbestands enthaltene Steuer; `NULL` heißt nicht
    // angegeben. Nur für einen Mieter mit Umsatzsteuer gefragt (Schritte 0134/0135).
    openingVatCents: integer('opening_vat_cents'),
    closingQuantity: real('closing_quantity'),
    closingMeasuredOn: text('closing_measured_on'),
    // Pflichtangaben und Ausnahmen (Heizung PR 14). Nr. 4 und 5 des § 6a Abs. 3 mit Quelle; Ausnahme nach § 11,
    // Vereinbarung nach § 2 und die monatliche Information je Heizperiode, geerbt von der vorigen der Linie.
    // Bedingungen im zweiten Schritt (0035).
    infoReferenceKwhPerM2: real('info_reference_kwh_per_m2'),
    infoReferenceSource: text('info_reference_source'),
    climateFactorSource: text('climate_factor_source'),
    exemption: text('exemption', { enum: HEATING_EXEMPTIONS }),
    exemptionScope: text('exemption_scope', { enum: EXEMPTION_SCOPES }),
    exemptionBillingAgreed: integer('exemption_billing_agreed', { mode: 'boolean' }),
    agreedOtherwise: text('agreed_otherwise', { enum: AGREED_OTHERWISE }),
    monthlyInfoElsewhere: integer('monthly_info_elsewhere', { mode: 'boolean' }),
    // Durchsicht von #243, R-W1: Der Vergleich des Ablesedienstes (Nr. 4, bei freien Schlüsseln Nr. 4 und 5) liegt
    // der Abrechnung bei, mit seiner Quelle; je Heizperiode wie die übrigen Angaben nach § 6a.
    infoComparisonSource: text('info_comparison_source'),
  },
  (t) => [
    uniqueIndex('heating_periods_plant_period_idx').on(t.plantId, t.period),
    // Derselbe Wortlaut wie bei `period` der Kostenpositionen (PR 2, G-C3).
    periodKeyCheck('heating_periods_period_valid', 'period'),
    check('heating_periods_heat_pct_valid', sql.raw('"heat_consumption_pct" BETWEEN 0 AND 100')),
    check('heating_periods_water_pct_valid', sql.raw('"water_consumption_pct" BETWEEN 0 AND 100')),
    oneOf('heating_periods_insulation_rule_known', 'insulation_rule', INSULATION_RULES),
    oneOf('heating_periods_dhw_method_known', 'dhw_method', DHW_METHODS),
    notNegative('heating_periods_dhw_heat_not_negative', 'dhw_heat_kwh'),
    notNegative('heating_periods_total_heat_not_negative', 'total_heat_kwh'),
    notNegative('heating_periods_dhw_volume_not_negative', 'dhw_volume_m3'),
    // Vorrat (Heizung PR 8)
    oneOf('heating_periods_stock_unit_known', 'stock_unit', STOCK_UNITS),
    notNegative('heating_periods_opening_quantity_not_negative', 'opening_quantity'),
    notNegative('heating_periods_opening_cost_not_negative', 'opening_cost_cents'),
    notNegative('heating_periods_opening_emissions_not_negative', 'opening_emissions_kg'),
    notNegative('heating_periods_opening_co2_not_negative', 'opening_co2_cents'),
    // #316: Steuer zwischen 0 und dem Wert des Anfangsbestands.
    check('heating_periods_opening_vat_valid', sql.raw('"opening_vat_cents" IS NULL OR ("opening_vat_cents" >= 0 AND ("opening_cost_cents" IS NULL OR "opening_vat_cents" <= "opening_cost_cents"))')),
    notNegative('heating_periods_closing_quantity_not_negative', 'closing_quantity'),
    check('heating_periods_closing_measured_on_valid', sql.raw(`"closing_measured_on" IS NULL OR "closing_measured_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    // Pflichtangaben und Ausnahmen (Heizung PR 14). Nr. 4: ein Vergleichswert über 0 und nur mit Quelle; Nr. 5:
    // Klimafaktoren über 0 und nur mit Quelle; Fernwärme ab 0.
    check('heating_periods_info_reference_positive', sql.raw('"info_reference_kwh_per_m2" IS NULL OR "info_reference_kwh_per_m2" > 0')),
    check('heating_periods_info_reference_source_complete', sql.raw(`"info_reference_kwh_per_m2" IS NULL OR length(trim(coalesce("info_reference_source", ''))) > 0`)),
    check('heating_periods_climate_factor_positive', sql.raw('("climate_factor" IS NULL OR "climate_factor" > 0) AND ("climate_factor_prev" IS NULL OR "climate_factor_prev" > 0)')),
    check('heating_periods_climate_factor_source_complete', sql.raw(`("climate_factor" IS NULL AND "climate_factor_prev" IS NULL) OR length(trim(coalesce("climate_factor_source", ''))) > 0`)),
    notNegative('heating_periods_district_ghg_not_negative', 'info_district_ghg'),
    notNegative('heating_periods_district_pef_not_negative', 'info_district_pef'),
    oneOf('heating_periods_exemption_known', 'exemption', HEATING_EXEMPTIONS),
    oneOf('heating_periods_exemption_scope_known', 'exemption_scope', EXEMPTION_SCOPES),
    // Umfang und vereinbarte Abrechnung gehören zu einer Ausnahme (§ 11 Abs. 2 HeizkostenV; § 2 Abs. 7 CO2KostAufG).
    check('heating_periods_exemption_scope_valid', sql.raw(`"exemption_scope" IS NULL OR ("exemption" IS NOT NULL AND "exemption" <> 'none')`)),
    check('heating_periods_exemption_billing_agreed_valid', sql.raw(`"exemption_billing_agreed" IS NULL OR ("exemption" IS NOT NULL AND "exemption" <> 'none')`)),
    oneOf('heating_periods_agreed_otherwise_known', 'agreed_otherwise', AGREED_OTHERWISE),
  ],
)

// Keine Zwischenablesung an einer Grenze einer Wohnung (Heizung PR 10, Entwurf 3.5, Abweichung 8):
// „nicht möglich“ oder „nicht durchgeführt“, mit Grund. Die Grenze ist der letzte Tag des
// bisherigen Nutzers. Fällt mit der Wohnung.
export const interimReadingGaps = sqliteTable(
  'interim_reading_gaps',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    status: text('status', { enum: INTERIM_GAP_STATUS }).notNull(),
    reason: text('reason').notNull().default(''),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.date] }),
    oneOf('interim_reading_gaps_status_known', 'status', INTERIM_GAP_STATUS),
    check('interim_reading_gaps_date_valid', sql.raw(`"date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// ---------- Eigene Heizperiode und getrennte Heizkostenabrechnung (Heizung PR 5, Entwurf 3.1, 5.3) ----------

// Die Wechsel der eigenen Heizperiode einer Anlage, wie `period_changes` beim Objekt (#208). Der
// Beginnmonat steht in `heating_plants.period_start_month`; `null` dort heißt „wie das Objekt“, und
// dann gibt es hier keine Zeile.
export const heatingPeriodChanges = sqliteTable(
  'heating_period_changes',
  {
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    fromMonth: text('from_month').notNull(),
  },
  (t) => [primaryKey({ columns: [t.plantId, t.fromMonth] }), periodKeyCheck('heating_period_changes_from_month_valid', 'from_month')],
)

// Die Zeitspannen nach Weg d (siehe `SeparateSpan`): Eine Spanne entsteht beim Einschalten ab dem
// Monat X und wird beim Ausschalten bei der Heizperiode W geschlossen (C3, D1). Ohne sie ließe sich
// nicht sagen, welche Heizperiode vor einem Ausschalten getrennt war und ab welchem Monat ihre
// Heizstaffel ihr gehört.
export const heatingSeparateSpans = sqliteTable(
  'heating_separate_spans',
  {
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    from: text('from_month').notNull(),
    until: text('until_period').$type<PeriodKey>(),
  },
  (t) => [
    primaryKey({ columns: [t.plantId, t.from] }),
    periodKeyCheck('heating_separate_spans_from_valid', 'from_month'),
    periodKeyCheck('heating_separate_spans_until_valid', 'until_period'),
    check('heating_separate_spans_order_valid', sql.raw('"until_period" IS NULL OR "until_period" > "from_month"')),
  ],
)

// Die Zeiträume der eigenen Heizkostenabrechnung (Durchsicht von #239, W1/W2 und Runde 3), wie die
// Spannen nach Weg d: Die Einrichtung öffnet einen ab ihrer Heizperiode (`until` NULL), das Zurückschalten
// schließt ihn mit der ersten offenen Heizperiode, wenn abgeschlossene Heizperioden nach ihr gerechnet
// wurden, sonst entfällt er. Abgeleitet aus den Anteilszeilen wird nichts.
export const heatingSelfSpans = sqliteTable(
  'heating_self_spans',
  {
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    from: text('from_period').notNull(),
    until: text('until_period'),
    // Womit der Verbrauch in diesem Zeitraum erfasst wird (Heizung PR 12). Ein Wechsel der Ausstattung
    // beginnt einen neuen Zeitraum, damit frühere Heizperioden nicht rückwirkend anders rechnen. NULL:
    // Zeitraum von vor PR 12, damals gab es nur Wärmezähler, und es gilt die Erfassung der Anlage.
    capture: text('capture', { enum: CAPTURE_METHODS }),
    // Die Warmwasserbereitung des Zeitraums (Durchsicht von #241, I2); NULL wie bei `capture`.
    hotWater: text('hot_water', { enum: HOT_WATER }),
  },
  (t) => [
    primaryKey({ columns: [t.plantId, t.from] }),
    periodKeyCheck('heating_self_spans_from_valid', 'from_period'),
    periodKeyCheck('heating_self_spans_until_valid', 'until_period'),
    check('heating_self_spans_order_valid', sql.raw('"until_period" IS NULL OR "until_period" > "from_period"')),
    oneOf('heating_self_spans_capture_known', 'capture', CAPTURE_METHODS),
    oneOf('heating_self_spans_hot_water_known', 'hot_water', HOT_WATER),
  ],
)

// Die Werte eines Ablesedienstes je Wohnung und Nutzungszeitraum (Heizung PR 12, Entwurf 5.6). Eine
// gelöschte Wohnung oder Heizperiode nimmt ihre Werte mit.
export const heatingServiceValues = sqliteTable(
  'heating_service_values',
  {
    heatingPeriodId: text('heating_period_id')
      .notNull()
      .references(() => heatingPeriods.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    to: text('to').notNull(),
    heatValue: real('heat_value').notNull(),
    waterValue: real('water_value'),
    // Worin der Dienst die Heizung nennt (Durchsicht von #241, Recht-I4): bewertete Einheiten oder kWh.
    heatUnit: text('heat_unit', { enum: SERVICE_HEAT_UNITS }).notNull().default('units'),
  },
  (t) => [
    primaryKey({ columns: [t.heatingPeriodId, t.unitId, t.from] }),
    check('heating_service_values_dates_valid', sql.raw(`"from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND "to" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND "from" <= "to"`)),
    notNegative('heating_service_values_heat_not_negative', 'heat_value'),
    notNegative('heating_service_values_water_not_negative', 'water_value'),
    oneOf('heating_service_values_heat_unit_known', 'heat_unit', SERVICE_HEAT_UNITS),
  ],
)

// ---------- Schätzung nach § 9a HeizkostenV (Heizung PR 13, Entwurf 5.6) ----------

export const ESTIMATE_PARTS = exactly<EstimatePart>()(['heat', 'water'] as const)
export const ESTIMATE_METHODS = exactly<EstimateMethod>()(['previousPeriod', 'comparableUnit', 'buildingAverage'] as const)
export const ESTIMATE_CAUSES = exactly<EstimateCause>()(['deviceFailure', 'wrongReading', 'readingImpossible', 'otherReason'] as const)
export const ESTIMATE_VALUE_UNITS = exactly<EstimateValueUnit>()(['kWh', 'm³', 'Einheiten'] as const)

// Eine Zeile je Heizperiode, Wohnung und Topf: der geschätzte Verbrauch, der Weg des § 9a Abs. 1 und
// die Begründung (Pflicht). Fällt mit der Heizperiode und mit der Wohnung.
export const heatingEstimates = sqliteTable(
  'heating_estimates',
  {
    heatingPeriodId: text('heating_period_id')
      .notNull()
      .references(() => heatingPeriods.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    part: text('part', { enum: ESTIMATE_PARTS }).notNull(),
    value: real('value').notNull(),
    method: text('method', { enum: ESTIMATE_METHODS }).notNull(),
    reason: text('reason').notNull(),
    confirmed: integer('confirmed', { mode: 'boolean' }).notNull().default(false),
    // Der Grund nach § 9a Abs. 1 Satz 1 und die Erfassung samt Einheit beim Speichern (Durchsicht von #242,
    // R-I1, G-I1): Wechselt die Erfassung der Heizperiode danach, rechnet die Schätzung nicht mehr.
    cause: text('cause', { enum: ESTIMATE_CAUSES }).notNull(),
    capture: text('capture', { enum: CAPTURE_METHODS }).notNull(),
    valueUnit: text('value_unit', { enum: ESTIMATE_VALUE_UNITS }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.heatingPeriodId, t.unitId, t.part] }),
    oneOf('heating_estimates_cause_known', 'cause', ESTIMATE_CAUSES),
    oneOf('heating_estimates_capture_known', 'capture', CAPTURE_METHODS),
    oneOf('heating_estimates_value_unit_known', 'value_unit', ESTIMATE_VALUE_UNITS),
    oneOf('heating_estimates_part_known', 'part', ESTIMATE_PARTS),
    oneOf('heating_estimates_method_known', 'method', ESTIMATE_METHODS),
    notNegative('heating_estimates_value_not_negative', 'value'),
    check('heating_estimates_reason_complete', sql.raw(`length(trim("reason")) > 0`)),
  ],
)

// Die Heizvorauszahlung je Mietverhältnis (Weg d und H = P mit getrennter Vorauszahlung), eine
// Staffel wie `prepayments`.
export const heatingPrepayments = sqliteTable(
  'heating_prepayments',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    notNegative('heating_prepayments_monthly_not_negative', 'monthly_cents'),
    // Ein Monat in der Form JJJJ-MM (Durchsicht von #231); dieselbe Prüfung wie bei Zeitraumschlüsseln.
    periodKeyCheck('heating_prepayments_from_valid', 'from'),
  ],
)

// Die Korrektur der Heizvorauszahlung je Heizperiode (D2). `RESTRICT` auf die Anlage: Eine Anlage
// mit Korrekturen wird nicht still entfernt (removeHeatingPlant lehnt vorher mit einem Satz ab).
export const heatingPrepaymentOverrides = sqliteTable(
  'heating_prepayment_overrides',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'restrict' }),
    period: text('period').$type<PeriodKey>().notNull(),
    cents: integer('amount_cents').notNull(),
    provisional: integer('provisional', { mode: 'boolean' }).notNull().default(false),
    fromMonth: text('from_month'),
    toMonth: text('to_month'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.plantId, t.period] }),
    periodKeyCheck('heating_prepayment_overrides_period_valid', 'period'),
    periodKeyCheck('heating_prepayment_overrides_from_valid', 'from_month'),
    periodKeyCheck('heating_prepayment_overrides_to_valid', 'to_month'),
    notNegative('heating_prepayment_overrides_amount_not_negative', 'amount_cents'),
    // Vorläufig genau dann, wenn Monate genannt sind, und dann beide (D2).
    check('heating_prepayment_overrides_provisional_complete', sql.raw('("provisional" = 1) = ("from_month" IS NOT NULL) AND ("from_month" IS NULL) = ("to_month" IS NULL)')),
    check('heating_prepayment_overrides_months_order_valid', sql.raw('"to_month" IS NULL OR "to_month" >= "from_month"')),
  ],
)

// Die abgeschlossene Heizkostenabrechnung einer Heizperiode (Weg d, B3), ein Archivstück wie
// `closed_settlements` und aus demselben Grund JSON. `closed_settlements` bleibt unverändert: So
// braucht diese PR keinen Neubau dieser Tabelle, und der Abschluss von P friert die
// Heizkostenabrechnung nicht ein.
export const closedHeatingSettlements = sqliteTable(
  'closed_heating_settlements',
  {
    id: text('id').primaryKey().notNull(),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'restrict' }),
    period: text('period').$type<PeriodKey>().notNull(),
    closedAt: text('closed_at').notNull(),
    sentAt: text('sent_at'),
    settlement: text('settlement', { mode: 'json' }).notNull(),
  },
  (t) => [
    uniqueIndex('closed_heating_settlements_plant_period_idx').on(t.plantId, t.period),
    periodKeyCheck('closed_heating_settlements_period_valid', 'period'),
    // Unqualifiziert, wie bei closed_settlements (macOS-SQLite nach dem Umbenennen).
    check('closed_heating_settlements_settlement_is_json', sql.raw('json_valid("settlement")')),
  ],
)

// Frühere Abschlüsse einer Heizkostenabrechnung (#56), wie `closed_settlement_history`.
export const closedHeatingSettlementHistory = sqliteTable(
  'closed_heating_settlement_history',
  {
    id: text('id').primaryKey().notNull(),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'restrict' }),
    period: text('period').$type<PeriodKey>().notNull(),
    closedAt: text('closed_at').notNull(),
    sentAt: text('sent_at'),
    reopenedAt: text('reopened_at').notNull(),
    settlement: text('settlement', { mode: 'json' }).notNull(),
  },
  (t) => [
    index('closed_heating_settlement_history_plant_period_idx').on(t.plantId, t.period),
    periodKeyCheck('closed_heating_settlement_history_period_valid', 'period'),
    check('closed_heating_settlement_history_settlement_is_json', sql.raw('json_valid("settlement")')),
  ],
)

// ---------- Brennstofflieferungen (Heizung PR 7, Entwurf 5.4) ----------

// Ein Tagesdatum 'JJJJ-MM-TT' oder NULL. Die Endung `_valid` hat in errors.ts je Bedingung einen
// eigenen Satz, denn die Endung allein spräche von einem Monat.
function isoDate(name: string, column: string) {
  return check(name, sql.raw(`"${column}" IS NULL OR "${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`))
}

// Eine Rechnung des Versorgers an der Anlage. `RESTRICT` auf die Anlage: Eine Anlage mit Lieferungen
// wird nicht still mitgelöscht (removeHeatingPlant lehnt mit einem Satz ab). `unit_id` ist für
// Etagenheizungen (PR 9), Netzentgelte und Biobrennstoff für § 5a (PR 18); bis dahin lehnt der Server
// eine Angabe ab, die Spalten stehen schon hier, damit die Tabelle nicht neu gebaut wird.
export const fuelDeliveries = sqliteTable(
  'fuel_deliveries',
  {
    id: text('id').primaryKey().notNull(),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'restrict' }),
    label: text('label').notNull().default(''),
    invoiceDate: text('invoice_date'),
    deliveredAt: text('delivered_at'),
    invoiceFrom: text('invoice_from'),
    invoiceTo: text('invoice_to'),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents'),
    quantity: real('quantity'),
    quantityUnit: text('quantity_unit', { enum: FUEL_QUANTITY_UNITS }),
    energyKwh: real('energy_kwh'),
    gasBasis: text('gas_basis', { enum: GAS_BASES }),
    heatingValue: real('heating_value'),
    // Zeile der Heizwerttabelle, falls die Rechnung keinen Heizwert nennt (Heizung PR 11).
    fuelGrade: text('fuel_grade', { enum: FUEL_GRADE_VALUES }),
    emissionsKg: real('emissions_kg'),
    co2CostCents: integer('co2_cost_cents'),
    emissionFactor: real('emission_factor'),
    gridFeeCents: integer('grid_fee_cents'),
    bioCostCents: integer('bio_cost_cents'),
    sharePermille: real('share_permille'),
    fixedCents: integer('fixed_cents'),
    estimated: integer('estimated', { mode: 'boolean' }).notNull().default(false),
    usedByService: integer('used_by_service', { mode: 'boolean' }).notNull().default(true),
    // #251: `null` heißt „nicht beantwortet“; steuert nur die Stufe des Hinweises, keine Zahl.
    creditNoteKind: text('credit_note_kind', { enum: CREDIT_NOTE_KINDS }),
  },
  () => [
    oneOf('fuel_deliveries_quantity_unit_known', 'quantity_unit', FUEL_QUANTITY_UNITS),
    oneOf('fuel_deliveries_gas_basis_known', 'gas_basis', GAS_BASES),
    // Heizung PR 11.
    oneOf('fuel_deliveries_fuel_grade_known', 'fuel_grade', FUEL_GRADE_VALUES),
    // #251, eigener Schritt nach der Spalte (Neubau der Tabelle, drizzle/README.md).
    oneOf('fuel_deliveries_credit_note_kind_known', 'credit_note_kind', CREDIT_NOTE_KINDS),
    check('fuel_deliveries_invoice_complete', sql.raw('("invoice_from" IS NULL) = ("invoice_to" IS NULL)')),
    isoDate('fuel_deliveries_invoice_from_valid', 'invoice_from'),
    isoDate('fuel_deliveries_invoice_to_valid', 'invoice_to'),
    isoDate('fuel_deliveries_invoice_date_valid', 'invoice_date'),
    isoDate('fuel_deliveries_delivered_at_valid', 'delivered_at'),
    check('fuel_deliveries_invoice_order_valid', sql.raw('"invoice_from" IS NULL OR "invoice_from" <= "invoice_to"')),
    check('fuel_deliveries_share_valid', sql.raw('"share_permille" BETWEEN 0 AND 1000')),
    check('fuel_deliveries_heating_value_positive', sql.raw('"heating_value" > 0')),
    notNegative('fuel_deliveries_quantity_not_negative', 'quantity'),
    notNegative('fuel_deliveries_energy_not_negative', 'energy_kwh'),
    notNegative('fuel_deliveries_emissions_not_negative', 'emissions_kg'),
    notNegative('fuel_deliveries_co2_not_negative', 'co2_cost_cents'),
    notNegative('fuel_deliveries_factor_not_negative', 'emission_factor'),
    notNegative('fuel_deliveries_fixed_not_negative', 'fixed_cents'),
    notNegative('fuel_deliveries_grid_fee_not_negative', 'grid_fee_cents'),
    notNegative('fuel_deliveries_bio_not_negative', 'bio_cost_cents'),
  ],
)

// Die Teilmengen laut Rechnung (Stufe 3 in 3.2, Z-B4), eine Zeile je Teilzeitraum.
export const fuelDeliveryParts = sqliteTable(
  'fuel_delivery_parts',
  {
    deliveryId: text('delivery_id')
      .notNull()
      .references(() => fuelDeliveries.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    to: text('to').notNull(),
    energyKwh: real('energy_kwh'),
    amountCents: integer('amount_cents').notNull(),
    fixedCents: integer('fixed_cents'),
    emissionsKg: real('emissions_kg'),
    co2CostCents: integer('co2_cost_cents'),
  },
  (t) => [
    primaryKey({ columns: [t.deliveryId, t.from] }),
    isoDate('fuel_delivery_parts_from_valid', 'from'),
    isoDate('fuel_delivery_parts_to_valid', 'to'),
    check('fuel_delivery_parts_order_valid', sql.raw('"from" <= "to"')),
    notNegative('fuel_delivery_parts_energy_not_negative', 'energy_kwh'),
    notNegative('fuel_delivery_parts_fixed_not_negative', 'fixed_cents'),
    notNegative('fuel_delivery_parts_emissions_not_negative', 'emissions_kg'),
    notNegative('fuel_delivery_parts_co2_not_negative', 'co2_cost_cents'),
  ],
)

// Was eine abgeschlossene Heizperiode je Lieferung herein- oder hinausgebucht hat (G-A4). `RESTRICT` auf
// die Lieferung: Mit eingefrorenem Teil ist sie gesperrt; mit der Heizperiode (also der Anlage) fällt
// die Zeile.
export const fuelCarryFrozen = sqliteTable(
  'fuel_carry_frozen',
  {
    deliveryId: text('delivery_id')
      .notNull()
      .references(() => fuelDeliveries.id, { onDelete: 'restrict' }),
    heatingPeriodId: text('heating_period_id')
      .notNull()
      .references(() => heatingPeriods.id, { onDelete: 'cascade' }),
    cents: integer('cents').notNull(),
    emissionsKg: real('emissions_kg').notNull().default(0),
    co2Cents: integer('co2_cents').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.deliveryId, t.heatingPeriodId] })],
)

// Die Gradtagzahlen des Deutschen Wetterdienstes für den Ort des Objekts (Stufe 4 in 3.2), je Monat.
// Mit dem Objekt fallen sie.
export const degreeDayValues = sqliteTable(
  'degree_day_values',
  {
    propertyId: text('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    value: real('value').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.month] }),
    periodKeyCheck('degree_day_values_month_valid', 'month'),
    check('degree_day_values_value_positive', sql.raw('"value" > 0')),
  ],
)

// ---------- Kostenpositionen ----------

// Eine aufgeteilte Rechnung (#455): Ihre Teile stehen als Kostenpositionen je Abrechnungszeitraum da und verweisen mit
// `source_id` hierher. Bewusst ohne Betrag, Leistungszeitraum, Beschreibung, Rechnungssteller und Beleg: Die Teile
// tragen sie, und die Berechnung liest sie dort; an der Quelle wären es zweite Wahrheiten. Der Rechnungsbetrag ist die
// Summe der Teile. Eine Quelle fällt mit ihrem letzten Teil weg (`costItemCollection.remove` in repository.ts).
export const costSources = sqliteTable(
  'cost_sources',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    rule: text('rule', { enum: SOURCE_RULES }).notNull(),
  },
  () => [oneOf('cost_sources_rule_known', 'rule', SOURCE_RULES)],
)

export const costItems = sqliteTable(
  'cost_items',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    period: text('period').$type<PeriodKey>().notNull(),
    category: text('category').notNull(),
    description: text('description').notNull(),
    vendor: text('vendor'),
    amountCents: integer('amount_cents').notNull(),
    key: text('key', { enum: COST_KEYS }).notNull(),
    // Direktzuordnung. Bewusst `SET NULL` und nicht `CASCADE`: Wird die Wohnung gelöscht, ist
    // die Rechnung trotzdem bezahlt worden und gehört weiter in die Abrechnung des Jahres.
    // `CASCADE` löschte sie und veränderte damit die Summe einer bereits abgerechneten
    // Vergangenheit, und das darf eine Datenbank niemals von sich aus tun.
    //
    // Heute räumt das Löschen einer Wohnung in index.ts die vereinbarten Anteile weg, lässt
    // `directUnitId` aber stehen; calc.ts fängt den ins Leere zeigenden Verweis mit der Warnung
    // „die direkt zugeordnete Wohnung gibt es nicht mehr - Betrag geht an den Vermieter“ ab.
    // `SET NULL` erhält genau dieses Verhalten, denn `null` trifft in der Nachschlagetabelle
    // ebenso ins Leere wie eine unbekannte Kennung.
    directUnitId: text('direct_unit_id').references(() => units.id, { onDelete: 'set null' }),
    meterType: text('meter_type', { enum: METER_TYPES }),
    labor35aCents: integer('labor_35a_cents'),
    invoiceFile: text('invoice_file'),
    // Die Angaben der Gemeinschaft zum Schlüssel „laut Gemeinschaftsabrechnung“ (#94), drei
    // Spalten für einen Wert: alle drei oder keine.
    externalMeasure: text('external_measure', { enum: EXTERNAL_MEASURES }),
    externalTotal: real('external_total'),
    // Ohne Vorzeichenbedingung, aus demselben Grund wie `amount_cents`: eine Gutschrift.
    externalTotalCents: integer('external_total_cents'),
    // Ob die Position Teilnehmer hat (#94), eigens gespeichert: Ohne diese Spalte sähe eine
    // Position, deren letzte Teilnehmerwohnung gelöscht wurde, aus wie eine ohne Teilnehmer, und
    // ihre Kosten verteilten sich still auf alle Wohnungen. So bleibt es eine leere Liste, und die
    // Berechnung meldet sie.
    participantsLimited: integer('participants_limited', { mode: 'boolean' }),
    // Der Leistungszeitraum der Rechnung (#208, Entwurf 3.4), beide oder keines. Bei einer
    // aufgeteilten kalten Rechnung steht an jedem Teil der ganze Leistungszeitraum.
    serviceFrom: text('service_from'),
    serviceTo: text('service_to'),
    // Das Jahr der Zahlung für die Steuer (#208, Entwurf 3.10); NULL heißt das Kalenderjahr des
    // Zeitraums, wenn er in einem liegt. Pflicht bei einem Zeitraum über zwei Jahre prüft
    // repository.ts, denn die Datenbank kennt die Zeiträume nicht.
    taxYear: integer('tax_year'),
    // Das Zahlungsdatum für die Steuer (#255, PR 3), 'JJJJ-MM-TT', NULL heißt keine Angabe. Geht dem Jahr der Zahlung
    // vor (outflow.ts); ob es zur Position passt (nicht bei „laut Gemeinschaftsabrechnung“, Rückfrage bei geändertem
    // Jahr), prüft repository.ts.
    paidOn: text('paid_on'),
    // Teil der Heizkosten (#208, Entwurf 5.3, A1), nur bei „Heizung und Warmwasser“.
    heatingPart: text('heating_part', { enum: HEATING_PARTS }),
    // Die Heizanlage der Position (Heizung PR 4). `RESTRICT`: Eine Anlage mit Positionen wird nicht
    // still gelöscht; `removeHeatingPlant` gibt sie vorher frei.
    heatingPlantId: text('heating_plant_id').references(() => heatingPlants.id, { onDelete: 'restrict' }),
    // Die Lieferung der Position (Heizung PR 7). `RESTRICT`: Eine Lieferung mit Positionen wird nicht
    // still gelöscht; removeDelivery verlangt vorher, die Verknüpfung zu lösen.
    fuelDeliveryId: text('fuel_delivery_id').references(() => fuelDeliveries.id, { onDelete: 'restrict' }),
    // Ziel bei Heizung und Warmwasser (Heizung PR 10): beides, nur Heizung, nur Warmwasser.
    heatingTarget: text('heating_target', { enum: HEATING_TARGETS }),
    // Betriebsstrom der Heizung (Heizung PR 15, #212). `RESTRICT` auf die eigene Tabelle: Ein
    // Betriebsstrom mit Abzug wird nicht still gelöscht, denn der Abzug mindert den Allgemeinstrom
    // eines womöglich anderen Zeitraums (repository.ts lehnt mit einem Satz ab).
    operatingPower: text('operating_power', { enum: OPERATING_POWER }),
    operatingPowerItemId: text('operating_power_item_id').references((): AnySQLiteColumn => costItems.id, { onDelete: 'restrict' }),
    // Die Grundlage der Schätzung (P-W1), Zeile für Zeile. Text und kein JSON: Gerechnet wird damit
    // nicht, sie belegt, wie geschätzt wurde.
    operatingPowerBasis: text('operating_power_basis'),
    // Die Stromrechnung, aus der ein Abzug gerechnet wurde (Durchsicht von #252, G-K3). `RESTRICT`: Eine
    // Rechnung mit Abzügen wird nicht still gelöscht, sonst bliebe der Allgemeinstrom netto negativ.
    operatingPowerGeneralId: text('operating_power_general_id').references((): AnySQLiteColumn => costItems.id, { onDelete: 'restrict' }),
    // #270: Nur am Abzug ohne Verweis auf eine Heizposition, wenn eine Anlage mit Messdienst heizt: 1 = der Betrag ist dem
    // Messdienst als Betriebsstrom gemeldet, 0 = nicht gemeldet, der Vermieter trägt ihn selbst. NULL = keine Angabe; dann
    // gilt er wie vor #270 als gemeldet, wo ein Messdienst heizt (shared/operatingPower.ts, `deductionReported`).
    operatingPowerReported: integer('operating_power_reported', { mode: 'boolean' }),
    // Die aufgeteilte Rechnung, zu der dieser Teil gehört (#455); NULL heißt keine. Gemeint ist `RESTRICT`: Eine Quelle wird nie
    // gelöscht, solange ein Teil auf sie zeigt. In der erzeugten Datenbank stand der Fremdschlüssel bis zum Neubau von
    // cost_items im Schritt …_verteilung_82b_bedingungen (#262) als NO ACTION (drizzle lässt ON DELETE bei ALTER ADD weg),
    // seitdem als RESTRICT; unter defer_foreign_keys (Rücksprung) prüft SQLite auch RESTRICT erst beim Festschreiben. Gesetzt wird der Verweis nur von den Schreibwegen der Teile.
    sourceId: text('source_id').references(() => costSources.id, { onDelete: 'restrict' }),
    // Größeren Erhaltungsaufwand für die Steuer verteilen (§ 82b EStDV, #262): auf 2 bis 5 Jahre, NULL heißt nicht
    // verteilen. Wo das geht (Kostenart, Betrag über 0, kein Abzug beim Betriebsstrom), prüft repository.ts über
    // `allowsSpread` (shared/spread.ts); die Kostenarten sind Text, eine Bedingung hier müsste bei jeder neuen die
    // Tabelle neu bauen. Die Abrechnung liest die Spalte nie.
    spreadYears: integer('spread_years').$type<SpreadYears>(),
    // Wie der Zähler einer Wohnung auf ihre Zimmer geht (#573); NULL heißt Fläche. Gespeichert nur bei Schlüssel `meter`
    // (repository.ts). Bedingung im zweiten Schritt.
    roomSplit: text('room_split', { enum: ROOM_SPLITS }),
    // Sammelbetrag des Messdienstes (#704): 1 = die Einzelbeträge enthalten auch Kaltwasser und Abwasser, NULL = keine
    // Angabe (wie bisher). Gespeichert nur bei der Kostenart „Heizung und Warmwasser“ mit Schlüssel `amounts`
    // (repository.ts, `allowsIncludesWater`); die Kostenarten sind Text, eine Bedingung hier müsste bei jeder neuen die
    // Tabelle neu bauen. Die Abrechnung liest die Spalte nur für Bezeichnung und Hinweise.
    includesWater: integer('includes_water', { mode: 'boolean' }),
    // Umsatzsteuer (#316, Schritt 0129): die im Betrag enthaltene Steuer (NULL heißt nicht angegeben, 0 heißt keine),
    // auf Wunsch je Satz (JSON, `VatByRate[]`, Summe der Steuer gleich `input_vat_cents`, geprüft im Repository) und das
    // Rechnungsdatum (für den Satz der Knöpfe, E25). Bedingungen im zweiten Schritt (Neubau).
    inputVatCents: integer('input_vat_cents'),
    inputVatByRate: text('input_vat_by_rate'),
    invoiceDate: text('invoice_date'),
    // Notiz des Vermieters (Discussion #703, Schritt 0137): NULL heißt keine. Die Länge prüft das Repository
    // (`COST_NOTE_MAX`); eine Bedingung hier hätte die ganze Tabelle neu bauen lassen, für eine Angabe, die nichts verteilt.
    note: text('note'),
    // Art der Arbeitskosten nach § 35a EStG (#698): `beschaeftigung`, `dienstleistung` oder `handwerk`, NULL heißt nicht
    // angegeben. Ohne CHECK, weil sie die ganze Tabelle neu bauen ließe, für eine Angabe, die nichts verteilt: Schreiben
    // prüft das Repository (`readLabor35aKind`), und read.ts liest einen unbekannten Wert als „nicht angegeben“.
    labor35aKind: text('labor_35a_kind').$type<Labor35aKind>(),
  },
  (t) => [
    // Der einzige Filter, den der Schnappschuss wirklich setzt: die Kostenpositionen eines
    // Abrechnungszeitraums (siehe snapshot.ts), innerhalb eines Objekts.
    index('cost_items_property_period_idx').on(t.propertyId, t.period),
    // Das Löschen und der Wechsel des Rhythmus suchen die Teile einer Quelle (#455).
    index('cost_items_source_idx').on(t.sourceId),
    periodKeyCheck('cost_items_period_valid', 'period'),
    // Ein unbekannter Umlageschlüssel verteilte gar nichts, und die Position fiele still dem
    // Vermieter zu. Deshalb hier eine echte Bedingung und nicht nur der Typ.
    oneOf('cost_items_key_known', 'key', COST_KEYS),
    oneOf('cost_items_meter_type_known', 'meter_type', METER_TYPES),
    oneOf('cost_items_room_split_known', 'room_split', ROOM_SPLITS),
    oneOf('cost_items_external_measure_known', 'external_measure', EXTERNAL_MEASURES),
    // Leistungszeitraum (#208): beide oder keines, als Datum, Beginn nicht nach dem Ende.
    // Die Namen folgen der Konvention aus errors.ts (db-errors.test.ts); die Sätze dazu stehen
    // dort je Bedingung, weil `_complete` und `_valid` sonst von etwas anderem sprächen.
    check('cost_items_service_complete', sql.raw('("service_from" IS NULL) = ("service_to" IS NULL)')),
    check('cost_items_service_from_valid', sql.raw(`"service_from" IS NULL OR "service_from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('cost_items_service_to_valid', sql.raw(`"service_to" IS NULL OR "service_to" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('cost_items_service_order_valid', sql.raw('"service_from" IS NULL OR "service_from" <= "service_to"')),
    // Ein Jahr der Zahlung, das es geben kann; die genaue Spanne je Zeitraum prüft repository.ts.
    check('cost_items_tax_year_valid', sql.raw('"tax_year" IS NULL OR "tax_year" BETWEEN 1900 AND 2200')),
    // Das Zahlungsdatum (#255, PR 3) als Datum; den Kalendertag prüft repository.ts.
    check('cost_items_paid_on_valid', sql.raw(`"paid_on" IS NULL OR "paid_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    // § 82b EStDV (#262): auf 2 bis 5 Jahre; „1 Jahr“ wäre dasselbe wie keine Verteilung und hat keinen eigenen Wert.
    check('cost_items_spread_years_valid', sql.raw('"spread_years" IS NULL OR "spread_years" BETWEEN 2 AND 5')),
    oneOf('cost_items_heating_part_known', 'heating_part', HEATING_PARTS),
    // Ein Brennstoffmerkmal an Müllabfuhr hätte keine Bedeutung und verwirrte den Vorschlag nach § 560.
    check('cost_items_heating_part_category_valid', sql.raw(`"heating_part" IS NULL OR "category" = 'Heizung und Warmwasser'`)),
    oneOf('cost_items_heating_target_known', 'heating_target', HEATING_TARGETS),
    // Ein Ziel gibt es nur bei Heizung und Warmwasser, wie den Teil (PR 3).
    check('cost_items_heating_target_category_valid', sql.raw(`"heating_target" IS NULL OR "category" = 'Heizung und Warmwasser'`)),
    // Nach Heizkostenverordnung verteilt nur eine Position mit Anlage, Teil und Ziel (Entwurf 5.3).
    check(
      'cost_items_heating_system_complete',
      sql.raw(`"key" <> 'heatingSystem' OR ("heating_target" IS NOT NULL AND "heating_part" IS NOT NULL AND "heating_plant_id" IS NOT NULL)`),
    ),
    // Eine Lieferung gehört nur zu einer Heizposition (Heizung PR 7).
    check('cost_items_fuel_delivery_category_valid', sql.raw(`"fuel_delivery_id" IS NULL OR "category" = 'Heizung und Warmwasser'`)),
    // Betriebsstrom (Heizung PR 15): nur an Heizkosten mit Teil „Betrieb“ oder ohne Teil; der Abzug nur
    // am Allgemeinstrom und als Gutschrift; ein Verweis nur am Abzug; eine Grundlage nur an einer
    // gekennzeichneten Position (P-W1).
    oneOf('cost_items_operating_power_known', 'operating_power', OPERATING_POWER),
    // R-W2 (Durchsicht von #252): auch beim Teil „Brennstoff/Energie“, für den Strom einer Wärmepumpe oder
    // Stromheizung; welche Anlage mit Strom heizt, prüft repository.ts.
    check('cost_items_operating_power_included_valid', sql.raw(`"operating_power" IS NOT 'included' OR ("category" = 'Heizung und Warmwasser' AND ("heating_part" IS NULL OR "heating_part" IN ('operating', 'fuel')))`)),
    check('cost_items_operating_power_deduction_valid', sql.raw(`"operating_power" IS NOT 'deduction' OR ("category" = 'Beleuchtung/Allgemeinstrom' AND "amount_cents" < 0)`)),
    check('cost_items_operating_power_link_valid', sql.raw(`"operating_power_item_id" IS NULL OR "operating_power" IS 'deduction'`)),
    check('cost_items_operating_power_basis_valid', sql.raw(`"operating_power_basis" IS NULL OR "operating_power" IS NOT NULL`)),
    // Durchsicht von #252, G-K3: Ein Abzug zeigt auf seine Stromrechnung, und nur ein Abzug tut das.
    check('cost_items_operating_power_general_valid', sql.raw(`"operating_power_general_id" IS NULL OR "operating_power" IS 'deduction'`)),
    // G-K4: Betriebsstrom ist keine Gutschrift.
    check('cost_items_operating_power_included_positive', sql.raw(`"operating_power" IS NOT 'included' OR "amount_cents" > 0`)),
    check('cost_items_operating_power_source_complete', sql.raw(`"operating_power" IS NOT 'deduction' OR "operating_power_general_id" IS NOT NULL`)),
    // #270: Die Angabe „dem Messdienst gemeldet“ gibt es nur am Abzug ohne Verweis, und nur als 0 oder 1.
    check('cost_items_operating_power_reported_valid', sql.raw(`"operating_power_reported" IS NULL OR ("operating_power_reported" IN (0, 1) AND "operating_power" IS 'deduction' AND "operating_power_item_id" IS NULL)`)),
    // Eine Summe der Anlage von null ergäbe eine Division durch null im Rechenweg.
    check('cost_items_external_total_positive', sql.raw('"external_total" > 0')),
    check(
      'cost_items_external_complete',
      sql.raw('("external_measure" IS NULL) = ("external_total" IS NULL) AND ("external_measure" IS NULL) = ("external_total_cents" IS NULL)'),
    ),
    // Hier steht bewusst **keine** Bedingung auf `amount_cents`. Eine Gutschrift ist ein
    // negativer Betrag, und calc.test.ts hält den Fall ausdrücklich fest (Position
    // „Gutschrift“ über -5000 Cent, die keine Warnung auslösen darf).
    //
    // Ebenso keine auf `labor_35a_cents`: calc.ts meldet einen Lohnanteil außerhalb von 0 bis
    // zum Rechnungsbetrag als Warnung und rechnet weiter. Eine Prüfbedingung machte daraus ein
    // hartes Nein beim Speichern, und der Nutzer bekäme die Warnung, die ihm den Fehler erklärt,
    // dann nie zu sehen.
    //
    // Umsatzsteuer (#316, Schritt 0130, Neubau): Die enthaltene Steuer liegt zwischen 0 und dem Betrag, bei einer
    // Gutschrift spiegelbildlich zwischen dem Betrag und 0 (Plan S1-4.1). Die Aufteilung je Satz ist JSON; dass sie
    // sich zur Steuer summiert, prüft das Repository. Das Rechnungsdatum ist ein Tag.
    check('cost_items_input_vat_valid', sql.raw('"input_vat_cents" IS NULL OR ("amount_cents" >= 0 AND "input_vat_cents" BETWEEN 0 AND "amount_cents") OR ("amount_cents" < 0 AND "input_vat_cents" BETWEEN "amount_cents" AND 0)')),
    check('cost_items_input_vat_by_rate_is_json', sql.raw('"input_vat_by_rate" IS NULL OR (json_valid("input_vat_by_rate") AND "input_vat_cents" IS NOT NULL)')),
    isoDate('cost_items_invoice_date_valid', 'invoice_date'),
  ],
)

// Vereinbarte Prozentanteile je Wohnung (§556a Abs. 1 Satz 1 BGB). Von allen verschachtelten
// Listen ist das die, die am deutlichsten in eine Tabelle gehört: Ihre Schlüssel sind
// Wohnungs-Kennungen, also Fremdschlüssel. In einer JSON-Spalte kann sie niemand schützen,
// weshalb index.ts sie beim Löschen einer Wohnung heute von Hand durchgeht und den Eintrag
// herausnimmt. Genau diese Handarbeit übernimmt hier `ON DELETE CASCADE`.
export const costItemShares = sqliteTable(
  'cost_item_shares',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    percent: real('percent').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.costItemId, t.unitId] }),
    // Ein negativer Anteil ergibt keinen Sinn; calc.ts klammert ihn heute mit `Math.max(0, …)`
    // ab. Nach oben steht bewusst keine Grenze: Anteile über 100 Prozent in der Summe sind ein
    // Fall, den die Verteilung selbst behandelt, und eine Grenze hier verböte Daten, die das
    // Fachliche zulässt.
    notNegative('cost_item_shares_percent_not_negative', 'percent'),
  ],
)

// Die Teilnehmer einer Kostenposition (#94): Nur diese Wohnungen bilden ihre Verteilbasis. Keine
// Zeile heißt alle Wohnungen des Objekts. Dasselbe Muster wie `cost_item_shares`, und aus
// demselben Grund keine JSON-Spalte: Die Einträge sind Fremdschlüssel, und eine gelöschte
// Wohnung fällt über `ON DELETE CASCADE` heraus.
export const costItemParticipants = sqliteTable(
  'cost_item_participants',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.costItemId, t.unitId] })],
)

// Einzelbeträge je Mietverhältnis (#94), etwa aus der Abrechnung eines Messdienstes. Ein
// gelöschtes Mietverhältnis nimmt seinen Betrag mit; der Rest fällt dem Vermieter zu, wie bei
// jedem verschwundenen Verteilziel.
export const costItemAmounts = sqliteTable(
  'cost_item_amounts',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    // Umsatzsteuer (#316, S1-6d, Spezifikation 6.5): die im Betrag enthaltene Steuer laut Abrechnung des Messdienstes je
    // Nutzer; NULL heißt nicht angegeben (dann gilt die Steuer der Position, verteilt nach den Beträgen).
    vatCents: integer('vat_cents'),
  },
  (t) => [
    primaryKey({ columns: [t.costItemId, t.tenancyId] }),
    // Ein negativer Einzelbetrag machte den Anteil des Vermieters größer als die Rechnung.
    notNegative('cost_item_amounts_not_negative', 'amount_cents'),
    check('cost_item_amounts_vat_valid', sql.raw('"vat_cents" IS NULL OR "vat_cents" BETWEEN 0 AND "amount_cents"')),
  ],
)

// Die Umlagevereinbarung je Mietverhältnis (#258): `in_contract` 0 heißt, der Mietvertrag legt die
// Position nicht um (`notAgreedTenancyIds`), 1, der Vertrag nennt sie ausdrücklich (`namedTenancyIds`).
// Eine Zeile je Paar, deshalb kann keine Kennung in beiden Listen stehen. Ein gelöschtes
// Mietverhältnis nimmt seine Zeile mit, wie bei den Einzelbeträgen.
export const costItemContract = sqliteTable(
  'cost_item_contract',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    inContract: integer('in_contract', { mode: 'boolean' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.costItemId, t.tenancyId] })],
)

// Vom Mieter als Hauswart erledigt (#830, Durchsicht M2): eine Zeile je markierter Position. Nur sie befreit einen Mieter
// mit passender Hauswarttätigkeit; eine eigene Tabelle statt einer Spalte an `cost_items` (keine neue Spalte an einer
// bestehenden Tabelle mit Bedingungen).
export const costItemCaretaker = sqliteTable('cost_item_caretaker', {
  costItemId: text('cost_item_id')
    .primaryKey()
    .references(() => costItems.id, { onDelete: 'cascade' }),
})

// Kleinreparaturklausel des Mietverhältnisses (#982, Schritt 0146, Entwurf
// docs/superpowers/specs/2026-12-18-kleinreparatur-design.md): Grenzen, wie sie im Vertrag stehen. Eine Zeile je
// Mietverhältnis mit Klausel, ohne Zeile keine. Eine eigene Tabelle statt Spalten an `tenancies`, damit die Bedingungen
// ohne Neubau von `tenancies` stehen. Die Jahresgrenze darf fehlen (Klausel unwirksam, gespeichert wird sie trotzdem).
export const tenancySmallRepair = sqliteTable(
  'tenancy_small_repair',
  {
    tenancyId: text('tenancy_id')
      .primaryKey()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    perRepairCents: integer('per_repair_cents').notNull(),
    yearCents: integer('year_cents'),
    // Anteil der Jahresmiete in Zehntelprozent (80 = 8 %).
    yearPercentTenths: integer('year_percent_tenths'),
    yearBasis: text('year_basis', { enum: SMALL_REPAIR_YEAR_BASES }),
  },
  () => [
    check('tenancy_small_repair_per_repair_valid', sql.raw(`"per_repair_cents" BETWEEN 1 AND ${SMALL_REPAIR_MAX_CENTS}`)),
    check('tenancy_small_repair_year_valid', sql.raw(`"year_cents" IS NULL OR "year_cents" BETWEEN 1 AND ${SMALL_REPAIR_MAX_CENTS}`)),
    check('tenancy_small_repair_percent_valid', sql.raw(`"year_percent_tenths" IS NULL OR "year_percent_tenths" BETWEEN 1 AND ${SMALL_REPAIR_MAX_PERCENT_TENTHS}`)),
    oneOf('tenancy_small_repair_basis_known', 'year_basis', SMALL_REPAIR_YEAR_BASES),
    check('tenancy_small_repair_basis_valid', sql.raw('"year_basis" IS NULL OR "year_percent_tenths" IS NOT NULL')),
  ],
)

// Eine Reparatur, die dem Mieter im Rahmen seiner Kleinreparaturklausel zugeordnet ist (#982, Schritt 0146): eine Zeile
// je Position, CASCADE mit Position und Mietverhältnis. Was der Mieter trägt, rechnet shared/smallRepair.ts aus Klausel,
// Betrag der Position und den übrigen Reparaturen des Jahres. `repaired_on` bestimmt das Jahr der Jahresgrenze. Was der
// Mieter gezahlt hat, steht seit #1035 nicht hier, sondern als Zahlung der Art `tenantClaim` (siehe unten); die Steuer
// nimmt die gezahlten Beträge, nicht den gerechneten Anteil (Durchsicht M1).
export const costItemSmallRepair = sqliteTable(
  'cost_item_small_repair',
  {
    costItemId: text('cost_item_id')
      .primaryKey()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    repairedOn: text('repaired_on').notNull(),
    // Tag und Betrag der Zahlung des Mieters (`paid_on`, `paid_cents`) standen hier bis Schritt 0156 (#1035): 0156 legt
    // aus ihnen je bezahlter Zuordnung eine Zahlung der Art `tenantClaim` mit `designated_claim = 'kleinreparatur:<Position>'`
    // an, 0157 baut die Tabelle ohne die beiden Spalten neu.
  },
  (t) => [
    index('cost_item_small_repair_tenancy_idx').on(t.tenancyId),
    check('cost_item_small_repair_repaired_on_valid', sql.raw(`"repaired_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// Schlüssel nach Anzahl der Geräte (#801, Schritt 0121, Entwurf 7): die Art der Geräte, nach der eine Position mit
// `key = 'devices'` verteilt. Eigene Tabelle statt einer Spalte an `cost_items` wie `cost_item_caretaker` (keine neue Spalte
// an einer bestehenden Tabelle mit Bedingungen); ohne CHECK auf die Art wie `equipment.kind` (Entwurf E2), geprüft im
// Repository (`DEVICE_KEY_KINDS`). Genau bei `key = 'devices'` eine Zeile.
export const costItemDevice = sqliteTable('cost_item_device', {
  costItemId: text('cost_item_id')
    .primaryKey()
    .references(() => costItems.id, { onDelete: 'cascade' }),
  deviceKind: text('device_kind').notNull(),
})

// Vorwegabzug für Gewerbeeinheiten (#1015, Schritt 0147, shared/commercialShare.ts): eine Zeile je Position mit
// Vorwegabzug, CASCADE mit ihr. `mode` 'amount' mit `amount_cents` (Vorzeichen der Position) oder 'percent' mit
// `basis_points` (Hundertstel Prozent, 1 bis 10.000); genau eines der beiden Felder ist gesetzt. Ob Schlüssel und
// Kostenart passen und der Betrag nicht über der Rechnung liegt, prüft das Repository (`commercialShareProblem`).
export const costItemCommercialShare = sqliteTable(
  'cost_item_commercial_share',
  {
    costItemId: text('cost_item_id')
      .primaryKey()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    mode: text('mode', { enum: ['amount', 'percent'] }).notNull(),
    amountCents: integer('amount_cents'),
    basisPoints: integer('basis_points'),
  },
  (t) => [
    check('cost_item_commercial_share_mode_known', sql`${t.mode} IN ('amount', 'percent')`),
    check(
      'cost_item_commercial_share_complete',
      sql`(${t.mode} = 'amount' AND ${t.amountCents} IS NOT NULL AND ${t.amountCents} <> 0 AND ${t.basisPoints} IS NULL) OR (${t.mode} = 'percent' AND ${t.basisPoints} BETWEEN 1 AND 10000 AND ${t.amountCents} IS NULL)`,
    ),
  ],
)

// Mietverhältnisse, deren Vertrag die Verteilung einer Position nach Geräten vorsieht (#801, Entwurf 7.3, E6). Ohne Zeile
// warnt die Abrechnung mit dem Betrag, den der Mieter nach Fläche kürzen könnte; verteilt wird trotzdem.
export const costItemKeyAgreed = sqliteTable(
  'cost_item_key_agreed',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.costItemId, t.tenancyId] })],
)

// Bezugszähler und verteilter Rest einer Position nach Verbrauch (#98, Entwurf 2026-11-04-virtuelle-zaehler-design.md):
// eine Zeile je Position, mit Untertabellen für die Empfänger, die Zähler dahinter und die Zwischenzähler. `behind_all`
// heißt `behindMeterIds: null` (alle Zähler von Einheiten, nur beim Hauptzähler), `unit_ids_all` heißt `unitIds: null`
// (die Verteilbasis der Position); beide Male stehen keine Zeilen in der Untertabelle. Zähler sind `RESTRICT`: Ein Zähler,
// auf den eine Position verweist, wird nicht gelöscht, das prüft das Repository mit einem Satz vorher. Ein Verweis über
// die Grenze eines Objekts prüft `crossPropertyViolations`.
export const costItemMeterRest = sqliteTable(
  'cost_item_meter_rest',
  {
    costItemId: text('cost_item_id')
      .primaryKey()
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    // null: der Hauptzähler der Sparte.
    referenceMeterId: text('reference_meter_id').references(() => meters.id, { onDelete: 'restrict' }),
    key: text('key', { enum: REST_KEYS }).notNull(),
    unitIdsAll: integer('unit_ids_all', { mode: 'boolean' }).notNull(),
    behindAll: integer('behind_all', { mode: 'boolean' }).notNull(),
  },
  () => [
    oneOf('cost_item_meter_rest_key_known', 'key', REST_KEYS),
    // `behindMeterIds: null` gibt es nur beim Hauptzähler.
    check('cost_item_meter_rest_behind_all_valid', sql.raw('"reference_meter_id" IS NULL OR "behind_all" = 0')),
  ],
)

// Die Empfänger des Rests (`unitIds`); eine gelöschte Wohnung nimmt ihre Zeile mit.
export const costItemMeterRestUnits = sqliteTable(
  'cost_item_meter_rest_units',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.costItemId, t.unitId] })],
)

// Die Zähler von Einheiten hinter dem Bezugszähler (`behindMeterIds`).
export const costItemMeterRestBehind = sqliteTable(
  'cost_item_meter_rest_behind',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    meterId: text('meter_id')
      .notNull()
      .references(() => meters.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.costItemId, t.meterId] })],
)

// Die Zwischenzähler ohne Wohnung (`subMeters`) mit ihrem Ziel. `target_kind` `group` trägt Schlüssel und Wohnungen
// (JSON-Liste von Kennungen, wie die Wohnungen der Gruppe als Ganzes gelesen werden); die anderen Ziele tragen keins von beiden.
export const costItemMeterRestSubs = sqliteTable(
  'cost_item_meter_rest_subs',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    meterId: text('meter_id')
      .notNull()
      .references(() => meters.id, { onDelete: 'restrict' }),
    targetKind: text('target_kind', { enum: REST_TARGET_KINDS }).notNull(),
    targetKey: text('target_key', { enum: REST_GROUP_KEYS }),
    targetUnitIds: text('target_unit_ids'),
  },
  (t) => [
    primaryKey({ columns: [t.costItemId, t.meterId] }),
    oneOf('cost_item_meter_rest_subs_kind_known', 'target_kind', REST_TARGET_KINDS),
    oneOf('cost_item_meter_rest_subs_key_known', 'target_key', REST_GROUP_KEYS),
    check('cost_item_meter_rest_subs_group_valid', sql.raw(`("target_kind" = 'group') = ("target_key" IS NOT NULL AND "target_unit_ids" IS NOT NULL)`)),
  ],
)

// Beträge selbstgenutzter Wohnungen (#104), etwa aus derselben Abrechnung des Messdienstes. Sie
// sind der Eigenanteil des Vermieters. Eine gelöschte Wohnung nimmt ihren Betrag mit, wie bei den
// Einzelbeträgen der Mietverhältnisse.
export const costItemSelfAmounts = sqliteTable(
  'cost_item_self_amounts',
  {
    costItemId: text('cost_item_id')
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.costItemId, t.unitId] }),
    notNegative('cost_item_self_amounts_not_negative', 'amount_cents'),
  ],
)

// Zählertypen, für die eine Einheit keinen Anschluss hat (#117), etwa eine Garage ohne Wasser.
// Eine Liste und keine Spalten je Typ, damit die Tabelle der Wohnungen unberührt bleibt; ein neuer
// Zählertyp braucht wegen der Prüfbedingung hier wie bei den Zählern einen Neubau dieser Tabelle.
// Eine gelöschte Wohnung nimmt ihre Einträge mit. Die Angabe gilt nicht je Jahr: Wer sie ändert,
// ändert auch die noch offenen früheren Jahre, wie bei der Nutzungsart.
export const unitNoConnection = sqliteTable(
  'unit_no_connection',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    meterType: text('meter_type', { enum: METER_TYPES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.meterType] }),
    oneOf('unit_no_connection_meter_type_known', 'meter_type', METER_TYPES),
  ],
)

// Merkmale der Einheit (#1156, shared/unitFeatures.ts), etwa „Balkon“: je Begriff eine Zeile, in der Schreibweise der ersten
// Verwendung über alle Objekte (db/unitFeatures.ts). Kein eigenes Verzeichnis der Begriffe: Ein unbenutzter wäre sonst
// aufzuräumen. Keine Rechnung liest sie.
export const unitFeatures = sqliteTable(
  'unit_features',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    feature: text('feature').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.feature] }),
    check('unit_features_feature_valid', sql.raw(`trim("feature") <> ''`)),
  ],
)

// Ortsübliche Warmmiete einer Wohnung für die Steuer (§ 21 Abs. 2 EStG, #257), als Staffel ab einem Monat
// ('YYYY-MM'). An der Wohnung und nicht am Mietverhältnis: Sie hängt an Wohnung und Zeit, nicht am Mieter. Fällt mit
// der Wohnung weg. Ein Wert unter oder gleich 0 wäre kein Vergleichswert (die Quote teilte durch ihn).
export const unitLocalRents = sqliteTable(
  'unit_local_rents',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
    source: text('source').notNull(),
    sourceDate: text('source_date').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.from] }),
    periodKeyCheck('unit_local_rents_from_valid', 'from'),
    check('unit_local_rents_monthly_positive', sql.raw('"monthly_cents" > 0')),
    check('unit_local_rents_source_valid', sql.raw(`length(trim("source")) > 0`)),
    check('unit_local_rents_source_date_valid', sql.raw(`"source_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// Leerstandsmiete einer Einheit (#1199), Kaltmiete als Staffel ab einem Monat ('YYYY-MM'): nur für die Schätzung im Bericht
// „Leerstand und Mietausfall“ (server/src/vacancy.ts). Fällt mit der Einheit weg.
export const unitVacancyRents = sqliteTable(
  'unit_vacancy_rents',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.from] }),
    periodKeyCheck('unit_vacancy_rents_from_valid', 'from'),
    check('unit_vacancy_rents_monthly_positive', sql.raw('"monthly_cents" > 0')),
  ],
)

// Schlüssel je Einheit und je Objekt (#1198, shared/lockKeys.ts): Art und Anzahl, eine Merkhilfe ohne Einfluss auf Zahlen.
export const unitLockKeys = sqliteTable(
  'unit_lock_keys',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    count: integer('count').notNull(),
    // Reihenfolge der Eingabe
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.unitId, t.kind] }),
    check('unit_lock_keys_kind_valid', sql.raw(`trim("kind") <> ''`)),
    check('unit_lock_keys_count_positive', sql.raw('"count" > 0')),
  ],
)

export const propertyLockKeys = sqliteTable(
  'property_lock_keys',
  {
    propertyId: text('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    count: integer('count').notNull(),
    // Reihenfolge der Eingabe
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.kind] }),
    check('property_lock_keys_kind_valid', sql.raw(`trim("kind") <> ''`)),
    check('property_lock_keys_count_positive', sql.raw('"count" > 0')),
  ],
)

// Nutzungswechsel einer Einheit (#259): ab `from` ('JJJJ-MM-TT') gilt `usage`. Die erste Stufe der Staffel
// ist die Angabe an der Wohnung (`participates`/`self_used`), wie `period_start_month` mit `period_changes`;
// ohne Zeile ist der Bestand also unverändert, und es braucht keine Datenanweisung. Gelesen wird nur über
// shared/unitUsage.ts. Eine gelöschte Wohnung nimmt ihre Wechsel mit.
export const unitUsageChanges = sqliteTable(
  'unit_usage_changes',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    usage: text('usage', { enum: UNIT_USAGES }).notNull(),
  },
  (t) => [
    // Zwei Wechsel am selben Tag: Welcher gilt, entschiede sonst der Zufall.
    primaryKey({ columns: [t.unitId, t.from] }),
    oneOf('unit_usage_changes_usage_known', 'usage', UNIT_USAGES),
    check('unit_usage_changes_from_valid', sql.raw(`"from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// Umbau einer Einheit (#316, #697): ab `from` ('JJJJ-MM-TT') gilt die Art `kind`. Die erste Stufe ist `units.kind`, wie
// bei den Nutzungswechseln; ohne Zeile bleibt die Art, was sie war. Gelesen wird nur über shared/unitKind.ts. Eine gelöschte
// Einheit nimmt ihre Wechsel mit.
export const unitKindChanges = sqliteTable(
  'unit_kind_changes',
  {
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    kind: text('kind', { enum: UNIT_KINDS }).notNull(),
  },
  (t) => [
    // Zwei Wechsel am selben Tag: Welcher gilt, entschiede sonst der Zufall.
    primaryKey({ columns: [t.unitId, t.from] }),
    oneOf('unit_kind_changes_kind_known', 'kind', UNIT_KINDS),
    check('unit_kind_changes_from_valid', sql.raw(`"from" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// ---------- Zähler und Ablesungen ----------

export const meters = sqliteTable(
  'meters',
  {
    id: text('id').primaryKey().notNull(),
    // Eigens und nicht über die Wohnung: Ein Hauptzähler hat keine.
    propertyId: propertyRef(),
    name: text('name').notNull(),
    // null heißt Hauptzähler für das ganze Haus. Deshalb ohne `notNull`, aber mit
    // Fremdschlüssel: Zeigt er auf eine Wohnung, muss es sie geben. Beim Löschen der Wohnung
    // fällt der Zähler mit, wie heute in index.ts.
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    type: text('type', { enum: METER_TYPES }).notNull(),
    meterNumber: text('meter_number'),
    unit: text('unit').notNull(),
    // Zähler der Heizanlage selbst (Heizung PR 4): ohne Wohnung, mit Rolle. `RESTRICT`: Ohne Anlage
    // wäre er ein Hauptzähler des Hauses und verteilte Verbrauch um (#116).
    heatingPlantId: text('heating_plant_id').references(() => heatingPlants.id, { onDelete: 'restrict' }),
    heatingRole: text('heating_role', { enum: HEATING_ROLES }),
    // Fernablesbar und eingebaut am (§ 5 Abs. 2, 3 HeizkostenV); null heißt unbekannt.
    remoteReadable: integer('remote_readable', { mode: 'boolean' }),
    installedOn: text('installed_on'),
    // Skala und Bewertungsfaktor eines Heizkostenverteilers (Heizung PR 12); nur bei `hkv`.
    hcaScale: text('hca_scale', { enum: HCA_SCALES }),
    ratingFactor: real('rating_factor'),
    // Geeicht bis Ende dieses Jahres (Heizung PR 21, #98, Entwurf 3.12); null heißt nicht eingetragen.
    calibratedUntil: integer('calibrated_until'),
    // Was ein Zähler ohne Wohnung misst (#98): gespeichert wird nur `common` (ein Zähler, der einen Teil des Hauses
    // misst); null ist der Hauptzähler des Objekts, das bisherige Verhalten.
    scope: text('scope', { enum: METER_SCOPES }),
    // Marktlokation (#1263), nur beim Strom (`mergeMeter`). Ohne Bedingung: Eine unstimmige Nummer ist nur ein Hinweis.
    marketLocation: text('market_location'),
    // Zwei Tarife (#1023): nur `1` oder `NULL` (ein Tarif)
    twoTariffs: integer('two_tariffs', { mode: 'boolean' }),
  },
  () => [
    oneOf('meters_scope_known', 'scope', METER_SCOPES),
    // Nur ein Zähler ohne Wohnung und ohne Heizanlage kann einen Teil des Hauses messen.
    check('meters_scope_valid', sql.raw(`"scope" IS NULL OR ("unit_id" IS NULL AND "heating_plant_id" IS NULL)`)),
    // Der Zählertyp verbindet Zähler und Kostenposition (`cost_items.meter_type`). Ein
    // unbekannter Wert fände keine Zähler und ergäbe eine Position ohne Verteilbasis.
    oneOf('meters_type_known', 'type', METER_TYPES),
    oneOf('meters_heating_role_known', 'heating_role', HEATING_ROLES),
    // Ein Zähler der Anlage hat eine Rolle, und nur er (Heizung PR 4).
    check('meters_heating_role_plant_valid', sql.raw('("heating_plant_id" IS NULL) = ("heating_role" IS NULL)')),
    // Ein Zähler der Anlage hängt an keiner Wohnung; die Zähler der Wohnungen gehören zu ihr über
    // die angeschlossenen Wohnungen.
    check('meters_heating_plant_unit_valid', sql.raw('"heating_plant_id" IS NULL OR "unit_id" IS NULL')),
    // Skala und Faktor gibt es nur am Heizkostenverteiler, der Faktor ist über 0 (Heizung PR 12).
    oneOf('meters_hca_scale_known', 'hca_scale', HCA_SCALES),
    check('meters_rating_factor_positive', sql.raw('"rating_factor" > 0')),
    check('meters_hca_fields_valid', sql.raw(`"type" = 'hkv' OR ("rating_factor" IS NULL AND "hca_scale" IS NULL)`)),
    // Eichjahr (Heizung PR 21): eine ganze, vierstellige Jahreszahl, wie der Schlüssel der Jahreskorrektur, und
    // nie an einem Heizkostenverteiler (nicht eichpflichtig, Entwurf 3.12). `typeof`, weil eine Spalte mit
    // INTEGER-Affinität eine Kommazahl als REAL behält und `BETWEEN` sie durchließe.
    check('meters_calibrated_until_valid', sql.raw(`"calibrated_until" IS NULL OR (typeof("calibrated_until") = 'integer' AND "calibrated_until" BETWEEN 1000 AND 9999)`)),
    check('meters_calibrated_until_hca_valid', sql.raw(`"calibrated_until" IS NULL OR "type" <> 'hkv'`)),
  ],
)

export const readings = sqliteTable(
  'readings',
  {
    id: text('id').primaryKey().notNull(),
    meterId: text('meter_id')
      .notNull()
      .references(() => meters.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    value: real('value').notNull(),
    // Zählerwechsel: `value` ist dann der Startstand des neuen Geräts.
    replacement: integer('replacement', { mode: 'boolean' }),
    oldEndValue: real('old_end_value'),
    note: text('note'),
    // Grenze einer Ablesung aus dem Mieterwechsel (Heizung PR 10): letzter Tag des bisherigen Nutzers.
    interimFor: text('interim_for'),
    // Geschätzte Ablesung (#98): nur `1` oder `NULL` (abgelesen), die Begründung nur und immer bei einer Schätzung.
    estimated: integer('estimated', { mode: 'boolean' }),
    estimateReason: text('estimate_reason'),
    // Zwei Tarife (#1023): der Teil NT der Summe in `value` und `old_end_value`. Die Regeln prüft das Repository
    // (shared/tariffs.ts), denn sie hängen am Zähler und an den übrigen Ablesungen.
    lowValue: real('low_value'),
    oldEndLowValue: real('old_end_low_value'),
  },
  (t) => [
    // Ein Zählerstand ist eine ablesbare Menge und läuft nicht unter null. Der negative
    // *Verbrauch*, vor dem calc.ts warnt, entsteht aus zwei Ständen und ist etwas anderes.
    notNegative('readings_value_not_negative', 'value'),
    notNegative('readings_old_end_value_not_negative', 'old_end_value'),
    // #98: Eine Schätzung hat eine Begründung, eine Ablesung keine. Der Satz dazu kommt vorher aus dem Repository.
    // Verglichen mit IS (Durchsicht M1): Ein CHECK, der NULL ergibt, gilt in SQLite als erfüllt.
    check('readings_estimated_valid', sql.raw(`"estimated" IS NULL OR "estimated" IS 1`)),
    check('readings_estimate_reason_valid', sql.raw(`("estimated" IS NULL AND "estimate_reason" IS NULL) OR ("estimated" IS 1 AND "estimate_reason" IS NOT NULL AND trim("estimate_reason") <> '')`)),
  ],
)

// ---------- Zahlungen ----------

export const payments = sqliteTable('payments', {
  id: text('id').primaryKey().notNull(),
  // Heute räumt index.ts die Zahlungen beim Löschen eines Mietverhältnisses weg, und beim
  // Löschen einer Wohnung über den Umweg der zugehörigen Mietverhältnisse. Beides erledigt
  // dieser eine Fremdschlüssel, der zweite Fall über die Kette von der Wohnung zum Mietverhältnis.
  tenancyId: text('tenancy_id')
    .notNull()
    .references(() => tenancies.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  // Ohne Prüfbedingung: Eine Rücklastschrift ist ein echter Vorgang und stünde hier als
  // negativer Eingang. Nichts im Fachcode schließt das aus, also verbietet es die Datenbank
  // auch nicht.
  amountCents: integer('amount_cents').notNull(),
  note: text('note'),
  // Die Art der Zahlung (#280): `rent` ist Miete, die das Mietkonto auf die Monate verteilt,
  // `settlement` eine Nachzahlung oder ein Guthaben aus der Abrechnung (Guthaben negativ), die es
  // gesondert führt. Die Vorgabe `rent` gibt jeder vorhandenen Zahlung die Art, die sie bisher
  // stillschweigend hatte, und keine Zahl ändert sich. Auch der eingefrorene Eingang schreibt ohne
  // die Spalte (Stand 0000) und bekommt sie so.
  kind: text('kind', { enum: PAYMENT_KINDS }).notNull().default('rent'),
  // Der Monat laut Verwendungszweck (#281, § 366 Abs. 1 BGB), 'JJJJ-MM'; NULL heißt keine Bestimmung, und die Tilgung
  // folgt § 366 Abs. 2 BGB. Jeder vorhandene Bestand bekommt NULL, also das bisherige Verhalten.
  designatedMonth: text('designated_month'),
  // Für welche Abrechnung eine Zahlung der Art „Abrechnung“ bestimmt ist (#763, § 366 Abs. 1 BGB): der Schlüssel des
  // Postens ohne Mietverhältnis, `objekt:<Objekt>|<Zeitraum>` oder `anlage:<Anlage>|<Heizperiode>`
  // (server/src/settlementClaims.ts). NULL heißt keine Bestimmung, die Tilgung folgt § 366 Abs. 2 BGB; jeder vorhandene
  // Bestand bekommt NULL, also das bisherige Verhalten. Kein Fremdschlüssel: Der Posten ist ein Abschluss, der wieder
  // geöffnet werden kann; dann gilt die Zahlung als unbestimmt.
  designatedSettlement: text('designated_settlement'),
  // #1013: Nur an der gebundenen Buchung einer Aufrechnung im Anschreiben (`letter_offset_payments`): Sie tilgt im Monat
  // laut `designated_month` nur die Grundmiete. NULL heißt wie bisher. Ohne Bedingung (spart den Neubau der Tabelle);
  // geschrieben nur von server/src/db/letterOffsets.ts.
  designatedComponent: text('designated_component', { enum: ['baseRent'] }),
  // #1035, #900 (Schritt 0155): für welche sonstige Forderung eine Zahlung der Art `tenantClaim` bestimmt ist,
  // `kleinreparatur:<Kostenposition>` oder `forderung:<Forderung>` (server/src/tenantClaims.ts). Kein Fremdschlüssel wie bei
  // `designated_settlement`: Verschwindet das Ziel, bleibt die Zahlung gebucht und gilt als nicht zugeordnet.
  designatedClaim: text('designated_claim'),
}, () => [
  oneOf('payments_kind_known', 'kind', PAYMENT_KINDS),
  // NULL GLOB … ist NULL und damit kein Verstoß: ohne Bestimmung erlaubt.
  periodKeyCheck('payments_designated_month_valid', 'designated_month'),
  // #763, eigener Schritt nach der Spalte: nur an einer Zahlung der Art „Abrechnung“ und nur in der Form des Schlüssels.
  check('payments_designated_settlement_valid', sql.raw(`"designated_settlement" IS NULL OR ("kind" = 'settlement' AND ("designated_settlement" GLOB 'objekt:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]' OR "designated_settlement" GLOB 'anlage:?*|[0-9][0-9][0-9][0-9]-[0-9][0-9]'))`)),
  // #1035, #900 (Schritt 0156, Neubau getrennt von der Spalte in 0155): nur an der Art `tenantClaim` und nur in der Form des
  // Schlüssels. Pflicht an `tenantClaim` ist sie nur im Repository (`guardClaimDesignation`), denn ein verschwundenes Ziel
  // lässt sie stehen.
  check('payments_designated_claim_valid', sql.raw(`"designated_claim" IS NULL OR ("kind" = 'tenantClaim' AND ("designated_claim" GLOB 'kleinreparatur:?*' OR "designated_claim" GLOB 'forderung:?*'))`)),
  // Eine Zahlung auf eine sonstige Forderung gilt keinem Monat und keinem Bestandteil der Miete (Durchsicht des Entwurfs S9).
  check('payments_claim_fields_valid', sql.raw(`"kind" <> 'tenantClaim' OR ("designated_month" IS NULL AND "designated_component" IS NULL)`)),
])

// ---------- Kautionsbuchungen (#228) ----------
// Was mit der Sicherheit eines Mietverhältnisses geschehen ist: eingegangen, Ertrag, verrechnet, ausgezahlt. Eine
// eigene Tabelle und keine Art in `payments`: Die Kaution ist keine Einnahme, und jeder Leser von `payments`
// (Mietkonto, Steuer) müsste sie sonst herausfiltern. Der Stand wird nie gespeichert, sondern aus den Buchungen
// gerechnet (shared/deposit.ts); dass er an keinem Tag unter 0 fällt, prüft db/deposits.ts vor dem Schreiben, denn
// eine Bedingung über mehrere Zeilen kann die Tabelle nicht halten.
export const depositEntries = sqliteTable('deposit_entries', {
  id: text('id').primaryKey().notNull(),
  tenancyId: text('tenancy_id')
    .notNull()
    .references(() => tenancies.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  kind: text('kind', { enum: DEPOSIT_ENTRY_KINDS }).notNull(),
  // Immer größer 0: Die Richtung ergibt die Art, nie das Vorzeichen.
  amountCents: integer('amount_cents').notNull(),
  // Womit verrechnet wurde, genau bei `applied`.
  purpose: text('purpose', { enum: DEPOSIT_PURPOSES }),
  // Die Zahlung, die eine Verrechnung mit Miete oder Abrechnung erzeugt hat (Teil 2), oder mit einer Forderung (#900,
  // Art `tenantClaim`). Fällt die Zahlung weg, fällt die Buchung mit ihr: Sonst wäre die Kaution verrechnet, ohne dass das Mietkonto den Betrag bekommen hätte.
  paymentId: text('payment_id').references(() => payments.id, { onDelete: 'cascade' }),
  note: text('note'),
}, (t) => [
  // Gelesen wird je Mietverhältnis (Stand, Aufstellung) und je Zahlung (gebundene Zahlung, `guardPayment`); beides ist
  // auch der Weg der Fremdschlüssel beim Löschen.
  index('deposit_entries_tenancy_idx').on(t.tenancyId),
  index('deposit_entries_payment_idx').on(t.paymentId),
  check('deposit_entries_amount_positive', sql.raw('"amount_cents" > 0')),
  oneOf('deposit_entries_kind_known', 'kind', DEPOSIT_ENTRY_KINDS),
  oneOf('deposit_entries_purpose_known', 'purpose', DEPOSIT_PURPOSES),
  check('deposit_entries_purpose_valid', sql.raw(`("kind" = 'applied') = ("purpose" IS NOT NULL)`)),
  // #900 (Schritt 0159): auch eine Verrechnung mit Schaden oder Sonstigem trägt eine Zahlung, wenn sie einer Forderung gilt.
  check('deposit_entries_payment_valid', sql.raw(`"payment_id" IS NULL OR "kind" = 'applied'`)),
  isoDate('deposit_entries_date_valid', 'date'),
])

// ---------- Sonstige Forderungen gegen den Mieter (#900, Schritt 0158) ----------
// Schaden, verlorener Schlüssel, Mietrückstand aus einem anderen Programm, Sonstiges (`StoredTenantClaim`). Zahlungen
// darauf sind Zahlungen der Art `tenantClaim` mit `designated_claim = 'forderung:<id>'` (kein Fremdschlüssel: eine
// gelöschte Forderung lässt die Zahlung stehen, die dann als „gibt es nicht mehr“ dasteht; gelöscht wird nur ohne
// Zahlungen, db/tenantClaims.ts). Der Schaden ist wahlweise und gehört zum selben Objekt (geprüft vor dem Schreiben und in
// `crossPropertyViolations`); fällt er weg, bleibt die Forderung ohne ihn.
export const STORED_CLAIM_KINDS = exactly<StoredClaimKind>()(['damage', 'key', 'arrears', 'other'] as const)
export const tenantClaims = sqliteTable('tenant_claims', {
  id: text('id').primaryKey().notNull(),
  tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: STORED_CLAIM_KINDS }).notNull(),
  date: text('date').notNull(),
  amountCents: integer('amount_cents').notNull(),
  reason: text('reason').notNull(),
  damageId: text('damage_id').references((): AnySQLiteColumn => damages.id, { onDelete: 'set null' }),
  taxable: integer('taxable', { mode: 'boolean' }).notNull().default(true),
  note: text('note'),
}, (t) => [
  index('tenant_claims_tenancy_idx').on(t.tenancyId),
  index('tenant_claims_damage_idx').on(t.damageId),
  oneOf('tenant_claims_kind_known', 'kind', STORED_CLAIM_KINDS),
  check('tenant_claims_amount_positive', sql.raw('"amount_cents" > 0')),
  check('tenant_claims_reason_complete', sql.raw(`length(trim("reason")) > 0`)),
  check('tenant_claims_taxable_known', sql.raw(`"taxable" IN (0, 1)`)),
  isoDate('tenant_claims_date_valid', 'date'),
])

// Die Nummer einer Forderung (#1250), freiwillig; ohne Zeile hat sie keine. Eigene Tabelle statt einer Spalte an
// `tenant_claims`, weil auch die abgeleitete Kleinreparatur ein Schreiben bekommt (`designation` wie `payments.designated_claim`,
// kein Fremdschlüssel). Eine gelöschte Forderung lässt ihre Zeile stehen, damit ihre Nummer als vergeben gilt. Zwei gleiche
// Nummern sind erlaubt: Sie können aus einem anderen Programm kommen.
export const claimNumbers = sqliteTable('claim_numbers', {
  tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
  designation: text('designation').notNull(),
  number: text('number').notNull(),
}, (t) => [
  primaryKey({ columns: [t.tenancyId, t.designation] }),
  check('claim_numbers_designation_known', sql.raw(`"designation" LIKE 'forderung:_%' OR "designation" LIKE 'kleinreparatur:_%'`)),
  check('claim_numbers_number_valid', sql.raw(`length(trim("number")) BETWEEN 1 AND 40`)),
])

// ---------- Ratenvereinbarung (#988) ----------
// Eine Stundung über die Nachzahlung einer Abrechnung (`settlement`, `designation` ist der Schlüssel des Postens wie
// `payments.designated_settlement`, kein Fremdschlüssel: der Abschluss kann wieder geöffnet werden) oder einen Mietrückstand
// bestimmter Monate (`arrears`, Monate in `installment_plan_months`), seit #1036 (Schritt 0161) eine sonstige Forderung
// (`claim`, Bestimmung wie `payments.designated_claim` in `designation`). Raten in `installment_plan_rates`. Ohne Zeile gilt das
// bisherige Verhalten. Regeln (Summen, Reihenfolge, offen beim Anlegen) prüft db/installments.ts vor dem Schreiben.
export const INSTALLMENT_SUBJECTS = exactly<InstallmentSubject>()(['settlement', 'arrears', 'claim'] as const)
export const installmentPlans = sqliteTable('installment_plans', {
  id: text('id').primaryKey().notNull(),
  tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
  subject: text('subject', { enum: INSTALLMENT_SUBJECTS }).notNull(),
  designation: text('designation'),
  agreedOn: text('agreed_on').notNull(),
  // Tag des Anlegens, vom Server gesetzt (Durchsicht M2); ab ihm zählen Zahlungen.
  createdOn: text('created_on').notNull(),
  totalCents: integer('total_cents').notNull(),
  // Verfallklausel im Ausdruck; nie vorgewählt.
  acceleration: integer('acceleration', { mode: 'boolean' }).notNull().default(false),
  note: text('note'),
}, (t) => [
  index('installment_plans_tenancy_idx').on(t.tenancyId),
  oneOf('installment_plans_subject_known', 'subject', INSTALLMENT_SUBJECTS),
  check('installment_plans_designation_valid', sql.raw(`("subject" IN ('settlement', 'claim')) = ("designation" IS NOT NULL AND length("designation") > 0)`)),
  check('installment_plans_total_positive', sql.raw('"total_cents" > 0')),
  isoDate('installment_plans_agreed_on_valid', 'agreed_on'),
  isoDate('installment_plans_created_on_valid', 'created_on'),
])
export const installmentPlanRates = sqliteTable('installment_plan_rates', {
  planId: text('plan_id').notNull().references(() => installmentPlans.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  dueOn: text('due_on').notNull(),
  cents: integer('cents').notNull(),
}, (t) => [
  primaryKey({ columns: [t.planId, t.position] }),
  check('installment_plan_rates_cents_positive', sql.raw('"cents" > 0')),
  isoDate('installment_plan_rates_due_on_valid', 'due_on'),
])
export const installmentPlanMonths = sqliteTable('installment_plan_months', {
  planId: text('plan_id').notNull().references(() => installmentPlans.id, { onDelete: 'cascade' }),
  month: text('month').notNull(),
  cents: integer('cents').notNull(),
}, (t) => [
  primaryKey({ columns: [t.planId, t.month] }),
  check('installment_plan_months_cents_positive', sql.raw('"cents" > 0')),
  periodKeyCheck('installment_plan_months_month_valid', 'month'),
])

// ---------- Mieterhöhungen (#191) ----------
// Ein Verlangen nach § 558 BGB oder eine Erklärung nach § 557b BGB je Mietverhältnis (Entwurf Datenmodell 5). PR 1 legt die
// Tabelle an, gefüllt wird sie ab PR 3. `basis` ist JSON wie der eingefrorene Abschluss: die Eingaben und die Rechnung, wie
// sie beim Erstellen galten, für Nachdruck und Prüfung, auch wenn eine spätere Version anders rechnet.
export const rentIncreases = sqliteTable('rent_increases', {
  id: text('id').primaryKey().notNull(),
  tenancyId: text('tenancy_id')
    .notNull()
    .references(() => tenancies.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: RENT_INCREASE_KINDS }).notNull(),
  createdOn: text('created_on').notNull(),
  // Zugang beim Mieter; NULL heißt noch nicht versandt.
  receivedOn: text('received_on'),
  // Erster Monat der neuen Miete, 'JJJJ-MM'.
  effectiveFrom: text('effective_from').notNull(),
  fromCents: integer('from_cents').notNull(),
  toCents: integer('to_cents').notNull(),
  basis: text('basis').notNull(),
  status: text('status', { enum: RENT_INCREASE_STATUS }).notNull(),
  // Die Miete, der der Mieter teilweise zugestimmt hat; genau bei `partial`.
  agreedCents: integer('agreed_cents'),
  decidedOn: text('decided_on'),
}, (t) => [
  index('rent_increases_tenancy_idx').on(t.tenancyId),
  oneOf('rent_increases_kind_known', 'kind', RENT_INCREASE_KINDS),
  oneOf('rent_increases_status_known', 'status', RENT_INCREASE_STATUS),
  isoDate('rent_increases_created_on_valid', 'created_on'),
  isoDate('rent_increases_received_on_valid', 'received_on'),
  isoDate('rent_increases_decided_on_valid', 'decided_on'),
  periodKeyCheck('rent_increases_effective_from_valid', 'effective_from'),
  notNegative('rent_increases_from_not_negative', 'from_cents'),
  notNegative('rent_increases_to_not_negative', 'to_cents'),
  check('rent_increases_agreed_valid', sql.raw(`("status" IS 'partial') = ("agreed_cents" IS NOT NULL) AND ("agreed_cents" IS NULL OR "agreed_cents" >= 0)`)),
  check('rent_increases_basis_is_json', sql.raw(`json_valid("basis") AND json_type("basis") = 'object'`)),
])

// Runde einer Mieterhöhung (#1154): Name und Tag. Die Zugehörigkeit steht in einer eigenen Tabelle statt als Spalte an
// `rent_increases`: Eine nachträglich angehängte Spalte verlöre das `ON DELETE`. Wird die Runde aufgelöst, bleiben die Schreiben;
// geht ein Schreiben, geht nur seine Zugehörigkeit. Kein Stand und keine Summe: Beides ergibt sich aus den Schreiben.
export const rentIncreaseRounds = sqliteTable('rent_increase_rounds', {
  id: text('id').primaryKey().notNull(),
  name: text('name').notNull(),
  createdOn: text('created_on').notNull(),
}, () => [
  check('rent_increase_rounds_name_valid', sql.raw(`trim("name") <> ''`)),
  isoDate('rent_increase_rounds_created_on_valid', 'created_on'),
])
export const rentIncreaseRoundLetters = sqliteTable('rent_increase_round_letters', {
  // Schlüssel: ein Schreiben steht in höchstens einer Runde
  increaseId: text('increase_id').primaryKey().notNull().references(() => rentIncreases.id, { onDelete: 'cascade' }),
  roundId: text('round_id').notNull().references(() => rentIncreaseRounds.id, { onDelete: 'cascade' }),
}, (t) => [index('rent_increase_round_letters_round_idx').on(t.roundId)])

// ---------- Kontoauszug (#188) ----------
// Eingelesene Kontoauszüge, getrennt von den Zahlungen: Ein Umsatz wird erst durch eine bestätigte Zuordnung zur
// Zahlung (`bank_transaction_links`). Keine Tabelle hat einen Objektbezug, denn ein Konto empfängt Mieten mehrerer
// Häuser. **Auf einem Mischkonto steht kein privater Umsatz einzeln in einer Tabelle**, nur in der Tagessumme
// (`bank_days`); welcher Umsatz gespeichert wird, entscheidet bank/importPlan.ts.

export const BANK_ACCOUNT_KINDS = ['mixed', 'rental'] as const
export const BANK_SET_ASIDE = ['transfer', 'notRental', 'other'] as const
// #763: wie der Vermieter die Rückfrage beim Einlesen beantwortet hat (Miete oder Kaution; privat wird nicht gespeichert).
export const BANK_ANSWER_AS = ['rent', 'deposit'] as const
export const BANK_FORMATS = ['camt.052', 'camt.053', 'camt.054', 'mt940', 'csv'] as const

// Ein Konto des Vermieters. `mixed` (Voreinstellung) heißt: Privates kann darauf stehen und wird nie einzeln
// gespeichert. `rental` gilt erst nach ausdrücklicher Bestätigung, deren Zeitpunkt hier steht.
export const bankAccounts = sqliteTable('bank_accounts', {
  id: text('id').primaryKey().notNull(),
  iban: text('iban'),
  // Kontokennung ohne IBAN (camt `Othr/Id`, MT940 `BLZ/Konto`).
  otherId: text('other_id'),
  label: text('label').notNull(),
  kind: text('kind', { enum: BANK_ACCOUNT_KINDS }).notNull().default('mixed'),
  rentalConfirmedAt: text('rental_confirmed_at'),
}, (t) => [
  uniqueIndex('bank_accounts_iban_idx').on(t.iban),
  uniqueIndex('bank_accounts_other_id_idx').on(t.otherId),
  oneOf('bank_accounts_kind_known', 'kind', BANK_ACCOUNT_KINDS),
  check('bank_accounts_rental_valid', sql.raw(`"kind" <> 'rental' OR "rental_confirmed_at" IS NOT NULL`)),
  check('bank_accounts_identity_complete', sql.raw(`"iban" IS NOT NULL OR "other_id" IS NOT NULL`)),
])

// Ein übernommener Auszug, nicht eine Datei: Eine Datei kann mehrere Auszüge tragen. Eine Aufschlüsselung (camt.054)
// legt keinen Import an, ihre Posten gehören zum Import der zerlegten Sammelbuchung.
export const bankImports = sqliteTable('bank_imports', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull().references(() => bankAccounts.id, { onDelete: 'cascade' }),
  fileSha256: text('file_sha256').notNull(),
  fileName: text('file_name').notNull(),
  format: text('format', { enum: BANK_FORMATS }).notNull(),
  statementId: text('statement_id'),
  fromDate: text('from_date').notNull(),
  toDate: text('to_date').notNull(),
  openingBalanceCents: integer('opening_balance_cents'),
  closingBalanceCents: integer('closing_balance_cents'),
  importedAt: text('imported_at').notNull(),
  // CSV (#1018) und camt.052 (#1321): Tage aus der Datei, die nicht eingelesen sind; offen, bis eine andere Datei sie bringt (bank/coverage.ts,
  // `openDaysOf`). `pendingOnly`: Dort stand nur Vorgemerktes, die Bank kann es an einem anderen Tag buchen.
  // `foreign` (#1387): Der Tag ist eingelesen, bis auf so viele Buchungen in fremder Währung (`foreignDaysOf`). `rest`: was laut den
  // Salden dieses Auszugs auf alle seine fremden Buchungen zusammen entfällt. `done`: Der Vermieter hat den Hinweis erledigt.
  // `known` (#1403): Der Tag stand in der Datei, war aber schon über einen anderen Import da; nur so fällt auf, dass er mit dessen
  // Rücknahme fehlt (`lostDaysOf`). Importe aus der Zeit davor tragen das nicht. Ein Tag kann mit und ohne `known` dastehen.
  skippedDays: text('skipped_days', { mode: 'json' }).$type<{ day: string; pendingOnly?: true; foreign?: number; rest?: number; done?: true; known?: true }[]>(),
  // Die Fassung der Normierung des Fingerabdrucks (bank/statement.ts, FINGERPRINT_VERSION), mit der die Umsätze
  // dieses Imports gespeichert sind; vor 2 kann ein Tag aus zwei Auszügen stammen (#1324).
  fingerprintVersion: integer('fingerprint_version').notNull(),
}, (t) => [
  uniqueIndex('bank_imports_file_idx').on(t.accountId, t.fileSha256, t.fromDate, t.toDate),
  oneOf('bank_imports_format_known', 'format', BANK_FORMATS),
  isoDate('bank_imports_from_valid', 'from_date'),
  isoDate('bank_imports_to_valid', 'to_date'),
])

// Was ein Import zu einem abgeschlossenen Buchungstag beiträgt: Anzahl der Umsätze und ihre Summen, private eingeschlossen.
// Die Summe eines Tages ist die aller Importe (#1324): Bringt ein zweiter Auszug weitere Umsätze, stehen sie unter ihm, und
// wer einen der beiden zurücknimmt, nimmt genau dessen Umsätze zurück. Nur Tage mit Umsätzen haben eine Zeile.
export const bankDays = sqliteTable('bank_days', {
  accountId: text('account_id').notNull().references(() => bankAccounts.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  importId: text('import_id').notNull().references(() => bankImports.id, { onDelete: 'cascade' }),
  entryCount: integer('entry_count').notNull(),
  creditCents: integer('credit_cents').notNull(),
  debitCents: integer('debit_cents').notNull(),
}, (t) => [
  primaryKey({ columns: [t.accountId, t.date, t.importId] }),
  check('bank_days_entry_count_not_negative', sql.raw('"entry_count" >= 0')),
  check('bank_days_credit_not_negative', sql.raw('"credit_cents" >= 0')),
  check('bank_days_debit_not_negative', sql.raw('"debit_cents" >= 0')),
  isoDate('bank_days_date_valid', 'date'),
])

// Umsätze eines Auszugs, die vielleicht schon dastehen (#1324): gefragt ist, ob es dieselbe Zahlung ist. Ohne `sameAsImportId` ist
// die Frage offen, die Karte „Konten“ nennt den Umsatz. Mit ihr ist sie beantwortet: derselbe wie einer aus diesem Import, beim
// nächsten Einlesen der Datei wird nicht wieder gefragt. **Nimmt der Vermieter jenen Import zurück, ist die Frage wieder offen**
// (SET NULL), sonst fehlte die Zahlung still. `importId`: der Import derselben Datei, wenn sie einen hat.
export const bankOpenLines = sqliteTable('bank_open_lines', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull().references(() => bankAccounts.id, { onDelete: 'cascade' }),
  importId: text('import_id').references(() => bankImports.id, { onDelete: 'cascade' }),
  sameAsImportId: text('same_as_import_id').references(() => bankImports.id, { onDelete: 'set null' }),
  fileSha256: text('file_sha256').notNull(),
  fileName: text('file_name').notNull(),
  // Die Stelle in der Datei, an der die Zeile zuerst steht (bank/importPlan.ts), und wie viele gleiche es sind
  lineKey: text('line_key').notNull(),
  bookingDate: text('booking_date').notNull(),
  // NULL: auf einem Mischkonto ein Umsatz, der nicht zur Vermietung gehört; er steht nirgends einzeln.
  amountCents: integer('amount_cents'),
  lineCount: integer('line_count').notNull(),
}, (t) => [
  index('bank_open_lines_account_date_idx').on(t.accountId, t.bookingDate),
  check('bank_open_lines_line_count_positive', sql.raw('"line_count" > 0')),
  isoDate('bank_open_lines_booking_date_valid', 'booking_date'),
])

// Ein Auszug, den das Einlesen abgelehnt hat (#1409): Anfangssaldo, Umsätze und Endsaldo passten nicht zusammen. Nur Datei und
// Zeitraum, damit das Konto daran erinnert. Er bleibt stehen, bis der Vermieter ihn erledigt; solange Auszüge mit Salden den Zeitraum
// decken, zeigt ihn das Konto nicht (`openPeriod`).
export const bankRefusedStatements = sqliteTable('bank_refused_statements', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull().references(() => bankAccounts.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  innerFile: text('inner_file'), // die Datei im ZIP
  fromDate: text('from_date').notNull(),
  toDate: text('to_date').notNull(),
}, (t) => [
  index('bank_refused_statements_account_idx').on(t.accountId),
  isoDate('bank_refused_statements_from_valid', 'from_date'),
  isoDate('bank_refused_statements_to_valid', 'to_date'),
])

// Ein gespeicherter Umsatz: auf einem Mischkonto nur einer der Vermietung, auf einem Mietkonto jeder.
export const bankTransactions = sqliteTable('bank_transactions', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull().references(() => bankAccounts.id, { onDelete: 'cascade' }),
  importId: text('import_id').notNull().references(() => bankImports.id, { onDelete: 'cascade' }),
  bookingDate: text('booking_date').notNull(),
  valueDate: text('value_date'),
  amountCents: integer('amount_cents').notNull(),
  counterpartyName: text('counterparty_name'),
  counterpartyIban: text('counterparty_iban'),
  ultimatePartyName: text('ultimate_party_name'),
  purpose: text('purpose').notNull(),
  bankReference: text('bank_reference'),
  endToEndId: text('end_to_end_id'),
  reversal: integer('reversal', { mode: 'boolean' }).notNull().default(false),
  fingerprint: text('fingerprint').notNull(),
  batchReference: text('batch_reference'),
  batchPart: integer('batch_part'),
  batchParts: integer('batch_parts'),
  batchTotalCents: integer('batch_total_cents'),
  // NULL: offen oder zugeordnet. Sonst der Grund, warum der Umsatz keiner Zahlung zugeordnet wird.
  setAside: text('set_aside', { enum: BANK_SET_ASIDE }),
  // #763: die Antwort auf die Rückfrage beim Einlesen (Mischkonto, Herkunft unbekannt): Mietverhältnis und Art, damit
  // „Offene Umsätze“ sie als Vorschlag zeigt statt „ohne Vorschlag“. Bewusst ohne Fremdschlüssel: drizzle-kit legt ihn bei
  // ALTER TABLE ohne ON DELETE an, dann hinderte die Antwort das Löschen eines Mietverhältnisses. Ein Mietverhältnis,
  // das es nicht mehr gibt, heißt kein Vorschlag (bank/match.ts). NULL: keine Rückfrage oder vor 0.20 eingelesen.
  answerTenancyId: text('answer_tenancy_id'),
  answerAs: text('answer_as', { enum: BANK_ANSWER_AS }),
}, (t) => [
  index('bank_transactions_account_date_idx').on(t.accountId, t.bookingDate),
  index('bank_transactions_fingerprint_idx').on(t.fingerprint),
  check('bank_transactions_amount_valid', sql.raw('"amount_cents" <> 0')),
  oneOf('bank_transactions_set_aside_known', 'set_aside', BANK_SET_ASIDE),
  // #763, eigener Schritt nach der Spalte (wie 0085/0086): Art nur mit Mietverhältnis.
  oneOf('bank_transactions_answer_as_known', 'answer_as', BANK_ANSWER_AS),
  check('bank_transactions_answer_complete', sql.raw('("answer_as" IS NULL) = ("answer_tenancy_id" IS NULL)')),
  isoDate('bank_transactions_booking_date_valid', 'booking_date'),
  isoDate('bank_transactions_value_date_valid', 'value_date'),
])

// Die Zuordnung eines Umsatzes zu einer Zahlung oder einer Kautionsbuchung. **Der Link trägt keinen Betrag**: Der
// zugeordnete Betrag ist der seines Ziels. Jede Zahlung und jede Kautionsbuchung hängt an höchstens einem Umsatz.
// `created`: Das Ziel entstand aus dem Umsatz (1) oder war schon erfasst und wurde nur verknüpft (0).
export const bankTransactionLinks = sqliteTable('bank_transaction_links', {
  id: text('id').primaryKey().notNull(),
  transactionId: text('transaction_id').notNull().references(() => bankTransactions.id, { onDelete: 'cascade' }),
  paymentId: text('payment_id').references(() => payments.id, { onDelete: 'cascade' }),
  depositEntryId: text('deposit_entry_id').references(() => depositEntries.id, { onDelete: 'cascade' }),
  created: integer('created', { mode: 'boolean' }).notNull(),
}, (t) => [
  index('bank_transaction_links_transaction_idx').on(t.transactionId),
  uniqueIndex('bank_transaction_links_payment_idx').on(t.paymentId),
  uniqueIndex('bank_transaction_links_deposit_idx').on(t.depositEntryId),
  check('bank_transaction_links_target_valid', sql.raw(`("payment_id" IS NULL) <> ("deposit_entry_id" IS NULL)`)),
])

// Weitere Zahler eines Mietverhältnisses neben `tenancies.iban`, etwa das Jobcenter oder ein Elternteil.
export const tenancyPayers = sqliteTable('tenancy_payers', {
  id: text('id').primaryKey().notNull(),
  tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
  iban: text('iban').notNull(),
  name: text('name'),
}, (t) => [
  uniqueIndex('tenancy_payers_tenancy_iban_idx').on(t.tenancyId, t.iban),
  index('tenancy_payers_iban_idx').on(t.iban),
])

// ---------- Abgeschlossene Abrechnungen ----------

export const closedSettlements = sqliteTable(
  'closed_settlements',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    period: text('period').$type<PeriodKey>().notNull(),
    closedAt: text('closed_at').notNull(),
    // Datum des Versands, für die Frist nach §556 Abs. 3 BGB. null = noch nicht versandt.
    sentAt: text('sent_at'),
    // Hier steht bewusst JSON, und das ist kein Rückfall in die alte Ablage. Der eingefrorene
    // Berechnungsstand ist ein **Archivstück**: das Ergebnis von computeSettlement zu dem
    // Zeitpunkt, als die Abrechnung verschickt wurde. Er soll wortgleich erhalten bleiben, auch
    // wenn spätere Versionen anders rechnen oder andere Felder führen. Ihn in Spalten zu
    // zerlegen hieße, ihn an das heutige Ergebnisformat zu binden, denn dann veränderte eine
    // Programmänderung rückwirkend, was dem Mieter zugestellt wurde.
    settlement: text('settlement', { mode: 'json' }).notNull(),
  },
  (t) => [
    // Zugleich Zusicherung und die zweite Abfrage des Schnappschusses: Je Objekt und Zeitraum gibt
    // es höchstens eine abgeschlossene Abrechnung. Vor #92 galt das je Jahr; mit zwei Objekten
    // sperrte das eine sonst das andere.
    uniqueIndex('closed_settlements_property_period_idx').on(t.propertyId, t.period),
    periodKeyCheck('closed_settlements_period_valid', 'period'),
    // Dass der Inhalt überhaupt JSON ist, kann die Datenbank prüfen, und nur das prüft sie hier.
    // Ob die Abrechnung darin fachlich stimmt, weiß sie nicht und soll sie nicht wissen; das ist
    // gerade der Sinn eines Archivstücks. Eine abgeschnittene oder verstümmelte Zeichenkette
    // fällt damit aber sofort auf, statt erst Jahre später beim Öffnen der alten Abrechnung.
    //
    // Diese Bedingung muss jetzt stehen oder nie: SQLite kann eine Prüfbedingung nicht
    // nachträglich hinzufügen, das ginge nur über einen Neubau der ganzen Tabelle. Solange
    // niemand Daten darin hat, kostet sie nichts.
    // Unqualifiziert (`"settlement"` statt `"closed_settlements"."settlement"`): Beim Neubau der
    // Tabelle stünde sonst der Name des Zwischenstands darin, und das SQLite von macOS lehnt den
    // Verweis nach dem Umbenennen ab (migrations.test.ts).
    check('closed_settlements_settlement_is_json', sql.raw('json_valid("settlement")')),
  ],
)

// Frühere Abschlüsse (#56, Teil 2). Wird eine abgeschlossene Abrechnung wiedergeöffnet, wandert
// ihr Stand hierher, statt gelöscht zu werden: Er ist das Dokument, das der Mieter bekommen hat,
// und wird gebraucht, sobald eine Korrektur zu begründen ist, dem Mieter wie dem Finanzamt
// gegenüber. Eine eigene Tabelle und keine Spalte an `closed_settlements`, damit dort alles bleibt,
// wie es ist: je Objekt und Zeitraum höchstens ein gültiger Stand, und jeder, der ihn liest, bekommt
// nur diesen.
export const closedSettlementHistory = sqliteTable(
  'closed_settlement_history',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    period: text('period').$type<PeriodKey>().notNull(),
    closedAt: text('closed_at').notNull(),
    sentAt: text('sent_at'),
    // Wann wiedergeöffnet wurde, als Zeitstempel wie `closed_at`.
    reopenedAt: text('reopened_at').notNull(),
    settlement: text('settlement', { mode: 'json' }).notNull(),
  },
  (t) => [
    index('closed_settlement_history_property_period_idx').on(t.propertyId, t.period),
    periodKeyCheck('closed_settlement_history_period_valid', 'period'),
    // Unqualifiziert, aus demselben Grund wie oben.
    check('closed_settlement_history_settlement_is_json', sql.raw('json_valid("settlement")')),
  ],
)

// Worauf sich eine Angabe zu einer hinausgegangenen Abrechnung bezieht (#699, #1016): genau ein Abschluss, der geltende oder
// ein früherer, des Objekts oder einer Heizanlage. Beim Wiederöffnen rückt die Zeile auf den Verlauf (`moveClosingRows` in
// settlementDispatches.ts) und bleibt bei der Fassung, die der Mieter bekommen hat. `tenancy_id` ohne Fremdschlüssel wie in den
// eingefrorenen Ständen: Wer ein Mietverhältnis löscht, darf nicht still „noch nicht versendet“ zu „versendet“ machen.
const closingRef = () => ({
  closedId: text('closed_id').references(() => closedSettlements.id, { onDelete: 'cascade' }),
  historyId: text('history_id').references(() => closedSettlementHistory.id, { onDelete: 'cascade' }),
  heatingClosedId: text('heating_closed_id').references(() => closedHeatingSettlements.id, { onDelete: 'cascade' }),
  heatingHistoryId: text('heating_history_id').references(() => closedHeatingSettlementHistory.id, { onDelete: 'cascade' }),
  tenancyId: text('tenancy_id').notNull(),
})
const closingCheck = (name: string) =>
  check(name, sql.raw('("closed_id" IS NOT NULL) + ("history_id" IS NOT NULL) + ("heating_closed_id" IS NOT NULL) + ("heating_history_id" IS NOT NULL) = 1'))

// Versand je Mieter (#699), nur wo er vom gemeinsamen Datum abweicht (`own_date`: eigenes Datum, NULL heißt „noch nicht
// versendet“) oder die Zustellung notiert ist. Ohne Zeile gilt `sent_at` des Abschlusses.
export const settlementDispatches = sqliteTable(
  'settlement_dispatches',
  {
    id: text('id').primaryKey().notNull(),
    ...closingRef(),
    ownDate: integer('own_date', { mode: 'boolean' }).notNull(),
    sentAt: text('sent_at'),
    delivery: text('delivery'),
  },
  (t) => [
    uniqueIndex('settlement_dispatches_closed_idx').on(t.closedId, t.tenancyId),
    uniqueIndex('settlement_dispatches_history_idx').on(t.historyId, t.tenancyId),
    uniqueIndex('settlement_dispatches_heating_closed_idx').on(t.heatingClosedId, t.tenancyId),
    uniqueIndex('settlement_dispatches_heating_history_idx').on(t.heatingHistoryId, t.tenancyId),
    closingCheck('settlement_dispatches_closing_valid'),
    dayCheck('settlement_dispatches_sent_at_valid', 'sent_at'),
    check('settlement_dispatches_own_date_valid', sql.raw('"own_date" = 1 OR ("sent_at" IS NULL AND "delivery" IS NOT NULL)')),
  ],
)

// Nachberechnungen zu einer Abrechnung unter Vorbehalt (#1021), eingefroren wie sie: Das Ergebnis bleibt, was der Mieter
// bekommen hat. Objekt und Zeitraum stehen am Abschluss. Wieder öffnen lässt sich die Abrechnung nur ohne Nachberechnung.
export const supplementarySettlements = sqliteTable(
  'supplementary_settlements',
  {
    id: text('id').primaryKey().notNull(),
    closedId: text('closed_id').notNull().references(() => closedSettlements.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
    sentAt: text('sent_at'),
    settlement: text('settlement', { mode: 'json' }).notNull(),
  },
  (t) => [
    index('supplementary_settlements_closed_idx').on(t.closedId),
    dayCheck('supplementary_settlements_sent_at_valid', 'sent_at'),
    check('supplementary_settlements_settlement_is_json', sql.raw('json_valid("settlement")')),
  ],
)

// Einwendungen des Mieters gegen eine versendete Abrechnung (#1016, § 556 Abs. 3 Satz 5 BGB): eingegangen am, Stand, Notiz;
// mehrere je Mieter möglich. `tenant_name`: der Name aus dem eingefrorenen Stand, damit sie auch ohne Mietverhältnis lesbar
// bleibt. Ob sie verspätet ist, steht hier nicht; das rechnet objections.ts aus dem Versanddatum.
export const settlementObjections = sqliteTable(
  'settlement_objections',
  {
    id: text('id').primaryKey().notNull(),
    ...closingRef(),
    tenantName: text('tenant_name').notNull(),
    receivedOn: text('received_on').notNull(),
    status: text('status', { enum: ['open', 'done'] }).notNull(),
    note: text('note'),
  },
  (t) => [
    index('settlement_objections_closed_idx').on(t.closedId),
    index('settlement_objections_history_idx').on(t.historyId),
    index('settlement_objections_heating_closed_idx').on(t.heatingClosedId),
    index('settlement_objections_heating_history_idx').on(t.heatingHistoryId),
    closingCheck('settlement_objections_closing_valid'),
    dayCheck('settlement_objections_received_on_valid', 'received_on'),
    check('settlement_objections_status_valid', sql.raw(`"status" IN ('open', 'done')`)),
  ],
)

// ---------- Einstellungen ----------

// Echte Spalten statt eines JSON-Klumpens, und zwar genau deshalb, weil #60 sonst unverändert
// mitwanderte: `PUT /api/settings` übernimmt heute jeden Schlüssel des Rumpfes, auch einen
// erfundenen, und schreibt ihn dauerhaft. Mit Spalten gibt es für ein unbekanntes Feld keinen
// Ort mehr. Die Datenbank weist es ab, ohne dass jemand eine Liste erlaubter Felder pflegen
// muss.
export const settings = sqliteTable(
  'settings',
  {
    id: integer('id').primaryKey().notNull(),
    houseName: text('house_name').notNull(),
    address: text('address').notNull(),
    landlordName: text('landlord_name').notNull(),
    iban: text('iban').notNull(),
    paymentDeadlineDays: integer('payment_deadline_days').notNull(),
    // Adresse und Modell von Ollama. Sie spiegeln den Standard-Platz, solange Ollama der
    // Anbieter ist, und ein Tab von vor #18 schickt nur sie.
    ollamaUrl: text('ollama_url').notNull(),
    ollamaModel: text('ollama_model').notNull(),
    printAdjustSuggestion: integer('print_adjust_suggestion', { mode: 'boolean' }),
    printAttachments: integer('print_attachments', { mode: 'boolean' }),
    // Falz- und Lochmarken auf dem Anschreiben (#415); ohne Angabe aus.
    printFoldMarks: integer('print_fold_marks', { mode: 'boolean' }),
    // Teil 2 von #415: das Anschreiben mitdrucken (ohne Angabe ja), die Fußzeile mit Kontakt und Bank (ohne
    // Angabe nein), Anschrift und Kontakt des Vermieters für Rücksendeangabe und Fußzeile.
    printLetter: integer('print_letter', { mode: 'boolean' }),
    printFooter: integer('print_footer', { mode: 'boolean' }),
    // #624: QR-Code zum Bezahlen bei Nachzahlung; ohne Angabe aus.
    printPaymentQr: integer('print_payment_qr', { mode: 'boolean' }),
    // #1011: die Mieternummer auf Brief und Aufstellung; ohne Angabe aus.
    printTenantNumber: integer('print_tenant_number', { mode: 'boolean' }),
    // Vermieter mit Anschrift auf Berichten und Listen (#1223); NULL heißt nein
    printLandlord: integer('print_landlord', { mode: 'boolean' }),
    landlordAddress: text('landlord_address'),
    landlordContact: text('landlord_contact'),
    // Ohne Wert wurde noch nicht gefragt; 'on' erlaubt die Abfrage bei GitHub.
    updateCheck: text('update_check', { enum: UPDATE_CHECK }),
    updateDismissed: text('update_dismissed'),
    // Der Hinweis auf das Programmfenster (#517) mit „Später“ weggeklickt: die installierte Version, bei der das geschah.
    desktopHintDismissed: text('desktop_hint_dismissed'),
    // „Prüfe ich später“ an der Karte „Jahresauszüge der Bank“ (#1148): ab diesem Tag fragt sie wieder.
    loanStatementsLater: text('loan_statements_later'),
    // Womit sich Mietfuchs beim Start öffnet (#735): die Kennung eines Browsers (BROWSER_IDS in shared/browsers.ts), ohne Wert der
    // Standardbrowser. Bewusst ohne Bedingung: Ein weiterer Browser bräuchte sonst einen Neubau der Tabelle; eine
    // unbekannte Kennung (etwa aus einem Backup einer neueren Fassung) liest read.ts als „ohne Wert“.
    openWith: text('open_with').$type<BrowserId>(),
    // Die Einstellungen der KI für Fortgeschrittene. Sie sind einzelne Werte mit einem
    // Wertebereich und gehören deshalb hierher; was es je Platz zweimal gibt, steht in
    // `ai_slots`.
    aiTimeoutSeconds: integer('ai_timeout_seconds'),
    aiNumCtx: integer('ai_num_ctx'),
    aiMaxOutputTokens: integer('ai_max_output_tokens'),
    aiPageImageEdge: integer('ai_page_image_edge'),
    aiJsonMode: text('ai_json_mode', { enum: AI_JSON_MODES }).notNull(),
    aiReasoningEffort: text('ai_reasoning_effort'),
    aiExtraInstructions: text('ai_extra_instructions').notNull(),
    // Umsatzsteuer (#316, Schritt 0129): Steuernummer und USt-IdNr. des Vermieters für die Rechnung; NULL heißt keine.
    taxNumber: text('tax_number'),
    vatId: text('vat_id'),
  },
  (t) => [
    // Die Einstellungen sind genau eine Zeile. Ohne diese Bedingung könnte eine zweite
    // entstehen, und welche dann gölte, entschiede die Reihenfolge beim Lesen.
    check('settings_single_row', sql`${t.id} = 1`),
    // Eine negative Zahlungsfrist datierte die Fälligkeit vor die Abrechnung.
    notNegative('settings_deadline_not_negative', 'payment_deadline_days'),
    oneOf('settings_update_check_known', 'update_check', UPDATE_CHECK),
    oneOf('settings_ai_json_mode_known', 'ai_json_mode', AI_JSON_MODES),
  ],
)

// Die beiden Plätze der KI-Belegauswertung als Zeilen, nicht als Spalten mit Präfix.
//
// `text` und `images` sind zwei Ausprägungen **derselben** Gestalt (`AiSlot` in
// shared/types.ts), und `images` darf fehlen. Als Spalten wären das zehn Stück
// (`ai_text_url`, `ai_images_url`, …), die man für alle Zeiten von Hand im Gleichschritt
// halten müsste, und ein dritter Platz wäre wieder fünf neue Spalten. Als Zeilen ist er eine
// Zeile, und die Prüfbedingungen auf Anbieter und Vorlage stehen einmal statt zweimal.
//
// Die Bestätigung eines externen Dienstes steht bewusst in derselben Zeile: Sie gilt für eine
// bestimmte Adresse und ein bestimmtes Modell, und nur so lässt sich später prüfen, wofür sie
// erteilt wurde.
//
// Eine Folge davon ist erwähnenswert, weil sie sich vom heutigen Verhalten unterscheidet: Wird
// der Platz für Fotos und Scans entfernt, verschwindet mit seiner Zeile auch seine Bestätigung.
// In der db.json überlebt sie das heute, weil `ai.consent` neben den Plätzen liegt. Die
// Richtung ist die sichere: Wer den Platz neu einrichtet, wird erneut gefragt, bevor ein Beleg
// hinausgeht. Der Preis ist eine Rückfrage, die man schon einmal beantwortet hatte, und den
// ist die Zusicherung wert, dass es keine Bestätigung ohne den Dienst gibt, für den sie gilt.
//
// **Kein Feld für den API-Schlüssel.** Die Schlüssel liegen weiterhin außerhalb der Datenbank
// in `data/secrets.json` (unter Unix mit 0600) und gehören auch nicht ins Backup. Das bleibt so.
export const aiSlots = sqliteTable(
  'ai_slots',
  {
    slot: text('slot', { enum: AI_SLOT_NAMES }).primaryKey().notNull(),
    provider: text('provider', { enum: AI_PROVIDERS }).notNull(),
    preset: text('preset').notNull(),
    url: text('url').notNull(),
    model: text('model').notNull(),
    // null heißt „unbekannt“: Ollama meldet selbst, ob das Modell Bilder versteht.
    vision: integer('vision', { mode: 'boolean' }),
    consentUrl: text('consent_url'),
    consentModel: text('consent_model'),
    consentDate: text('consent_date'),
  },
  () => [
    // Es gibt genau zwei Plätze. Ein dritter Name wäre eine Einstellung, die nie jemand liest.
    oneOf('ai_slots_slot_known', 'slot', AI_SLOT_NAMES),
    oneOf('ai_slots_provider_known', 'provider', AI_PROVIDERS),
  ],
)

// ---------- Angaben zu Belegen (#170) ----------

// Eine Zeile je Datei im Belegordner (`uploads/`). Die Datei selbst bleibt auf der Platte; hier
// steht, was sich ihr nicht zuverlässig ansehen lässt: wie sie beim Hochladen hieß, wann genau
// das war und ihre Prüfsumme, an der ein zweites Hochladen desselben Belegs auffällt.
//
// **Objekt und Jahr nur für den Posteingang.** Ein Beleg, der an einer Position hängt, hat Objekt
// und Jahr seiner Positionen; trüge die Zeile sie ebenfalls, liefen zwei Wahrheiten auseinander,
// sobald jemand eine Position verschiebt. Die Spalten sagen deshalb nur, wohin ein noch nicht
// verknüpfter Beleg gehört. `SET NULL` beim Objekt: Wird es gelöscht (das geht nur leer), fällt
// der Beleg in den Posteingang ohne Objekt zurück, statt mit ihm zu verschwinden.
//
// **Eine fehlende Zeile ist kein Fehler.** Alles, was vor dieser Tabelle hochgeladen wurde, und
// jeder Beleg aus einem Backup einer älteren Version hat keine; die Route beschreibt ihn dann aus
// der Datei (server/src/uploads.ts). Deshalb gibt es auch keinen Fremdschlüssel von
// `cost_items.invoice_file` hierher: Er lehnte genau diese Belege ab.
export const UPLOAD_KINDS = exactly<UploadKind>()(['receipt', 'meterPhoto'] as const)

export const uploads = sqliteTable(
  'uploads',
  {
    file: text('file').primaryKey().notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    uploadedAt: text('uploaded_at').notNull(),
    propertyId: text('property_id').references(() => properties.id, { onDelete: 'set null' }),
    year: integer('year'),
    // Der Abrechnungszeitraum, dem ein Beleg im Posteingang zugedacht ist (#1029, Schritt 0149), nach den Regeln seines
    // Objekts; NULL heißt: aus dem Jahr (und dem Rechnungsdatum) abgeleitet. Gilt nur, solange er im Jahr `year` beginnt
    // (client/src/belegeView.ts, `inboxPeriodKey`); wer nur das Jahr oder das Objekt ändert, leert ihn (`placeUpload`).
    // Ohne Bedingung: Eine neue Bedingung baute die Tabelle neu, geprüft wird in den Routen.
    period: text('period').$type<PeriodKey>(),
    invoiceDate: text('invoice_date'),
    // Zählerfotos der Schnellerfassung liegen im selben Ordner, belegen aber keine Kosten.
    kind: text('kind', { enum: UPLOAD_KINDS }).notNull().default('receipt'),
    // Unterlagen (#802, Schritt 0124): der eigene Ordner, in dem der Beleg in den Unterlagen liegt (NULL: dort, wo seine
    // Kostenposition hingehört), und die Belegnummer, ein Zähler mit den Dokumenten (`serial_counter`). Die Nummer
    // vergibt das Repository beim ersten Verknüpfen mit einer Position bzw. der ersten Buchung; ein Beleg im
    // Posteingang und ein Zählerfoto haben keine. Ohne Fremdschlüssel wie `documents.equipment_id` (Schritt 0120):
    // Den Ordner leert das Repository beim Löschen des Ordners.
    folderId: text('folder_id'),
    serial: integer('serial'),
  },
  (t) => [
    uniqueIndex('uploads_serial_unique').on(t.serial),
    index('uploads_folder_idx').on(t.folderId),
    notNegative('uploads_size_not_negative', 'size_bytes'),
    oneOf('uploads_kind_known', 'kind', UPLOAD_KINDS),
    // Ein Jahr 0 oder darunter wäre ein Tippfehler, kein Abrechnungsjahr.
    check('uploads_year_positive', sql.raw('"year" > 0')),
  ],
)

// ---------- Belegbuchung (#170) ----------
//
// **Eine Auswertung je Beleg** (eindeutig über `file`). Wird derselbe Beleg erneut ausgewertet,
// ersetzt die neue Auswertung nur die offenen und verworfenen Zeilen (db/assessments.ts).
//
// **Der Zustand einer Zeile steht nicht in einer Spalte**, er wird aus `cost_item_id`, `booking`
// und `dismissed` abgeleitet. `cost_item_id` ist `SET NULL`: Löscht jemand die Position, ist die
// Zeile von selbst wieder offen, und kein zweites Feld müsste nachgezogen werden. `booking` bleibt
// dann stehen, sagt aber nichts mehr, denn ohne Position ist die Zeile offen.
//
// `property_id` ist `SET NULL` wie bei `uploads`: Ein Objekt wird nur leer gelöscht, und eine
// Auswertung ohne Objekt lässt sich nicht buchen, bis jemand eines wählt.
export const ASSESSMENT_BOOKINGS = exactly<AssessmentBooking>()(['created', 'linked'] as const)
export const ASSESSMENT_SOURCES = exactly<AssessmentSource>()(['ki', 'e-rechnung'] as const)
const AMOUNTS_ADJUSTED = exactly<NonNullable<StoredAssessment['amountsAdjusted']>>()(['netto'] as const)

export const assessments = sqliteTable(
  'assessments',
  {
    id: text('id').primaryKey().notNull(),
    file: text('file').notNull(),
    propertyId: text('property_id').references(() => properties.id, { onDelete: 'set null' }),
    year: integer('year').notNull(),
    detectedYear: integer('detected_year'),
    // Das gewählte Kalenderjahr: beim Auswerten mitgeschickt, danach das von Hand gesetzte. Es bleibt
    // auch ohne Objekt stehen (Durchsicht von #222, I1): Sonst wäre eine später zugeordnete Auswertung
    // grün, obwohl ihr Beleg aus einem anderen Jahr stammt. Weicht das Jahr der Auswertung davon ab,
    // ist ihre Ampel gelb (Schlussdurchsicht, I1).
    requestedYear: integer('requested_year'),
    // Der gewählte Abrechnungszeitraum (#208), aus dem gewählten Jahr gebildet, sobald es ein Objekt
    // gibt. Nur mit Objekt (G-B7): Ein Zeitraum ist nur am Objekt bestimmt.
    requestedPeriod: text('requested_period').$type<PeriodKey>(),
    // Der Leistungszeitraum aus dem Beleg (#983), beide oder keiner; ohne Bedingung (sie bräuchte einen Neubau der
    // Tabelle), geprüft beim Speichern (`serviceOfExtraction` in assessment.ts) und beim Lesen (`periodOfService`).
    serviceFrom: text('service_from'),
    serviceTo: text('service_to'),
    // Der Leistungsbeginn, wenn die Auswertung nur ihn und kein Ende gelesen hat (#1028); nie zusammen mit dem
    // Leistungszeitraum (`serviceOfExtraction` in assessment.ts). Ohne Bedingung wie die beiden davor.
    serviceStart: text('service_start'),
    // Nach Zahlung statt nach Leistungszeitraum buchen (#1033)
    byPayment: integer('by_payment', { mode: 'boolean' }).notNull().default(false),
    // Wann gezahlt wurde (nur mit `byPayment`), sonst gilt das Rechnungsdatum. Ohne Bedingung, geprüft in der Route.
    paidOn: text('paid_on'),
    vendor: text('vendor'),
    invoiceDate: text('invoice_date'),
    totalGrossCents: integer('total_gross_cents'),
    amountsAdjusted: text('amounts_adjusted', { enum: AMOUNTS_ADJUSTED }),
    laborFromTotal: integer('labor_from_total', { mode: 'boolean' }).notNull().default(false),
    // Herkunft, Rechnungsnummer und Notizen einer E-Rechnung (#189); ohne Angabe eine KI-Auswertung.
    source: text('source', { enum: ASSESSMENT_SOURCES }).notNull().default('ki'),
    invoiceNumber: text('invoice_number'),
    eInvoiceNotes: text('e_invoice_notes', { mode: 'json' }).$type<string[]>().notNull().default([]),
    // Hochwassermarke der Zeilennummern: die nächste Nummer, die es in dieser Auswertung noch nie gab.
    nextIdx: integer('next_idx').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('assessments_file_unique').on(t.file),
    // Posteingang und Schnellerfassung fragen die offenen Auswertungen eines Objekts ab.
    index('assessments_property_idx').on(t.propertyId),
    check('assessments_year_positive', sql.raw('"year" > 0')),
    check('assessments_requested_year_positive', sql.raw('"requested_year" IS NULL OR "requested_year" > 0')),
    check('assessments_requested_period_with_property', sql.raw('"requested_period" IS NULL OR "property_id" IS NOT NULL')),
    periodKeyCheck('assessments_requested_period_valid', 'requested_period'),
    notNegative('assessments_next_idx_not_negative', 'next_idx'),
    oneOf('assessments_amounts_adjusted_known', 'amounts_adjusted', AMOUNTS_ADJUSTED),
    oneOf('assessments_source_known', 'source', ASSESSMENT_SOURCES),
  ],
)

export const assessmentLines = sqliteTable(
  'assessment_lines',
  {
    assessmentId: text('assessment_id')
      .notNull()
      .references(() => assessments.id, { onDelete: 'cascade' }),
    idx: integer('idx').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    categoryGuessed: integer('category_guessed', { mode: 'boolean' }).notNull().default(false),
    // Ohne Vorzeichenbedingung: Eine Gutschrift ist negativ, wie bei `cost_items.amount_cents`.
    amountCents: integer('amount_cents'),
    labor35aCents: integer('labor_35a_cents'),
    booking: text('booking', { enum: ASSESSMENT_BOOKINGS }),
    costItemId: text('cost_item_id').references(() => costItems.id, { onDelete: 'set null' }),
    dismissed: integer('dismissed', { mode: 'boolean' }).notNull().default(false),
    // Die Zeile kam bei einer erneuten Auswertung dazu, als aus dem Beleg schon Zeilen gebucht waren
    // (Integrationsdurchsicht, H1). Für sie sind die schon gebuchten Positionen dieses Belegs
    // mögliche Doppelungen; für die Zeilen der ersten Auswertung nicht (Frischwasser und Abwasser).
    reassessed: integer('reassessed', { mode: 'boolean' }).notNull().default(false),
    // Lohnanteil nur aus der Art der Position vorgeschlagen (E-Rechnung, #189)
    laborGuessed: integer('labor_guessed', { mode: 'boolean' }).notNull().default(false),
    // Enthaltene Umsatzsteuer aus der E-Rechnung (#316), je Satz als JSON (`VatByRate[]`). Ohne CHECK wie `labor_35a_cents`:
    // Die Spanne zum Betrag prüft toRaw.ts beim Lesen, und an der Position sichert sie `cost_items_input_vat_valid`.
    inputVatCents: integer('input_vat_cents'),
    inputVatByRate: text('input_vat_by_rate', { mode: 'json' }).$type<VatByRate[]>(),
    // Der Leistungszeitraum der Zeile laut E-Rechnung (#1033), wie sie ihn nennt; ohne Bedingung wie an `assessments`.
    serviceFrom: text('service_from'),
    serviceTo: text('service_to'),
  },
  (t) => [
    primaryKey({ columns: [t.assessmentId, t.idx] }),
    // Die Summenregel fragt je Position alle Zeilen, die an ihr hängen.
    index('assessment_lines_cost_item_idx').on(t.costItemId),
    notNegative('assessment_lines_idx_not_negative', 'idx'),
    oneOf('assessment_lines_booking_known', 'booking', ASSESSMENT_BOOKINGS),
    // Eine gebuchte Zeile sagt, wie sie gebucht ist.
    check('assessment_lines_booking_complete', sql.raw('"cost_item_id" IS NULL OR "booking" IS NOT NULL')),
  ],
)

// ---------- CO₂ (Heizung PR 6, Entwurf 5.5) ----------

export const CO2_METHODS = exactly<Co2Method>()(['serviceDeducted', 'serviceShown', 'selfAfterService', 'self', 'serviceEnclosed'] as const)

// Die CO₂-Angaben einer Heizperiode, eine Zeile je Heizperiode (Primärschlüssel ist die
// Heizperiode). Die Methode hat keine Vorgabe: Der Vermieter beantwortet die Frage nach der
// Abzugszeile selbst (Entwurf 7.2). Beim Messdienst sind S, L und die Zahl der Nutzeinheiten
// Pflicht, denn ohne sie gibt es keine Probe (7.3).
export const co2Statements = sqliteTable(
  'co2_statements',
  {
    heatingPeriodId: text('heating_period_id')
      .primaryKey()
      .notNull()
      .references(() => heatingPeriods.id, { onDelete: 'cascade' }),
    method: text('method', { enum: CO2_METHODS }).notNull(),
    areaM2: real('area_m2'),
    serviceEmissionsKg: real('service_emissions_kg'),
    serviceAreaM2: real('service_area_m2'),
    serviceKgPerM2: real('service_kg_per_m2'),
    serviceLandlordPermille: integer('service_landlord_permille'),
    serviceTotalCents: integer('service_total_cents'),
    serviceLandlordCents: integer('service_landlord_cents'),
    serviceUsersTotalCents: integer('service_users_total_cents'),
    serviceUsersTotalApprox: integer('service_users_total_approx', { mode: 'boolean' }).notNull().default(false),
    serviceUnitsCount: integer('service_units_count'),
    // Die Position, in der L steckt. `SET NULL`: Wird sie gelöscht, bleibt der Datensatz, und die
    // Berechnung nimmt die größte Messdienstposition des Topfs.
    serviceCostItemId: text('service_cost_item_id').references(() => costItems.id, { onDelete: 'set null' }),
    serviceSelfLandlordCents: integer('service_self_landlord_cents'),
    serviceFuelGrossCents: integer('service_fuel_gross_cents'),
    serviceFuelNetCents: integer('service_fuel_net_cents'),
  },
  () => [
    oneOf('co2_statements_method_known', 'method', CO2_METHODS),
    check(
      'co2_statements_service_complete',
      sql.raw(`"method" NOT IN ('serviceDeducted', 'serviceShown') OR ("service_users_total_cents" IS NOT NULL AND "service_landlord_cents" IS NOT NULL AND "service_units_count" IS NOT NULL)`),
    ),
    notNegative('co2_statements_users_total_not_negative', 'service_users_total_cents'),
    notNegative('co2_statements_landlord_not_negative', 'service_landlord_cents'),
    notNegative('co2_statements_total_not_negative', 'service_total_cents'),
    notNegative('co2_statements_self_landlord_not_negative', 'service_self_landlord_cents'),
    notNegative('co2_statements_fuel_gross_not_negative', 'service_fuel_gross_cents'),
    notNegative('co2_statements_fuel_net_not_negative', 'service_fuel_net_cents'),
    notNegative('co2_statements_emissions_not_negative', 'service_emissions_kg'),
    notNegative('co2_statements_kg_per_m2_not_negative', 'service_kg_per_m2'),
    check('co2_statements_permille_valid', sql.raw('"service_landlord_permille" BETWEEN 0 AND 1000')),
    check('co2_statements_units_positive', sql.raw('"service_units_count" > 0')),
    check('co2_statements_area_positive', sql.raw('"area_m2" > 0')),
    check('co2_statements_service_area_positive', sql.raw('"service_area_m2" > 0')),
  ],
)

// „Vom Vermieter übernommen“ je Mietverhältnis, laut Messdienst. Fällt mit dem Datensatz und mit
// dem Mietverhältnis; die Objektgrenze prüft repository.ts (`guardTenancy`,
// `crossPropertyViolations`).
export const co2TenantReliefs = sqliteTable(
  'co2_tenant_reliefs',
  {
    statementId: text('statement_id')
      .notNull()
      .references(() => co2Statements.heatingPeriodId, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    cents: integer('cents').notNull(),
  },
  (t) => [primaryKey({ columns: [t.statementId, t.tenancyId] }), notNegative('co2_tenant_reliefs_cents_not_negative', 'cents')],
)

// ---------- CO₂-Erstattung an Mieter, die selbst heizen (Heizung PR 19, #97) ----------

// Ein Erstattungsanspruch nach § 6 Abs. 2 CO2KostAufG. Hängt am Mietverhältnis und fällt mit ihm. Verrechnet
// (`settle_period`) und ausgezahlt (`paid_out_on`) schließen sich aus. Ob das Mietverhältnis selbst heizt und ob
// der Zeitraum zum Objekt gehört, prüft db/co2Refunds.ts vor dem Schreiben; die Bedingungen sind das Netz darunter.
const isoDateOrNull = (name: string, column: string) =>
  check(name, sql.raw(`"${column}" IS NULL OR "${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`))
export const co2Refunds = sqliteTable(
  'co2_refunds',
  {
    id: text('id').primaryKey().notNull(),
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    supplierBilledAt: text('supplier_billed_at').notNull(),
    claimedAt: text('claimed_at').notNull(),
    amountCents: integer('amount_cents').notNull(),
    settlePeriod: text('settle_period').$type<PeriodKey>(),
    paidOutOn: text('paid_out_on'),
    billedFrom: text('billed_from'),
    billedTo: text('billed_to'),
    emissionsKg: real('emissions_kg'),
    co2CostCents: integer('co2_cost_cents'),
    areaM2: real('area_m2'),
    ownAppliances: integer('own_appliances', { mode: 'boolean' }).notNull().default(false),
    commercialUse: integer('commercial_use', { mode: 'boolean' }).notNull().default(false),
    commercialMetered: integer('commercial_metered', { mode: 'boolean' }).notNull().default(false),
    nonResidential: integer('non_residential', { mode: 'boolean' }).notNull().default(false),
    restriction: text('restriction', { enum: CO2_RESTRICTIONS }).notNull().default('none'),
    halfSplitFrom: text('half_split_from'),
    gridFeeCents: integer('grid_fee_cents'),
    bioCostCents: integer('bio_cost_cents'),
  },
  (t) => [
    index('co2_refunds_tenancy_idx').on(t.tenancyId),
    notNegative('co2_refunds_amount_not_negative', 'amount_cents'),
    notNegative('co2_refunds_co2_cost_not_negative', 'co2_cost_cents'),
    notNegative('co2_refunds_emissions_not_negative', 'emissions_kg'),
    notNegative('co2_refunds_grid_fee_not_negative', 'grid_fee_cents'),
    notNegative('co2_refunds_bio_cost_not_negative', 'bio_cost_cents'),
    check('co2_refunds_area_positive', sql.raw('"area_m2" IS NULL OR "area_m2" > 0')),
    periodKeyCheck('co2_refunds_settle_period_valid', 'settle_period'),
    check('co2_refunds_settled_or_paid_valid', sql.raw('"settle_period" IS NULL OR "paid_out_on" IS NULL')),
    check('co2_refunds_billed_complete', sql.raw('("billed_from" IS NULL) = ("billed_to" IS NULL)')),
    check('co2_refunds_billed_order_valid', sql.raw('"billed_from" IS NULL OR "billed_to" IS NULL OR "billed_from" <= "billed_to"')),
    check('co2_refunds_metered_valid', sql.raw('"commercial_metered" = 0 OR "commercial_use" = 1')),
    oneOf('co2_refunds_restriction_known', 'restriction', CO2_RESTRICTIONS),
    check('co2_refunds_billed_at_valid', sql.raw(`"supplier_billed_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('co2_refunds_claimed_at_valid', sql.raw(`"claimed_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    isoDateOrNull('co2_refunds_paid_out_valid', 'paid_out_on'),
    isoDateOrNull('co2_refunds_billed_from_valid', 'billed_from'),
    isoDateOrNull('co2_refunds_billed_to_valid', 'billed_to'),
    isoDateOrNull('co2_refunds_half_split_valid', 'half_split_from'),
  ],
)

// ---------- Rechtswerte des Vermieters (Heizung PR 17, Entwurf 4.5, 5.9) ----------

// Ein vom Vermieter eingetragener Wert für einen überschreibbaren Parameter des Rechtsregisters, je
// Kalenderjahr (Abweichung 2 des Plans). Installationsweit, nicht je Objekt: Ein Preis gilt für alle
// Häuser. Kein Verweis auf das Register, denn das steht im Programm und nicht in der Datenbank; ein
// Eintrag zu einem Parameter, den das Programm nicht (mehr) kennt, wird gelesen und nicht benutzt.
export const lawOverrides = sqliteTable(
  'law_overrides',
  {
    paramId: text('param_id').notNull(),
    validFrom: text('valid_from').notNull(),
    valueJson: text('value_json').notNull(),
    source: text('source').notNull(),
    enteredAt: text('entered_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.paramId, t.validFrom] }),
    check('law_overrides_valid_from_valid', sql.raw(`"valid_from" GLOB '[0-9][0-9][0-9][0-9]-01-01'`)),
    check('law_overrides_source_complete', sql.raw('length(trim("source")) > 0')),
    check('law_overrides_value_is_json', sql.raw('json_valid("value_json")')),
  ],
)

// ---------- Monatliche Verbrauchsinformation (Heizung PR 22, § 6a Abs. 1 Nr. 2, Abs. 2 HeizkostenV) ----------

// Je Anlage und Monat: der Vergleichswert eines Durchschnittsnutzers (kWh je m² Wohnfläche im Monat) mit
// seiner Quelle und der Tag, an dem die Information den Mietern mitgeteilt wurde. Gespeichert an der Anlage,
// die am Monatsende heizt; fällt mit ihr. Der Vergleichswert ohne Quelle ist keiner: Ein Durchschnitt des
// eigenen Hauses ist nach der Begründung kein zulässiger Vergleich (BR-Drs. 643/21, S. 19).
export const heatingMonthlyInfo = sqliteTable(
  'heating_monthly_info',
  {
    plantId: text('plant_id').notNull().references(() => heatingPlants.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    referenceKwhPerM2: real('reference_kwh_per_m2'),
    referenceSource: text('reference_source'),
    sentOn: text('sent_on'),
  },
  (t) => [
    primaryKey({ columns: [t.plantId, t.month] }),
    check('heating_monthly_info_month_valid', sql.raw(`"month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("month", 6, 2) AS INTEGER) BETWEEN 1 AND 12`)),
    check('heating_monthly_info_reference_positive', sql.raw('"reference_kwh_per_m2" IS NULL OR "reference_kwh_per_m2" > 0')),
    check('heating_monthly_info_reference_source_complete', sql.raw(`"reference_kwh_per_m2" IS NULL OR length(trim(coalesce("reference_source", ''))) > 0`)),
    check('heating_monthly_info_sent_on_valid', sql.raw(`"sent_on" IS NULL OR "sent_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
  ],
)

// ---------- Anschreiben zur Abrechnung (#415) ----------

// Die Texte des Anschreibens, je Ebene eine Tabelle: die Vorlage der Installation, die des Objekts und
// die einmalige Anpassung je Mieter für eine Abrechnung. Eine fehlende Zeile heißt „die Ebene darüber
// gilt“ (oben die Vorgaben von Mietfuchs in shared/letter.ts), ein leerer Text „bewusst weggelassen“.
// Zeilen statt Spalten, weil alle Bausteine dieselbe Gestalt haben; die Prüfung der Platzhalter steht
// in shared/letter.ts und gilt beim Speichern, die Datenbank sichert nur den Baustein.
export const letterTexts = sqliteTable(
  'letter_texts',
  {
    block: text('block', { enum: LETTER_BLOCKS }).primaryKey().notNull(),
    text: text('text').notNull(),
  },
  () => [oneOf('letter_texts_block_known', 'block', LETTER_BLOCKS)],
)

// Fällt mit dem Objekt: Gelöscht wird ohnehin nur ein leeres Objekt, die Vorlage gehört zu ihm.
export const propertyLetterTexts = sqliteTable(
  'property_letter_texts',
  {
    propertyId: text('property_id').notNull().references(() => properties.id, { onDelete: 'cascade' }),
    block: text('block', { enum: LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.block] }),
    oneOf('property_letter_texts_block_known', 'block', LETTER_BLOCKS),
  ],
)

// #947: Vorgaben der Vorlage für die Anpassung der Vorauszahlung (shared/adjustRules.ts): Erhöhungen und Senkungen
// vorschlagen, Schwellen in Cent je Monat und der Schritt, auf den der Vorschlag rundet. Eine Zeile für alle Objekte
// (ohne Zeile die Vorgaben von Mietfuchs) und je Objekt eine; NULL in einer Spalte heißt „die Ebene darüber gilt“.
// Spalten statt Zeilen je Angabe, damit die Datenbank Art und Grenzen zusichert (dieselben in shared/adjustRules.ts).
const adjustRuleColumns = () => ({
  raise: integer('raise', { mode: 'boolean' }),
  lower: integer('lower', { mode: 'boolean' }),
  raiseMinCents: integer('raise_min_cents'),
  lowerMinCents: integer('lower_min_cents'),
  stepCents: integer('step_cents'),
})
const adjustRuleChecks = (table: string) => [
  check(`${table}_flags_valid`, sql.raw('("raise" IS NULL OR "raise" IN (0, 1)) AND ("lower" IS NULL OR "lower" IN (0, 1))')),
  check(`${table}_min_valid`, sql.raw(
    `("raise_min_cents" IS NULL OR (typeof("raise_min_cents") = 'integer' AND "raise_min_cents" BETWEEN 0 AND 100000)) `
    + `AND ("lower_min_cents" IS NULL OR (typeof("lower_min_cents") = 'integer' AND "lower_min_cents" BETWEEN 0 AND 100000))`,
  )),
  check(`${table}_step_valid`, sql.raw('"step_cents" IS NULL OR "step_cents" IN (100, 500, 1000, 2000, 5000)')),
]
export const letterAdjustRules = sqliteTable(
  'letter_adjust_rules',
  { id: integer('id').primaryKey().notNull(), ...adjustRuleColumns() },
  (t) => [check('letter_adjust_rules_id_valid', sql`${t.id} = 1`), ...adjustRuleChecks('letter_adjust_rules')],
)
// Fällt mit dem Objekt wie seine Texte.
export const propertyLetterAdjustRules = sqliteTable(
  'property_letter_adjust_rules',
  { propertyId: text('property_id').primaryKey().notNull().references(() => properties.id, { onDelete: 'cascade' }), ...adjustRuleColumns() },
  () => adjustRuleChecks('property_letter_adjust_rules'),
)

// #1038: Termine der Vorlage des Anschreibens (shared/letterDates.ts): Tage vom Brief bis zur Erstattung eines
// Guthabens und bis zum Einzug per Lastschrift, Monate bis zur neuen Vorauszahlung. Ebenen wie die Vorgaben der
// Anpassung; NULL je Spalte heißt „die Ebene darüber gilt“, ohne jede Angabe keine Zeile. Grenzen wie `parseLetterDates`.
const letterDateColumns = () => ({
  creditDays: integer('credit_days'),
  debitDays: integer('debit_days'),
  adjustFromMonths: integer('adjust_from_months'),
})
const letterDateChecks = (table: string) => [
  check(`${table}_credit_valid`, sql.raw(`"credit_days" IS NULL OR (typeof("credit_days") = 'integer' AND "credit_days" BETWEEN 1 AND 365)`)),
  check(`${table}_debit_valid`, sql.raw(`"debit_days" IS NULL OR (typeof("debit_days") = 'integer' AND "debit_days" BETWEEN 14 AND 365)`)),
  check(`${table}_months_valid`, sql.raw(`"adjust_from_months" IS NULL OR (typeof("adjust_from_months") = 'integer' AND "adjust_from_months" BETWEEN 1 AND 12)`)),
]
export const letterDates = sqliteTable(
  'letter_dates',
  { id: integer('id').primaryKey().notNull(), ...letterDateColumns() },
  (t) => [check('letter_dates_id_valid', sql`${t.id} = 1`), ...letterDateChecks('letter_dates')],
)
// Fällt mit dem Objekt wie seine Texte.
export const propertyLetterDates = sqliteTable(
  'property_letter_dates',
  { propertyId: text('property_id').primaryKey().notNull().references(() => properties.id, { onDelete: 'cascade' }), ...letterDateColumns() },
  () => letterDateChecks('property_letter_dates'),
)

// Die Vorlagen der freien Texte im Schreiben einer Mieterhöhung (#793), wie die des Anschreibens: eine Tabelle je
// Ebene, eine Zeile je Baustein. Keine Zeile heißt „die Ebene darüber gilt“; ein leerer Text bei Einleitung und Schluss
// heißt weglassen. Die Platzhalter prüft shared/rentLetterTexts.ts vor dem Schreiben. Die Texte des einzelnen Schreibens
// stehen nicht hier, sondern frieren mit dem Verlangen ein (`rent_increases.basis`).
export const rentLetterTexts = sqliteTable(
  'rent_letter_texts',
  {
    // Getrennt nach Art (#793, Durchsicht S1): das Verlangen nach § 558 BGB und die Erklärung nach § 557b BGB.
    kind: text('kind', { enum: RENT_INCREASE_KINDS }).notNull(),
    block: text('block', { enum: RENT_LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.block] }),
    oneOf('rent_letter_texts_kind_known', 'kind', RENT_INCREASE_KINDS),
    oneOf('rent_letter_texts_block_known', 'block', RENT_LETTER_BLOCKS),
  ],
)

export const propertyRentLetterTexts = sqliteTable(
  'property_rent_letter_texts',
  {
    propertyId: text('property_id').notNull().references(() => properties.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: RENT_INCREASE_KINDS }).notNull(),
    block: text('block', { enum: RENT_LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.kind, t.block] }),
    oneOf('property_rent_letter_texts_kind_known', 'kind', RENT_INCREASE_KINDS),
    oneOf('property_rent_letter_texts_block_known', 'block', RENT_LETTER_BLOCKS),
  ],
)

// Die Vorlagen der freien Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225), aufgebaut wie die darüber;
// geprüft in shared/demandLetterTexts.ts. Die Schreiben selbst speichert Mietfuchs nicht.
export const demandLetterTexts = sqliteTable(
  'demand_letter_texts',
  {
    kind: text('kind', { enum: DEMAND_LETTER_KINDS }).notNull(),
    block: text('block', { enum: DEMAND_LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.block] }),
    oneOf('demand_letter_texts_kind_known', 'kind', DEMAND_LETTER_KINDS),
    oneOf('demand_letter_texts_block_known', 'block', DEMAND_LETTER_BLOCKS),
  ],
)

export const propertyDemandLetterTexts = sqliteTable(
  'property_demand_letter_texts',
  {
    propertyId: text('property_id').notNull().references(() => properties.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: DEMAND_LETTER_KINDS }).notNull(),
    block: text('block', { enum: DEMAND_LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.kind, t.block] }),
    oneOf('property_demand_letter_texts_kind_known', 'kind', DEMAND_LETTER_KINDS),
    oneOf('property_demand_letter_texts_block_known', 'block', DEMAND_LETTER_BLOCKS),
  ],
)

// Je Mietverhältnis und Abrechnung (`doc`: der Zeitraum `JJJJ-MM` der Betriebskostenabrechnung, bei einer
// getrennten Heizkostenabrechnung `heating:<Anlage>:<Heizperiode>`). Gilt, solange die Abrechnung offen
// ist; beim Abschluss friert der gedruckte Text im Stand ein, diese Zeilen bleiben für ein Wiederöffnen.
// Kein Verweis auf die Anlage: Eine verwaiste Zeile wird nie gelesen, weil es ihre Abrechnung nicht gibt.
export const tenancyLetterTexts = sqliteTable(
  'tenancy_letter_texts',
  {
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
    block: text('block', { enum: LETTER_BLOCKS }).notNull(),
    text: text('text').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.doc, t.block] }),
    oneOf('tenancy_letter_texts_block_known', 'block', LETTER_BLOCKS),
    check('tenancy_letter_texts_doc_complete', sql.raw('length("doc") > 0')),
  ],
)

// Die Anpassung der Vorauszahlung je Mietverhältnis und Abrechnung; ohne Zeile gilt die Vorgabe der
// Einstellungen (`print_adjust_suggestion`). Ein eigener Betrag nur bei `custom`.
export const tenancyLetterAdjustments = sqliteTable(
  'tenancy_letter_adjustments',
  {
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
    mode: text('mode', { enum: LETTER_ADJUSTMENT_MODES }).notNull(),
    cents: integer('cents'),
    // #317: der Monat (JJJJ-MM), ab dem die neue Vorauszahlung gilt; NULL heißt die Vorgabe (übernächster Monat).
    fromMonth: text('from_month'),
    // #704: beim eigenen Betrag der Teil für Heizung und Warmwasser (Cent), wenn das Mietverhältnis zwei Staffeln führt;
    // NULL heißt, das Schreiben nennt keine Teile. Geprüft wird beim Speichern (`parseLetterAdjustment`, shared/letter.ts).
    heatingCents: integer('heating_cents'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.doc] }),
    oneOf('tenancy_letter_adjustments_mode_known', 'mode', LETTER_ADJUSTMENT_MODES),
    check('tenancy_letter_adjustments_doc_complete', sql.raw('length("doc") > 0')),
    periodKeyCheck('tenancy_letter_adjustments_from_valid', 'from_month'),
    check('tenancy_letter_adjustments_cents_valid', sql.raw(`("mode" = 'custom' AND "cents" IS NOT NULL AND typeof("cents") = 'integer' AND "cents" >= 0) OR ("mode" <> 'custom' AND "cents" IS NULL)`)),
  ],
)

// #762: Was „In die Staffel übernehmen“ je Mietverhältnis und Abrechnung (`doc`) übernommen hat: Monat und Betrag (bei zwei
// Staffeln der Teil für Heizung). Getrennt von der Wahl des Nutzers (`tenancy_letter_adjustments`): Eine Zeile hier ändert
// weder Art noch Betrag der Anpassung. Das Anschreiben nennt den Monat nur, solange es genau diesen Betrag ankündigt und die
// Staffel die Stufe in diesem Monat noch trägt (`lettersOf`, shared/letter.ts).
export const tenancyLetterTakenSteps = sqliteTable(
  'tenancy_letter_taken_steps',
  {
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
    fromMonth: text('from_month').notNull(),
    cents: integer('cents').notNull(),
    heatingCents: integer('heating_cents'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.doc] }),
    check('tenancy_letter_taken_steps_doc_complete', sql.raw('length("doc") > 0')),
    periodKeyCheck('tenancy_letter_taken_steps_from_valid', 'from_month'),
    check('tenancy_letter_taken_steps_cents_valid', sql.raw(`typeof("cents") = 'integer' AND "cents" >= 0 AND ("heating_cents" IS NULL OR (typeof("heating_cents") = 'integer' AND "heating_cents" >= 0 AND "heating_cents" <= "cents"))`)),
  ],
)

// #1013: Die Wahl „Guthaben gegen offene Grundmiete aufrechnen“ je Mietverhältnis und Abrechnung (`doc` wie die Texte).
// Eine Zeile heißt gewählt; nie vorgewählt, ohne Zeile gilt das bisherige Verhalten. `benefitsConfirmedOn` (Durchsicht
// S4a): der Tag, an dem der Vermieter bestätigt hat, dass die Miete nicht aus Bürgergeld oder Sozialhilfe kommt (§ 394
// BGB, BGH IX ZR 310/12); ohne Bestätigung gibt es keine Wahl.
export const tenancyLetterOffsets = sqliteTable(
  'tenancy_letter_offsets',
  {
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
    benefitsConfirmedOn: text('benefits_confirmed_on').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.doc] }),
    check('tenancy_letter_offsets_doc_complete', sql.raw('length("doc") > 0')),
    check('tenancy_letter_offsets_confirmed_valid', sql.raw('length("benefits_confirmed_on") = 10')),
  ],
)

// #1013: Die gebundenen Buchungen einer Aufrechnung, die mit dem Versanddatum entstehen (Miete je Monat und die
// Abrechnung): Sie entfallen gemeinsam, wenn das Versanddatum fällt oder die Abrechnung wieder geöffnet wird. Mit der
// Zahlung fällt die Zeile (CASCADE), ebenso mit dem Mietverhältnis.
export const letterOffsetPayments = sqliteTable(
  'letter_offset_payments',
  {
    paymentId: text('payment_id').primaryKey().notNull().references(() => payments.id, { onDelete: 'cascade' }),
    tenancyId: text('tenancy_id').notNull().references(() => tenancies.id, { onDelete: 'cascade' }),
    doc: text('doc').notNull(),
  },
  (t) => [
    check('letter_offset_payments_doc_complete', sql.raw('length("doc") > 0')),
    index('letter_offset_payments_doc').on(t.doc),
  ],
)

// ---------- Änderungsjournal (#318, Schritte 2 und 3) ----------

export const JOURNAL_OPS = ['insert', 'update', 'delete'] as const
export const JOURNAL_BARRIERS = ['restore', 'priorVersion', 'changeover'] as const

// Eine Gruppe je Anfrage, die schreibt (angelegt vom ersten Trigger, siehe db/journal.ts). Die
// Kennung steigt auf, damit die Reihenfolge ohne Uhr feststeht. Kein Objekt: Das bestimmt der Verlauf
// beim Lesen aus den Zeilen, damit es beim Schreiben nichts kostet und ein später gelöschtes Objekt
// die Gruppe installationsweit macht. `schema_steps` zählt die angewendeten Migrationsschritte zur
// Zeit der Gruppe (die Grenze „Rückgängig nur seit der letzten Migration“ für Schritt 4).
export const changeGroups = sqliteTable(
  'change_groups',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: text('at').notNull(),
    method: text('method').notNull(),
    route: text('route').notNull(),
    description: text('description').notNull(),
    subjectTable: text('subject_table'),
    schemaSteps: integer('schema_steps').notNull(),
    // Schritt 4 (#318): Die Anfrage, aus der die Gruppe stammt. Schreibt eine Anfrage mehrmals und schreibt
    // dazwischen eine andere, entstehen mehrere Gruppen; der Verlauf zeigt sie als einen Eintrag.
    requestId: text('request_id'),
    // Die Gruppe des Rücksprungs, der diese Gruppe zurückgenommen hat; `null`, solange sie gilt.
    revertedBy: integer('reverted_by').references((): AnySQLiteColumn => changeGroups.id, { onDelete: 'set null' }),
    // Eine Schranke ohne Zeilen: ein eingespieltes Backup, eine Vorversion, der Umstieg. Über sie hinweg
    // gibt es keinen Rücksprung, denn der Stand davor steht nicht in dieser Datei.
    barrier: text('barrier', { enum: JOURNAL_BARRIERS }),
    // Der Auslöser (#1243), `null`: der Mensch in Mietfuchs, auch in jedem Eintrag von früher. Ohne CHECK:
    // SQLite nähme sie mit der Spalte an, drizzle-kit baut dafür aber die Tabelle neu, an der das ganze Journal hängt.
    // Geschrieben wird nur `JournalActorKind`, gelesen über `actorOf` (db/journal.ts).
    actorKind: text('actor_kind').$type<JournalActorKind>(),
    actorName: text('actor_name'),
  },
  (t) => [
    index('change_groups_at_idx').on(t.at),
    index('change_groups_request_idx').on(t.requestId),
    index('change_groups_reverted_idx').on(t.revertedBy),
    oneOf('change_groups_barrier_known', 'barrier', JOURNAL_BARRIERS),
  ],
)

// Eine Zeile je erfasster Änderung, geschrieben allein von den Triggern (TEMP, bei jedem Öffnen
// angelegt, db/journal.ts). `before` und `after` tragen alle Spalten als JSON, damit Rückgängig
// jede Zeile wiederherstellen kann; nur der eingefrorene Stand einer Abrechnung steht als Vermerk.
export const changeLog = sqliteTable(
  'change_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    groupId: integer('group_id').notNull().references(() => changeGroups.id, { onDelete: 'cascade' }),
    tableName: text('table_name').notNull(),
    rowKey: text('row_key').notNull(),
    op: text('op', { enum: JOURNAL_OPS }).notNull(),
    before: text('before'),
    after: text('after'),
  },
  // (table_name, row_key): die jüngste Fassung einer seither gelöschten Zeile, beim Lesen des Verlaufs.
  (t) => [
    index('change_log_group_idx').on(t.groupId),
    index('change_log_row_idx').on(t.tableName, t.rowKey),
    oneOf('change_log_op_known', 'op', JOURNAL_OPS),
  ],
)

// ---------- Logo und Briefpapier (#415, Teil 2b) ----------

// Die Gestaltung des Drucks: Dateinamen im Ordner `briefpapier/` des Datenordners (vergeben vom Server, Gestalt in
// shared/letterDesign.ts), das Briefpapier der Folgeseiten und die Ränder des Textbereichs in Millimetern. Eine Zeile
// für die Installation (ohne Zeile gelten die Vorgaben) und je Objekt eine, wenn es eine eigene Gestaltung hat
// (ohne Zeile gilt die der Installation). Spalten statt JSON, damit die Datenbank die Grenzen zusichert; die Grenzen
// stehen gleich in `MARGIN_LIMITS` (shared/letterDesign.ts, ein Test vergleicht beide).
const LETTER_PAPER_NEXT = ['same', 'other', 'none'] as const
const designColumns = () => ({
  logoFile: text('logo_file'),
  paperFile: text('paper_file'),
  paperNext: text('paper_next', { enum: LETTER_PAPER_NEXT }).notNull(),
  paperNextFile: text('paper_next_file'),
  marginTop: integer('margin_top').notNull(),
  marginRight: integer('margin_right').notNull(),
  marginBottom: integer('margin_bottom').notNull(),
  marginLeft: integer('margin_left').notNull(),
})
const designChecks = (table: string) => [
  oneOf(`${table}_paper_next_known`, 'paper_next', LETTER_PAPER_NEXT),
  // Ein zweites Briefpapier nur für „ein zweites“ auf den Folgeseiten
  check(`${table}_paper_next_file_valid`, sql.raw(`"paper_next_file" IS NULL OR "paper_next" = 'other'`)),
  check(`${table}_margins_valid`, sql.raw(
    `typeof("margin_top") = 'integer' AND "margin_top" BETWEEN 10 AND 70 AND typeof("margin_right") = 'integer' AND "margin_right" BETWEEN 10 AND 40 ` +
    `AND typeof("margin_bottom") = 'integer' AND "margin_bottom" BETWEEN 10 AND 60 AND typeof("margin_left") = 'integer' AND "margin_left" BETWEEN 15 AND 40`,
  )),
]

export const letterDesign = sqliteTable(
  'letter_design',
  { id: integer('id').primaryKey().notNull(), ...designColumns() },
  (t) => [check('letter_design_id_valid', sql`${t.id} = 1`), ...designChecks('letter_design')],
)

// Fällt mit dem Objekt (gelöscht wird ohnehin nur ein leeres); die Dateien räumt die Route weg.
export const propertyLetterDesigns = sqliteTable(
  'property_letter_designs',
  { propertyId: text('property_id').primaryKey().notNull().references(() => properties.id, { onDelete: 'cascade' }), ...designColumns() },
  () => designChecks('property_letter_designs'),
)

// ---------- Dokumentenablage (#802, #192, Entwurf 2026-12-04-wartung-design.md, Abschnitt 11) ----------

// Ein Dokument hängt am Objekt und, wenn gewählt, an einer Wohnung oder einem Mietverhältnis. Das Objekt ist `RESTRICT`
// wie bei jeder Wurzel (ein Objekt mit Dokumenten wird nicht gelöscht); NULL nur nach der Übernahme eines gesperrten
// Dokuments, dessen Objekt der eingespielte Stand nicht hat (`keepLocked`, server/src/retention.ts). Wohnung und
// Mietverhältnis sind `SET NULL`: Das Dokument rutscht zum Objekt, `subject_label` nennt den Bezug weiter (das Repository
// setzt ihn beim Lösen, db/documents.ts). Die Arten der Umsatzsteuer (`rechnung`, `e-rechnung`, `dauerrechnung`) stehen
// schon in der Bedingung, damit die Umsatzsteuer keinen Neubau braucht (Entwurf 13). Gerät, Arbeit und Schaden kommen
// mit ihren Tabellen (Entwurf 12.1).
export const DOCUMENT_KINDS = exactly<DocumentKind>()([
  'mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'uebergabeprotokoll', 'schreiben', 'zustellnachweis',
  'kautionsnachweis', 'pruefnachweis', 'angebot', 'versicherung', 'foto', 'notiz', 'sonstiges',
  'rechnung', 'e-rechnung', 'dauerrechnung',
  // Unterlagen (#802, Schritt 0125)
  'kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'energieausweis', 'bescheid', 'abrechnung',
] as const)

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: text('property_id').references(() => properties.id, { onDelete: 'restrict' }),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'set null' }),
    tenancyId: text('tenancy_id').references(() => tenancies.id, { onDelete: 'set null' }),
    subjectLabel: text('subject_label').notNull(),
    kind: text('kind', { enum: DOCUMENT_KINDS }).notNull(),
    date: text('date').notNull(),
    title: text('title').notNull(),
    file: text('file'),
    originalName: text('original_name'),
    mimeType: text('mime_type'),
    sizeBytes: integer('size_bytes'),
    sha256: text('sha256'),
    text: text('text'),
    issuedInvoiceNumber: text('issued_invoice_number'),
    lockedUntil: text('locked_until'),
    lockRule: text('lock_rule'),
    retainUntil: text('retain_until'),
    retainRule: text('retain_rule'),
    inTaxZip: integer('in_tax_zip', { mode: 'boolean' }).notNull(),
    createdAt: text('created_at').notNull(),
    // #801, PR 5 (Schritt 0120): Gerät und Arbeit. **Bewusst ohne Fremdschlüssel**: drizzle-kit setzt bei
    // `ALTER TABLE … ADD` kein `ON DELETE`, ein Verweis hinderte dann das Löschen des Geräts (wie bei den Antworten des
    // Kontoauszugs, Schritt 0110). Das Repository leert beide beim Löschen von Gerät, Arbeit und Wohnung
    // (`detachDocuments` in db/works.ts); ein Verweis ins Leere (Rücksprung) zeigt nirgends hin, `subject_label` nennt
    // den Bezug weiter.
    equipmentId: text('equipment_id'),
    workId: text('work_id'),
    // #801, PR 7 (Schritt 0122): der Schaden, ohne Fremdschlüssel wie Gerät und Arbeit.
    damageId: text('damage_id'),
    // Unterlagen (#802, Schritt 0124, Entwurf 2026-12-05 Abschnitte 6, 7, 11): der eigene Ordner (NULL: direkt im
    // Mietfuchs-Ordner des Bezugs), die Belegnummer (Zähler mit den Belegen in `serial_counter`, nie neu vergeben),
    // „gilt dauerhaft“ mit optionalem Ende und, für Einträge „von Mietfuchs“ (PR 3), der Verweis auf das Erzeugte.
    // `folder_id` ohne Fremdschlüssel wie `equipment_id`: Das Repository leert ihn beim Löschen des Ordners.
    folderId: text('folder_id'),
    serial: integer('serial'),
    permanent: integer('permanent', { mode: 'boolean' }).notNull().default(false),
    validUntil: text('valid_until'),
    generatedRef: text('generated_ref'),
  },
  (t) => [
    uniqueIndex('documents_serial_unique').on(t.serial),
    index('documents_folder_idx').on(t.folderId),
    index('documents_property_idx').on(t.propertyId),
    index('documents_damage_idx').on(t.damageId),
    index('documents_equipment_idx').on(t.equipmentId),
    index('documents_work_idx').on(t.workId),
    index('documents_tenancy_idx').on(t.tenancyId),
    index('documents_unit_idx').on(t.unitId),
    oneOf('documents_kind_known', 'kind', DOCUMENT_KINDS),
    check('documents_date_valid', sql.raw(`"date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    isoDate('documents_locked_until_valid', 'locked_until'),
    isoDate('documents_retain_until_valid', 'retain_until'),
    check('documents_title_valid', sql.raw(`length(trim("title")) BETWEEN 1 AND 200`)),
    // Eine Notiz hat Text und keine Datei, jede andere Art keinen Text und eine Datei, außer einem Eintrag „von
    // Mietfuchs“ (`generated_ref`, Schritt 0125): Er hat zunächst keine Datei, ein dazugelegtes PDF darf folgen.
    // (Abweichung vom Bauplan, der `file IS NULL` genau bei Notiz oder Eintrag verlangte: dann ginge kein PDF dazu.)
    check('documents_note_valid', sql.raw(`("kind" = 'notiz') = ("text" IS NOT NULL) AND ("kind" <> 'notiz' OR "file" IS NULL) AND ("file" IS NOT NULL OR "kind" = 'notiz' OR "generated_ref" IS NOT NULL) AND ("text" IS NULL OR length("text") <= 4000)`)),
    check('documents_permanent_known', sql.raw(`"permanent" IN (0, 1)`)),
    isoDate('documents_valid_until_valid', 'valid_until'),
    check('documents_generated_ref_valid', sql.raw(`"generated_ref" IS NULL OR length("generated_ref") BETWEEN 1 AND 200`)),
    check('documents_serial_positive', sql.raw(`"serial" IS NULL OR "serial" > 0`)),
    notNegative('documents_size_not_negative', 'size_bytes'),
    check('documents_in_tax_zip_known', sql.raw(`"in_tax_zip" IN (0, 1)`)),
    // Sperre und Aufbewahrung je mit ihrer Regel
    check('documents_lock_valid', sql.raw(`("locked_until" IS NULL) = ("lock_rule" IS NULL)`)),
    check('documents_retain_valid', sql.raw(`("retain_until" IS NULL) = ("retain_rule" IS NULL)`)),
  ],
)

// ---------- Unterlagen: eigene Ordner und Belegnummer (#802, Schritt 0124) ----------
//
// Ein eigener Ordner liegt an einer Stelle des Baums (shared/archiveTree.ts): unter einem anderen eigenen Ordner
// (`parent_folder_id`) oder, ohne ihn, direkt im Mietfuchs-Ordner seines Ankers. Der Anker ist das Objekt
// (`property_id`, NULL: ganz oben, gehört zu keinem Objekt) und höchstens eines von Wohnung, Mietverhältnis, Gerät,
// Schaden und Arbeit; ein Unterordner trägt denselben Anker wie sein Elternordner (geprüft in `folderViolations`).
// Nur das Objekt hat einen Fremdschlüssel (RESTRICT wie jede Wurzel): Die übrigen Anker leert bzw. versetzt das
// Repository beim Löschen (Mietverhältnis und Wohnung: Ordner „… (gelöscht)“, Entwurf 5.1a), wie bei
// `documents.equipment_id`. Ein Unterordner fällt mit dem Elternordner (CASCADE); das Löschen eines Ordners über die
// Route hebt Inhalt und Unterordner vorher eine Ebene hoch.
export const documentFolders = sqliteTable(
  'document_folders',
  {
    id: text('id').primaryKey().notNull(),
    parentFolderId: text('parent_folder_id').references((): AnySQLiteColumn => documentFolders.id, { onDelete: 'cascade' }),
    propertyId: text('property_id').references(() => properties.id, { onDelete: 'restrict' }),
    unitId: text('unit_id'),
    tenancyId: text('tenancy_id'),
    equipmentId: text('equipment_id'),
    damageId: text('damage_id'),
    workId: text('work_id'),
    name: text('name').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('document_folders_parent_idx').on(t.parentFolderId),
    index('document_folders_property_idx').on(t.propertyId),
    check('document_folders_name_valid', sql.raw(`length(trim("name")) BETWEEN 1 AND 120`)),
    check('document_folders_parent_valid', sql.raw(`"parent_folder_id" IS NULL OR "parent_folder_id" <> "id"`)),
    // Höchstens ein Anker außer dem Objekt, und keiner ohne Objekt.
    check('document_folders_anchor_valid', sql.raw(`("unit_id" IS NOT NULL) + ("tenancy_id" IS NOT NULL) + ("equipment_id" IS NOT NULL) + ("damage_id" IS NOT NULL) + ("work_id" IS NOT NULL) <= 1`)),
    check('document_folders_property_valid', sql.raw(`"property_id" IS NOT NULL OR ("unit_id" IS NULL AND "tenancy_id" IS NULL AND "equipment_id" IS NULL AND "damage_id" IS NULL AND "work_id" IS NULL)`)),
  ],
)

// Der Zähler der Belegnummer (Entwurf 7.1): eine Zeile, `next` ist die nächste freie Nummer für Dokumente und Belege
// gemeinsam. Eine eigene Tabelle und keine Spalte in `settings`, weil das Speichern der Einstellungen deren Zeile
// löscht und neu einfügt (`writeSettingsIn`) und den Zähler sonst zurücksetzte (Abweichung vom Bauplan).
export const serialCounter = sqliteTable(
  'serial_counter',
  {
    id: integer('id').primaryKey().notNull(),
    next: integer('next').notNull(),
  },
  () => [
    check('serial_counter_id_valid', sql.raw('"id" = 1')),
    check('serial_counter_next_positive', sql.raw('"next" > 0')),
  ],
)

// ---------- Belege aus einem Dokumentenarchiv (#1246) ----------
//
// Welche Dokumente aus Paperless-ngx Mietfuchs schon kennt, damit keines ein zweites Mal kommt, auch wenn der Beleg
// inzwischen gelöscht oder ein Dokument geworden ist. Schlüssel ist die Kennung dort **und** der Zeitpunkt, zu dem es
// dort angelegt wurde: Ein neu aufgesetztes Archiv zählt seine Kennungen wieder ab 1.
// **Nicht im Verlauf** (NOT_JOURNALED in journal.ts): Ein Rücksprung nimmt den Beleg zurück, die Liste bleibt, sonst
// holte der nächste Lauf ihn wieder. `upload` nennt den Beleg im Belegordner, ist aber **kein Dateiverweis** (nicht in
// FILE_COLUMNS): Der Beleg darf fehlen, und die Zeile hält keine Datei am Leben. Adresse und Schlüssel stehen in
// secrets.json.
export const FETCHED_OUTCOMES = ['taken', 'matched', 'refused'] as const

export const fetchedDocuments = sqliteTable(
  'fetched_documents',
  {
    // Aus welchem Paperless-ngx: ein Kürzel der Adresse (`archiveSource`), nicht sie selbst, denn die Datenbank geht ins Backup
    source: text('source').notNull(),
    documentId: integer('document_id').notNull(),
    added: text('added').notNull(),
    title: text('title').notNull(),
    upload: text('upload'),
    sha256: text('sha256').notNull(),
    fetchedAt: text('fetched_at').notNull(),
    // taken: als Beleg übernommen; matched: dieselbe Datei gab es schon; refused: abgelehnt, Grund in `note`
    outcome: text('outcome', { enum: FETCHED_OUTCOMES }).notNull(),
    note: text('note'),
    // Trug beim letzten Lauf das Schlagwort, lässt sich also (wieder) holen
    tagged: integer('tagged', { mode: 'boolean' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.source, t.documentId, t.added] }),
    oneOf('fetched_documents_outcome_known', 'outcome', FETCHED_OUTCOMES),
  ],
)

// ---------- Ausstattung (#801, PR 3) ----------

export const EQUIPMENT_OWNERSHIPS = exactly<EquipmentOwnership>()(['owned', 'rented', 'tenant'] as const)
export const EQUIPMENT_RESPONSIBLES = exactly<EquipmentResponsible>()(['landlord', 'community', 'tenant'] as const)
export const EQUIPMENT_CONDITIONS = exactly<EquipmentCondition>()(['good', 'fair', 'poor'] as const)

// Ein Jahr, ein Monat oder ein Tag: 'JJJJ', 'JJJJ-MM' oder 'JJJJ-MM-TT' (Entwurf 4.1, „Jahr genügt“).
const yearMonthOrDay = (name: string, column: string) =>
  check(name, sql.raw(`"${column}" IS NULL OR "${column}" GLOB '[0-9][0-9][0-9][0-9]' OR "${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' OR "${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`))

// Ein Gerät oder Bauteil am Objekt (`unit_id` NULL: Haus bzw. Gemeinschaftsbereich) oder an einer Wohnung. Die Art
// hat **keine** Bedingung (Entwurf E2): Der Katalog wächst, und eine Datenbank aus einer späteren Fassung soll sich
// öffnen lassen; das Repository nimmt nur bekannte Arten an und liest unbekannte als „Sonstiges“. `answers` ist JSON
// (Fragen des Katalogs, geprüft im Repository). Die Wohnung kaskadiert, das Objekt sperrt; Mietverhältnis, Vorgänger
// und Heizanlage werden beim Löschen leer.
export const equipment = sqliteTable(
  'equipment',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    label: text('label').notNull(),
    quantity: integer('quantity').notNull(),
    manufacturer: text('manufacturer'),
    model: text('model'),
    installedOn: text('installed_on'),
    removedOn: text('removed_on'),
    replacesId: text('replaces_id').references((): AnySQLiteColumn => equipment.id, { onDelete: 'set null' }),
    ownership: text('ownership', { enum: EQUIPMENT_OWNERSHIPS }),
    tenantTenancyId: text('tenant_tenancy_id').references(() => tenancies.id, { onDelete: 'set null' }),
    tenantReimbursed: integer('tenant_reimbursed', { mode: 'boolean' }),
    responsible: text('responsible', { enum: EQUIPMENT_RESPONSIBLES }),
    condition: text('condition', { enum: EQUIPMENT_CONDITIONS }),
    heatingPlantId: text('heating_plant_id').references(() => heatingPlants.id, { onDelete: 'set null' }),
    answers: text('answers'),
    note: text('note'),
    // Energieausweis nur für einzelne Wohnungen (#1074, `equipment_units`), wie `units_limited` der Heizanlage: Ohne die
    // Angabe gälte ein Ausweis nach dem Löschen seiner letzten Wohnung wieder für das ganze Objekt.
    unitsLimited: integer('units_limited', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    index('equipment_property_idx').on(t.propertyId),
    index('equipment_unit_idx').on(t.unitId),
    check('equipment_label_valid', sql.raw(`length(trim("label")) BETWEEN 1 AND 120`)),
    check('equipment_quantity_valid', sql.raw(`typeof("quantity") = 'integer' AND "quantity" BETWEEN 1 AND 999`)),
    yearMonthOrDay('equipment_installed_on_valid', 'installed_on'),
    yearMonthOrDay('equipment_removed_on_valid', 'removed_on'),
    check('equipment_replaces_valid', sql.raw(`"replaces_id" IS NULL OR "replaces_id" <> "id"`)),
    oneOf('equipment_ownership_known', 'ownership', EQUIPMENT_OWNERSHIPS),
    oneOf('equipment_responsible_known', 'responsible', EQUIPMENT_RESPONSIBLES),
    oneOf('equipment_condition_known', 'condition', EQUIPMENT_CONDITIONS),
    check('equipment_tenant_reimbursed_known', sql.raw(`"tenant_reimbursed" IS NULL OR "tenant_reimbursed" IN (0, 1)`)),
    // Angaben zum Mieter nur bei „vom Mieter eingebaut“
    check('equipment_tenant_valid', sql.raw(`"ownership" IS 'tenant' OR ("tenant_tenancy_id" IS NULL AND "tenant_reimbursed" IS NULL)`)),
    check('equipment_answers_is_json', sql.raw(`"answers" IS NULL OR (json_valid("answers") AND json_type("answers") = 'object')`)),
  ],
)

// Die Wohnungen, für die ein Energieausweis gilt (#1074); zählt nur mit `units_limited`.
export const equipmentUnits = sqliteTable(
  'equipment_units',
  {
    equipmentId: text('equipment_id').notNull().references(() => equipment.id, { onDelete: 'cascade' }),
    unitId: text('unit_id').notNull().references(() => units.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.equipmentId, t.unitId] })],
)

// ---------- Prüfungen und eigene Termine (#801, PR 4) ----------

// Abweichung je Prüfpflicht eines Geräts (Entwurf 5.2, E3): Ohne Zeile gilt der Katalog (shared/maintenance/), die
// Pflichten selbst werden nie gespeichert. `duty_key` ohne Bedingung wie die Art des Geräts (Entwurf E2: der Katalog
// wächst); ob er zur Art passt und ob der Abstand gilt, prüft db/dutySettings.ts mit `dutiesOf`. Fällt mit dem Gerät.
export const equipmentDutySettings = sqliteTable(
  'equipment_duty_settings',
  {
    equipmentId: text('equipment_id').notNull().references(() => equipment.id, { onDelete: 'cascade' }),
    dutyKey: text('duty_key').notNull(),
    intervalMonths: integer('interval_months'),
    dueOverride: text('due_override'),
    disabledReason: text('disabled_reason'),
    lastDoneOn: text('last_done_on'),
    lastDueMonth: text('last_due_month'),
    optimizationNeeded: integer('optimization_needed', { mode: 'boolean' }),
  },
  (t) => [
    primaryKey({ columns: [t.equipmentId, t.dutyKey] }),
    check('equipment_duty_settings_key_valid', sql.raw(`length("duty_key") BETWEEN 1 AND 80`)),
    check('equipment_duty_settings_interval_valid', sql.raw(`"interval_months" IS NULL OR (typeof("interval_months") = 'integer' AND "interval_months" BETWEEN 1 AND 240)`)),
    isoDate('equipment_duty_settings_due_override_valid', 'due_override'),
    isoDate('equipment_duty_settings_last_done_on_valid', 'last_done_on'),
    check('equipment_duty_settings_reason_valid', sql.raw(`"disabled_reason" IS NULL OR length(trim("disabled_reason")) BETWEEN 1 AND 200`)),
    check('equipment_duty_settings_due_month_valid', sql.raw(`"last_due_month" IS NULL OR ("last_due_month" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("last_due_month", 6, 2) AS INTEGER) BETWEEN 1 AND 12)`)),
    check('equipment_duty_settings_optimization_known', sql.raw(`"optimization_needed" IS NULL OR "optimization_needed" IN (0, 1)`)),
  ],
)

// Ein eigener Termin (Entwurf 9.2): am Objekt, an einer Wohnung oder einem Gerät, oder für alle Objekte
// (`property_id` NULL, dann ohne Wohnung und Gerät). Das Objekt sperrt (gezählt in `propertyContents`), die Wohnung
// kaskadiert, ein gelöschtes Gerät lässt den Termin am Objekt stehen. `anchor_day`: Tag des ersten Termins, auf den
// ein wiederkehrender Termin nach einem kurzen Monat zurückkehrt.
export const customReminders = sqliteTable(
  'custom_reminders',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: text('property_id').references(() => properties.id, { onDelete: 'restrict' }),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    equipmentId: text('equipment_id').references(() => equipment.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    dueOn: text('due_on').notNull(),
    anchorDay: integer('anchor_day').notNull(),
    repeatMonths: integer('repeat_months'),
    note: text('note'),
    doneOn: text('done_on'),
    // Meldung oder Schaden, für den der Termin steht (#1224). Bewusst ohne Fremdschlüssel (`ALTER TABLE ADD` verlöre
    // `ON DELETE`): `detachDamages` leert ihn, `reminderViolations` prüft das Objekt.
    damageId: text('damage_id'),
  },
  (t) => [
    index('custom_reminders_property_idx').on(t.propertyId),
    index('custom_reminders_unit_idx').on(t.unitId),
    index('custom_reminders_equipment_idx').on(t.equipmentId),
    index('custom_reminders_damage_idx').on(t.damageId),
    check('custom_reminders_title_valid', sql.raw(`length(trim("title")) BETWEEN 1 AND 120`)),
    check('custom_reminders_due_on_valid', sql.raw(`"due_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('custom_reminders_anchor_day_valid', sql.raw(`typeof("anchor_day") = 'integer' AND "anchor_day" BETWEEN 1 AND 31`)),
    check('custom_reminders_repeat_valid', sql.raw(`"repeat_months" IS NULL OR (typeof("repeat_months") = 'integer' AND "repeat_months" BETWEEN 1 AND 120)`)),
    check('custom_reminders_note_valid', sql.raw(`"note" IS NULL OR length("note") <= 2000`)),
    isoDate('custom_reminders_done_on_valid', 'done_on'),
    // Für alle Objekte heißt ohne Wohnung und Gerät; erledigt nur ohne Wiederholung (sonst rückt der Termin weiter).
    check('custom_reminders_scope_valid', sql.raw(`"property_id" IS NOT NULL OR ("unit_id" IS NULL AND "equipment_id" IS NULL)`)),
    check('custom_reminders_done_valid', sql.raw(`"done_on" IS NULL OR "repeat_months" IS NULL`)),
  ],
)

// ---------- Erledigte Arbeiten (#801, PR 5) ----------

export const WORK_KIND_VALUES = exactly<WorkKind>()(['inspection', 'maintenance', 'repair', 'renewal', 'installation', 'other'] as const)

// Eine erledigte Arbeit (Entwurf 6.1) am Objekt, an einer Wohnung oder an einem Gerät. **Kein Betrag** (6.2, E4): Geld
// steht an den Kostenpositionen, die Arbeit verweist über `work_cost_items`. Das Objekt sperrt (gezählt in
// `propertyContents`), die Wohnung kaskadiert wie jedes Kind einer Wohnung, ein gelöschtes Gerät lässt die Arbeit am
// Objekt bzw. an der Wohnung stehen (der Verlauf der Arbeiten bleibt). `duty_key` nur bei Prüfung und Wartung; ob er zum
// Gerät passt, prüft db/works.ts, denn nach dem Löschen des Geräts bleibt er als Angabe stehen.
export const works = sqliteTable(
  'works',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    equipmentId: text('equipment_id').references(() => equipment.id, { onDelete: 'set null' }),
    dutyKey: text('duty_key'),
    kind: text('kind', { enum: WORK_KIND_VALUES }).notNull(),
    doneOn: text('done_on').notNull(),
    contractor: text('contractor'),
    byCommunity: integer('by_community', { mode: 'boolean' }).notNull(),
    description: text('description'),
    note: text('note'),
    // #801, PR 7 (Schritt 0122): der Schaden, zu dem die Arbeit gehört. **Bewusst ohne Fremdschlüssel** wie
    // `documents.work_id` (drizzle-kit setzt bei `ALTER TABLE … ADD` kein `ON DELETE`); das Repository leert ihn beim
    // Löschen des Schadens und der Wohnung (db/damages.ts).
    damageId: text('damage_id'),
  },
  (t) => [
    index('works_property_idx').on(t.propertyId),
    index('works_damage_idx').on(t.damageId),
    index('works_unit_idx').on(t.unitId),
    index('works_equipment_idx').on(t.equipmentId),
    oneOf('works_kind_known', 'kind', WORK_KIND_VALUES),
    check('works_done_on_valid', sql.raw(`"done_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    check('works_duty_valid', sql.raw(`"duty_key" IS NULL OR ("kind" IN ('inspection', 'maintenance') AND length("duty_key") BETWEEN 1 AND 80)`)),
    check('works_contractor_valid', sql.raw(`"contractor" IS NULL OR length(trim("contractor")) BETWEEN 1 AND 120`)),
    check('works_by_community_known', sql.raw(`"by_community" IN (0, 1)`)),
    check('works_description_valid', sql.raw(`"description" IS NULL OR length("description") <= 500`)),
    check('works_note_valid', sql.raw(`"note" IS NULL OR length("note") <= 2000`)),
  ],
)

// Welche Kostenpositionen zu einer Arbeit gehören (Entwurf 6.2): nur der Verweis, beide Seiten `CASCADE` auf die
// Verbindung, nie auf die andere Seite. Eine Position kann zu mehreren Arbeiten gehören (eine Rechnung über zwei
// Wartungen), eine Arbeit zu mehreren Positionen (Wartung und Reparatur auf einer Rechnung).
export const workCostItems = sqliteTable(
  'work_cost_items',
  {
    workId: text('work_id').notNull().references(() => works.id, { onDelete: 'cascade' }),
    costItemId: text('cost_item_id').notNull().references(() => costItems.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.workId, t.costItemId] }),
    index('work_cost_items_cost_item_idx').on(t.costItemId),
  ],
)

// Sammelerledigung (Praxisrunde A, #801, Schritt 0123): Eine Prüfung oder Wartung am Haus erledigt `works.duty_key` für
// jedes Gerät dieser Liste (die Wartungsfirma prüft alle Rauchwarnmelder an einem Tag). Eine Arbeit an einem einzelnen
// Gerät nennt es weiter in `works.equipment_id` und hat hier keine Zeile. Beide Seiten CASCADE: Ein gelöschtes Gerät
// fällt aus der Arbeit, die Arbeit bleibt. Gerät und Arbeit im selben Objekt prüft db/works.ts (`workViolations`).
export const workEquipment = sqliteTable(
  'work_equipment',
  {
    workId: text('work_id').notNull().references(() => works.id, { onDelete: 'cascade' }),
    equipmentId: text('equipment_id').notNull().references(() => equipment.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.workId, t.equipmentId] }),
    index('work_equipment_equipment_idx').on(t.equipmentId),
  ],
)

// ---------- Schäden (#801, PR 7) ----------

export const DAMAGE_CAUSE_VALUES = exactly<DamageCause>()(['wear', 'tenant', 'thirdParty', 'chance', 'unknown'] as const)
export const DAMAGE_INSURANCE_VALUES = exactly<DamageInsurance>()(['none', 'claimed', 'paid', 'refused'] as const)
export const DAMAGE_STATUS_VALUES = exactly<DamageStatus>()(['open', 'commissioned', 'done', 'declined'] as const)

// Ein Schaden (Entwurf 8.1) am Haus, an einer Wohnung oder an einem Gerät. **Kein Betrag** (E4, E30): Kosten sind die
// Positionen der Arbeiten mit `works.damage_id`. Das Objekt sperrt (`propertyContents`), die Wohnung kaskadiert wie
// jedes Kind einer Wohnung, ein gelöschtes Gerät oder Mietverhältnis lässt den Schaden stehen (SET NULL). Dass Gerät,
// Wohnung und Mietverhältnis zusammenpassen, prüft db/damages.ts.
export const damages = sqliteTable(
  'damages',
  {
    id: text('id').primaryKey().notNull(),
    propertyId: propertyRef(),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'cascade' }),
    equipmentId: text('equipment_id').references(() => equipment.id, { onDelete: 'set null' }),
    tenancyId: text('tenancy_id').references(() => tenancies.id, { onDelete: 'set null' }),
    noticedOn: text('noticed_on').notNull(),
    reportedBy: text('reported_by'),
    title: text('title').notNull(),
    description: text('description'),
    cause: text('cause', { enum: DAMAGE_CAUSE_VALUES }).notNull(),
    insurance: text('insurance', { enum: DAMAGE_INSURANCE_VALUES }),
    status: text('status', { enum: DAMAGE_STATUS_VALUES }).notNull(),
    doneOn: text('done_on'),
    // #893 (Schritt 0152): `request` ist eine Meldung, NULL ein Schaden. Die Bedingung `damages_kind_known` kam mit dem
    // Neubau in 0153 (zusammen mit dem Stand `declined`), getrennt wie 0085/0086.
    kind: text('kind', { enum: ['request'] }),
    // #901: wer beauftragt ist. Ohne Bedingung, damit die Tabelle nicht neu gebaut wird; die Länge prüft damages.ts.
    contractor: text('contractor'),
  },
  (t) => [
    index('damages_property_idx').on(t.propertyId),
    index('damages_unit_idx').on(t.unitId),
    index('damages_equipment_idx').on(t.equipmentId),
    index('damages_tenancy_idx').on(t.tenancyId),
    oneOf('damages_cause_known', 'cause', DAMAGE_CAUSE_VALUES),
    oneOf('damages_insurance_known', 'insurance', DAMAGE_INSURANCE_VALUES),
    oneOf('damages_status_known', 'status', DAMAGE_STATUS_VALUES),
    check('damages_kind_known', sql.raw(`"kind" IS NULL OR "kind" = 'request'`)),
    check('damages_noticed_on_valid', sql.raw(`"noticed_on" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`)),
    isoDate('damages_done_on_valid', 'done_on'),
    check('damages_done_valid', sql.raw(`"done_on" IS NULL OR "status" = 'done'`)),
    check('damages_title_valid', sql.raw(`length(trim("title")) BETWEEN 1 AND 120`)),
    check('damages_reported_by_valid', sql.raw(`"reported_by" IS NULL OR length(trim("reported_by")) BETWEEN 1 AND 120`)),
    check('damages_description_valid', sql.raw(`"description" IS NULL OR length("description") <= 2000`)),
  ],
)

// ---------- Darlehen (#1148, Schritt 3, Schritt 0178) ----------
//
// Regeln in db/loans.ts und shared/loans.ts. **Ein Darlehen gehört keinem Objekt**, deshalb steht an `loans` keines; wohin
// es zählt, sagen `loan_splits` (Stufe „gültig ab“) und `loan_parts`. Der Rest zum Darlehensbetrag ist „privat oder nicht
// zugeordnet“ und wird gerechnet, nie gespeichert. Überall heißt NULL „keine Angabe“, nie null Euro.

export const LOAN_TERM_KIND_VALUES = exactly<LoanTermKind>()(['annuity', 'linear', 'bullet'] as const)
export const LOAN_REPAYMENT_KIND_VALUES = exactly<LoanRepaymentKind>()(['extra', 'grant', 'payoff'] as const)
const loanRef = () => text('loan_id').notNull().references(() => loans.id, { onDelete: 'cascade' })
const wholeCents = (name: string, column: string, condition: string) =>
  check(name, sql.raw(`"${column}" IS NULL OR (typeof("${column}") = 'integer' AND "${column}" ${condition} AND "${column}" <= 100000000000)`))

export const loans = sqliteTable(
  'loans',
  {
    id: text('id').primaryKey().notNull(),
    label: text('label').notNull(),
    lender: text('lender'),
    iban: text('iban'),
    // Der ursprüngliche Darlehensbetrag; nötig, sobald aufgeteilt ist (db/loans.ts)
    amountCents: integer('amount_cents'),
    paidOutOn: text('paid_out_on'),
    // Tag der ersten vollen Rate, nur für die Schätzung
    firstPaymentOn: text('first_payment_on'),
    endsOn: text('ends_on'),
    note: text('note'),
  },
  () => [
    check('loans_label_valid', sql.raw(`length(trim("label")) BETWEEN 1 AND 120`)),
    check('loans_lender_valid', sql.raw(`"lender" IS NULL OR length(trim("lender")) BETWEEN 1 AND 120`)),
    wholeCents('loans_amount_valid', 'amount_cents', '> 0'),
    isoDate('loans_paid_out_on_valid', 'paid_out_on'),
    isoDate('loans_first_payment_on_valid', 'first_payment_on'),
    check('loans_first_payment_order_valid', sql.raw(`"paid_out_on" IS NULL OR "first_payment_on" IS NULL OR "first_payment_on" >= "paid_out_on"`)),
    isoDate('loans_ends_on_valid', 'ends_on'),
    check('loans_term_valid', sql.raw(`"paid_out_on" IS NULL OR "ends_on" IS NULL OR "ends_on" >= "paid_out_on"`)),
    check('loans_note_valid', sql.raw(`"note" IS NULL OR length("note") <= 2000`)),
  ],
)

// Eine Stufe der Aufteilung; `valid_from` NULL ist die erste, von Anfang an. Ohne Teile ist alles privat (nach Verkauf).
export const loanSplits = sqliteTable(
  'loan_splits',
  {
    id: text('id').primaryKey().notNull(),
    loanId: loanRef(),
    validFrom: text('valid_from'),
  },
  (t) => [
    uniqueIndex('loan_splits_loan_from_idx').on(t.loanId, t.validFrom),
    isoDate('loan_splits_valid_from_valid', 'valid_from'),
  ],
)

// Ein Teil einer Stufe, in Euro des ursprünglichen Betrags; `amount_cents` NULL heißt das ganze Darlehen (dann der einzige
// Teil). Das Objekt sperrt (gezählt in `propertyContents`). Die Wohnung sperrt ebenso: Beim Löschen legt `releaseLoanUnit`
// ihren Teil vorher auf das Objekt; mit SET NULL stünden dort zwei Teile desselben Objekts.
export const loanParts = sqliteTable(
  'loan_parts',
  {
    id: text('id').primaryKey().notNull(),
    splitId: text('split_id').notNull().references(() => loanSplits.id, { onDelete: 'cascade' }),
    propertyId: propertyRef(),
    unitId: text('unit_id').references(() => units.id, { onDelete: 'restrict' }),
    amountCents: integer('amount_cents'),
  },
  (t) => [
    index('loan_parts_split_idx').on(t.splitId),
    index('loan_parts_property_idx').on(t.propertyId),
    index('loan_parts_unit_idx').on(t.unitId),
    wholeCents('loan_parts_amount_valid', 'amount_cents', '> 0'),
  ],
)

// Konditionen als Stufen „gültig ab“ (NULL: von Anfang an), alles freiwillig. Schritt 3 fragt nur `fixed_until`; Sollzins
// (Tausendstel Prozent), Monatsrate und Art der Tilgung liest erst die Schätzung.
export const loanTerms = sqliteTable(
  'loan_terms',
  {
    id: text('id').primaryKey().notNull(),
    loanId: loanRef(),
    validFrom: text('valid_from'),
    rateMilli: integer('rate_milli'),
    // Bei `linear` die feste Tilgung ohne Zinsen, sonst Zins und Tilgung zusammen
    paymentCents: integer('payment_cents'),
    repaymentKind: text('repayment_kind', { enum: LOAN_TERM_KIND_VALUES }),
    fixedUntil: text('fixed_until'),
  },
  (t) => [
    uniqueIndex('loan_terms_loan_from_idx').on(t.loanId, t.validFrom),
    isoDate('loan_terms_valid_from_valid', 'valid_from'),
    check('loan_terms_rate_valid', sql.raw(`"rate_milli" IS NULL OR (typeof("rate_milli") = 'integer' AND "rate_milli" BETWEEN 0 AND 100000)`)),
    wholeCents('loan_terms_payment_valid', 'payment_cents', '>= 0'),
    oneOf('loan_terms_repayment_kind_known', 'repayment_kind', LOAN_TERM_KIND_VALUES),
    isoDate('loan_terms_fixed_until_valid', 'fixed_until'),
  ],
)

// Die Werte aus dem Jahresauszug der Bank: `principal_cents` ohne Sondertilgung und Zuschuss, `balance_cents` am 31.12.
export const loanYears = sqliteTable(
  'loan_years',
  {
    loanId: loanRef(),
    year: integer('year').notNull(),
    interestCents: integer('interest_cents'),
    principalCents: integer('principal_cents'),
    balanceCents: integer('balance_cents'),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.year] }),
    check('loan_years_year_valid', sql.raw(`typeof("year") = 'integer' AND "year" BETWEEN 1950 AND 2200`)),
    wholeCents('loan_years_interest_valid', 'interest_cents', '>= 0'),
    wholeCents('loan_years_principal_valid', 'principal_cents', '>= 0'),
    wholeCents('loan_years_balance_valid', 'balance_cents', '>= 0'),
    check('loan_years_values_complete', sql.raw(`"interest_cents" IS NOT NULL OR "principal_cents" IS NOT NULL OR "balance_cents" IS NOT NULL`)),
  ],
)

// Sondertilgungen, Tilgungszuschüsse und Ablösungen, einzeln mit Tag. Geld fließt nur bei einer Sondertilgung
// (shared/loans.ts). `new_loan_id` nennt bei einer Ablösung freiwillig das neue Darlehen; mit ihm fällt nur der Verweis weg.
export const loanRepayments = sqliteTable(
  'loan_repayments',
  {
    id: text('id').primaryKey().notNull(),
    loanId: loanRef(),
    kind: text('kind', { enum: LOAN_REPAYMENT_KIND_VALUES }).notNull(),
    date: text('date').notNull(),
    amountCents: integer('amount_cents').notNull(),
    newLoanId: text('new_loan_id').references(() => loans.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('loan_repayments_loan_idx').on(t.loanId),
    index('loan_repayments_new_loan_idx').on(t.newLoanId),
    check('loan_repayments_new_loan_valid', sql.raw(`"new_loan_id" IS NULL OR ("kind" = 'payoff' AND "new_loan_id" <> "loan_id")`)),
    oneOf('loan_repayments_kind_known', 'kind', LOAN_REPAYMENT_KIND_VALUES),
    dayCheck('loan_repayments_date_valid', 'date'),
    wholeCents('loan_repayments_amount_valid', 'amount_cents', '> 0'),
  ],
)

// Belege aus `uploads/` am Darlehen: mit Jahr der Jahresauszug, ohne Jahr etwa der Vertrag. Ein Beleg und kein Dokument,
// damit dieselbe Datei ohne zweites Hochladen auch an der Zinsposition hängen kann. Ohne Fremdschlüssel auf `uploads` wie
// `cost_items.invoice_file`: Einem alten Beleg darf die Zeile fehlen.
export const loanFiles = sqliteTable(
  'loan_files',
  {
    loanId: loanRef(),
    file: text('file').notNull(),
    year: integer('year'),
  },
  (t) => [
    primaryKey({ columns: [t.loanId, t.file] }),
    index('loan_files_file_idx').on(t.file),
    check('loan_files_file_valid', sql.raw(`length("file") > 0`)),
    check('loan_files_year_valid', sql.raw(`"year" IS NULL OR (typeof("year") = 'integer' AND "year" BETWEEN 1950 AND 2200)`)),
  ],
)

// Zuordnung einer Kostenposition zur Finanzierung (Schritt 4, Schritt 0179), höchstens eine Zeile je Position. Eigene Tabelle
// statt einer Spalte an `cost_items`, damit Steuer und Abrechnung sie nicht lesen. Mit dem Darlehen fällt die Zuordnung der
// Zinsen weg; bei `other` leert `removeLoan` vorher nur den Verweis, denn die Kosten bleiben welche der Finanzierung.
export const FINANCING_DECISIONS = exactly<FinancingDecision>()(['interest', 'other', 'none'] as const)
export const costItemFinancing = sqliteTable(
  'cost_item_financing',
  {
    costItemId: text('cost_item_id')
      .primaryKey()
      .notNull()
      .references(() => costItems.id, { onDelete: 'cascade' }),
    decision: text('decision', { enum: FINANCING_DECISIONS }).notNull(),
    loanId: text('loan_id').references(() => loans.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('cost_item_financing_loan_idx').on(t.loanId),
    oneOf('cost_item_financing_decision_known', 'decision', FINANCING_DECISIONS),
    check('cost_item_financing_loan_valid', sql.raw(`("decision" = 'interest' AND "loan_id" IS NOT NULL) OR "decision" = 'other' OR ("decision" = 'none' AND "loan_id" IS NULL)`)),
  ],
)

// Dienstleister (#901), für den ganzen Bestand. **Ohne Verweis von Arbeit und Schaden**: Dort steht der Name als Text, gleich
// ist, was `contractorKey` (shared/contractors.ts) gleich macht. Dass ein Name nur einmal vorkommt, prüft db/contractors.ts.
export const contractors = sqliteTable(
  'contractors',
  {
    id: text('id').primaryKey().notNull(),
    name: text('name').notNull(),
    trade: text('trade'),
    contactPerson: text('contact_person'),
    address: text('address'),
    phone: text('phone'),
    emergencyPhone: text('emergency_phone'),
    email: text('email'),
    customerNumber: text('customer_number'),
    note: text('note'),
  },
  () => [check('contractors_name_valid', sql.raw(`length(trim("name")) BETWEEN 1 AND 120`))],
)

// ---------- Umsatzsteuer (#316, Stufe 1, Schritt 0129) ----------
//
// Die Spezifikation docs/superpowers/specs/2026-11-29-umsatzsteuer-design.md, 5.2 bis 5.6; Plan E2, E23. Gelesen wird
// nur über shared/vat.ts (`vatTreatmentAt`), aufgelöst im Schnappschuss.

export const LANDLORD_VAT_STATUSES = exactly<LandlordVatStatus>()(['none', 'smallBusiness', 'regular'] as const)
export const VAT_TREATMENTS = exactly<VatTreatmentKind>()(['exempt', 'parking', 'opted'] as const)
export const VAT_ON_TOP = exactly<VatOnTop>()(['yes', 'no', 'unknown'] as const)
export const VAT_END_REASONS = exactly<VatEndReason>()(['usageLeft', 'withdrawn', 'contractEnd', 'misentered'] as const)
export const VAT_CONFIRMATION_ANSWERS = exactly<'yes' | 'partial' | 'no'>()(['yes', 'partial', 'no'] as const)
export const PREPAYMENT_INVOICED_ANSWERS = exactly<'yes' | 'no' | 'unknown'>()(['yes', 'no', 'unknown'] as const)
export const PREPAYMENT_INVOICED_SCOPES = exactly<'all' | 'heating'>()(['all', 'heating'] as const)
export const AMOUNTS_BASES = exactly<'gross' | 'net'>()(['gross', 'net'] as const)
export const INVOICE_KINDS = exactly<InvoiceKind>()(['B', 'H', 'D', 'K'] as const)

const monthCheck = (name: string, column: string) =>
  check(name, sql.raw(`"${column}" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]' AND CAST(substr("${column}", 6, 2) AS INTEGER) BETWEEN 1 AND 12`))

// Status des Vermieters ab Tag (Einstellungen). Eigene Tabelle mit `from` als Schlüssel (E23): Zwei Stufen am selben Tag
// gibt es nicht. Ohne Zeile gilt `none`, das bisherige Verhalten.
export const vatStatus = sqliteTable(
  'vat_status',
  {
    from: text('from').primaryKey().notNull(),
    status: text('status', { enum: LANDLORD_VAT_STATUSES }).notNull(),
  },
  () => [
    oneOf('vat_status_status_known', 'status', LANDLORD_VAT_STATUSES),
    dayCheck('vat_status_from_valid', 'from'),
  ],
)

// Status ab Tag für ein Objekt mit eigenem Status (`properties.own_vat_entity`, E6, E23); fällt mit dem Objekt.
export const propertyVatStatus = sqliteTable(
  'property_vat_status',
  {
    propertyId: text('property_id')
      .notNull()
      .references(() => properties.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    status: text('status', { enum: LANDLORD_VAT_STATUSES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.propertyId, t.from] }),
    oneOf('property_vat_status_status_known', 'status', LANDLORD_VAT_STATUSES),
    dayCheck('property_vat_status_from_valid', 'from'),
  ],
)

// Die Steuerstaffel eines Mietverhältnisses ab Monat (`TenancyVatStep`). `amounts_basis` 'gross' heißt: Die Beträge der
// Staffeln sind brutto erfasst wie bisher, der Umstieg (15.11) ist nicht bestätigt; dann kommt keine Steuer hinzu
// (E21). Ein Grund für das Ende nur bei `exempt`, die Zustimmung des Finanzamts nur bei der Rücknahme (15.16) und bei
// `misentered` (N2: eine ausgewiesene Steuer gilt als Option, UStAE 9.1 Abs. 3 Satz 7; ihre Berichtigung ist eine Rücknahme).
export const tenancyVat = sqliteTable(
  'tenancy_vat',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    treatment: text('treatment', { enum: VAT_TREATMENTS }).notNull(),
    onTop: text('on_top', { enum: VAT_ON_TOP }).notNull(),
    amountsBasis: text('amounts_basis', { enum: AMOUNTS_BASES }).notNull().default('gross'),
    optedAreaM2: real('opted_area_m2'),
    endReason: text('end_reason', { enum: VAT_END_REASONS }),
    // Tag der Zustimmung des Finanzamts zur Rücknahme (§ 14c Abs. 1 Satz 3 UStG). Bewusst nicht `consent_…`: Es ist keine
    // Zustimmung des Nutzers, die ein Rücksprung schützen müsste (CONSENT_COLUMNS, trash.test.ts).
    consentOn: text('approved_on'),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.from] }),
    monthCheck('tenancy_vat_from_valid', 'from'),
    oneOf('tenancy_vat_treatment_known', 'treatment', VAT_TREATMENTS),
    oneOf('tenancy_vat_on_top_known', 'on_top', VAT_ON_TOP),
    oneOf('tenancy_vat_amounts_basis_known', 'amounts_basis', AMOUNTS_BASES),
    oneOf('tenancy_vat_end_reason_known', 'end_reason', VAT_END_REASONS),
    notNegative('tenancy_vat_opted_area_not_negative', 'opted_area_m2'),
    check('tenancy_vat_end_reason_valid', sql.raw(`"end_reason" IS NULL OR "treatment" = 'exempt'`)),
    check('tenancy_vat_approval_valid', sql.raw(`"approved_on" IS NULL OR ("end_reason" IS NOT NULL AND "end_reason" IN ('withdrawn', 'misentered'))`)),
    isoDate('tenancy_vat_approved_on_valid', 'approved_on'),
  ],
)

// Die jährliche Bestätigung der Nutzung (Frage 3). `partial` gehört zur Teiloption (Stufe 2); das Repository nimmt es in
// Stufe 1 nicht an (E4), die Datenbank kennt es schon.
export const tenancyVatConfirmations = sqliteTable(
  'tenancy_vat_confirmations',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    year: integer('year').notNull(),
    answer: text('answer', { enum: VAT_CONFIRMATION_ANSWERS }).notNull(),
    areaM2: real('area_m2'),
    confirmedOn: text('confirmed_on').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.year] }),
    oneOf('tenancy_vat_confirmations_answer_known', 'answer', VAT_CONFIRMATION_ANSWERS),
    check('tenancy_vat_confirmations_year_valid', sql.raw('"year" BETWEEN 1900 AND 2200')),
    notNegative('tenancy_vat_confirmations_area_not_negative', 'area_m2'),
    dayCheck('tenancy_vat_confirmations_confirmed_on_valid', 'confirmed_on'),
  ],
)

// Ob über die Vorauszahlungen Rechnungen bestehen (Frage 10, § 14 Abs. 5 Satz 2 UStG), ab Monat, je Umfang (E27).
export const tenancyPrepaymentInvoiced = sqliteTable(
  'tenancy_prepayment_invoiced',
  {
    tenancyId: text('tenancy_id')
      .notNull()
      .references(() => tenancies.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    scope: text('scope', { enum: PREPAYMENT_INVOICED_SCOPES }).notNull().default('all'),
    answer: text('answer', { enum: PREPAYMENT_INVOICED_ANSWERS }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenancyId, t.scope, t.from] }),
    monthCheck('tenancy_prepayment_invoiced_from_valid', 'from'),
    oneOf('tenancy_prepayment_invoiced_scope_known', 'scope', PREPAYMENT_INVOICED_SCOPES),
    oneOf('tenancy_prepayment_invoiced_answer_known', 'answer', PREPAYMENT_INVOICED_ANSWERS),
  ],
)

// Das Archiv ausgestellter Rechnungen (E8, E9). **Nur anfügbar**: Das Repository (db/issuedInvoices.ts) kennt kein
// UPDATE und kein DELETE; Rücksprung und Einspielen stellen gesperrte Zeilen wieder her (`LOCKED_TABLES`,
// server/src/retention.ts). **Ohne Fremdschlüssel** (Muster `documents.equipment_id`): Eine Rechnung überlebt das
// Löschen von Objekt und Mietverhältnis; die Angaben dazu stehen im Rechnungsmodell (`model`, JSON) mit Fingerabdruck.
export const issuedInvoices = sqliteTable(
  'issued_invoices',
  {
    number: text('number').primaryKey().notNull(),
    kind: text('kind', { enum: INVOICE_KINDS }).notNull(),
    propertyId: text('property_id').notNull(),
    tenancyId: text('tenancy_id').notNull(),
    period: text('period').notNull(),
    plantId: text('plant_id'),
    issuedAt: text('issued_at').notNull(),
    corrects: text('corrects'),
    reason: text('reason'),
    fingerprint: text('fingerprint').notNull(),
    model: text('model').notNull(),
    eInvoice: integer('e_invoice', { mode: 'boolean' }).notNull(),
    lockedUntil: text('locked_until').notNull(),
    lockRule: text('lock_rule').notNull(),
  },
  (t) => [
    index('issued_invoices_tenancy_idx').on(t.tenancyId, t.period),
    oneOf('issued_invoices_kind_known', 'kind', INVOICE_KINDS),
    dayCheck('issued_invoices_locked_until_valid', 'locked_until'),
    check('issued_invoices_model_is_json', sql.raw('json_valid("model")')),
    check('issued_invoices_e_invoice_known', sql.raw('"e_invoice" IN (0, 1)')),
    check('issued_invoices_corrects_valid', sql.raw(`("kind" = 'K') = ("corrects" IS NOT NULL)`)),
    check('issued_invoices_fingerprint_valid', sql.raw(`length("fingerprint") = 64`)),
  ],
)

// Die Schätzung des Betriebsstroms (#891), eine Zeile je Anlage und Heizperiode: was die Karte „Betriebsstrom“ zuletzt
// gebucht hat, als Vorlage fürs Wiederöffnen und fürs Vorbelegen der nächsten Heizperiode. Keine Rechnung liest sie; die
// Zahlen stehen an den Positionen. Mit der Anlage fällt sie; wird der Abzug oder die Stromrechnung gelöscht, bleibt sie
// ohne Verweis stehen (SET NULL), damit die Geräte fürs nächste Jahr bleiben.
export const operatingPowerEstimates = sqliteTable(
  'operating_power_estimates',
  {
    id: text('id').primaryKey().notNull(),
    plantId: text('plant_id')
      .notNull()
      .references(() => heatingPlants.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    method: text('method', { enum: OPERATING_POWER_METHODS }).notNull(),
    generalItemId: text('general_item_id').references((): AnySQLiteColumn => costItems.id, { onDelete: 'set null' }),
    deductionId: text('deduction_id').references((): AnySQLiteColumn => costItems.id, { onDelete: 'set null' }),
    billKwh: real('bill_kwh'),
    heatingDays: integer('heating_days'),
    measuredKwh: real('measured_kwh'),
    ownCents: integer('own_cents'),
    basis: text('basis'),
  },
  (t) => [
    uniqueIndex('operating_power_estimates_plant_period').on(t.plantId, t.period),
    index('operating_power_estimates_deduction_idx').on(t.deductionId),
    index('operating_power_estimates_general_idx').on(t.generalItemId),
    oneOf('operating_power_estimates_method_known', 'method', OPERATING_POWER_METHODS),
    periodKeyCheck('operating_power_estimates_period_valid', 'period'),
  ],
)

// Die Geräte einer Schätzung (#891) in der Reihenfolge der Karte (`position`). `days` leer heißt die Heiztage.
export const operatingPowerDevices = sqliteTable(
  'operating_power_devices',
  {
    estimateId: text('estimate_id')
      .notNull()
      .references(() => operatingPowerEstimates.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    label: text('label').notNull(),
    watts: real('watts').notNull(),
    hoursPerDay: real('hours_per_day').notNull(),
    days: integer('days'),
  },
  (t) => [
    primaryKey({ columns: [t.estimateId, t.position] }),
    check('operating_power_devices_watts_positive', sql.raw('"watts" > 0')),
    check('operating_power_devices_hours_valid', sql.raw('"hours_per_day" > 0 AND "hours_per_day" <= 24')),
    check('operating_power_devices_days_valid', sql.raw('"days" BETWEEN 1 AND 366')),
  ],
)

// Freie Briefe (#1226). Vorlagen gelten für alle Objekte, je Empfängerart (Mieter, Dienstleister); dass ein Name je Art nur
// einmal vorkommt, prüft db/freeLetters.ts. `filed_letters` hält den Brief zu einem Eintrag der Unterlagen, wie er gedruckt
// wurde; er geht mit dem Eintrag.
export const freeLetterTemplates = sqliteTable(
  'free_letter_templates',
  {
    id: text('id').primaryKey().notNull(),
    audience: text('audience', { enum: FREE_LETTER_AUDIENCES }).notNull(),
    name: text('name').notNull(),
    subject: text('subject').notNull(),
    salutation: text('salutation').notNull(),
    body: text('body').notNull(),
    greeting: text('greeting').notNull(),
  },
  () => [
    oneOf('free_letter_templates_audience_known', 'audience', FREE_LETTER_AUDIENCES),
    check('free_letter_templates_name_valid', sql.raw(`length(trim("name")) BETWEEN 1 AND 80`)),
  ],
)
export const filedLetters = sqliteTable(
  'filed_letters',
  {
    documentId: text('document_id').primaryKey().notNull().references(() => documents.id, { onDelete: 'cascade' }),
    content: text('content', { mode: 'json' }).$type<FiledLetterContent>().notNull(),
  },
  () => [check('filed_letters_content_valid', sql.raw(`json_valid("content") AND json_type("content") = 'object'`))],
)

// Gespeicherte Ansichten der Seite „Berichte“ (#1147), für alle Objekte zusammen. **Ohne Fremdschlüssel**: Die gewählten Objekte
// stehen in `settings`; ein gelöschtes nennt die Ansicht beim Öffnen, statt mit ihm zu verschwinden. Dass ein Name nur einmal
// vorkommt, prüft reportViews.ts (Groß und Klein auch bei Umlauten, das kann SQLite nicht).
export const reportViews = sqliteTable(
  'report_views',
  {
    id: text('id').primaryKey().notNull(),
    name: text('name').notNull(),
    report: text('report').notNull(),
    settings: text('settings', { mode: 'json' }).$type<ReportViewSettings>().notNull(),
  },
  () => [
    check('report_views_name_valid', sql.raw(`length(trim("name")) BETWEEN 1 AND 80`)),
    check('report_views_report_valid', sql.raw(`length("report") BETWEEN 1 AND 60`)),
    check('report_views_settings_valid', sql.raw(`json_valid("settings") AND json_type("settings") = 'object' AND length("settings") <= 100000`)),
  ],
)

// Was andere Programme über die Schnittstelle geschickt haben (#1247): je Zugang und Kennung der Sendung eine Zeile, damit
// eine Wiederholung dieselbe Antwort bekommt und nichts ein zweites Mal anlegt (sendings.ts). Geschrieben in derselben
// Transaktion wie die Ablesung oder der Beleg. **Nicht im Journal** (`NOT_JOURNALED`): Nimmt der Vermieter die Ablesung zurück,
// bleibt die Zeile, und die nächste Wiederholung legt sie nicht still wieder an. `record_id` ohne Fremdschlüssel, denn der
// Datensatz darf weg sein. Aufgeräumt mit dem Journal.
export const API_SENDING_KINDS = ['reading', 'receipt'] as const
export const apiSendings = sqliteTable(
  'api_sendings',
  {
    keyId: text('key_id').notNull(),
    sendingId: text('sending_id').notNull(),
    kind: text('kind', { enum: API_SENDING_KINDS }).notNull(),
    // Prüfwert des Inhalts: Dieselbe Kennung mit anderem Inhalt ist ein Fehler des Absenders
    fingerprint: text('fingerprint').notNull(),
    // Die Ablesung oder der Name der Belegdatei
    recordId: text('record_id').notNull(),
    answer: text('answer', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    at: text('at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.keyId, t.sendingId] }),
    oneOf('api_sendings_kind_known', 'kind', API_SENDING_KINDS),
    check('api_sendings_sending_id_valid', sql.raw(`length("sending_id") BETWEEN 1 AND 100`)),
    check('api_sendings_answer_valid', sql.raw(`json_valid("answer") AND json_type("answer") = 'object'`)),
  ],
)
