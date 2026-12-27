// Hält Schema und Datenmodell zusammen, und prüft die Zusicherungen an einer echten Datenbank.
//
// Zwei Ebenen, und beide werden gebraucht:
//
//   Zur Übersetzungszeit  Die Spalten einer Tabelle und die Felder des Domänentyps aus
//                         shared/types.ts müssen einander entsprechen. Das kostet zur Laufzeit
//                         nichts und schlägt fehl, sobald jemand nur eine Seite ändert. Nötig
//                         ist es, weil die Domänentypen bewusst von Hand geschrieben bleiben:
//                         Der Browser benutzt sie und darf von Drizzle nichts wissen.
//   Zur Laufzeit          Dass die erzeugte Migration wirklich anwendbar ist und die
//                         Fremdschlüssel, Prüfbedingungen und Primärschlüssel tatsächlich
//                         greifen. Ein Schema, das nur gut aussieht, hilft niemandem.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { SavedReportView, LandlordVatStep, PrepaymentInvoicedStep, TenancyVatStep, VatConfirmation, AiSettings, AiSlot, Co2Refund, Co2Statement, DegreeDayValue, FrozenFuelCarry, FuelDelivery, FuelDeliveryPart, Co2TenantRelief, CostItem, HeatingEstimate, HeatingPeriodData, HeatingPlant, HeatingPlantUnit, HeatingPrepaymentOverride, InterimGap, MonthlyInfoRow, SelfSpanRange, SeparateSpan, PeriodKey, PeriodRules, Meter, MeterRest, MeterRestTarget, Payment, PersonEntry, PrepaymentEntry, Reading, RentEntry, RentIncrease, RentIndexValue, StoredDocument, DocumentFolder, Equipment, EquipmentDutySetting, CustomReminder, Work, Damage, Loan, LoanFile, LoanPart, ItemFinancing, LoanRepayment, LoanSplit, LoanTerm, LoanYear, Settings, Tenancy, Unit, UnitKindChange, UsageChange, ExternalBasis, UploadInfo, StoredAssessment, StoredAssessmentLine } from '../../shared/types.ts'
import type { ClosedSettlement } from '../src/store.ts'
import { applyMigrations, connect, loadMigrations } from '../src/db/client.ts'
import * as schema from '../src/db/schema.ts'
import { UNIT_USAGES as SHARED_UNIT_USAGES } from '../../shared/unitUsage.ts'
import { UNIT_KINDS as SHARED_UNIT_KINDS } from '../../shared/unitKind.ts'
import type { SnapshotFuelDelivery, SnapshotHeatingPeriodRow, SnapshotHeatingPlant } from '../src/snapshot.ts'

// ---------- Ebene 1: Schema und Datenmodell ----------

// Beidseitige Gleichheit. `[A] extends [B]` statt `A extends B`, damit ein Vereinigungstyp
// nicht aufgeteilt und stückweise geprüft wird.
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

// Der Anker: Nur `true` ist zulässig. Steht dort `false`, nennt der Übersetzer die Zeile.
type Assert<T extends true> = T

// Passt der Wert einer Spalte in das Feld des Domänentyps? NULL in der Datenbank und ein
// fehlendes Feld im Modell meinen dasselbe („nicht gesetzt"), deshalb wird beides für den
// Vergleich der *Werte* abgezogen. Passt etwas nicht, steht statt `true` ein Objekt da, das den
// Namen der Spalte und beide Typen nennt. So sagt die Fehlermeldung, worum es geht.
type ValuesFit<Row, Domain> = {
  [K in keyof Row & keyof Domain]: Exclude<Row[K], null> extends Exclude<Domain[K], null | undefined>
    ? true
    : { spalte: K; inDerDatenbank: Row[K]; imModell: Domain[K] }
}[keyof Row & keyof Domain]

// Die Nullbarkeit selbst prüft der Wertevergleich oben gerade **nicht**, weil er sie abzieht.
// Sie ist aber die Hälfte der Zusicherung: Eine Spalte, die NULL zulässt, obwohl das Modell das
// Feld für verpflichtend hält, liefert der Anwendung irgendwann ein `null`, mit dem sie nicht
// rechnet. Umgekehrt zwingt ein `NOT NULL` auf einem Feld, das im Modell fehlen darf, den
// Aufrufer zu einem Wert, den es gar nicht gibt.
//
// Verglichen wird deshalb ausdrücklich, ob beide Seiten dasselbe über „darf fehlen" sagen: in
// der Datenbank `null`, im Modell ein optionales Feld (`undefined`) oder ein ausdrückliches
// `null`, wie es `CostItem.directUnitId` führt.
type NullableColumns<Row> = { [K in keyof Row]-?: null extends Row[K] ? K : never }[keyof Row]
type OptionalFields<Domain> = {
  [K in keyof Domain]-?: undefined extends Domain[K] ? K : null extends Domain[K] ? K : never
}[keyof Domain]

type NullabilityFits<Row, Domain> = Equals<NullableColumns<Row>, OptionalFields<Domain>> extends true
  ? true
  : {
      nurInDerDatenbankNullbar: Exclude<NullableColumns<Row>, OptionalFields<Domain>>
      nurImModellOptional: Exclude<OptionalFields<Domain>, NullableColumns<Row>>
    }

// Die drei Prüfungen je Tabelle: gleiche Namen, passende Werte, gleiche Nullbarkeit.
type Matches<Row, Domain> = Equals<keyof Row, keyof Domain> extends true
  ? Equals<ValuesFit<Row, Domain>, true> extends true
    ? NullabilityFits<Row, Domain>
    : Equals<ValuesFit<Row, Domain>, true>
  : { spaltenFehlen: Exclude<keyof Domain, keyof Row>; spaltenZuViel: Exclude<keyof Row, keyof Domain> }

// --- Wohnungen ---
// Die Zählertypen ohne Anschluss (#117), die ortsübliche Miete (#257) und die Nutzungswechsel (#259) stehen in eigenen Tabellen.
// Die Art (#316) steht an der Einheit, ihre Wechsel in eigener Tabelle.
type _Units = Assert<Matches<typeof schema.units.$inferSelect, Omit<Unit, 'noConnection' | 'localRents' | 'vacancyRents' | 'lockKeys' | 'usageChanges' | 'kindChanges' | 'features'>>>
// Die Liste der Nutzungen steht zweimal (schema.ts für die Prüfbedingung, shared/unitUsage.ts für die Oberfläche).
type _UsageLists = Assert<Equals<(typeof schema.UNIT_USAGES)[number], (typeof SHARED_UNIT_USAGES)[number]>>
type _UnitUsageChanges = Assert<Matches<Omit<typeof schema.unitUsageChanges.$inferSelect, 'unitId'>, UsageChange>>
type _UnitKindChanges = Assert<Matches<Omit<typeof schema.unitKindChanges.$inferSelect, 'unitId'>, UnitKindChange>>
// Die Liste der Arten steht zweimal (schema.ts für die Prüfbedingung, shared/unitKind.ts für die Oberfläche).
type _KindLists = Assert<Equals<(typeof schema.UNIT_KINDS)[number], (typeof SHARED_UNIT_KINDS)[number]>>

// --- Mietverhältnisse ---
// Die fünf verschachtelten Listen stehen in eigenen Tabellen und haben deshalb keine Spalte.
// Dass sie hier aufgezählt sind, ist Absicht: Wer eine davon wieder in die Zeile holt oder eine
// weitere hinzufügt, muss diese Zeile anfassen und stolpert über die Entscheidung. Die fünfte ist
// die Pauschale (#93).
// Heizstaffel und Heizkorrektur (Heizung PR 5) stehen ebenfalls in eigenen Tabellen.
// Die Hauswarttätigkeiten und ihre Vergütung (#830) ebenso, und die drei Listen der Umsatzsteuer (#316).
type TenancyColumns = Omit<Tenancy, 'personHistory' | 'prepayments' | 'baseRents' | 'prepaymentOverrides' | 'flatRates' | 'heatingPrepayments' | 'heatingPrepaymentOverrides' | 'directCharges' | 'parking' | 'parkingLabel' | 'parkingRents' | 'parkingUnitId' | 'caretakerTasks' | 'caretakerFees' | 'smallRepair' | 'vat' | 'vatConfirmations' | 'prepaymentInvoiced'>
type _Tenancies = Assert<Matches<typeof schema.tenancies.$inferSelect, TenancyColumns>>

type _PersonHistory = Assert<Matches<Omit<typeof schema.personHistory.$inferSelect, 'tenancyId'>, PersonEntry>>
type _Prepayments = Assert<Matches<Omit<typeof schema.prepayments.$inferSelect, 'tenancyId'>, PrepaymentEntry>>
// Der Indexwert der Stufe (#191) ist im Modell ein Objekt, in der Tabelle drei Spalten (Wert in Zehnteln).
type BaseRentColumns = Omit<RentEntry, 'index'> & { indexMonth?: RentIndexValue['month']; indexTenths?: number; indexBase?: RentIndexValue['base'] }
type _BaseRents = Assert<Matches<Omit<typeof schema.baseRents.$inferSelect, 'tenancyId'>, BaseRentColumns>>
// Die Verlangen der Mieterhöhung (#191): `basis` ist JSON als Text.
type _RentIncreases = Assert<Matches<typeof schema.rentIncreases.$inferSelect, Omit<RentIncrease, 'basis'> & { basis: string }>>
// Dokumentenablage (#802): eine Spalte je Feld.
type _Documents = Assert<Matches<typeof schema.documents.$inferSelect, StoredDocument>>
type _DocumentFolders = Assert<Matches<typeof schema.documentFolders.$inferSelect, DocumentFolder>>
// Ausstattung (#801): Die Art ist Text ohne Bedingung (eine unbekannte liest sich als „Sonstiges“), die Antworten
// sind JSON als Text.
type _Equipment = Assert<Matches<typeof schema.equipment.$inferSelect, Omit<Equipment, 'kind' | 'answers' | 'forUnitIds'> & { kind: string; answers?: string | null; unitsLimited: boolean }>>
// Prüfungen und eigene Termine (#801, PR 4): eine Spalte je Feld.
type _DutySettings = Assert<Matches<typeof schema.equipmentDutySettings.$inferSelect, EquipmentDutySetting>>
type _Reminders = Assert<Matches<typeof schema.customReminders.$inferSelect, CustomReminder>>
// Gespeicherte Ansichten der Berichte (#1147): die Auswahl als JSON.
type _ReportViews = Assert<Matches<typeof schema.reportViews.$inferSelect, SavedReportView>>
// Arbeiten (#801, PR 5): eine Spalte je Feld; die Verknüpfung mit Kostenpositionen ist eine eigene Tabelle.
type _Works = Assert<Matches<typeof schema.works.$inferSelect, Work>>
// #801, PR 7: Schäden
type _Damages = Assert<Matches<typeof schema.damages.$inferSelect, Damage>>
// #1148: Darlehen; Stufen, Teile und Dokumente tragen dazu ihre Kennungen
type _Loans = Assert<Matches<typeof schema.loans.$inferSelect, Omit<Loan, 'splits' | 'terms' | 'years' | 'repayments' | 'files'>>>
type _LoanSplits = Assert<Matches<Omit<typeof schema.loanSplits.$inferSelect, 'id' | 'loanId'>, Omit<LoanSplit, 'parts'>>>
type _LoanParts = Assert<Matches<Omit<typeof schema.loanParts.$inferSelect, 'id' | 'splitId'>, LoanPart>>
type _LoanTerms = Assert<Matches<Omit<typeof schema.loanTerms.$inferSelect, 'id' | 'loanId'>, LoanTerm>>
type _LoanYears = Assert<Matches<Omit<typeof schema.loanYears.$inferSelect, 'loanId'>, LoanYear>>
type _LoanRepayments = Assert<Matches<Omit<typeof schema.loanRepayments.$inferSelect, 'loanId'>, LoanRepayment>>
type _ItemFinancing = Assert<Matches<typeof schema.costItemFinancing.$inferSelect, ItemFinancing>>
type _LoanFiles = Assert<Matches<Omit<typeof schema.loanFiles.$inferSelect, 'loanId'>, Omit<LoanFile, 'originalName' | 'inUse'>>>

// `prepaymentOverrides` ist im Modell `Record<string, number>`, Zeitraum auf Betrag (#208). In der
// Tabelle sind daraus zwei Spalten geworden; geprüft wird, dass der Schlüssel ein Zeitraumschlüssel
// ist und der Wert den Typ behält, den der Record vorgibt.
type OverrideRow = typeof schema.prepaymentOverrides.$inferSelect
type _Overrides = Assert<Equals<OverrideRow['period'], PeriodKey>>
type _OverrideAmount = Assert<Equals<OverrideRow['amountCents'], Tenancy['prepaymentOverrides'][string]>>

// --- Kostenpositionen ---
// Die drei Angaben aus #94 liegen woanders: Teilnehmer und Einzelbeträge in eigenen Tabellen,
// die Angaben der Gemeinschaft als drei Spalten statt eines Objekts. An ihrer Stelle stehen
// deshalb die drei Spalten im Vergleich. Die Eigenbeträge (#104) stehen ebenfalls in einer
// eigenen Tabelle, ebenso die Umlagevereinbarung je Mietverhältnis (#258) und die Markierung „vom Mieter als
// Hauswart erledigt“ (#830, cost_item_caretaker), die Art der Geräte und die Vereinbarung des Schlüssels nach Geräten
// (#801, cost_item_device, cost_item_key_agreed), der Vorwegabzug für Gewerbe (#1015, cost_item_commercial_share).
// Die enthaltene Steuer je Satz (#316) steht als JSON in einer Spalte.
type CostItemColumns = Omit<CostItem, 'customShares' | 'participantUnitIds' | 'tenancyAmounts' | 'tenancyAmountsVat' | 'selfAmounts' | 'externalBasis' | 'notAgreedTenancyIds' | 'namedTenancyIds' | 'doneByCaretaker' | 'smallRepair' | 'deviceKind' | 'keyAgreedTenancyIds' | 'commercialShare' | 'meterRest' | 'inputVatByRate'> & {
  inputVatByRate?: string | null
  externalMeasure?: ExternalBasis['measure']
  externalTotal?: ExternalBasis['total']
  externalTotalCents?: ExternalBasis['totalCents']
  // Ob `participantUnitIds` gesetzt ist; die Liste selbst steht in cost_item_participants.
  participantsLimited?: boolean
}
type _CostItems = Assert<Matches<typeof schema.costItems.$inferSelect, CostItemColumns>>

type ParticipantRow = typeof schema.costItemParticipants.$inferSelect
type _ParticipantUnit = Assert<Equals<ParticipantRow['unitId'], Unit['id']>>
type AmountRow = typeof schema.costItemAmounts.$inferSelect
type SelfAmountRow = typeof schema.costItemSelfAmounts.$inferSelect
type _SelfAmountUnit = Assert<Equals<SelfAmountRow['unitId'], Unit['id']>>
type _AmountCents = Assert<Equals<AmountRow['amountCents'], number>>
// Die Umlagevereinbarung (#258): eine Zeile je Mietverhältnis, `inContract` trennt die beiden Listen.
type ContractRow = typeof schema.costItemContract.$inferSelect
type _ContractTenancy = Assert<Equals<ContractRow['tenancyId'], Tenancy['id']>>
type _ContractFlag = Assert<Equals<ContractRow['inContract'], boolean>>

// Bezugszähler und Rest (#98): eine Zeile je Position, die Listen in Untertabellen. `unitIdsAll`/`behindAll` stehen für
// `null` der beiden Listen; der Schlüssel der Zeile ist der des Modells.
type RestRow = typeof schema.costItemMeterRest.$inferSelect
type _RestKey = Assert<Equals<RestRow['key'], MeterRest['key']>>
type _RestReference = Assert<Equals<RestRow['referenceMeterId'], MeterRest['referenceMeterId']>>
type _RestUnit = Assert<Equals<(typeof schema.costItemMeterRestUnits.$inferSelect)['unitId'], Unit['id']>>
type _RestBehind = Assert<Equals<(typeof schema.costItemMeterRestBehind.$inferSelect)['meterId'], Meter['id']>>
type SubRow = typeof schema.costItemMeterRestSubs.$inferSelect
type _SubKind = Assert<Equals<Extract<MeterRestTarget, string> | 'group', SubRow['targetKind']>>
type _SubKey = Assert<Equals<Exclude<MeterRestTarget, string>['key'], NonNullable<SubRow['targetKey']>>>
// `scope` wird nur als `common` gespeichert; `property` ist der Aufrufer (kein Eintrag).
type _MeterScope = Assert<Equals<NonNullable<(typeof schema.meters.$inferSelect)['scope']>, Exclude<NonNullable<Meter['scope']>, 'property'>>>

// `customShares` ist `Record<Wohnungs-Kennung, Prozent>`. Auch hier prüft der Namensvergleich
// nichts, wohl aber die Typen der beiden Spalten, die daraus geworden sind.
type ShareRow = typeof schema.costItemShares.$inferSelect
type _ShareUnit = Assert<Equals<ShareRow['unitId'], Unit['id']>>
type _SharePercent = Assert<Equals<ShareRow['percent'], number>>

// --- Zähler, Ablesungen, Zahlungen ---
type _Meters = Assert<Matches<typeof schema.meters.$inferSelect, Meter>>
type _Readings = Assert<Matches<typeof schema.readings.$inferSelect, Reading>>
type _Payments = Assert<Matches<typeof schema.payments.$inferSelect, Payment>>
// --- Heizanlage (Heizung PR 4) ---
// Die angeschlossenen Wohnungen stehen in heating_plant_units. Ob es eine Liste gibt, sagt
// `units_limited`, wie `participants_limited` bei den Kostenpositionen (#94): Ohne die Spalte
// sähe eine Anlage, deren letzte Wohnung gelöscht wurde, aus wie eine ohne Liste.
// Die Wechsel der eigenen Heizperiode und die Spannen nach Weg d stehen in eigenen Tabellen
// (Heizung PR 5), wie die Wohnungen in heating_plant_units.
// `openHeatingSplit` (#760) setzt nur die Liste der Route, keine Spalte.
type HeatingPlantColumns = Omit<HeatingPlant, 'units' | 'basisValues' | 'periodChanges' | 'separateSpans' | 'selfSpans' | 'openHeatingSplit'> & { unitsLimited: boolean }
type _HeatingPlants = Assert<Matches<typeof schema.heatingPlants.$inferSelect, HeatingPlantColumns>>
type _HeatingPlantUnits = Assert<Matches<Omit<typeof schema.heatingPlantUnits.$inferSelect, 'plantId'>, HeatingPlantUnit>>
type _HeatingPeriods = Assert<Matches<typeof schema.heatingPeriods.$inferSelect, HeatingPeriodData>>

// --- Eigene Heizperiode und getrennte Heizkostenabrechnung (Heizung PR 5) ---
type _HeatingPrepayments = Assert<Matches<Omit<typeof schema.heatingPrepayments.$inferSelect, 'tenancyId'>, PrepaymentEntry>>
type _HeatingPrepaymentOverrides = Assert<Matches<Omit<typeof schema.heatingPrepaymentOverrides.$inferSelect, 'tenancyId'>, HeatingPrepaymentOverride>>
type _HeatingSeparateSpans = Assert<Matches<Omit<typeof schema.heatingSeparateSpans.$inferSelect, 'plantId'>, SeparateSpan>>
// Die Zeiträume der eigenen Heizkostenabrechnung (Durchsicht von #239).
type _HeatingSelfSpans = Assert<Matches<Omit<typeof schema.heatingSelfSpans.$inferSelect, 'plantId'>, SelfSpanRange>>
// --- Eigene Heizkostenabrechnung (Heizung PR 10) ---
type _InterimGaps = Assert<Matches<typeof schema.interimReadingGaps.$inferSelect, InterimGap>>

// --- CO₂ (Heizung PR 6) ---
// Anlage und Heizperiode liest die Datenbank über `heating_period_id`; die Beträge je
// Mietverhältnis stehen in einer eigenen Tabelle.
type Co2StatementColumns = Omit<Co2Statement, 'plantId' | 'period' | 'reliefs'>
type _Co2Statements = Assert<Matches<typeof schema.co2Statements.$inferSelect, Co2StatementColumns>>
type _Co2Reliefs = Assert<Matches<Omit<typeof schema.co2TenantReliefs.$inferSelect, 'statementId'>, Co2TenantRelief>>
// --- CO₂-Erstattung an Mieter, die selbst heizen (Heizung PR 19) ---
type _Co2Refunds = Assert<Matches<typeof schema.co2Refunds.$inferSelect, Co2Refund>>
// --- Lieferungen (Heizung PR 7) ---
// Die Teilmengen stehen in einer eigenen Tabelle; eingefroren wird je Zeile in `heating_periods`.
type _FuelDeliveries = Assert<Matches<typeof schema.fuelDeliveries.$inferSelect, Omit<FuelDelivery, 'parts'>>>
type _FuelParts = Assert<Matches<Omit<typeof schema.fuelDeliveryParts.$inferSelect, 'deliveryId'>, FuelDeliveryPart>>
type _FuelFrozen = Assert<Matches<typeof schema.fuelCarryFrozen.$inferSelect, Omit<FrozenFuelCarry, 'plantId' | 'period'> & { heatingPeriodId: string }>>
type _DegreeDays = Assert<Matches<Omit<typeof schema.degreeDayValues.$inferSelect, 'propertyId'>, DegreeDayValue>>

// --- Abgeschlossene Abrechnungen ---
// `ClosedSettlement` steht in store.ts und nicht in shared/types.ts, weil nur der Server sie
// kennt. Geprüft wird sie trotzdem, denn sie beschreibt eine Tabelle.
//
// Der eingefrorene Berechnungsstand ist die eine Spalte, die bewusst JSON bleibt, und Drizzle
// gibt sie als `unknown` heraus. Das ist richtig so: Geschrieben hat sie eine Version, die es
// vielleicht nicht mehr gibt, und eine engere Zusage an dieser Stelle wäre eine Behauptung, die
// niemand einlöst. Geprüft wird deshalb der Rahmen ringsum vollständig, und für die Spalte
// selbst, dass sie überhaupt da ist und wirklich `unknown` liefert. Wer ihr später einen
// engeren Typ anschreibt, muss diese Zeile anfassen und sich die Frage dabei stellen.
//
// `ClosedSettlement` beschreibt die db.json mit Jahr; die Tabelle trägt seit #92 ein Objekt und
// seit #208 den Zeitraum statt des Jahres. Geprüft wird deshalb gegen diese Gestalt.
type ClosedRow = typeof schema.closedSettlements.$inferSelect
type ClosedWithProperty = Omit<ClosedSettlement, 'year'> & { propertyId: string, period: PeriodKey }
type _ClosedNames = Assert<Equals<keyof ClosedRow, keyof ClosedWithProperty>>
type _ClosedRahmen = Assert<Matches<Omit<ClosedRow, 'settlement'>, Omit<ClosedWithProperty, 'settlement'>>>
type _ClosedJson = Assert<Equals<ClosedRow['settlement'], unknown>>

// --- Einstellungen ---
// Was hier nicht als Spalte auftaucht und warum:
//   ai                              steht teils in `ai_slots`, teils als Spalte mit Präfix
//   fixedByEnv, aiKeys, aiExternal  rechnet der Server bei jeder Antwort aus und speichert sie nie
//   browsers                        ebenso (#735): die auf diesem Rechner gefundenen Browser
// Der Status der Umsatzsteuer (#316) steht in `vat_status`.
type SettingsColumns = Omit<Settings, 'ai' | 'fixedByEnv' | 'aiKeys' | 'aiExternal' | 'browsers' | 'vatStatus'> & {
  // Die eine Zeile. Eine Prüfbedingung hält sie bei 1.
  id: number
  // Die Einstellungen für Fortgeschrittene. Der Zugriff über `AiSettings['…']` ist Absicht:
  // Ändert sich dort ein Typ oder fällt ein Feld weg, bricht genau diese Zeile.
  aiTimeoutSeconds: AiSettings['timeoutSeconds']
  aiNumCtx: AiSettings['numCtx']
  aiMaxOutputTokens: AiSettings['maxOutputTokens']
  aiPageImageEdge: AiSettings['pageImageEdge']
  aiJsonMode: AiSettings['jsonMode']
  aiReasoningEffort: AiSettings['reasoningEffort']
  aiExtraInstructions: AiSettings['extraInstructions']
}
type _Settings = Assert<Matches<typeof schema.settings.$inferSelect, SettingsColumns>>

// --- Umsatzsteuer (#316, Stufe 1) ---
// `amountsBasis` darf im Modell fehlen (ein Stand aus S1-3 ohne das Feld gilt als `net`); in der Datenbank steht es immer,
// mit 'gross' als Voreinstellung. `scope` fehlt im Modell bei `all`.
type _VatStatus = Assert<Matches<typeof schema.vatStatus.$inferSelect, LandlordVatStep>>
type _PropertyVatStatus = Assert<Matches<Omit<typeof schema.propertyVatStatus.$inferSelect, 'propertyId'>, LandlordVatStep>>
type _TenancyVat = Assert<Matches<Omit<typeof schema.tenancyVat.$inferSelect, 'tenancyId'>, Required<TenancyVatStep>>>
type _VatConfirmations = Assert<Matches<Omit<typeof schema.tenancyVatConfirmations.$inferSelect, 'tenancyId'>, VatConfirmation>>
type _PrepaymentInvoiced = Assert<Matches<Omit<typeof schema.tenancyPrepaymentInvoiced.$inferSelect, 'tenancyId'>, Required<PrepaymentInvoicedStep>>>

// --- Die Plätze der KI ---
// `consent` gehört zum Platz und steht deshalb in derselben Zeile, aufgeteilt auf drei Spalten.
type AiSlotColumns = AiSlot & {
  slot: 'text' | 'images'
  consentUrl: string | null
  consentModel: string | null
  consentDate: string | null
}
type _AiSlots = Assert<Matches<typeof schema.aiSlots.$inferSelect, AiSlotColumns>>

// --- Angaben zu Belegen (#170) ---
// `mtime` ist die Zeit der Datei und steht nicht in der Datenbank; sie liest die Route von der
// Platte. `period` (#1029) ist im Modell freiwillig (ein älterer Server kennt ihn nicht), in der Zeile immer da.
type _Uploads = Assert<Matches<typeof schema.uploads.$inferSelect, Omit<UploadInfo, 'mtime' | 'period'> & { period: PeriodKey | null }>>

// --- Belegbuchung (#170) ---
// `byPayment` (#1033) ist im Modell freiwillig, in der Zeile immer da.
type _Assessments = Assert<Matches<typeof schema.assessments.$inferSelect, Omit<StoredAssessment, 'byPayment'> & Required<Pick<StoredAssessment, 'byPayment'>>>>
type _AssessmentLines = Assert<Matches<typeof schema.assessmentLines.$inferSelect, StoredAssessmentLine>>

// --- Wechsel des Rhythmus (#208) ---
type PeriodChangeRow = typeof schema.periodChanges.$inferSelect
type _PeriodChangeMonth = Assert<Equals<PeriodChangeRow['fromMonth'], PeriodRules['changes'][number]>>

// --- Schätzung nach § 9a (Heizung PR 13) ---
type _Estimates = Assert<Matches<typeof schema.heatingEstimates.$inferSelect, Omit<HeatingEstimate, 'plantId' | 'period'> & { heatingPeriodId: string }>>
// Monatliche Verbrauchsinformation (Heizung PR 22): Zeile und Datenmodell sind dieselben.
type _MonthlyInfo = Assert<Matches<typeof schema.heatingMonthlyInfo.$inferSelect, MonthlyInfoRow>>

// ---------- Ebene 2: die Zusicherungen an einer echten Datenbank ----------

async function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-schema-'))
  const connection = await connect(path.join(dir, 'test.db'))
  const applied = applyMigrations(connection, await loadMigrations())
  return {
    connection,
    applied,
    cleanup: () => {
      connection.close()
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

// Führt SQL aus und sagt, ob SQLite es abgewiesen hat. Die eigentliche Meldung steckt bei
// Drizzle in `cause`; hier arbeiten wir roh, also kommt sie unmittelbar.
function rejects(connection: { exec: (sql: string) => void }, sql: string): string | null {
  try {
    connection.exec(sql)
    return null
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

const einWohnung = "INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u1', 'objekt-1', 'Links', 72, 1)"

test('Migration lässt sich anwenden und legt alle Tabellen an', async () => {
  const { connection, applied, cleanup } = await freshDb()
  try {
    assert.equal(applied, (await loadMigrations()).length, 'alle Migrationsschritte')
    const tables = connection
      .rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .map((row) => String(row[0]))
    assert.deepEqual(tables, [
      '__drizzle_migrations',
      'ai_slots',
      'api_sendings',
      'assessment_lines',
      'assessments',
      'bank_accounts',
      'bank_days',
      'bank_imports',
      'bank_open_lines',
      'bank_refused_statements',
      'bank_transaction_links',
      'bank_transactions',
      'base_rents',
      'change_groups',
      'change_log',
      'claim_numbers',
      'closed_heating_settlement_history',
      'closed_heating_settlements',
      'closed_settlement_history',
      'closed_settlements',
      'co2_refunds',
      'co2_statements',
      'co2_tenant_reliefs',
      'contractors',
      'cost_item_amounts',
      'cost_item_caretaker',
      'cost_item_commercial_share',
      'cost_item_contract',
      'cost_item_device',
      'cost_item_financing',
      'cost_item_key_agreed',
      'cost_item_meter_rest',
      'cost_item_meter_rest_behind',
      'cost_item_meter_rest_subs',
      'cost_item_meter_rest_units',
      'cost_item_participants',
      'cost_item_self_amounts',
      'cost_item_shares',
      'cost_item_small_repair',
      'cost_items',
      'cost_sources',
      'custom_reminders',
      'damages',
      'degree_day_values',
      'demand_letter_texts',
      'deposit_entries',
      'document_folders',
      'documents',
      'equipment',
      'equipment_duty_settings',
      'equipment_units',
      'fetched_documents',
      'filed_letters',
      'flat_rates',
      'free_letter_templates',
      'fuel_carry_frozen',
      'fuel_deliveries',
      'fuel_delivery_parts',
      'heating_estimates',
      'heating_monthly_info',
      'heating_period_changes',
      'heating_periods',
      'heating_plant_units',
      'heating_plants',
      'heating_prepayment_overrides',
      'heating_prepayments',
      'heating_self_spans',
      'heating_separate_spans',
      'heating_service_values',
      'installment_plan_months',
      'installment_plan_rates',
      'installment_plans',
      'interim_reading_gaps',
      'issued_invoices',
      'law_overrides',
      'letter_adjust_rules',
      'letter_dates',
      'letter_design',
      'letter_offset_payments',
      'letter_texts',
      'loan_files',
      'loan_parts',
      'loan_repayments',
      'loan_splits',
      'loan_terms',
      'loan_years',
      'loans',
      'meters',
      'operating_power_devices',
      'operating_power_estimates',
      'parking_rents',
      'payments',
      'period_changes',
      'person_history',
      'prepayment_overrides',
      'prepayment_paid_choices',
      'prepayments',
      'properties',
      'property_demand_letter_texts',
      'property_letter_adjust_rules',
      'property_letter_dates',
      'property_letter_designs',
      'property_letter_texts',
      'property_lock_keys',
      'property_rent_letter_texts',
      'property_vat_status',
      'readings',
      'rent_increase_round_letters',
      'rent_increase_rounds',
      'rent_increases',
      'rent_letter_texts',
      'report_views',
      'serial_counter',
      'settings',
      'settlement_dispatches',
      'settlement_objections',
      'sqlite_sequence',
      'supplementary_settlements',
      'tenancies',
      'tenancy_caretaker_fees',
      'tenancy_caretaker_tasks',
      'tenancy_direct_charges',
      'tenancy_letter_adjustments',
      'tenancy_letter_offsets',
      'tenancy_letter_taken_steps',
      'tenancy_letter_texts',
      'tenancy_parking',
      'tenancy_parking_units',
      'tenancy_payers',
      'tenancy_prepayment_invoiced',
      'tenancy_small_repair',
      'tenancy_vat',
      'tenancy_vat_confirmations',
      'tenant_claims',
      'unit_features',
      'unit_kind_changes',
      'unit_local_rents',
      'unit_lock_keys',
      'unit_no_connection',
      'unit_usage_changes',
      'unit_vacancy_rents',
      'units',
      'uploads',
      'vat_status',
      'work_cost_items',
      'work_equipment',
      'works',
    ])
  } finally {
    cleanup()
  }
})

test('ein zweiter Lauf wendet nichts noch einmal an', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    assert.equal(applyMigrations(connection, await loadMigrations()), 0)
  } finally {
    cleanup()
  }
})

// Der Grund für diesen Test steht in server/drizzle/README.md und im Bericht zu Aufgabe 2: Eine
// Fassung von drizzle-kit (1.0.0-rc.4) lässt bei einem Primärschlüssel aus Text das `NOT NULL`
// weg, und SQLite liest das als Erlaubnis für NULL-Kennungen, sogar für mehrere. Eine
// Wohnung ohne Kennung ist aber keine Wohnung. Deshalb wird es hier nachgemessen statt
// vorausgesetzt, damit ein späterer Fassungswechsel hier scheitert und nicht bei einem Nutzer.
test('Primärschlüssel aus Text weisen eine leere Kennung ab', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    const fehler = rejects(connection, "INSERT INTO units (id, property_id, name, area_m2, participates) VALUES (NULL, 'objekt-1', 'Ohne', 50, 1)")
    assert.ok(fehler, 'eine Wohnung ohne Kennung muss abgewiesen werden')
    assert.match(fehler, /NOT NULL/i)
  } finally {
    cleanup()
  }
})

test('im erzeugten SQL steht NOT NULL an jedem Primärschlüssel aus Text', async () => {
  const migrations = await loadMigrations()
  const sql = migrations.flatMap((m) => m.statements).join('\n')
  const textPrimaryKeys = sql.match(/text PRIMARY KEY.*/g) ?? []
  assert.ok(textPrimaryKeys.length >= 7, `zu wenige Primärschlüssel gefunden: ${textPrimaryKeys.length}`)
  for (const line of textPrimaryKeys) {
    assert.match(line, /text PRIMARY KEY NOT NULL/, `ohne NOT NULL: ${line}`)
  }
})

test('Fremdschlüssel: eine Wohnung, die es nicht gibt, wird abgewiesen', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    const fehler = rejects(
      connection,
      "INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'gibtesnicht', 'Meier', 2, '2025-01-01')",
    )
    assert.match(fehler ?? '', /FOREIGN KEY/i)
  } finally {
    cleanup()
  }
})

test('Löschen einer Wohnung räumt ab, was ohne sie sinnlos wäre', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    connection.exec("INSERT INTO payments (id, tenancy_id, date, amount_cents) VALUES ('p1', 't1', '2025-01-05', 85000)")
    connection.exec("INSERT INTO prepayments (tenancy_id, `from`, monthly_cents) VALUES ('t1', '2025-01', 20000)")
    connection.exec("INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('m1', 'objekt-1', 'Kaltwasser', 'u1', 'kaltwasser', 'm³')")
    connection.exec("INSERT INTO readings (id, meter_id, date, value) VALUES ('r1', 'm1', '2025-01-01', 100)")
    connection.exec("INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c1', 'objekt-1', '2025-01', 'Gartenpflege', 'Garten', 60000, 'custom')")
    connection.exec("INSERT INTO cost_item_shares (cost_item_id, unit_id, percent) VALUES ('c1', 'u1', 50)")

    connection.exec("DELETE FROM units WHERE id = 'u1'")

    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    // Die Zahlung hängt über das Mietverhältnis an der Wohnung. Heute räumt index.ts sie über
    // genau diesen Umweg weg, hier tut es die Kette der Fremdschlüssel.
    assert.equal(zahl('tenancies'), 0, 'Mietverhältnisse')
    assert.equal(zahl('payments'), 0, 'Zahlungen über das Mietverhältnis')
    assert.equal(zahl('prepayments'), 0, 'Vorauszahlungs-Staffel')
    assert.equal(zahl('meters'), 0, 'Zähler')
    assert.equal(zahl('readings'), 0, 'Ablesungen über den Zähler')
    assert.equal(zahl('cost_item_shares'), 0, 'vereinbarte Anteile')
    // Die Kostenposition selbst bleibt: Die Rechnung ist bezahlt worden.
    assert.equal(zahl('cost_items'), 1, 'die Kostenposition bleibt')
  } finally {
    cleanup()
  }
})

test('Direktzuordnung überlebt das Löschen ihrer Wohnung, nur der Verweis fällt weg', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec(
      "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, direct_unit_id) VALUES ('c1', 'objekt-1', '2025-01', 'Sonstige Betriebskosten', 'Reparatur', 40000, 'direct', 'u1')",
    )
    connection.exec("DELETE FROM units WHERE id = 'u1'")
    const row = connection.rows("SELECT amount_cents, direct_unit_id FROM cost_items WHERE id = 'c1'")[0]
    assert.ok(row, 'die Kostenposition muss es noch geben')
    // Der Betrag ist unverändert: Eine gelöschte Wohnung darf die Summe eines abgerechneten
    // Jahres nicht verändern.
    assert.equal(Number(row[0]), 40000)
    assert.equal(row[1], null, 'der Verweis zeigt ins Leere, wie calc.ts es erwartet')
  } finally {
    cleanup()
  }
})

// Anschreiben (#415, Durchsicht K1): Ein eigener Betrag ist ganze Cent, nie leer und nie eine Kommazahl, die
// SQLite in der INTEGER-Spalte als REAL behielte.
test('Prüfbedingungen: die Anpassung der Vorauszahlung je Mieter', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    const insert = (mode: string, cents: string) => rejects(connection, `INSERT OR REPLACE INTO tenancy_letter_adjustments (tenancy_id, doc, mode, cents) VALUES ('t1', '2025-01', '${mode}', ${cents})`)
    assert.equal(insert('custom', '12000'), null)
    assert.equal(insert('suggestion', 'NULL'), null)
    assert.ok(insert('custom', '1.5'), 'Kommazahl')
    assert.ok(insert('custom', 'NULL'), 'eigener Betrag ohne Betrag')
    assert.ok(insert('custom', '-1'), 'negativ')
    assert.ok(insert('none', '5'), 'Betrag ohne eigenen Betrag')
  } finally {
    cleanup()
  }
})

test('Prüfbedingungen: was nicht negativ sein darf, ist es auch nicht', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    assert.ok(
      rejects(connection, "INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u2', 'objekt-1', 'Minus', -10, 1)"),
      'negative Wohnfläche',
    )
    assert.ok(
      rejects(connection, "INSERT INTO prepayments (tenancy_id, `from`, monthly_cents) VALUES ('t1', '2025-02', -1)"),
      'negative Vorauszahlung',
    )
    assert.ok(
      rejects(connection, "INSERT INTO base_rents (tenancy_id, `from`, monthly_cents) VALUES ('t1', '2025-02', -1)"),
      'negative Kaltmiete',
    )
    assert.ok(
      rejects(connection, "INSERT INTO person_history (tenancy_id, `from`, persons) VALUES ('t1', '2025-02-01', -1)"),
      'negative Personenzahl',
    )
    assert.ok(
      rejects(connection, "INSERT INTO prepayment_overrides (tenancy_id, period, amount_cents) VALUES ('t1', '2025-01', -1)"),
      'negative Jahreszahlung',
    )
  } finally {
    cleanup()
  }
})

// Die Gegenprobe, und sie ist die wichtigere Hälfte: Eine Prüfbedingung, die zu viel verbietet,
// nimmt dem Nutzer einen Fall weg, den das Fachliche kennt.
test('eine Gutschrift darf negativ sein, und ein gemeldeter §35a-Lohnanteil auch', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(
      "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c1', 'objekt-1', '2025-01', 'Sonstige Betriebskosten', 'Gutschrift', -5000, 'units')",
    )
    // calc.ts meldet einen Lohnanteil außerhalb von 0 bis zum Rechnungsbetrag als Warnung und
    // rechnet weiter. Verböte die Datenbank ihn, bekäme der Nutzer die erklärende Warnung nie
    // zu sehen, weil er den Beleg gar nicht erst speichern könnte.
    connection.exec(
      "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, labor_35a_cents) VALUES ('c2', 'objekt-1', '2025-01', 'Gartenpflege', 'Garten', 60000, 'units', -3000)",
    )
    // Eine Rücklastschrift ist ein echter Vorgang.
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    connection.exec("INSERT INTO payments (id, tenancy_id, date, amount_cents) VALUES ('p1', 't1', '2025-02-01', -85000)")
    assert.equal(Number(connection.rows('SELECT count(*) FROM cost_items')[0]?.[0]), 2)
  } finally {
    cleanup()
  }
})

test('Aufzählungen: ein unbekannter Umlageschlüssel kommt nicht hinein', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    assert.ok(
      rejects(
        connection,
        "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c1', 'objekt-1', '2025-01', 'X', 'X', 100, 'ausgedacht')",
      ),
      'unbekannter Umlageschlüssel',
    )
    assert.ok(
      rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit) VALUES ('m1', 'objekt-1', 'X', 'plasma', 'kWh')"),
      'unbekannter Zählertyp',
    )
  } finally {
    cleanup()
  }
})

test('je Stichtag nur ein Staffeleintrag', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    connection.exec("INSERT INTO prepayments (tenancy_id, `from`, monthly_cents) VALUES ('t1', '2025-01', 20000)")
    assert.ok(
      rejects(connection, "INSERT INTO prepayments (tenancy_id, `from`, monthly_cents) VALUES ('t1', '2025-01', 25000)"),
      'zwei Vorauszahlungen ab demselben Monat',
    )
    connection.exec("INSERT INTO prepayment_overrides (tenancy_id, period, amount_cents) VALUES ('t1', '2025-01', 240000)")
    assert.ok(
      rejects(connection, "INSERT INTO prepayment_overrides (tenancy_id, period, amount_cents) VALUES ('t1', '2025-01', 250000)"),
      'zwei Jahreskorrekturen für dasselbe Jahr',
    )
  } finally {
    cleanup()
  }
})

test('je Jahr höchstens eine abgeschlossene Abrechnung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO closed_settlements (id, property_id, period, closed_at, settlement) VALUES ('s1', 'objekt-1', '2025-01', '2026-03-01', '{}')")
    assert.ok(
      rejects(connection, "INSERT INTO closed_settlements (id, property_id, period, closed_at, settlement) VALUES ('s2', 'objekt-1', '2025-01', '2026-04-01', '{}')"),
      'zwei abgeschlossene Abrechnungen für 2025',
    )
  } finally {
    cleanup()
  }
})

// Die Datenbank prüft am Archivstück nur, dass es überhaupt JSON ist. Ob die Abrechnung darin
// fachlich stimmt, weiß sie nicht und soll sie nicht wissen. Eine abgeschnittene Zeichenkette
// fällt damit aber sofort auf statt erst Jahre später beim Öffnen der alten Abrechnung.
test('der eingefrorene Berechnungsstand muss gültiges JSON sein', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(
      `INSERT INTO closed_settlements (id, property_id, period, closed_at, settlement) VALUES ('s1', 'objekt-1', '2025-01', '2026-03-01', '{"year":2025,"statements":[]}')`,
    )
    assert.ok(
      rejects(
        connection,
        `INSERT INTO closed_settlements (id, property_id, period, closed_at, settlement) VALUES ('s2', 'objekt-1', '2024-01', '2026-03-01', '{"year":2024,"statem')`,
      ),
      'eine abgeschnittene Abrechnung',
    )
    assert.ok(
      rejects(connection, "INSERT INTO closed_settlements (id, property_id, period, closed_at, settlement) VALUES ('s3', 'objekt-1', '2023-01', '2026-03-01', 'kein JSON')"),
      'gar kein JSON',
    )
  } finally {
    cleanup()
  }
})

test('die Einstellungen bleiben eine einzige Zeile', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    const einfuegen = (id: number) =>
      `INSERT INTO settings (id, house_name, address, landlord_name, iban, payment_deadline_days, ollama_url, ollama_model, ai_json_mode, ai_extra_instructions) VALUES (${id}, '', '', '', '', 30, 'http://localhost:11434', 'qwen3.5:4b', 'auto', '')`
    connection.exec(einfuegen(1))
    assert.ok(rejects(connection, einfuegen(2)), 'eine zweite Zeile mit anderer Kennung')
    assert.ok(rejects(connection, einfuegen(1)), 'eine zweite Zeile mit derselben Kennung')
  } finally {
    cleanup()
  }
})

// Das hier ist der Grund für den ganzen Umbau, deshalb steht es als Test und nicht nur im
// Kommentar: Das Löschen einer Wohnung soll nicht mehr halb geschehen können.
test('eine gescheiterte Transaktion hinterlässt nichts', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    await assert.rejects(
      connection.db.transaction(async (tx) => {
        await tx.insert(schema.tenancies).values({ id: 't1', unitId: 'u1', tenantName: 'Meier', persons: 2, start: '2025-01-01' })
        // Dieselbe Kennung ein zweites Mal: Der Primärschlüssel weist es ab.
        await tx.insert(schema.tenancies).values({ id: 't1', unitId: 'u1', tenantName: 'Doppelt', persons: 1, start: '2025-02-01' })
      }),
    )
    assert.equal(
      Number(connection.rows('SELECT count(*) FROM tenancies')[0]?.[0]),
      0,
      'auch das erste Mietverhältnis muss zurückgerollt sein',
    )
  } finally {
    cleanup()
  }
})

// Der gefährlichste Fall, den dieses Schema haben kann, und er schlägt erst zu, wenn wir das
// Schema zum ersten Mal ändern.
//
// SQLite kann eine Spalte oder eine Prüfbedingung nicht an Ort und Stelle ändern. drizzle-kit
// baut die Tabelle dafür neu: neue Tabelle anlegen, Daten hinüberkopieren, alte löschen, neue
// umbenennen. Damit das Löschen nicht die Kinder mitreißt, schreibt es
// `PRAGMA foreign_keys=OFF` an den Anfang. Dieses Pragma ist laut SQLite-Dokumentation aber
// „a no-op within a transaction". Wer die Migration in BEGIN/COMMIT einschließt, schaltet die
// Prüfung also gar nicht ab. Das `DROP TABLE` kaskadiert dann, und das COMMIT meldet Erfolg.
// Der Nutzer verliert Mietverhältnisse, Zähler und Zahlungen, ohne dass irgendwo etwas steht.
//
// Nachgestellt wird hier genau das, was drizzle-kit für eine geänderte Prüfbedingung schreibt.
const tabelleNeuBauen = [
  'PRAGMA foreign_keys=OFF;',
  'CREATE TABLE `__new_units` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`name` text NOT NULL,\n\t`area_m2` real NOT NULL,\n\t`participates` integer NOT NULL,\n\t`self_used` integer,\n\t`self_persons` integer,\n\t`rooms` integer,\n\t`floor` text,\n\t`notes` text\n);',
  'INSERT INTO `__new_units`("id", "name", "area_m2", "participates", "self_used", "self_persons", "rooms", "floor", "notes") SELECT "id", "name", "area_m2", "participates", "self_used", "self_persons", "rooms", "floor", "notes" FROM `units`;',
  'DROP TABLE `units`;',
  'ALTER TABLE `__new_units` RENAME TO `units`;',
  'PRAGMA foreign_keys=ON;',
]

test('eine spätere Migration, die eine Tabelle neu baut, verliert keine abhängigen Daten', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    connection.exec("INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('m1', 'objekt-1', 'Kaltwasser', 'u1', 'kaltwasser', 'm³')")

    applyMigrations(connection, [
      { tag: '0001_probe', hash: 'probe-tabelle-neu-bauen', folderMillis: Date.now(), statements: tabelleNeuBauen },
    ])

    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    assert.equal(zahl('units'), 1, 'die Wohnung muss den Neubau überstehen')
    assert.equal(zahl('tenancies'), 1, 'das Mietverhältnis darf nicht mitgelöscht werden')
    assert.equal(zahl('meters'), 1, 'der Zähler darf nicht mitgelöscht werden')
  } finally {
    cleanup()
  }
})

test('nach dem Migrationslauf ist die Fremdschlüsselprüfung wieder an', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    applyMigrations(connection, [
      { tag: '0001_probe', hash: 'probe-pragma-wieder-an', folderMillis: Date.now(), statements: tabelleNeuBauen },
    ])
    assert.equal(Number(connection.rows('PRAGMA foreign_keys')[0]?.[0]), 1, 'PRAGMA foreign_keys muss wieder 1 sein')
    // Und sie greift auch wirklich wieder.
    assert.ok(
      rejects(
        connection,
        "INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t9', 'gibtesnicht', 'X', 1, '2025-01-01')",
      ),
    )
  } finally {
    cleanup()
  }
})

// Die Gegenprobe zur Behebung: Hinterlässt eine Migration wirklich einen kaputten Verweis, darf
// sie nicht stillschweigend durchgehen. `PRAGMA foreign_key_check` läuft deshalb noch innerhalb
// der Transaktion, sodass der Schritt zurückgerollt wird und die Datenbank auf dem Stand davor
// bleibt.
test('eine Migration, die einen Verweis ins Leere hinterlässt, wird zurückgerollt', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    const kaputt = [
      'PRAGMA foreign_keys=OFF;',
      // Die Wohnung verschwindet, das Mietverhältnis bleibt zurück und zeigt ins Leere.
      "DELETE FROM `units` WHERE id = 'u1';",
      'PRAGMA foreign_keys=ON;',
    ]
    assert.throws(
      () =>
        applyMigrations(connection, [
          { tag: '9999_kaputt', hash: 'probe-kaputter-verweis', folderMillis: Date.now(), statements: kaputt },
        ]),
      /Fremdschlüssel/,
    )
    // Zurückgerollt: Die Wohnung ist noch da, und der Schritt gilt nicht als erledigt.
    assert.equal(Number(connection.rows('SELECT count(*) FROM units')[0]?.[0]), 1)
    const alle = (await loadMigrations()).length
    assert.equal(Number(connection.rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0]), alle, 'nur die echten Schritte, nicht der kaputte')
  } finally {
    cleanup()
  }
})

test('Drizzle liest und schreibt über den Proxy', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    await connection.db.insert(schema.units).values({ id: 'u1', propertyId: 'objekt-1', name: 'Links', areaM2: 72.5, participates: true })
    const rows = await connection.db.select().from(schema.units)
    assert.deepEqual(rows, [
      { id: 'u1', propertyId: 'objekt-1', name: 'Links', areaM2: 72.5, participates: true, selfUsed: null, selfPersons: null, mea: null, rooms: null, floor: null, notes: null, parentUnitId: null, kind: null, address: null },
    ])
    // Wahrheitswerte kommen als 0 und 1 in die Datenbank und als boolean zurück.
    const eine = await connection.db.select().from(schema.units).get()
    assert.equal(eine?.participates, true)
  } finally {
    cleanup()
  }
})

// ---------- Heizanlage (Heizung PR 4) ----------

const eineAnlage = "INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp1', 'objekt-1', 'gas')"

test('Heizanlage: Vorgaben, und die Gemeinschaft rechnet nur wie ein Messdienst ab', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(eineAnlage)
    assert.deepEqual(
      connection.rows('SELECT name, supply, method, devices_remote, devices_installed_after_2021_12, source, change_split, units_limited FROM heating_plants')[0],
      ['', 'central', 'manual', 'unknown', 'unknown', 'building', 'degreeDays', 0],
    )
    assert.ok(
      rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, source, method) VALUES ('hp2', 'objekt-1', 'gas', 'homeowners', 'manual')"),
      'Gemeinschaft mit freien Schlüsseln',
    )
    assert.equal(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, source, method) VALUES ('hp3', 'objekt-1', 'gas', 'homeowners', 'service')"), null)
    assert.ok(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp4', 'objekt-1', 'kernkraft')"), 'unbekannter Energieträger')
    assert.ok(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, period_start_month) VALUES ('hp5', 'objekt-1', 'gas', 13)"), 'Monat 13')
    assert.ok(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, warm_rent_average_2022_2024) VALUES ('hp6', 'objekt-1', 'gas', -1)"), 'negativer Betrag')
  } finally {
    cleanup()
  }
})

test('Bezugszähler (#98): Bedingungen der Tabellen, Löschverhalten, scope nur ohne Wohnung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec(eineAnlage)
    connection.exec("INSERT INTO meters (id, property_id, name, type, unit) VALUES ('main', 'objekt-1', 'Haupt', 'kaltwasser', 'm³')")
    connection.exec("INSERT INTO meters (id, property_id, name, type, unit, scope) VALUES ('wg', 'objekt-1', 'WG', 'kaltwasser', 'm³', 'common')")
    connection.exec("INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('m1', 'objekt-1', 'EG', 'u1', 'kaltwasser', 'm³')")
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, unit_id, type, unit, scope) VALUES ('x1', 'objekt-1', 'X', 'u1', 'kaltwasser', 'm³', 'common')"), 'common mit Wohnung')
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, scope) VALUES ('x2', 'objekt-1', 'X', 'kaltwasser', 'm³', 'property')"), 'property wird nicht gespeichert')
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, scope, heating_plant_id, heating_role) VALUES ('x3', 'objekt-1', 'X', 'kaltwasser', 'm³', 'common', 'hp1', 'supply')"), 'common mit Anlage')

    connection.exec("INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c1', 'objekt-1', '2025-01', 'Wasser', 'Wasser', 100, 'meter')")
    assert.equal(rejects(connection, "INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', 'main', 'area', 1, 0)"), null)
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', NULL, 'area', 1, 1)"), 'eine Zeile je Position')
    connection.exec("DELETE FROM cost_item_meter_rest")
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', NULL, 'gewicht', 1, 1)"), 'unbekannter Schlüssel')
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', 'main', 'area', 1, 1)"), 'behind_all nur beim Hauptzähler')
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', 'gibtsnicht', 'area', 1, 0)"), 'Bezugszähler muss es geben')
    connection.exec("INSERT INTO cost_item_meter_rest (cost_item_id, reference_meter_id, key, unit_ids_all, behind_all) VALUES ('c1', 'main', 'area', 0, 0)")
    assert.equal(rejects(connection, "INSERT INTO cost_item_meter_rest_units (cost_item_id, unit_id) VALUES ('c1', 'u1')"), null)
    assert.equal(rejects(connection, "INSERT INTO cost_item_meter_rest_behind (cost_item_id, meter_id) VALUES ('c1', 'm1')"), null)
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest_behind (cost_item_id, meter_id) VALUES ('c1', 'm1')"), 'jeder Zähler einmal')
    assert.equal(rejects(connection, "INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind) VALUES ('c1', 'wg', 'excluded')"), null)
    connection.exec("DELETE FROM cost_item_meter_rest_subs")
    assert.equal(rejects(connection, `INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind, target_key, target_unit_ids) VALUES ('c1', 'wg', 'group', 'area', '["u1"]')`), null)
    connection.exec("DELETE FROM cost_item_meter_rest_subs")
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind) VALUES ('c1', 'wg', 'group')"), 'Gruppe ohne Schlüssel und Wohnungen')
    assert.ok(rejects(connection, `INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind, target_key, target_unit_ids) VALUES ('c1', 'wg', 'excluded', 'area', '[]')`), 'Schlüssel an einem Ziel ohne Gruppe')
    assert.ok(rejects(connection, `INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind, target_key, target_unit_ids) VALUES ('c1', 'wg', 'group', 'gewicht', '[]')`), 'unbekannter Schlüssel der Gruppe')
    assert.ok(rejects(connection, "INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind) VALUES ('c1', 'wg', 'tonne')"), 'unbekanntes Ziel')
    connection.exec("INSERT INTO cost_item_meter_rest_subs (cost_item_id, meter_id, target_kind) VALUES ('c1', 'wg', 'landlord')")

    // Zähler sind RESTRICT, Position und Wohnung nehmen ihre Zeilen mit.
    assert.ok(rejects(connection, "DELETE FROM meters WHERE id = 'main'"), 'Bezugszähler bleibt')
    assert.ok(rejects(connection, "DELETE FROM meters WHERE id = 'wg'"), 'Zwischenzähler bleibt')
    assert.ok(rejects(connection, "DELETE FROM units WHERE id = 'u1'"), 'Zähler dahinter bleibt, also auch seine Wohnung')
    connection.exec("DELETE FROM cost_items WHERE id = 'c1'")
    for (const t of ['cost_item_meter_rest', 'cost_item_meter_rest_units', 'cost_item_meter_rest_behind', 'cost_item_meter_rest_subs']) {
      assert.equal(Number(connection.rows(`SELECT count(*) FROM ${t}`)[0]?.[0]), 0, t)
    }
    assert.equal(rejects(connection, "DELETE FROM meters WHERE id = 'main'"), null)
  } finally {
    cleanup()
  }
})

test('Heizanlage: Zähler der Anlage haben eine Rolle und keine Wohnung; Warmwasser und HKV sind Zählertypen', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec(eineAnlage)
    assert.equal(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, heating_plant_id, heating_role) VALUES ('m1', 'objekt-1', 'Speicher', 'waerme', 'kWh', 'hp1', 'dhwHeat')"), null)
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, heating_plant_id) VALUES ('m2', 'objekt-1', 'Ohne Rolle', 'waerme', 'kWh', 'hp1')"), 'Anlage ohne Rolle')
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, heating_role) VALUES ('m3', 'objekt-1', 'Rolle ohne Anlage', 'waerme', 'kWh', 'supply')"), 'Rolle ohne Anlage')
    assert.ok(
      rejects(connection, "INSERT INTO meters (id, property_id, name, unit_id, type, unit, heating_plant_id, heating_role) VALUES ('m4', 'objekt-1', 'An Wohnung', 'u1', 'waerme', 'kWh', 'hp1', 'totalHeat')"),
      'Anlagenzähler an einer Wohnung',
    )
    assert.ok(rejects(connection, "INSERT INTO meters (id, property_id, name, type, unit, heating_plant_id, heating_role) VALUES ('m5', 'objekt-1', 'X', 'waerme', 'kWh', 'hp1', 'kessel')"), 'unbekannte Rolle')
    assert.equal(
      rejects(connection, "INSERT INTO meters (id, property_id, name, unit_id, type, unit, remote_readable, installed_on) VALUES ('m6', 'objekt-1', 'HKV Bad', 'u1', 'hkv', 'Einheiten', 0, '2021-12-15')"),
      null,
    )
    assert.equal(rejects(connection, "INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('m7', 'objekt-1', 'Warmwasser Küche', 'u1', 'warmwasser', 'm³')"), null)
    assert.equal(rejects(connection, "INSERT INTO unit_no_connection (unit_id, meter_type) VALUES ('u1', 'warmwasser')"), null)
    assert.equal(rejects(connection, "UPDATE properties SET kind = 'zfh' WHERE id = 'objekt-1'"), null)
    assert.ok(rejects(connection, "DELETE FROM heating_plants WHERE id = 'hp1'"), 'eine Anlage mit Zähler bleibt stehen')
  } finally {
    cleanup()
  }
})

test('Heizanlage: Wohnungen und Heizperioden fallen mit, eine Kostenposition hält die Anlage', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec(eineAnlage)
    connection.exec("INSERT INTO heating_plant_units (plant_id, unit_id) VALUES ('hp1', 'u1')")
    assert.ok(rejects(connection, "INSERT INTO heating_plant_units (plant_id, unit_id) VALUES ('hp1', 'u1')"), 'dieselbe Wohnung zweimal')
    assert.ok(rejects(connection, "UPDATE heating_plant_units SET heated_area_m2 = 0"), 'beheizte Fläche 0')
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")
    assert.ok(rejects(connection, "INSERT INTO heating_periods (id, plant_id, period) VALUES ('h2', 'hp1', '2025-01')"), 'Heizperiode doppelt')
    assert.ok(rejects(connection, "INSERT INTO heating_periods (id, plant_id, period) VALUES ('h3', 'hp1', '2025-13')"), 'Monat 13')
    assert.ok(rejects(connection, "INSERT INTO heating_periods (id, plant_id, period, heat_consumption_pct) VALUES ('h4', 'hp1', '2026-01', 101)"), 'über 100 %')
    assert.ok(rejects(connection, "INSERT INTO heating_periods (id, plant_id, period, dhw_method) VALUES ('h5', 'hp1', '2027-01', 'schaetzung')"), 'unbekanntes Verfahren')
    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    connection.exec("DELETE FROM units WHERE id = 'u1'")
    assert.equal(zahl('heating_plant_units'), 0, 'die Zeile der Wohnung fällt mit')
    connection.exec(
      "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_plant_id) VALUES ('c1', 'objekt-1', '2025-01', 'Heizung und Warmwasser', 'Gas', 100000, 'area', 'hp1')",
    )
    assert.ok(rejects(connection, "DELETE FROM heating_plants WHERE id = 'hp1'"), 'die Kostenposition hält die Anlage')
    connection.exec("DELETE FROM cost_items WHERE id = 'c1'")
    connection.exec("DELETE FROM heating_plants WHERE id = 'hp1'")
    assert.equal(zahl('heating_periods'), 0, 'die Heizperioden fallen mit der Anlage')
  } finally {
    cleanup()
  }
})

// ---------- Eigene Heizperiode und getrennte Heizkostenabrechnung (Heizung PR 5) ----------

const einMieter = "INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'A', 1, '2024-01-01')"

test('Heizperiode: Wechsel und Spannen nach Weg d gehören zur Anlage und fallen mit ihr', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(eineAnlage)
    assert.equal(rejects(connection, "INSERT INTO heating_period_changes (plant_id, from_month) VALUES ('hp1', '2026-01')"), null)
    assert.ok(rejects(connection, "INSERT INTO heating_period_changes (plant_id, from_month) VALUES ('hp1', '2026-13')"), 'Monat 13')
    assert.equal(rejects(connection, "INSERT INTO heating_separate_spans (plant_id, from_month, until_period) VALUES ('hp1', '2026-01', NULL)"), null)
    assert.ok(rejects(connection, "INSERT INTO heating_separate_spans (plant_id, from_month, until_period) VALUES ('hp1', '2027-05', '2026-05')"), 'Ende vor Beginn')
    assert.ok(rejects(connection, "INSERT INTO heating_separate_spans (plant_id, from_month, until_period) VALUES ('hp1', '2025-5', NULL)"), 'kein Monat')
    connection.exec("DELETE FROM heating_plants WHERE id = 'hp1'")
    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    assert.equal(zahl('heating_period_changes'), 0)
    assert.equal(zahl('heating_separate_spans'), 0)
  } finally {
    cleanup()
  }
})

test('Heizstaffel und Heizkorrektur: nie negativ, vorläufig nur mit Monaten, endgültig ohne', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec(einMieter)
    connection.exec(eineAnlage)
    assert.equal(rejects(connection, "INSERT INTO heating_prepayments (tenancy_id, \"from\", monthly_cents) VALUES ('t1', '2025-05', 12300)"), null)
    assert.ok(rejects(connection, "INSERT INTO heating_prepayments (tenancy_id, \"from\", monthly_cents) VALUES ('t1', '2026-01', -1)"), 'negativ')
    // Durchsicht von #231 (Minor 9): ein Monat in der Form JJJJ-MM.
    assert.ok(rejects(connection, "INSERT INTO heating_prepayments (tenancy_id, \"from\", monthly_cents) VALUES ('t1', '2026-13', 100)"), 'Monat 13')
    assert.ok(rejects(connection, "INSERT INTO heating_prepayments (tenancy_id, \"from\", monthly_cents) VALUES ('t1', 'ab Mai', 100)"), 'kein Monat')
    const korrektur = (werte: string) => `INSERT INTO heating_prepayment_overrides (tenancy_id, plant_id, period, amount_cents, provisional, from_month, to_month) VALUES ${werte}`
    assert.equal(rejects(connection, korrektur("('t1', 'hp1', '2025-05', 30000, 0, NULL, NULL)")), null)
    assert.equal(rejects(connection, korrektur("('t1', 'hp1', '2026-05', 87600, 1, '2026-05', '2026-12')")), null)
    assert.ok(rejects(connection, korrektur("('t1', 'hp1', '2027-05', 100, 1, NULL, NULL)")), 'vorläufig ohne Monate')
    assert.ok(rejects(connection, korrektur("('t1', 'hp1', '2028-05', 100, 0, '2028-05', '2028-12')")), 'endgültig mit Monaten')
    assert.ok(rejects(connection, korrektur("('t1', 'hp1', '2029-05', 100, 1, '2029-12', '2029-05')")), 'Ende vor Beginn')
    assert.ok(rejects(connection, korrektur("('t1', 'hp1', '2030-05', -1, 0, NULL, NULL)")), 'negativ')
    assert.ok(rejects(connection, korrektur("('t1', 'hp1', '2025-05', 1, 0, NULL, NULL)")), 'je Heizperiode eine')
    assert.ok(rejects(connection, "DELETE FROM heating_plants WHERE id = 'hp1'"), 'eine Heizkorrektur hält die Anlage')
    connection.exec("DELETE FROM tenancies WHERE id = 't1'")
    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    assert.equal(zahl('heating_prepayments'), 0, 'die Staffel fällt mit dem Mietverhältnis')
    assert.equal(zahl('heating_prepayment_overrides'), 0, 'die Korrektur fällt mit dem Mietverhältnis')
  } finally {
    cleanup()
  }
})

test('Abgeschlossene Heizkostenabrechnung: eindeutig je Anlage und Heizperiode, JSON, hält die Anlage', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(eineAnlage)
    const abschluss = (id: string, period: string, inhalt = "'{}'") =>
      `INSERT INTO closed_heating_settlements (id, plant_id, period, closed_at, settlement) VALUES ('${id}', 'hp1', '${period}', '2027-01-10', ${inhalt})`
    assert.equal(rejects(connection, abschluss('a1', '2025-05')), null)
    assert.ok(rejects(connection, abschluss('a2', '2025-05')), 'zweimal dieselbe Heizperiode')
    assert.ok(rejects(connection, abschluss('a3', '2026-05', "'kein json'")), 'kein JSON')
    assert.ok(rejects(connection, abschluss('a4', '2026-13')), 'Monat 13')
    assert.equal(rejects(connection, "INSERT INTO closed_heating_settlement_history (id, plant_id, period, closed_at, reopened_at, settlement) VALUES ('v1', 'hp1', '2025-05', '2027-01-10', '2027-02-01', '{}')"), null)
    assert.ok(rejects(connection, "DELETE FROM heating_plants WHERE id = 'hp1'"), 'ein Abschluss hält die Anlage')
  } finally {
    cleanup()
  }
})

// ---------- CO₂ (Heizung PR 6) ----------

const eineHeizperiode = [
  "INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp1', 'objekt-1', 'gas', 'service')",
  "INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')",
]

test('CO₂: eine Zeile je Heizperiode, Summen beim Messdienst Pflicht, Grenzen der Werte', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    for (const sql of eineHeizperiode) connection.exec(sql)
    assert.ok(rejects(connection, "INSERT INTO co2_statements (heating_period_id, method) VALUES ('h1', 'serviceDeducted')"), 'Vorwegabzug ohne S, L und NE')
    assert.equal(rejects(connection, "INSERT INTO co2_statements (heating_period_id, method, service_users_total_cents, service_landlord_cents, service_units_count) VALUES ('h1', 'serviceDeducted', 384551, 8750, 4)"), null)
    assert.ok(rejects(connection, "INSERT INTO co2_statements (heating_period_id, method) VALUES ('h1', 'selfAfterService')"), 'eine zweite Zeile für dieselbe Heizperiode')
    assert.deepEqual(connection.rows("SELECT service_users_total_approx FROM co2_statements")[0], [0])
    assert.ok(rejects(connection, "UPDATE co2_statements SET method = 'geschaetzt'"), 'unbekannte Methode')
    assert.ok(rejects(connection, 'UPDATE co2_statements SET service_landlord_permille = 1001'), 'über 1000 ‰')
    assert.ok(rejects(connection, 'UPDATE co2_statements SET service_units_count = 0'), 'keine Nutzeinheit')
    assert.ok(rejects(connection, 'UPDATE co2_statements SET service_landlord_cents = -1'), 'negativer CO₂-Anteil')
    assert.ok(rejects(connection, 'UPDATE co2_statements SET area_m2 = 0'), 'Fläche 0')
    assert.equal(rejects(connection, "UPDATE co2_statements SET method = 'selfAfterService', service_users_total_cents = NULL, service_landlord_cents = NULL, service_units_count = NULL"), null)
  } finally {
    cleanup()
  }
})

test('CO₂: Beträge je Mietverhältnis fallen mit Mietverhältnis und Datensatz, die Position wird nur gelöst', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t1', 'u1', 'Meier', 2, '2025-01-01')")
    for (const sql of eineHeizperiode) connection.exec(sql)
    connection.exec(
      "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_plant_id) VALUES ('c1', 'objekt-1', '2025-01', 'Heizung und Warmwasser', 'Messdienst', 100000, 'amounts', 'hp1')",
    )
    connection.exec("INSERT INTO co2_statements (heating_period_id, method, service_users_total_cents, service_landlord_cents, service_units_count, service_cost_item_id) VALUES ('h1', 'serviceShown', 100000, 5000, 1, 'c1')")
    connection.exec("INSERT INTO co2_tenant_reliefs (statement_id, tenancy_id, cents) VALUES ('h1', 't1', 2500)")
    assert.ok(rejects(connection, "INSERT INTO co2_tenant_reliefs (statement_id, tenancy_id, cents) VALUES ('h1', 't1', 100)"), 'derselbe Mieter zweimal')
    assert.ok(rejects(connection, "UPDATE co2_tenant_reliefs SET cents = -1"), 'negativer Betrag')
    const zahl = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0])
    connection.exec("DELETE FROM cost_items WHERE id = 'c1'")
    assert.deepEqual(connection.rows('SELECT service_cost_item_id FROM co2_statements')[0], [null])
    connection.exec("DELETE FROM tenancies WHERE id = 't1'")
    assert.equal(zahl('co2_tenant_reliefs'), 0, 'der Betrag fällt mit dem Mietverhältnis')
    connection.exec("DELETE FROM heating_periods WHERE id = 'h1'")
    assert.equal(zahl('co2_statements'), 0, 'der Datensatz fällt mit der Heizperiode')
  } finally {
    cleanup()
  }
})

// ---------- Lieferungen (Heizung PR 7) ----------

const eineGasanlage = [
  "INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp1', 'objekt-1', 'gas', 'manual')",
  "INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')",
]

test('Lieferungen: Rechnungszeitraum paarweise und geordnet, Anteil bis 1000 ‰, Zahlen nicht negativ', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    for (const sql of eineGasanlage) connection.exec(sql)
    assert.equal(rejects(connection, "INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d1', 'hp1', '2025-03-15', '2026-03-14')"), null)
    assert.deepEqual(connection.rows("SELECT label, estimated, used_by_service FROM fuel_deliveries")[0], ['', 0, 1])
    assert.ok(rejects(connection, "INSERT INTO fuel_deliveries (id, plant_id, invoice_from) VALUES ('d2', 'hp1', '2025-03-15')"), 'Beginn ohne Ende')
    assert.ok(rejects(connection, "INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d3', 'hp1', '2026-03-14', '2025-03-15')"), 'Ende vor Beginn')
    assert.ok(rejects(connection, "INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d4', 'hp1', '15.03.2025', '14.03.2026')"), 'kein ISO-Datum')
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET share_permille = 1001"), 'über 1000 ‰')
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET fixed_cents = -1"), 'negativer fester Teil')
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET emissions_kg = -1"), 'negativer Ausstoß')
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET quantity_unit = 'fass'"), 'unbekannte Einheit')
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET heating_value = 0"), 'Heizwert 0')
    assert.equal(rejects(connection, "INSERT INTO fuel_delivery_parts (delivery_id, \"from\", \"to\", amount_cents) VALUES ('d1', '2025-03-15', '2025-12-31', 500000)"), null)
    assert.ok(rejects(connection, "INSERT INTO fuel_delivery_parts (delivery_id, \"from\", \"to\", amount_cents) VALUES ('d1', '2025-03-15', '2025-12-31', 1)"), 'dieselbe Teilmenge zweimal')
    assert.ok(rejects(connection, "INSERT INTO fuel_delivery_parts (delivery_id, \"from\", \"to\", amount_cents) VALUES ('d1', '2026-01-02', '2026-01-01', 1)"), 'Teilmenge endet vor Beginn')
  } finally {
    cleanup()
  }
})

test('Lieferungen: die Anlage bleibt stehen, Teilmengen fallen mit, Positionen und Eingefrorenes halten die Lieferung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    for (const sql of eineGasanlage) connection.exec(sql)
    connection.exec("INSERT INTO fuel_deliveries (id, plant_id, invoice_from, invoice_to) VALUES ('d1', 'hp1', '2025-01-01', '2025-12-31')")
    connection.exec("INSERT INTO fuel_delivery_parts (delivery_id, \"from\", \"to\", amount_cents) VALUES ('d1', '2025-01-01', '2025-06-30', 100)")
    connection.exec("INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_plant_id, fuel_delivery_id) VALUES ('c1', 'objekt-1', '2025-01', 'Heizung und Warmwasser', 'Gas', 100000, 'area', 'hp1', 'd1')")
    assert.ok(rejects(connection, "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, fuel_delivery_id) VALUES ('c2', 'objekt-1', '2025-01', 'Grundsteuer', 'G', 1, 'area', 'd1')"), 'Lieferung an einer kalten Position')
    assert.ok(rejects(connection, "DELETE FROM heating_plants WHERE id = 'hp1'"), 'die Lieferung hält die Anlage')
    assert.ok(rejects(connection, "DELETE FROM fuel_deliveries WHERE id = 'd1'"), 'die Position hält die Lieferung')
    connection.exec("DELETE FROM cost_items WHERE id = 'c1'")
    connection.exec("INSERT INTO fuel_carry_frozen (delivery_id, heating_period_id, cents) VALUES ('d1', 'h1', -98339)")
    assert.deepEqual(connection.rows('SELECT emissions_kg, co2_cents FROM fuel_carry_frozen')[0], [0, 0])
    assert.ok(rejects(connection, "DELETE FROM fuel_deliveries WHERE id = 'd1'"), 'das Eingefrorene hält die Lieferung')
    connection.exec('DELETE FROM fuel_carry_frozen')
    connection.exec("DELETE FROM fuel_deliveries WHERE id = 'd1'")
    assert.equal(Number(connection.rows('SELECT count(*) FROM fuel_delivery_parts')[0]?.[0]), 0, 'die Teilmengen fallen mit')
  } finally {
    cleanup()
  }
})

test('CO₂-Merkmale der Anlage und Ortswerte der Gradtage', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    for (const sql of eineGasanlage) connection.exec(sql)
    assert.deepEqual(connection.rows('SELECT non_residential, restriction, district_ets_new FROM heating_plants')[0], [0, 'none', 0])
    assert.ok(rejects(connection, "UPDATE heating_plants SET restriction = 'denkmal'"), 'unbekannte Beschränkung')
    assert.ok(rejects(connection, 'UPDATE heating_plants SET district_ets_new = 1'), 'Emissionshandel nur bei Fernwärme')
    assert.equal(rejects(connection, "UPDATE heating_plants SET energy = 'districtHeating', district_ets_new = 1"), null)
    assert.equal(rejects(connection, "INSERT INTO degree_day_values (property_id, month, value) VALUES ('objekt-1', '2025-01', 412.5)"), null)
    assert.ok(rejects(connection, "INSERT INTO degree_day_values (property_id, month, value) VALUES ('objekt-1', '2025-13', 1)"), 'Monat 13')
    assert.ok(rejects(connection, "INSERT INTO degree_day_values (property_id, month, value) VALUES ('objekt-1', '2025-02', 0)"), 'Wert 0')
  } finally {
    cleanup()
  }
})

// ---------- Vorrat (Heizung PR 8) ----------

test('Vorrat: Einheit aus der Liste, Mengen, Beträge und kg ab 0, Peildatum als Datum', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp1', 'objekt-1', 'oil', 'manual')")
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")
    assert.deepEqual(
      connection.rows('SELECT stock_unit, opening_quantity, opening_cost_cents, opening_emissions_kg, opening_co2_cents, opening_invoiced_before_2023, closing_quantity, closing_measured_on FROM heating_periods')[0],
      [null, null, null, null, null, null, null, null],
    )
    assert.equal(
      rejects(connection, "UPDATE heating_periods SET stock_unit = 'l', opening_quantity = 2000, opening_cost_cents = 190000, opening_emissions_kg = 5352.6, opening_co2_cents = 0, opening_invoiced_before_2023 = 1, closing_quantity = 1800, closing_measured_on = '2025-12-31'"),
      null,
    )
    assert.ok(rejects(connection, "UPDATE heating_periods SET stock_unit = 'm3'"), 'Einheit m³ gibt es beim Vorrat nicht')
    assert.ok(rejects(connection, 'UPDATE heating_periods SET opening_quantity = -1'), 'negative Menge')
    assert.ok(rejects(connection, 'UPDATE heating_periods SET opening_cost_cents = -1'), 'negativer Betrag')
    assert.ok(rejects(connection, 'UPDATE heating_periods SET opening_emissions_kg = -0.1'), 'negative kg')
    assert.ok(rejects(connection, 'UPDATE heating_periods SET opening_co2_cents = -1'), 'negative CO₂-Kosten')
    assert.ok(rejects(connection, 'UPDATE heating_periods SET closing_quantity = -5'), 'negativer Endbestand')
    assert.ok(rejects(connection, "UPDATE heating_periods SET closing_measured_on = '31.12.2025'"), 'Peildatum kein ISO-Datum')
  } finally {
    cleanup()
  }
})

// ---------- Eigene Heizkostenabrechnung (Heizung PR 10) ----------

test('Heizkostenabrechnung: Vorgaben an der Anlage, Erfassung Pflicht bei eigener Abrechnung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp1', 'objekt-1', 'gas')")
    assert.deepEqual(connection.rows('SELECT hot_water, capture, area_basis_heat, heat_pump_installed_on FROM heating_plants')[0], ['combined', null, 'area', null])
    assert.ok(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, method) VALUES ('hp2', 'objekt-1', 'gas', 'self')"), 'eigene Abrechnung ohne Erfassung')
    assert.equal(rejects(connection, "INSERT INTO heating_plants (id, property_id, energy, method, capture) VALUES ('hp3', 'objekt-1', 'gas', 'self', 'heatMeter')"), null)
    // Durchsicht von #239: Zeiträume der eigenen Abrechnung sind Schlüssel von Heizperioden, das Ende nach dem Beginn.
    assert.equal(rejects(connection, "INSERT INTO heating_self_spans (plant_id, from_period, until_period) VALUES ('hp3', '2025-01', '2026-01')"), null)
    assert.ok(rejects(connection, "INSERT INTO heating_self_spans (plant_id, from_period, until_period) VALUES ('hp3', '2027-13', NULL)"), 'Beginn kein Schlüssel')
    assert.ok(rejects(connection, "INSERT INTO heating_self_spans (plant_id, from_period, until_period) VALUES ('hp3', '2028-01', '2027-01')"), 'Ende vor dem Beginn')
    assert.ok(rejects(connection, "UPDATE heating_plants SET hot_water = 'zentral' WHERE id = 'hp1'"), 'unbekannte Warmwasserbereitung')
    assert.ok(rejects(connection, "UPDATE heating_plants SET capture = 'verdunster' WHERE id = 'hp1'"), 'unbekannte Erfassung')
    assert.ok(rejects(connection, "UPDATE heating_plants SET area_basis_heat = 'raum' WHERE id = 'hp1'"), 'unbekannte Flächenbasis')
  } finally {
    cleanup()
  }
})

test('Heizkostenabrechnung: Schlüssel heatingSystem nur mit Ziel, Teil und Anlage; Ziel nur bei Heizkosten', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO heating_plants (id, property_id, energy, method, capture) VALUES ('hp1', 'objekt-1', 'gas', 'self', 'heatMeter')")
    const insert = (id: string, cols: string, vals: string) =>
      rejects(connection, `INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key${cols}) VALUES ('${id}', 'objekt-1', '2025-01', 'Heizung und Warmwasser', 'Gas', 600000, ${vals})`)
    assert.equal(insert('c1', ', heating_plant_id, heating_part, heating_target', "'heatingSystem', 'hp1', 'fuel', 'both'"), null)
    assert.ok(insert('c2', ', heating_plant_id, heating_part', "'heatingSystem', 'hp1', 'fuel'"), 'ohne Ziel')
    assert.ok(insert('c3', ', heating_plant_id, heating_target', "'heatingSystem', 'hp1', 'both'"), 'ohne Teil')
    assert.ok(insert('c4', ', heating_part, heating_target', "'heatingSystem', 'fuel', 'both'"), 'ohne Anlage')
    assert.ok(insert('c5', ', heating_plant_id, heating_part, heating_target', "'heatingSystem', 'hp1', 'fuel', 'kalt'"), 'unbekanntes Ziel')
    // „Nur Heizung“ bei freien Schlüsseln (A2, B7): ein Ziel ohne den neuen Schlüssel ist erlaubt.
    assert.equal(insert('c6', ', heating_target', "'area', 'heating'"), null)
    assert.ok(
      rejects(connection, "INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_target) VALUES ('c7', 'objekt-1', '2025-01', 'Grundsteuer', 'Grundsteuer', 48000, 'area', 'heating')"),
      'Ziel bei einer anderen Kostenart',
    )
  } finally {
    cleanup()
  }
})

test('Heizkostenabrechnung: Antworten zu fehlenden Zwischenablesungen fallen mit der Wohnung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    assert.equal(rejects(connection, "INSERT INTO interim_reading_gaps (unit_id, date, status, reason) VALUES ('u1', '2025-09-30', 'impossible', 'Mieter verreist')"), null)
    assert.ok(rejects(connection, "INSERT INTO interim_reading_gaps (unit_id, date, status) VALUES ('u1', '2025-09-30', 'missed')"), 'dieselbe Grenze zweimal')
    assert.ok(rejects(connection, "INSERT INTO interim_reading_gaps (unit_id, date, status) VALUES ('u1', '2025-10-31', 'vergessen')"), 'unbekannte Antwort')
    assert.ok(rejects(connection, "INSERT INTO interim_reading_gaps (unit_id, date, status) VALUES ('u1', '30.09.2025', 'missed')"), 'kein ISO-Datum')
    connection.exec("DELETE FROM units WHERE id = 'u1'")
    assert.equal(Number(connection.rows('SELECT count(*) FROM interim_reading_gaps')[0]?.[0]), 0)
  } finally {
    cleanup()
  }
})

// ---------- Warmwasser ohne Wärmezähler (Heizung PR 11) ----------

test('Heizung PR 11: Tabellenzeile an der Lieferung, Erzeuger an der Anlage, beide nur mit bekannten Werten', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp1', 'objekt-1', 'oil')")
    assert.equal(rejects(connection, "UPDATE heating_plants SET heat_generation = 'single'"), null)
    assert.equal(rejects(connection, 'UPDATE heating_plants SET heat_generation = NULL'), null)
    assert.ok(rejects(connection, "UPDATE heating_plants SET heat_generation = 'bivalent'"), 'unbekannter Erzeuger')
    connection.exec("INSERT INTO fuel_deliveries (id, plant_id, label) VALUES ('d1', 'hp1', 'Öl')")
    assert.equal(rejects(connection, "UPDATE fuel_deliveries SET fuel_grade = 'heatingOilEL'"), null)
    assert.ok(rejects(connection, "UPDATE fuel_deliveries SET fuel_grade = 'diesel'"), 'unbekannte Zeile')
  } finally {
    cleanup()
  }
})

test('Heizung PR 11: Der Schnappschuss führt, was der Warmwasseranteil liest (Prüfbericht B.1, B6)', () => {
  const lieferung = {
    invoiceDate: null, energyKwh: null, quantity: 3000, quantityUnit: 'l', gasBasis: null, heatingValue: 9.8, fuelGrade: 'heatingOilEL',
  } satisfies Pick<SnapshotFuelDelivery, 'invoiceDate' | 'energyKwh' | 'quantity' | 'quantityUnit' | 'gasBasis' | 'heatingValue' | 'fuelGrade'>
  const zeile = { dhwMethod: 'volumeFormula', dhwVolumeM3: 120, dhwTempC: 60 } satisfies Pick<SnapshotHeatingPeriodRow, 'dhwMethod' | 'dhwVolumeM3' | 'dhwTempC'>
  const anlage = { heatGeneration: 'single' } satisfies Pick<SnapshotHeatingPlant, 'heatGeneration'>
  assert.deepEqual([lieferung.fuelGrade, zeile.dhwTempC, anlage.heatGeneration], ['heatingOilEL', 60, 'single'])
})

// ---------- Heizkostenverteiler und Ablesedienst (Heizung PR 12) ----------

test('Heizung PR 12: Skala und Faktor nur am Heizkostenverteiler, Faktor über 0; Werte des Ablesedienstes ab 0 und mit Datum', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('a', 'objekt-1', 'A', 50, 1)")
    connection.exec("INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('h1', 'objekt-1', 'Wohnzimmer', 'a', 'hkv', 'Einheiten')")
    connection.exec("INSERT INTO meters (id, property_id, name, unit_id, type, unit) VALUES ('k1', 'objekt-1', 'Kaltwasser', 'a', 'kaltwasser', 'm³')")
    assert.equal(rejects(connection, "UPDATE meters SET hca_scale = 'unit', rating_factor = 1.25 WHERE id = 'h1'"), null)
    assert.ok(rejects(connection, "UPDATE meters SET rating_factor = 0 WHERE id = 'h1'"), 'Faktor 0')
    assert.ok(rejects(connection, "UPDATE meters SET hca_scale = 'linear' WHERE id = 'h1'"), 'unbekannte Skala')
    assert.ok(rejects(connection, "UPDATE meters SET rating_factor = 1.0 WHERE id = 'k1'"), 'Faktor am Wasserzähler')
    assert.ok(rejects(connection, "UPDATE meters SET hca_scale = 'product' WHERE id = 'k1'"), 'Skala am Wasserzähler')
    assert.ok(rejects(connection, "UPDATE meters SET type = 'waerme' WHERE id = 'h1'"), 'Sparte wechselt, Faktor bleibt')
    connection.exec("INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp', 'objekt-1', 'gas')")
    // #792: Die Bauart der Heizkostenverteiler (`hca_model`) las nichts und fragte keine Oberfläche ab; die Spalte ist entfallen.
    assert.deepEqual(connection.rows("SELECT name FROM pragma_table_info('heating_plants') WHERE name = 'hca_model'"), [])
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h2025', 'hp', '2025-01')")
    const insert = (from: string, to: string, heat: number, water: string) =>
      rejects(connection, `INSERT INTO heating_service_values (heating_period_id, unit_id, "from", "to", heat_value, water_value) VALUES ('h2025', 'a', '${from}', '${to}', ${heat}, ${water})`)
    assert.equal(insert('2025-01-01', '2025-09-30', 340, '12'), null)
    assert.ok(insert('2025-10-01', '2025-09-30', 10, 'NULL'), 'Ende vor Beginn')
    assert.ok(insert('2025-10-01', '2025-12-31', -1, 'NULL'), 'negativ')
    assert.ok(insert('2025-10-01', '2025-12-31', 1, '-1'), 'Warmwasser negativ')
    assert.ok(insert('01.10.2025', '2025-12-31', 1, 'NULL'), 'kein ISO-Datum')
    assert.ok(insert('2025-01-01', '2025-12-31', 1, 'NULL'), 'gleicher Schlüssel')
    // Eine gelöschte Wohnung nimmt ihre Werte mit.
    connection.exec("DELETE FROM meters WHERE unit_id = 'a'")
    connection.exec("DELETE FROM units WHERE id = 'a'")
    assert.deepEqual(connection.rows('SELECT COUNT(*) FROM heating_service_values'), [[0]])
  } finally {
    cleanup()
  }
})

// ---------- Schätzung nach § 9a (Heizung PR 13) ----------

test('Schätzung: Wert ab 0, Begründung Pflicht, bekannter Weg und Teil, eine Zeile je Wohnung und Topf, fällt mit der Wohnung', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(einWohnung)
    connection.exec("INSERT INTO heating_plants (id, property_id, energy) VALUES ('hp1', 'objekt-1', 'gas')")
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")
    // Grund, Erfassung und Einheit (Durchsicht von #242, R-I1 und G-I1) hängen hinten an.
    const insert = (values: string, rest = "'deviceFailure', 'heatMeter', 'kWh'") => rejects(connection, `INSERT INTO heating_estimates (heating_period_id, unit_id, part, value, method, reason, confirmed, cause, capture, value_unit) VALUES (${values}, ${rest})`)
    assert.equal(insert("'h1', 'u1', 'heat', 12000, 'buildingAverage', 'Zähler defekt', 1"), null)
    assert.ok(insert("'h1', 'u1', 'heat', 11000, 'buildingAverage', 'Zähler defekt', 1"), 'dieselbe Wohnung und derselbe Topf zweimal')
    assert.ok(insert("'h1', 'u1', 'water', -1, 'buildingAverage', 'Zähler defekt', 0"), 'negativer Wert')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'buildingAverage', '  ', 0"), 'ohne Begründung')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'schaetzen', 'Zähler defekt', 0"), 'unbekannter Weg')
    assert.ok(insert("'h1', 'u1', 'heating', 30, 'buildingAverage', 'Zähler defekt', 0"), 'unbekannter Teil')
    assert.ok(insert("'h1', 'zz', 'water', 30, 'buildingAverage', 'Zähler defekt', 0"), 'unbekannte Wohnung')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'buildingAverage', 'Zähler defekt', 0", "'raten', 'heatMeter', 'm³'"), 'unbekannter Grund')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'buildingAverage', 'Zähler defekt', 0", "'deviceFailure', 'verdunster', 'm³'"), 'unbekannte Erfassung')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'buildingAverage', 'Zähler defekt', 0", "'deviceFailure', 'heatMeter', 'Liter'"), 'unbekannte Einheit')
    assert.ok(insert("'h1', 'u1', 'water', 30, 'buildingAverage', 'Zähler defekt', 0", "NULL, 'heatMeter', 'm³'"), 'ohne Grund')
    assert.deepEqual(connection.rows('SELECT confirmed FROM heating_estimates'), [[1]])
    connection.exec("DELETE FROM units WHERE id = 'u1'")
    assert.equal(Number(connection.rows('SELECT count(*) FROM heating_estimates')[0]?.[0]), 0)
  } finally {
    cleanup()
  }
})

// ---------- Pflichtangaben und Ausnahmen (Heizung PR 14) ----------

test('Heizperiode: Ausnahme nach § 11 mit Umfang und vereinbarter Abrechnung, Vereinbarung nach § 2, monatliche Information (je Heizperiode)', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(eineAnlage)
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")
    assert.deepEqual(connection.rows("SELECT exemption, exemption_scope, exemption_billing_agreed, agreed_otherwise, monthly_info_elsewhere FROM heating_periods")[0], [null, null, null, null, null])
    assert.ok(rejects(connection, "UPDATE heating_periods SET exemption = 'heim' WHERE id = 'h1'"), 'unbekannte Ausnahme')
    assert.ok(rejects(connection, "UPDATE heating_periods SET agreed_otherwise = 'pauschal' WHERE id = 'h1'"), 'unbekannte Vereinbarung')
    assert.ok(rejects(connection, "UPDATE heating_periods SET exemption_billing_agreed = 1 WHERE id = 'h1'"), 'Abrechnung vereinbart ohne Ausnahme')
    assert.ok(rejects(connection, "UPDATE heating_periods SET exemption = 'none', exemption_scope = 'heat' WHERE id = 'h1'"), 'Umfang ohne Ausnahme')
    assert.ok(rejects(connection, "UPDATE heating_periods SET exemption = 'lowDemand', exemption_scope = 'water' WHERE id = 'h1'"), 'unbekannter Umfang')
    assert.equal(rejects(connection, "UPDATE heating_periods SET exemption = 'lowDemand', exemption_scope = 'heat', exemption_billing_agreed = 1, agreed_otherwise = 'none', monthly_info_elsewhere = 1 WHERE id = 'h1'"), null)
  } finally {
    cleanup()
  }
})

test('Heizperiode: Vergleichswert (§ 6a Abs. 3 Nr. 4) und Klimafaktoren (Nr. 5) nur über 0 und nur mit Quelle', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec(eineAnlage)
    connection.exec("INSERT INTO heating_periods (id, plant_id, period) VALUES ('h1', 'hp1', '2025-01')")
    assert.match(rejects(connection, "UPDATE heating_periods SET info_reference_kwh_per_m2 = 0, info_reference_source = 'x' WHERE id = 'h1'") ?? '', /heating_periods_info_reference_positive/)
    assert.match(rejects(connection, "UPDATE heating_periods SET info_reference_kwh_per_m2 = 120 WHERE id = 'h1'") ?? '', /heating_periods_info_reference_source_complete/)
    assert.match(rejects(connection, "UPDATE heating_periods SET info_reference_kwh_per_m2 = 120, info_reference_source = '  ' WHERE id = 'h1'") ?? '', /heating_periods_info_reference_source_complete/)
    assert.equal(rejects(connection, "UPDATE heating_periods SET info_reference_kwh_per_m2 = 120, info_reference_source = 'Vergleichswerte des Ablesedienstes 2025' WHERE id = 'h1'"), null)
    assert.match(rejects(connection, "UPDATE heating_periods SET climate_factor = 1.08 WHERE id = 'h1'") ?? '', /heating_periods_climate_factor_source_complete/)
    assert.match(rejects(connection, "UPDATE heating_periods SET climate_factor_prev = 0, climate_factor_source = 'DWD' WHERE id = 'h1'") ?? '', /heating_periods_climate_factor_positive/)
    assert.equal(rejects(connection, "UPDATE heating_periods SET climate_factor = 1.08, climate_factor_prev = 1.15, climate_factor_source = 'DWD, Klimafaktoren 79100' WHERE id = 'h1'"), null)
    assert.ok(rejects(connection, "UPDATE heating_periods SET info_district_ghg = -1 WHERE id = 'h1'"), 'negative Emissionen')
  } finally {
    cleanup()
  }
})

test('Nutzungen: dieselbe Liste in Schema und shared/unitUsage.ts, in derselben Reihenfolge (#259)', () => {
  assert.deepEqual([...schema.UNIT_USAGES], [...SHARED_UNIT_USAGES])
})

// ---------- Zimmer einer Wohnung (#573) ----------

test('Zimmer: Verweis auf eine Wohnung mit RESTRICT, nie auf sich selbst, roomSplit nur Fläche oder Personen', async () => {
  const { connection, cleanup } = await freshDb()
  try {
    connection.exec("INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('w', 'objekt-1', 'Wohnung', 80, 0)")
    assert.equal(rejects(connection, "INSERT INTO units (id, property_id, name, area_m2, participates, parent_unit_id) VALUES ('z', 'objekt-1', 'Zimmer', 15, 1, 'w')"), null)
    assert.ok(rejects(connection, "INSERT INTO units (id, property_id, name, area_m2, participates, parent_unit_id) VALUES ('x', 'objekt-1', 'X', 15, 1, 'gibt-es-nicht')"), 'Wohnung muss bestehen')
    assert.ok(rejects(connection, "UPDATE units SET parent_unit_id = 'w' WHERE id = 'w'"), 'nicht in sich selbst')
    assert.ok(rejects(connection, "DELETE FROM units WHERE id = 'w'"), 'eine Wohnung mit Zimmern wird nicht still gelöscht')
    assert.equal(rejects(connection, "DELETE FROM units WHERE id = 'z'"), null)
    connection.exec("INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('c', 'objekt-1', '2025-01', 'Wasser', 'Wasser', 100, 'meter')")
    assert.equal(rejects(connection, "UPDATE cost_items SET room_split = 'persons' WHERE id = 'c'"), null)
    assert.ok(rejects(connection, "UPDATE cost_items SET room_split = 'tage' WHERE id = 'c'"), 'unbekannte Teilung')
  } finally {
    cleanup()
  }
})
