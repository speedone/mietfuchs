// Der Schnappschuss: der Ausschnitt des Datenbestands, aus dem die Abrechnung eines Jahres
// entsteht.
//
// Warum es ihn gibt: Bisher las die Berechnung unmittelbar den Datenbestand, den die Ablage im
// Speicher hält. Damit hing das Herzstück von Mietfuchs an der Bauart des Speichers. Hier
// verläuft nun die Grenze. Die Ablage füllt den Schnappschuss, die Berechnung liest ihn, und
// welcher Speicher dahinter liegt (heute die JSON-Datei, später eine Datenbank), bleibt ihr
// verborgen:
//
//     Speicher -> Repository -> Schnappschuss -> Berechnung -> Ergebnis
//
// Worin er sich von `Db` unterscheidet: `Db` ist die Gestalt der Datei, vollständig und über
// alle Jahre. Der Schnappschuss führt nur, was die Berechnung wirklich liest. Die Einstellungen
// fehlen ganz, ebenso die Kontaktdaten des Mieters, die Kaution, die Belegdatei einer
// Kostenposition und die Zimmerzahl einer Wohnung. Man soll ihm ansehen, woraus eine Abrechnung
// entsteht. Die Felder sind deshalb mit `Pick` aus den Domänentypen in shared/types.ts
// geschnitten und nicht neu erfunden: Was dort dazukommt, kommt hier nur an, wenn es jemand
// bewusst aufnimmt.

import { readDay, withReadableDays, type DayNote } from './readableDays.ts'
import { storedClaimDesignation } from '../../shared/claims.ts'
import type { StoredTenantClaim, SettlementDispatch, BillingPeriod, Co2Refund, Co2Statement, CostItem, DegreeDayValue, Equipment, FrozenFuelCarry, FuelDelivery, HeatingEnergy, HeatingEstimate, HeatingPeriodData, HeatingPlant, HeatingServiceValue, InterimGap, LawOverride, Meter, MonthlyInfoRow, OperatingPowerCredit, OperatingPowerDeduction, Payment, PeriodKey, PeriodRules, Property, Reading, StockValue, Tenancy, Unit, LandlordVatStep, MonthVat, InstallmentPlan } from '../../shared/types.ts'
import { landlordStatusAt, vatTreatmentAt } from '../../shared/vat.ts'
import { kindAt } from '../../shared/unitKind.ts'
import { monthsBetween } from '../../shared/monthlyInfo.ts'
import { calendarPeriod, calendarYearPeriod, parsePeriodKey, periodContaining, periodLabel, periodOfKey, previousPeriod, rulesOf, settlementDeadline, startYearOf } from '../../shared/period.ts'
import { hasOwnRhythm, heatingPeriodsEndingIn, lineRoot, plantRules, sameFuelLine, settledSeparately, settlementKeyOf, type PlantWay } from '../../shared/heatingPeriod.ts'
import { isStockEnergy } from '../../shared/fuelStock.ts'
import { asBilledPlant } from '../../shared/heatDelivery.ts'
import { germanDate } from '../../shared/law/register.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { openFrozen } from './frozenStand.ts'
import { absorbedPrepaymentsOf } from './absorbedPrepayments.ts'
import { standExtract } from './db/standText.ts'
import type { AbsorbedPrepayment, DeferredRent } from './rentAllocation.ts'
import { deferredRentOf } from './installments.ts'
import { arrearsSuperseded } from './tenantClaims.ts'
import { rentTransferMonth } from '../../shared/archive.ts'
import { compareText } from './apportion.ts'
import { isFuelMarked, isStockFuelItem, readFrozenStock, settledByDefault, stockKeysOf, stockTemplateOfLine, type LayerVatSource, type PreviousFuel, type StockPeriodInput } from './fuelStock.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { roomView, type RoomView } from '../../shared/rooms.ts'
import { withRoomEstimates, type RoomEstimate } from './kernel/roomAreas.ts'
import { selfActive } from './heating.ts'
import { soleOutflowYear } from './outflow.ts'
import { withCaretakerOffsets } from './caretaker.ts'
import type { Db } from './store.ts'

// Gelesen werden Kennung, Name (für Abrechnung und Warnungen), Wohnfläche und die beiden
// Kennzeichen der Beteiligung samt der Personenzahl des eigenen Haushalts. Zimmerzahl, Etage
// und Notiz sind reine Stammdaten und haben auf die Verteilung keinen Einfluss.
export type SnapshotUnit = Pick<Unit, 'id' | 'name' | 'areaM2' | 'participates' | 'selfUsed' | 'selfPersons' | 'mea' | 'noConnection' | 'localRents' | 'usageChanges' | 'parentUnitId'> & Partial<Pick<Unit, 'kind' | 'kindChanges'>>

// Gelesen werden Kennung, Wohnung, Mietername, Zeitraum und die drei Staffeln samt der
// Jahreskorrektur der Vorauszahlung. `persons` bleibt dabei, weil es der Rückfall ist, wenn
// `personHistory` leer ist. Kontakt, Bankverbindung, Kaution und Vertragsdaten fehlen.
export type SnapshotTenancy = Pick<
  Tenancy,
  | 'id'
  | 'unitId'
  | 'tenantName'
  | 'persons'
  | 'personHistory'
  | 'start'
  | 'end'
  | 'prepayments'
  | 'prepaymentOverrides'
  | 'baseRents'
  | 'costModel'
  | 'heatingModel'
  // Durchsicht S-2: welche Heizung der Mieter selbst betreibt (Hinweis zum Betriebsstrom).
  | 'selfSupplyKind'
  | 'flatRates'
  | 'parking'
  | 'parkingRents'
  // Direkt an Dritte gezahlte Kosten, nur für die verbilligte Vermietung in der Steuerübersicht (#257).
  | 'directCharges'
  // Datum des Mietvertrags, für den Hinweis zur Umstellung auf Wärmelieferung (Heizung PR 16, § 556c BGB) und für
  // § 5d Abs. 4 CO2KostAufG (Heizung PR 18), dazu der Tag der Mitteilung nach § 5d Abs. 4.
  | 'contractDate'
  | 'halfSplitNoticeOn'
  // An Angehörige vermietet (#96 PR 2), nur für den Kopf der Anlage V; die Abrechnung liest es nicht.
  | 'relative'
  // Fälligkeit der Miete laut Vertrag (#334): Rückstand im Mietkonto und Zehn-Tage-Regel der Steuer.
  | 'rentDue'
  | 'rentDueDay'
  | 'firstRentAtStart'
  // Hauswarttätigkeiten (#830): Kostenarten, die der Mieter selbst erledigt (Abrechnung), und die mit der Miete
  // verrechnete Vergütung (Hinweis der Abrechnung; Mietkonto und Steuer über die Verrechnung in `payments`).
  | 'caretakerTasks'
  | 'caretakerFees'
  // Kleinreparaturklausel (#982), nur für die Einnahmen der Steuer (`smallRepairIncome`).
  | 'smallRepair'
  // Die vereinbarte Kaution, nur für den Hinweis der Steuer auf eine als Miete erfasste Kaution (#312 PR 2, E9).
  | 'depositCents'
  // Heizstaffel und Heizkorrekturen (Heizung PR 5)
  | 'heatingPrepayments'
  | 'heatingPrepaymentOverrides'
  // Umsatzsteuer (#316): Staffel und Bestätigungen, aufgelöst zu `vatMonths`.
  | 'vat'
  | 'vatConfirmations'
  // Ob die Vorauszahlungen in Rechnung gestellt wurden (S1-6a, `charge.prepayment.invoiced`).
  | 'prepaymentInvoiced'
> & {
  // Das Altformat der Vorauszahlung: ein fester Monatsbetrag statt einer Staffel. Im
  // Datenmodell gibt es das Feld nicht mehr, `load()` in store.ts wandelt es bei jedem
  // Einlesen um und löscht es. `computePrepaymentCents` liest es trotzdem weiterhin, und
  // deshalb steht es hier: Der Schnappschuss ist der Vertrag zwischen Ablage und Berechnung,
  // und was die Berechnung liest, muss darin vorkommen. Sonst baut ein späteres Repository
  // seine Mietverhältnisse ohne dieses Feld zusammen, der Übersetzer schweigt dazu, und ein
  // Bestand, der nie durch die Migration gelaufen ist, steht plötzlich ohne Vorauszahlung da.
  prepaymentMonthlyCents?: number
  // #790: offene Vorauszahlungen im Saldo einer abgeschlossenen Abrechnung; nur `snapshotFor` und `heatingSnapshotFor`
  // setzen es (absorbedPrepayments.ts).
  absorbedPrepayments?: readonly AbsorbedPrepayment[]
  // Umsatzsteuer (#316, S1-4): die Behandlung je Monat des Zeitraums, aufgelöst in `snapshotFor` aus der Staffel des
  // Mietverhältnisses, der Art der Einheit und dem Status des Vermieters (Objekt mit eigenem Status, sonst
  // Einstellungen). Nur bei Mietverhältnissen mit Staffel; calc.ts liest keine Einstellungen.
  vatMonths?: readonly MonthVat[]
  // #988: Ratenvereinbarungen über einen Mietrückstand (Stundung); nur `snapshotFor` setzt es (installments.ts).
  deferredRent?: readonly DeferredRent[]
  // #1119: Ab diesem Monat führt ein anderes Programm die Mieten des Objekts (`Property.rentElsewhereFrom`); nur
  // `snapshotFor` und `heatingSnapshotFor` setzen es. Gelesen von rentAllocation.ts (`ledgerTenancy`, `rentElsewhereOf`).
  rentElsewhereFrom?: string
  // #1161: Ab diesem Monat gebührt die Miete dem Erwerber (verkauft oder übertragen, `rentTransferMonth` in
  // shared/archive.ts); nur gesetzt, wenn das Mietverhältnis dann noch läuft. Gelesen von rentAllocation.ts (`ledgerTenancy`).
  rentTransferFrom?: string
}

// Gelesen werden Kennung, Zeitraum, Kostenart, Beschreibung, Betrag, Schlüssel samt seiner Angaben
// und der Lohnanteil nach §35a. Der Rechnungssteller und die Belegdatei fehlen: Sie stehen auf
// der Abrechnung nicht und verteilen nichts.
export type SnapshotCostItem = Pick<
  CostItem,
  | 'id'
  | 'period'
  // Leistungszeitraum, Jahr der Zahlung und Brennstoffmerkmal (#208): für die Hinweise zum
  // Zeitraum, den Vorschlag nach § 560 im Rumpf und die Steuer.
  | 'serviceFrom'
  | 'serviceTo'
  | 'taxYear'
  // Kleinreparatur des Mieters (#982), nur für die Einnahmen der Steuer; die Abrechnung liest es nicht.
  | 'smallRepair'
  // Das Zahlungsdatum für die Steuer (#255, PR 3); die Abrechnung liest es nicht.
  | 'paidOn'
  // Die Verteilung nach § 82b EStDV (#262), nur für die Steuer über `deductionPlan` (outflow.ts); die Abrechnung liest
  // sie nie (Wächter in calc-steuer-verteilung.test.ts).
  | 'spreadYears'
  | 'heatingPart'
  // Ziel bei der eigenen Heizkostenabrechnung und „nur Heizung“ bei freien Schlüsseln (Heizung PR 10).
  | 'heatingTarget'
  | 'category'
  | 'description'
  | 'amountCents'
  | 'key'
  | 'directUnitId'
  | 'meterType'
  | 'customShares'
  | 'participantUnitIds'
  | 'externalBasis'
  | 'tenancyAmounts'
  | 'tenancyAmountsVat'
  | 'selfAmounts'
  // Sammelbetrag des Messdienstes (#704): nur für Bezeichnung und Hinweise; verteilt wird nicht danach.
  | 'includesWater'
  // Die Umlagevereinbarung je Mietverhältnis (#258): wer die Position laut Vertrag nicht trägt.
  | 'notAgreedTenancyIds'
  | 'doneByCaretaker'
  | 'namedTenancyIds'
  // Bezugszähler und verteilter Rest (#98): die Berechnung liest ihn bei Positionen nach Verbrauch; fehlend heißt wie bisher.
  | 'meterRest'
  // Wie der Zähler einer Wohnung auf ihre Zimmer geht (#573); fehlend heißt Fläche.
  | 'roomSplit'
  // Schlüssel nach Anzahl der Geräte (#801, Entwurf 7): die Art und wessen Vertrag ihn vorsieht.
  | 'deviceKind'
  | 'keyAgreedTenancyIds'
  // Vorwegabzug für Gewerbe (#1015): ein Betrag oder Anteil vorweg auf die Gewerbeeinheiten; fehlend heißt wie bisher.
  | 'commercialShare'
  | 'labor35aCents'
  | 'labor35aKind'
  // Umsatzsteuer (#316, S1-6a): die Steuer im Betrag, verteilt wie der Betrag (`inputVatCents` der Zeilen).
  | 'inputVatCents'
  // Nur für den Hinweis auf eine mögliche Doppelung (shared/duplicates.ts); verteilt wird nach
  // keinem der beiden.
  | 'vendor'
  | 'invoiceFile'
  // Die Heizanlage (Heizung PR 5): Positionen einer Anlage mit eigener Heizperiode tragen deren Schlüssel.
  | 'heatingPlantId'
  // Die Lieferung (Heizung PR 7): Der Teil einer anderen Heizperiode folgt dem Schlüssel der Position.
  | 'fuelDeliveryId'
  // Betriebsstrom (Heizung PR 15): Kennzeichnung und Verweis für den Hinweis auf den doppelt verteilten
  // Betriebsstrom, die Grundlage der Schätzung für den Rechenweg (P-W1); verteilt wird nach keinem.
  | 'operatingPower'
  | 'operatingPowerItemId'
  | 'operatingPowerBasis'
  // Die Stromrechnung eines Abzugs (Durchsicht von #252, G-K3): für die Hinweise zu Verteilung und Summe.
  | 'operatingPowerGeneralId'
  // #270: ob ein Abzug ohne Verweis dem Messdienst gemeldet ist (Steuer und Hinweis; verteilt wird nicht danach).
  | 'operatingPowerReported'
  // Die aufgeteilte Rechnung (#455): für die Hinweise „Betrag passt nicht zum Anteil“ und auf doppelte Positionen;
  // verteilt wird nicht danach.
  | 'sourceId'
>

// Gelesen werden Kennung, Wohnung (null = Hauptzähler) und Zählertyp, dazu die Angaben zur
// Heizanlage (Heizung PR 4): Ein Zähler der Anlage ist kein Hauptzähler des Hauses, und
// Fernablesbarkeit und Einbau entscheiden über die Kürzung nach § 12 Abs. 1 Satz 2 HeizkostenV. Der
// Name nur für diesen Hinweis, deshalb optional; Zählernummer und Maßeinheit sind Anzeige, die
// Jahresübersicht der Zähler-Seite gibt nur `meterId` zurück und der Browser stellt sie daneben.
export type SnapshotMeter = Pick<Meter, 'id' | 'unitId' | 'type' | 'heatingPlantId' | 'heatingRole' | 'remoteReadable' | 'installedOn'> & Partial<Pick<Meter, 'name'>>
  // Skala und Bewertungsfaktor eines Heizkostenverteilers (Heizung PR 12).
  & Partial<Pick<Meter, 'hcaScale' | 'ratingFactor'>>
  // Eichjahr (Heizung PR 21): nur für den Hinweis auf der Zähler-Seite, keine Zahl hängt daran.
  & Partial<Pick<Meter, 'calibratedUntil'>>
  // Was ein Zähler ohne Wohnung misst (#98): `common` zählt nie als Hauptzähler und nie in eine Basis. Fehlend heißt `property`.
  & Partial<Pick<Meter, 'scope'>>
  // Zwei Tarife (#1023): nur für die Schnittstelle, keine Verteilung liest es.
  & Partial<Pick<Meter, 'twoTariffs'>>
  // Zählernummer: nur für den Ausweis einer Grenze ohne Ablesung (Befund M7 aus #341), keine Zahl hängt daran.
  & Partial<Pick<Meter, 'meterNumber'>>
  // Maßeinheit: für das Ableseergebnis der eigenen Heizkostenabrechnung (UI-Durchsicht H5) und seit #342 für die
  // gemeinsame Einheit, in der Verbräuche verschiedener Zähler zusammengezählt werden (shared/meterUnits.ts).
  // Optional nur für von Hand gebaute Schnappschüsse der Tests; dann rechnet nichts um.
  & Partial<Pick<Meter, 'unit'>>

// Die Heizanlagen des Objekts (Heizung PR 4), eingedampft auf das, was die Berechnung liest. Seit
// Heizung PR 5 dazu Name, eigene Heizperiode und die Spannen nach Weg d; fehlen sie (ein von Hand
// gebauter Schnappschuss), folgt die Anlage dem Objekt und rechnet nichts getrennt ab. Seit PR 6 der
// Energieträger, Pflicht: Von ihm hängt ab, ob CO₂-Kosten aufzuteilen sind. Seit PR 7 die
// CO₂-Merkmale (§ 8, § 9, § 2 Abs. 4 Satz 2 CO2KostAufG); fehlen sie, hat die Anlage keine.
export type SnapshotHeatingPlant = Pick<HeatingPlant, 'id' | 'energy' | 'method' | 'source' | 'devicesRemote' | 'devicesInstalledAfter2021' | 'newDevicesInstall' | 'units'>
  & Partial<Pick<HeatingPlant, 'name' | 'periodStartMonth' | 'periodChanges' | 'separateSpans' | 'separateSettlement' | 'nonResidential' | 'restriction' | 'districtEtsNew' | 'secondPrepaymentCoversWater' | 'supply' | 'endsOn' | 'replacesPlantId' | 'buildingWith' | 'takesOverStock'>>
  // Eigene Heizkostenabrechnung (Heizung PR 10). Fehlt ein Feld, gilt die Vorgabe der Spalte
  // (`combined`, `area`, `degreeDays`); `capture` und die Angaben zur Wärmepumpe fehlen dann.
  & Partial<Pick<HeatingPlant, 'changeSplit' | 'hotWater' | 'capture' | 'areaBasisHeat' | 'capturedOnOct2024' | 'captureInstalledOn' | 'heatPumpInstalledOn' | 'selfSpans' | 'basisValues'>>
  // Erzeuger der Anlage für den Warmwasseranteil nach einer Formel (Heizung PR 11).
  & Partial<Pick<HeatingPlant, 'heatGeneration' | 'heatPumpMajority'>>
  // Wie der Betriebsstrom erfasst ist (#266), nur für den Hinweis „Betriebsstrom fehlt“; fehlt sie, keine Angabe.
  & Partial<Pick<HeatingPlant, 'operatingPowerHandling'>>
  // Wärmelieferung (Heizung PR 16): Bei Contracting trägt `energy` die Energie der Abrechnung (Fernwärme) und
  // `fuelEnergy` den Brennstoff des Lieferanten (`asBilledPlant` in shared/heatDelivery.ts, gesetzt in
  // `snapshotFor` und `heatingSnapshotFor`). Fehlen die Felder, ist es keine Wärmelieferung durch einen Dritten.
  & Partial<Pick<HeatingPlant, 'contracting' | 'heatDeliverySince' | 'previousSupply' | 'switchAnnouncedOn'>>
  & { fuelEnergy?: HeatingEnergy }
  // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18): Heizung nach § 43 Abs. 1 GModG, Notfalleinbau, Neubau. Fehlen die
  // Felder, ist es keine solche Heizung, und keine Zahl ändert sich.
  & Partial<Pick<HeatingPlant, 'gmodg43InstalledOn' | 'emergencyInstall' | 'emergencyPriorDuty' | 'newBuildingFirstUse' | 'buildingApplicationBefore20260513'>>
// Seit Heizung PR 9 die Versorgung (`supply`); fehlt sie, ist die Anlage zentral.
// Die Angaben je Heizperiode, die die Berechnung liest: Warmwasser laut Messdienst (Heizung PR 6, #211)
// und der Vorrat (Heizung PR 8). Die Felder des Vorrats sind optional, damit ein von Hand gebauter
// Schnappschuss ohne Vorrat sie nicht nennen muss; fehlen sie, gibt es keinen.
export type SnapshotHeatingPeriodRow = Pick<HeatingPeriodData, 'plantId' | 'period' | 'dhwMethod' | 'dhwUnmeasurable'>
  & Partial<Pick<HeatingPeriodData, 'stockUnit' | 'openingQuantity' | 'openingCostCents' | 'openingEmissionsKg' | 'openingCo2Cents' | 'openingInvoicedBefore2023' | 'openingAlreadySettled' | 'openingVatCents' | 'closingQuantity' | 'closingMeasuredOn'>>
  // Anteil nach Verbrauch und gemessene Wärme (Heizung PR 10).
  & Partial<Pick<HeatingPeriodData, 'heatConsumptionPct' | 'waterConsumptionPct' | 'insulationRule' | 'dhwHeatKwh' | 'totalHeatKwh'>>
  // Eingaben der Volumenformel (Heizung PR 11).
  & Partial<Pick<HeatingPeriodData, 'dhwVolumeM3' | 'dhwTempC'>>
  // § 10, § 6a, § 11 und § 2 HeizkostenV je Heizperiode (Heizung PR 14). Fehlt ein Feld, gilt es als nicht
  // beantwortet; dann gilt die vorige Heizperiode der Linie (server/src/heatingInfo.ts).
  & Partial<Pick<HeatingPeriodData, 'above70Agreed' | 'infoTaxesText' | 'infoDistrictGhg' | 'infoDistrictPef' | 'climateFactor' | 'climateFactorPrev' | 'climateFactorSource' | 'consumerContract'
    | 'infoReferenceKwhPerM2' | 'infoReferenceSource' | 'exemption' | 'exemptionScope' | 'exemptionBillingAgreed' | 'agreedOtherwise' | 'monthlyInfoElsewhere' | 'infoComparisonSource'>>

export const wayOf = (p: SnapshotHeatingPlant): PlantWay => ({
  periodStartMonth: p.periodStartMonth ?? null, periodChanges: p.periodChanges ?? [], separateSpans: p.separateSpans ?? [],
})

// Eine Heizperiode, die in P endet (Heizung PR 5, Entwurf 5.8): mit ihren Positionen und denen ihrer
// Vorperiode (für den Vorschlag nach § 560). `separate`: nach Weg d getrennt abgerechnet; dann steht
// sie nicht in P.
export type SnapshotHeatingPart = {
  plantId: string
  period: BillingPeriod
  previous: BillingPeriod
  items: SnapshotCostItem[]
  previousItems: SnapshotCostItem[]
  // Für den Vergleich mit dem Vorjahr (#141, Schlüssel und Doppelungen): die Heizpositionen, die im
  // Abrechnungszeitraum vor P abgerechnet wurden (`settlementKeyOf`), mit dem Schlüssel der
  // Vorperiode, damit der Vergleich sie findet. Meist sind das genau `previousItems`; dazu kommt eine
  // Heizposition ohne Anlage aus einem Zeitraum, der vor dem Einrichten der eigenen Heizperiode
  // abgeschlossen war und deshalb nie umgeschlüsselt wurde (Entwurf 3.0).
  comparableItems: SnapshotCostItem[]
  separate: boolean
}

// Was ein Schnappschuss rechnet, wenn nicht die Betriebskostenabrechnung: die Heizkostenabrechnung
// einer Heizperiode (Weg d) oder die Heizperiode, die eine Abrechnung P nach Weg b aufnimmt.
export type SnapshotScope = { kind: 'heating' | 'heatingPart'; plant: SnapshotHeatingPlant }

// Gelesen werden Zähler, Datum, Stand und der Zählerwechsel mit dem Endstand des alten Geräts.
// Die eigene Kennung der Ablesung und die Notiz braucht die Verbrauchsrechnung nicht.
// Seit Heizung PR 10 die Grenze einer Ablesung aus dem Mieterwechsel (`interimFor`), optional. Seit #98 die
// Kennzeichnung „geschätzt“ mit Begründung, optional; sie ändert keine Zahl, nur die Texte. `lowValue` und
// `oldEndLowValue` (#1023) sind der Teil NT der Summe, nur für die Übersicht je Zähler; keine Verteilung liest sie.
export type SnapshotReading = Pick<Reading, 'meterId' | 'date' | 'value' | 'replacement' | 'oldEndValue'> & Partial<Pick<Reading, 'interimFor' | 'estimated' | 'estimateReason' | 'lowValue' | 'oldEndLowValue'>>

// Gelesen werden Kennung, Mietverhältnis, Datum, Betrag, Art und Monat laut Verwendungszweck. Die Tilgung nach
// § 366 BGB (rentAllocation.ts, #281) braucht die Kennung als Nachrang beim Sortieren und zum Zusammenlegen der Teile;
// die Notiz braucht die Berechnung nicht. Die Art (#280) ist optional, fehlend heißt Miete (`isRentPayment` in
// calc.ts): Die db.json und der eingefrorene Eingang (Stand 0000) kennen sie nicht, ebenso wenig den Monat.
// `caretakerOffset` (#830): keine erfasste Zahlung, sondern die mit der Miete verrechnete Vergütung für
// Hauswarttätigkeiten eines Monats, gebildet in `snapshotOfPeriod` (caretaker.ts). Sie tilgt wie eine Mietzahlung mit
// Monat laut Verwendungszweck, beginnt aber nie die Erfassung des Mietkontos (`recordingStart`).
export type SnapshotPayment = Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents'> & Partial<Pick<Payment, 'kind' | 'designatedMonth' | 'designatedComponent'>> & { caretakerOffset?: true }

// Die abgeschlossene (eingefrorene) Abrechnung des Jahres, eingedampft auf das, was die
// Berechnung daraus liest: den Eigenanteil selbstgenutzter Wohnungen (als Summe und je Position,
// #163) und die Vorauszahlungen, die auf dem zugestellten Papier standen. Beides nimmt die Steuerübersicht von dort, damit sie
// nicht von der versendeten Abrechnung abweicht. `null` heißt, das Jahr ist nicht abgeschlossen;
// dann rechnet die Steuerübersicht selbst.
export type SnapshotClosedSettlement = {
  selfUsedShareCents: number
  // Was die zugestellte Abrechnung bei den Vorauszahlungen ansetzte (#70). Dieselbe Begründung
  // wie beim Eigenanteil: Die Steuerübersicht nennt diese Zahl als die der Abrechnung, und für
  // ein abgeschlossenes Jahr ist das die des Archivstücks und nicht die, die die heutigen Daten
  // ergäben.
  prepaymentCents: number
  prepaymentOverridden: boolean
  // Der Eigenanteil je Kostenposition und ob die Abrechnung sie gar nicht verteilen konnte, aus
  // der Zerlegung des Vermieteranteils (#142). Die Steuerübersicht teilt damit die Werbungskosten
  // auf (#163). `null`: Das Archivstück kennt die Zerlegung nicht (vor #142). Optional, weil
  // Schnappschüsse, die eine Prüfung von Hand baut, ihn nicht brauchen; fehlt er, gilt dasselbe
  // wie bei `null`.
  selfUseByItem?: Record<string, FrozenItemSelfUse> | null
  // Die Positionen des eingefrorenen Stands mit ihrem Betrag, aus den Zeilen der Mieter und des
  // Vermieters (#163, Durchsicht). Eine Position, die hier fehlt oder deren Betrag sich seither
  // geändert hat, stand so nicht auf dem Papier; die Steuerübersicht rechnet sie heute. `null`:
  // Das Archivstück lässt sich nicht lesen; fehlt das Feld, gilt dasselbe.
  itemTotals?: Record<string, number> | null
  // Die Übertragszeilen der Mieter (Heizung PR 7), für die Gutschrift je Mieter bei einer zu hohen
  // Schätzung (8.2, A4). Fehlt das Feld, gibt es keine.
  fuelCarryRows?: FrozenFuelRow[]
  // Die Überträge des eingefrorenen Stands je Anlage, Heizperiode und Lieferung (Nachprüfung von #233).
  fuelCarries?: FrozenFuelCarryOut[]
  // Die als storniert behandelten Lieferungen des eingefrorenen Stands je Anlage und Heizperiode (Runde 2 zu
  // Startwert 515). Fehlt das Feld, gab es keine oder der Stand ist älter.
  fuelCancelled?: FrozenFuelCancelled[]
  // Der Vorrat des eingefrorenen Stands (Heizung PR 8, G-A4), je `Anlage:Heizperiode`: der Endbestand,
  // aus dem die Folgeperiode ihren Anfangsbestand liest, und der Anfangsbestand, wenn er aus der
  // Vorperiode übernommen war; dann ist er deren Endbestand. Fehlt das Feld, kennt der Stand keinen.
  stockClosings?: Record<string, StockValue> | null
  stockOpenings?: Record<string, StockValue> | null
}
// `selfWithoutBasisCents`: der private Teil einer nicht verteilten Position (`SettlementRow.selfWithoutBasisCents`, #1424).
export type FrozenItemSelfUse = { selfCents: number, noBasis: boolean, selfWithoutBasisCents?: number }

// Ein Abschluss im Bestand (db/read.ts `StoredClosedSettlement`): der Auszug, sein Zeitraum und wann abgeschlossen wurde
// (`closedAt`, ISO-Zeitpunkt, Spalte NOT NULL). Den Tag liest `absorbedPrepaymentsOf` als Stichtag (#790, Durchsicht
// von 0e56d579, S1); der Auszug `SnapshotClosedSettlement` selbst trägt ihn nicht, denn ein Schnappschuss eines
// Zeitraums braucht ihn nicht.
// `dispatches`: Versand je Mieter (#699), nur mit Angaben.
export type SnapshotClosedArchive = SnapshotClosedSettlement & { period: PeriodKey; closedAt: string; dispatches?: readonly SettlementDispatch[] }
export type SnapshotClosedHeatingArchive = SnapshotClosedArchive & { plantId: string }

// Die Eigenanteile je Position aus den Zeilen des Vermieteranteils. Fehlt einer Zeile die
// Zerlegung, ist das Archivstück älter als #142, und dann gibt es keine Auskunft je Position:
// Eine teilweise gelesene wäre eine Behauptung über die übrigen Zeilen.
function selfUseOf(landlord: unknown): Record<string, FrozenItemSelfUse> | null {
  if (landlord === null || typeof landlord !== 'object') return null
  const rows: unknown = Reflect.get(landlord, 'rows')
  if (!Array.isArray(rows)) return null
  const result: Record<string, FrozenItemSelfUse> = {}
  for (const row of rows) {
    if (row === null || typeof row !== 'object') return null
    const id: unknown = Reflect.get(row, 'costItemId')
    const parts: unknown = Reflect.get(row, 'landlordParts')
    if (typeof id !== 'string' || !Array.isArray(parts)) return null
    const entry = result[id] ?? { selfCents: 0, noBasis: false }
    for (const part of parts) {
      if (part === null || typeof part !== 'object') continue
      const reason: unknown = Reflect.get(part, 'reason')
      const cents: unknown = Reflect.get(part, 'cents')
      if (reason === 'selfUse' && typeof cents === 'number') entry.selfCents += cents
      if (reason === 'noBasis') entry.noBasis = true
    }
    const without: unknown = Reflect.get(row, 'selfWithoutBasisCents')
    if (typeof without === 'number') entry.selfWithoutBasisCents = without
    result[id] = entry
  }
  return result
}

// Die Beträge der Positionen, die im eingefrorenen Stand vorkommen: in einer Zeile eines Mieters
// oder des Vermieters. Eine Position, die ganz bei den Mietern lag, hat keine Zeile des Vermieters
// und gehört trotzdem dazu.
function itemTotalsOf(settlement: object): Record<string, number> | null {
  const rowsOf = (holder: unknown): unknown[] | null => {
    if (holder === null || typeof holder !== 'object') return null
    const rows: unknown = Reflect.get(holder, 'rows')
    return Array.isArray(rows) ? rows : null
  }
  const statements: unknown = Reflect.get(settlement, 'statements')
  const landlordRows = rowsOf(Reflect.get(settlement, 'landlord'))
  if (!Array.isArray(statements) || landlordRows === null) return null
  const rows = [...statements.flatMap((st) => rowsOf(st) ?? []), ...landlordRows]
  const result: Record<string, number> = {}
  for (const row of rows) {
    if (row === null || typeof row !== 'object') return null
    const id: unknown = Reflect.get(row, 'costItemId')
    const total: unknown = Reflect.get(row, 'totalCents')
    if (typeof id !== 'string' || typeof total !== 'number') return null
    result[id] = total
  }
  return result
}

// **Der eine Auszug aus einem eingefrorenen Berechnungsstand**, und zwar für beide Wege: die
// JSON-Datei unten und die Datenbank (`readClosedSettlements` in db/read.ts). Er nimmt `unknown`
// und nicht `Settlement`, denn ein Archivstück hat eine frühere Version geschrieben, und ein Typ
// darüber wäre eine Behauptung über etwas, für das niemand mehr geradesteht.
//
// **Dass er nur einmal dasteht, ist der Punkt.** Vorher zog die Datei ihre Felder mit
// `?? 0` und `?? []` heraus und die Datenbank mit geprüften Schritten. Bei sauberen Daten kam
// dasselbe heraus, bei krummen nicht: `statements` als Objekt statt als Liste warf auf dem einen
// Weg und ergab auf dem anderen 0. Zwei Leser desselben Archivstücks, die sich uneinig sind,
// sind genau die Sorte Unterschied, die beim Umstieg als „Abrechnung weicht ab“ auffällt und
// dann niemand erklären kann.
//
// Fehlt etwas, gilt 0 beziehungsweise „keine Korrektur“. Das ist die richtige Antwort und keine
// Notlösung: Was nicht auf dem Papier stand, hat der Mieter auch nicht bekommen. Ein
// Schnappschuss von vor v0.3.0 kennt den Eigenanteil noch gar nicht.
// Eine Übertragszeile eines eingefrorenen Stands (Heizung PR 7): `costItemId` ist
// `fuel:<Lieferung>:<Heizperiode>:<andere Heizperiode>:<Position>`.
export type FrozenFuelRow = { costItemId: string; tenancyId: string; tenantName: string; unitName: string; shareCents: number }

// Die Übertragszeilen aus einem Archivstück, wie `frozenSettlementOf` es liest: Was keine Zeile der Art
// `fuelCarry` ist oder nicht die erwartete Gestalt hat, fällt weg.
export function frozenFuelRowsOf(settlement: unknown): FrozenFuelRow[] {
  const stand = openFrozen(settlement)
  if (stand === null) return []
  const statements: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(statements)) return []
  const rows: FrozenFuelRow[] = []
  for (const st of statements) {
    if (st === null || typeof st !== 'object') continue
    const tenancyId: unknown = Reflect.get(st, 'tenancyId')
    const tenantName: unknown = Reflect.get(st, 'tenantName')
    const unitName: unknown = Reflect.get(st, 'unitName')
    const list: unknown = Reflect.get(st, 'rows')
    if (typeof tenancyId !== 'string' || !Array.isArray(list)) continue
    for (const r of list) {
      if (r === null || typeof r !== 'object' || Reflect.get(r, 'kind') !== 'fuelCarry') continue
      const costItemId: unknown = Reflect.get(r, 'costItemId')
      const shareCents: unknown = Reflect.get(r, 'shareCents')
      if (typeof costItemId !== 'string' || typeof shareCents !== 'number') continue
      rows.push({ costItemId, tenancyId, tenantName: typeof tenantName === 'string' ? tenantName : '', unitName: typeof unitName === 'string' ? unitName : '', shareCents })
    }
  }
  return rows
}

// Was ein eingefrorener Stand je Anlage, Heizperiode und Lieferung in eine andere Heizperiode übertragen
// hat (`heating[].fuel.carries`; Heizung PR 7, Nachprüfung der Durchsicht von #233). Die Heizperiode, in
// die übertragen wurde, nimmt genau diesen Betrag, auch wenn sich die Positionen danach ändern.
// `bookedCents` (#251): Die andere Heizperiode war beim Abschluss schon mit einem anderen Teil abgeschlossen; sie hat
// diesen hereingebucht, der Unterschied stand beim Vermieter.
// `inputVatCents` (#316, Umbau nach S1-6e): die Steuer des Übertrags; gilt mit dem eingefrorenen Betrag, fehlt in älteren Ständen.
export type FrozenFuelCarryOut = { plantId: string; period: string; deliveryId: string; other: string; cents: number; totalCents?: number; landlordBorne?: true; bookedCents?: number; inputVatCents?: number }

export function frozenFuelCarriesOf(settlement: unknown): FrozenFuelCarryOut[] {
  const stand = openFrozen(settlement)
  if (stand === null) return []
  const heating: unknown = Reflect.get(stand, 'heating')
  if (!Array.isArray(heating)) return []
  const out: FrozenFuelCarryOut[] = []
  for (const h of heating) {
    if (h === null || typeof h !== 'object') continue
    const plantId: unknown = Reflect.get(h, 'plantId')
    const period: unknown = Reflect.get(h, 'period')
    const fuel: unknown = Reflect.get(h, 'fuel')
    const carries: unknown = fuel !== null && typeof fuel === 'object' ? Reflect.get(fuel, 'carries') : undefined
    if (typeof plantId !== 'string' || typeof period !== 'string' || !Array.isArray(carries)) continue
    for (const c of carries) {
      if (c === null || typeof c !== 'object') continue
      const deliveryId: unknown = Reflect.get(c, 'deliveryId')
      const other: unknown = Reflect.get(c, 'period')
      const cents: unknown = Reflect.get(c, 'cents')
      const totalCents: unknown = Reflect.get(c, 'totalCents')
      const landlordBorne: unknown = Reflect.get(c, 'landlordBorne')
      const bookedCents: unknown = Reflect.get(c, 'bookedCents')
      const inputVatCents: unknown = Reflect.get(c, 'inputVatCents')
      if (typeof deliveryId === 'string' && typeof other === 'string' && typeof cents === 'number') {
        out.push({
          plantId, period, deliveryId, other, cents, ...(typeof totalCents === 'number' ? { totalCents } : {}), ...(landlordBorne === true ? { landlordBorne } : {}),
          ...(typeof bookedCents === 'number' ? { bookedCents } : {}), ...(typeof inputVatCents === 'number' ? { inputVatCents } : {}),
        })
      }
    }
  }
  return out
}

// Die Lieferungen, die ein eingefrorener Stand je Anlage und Heizperiode als storniert behandelt hat
// (`heating[].fuel.zeroInvoiceIds`; Runde 2 zu Startwert 515).
export type FrozenFuelCancelled = { plantId: string; period: string; deliveryId: string }

export function frozenFuelCancelledOf(settlement: unknown): FrozenFuelCancelled[] {
  const stand = openFrozen(settlement)
  if (stand === null) return []
  const heating: unknown = Reflect.get(stand, 'heating')
  if (!Array.isArray(heating)) return []
  const out: FrozenFuelCancelled[] = []
  for (const h of heating) {
    if (h === null || typeof h !== 'object') continue
    const plantId: unknown = Reflect.get(h, 'plantId')
    const period: unknown = Reflect.get(h, 'period')
    const fuel: unknown = Reflect.get(h, 'fuel')
    const ids: unknown = fuel !== null && typeof fuel === 'object' ? Reflect.get(fuel, 'zeroInvoiceIds') : undefined
    if (typeof plantId !== 'string' || typeof period !== 'string' || !Array.isArray(ids)) continue
    for (const deliveryId of ids) if (typeof deliveryId === 'string') out.push({ plantId, period, deliveryId })
  }
  return out
}

// Der Vorrat aus `heating` eines Stands (Heizung PR 8): Endbestände und übernommene Anfangsbestände je
// `Anlage:Heizperiode`. Ein Eintrag, der sich nicht lesen lässt, fehlt; dann gilt der eingetragene Wert.
function stockOf(heating: unknown, which: 'closing' | 'opening'): Record<string, StockValue> | null {
  if (!Array.isArray(heating)) return null
  const out: Record<string, StockValue> = {}
  for (const h of heating) {
    if (h === null || typeof h !== 'object') continue
    const plantId: unknown = Reflect.get(h, 'plantId')
    const period: unknown = Reflect.get(h, 'period')
    const stock: unknown = Reflect.get(h, 'stock')
    if (typeof plantId !== 'string' || typeof period !== 'string' || stock === null || typeof stock !== 'object') continue
    if (which === 'opening' && Reflect.get(stock, 'openingSource') === 'own') continue
    // Weitergegeben wird, was die Heizperiode weitergibt (`handover`, #237 C1/I1); ältere Stände kennen nur den Endbestand.
    const handover: unknown = which === 'closing' ? Reflect.get(stock, 'handover') : undefined
    const value = readFrozenStock(handover ?? Reflect.get(stock, which))
    if (value) out[`${plantId}:${period}`] = value
  }
  return Object.keys(out).length > 0 ? out : null
}

// Was der Schnappschuss aus einem eingefrorenen Stand mitnimmt (#759 benannt): der Auszug, mit dem spätere Jahre rechnen.
// Die Felder hier sind die des Schnappschusses und dürfen sich ändern; welche Felder des **Stands** dafür gelesen
// werden, ist Speicherformat und steht als `FrozenExtract` in frozenStand.ts.
export type FrozenCarry = SnapshotClosedSettlement & {
  selfUseByItem: Record<string, FrozenItemSelfUse> | null
  itemTotals: Record<string, number> | null
  fuelCarryRows: FrozenFuelRow[]
  fuelCarries: FrozenFuelCarryOut[]
  fuelCancelled: FrozenFuelCancelled[]
  stockClosings: Record<string, StockValue> | null
  stockOpenings: Record<string, StockValue> | null
}

export function frozenSettlementOf(settlement: unknown): FrozenCarry {
  const leer = { selfUsedShareCents: 0, prepaymentCents: 0, prepaymentOverridden: false, selfUseByItem: null, itemTotals: null, fuelCarryRows: [], fuelCarries: [], fuelCancelled: [], stockClosings: null, stockOpenings: null }
  // Durch die eine Stelle, die das Format kennt (#759): Ein Stand aus einem neueren Format wirft, statt hier 0 zu ergeben.
  const stand = openFrozen(settlement)
  if (stand === null) return leer
  const eigenanteil: unknown = Reflect.get(stand, 'selfUsedShareCents')
  const statements: unknown = Reflect.get(stand, 'statements')
  const auszug = {
    ...leer,
    selfUsedShareCents: typeof eigenanteil === 'number' ? eigenanteil : 0,
    selfUseByItem: selfUseOf(Reflect.get(stand, 'landlord')),
    itemTotals: itemTotalsOf(stand),
    fuelCarryRows: frozenFuelRowsOf(stand),
    fuelCarries: frozenFuelCarriesOf(stand),
    fuelCancelled: frozenFuelCancelledOf(stand),
    stockClosings: stockOf(Reflect.get(stand, 'heating'), 'closing'),
    stockOpenings: stockOf(Reflect.get(stand, 'heating'), 'opening'),
  }
  // Ergeben die Eigenanteile je Position nicht die Summe des Papiers, ist das Archivstück in sich
  // nicht stimmig (etwa von Hand gebaut), und dann gilt nur die Summe; die Steuerübersicht verteilt
  // sie wie bei einem Stand von vor #142 (#163).
  if (auszug.selfUseByItem && Object.values(auszug.selfUseByItem).reduce((a, x) => a + x.selfCents, 0) !== auszug.selfUsedShareCents) {
    auszug.selfUseByItem = null
  }
  if (!Array.isArray(statements)) return auszug
  for (const statement of statements) {
    if (statement === null || typeof statement !== 'object') continue
    const betrag: unknown = Reflect.get(statement, 'prepaymentCents')
    if (typeof betrag === 'number') auszug.prepaymentCents += betrag
    if (Reflect.get(statement, 'prepaymentOverridden') === true) auszug.prepaymentOverridden = true
  }
  return auszug
}

export type Snapshot = {
  // Der Abrechnungszeitraum (#208). Er gehört zum Schnappschuss, nicht neben ihn: Sonst ließe sich
  // ein Schnappschuss mit einem anderen Zeitraum verrechnen, und weil die Kostenpositionen dann
  // fehlten, käme eine leere statt einer falschen Abrechnung heraus. Der Fehler fiele erst dem
  // Mieter auf.
  period: BillingPeriod
  // Der Zeitraum davor, für den Vergleich der Schlüssel und der Doppelungen (#141).
  previousPeriod: BillingPeriod
  // Das Kalenderjahr, in dem `period` beginnt. Mietkonto und Steuer rechnen im Kalenderjahr.
  year: number
  // Das Objekt, dessen Daten der Schnappschuss trägt (#92), aus demselben Grund wie das Jahr:
  // Er soll sich nicht mit einem anderen verwechseln lassen. `null` ist ein Bestand ohne
  // Objekte, also der Stand von Migration 0000, wie ihn Regression und Umstieg rechnen.
  propertyId: string | null
  // Die Wohnungen in der Sicht der Rechnung (#573, `roomView` in shared/rooms.ts): Zimmer mit wirksamer Fläche und
  // vollem Namen, eine Wohnung mit Zimmern in keiner Verteilbasis. Ohne Zimmer der Bestand selbst.
  units: SnapshotUnit[]
  // Nur mit Zimmern: je Zimmer seine Wohnung, wie gespeichert, je Wohnung ihre Zimmer der Sicht und je Zimmer die
  // eingetragene Fläche (Rechenweg, Hinweise, Verteilung des Wohnungszählers). Ohne Zimmer fehlt das Feld, damit der
  // Schnappschuss Feld für Feld bleibt, wie er war.
  // `rawArea` und die Flächen der Zimmer mit den Schätzungen für fehlende (`withRoomEstimates`); gibt es welche, stehen in `estimates` je Wohnung die Zimmer dazu
  // und in `enteredArea` die Flächen, wie sie eingetragen sind.
  rooms?: Omit<RoomView<SnapshotUnit>, 'units'> & { enteredArea?: ReadonlyMap<string, number>; estimates?: ReadonlyMap<string, RoomEstimate> }
  tenancies: SnapshotTenancy[]
  costItems: SnapshotCostItem[]
  meters: SnapshotMeter[]
  readings: SnapshotReading[]
  payments: SnapshotPayment[]
  closedSettlement: SnapshotClosedSettlement | null
  // Was die Berechnung vom Objekt wissen muss (#121). Fehlt es, etwa beim Umstieg aus einer
  // db.json, rechnet sie wie ohne die Angabe.
  property?: SnapshotProperty | null
  // #1161, #1167: die Besitzzeit des Objekts, nur für die Kürzung bei verbilligter Vermietung (ownedWindow.ts): der Tag des
  // Eigentumsübergangs auf den Vermieter und der Monat, ab dem die Mieten dem Erwerber gebühren. Nur `snapshotFor` setzt sie.
  ownership?: { from?: string; transferMonth?: string }
  // #1119: übernommene Mietrückstände (`arrears`), die noch zählen: der offene Rest und, was darauf gezahlt ist (nur > 0);
  // nur, wenn ein anderes Programm die Mieten führt.
  arrearsClaims?: readonly { tenancyId: string; amountCents: number; paidCents?: number }[]
  // Die Kostenpositionen des Vorjahres (#141), nur für den Hinweis, dass eine Position einen
  // anderen Schlüssel hat als dieselbe Kostenart im Vorjahr. Verteilt wird nichts davon. Fehlt
  // die Angabe, etwa in einem von Hand gebauten Schnappschuss, entfällt nur der Hinweis.
  previousCostItems?: SnapshotCostItem[]
  // Quellen aufgeteilter Rechnungen (#455), von denen irgendein Teil in irgendeinem Zeitraum einen Beleg trägt: Der
  // Hinweis auf Doppelte nennt einen Teil ohne Beleg nur, wenn die Rechnung nirgends belegt ist. Fehlt die Angabe,
  // zählt der Beleg im Zeitraum selbst.
  receiptedSources?: string[]
  // Nur in der Teilrechnung einer Heizperiode: womit der Vergleich mit dem Vorjahr statt mit
  // `previousCostItems` rechnet (`SnapshotHeatingPart.comparableItems`). `previousCostItems` bleibt
  // die Vorperiode der Heizung, denn mit ihr rechnet der Vorschlag nach § 560 einen Rumpf hoch.
  comparableCostItems?: SnapshotCostItem[]
  // Die Heizanlagen des Objekts (Heizung PR 4). Fehlt die Angabe (db.json, Regression, ein von Hand
  // gebauter Schnappschuss), rechnet die Berechnung wie ohne Anlage, und dasselbe gilt für eine
  // leere Liste.
  heatingPlants?: SnapshotHeatingPlant[]
  // CO₂-Angaben und Warmwasser je Heizperiode (Heizung PR 6). Fehlt die Angabe, rechnet die
  // Berechnung wie ohne Angaben: Hinweise ja, Buchung nein.
  co2Statements?: Co2Statement[]
  heatingPeriodRows?: SnapshotHeatingPeriodRow[]
  // Heizung PR 5. Der Rhythmus des Objekts (für die empfohlene Frist und die Frage H = P), die
  // Heizperioden, die in P enden, und was der Schnappschuss rechnet. Fehlt alles (db.json, Umstieg,
  // Regression, ein von Hand gebauter Schnappschuss), rechnet die Berechnung wie bisher.
  objectRules?: PeriodRules
  heatingParts?: SnapshotHeatingPart[]
  scope?: SnapshotScope
  // Lieferungen, Überträge und abgeschlossene Heizperioden (Heizung PR 7). Fehlt das Feld, gibt es
  // keine Lieferungen, und die Berechnung rechnet wie vorher.
  fuel?: SnapshotFuel
  // Je Anlage mit Vorratsenergie und Heizperiode dieser Berechnung die Kette für die
  // Bestandsrechnung (Heizung PR 8). Fehlt sie, gibt es keinen Vorrat.
  stockChains?: SnapshotStockChain[]
  // Antworten zu fehlenden Zwischenablesungen (Heizung PR 10, Abweichung 8): Wohnungen des Objekts.
  interimGaps?: InterimGap[]
  // Eingefrorene Endstände abgeschlossener Heizperioden mit eigener Abrechnung (Abweichung 9).
  selfClosedEnds?: SelfClosedEnd[]
  // Werte der Ablesedienste der Anlagen des Objekts (Heizung PR 12, Entwurf 5.8). Fehlt die Angabe
  // (db.json, Regression), gibt es keine.
  heatingServiceValues?: HeatingServiceValue[]
  // Schätzungen nach § 9a der Anlagen des Objekts (Heizung PR 13), Wohnungen des Objekts. Fehlt die Angabe,
  // gibt es keine.
  heatingEstimates?: HeatingEstimate[]
  // Einträge des Vermieters für noch nicht veröffentlichte Rechtswerte (Heizung PR 17, Entwurf 4.5);
  // installationsweit. Fehlt die Angabe, gibt es keine.
  lawOverrides?: LawOverride[]
  // Abzüge des Betriebsstroms beim Allgemeinstrom aus allen Zeiträumen des Objekts (Heizung PR 15). Sie
  // gehören zu der Position, auf die sie zeigen, nicht zum Zeitraum (Review Focus 5). Fehlt das Feld
  // (ein von Hand gebauter Schnappschuss, der Umstieg), gibt es keine.
  operatingPowerDeductions?: OperatingPowerDeduction[]
  // Monatliche Verbrauchsinformation (Heizung PR 22): Vergleichswert und Tag der Mitteilung je Anlage und Monat,
  // die der Anlagen dieses Schnappschusses (bei getrennter Heizkostenabrechnung die der Linie). Fehlt das Feld,
  // gibt es keine; die Abrechnung nennt dann jeden fälligen Monat als nicht mitgeteilt.
  monthlyInfoRows?: MonthlyInfoRow[]
  // CO₂-Erstattungen an Mieter, die selbst heizen, der Mietverhältnisse des Objekts (Heizung PR 19), und wann welche
  // abgeschlossene Abrechnung versandt wurde (für „die nächste auf die Anzeige folgende Abrechnung“, § 6 Abs. 2
  // Satz 4 CO2KostAufG). Nur gesetzt, wenn es Erstattungen gibt; wer nichts einträgt, hat einen unveränderten
  // Schnappschuss.
  co2Refunds?: Co2Refund[]
  settlementsSent?: { period: PeriodKey; sentAt: string | null; dispatches?: readonly SettlementDispatch[] }[]
  // Die Ausstattung des Objekts (#801, Entwurf 7), nur für den Schlüssel „nach Anzahl der Geräte“. Nur gesetzt, wenn es
  // welche gibt; wer keine einträgt, hat einen unveränderten Schnappschuss.
  equipment?: SnapshotEquipment[]
  // Krumm gespeicherte Tage, mit welchem Tag gerechnet wird und was wegfällt (#1363, readableDays.ts).
  dayNotes?: DayNote[]
}

// Was der Schlüssel nach Geräten von einem Gerät liest (#801, Entwurf 7.1): Wohnung, Art, Anzahl, Ein- und Ausbau,
// Eigentum und Zuständigkeit (vom Mieter Eingebautes und vom Mieter Betreutes zählt nicht), die Bezeichnung für Hinweise.
export type SnapshotEquipment = Pick<Equipment, 'id' | 'unitId' | 'kind' | 'label' | 'quantity' | 'installedOn' | 'removedOn' | 'ownership' | 'responsible' | 'tenantReimbursed'>

// Die Lieferungen im Schnappschuss (Heizung PR 7, Entwurf 5.8). Die Abgrenzung liest Zeitraum, Betrag,
// feste Bestandteile, Anteil, Ausstoß und CO₂-Kosten; Menge, Heizwert und Rechnungsdatum nicht.
export type SnapshotFuelDelivery = Pick<
  FuelDelivery,
  'id' | 'plantId' | 'label' | 'invoiceFrom' | 'invoiceTo' | 'deliveredAt' | 'amountCents' | 'fixedCents' | 'sharePermille' | 'emissionsKg' | 'co2CostCents' | 'estimated' | 'usedByService' | 'parts'
> & Partial<Pick<FuelDelivery, 'invoiceDate' | 'quantity' | 'quantityUnit' | 'unitId' | 'energyKwh'>>
  // Netzentgelte und Biobrennstoff nach § 5a CO2KostAufG (Heizung PR 18); fehlen sie, gibt es keine Angabe.
  & Partial<Pick<FuelDelivery, 'gridFeeCents' | 'bioCostCents'>>
  // Was der Warmwasseranteil liest (Heizung PR 11): Abrechnung nach Brennwert oder Heizwert, Heizwert laut
  // Rechnung und die Zeile der Heizwerttabelle.
  & Partial<Pick<FuelDelivery, 'gasBasis' | 'heatingValue' | 'fuelGrade'>>
// Rechnungsdatum, Menge und Einheit liest seit Heizung PR 8 die Bestandsrechnung; optional, damit ein
// von Hand gebauter Schnappschuss einer Gasrechnung sie nicht nennen muss.
// Eine abgeschlossene Heizperiode einer Anlage, mit der Bezeichnung und der Frist der Abrechnung, die
// sie abgeschlossen hat, und deren Übertragszeilen.
// `carries`: was diese Heizperiode beim Abschluss je Lieferung in andere übertragen hat.
export type SnapshotClosedHeating = { plantId: string; period: PeriodKey; label: string; deadline: string; fuelRows: FrozenFuelRow[]; carries?: { deliveryId: string; other: string; cents: number; totalCents?: number; landlordBorne?: true; bookedCents?: number; inputVatCents?: number }[]; cancelled?: string[] }
export type SnapshotFuel = {
  deliveries: SnapshotFuelDelivery[]
  items: SnapshotCostItem[]
  frozen: FrozenFuelCarry[]
  closed: SnapshotClosedHeating[]
  degreeDays: DegreeDayValue[]
}

type FuelSource = {
  fuelDeliveries?: SnapshotFuelDelivery[]
  fuelCarryFrozen?: FrozenFuelCarry[]
  degreeDayValues?: (DegreeDayValue & { propertyId: string })[]
  closedHeatingSettlements?: SnapshotClosedHeatingArchive[]
}

// Die Lieferungen der Anlagen eines Objekts (Heizung PR 7): alle, mit den Positionen, die auf sie
// zeigen, über alle Zeiträume; die eingefrorenen Überträge; die abgeschlossenen Heizperioden. Eine
// Heizperiode ist abgeschlossen mit der Abrechnung des Objektzeitraums, in dem sie endet, oder nach
// Weg d mit ihrer Heizkostenabrechnung (W1, B3). Ohne Lieferung `undefined`: Dann bleibt der
// Schnappschuss, wie er war, und keine Abrechnung ändert sich.
const carriesOf = (list: FrozenFuelCarryOut[] | undefined, plantId: string, period: string) =>
  (list ?? []).filter((x) => x.plantId === plantId && x.period === period).map(({ deliveryId, other, cents, totalCents, landlordBorne, bookedCents, inputVatCents }) => ({ deliveryId, other, cents, ...(totalCents !== undefined ? { totalCents } : {}), ...(landlordBorne ? { landlordBorne } : {}), ...(bookedCents !== undefined ? { bookedCents } : {}), ...(inputVatCents !== undefined ? { inputVatCents } : {}) }))

const cancelledOf = (list: FrozenFuelCancelled[] | undefined, plantId: string, period: string): { cancelled?: string[] } => {
  const ids = (list ?? []).filter((x) => x.plantId === plantId && x.period === period).map((x) => x.deliveryId)
  return ids.length > 0 ? { cancelled: ids } : {}
}

function fuelSnapshotOf(
  source: FuelSource,
  propertyId: string,
  narrowed: { costItems: SnapshotCostItem[]; closedSettlements: (SnapshotClosedSettlement & { period: PeriodKey })[] },
  plants: readonly SnapshotHeatingPlant[],
  objectRules: PeriodRules,
): SnapshotFuel | undefined {
  const plantIds = new Set(plants.map((p) => p.id))
  const deliveries = (source.fuelDeliveries ?? []).filter((d) => plantIds.has(d.plantId))
  if (deliveries.length === 0) return undefined
  const ids = new Set(deliveries.map((d) => d.id))
  const closed: SnapshotClosedHeating[] = []
  for (const plant of plants) {
    const way = wayOf(plant)
    const rules = plantRules(way, objectRules)
    const own = (plant.periodStartMonth ?? null) !== null
    for (const c of narrowed.closedSettlements) {
      const p = periodOfKey(objectRules, c.period)
      if (!p) continue
      const hs = own ? heatingPeriodsEndingIn(rules, p).filter((h) => !settledSeparately(way, objectRules, h)) : [p]
      for (const h of hs) closed.push({ plantId: plant.id, period: h.key, label: periodLabel(p), deadline: settlementDeadline(p), fuelRows: c.fuelCarryRows ?? [], carries: carriesOf(c.fuelCarries, plant.id, h.key), ...cancelledOf(c.fuelCancelled, plant.id, h.key) })
    }
    for (const c of (source.closedHeatingSettlements ?? []).filter((x) => x.plantId === plant.id)) {
      const h = periodOfKey(rules, c.period)
      if (h) closed.push({ plantId: plant.id, period: h.key, label: periodLabel(h), deadline: settlementDeadline(h), fuelRows: c.fuelCarryRows ?? [], carries: carriesOf(c.fuelCarries, plant.id, h.key), ...cancelledOf(c.fuelCancelled, plant.id, h.key) })
    }
  }
  return {
    deliveries,
    items: narrowed.costItems.filter((c) => c.fuelDeliveryId != null && ids.has(c.fuelDeliveryId)),
    frozen: (source.fuelCarryFrozen ?? []).filter((f) => plantIds.has(f.plantId)),
    closed,
    degreeDays: (source.degreeDayValues ?? []).filter((v) => v.propertyId === propertyId).map(({ month, value }) => ({ month, value })),
  }
}

// Seit Heizung PR 18 der angespannte Wohnungsmarkt mit seiner Geltung (§ 5d Abs. 3 Satz 2 CO2KostAufG); fehlt er,
// ist er unbekannt.
// `state` (#334): das Land des Objekts, für den Fälligkeitstag der Miete und den Rückstand im Mietkonto; fehlt es, rechnet
// das Mietkonto mit dem spätesten Tag aller Länder.
export type SnapshotProperty = Pick<Property, 'kind' | 'cableBuiltBeforeDec2021'> & Partial<Pick<Property, 'tightMarket' | 'tightMarketFrom' | 'tightMarketTo' | 'state' | 'ownVatEntity' | 'vatStatus' | 'combineSameCategory' | 'rentElsewhereFrom' | 'archivedOn' | 'archiveReason' | 'ownershipTransferOn'>>

// Die Sammlungen, aus denen ein Schnappschuss entsteht, ohne die Frage, woher sie kommen. Die
// JSON-Datei füllt sie über `snapshotFromDb` unten, die Datenbank über `snapshotFromStock` in
// db/read.ts.
//
// **Die Regel, was nach Jahr eingegrenzt wird, steht deshalb nur einmal**, nämlich in
// `snapshotOf`. Zwei Fassungen davon wären die gefährlichste Doppelung im ganzen Umbau: Wer
// dort zu viel eingrenzt, bekommt keine Fehlermeldung, sondern eine stille Falschrechnung
// (siehe die Begründung je Sammlung unten).
export type SnapshotSource = {
  units: SnapshotUnit[]
  tenancies: SnapshotTenancy[]
  costItems: SnapshotCostItem[]
  meters: SnapshotMeter[]
  readings: SnapshotReading[]
  payments: SnapshotPayment[]
  // Alle Jahre, jedes eingedampft auf das, was die Berechnung daraus liest.
  closedSettlements: SnapshotClosedArchive[]
  // Die abgeschlossenen Heizkostenabrechnungen nach Weg d (Heizung PR 5); fehlt die Angabe, gibt es keine.
  closedHeatingSettlements?: SnapshotClosedHeatingArchive[]
  // #1035, #900: Zahlungen auf sonstige Forderungen (Art `tenantClaim`), getrennt von `payments`, damit keine Tilgung, kein
  // Mietkonto und keine Abrechnung sie sieht. Nur die Einnahmen der Steuer lesen sie (`claimIncome` in shared/claims.ts).
  claimPayments?: readonly Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents' | 'designatedClaim'>[]
  // #900: die gespeicherten Forderungen, für die Steuer nur, ob eine als Einnahme zählt.
  tenantClaims?: readonly (Pick<StoredTenantClaim, 'id' | 'taxable'> & Partial<Pick<StoredTenantClaim, 'kind' | 'tenancyId' | 'date' | 'amountCents'>>)[]
  // #900: die Zahlungen aus einer Verrechnung der Kaution; sie zählen in der Steuer immer (BFH IX R 48/96).
  depositPaymentIds?: readonly string[]
}

// Ein Bestand, dessen Wurzeln ihr Objekt tragen (#92). db/read.ts `Stock` erfüllt ihn.
//
// Generisch über die Datensätze, damit `narrowToProperty` zurückgibt, was hineinging: Die
// Routen listen damit vollständige Datensätze auf, der Schnappschuss liest nur seinen Ausschnitt.
// Eine Regel für beide, und keine Behauptung über einen Typ.
export type ScopedSource<
  U extends SnapshotUnit & { propertyId: string } = SnapshotUnit & { propertyId: string },
  T extends SnapshotTenancy = SnapshotTenancy,
  C extends SnapshotCostItem & { propertyId: string } = SnapshotCostItem & { propertyId: string },
  M extends SnapshotMeter & { propertyId: string } = SnapshotMeter & { propertyId: string },
  R extends SnapshotReading = SnapshotReading,
  P extends SnapshotPayment = SnapshotPayment,
  X extends SnapshotClosedArchive & { propertyId: string } = SnapshotClosedArchive & { propertyId: string },
> = { units: U[], tenancies: T[], costItems: C[], meters: M[], readings: R[], payments: P[], closedSettlements: X[] }

export type PropertyScopedSource = ScopedSource

// #790 (abschließende Durchsicht S1): An jedes Mietverhältnis die offenen Vorauszahlungen, die eine abgeschlossene
// Abrechnung des Objekts oder einer seiner Anlagen in ihren Saldo genommen hat. Ohne solche bleibt es unverändert.
function withAbsorbed<T extends SnapshotTenancy>(
  tenancies: T[],
  units: readonly SnapshotUnit[],
  plants: readonly SnapshotHeatingPlant[],
  rules: PeriodRules,
  closed: readonly { period: PeriodKey; closedAt: string }[],
  closedHeating: readonly { plantId: string; period: PeriodKey; closedAt: string }[],
  from: { source: object; propertyId: string },
): T[] {
  const input = { tenancies, units, plants: plants.map((p) => ({ ...wayOf(p), id: p.id, units: p.units })), rules, closed, closedHeating }
  const absorbed = rememberedAbsorbed(from, input)
  return absorbed.size === 0 ? tenancies : tenancies.map((t) => {
    const own = absorbed.get(t.id)
    return own ? { ...t, absorbedPrepayments: own } : t
  })
}

// #1084: Gemerkt je eingefrorenem Bestand (oder Ausschnitt), Objekt und Anlagen, solange kein Mietverhältnis Monate mit
// Umsatzsteuer trägt: Dann hängt alles Übrige nur am Bestand. Die Anlagen stehen im Schlüssel, denn `withSelfBegin` setzt
// sie je Zeitraum. Vorher je Schnappschuss neu, für die Steuer eines Objekts drei- bis viermal, jedes Mal über alle
// Abschlüsse des Objekts.
const ABSORBED = new WeakMap<object, Map<string, ReadonlyMap<string, AbsorbedPrepayment[]>>>()
function rememberedAbsorbed(from: { source: object; propertyId: string }, input: Parameters<typeof absorbedPrepaymentsOf>[0]): ReadonlyMap<string, AbsorbedPrepayment[]> {
  if (!Object.isFrozen(from.source) || input.tenancies.some((t) => t.vatMonths !== undefined)) return absorbedPrepaymentsOf(input)
  let bySource = ABSORBED.get(from.source)
  if (bySource === undefined) ABSORBED.set(from.source, (bySource = new Map()))
  const key = `${from.propertyId}|${JSON.stringify(input.plants)}`
  const hit = bySource.get(key)
  if (hit !== undefined) return hit
  const value = absorbedPrepaymentsOf(input)
  // Geteilt zwischen Schnappschüssen, also eingefroren.
  for (const list of value.values()) {
    for (const a of list) {
      for (const part of a.parts) Object.freeze(part)
      Object.freeze(a.parts)
      Object.freeze(a)
    }
    Object.freeze(list)
  }
  bySource.set(key, value)
  return value
}

// #988: An jedes Mietverhältnis mit einer Ratenvereinbarung über einen Mietrückstand die gestundeten Teile. Ohne solche
// bleibt es unverändert (dieselben Objekte, Golden-Tests).
function withDeferred<T extends SnapshotTenancy>(plans: readonly InstallmentPlan[] | undefined, tenancies: T[]): T[] {
  if (plans === undefined || !plans.some((p) => p.subject === 'arrears')) return tenancies
  return tenancies.map((t) => {
    const own = deferredRentOf(plans, t.id)
    return own.length > 0 ? { ...t, deferredRent: own } : t
  })
}

// #1119: an jedes Mietverhältnis der Monat, ab dem ein anderes Programm die Mieten führt. Ohne Angabe dieselben Objekte.
function withRentElsewhere<T extends SnapshotTenancy>(found: { rentElsewhereFrom?: string } | undefined, tenancies: T[]): T[] {
  const from = found?.rentElsewhereFrom
  return from === undefined ? tenancies : tenancies.map((t) => ({ ...t, rentElsewhereFrom: from }))
}

// #1161: an jedes Mietverhältnis, das nach dem Übergang eines verkauften oder übertragenen Objekts noch läuft, der Monat,
// ab dem seine Miete dem Erwerber gebührt. Ohne Übergang dieselben Objekte; ein vorher beendetes bleibt, wie es ist.
function withRentTransfer<T extends SnapshotTenancy>(found: Parameters<typeof rentTransferMonth>[0] | undefined, tenancies: T[]): T[] {
  const from = found === undefined ? null : rentTransferMonth(found)
  return from === null ? tenancies : tenancies.map((t) => (t.end !== null && compareText(t.end.slice(0, 7), from) < 0 ? t : { ...t, rentTransferFrom: from }))
}

// #1161, #1167: Kauf und Verkauf, unabhängig davon, ob Mietverhältnisse laufen. Ohne beides fehlt das Feld.
function ownershipOf(found: (Parameters<typeof rentTransferMonth>[0] & { ownershipTransferOn?: string | null }) | undefined): Pick<Snapshot, 'ownership'> {
  const from = found?.ownershipTransferOn ?? undefined
  const transferMonth = found === undefined ? undefined : rentTransferMonth(found) ?? undefined
  return from === undefined && transferMonth === undefined ? {} : { ownership: { ...(from ? { from } : {}), ...(transferMonth !== undefined ? { transferMonth } : {}) } }
}

// #1119: die übernommenen Mietrückstände der eigenen Mietverhältnisse, die nicht vom Mietkonto abgelöst sind.
function arrearsClaimsOf(
  source: Pick<SnapshotSource, 'tenantClaims' | 'depositPaymentIds' | 'claimPayments'>, found: { rentElsewhereFrom?: string } | undefined, payments: readonly SnapshotPayment[], tenancies: readonly SnapshotTenancy[],
): Pick<Snapshot, 'arrearsClaims'> {
  const from = found?.rentElsewhereFrom
  if (from === undefined) return {}
  const own = new Set(tenancies.map((t) => t.id))
  const rent = payments.map((p) => ({ ...p, kind: p.kind ?? ('rent' as const) }))
  const fromDeposit = new Set(source.depositPaymentIds ?? [])
  // Der offene Rest: Was der Mieter darauf gezahlt hat, ist kein Rückstand mehr (Teil 2). Das Gezahlte daneben, für den
  // Hinweis bei angepassten Vorauszahlungen (Durchsicht S2).
  const paid = new Map<string, number>()
  for (const p of source.claimPayments ?? []) if (p.designatedClaim) paid.set(p.designatedClaim, (paid.get(p.designatedClaim) ?? 0) + p.amountCents)
  const claims = (source.tenantClaims ?? []).flatMap((c) => {
    if (c.kind !== 'arrears' || c.tenancyId === undefined || c.amountCents === undefined || !own.has(c.tenancyId)) return []
    if (arrearsSuperseded({ tenancyId: c.tenancyId, date: c.date ?? '' }, from, rent, tenancies, fromDeposit)) return []
    const paidCents = paid.get(storedClaimDesignation(c.id)) ?? 0
    const open = Math.max(0, c.amountCents - paidCents)
    return open > 0 || paidCents > 0 ? [{ tenancyId: c.tenancyId, amountCents: open, ...(paidCents > 0 ? { paidCents } : {}) }] : []
  })
  return claims.length > 0 ? { arrearsClaims: claims } : {}
}

// Grenzt einen Bestand auf ein Objekt ein, und das **nur hier**.
//
// Ein fehlender Filter ergibt keine Fehlermeldung, sondern eine Verteilung über zwei Häuser: Die
// Verteilbasis bekäme die Wohnungen des anderen Objekts, und jeder Mieter trüge einen zu
// kleinen, der Vermieter einen zu großen Anteil. Deshalb steht die Regel einmal; die Routen
// rechnen über `snapshotFor` und listen über diese Funktion.
//
// Die Wurzeln (Wohnungen, Zähler samt Hauptzähler, Kostenpositionen, Abschlüsse) tragen ihr
// Objekt. Was erbt, folgt seiner Wurzel: Mietverhältnisse ihrer Wohnung, Zahlungen ihrem
// Mietverhältnis, Ablesungen ihrem Zähler. Nach Jahr wird hier nichts eingegrenzt; das bleibt
// die Sache von `snapshotOf`.
//
// Ein eingefrorener Bestand (`readStock`, ein Ausschnitt aus propertyMemo.ts) wird dafür einmal in einem Durchgang nach
// Objekten geteilt und die Teilung an ihm gemerkt (#1079): Die Übersicht über alle Objekte grenzt nach einem Schreiben
// jedes Objekt ein, und bei 50 Objekten ging so jede Eingrenzung erneut durch 187.000 Ablesungen. Die Teilung folgt
// derselben Regel wie die Filter darunter (Wurzel mit Objekt, Erbe über seine Wurzel) und behält die Reihenfolge;
// zurück gehen Kopien (außer den Zahlungen, nächster Satz), damit ein Aufrufer sie wie bisher verändern darf. Ein offener Bestand wird wie bisher gefiltert.
// Die Zahlungen gehen eingefroren und ohne Kopie zurück (#1084): So bleibt es dieselbe Liste, und was rentAllocation.ts
// aus ihr liest (`paymentIndexOf`), ist einmal je Objekt gerechnet statt je Mietverhältnis und Rechnung.
const frozenList = <E>(list: E[]): E[] => {
  // Ein eingefrorenes Array ist für den Übersetzer weiter ein `E[]`; wer es verändert, wirft (strikter Modus).
  Object.freeze(list)
  return list
}
export function narrowToProperty<
  U extends SnapshotUnit & { propertyId: string },
  T extends SnapshotTenancy,
  C extends SnapshotCostItem & { propertyId: string },
  M extends SnapshotMeter & { propertyId: string },
  R extends SnapshotReading,
  P extends SnapshotPayment,
  X extends SnapshotClosedArchive & { propertyId: string },
>(source: ScopedSource<U, T, C, M, R, P, X>, propertyId: string): ScopedSource<U, T, C, M, R, P, X> {
  if (isFrozenSource(source)) {
    const part = partitionOf(source).get(propertyId)
    return {
      units: part ? [...part.units] : [], tenancies: part ? [...part.tenancies] : [], costItems: part ? [...part.costItems] : [],
      meters: part ? [...part.meters] : [], readings: part ? [...part.readings] : [], payments: part ? frozenList(part.payments) : [],
      closedSettlements: part ? [...part.closedSettlements] : [],
    }
  }
  const units = source.units.filter((u) => u.propertyId === propertyId)
  const unitIds = new Set(units.map((u) => u.id))
  const tenancies = source.tenancies.filter((t) => unitIds.has(t.unitId))
  const tenancyIds = new Set(tenancies.map((t) => t.id))
  const meters = source.meters.filter((m) => m.propertyId === propertyId)
  const meterIds = new Set(meters.map((m) => m.id))
  return {
    units,
    tenancies,
    costItems: source.costItems.filter((c) => c.propertyId === propertyId),
    meters,
    readings: source.readings.filter((r) => meterIds.has(r.meterId)),
    payments: source.payments.filter((p) => tenancyIds.has(p.tenancyId)),
    closedSettlements: source.closedSettlements.filter((c) => c.propertyId === propertyId),
  }
}

const SCOPED_KEYS = ['units', 'tenancies', 'costItems', 'meters', 'readings', 'payments', 'closedSettlements'] as const
const isFrozenSource = (source: ScopedSource<never, never, never, never, never, never, never> | object): boolean =>
  Object.isFrozen(source) && SCOPED_KEYS.every((key) => Object.isFrozen(Reflect.get(source, key)))

// Je eingefrorenem Bestand seine Teilung nach Objekten; lebt so lange wie der Bestand.
const partitions = new WeakMap<object, Map<string, ScopedSource<never, never, never, never, never, never, never>>>()
function partitionOf<
  U extends SnapshotUnit & { propertyId: string },
  T extends SnapshotTenancy,
  C extends SnapshotCostItem & { propertyId: string },
  M extends SnapshotMeter & { propertyId: string },
  R extends SnapshotReading,
  P extends SnapshotPayment,
  X extends SnapshotClosedArchive & { propertyId: string },
>(source: ScopedSource<U, T, C, M, R, P, X>): Map<string, ScopedSource<U, T, C, M, R, P, X>> {
  const known = partitions.get(source)
  if (known) return known as unknown as Map<string, ScopedSource<U, T, C, M, R, P, X>>
  const parts = new Map<string, ScopedSource<U, T, C, M, R, P, X>>()
  const partOf = (propertyId: string): ScopedSource<U, T, C, M, R, P, X> => {
    let part = parts.get(propertyId)
    if (!part) parts.set(propertyId, (part = { units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [] }))
    return part
  }
  // Wie die Filter oben: Eine Kennung, die in zwei Objekten vorkäme, gehörte dort beiden.
  const unitOwners = new Map<string, Set<string>>()
  const own = (owners: Map<string, Set<string>>, id: string, propertyId: string) => {
    let set = owners.get(id)
    if (!set) owners.set(id, (set = new Set()))
    set.add(propertyId)
  }
  for (const u of source.units) { partOf(u.propertyId).units.push(u); own(unitOwners, u.id, u.propertyId) }
  const tenancyOwners = new Map<string, Set<string>>()
  for (const t of source.tenancies) for (const p of unitOwners.get(t.unitId) ?? []) { partOf(p).tenancies.push(t); own(tenancyOwners, t.id, p) }
  for (const c of source.costItems) partOf(c.propertyId).costItems.push(c)
  const meterOwners = new Map<string, Set<string>>()
  for (const m of source.meters) { partOf(m.propertyId).meters.push(m); own(meterOwners, m.id, m.propertyId) }
  for (const r of source.readings) for (const p of meterOwners.get(r.meterId) ?? []) partOf(p).readings.push(r)
  for (const pay of source.payments) for (const p of tenancyOwners.get(pay.tenancyId) ?? []) partOf(p).payments.push(pay)
  for (const c of source.closedSettlements) partOf(c.propertyId).closedSettlements.push(c)
  partitions.set(source, parts as unknown as Map<string, ScopedSource<never, never, never, never, never, never, never>>)
  return parts
}

// ---------- Brennstoffvorrat (Heizung PR 8, Entwurf 5.8, 8.2) ----------

// Je Anlage mit Vorratsenergie und Heizperiode dieser Berechnung die Kette der Heizperioden für die
// Bestandsrechnung (fuelStock.ts): die Heizperiode selbst und davor jede Vorperiode mit eingetragenem
// Endbestand, bis zur ersten, deren Endbestand eingefroren ist. Lieferungen gehören zur Heizperiode
// ihres Lieferdatums (Entwurf 5.4); geschätzte Lieferungen (PR 7) gibt es beim Vorrat nicht. Der Betrag
// einer Lieferung ist Σ ihrer Positionen, über alle Zeiträume, sonst der an der Lieferung (5.4).
// Ist die Folgeperiode einer Heizperiode abgeschlossen und hat sie deren Endbestand übernommen, steht
// ihr eingefrorener Anfangsbestand dabei (`nextFrozenOpening`, G-A4).
export type SnapshotStockChain = { plantId: string; period: PeriodKey; chain: StockPeriodInput[] }

export type StockChainSource = {
  costItems: readonly (Pick<SnapshotCostItem, 'amountCents' | 'fuelDeliveryId' | 'category' | 'heatingPlantId' | 'heatingPart' | 'key' | 'period' | 'description'> & Partial<Pick<SnapshotCostItem, 'inputVatCents'>>)[]
  closedSettlements: readonly (SnapshotClosedSettlement & { period: PeriodKey })[]
  closedHeatingSettlements?: readonly SnapshotClosedHeatingArchive[]
  heatingPeriodRows?: readonly SnapshotHeatingPeriodRow[]
  fuelDeliveries?: readonly SnapshotFuelDelivery[]
}

// Mehr Vorperioden liest niemand; eine längere Kette ohne eingefrorenen Endbestand gibt es nur bei
// einem Bestand, der hundert Heizperioden nie abgeschlossen hat.
const STOCK_CHAIN_LIMIT = 100

// `plants`: die Anlagen des Objekts. Ersetzt die Anlage eine mit demselben Vorratsbrennstoff (Kesseltausch
// Öl → Öl, Recht I1 der Durchsicht von #238), beginnt ihre Kette mit der Kette der alten: Deren Restbestand
// ist ihr Anfangsbestand, außer der Vermieter hat einen eigenen eingetragen.
export function stockChainsOf(source: StockChainSource, plant: SnapshotHeatingPlant, objectRules: PeriodRules, hs: readonly BillingPeriod[], plants: readonly SnapshotHeatingPlant[] = []): SnapshotStockChain[] {
  if (!isStockEnergy(plant.energy)) return []
  const way = wayOf(plant)
  const rules = plantRules(way, objectRules)
  const rows = new Map((source.heatingPeriodRows ?? []).filter((r) => r.plantId === plant.id).map((r) => [String(r.period), r]))
  const deliveries = (source.fuelDeliveries ?? []).filter((d) => d.plantId === plant.id && !d.estimated)
  const linked = new Map<string, number>()
  // Umsatzsteuer (#316, Spezifikation 6.5): Die Steuer einer Lieferung ist Σ `inputVatCents` ihrer Positionen, wie ihr
  // Betrag Σ der Beträge ist; eine eigene Angabe an der Lieferung gibt es nicht (eine Wahrheit). Nennt eine Position mit
  // Betrag sie nicht, ist sie unbekannt (`null`); ohne jede Angabe fehlt sie.
  const linkedVat = new Map<string, number | null>()
  for (const c of source.costItems) {
    if (!c.fuelDeliveryId) continue
    linked.set(c.fuelDeliveryId, (linked.get(c.fuelDeliveryId) ?? 0) + c.amountCents)
    const before = linkedVat.get(c.fuelDeliveryId)
    if (c.inputVatCents == null) {
      if (c.amountCents !== 0) linkedVat.set(c.fuelDeliveryId, null)
    } else if (before !== null) linkedVat.set(c.fuelDeliveryId, (before ?? 0) + c.inputVatCents)
  }
  const vatOf = (id: string): { vatCents?: number } => {
    const v = linkedVat.get(id)
    return typeof v === 'number' ? { vatCents: v } : {}
  }
  const dateOf = (d: SnapshotFuelDelivery): string | null => d.deliveredAt ?? d.invoiceDate ?? null
  const labelOf = (d: SnapshotFuelDelivery, date: string): string => d.label || `Lieferung vom ${germanDate(date)}`
  // Woher eine eingefrorene Schicht ohne Steuer sie bekommt (`withLayerVat`): Lieferungen und Anfangsbestände dieser Anlage;
  // passen mehrere mit verschiedener Steuer, bleibt sie unbekannt (Durchsicht D2).
  const vatSources: LayerVatSource[] = [
    ...deliveries.flatMap((d) => {
      const date = dateOf(d)
      const v = linkedVat.get(d.id)
      const cost = linked.get(d.id)
      return date !== null && typeof v === 'number' && cost !== undefined ? [{ label: labelOf(d, date), date, costCents: cost, vatCents: v }] : []
    }),
    ...[...rows.values()].flatMap((r) => (r.openingVatCents != null && r.openingCostCents != null ? [{ label: 'Anfangsbestand', date: null, costCents: r.openingCostCents, vatCents: r.openingVatCents }] : [])),
  ]
  // Der eingefrorene Stand, der eine Heizperiode abgeschlossen hat: ihre Heizkostenabrechnung nach
  // Weg d, sonst die Abrechnung des Objektzeitraums, in dem sie endet (W1, B3).
  const closedOf = (p: BillingPeriod): SnapshotClosedSettlement | undefined =>
    settledSeparately(way, objectRules, p)
      ? source.closedHeatingSettlements?.find((c) => c.plantId === plant.id && c.period === p.key)
      : source.closedSettlements.find((c) => c.period === periodContaining(objectRules, p.to).key)
  const frozenOf = (p: BillingPeriod): StockValue | null => closedOf(p)?.stockClosings?.[`${plant.id}:${p.key}`] ?? null
  const nextOf = (p: BillingPeriod): BillingPeriod => periodContaining(rules, dayAfter(p.to))
  // Kesseltausch mit demselben Brennstoff (Durchsicht von #238): Die Folgeperiode der letzten Heizperiode
  // ist die erste der neuen Anlage; ob sie den Restbestand übernommen hat, steht unter deren Kennung.
  // Mit „nein“ auf die Frage, ob die neue Anlage den Brennstoff weiter verheizt, übernimmt sie nichts.
  const successor = plants.find((p) => p.replacesPlantId === plant.id && p.energy === plant.energy && p.takesOverStock !== false)
  const endsIn = (p: BillingPeriod): boolean => endsOn !== null && endsOn >= p.from && endsOn <= p.to
  const handoverTo = (): { id: string; period: BillingPeriod } | null =>
    successor && endsOn !== null ? { id: successor.id, period: periodContaining(plantRules(wayOf(successor), objectRules), dayAfter(endsOn)) } : null
  const nextFrozenOf = (p: BillingPeriod): StockValue | null => {
    const to = endsIn(p) ? handoverTo() : null
    if (endsIn(p)) return to ? closedOf(to.period)?.stockOpenings?.[`${to.id}:${to.period.key}`] ?? null : null
    const next = nextOf(p)
    return closedOf(next)?.stockOpenings?.[`${plant.id}:${next.key}`] ?? null
  }
  const nextClosedOf = (p: BillingPeriod): boolean => {
    if (!endsIn(p)) return closedOf(nextOf(p)) !== undefined
    const to = handoverTo()
    return to !== null && closedOf(to.period) !== undefined
  }
  const itemsIn = (key: string) => source.costItems.filter((c) => c.period === key)
  // Hat diese Heizperiode Heizkosten der Anlage abgerechnet (C1, Nachprüfung N2)? Indiz ist jede Position
  // der Kostenart Heizung mit Betrag an dieser Anlage oder ohne Anlage, außer sie ist ausdrücklich kein
  // Brennstoff (Betrieb, Messdienst). Dann ist der Anfangsbestand der Folgeperiode vermutlich schon
  // umgelegt. „Abgeschlossen ohne Vorrat“ allein ist kein Indiz.
  const previousFuelOf = (p: BillingPeriod): PreviousFuel | null => {
    const fuel = itemsIn(p.key).filter((c) => c.category === HEATING_CATEGORY && c.amountCents !== 0 && (c.heatingPlantId === plant.id || !c.heatingPlantId) && (c.heatingPart ?? 'fuel') === 'fuel')
    if (fuel.length === 0) return null
    const explicit = fuel.filter(isFuelMarked)
    // Gutschriften ohne Kennzeichen zählen nicht gegen die Schwelle (Nachprüfung von 819398e).
    const loose = fuel.filter((c) => !explicit.includes(c) && c.amountCents > 0)
    return {
      label: periodLabel(p), cents: fuel.reduce((a, c) => a + c.amountCents, 0), explicitCents: explicit.reduce((a, c) => a + c.amountCents, 0),
      loose: loose.map((c) => ({ description: c.description, cents: c.amountCents })),
    }
  }
  // Kesseltausch (Heizung PR 9): Eine stillgelegte Anlage heizt nur bis zu ihrem letzten Betriebstag;
  // dort endet ihre letzte Heizperiode, und dort wird der Restbestand gepeilt.
  const endsOn = plant.endsOn ?? null
  const inputOf = (p: BillingPeriod): StockPeriodInput => {
    const to = endsOn !== null && endsOn >= p.from && endsOn < p.to ? endsOn : p.to
    const row = rows.get(p.key)
    const measured = row?.closingMeasuredOn ?? null
    const opening = row?.openingQuantity ?? null
    return {
      key: p.key,
      label: periodLabel(p),
      from: p.from,
      to,
      unit: row?.stockUnit ?? null,
      ownOpening: row && opening !== null
        ? {
          quantity: opening, costCents: row.openingCostCents ?? null, emissionsKg: row.openingEmissionsKg ?? null, co2Cents: row.openingCo2Cents ?? null,
          invoicedBefore2023: row.openingInvoicedBefore2023 ?? null,
          ...(row.openingVatCents != null ? { vatCents: row.openingVatCents } : {}),
          // Ohne Antwort gilt „schon umgelegt“, wenn die Vorperiode Heizkosten der Anlage abgerechnet hat (C1, N2).
          alreadySettled: row.openingAlreadySettled ?? settledByDefault(previousFuelOf(previousPeriod(rules, p)), row.openingCostCents ?? null) !== null,
          settledSource: row.openingAlreadySettled === null || row.openingAlreadySettled === undefined
            ? (settledByDefault(previousFuelOf(previousPeriod(rules, p)), row.openingCostCents ?? null) ?? 'default')
            : 'entered' as const,
        }
        : null,
      previousFuel: previousFuelOf(previousPeriod(rules, p)),
      closedWithoutStock: closedOf(p) !== undefined && frozenOf(p) === null,
      closingQuantity: row?.closingQuantity ?? null,
      closingMeasuredOn: measured,
      deliveries: deliveries.flatMap((d) => {
        const date = dateOf(d)
        if (date === null || date < p.from || date > to) return []
        return [{
          id: d.id, label: labelOf(d, date), date, invoiceDate: d.invoiceDate ?? date, quantity: d.quantity ?? null, quantityUnit: d.quantityUnit ?? null,
          costCents: linked.get(d.id) ?? d.amountCents, emissionsKg: d.emissionsKg, co2Cents: d.co2CostCents, ...vatOf(d.id),
        }]
      }),
      laterDeliveries: measured !== null && measured > to
        ? deliveries.flatMap((d) => {
          const date = dateOf(d)
          return date !== null && date > to && date <= measured ? [{ label: labelOf(d, date), date }] : []
        })
        : [],
      frozenClosing: frozenOf(p),
      nextFrozenOpening: nextFrozenOf(p),
      hasKey: stockTemplateOfLine(itemsIn(p.key), itemsIn(previousPeriod(rules, p).key), sameFuelLine(plant, plants), HEATING_CATEGORY, stockKeysOf(plant.method)) !== null,
      // Nach dem letzten Betriebstag gibt es keine Folgeperiode, die den Endbestand übernähme.
      nextClosedWithoutStock: nextClosedOf(p) && nextFrozenOf(p) === null,
      ...(vatSources.length > 0 ? { vatSources } : {}),
    }
  }
  const predecessor = plant.replacesPlantId && plant.takesOverStock !== false ? plants.find((p) => p.id === plant.replacesPlantId && p.energy === plant.energy) : undefined
  const startsOn = predecessor?.endsOn ? dayAfter(predecessor.endsOn) : null
  return hs.filter((h) => (endsOn === null || endsOn >= h.from) && (startsOn === null || startsOn <= h.to)).map((h) => {
    const chain = [inputOf(h)]
    let cur = h
    for (let i = 0; i < STOCK_CHAIN_LIMIT; i++) {
      // Die erste Heizperiode nach einem Tausch mit demselben Brennstoff: weiter in der Kette der alten.
      if (predecessor && startsOn !== null && cur.from <= startsOn && startsOn <= cur.to) {
        if (!chain[0]?.ownOpening && predecessor.endsOn) {
          // Die letzte Heizperiode der alten Anlage: dieselbe oder, bei einem Tausch zum Ersten, die davor.
          const last = periodContaining(plantRules(wayOf(predecessor), objectRules), predecessor.endsOn)
          const before = stockChainsOf(source, predecessor, objectRules, [last], plants)[0]?.chain ?? []
          chain.unshift(...before.map((x) => ({ ...x, plantName: predecessor.name ?? '' })))
        }
        break
      }
      const prev = previousPeriod(rules, cur)
      const input = inputOf(prev)
      if (!input.frozenClosing && input.closingQuantity === null && !input.nextFrozenOpening) break
      chain.unshift(input)
      if (input.frozenClosing) break
      cur = prev
    }
    return { plantId: plant.id, period: h.key, chain }
  })
}

// Der eingefrorene Endstand einer abgeschlossenen Heizperiode mit eigener Abrechnung (Heizung PR 10,
// Abweichung 9): Er ist der Anfangsstand der folgenden, auch wenn die Ablesung seither geändert wurde,
// denn er steht in der zugestellten Abrechnung.
export type SelfClosedEnd = { plantId: string; boundary: string; meterId: string; date: string; value: number }

const record = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export function selfClosedEndsOf(settlement: unknown): SelfClosedEnd[] {
  return list(record(openFrozen(settlement))?.heating).flatMap((h) => {
    const st = record(h)
    const self = record(st?.self)
    const plantId = st?.plantId
    const end = st?.to
    if (!st || !self || typeof plantId !== 'string' || typeof end !== 'string') return []
    return list(self.units).flatMap((u) => list(record(u)?.readings).flatMap((r): SelfClosedEnd[] => {
      const x = record(r)
      return x && x.boundary === end && typeof x.meterId === 'string' && typeof x.date === 'string' && typeof x.value === 'number'
        ? [{ plantId, boundary: end, meterId: x.meterId, date: x.date, value: x.value }]
        : []
    }))
  })
}

// Je Abschluss des Bestands einmal gezogen (#1084, db/standText.ts); geteilt zwischen Schnappschüssen, also eingefroren.
const selfClosedEndsOfEntry = standExtract((stand) => Object.freeze(selfClosedEndsOf(stand).map((e) => Object.freeze(e))))

// Außerhalb der Zeiträume der eigenen Abrechnung (`selfSpans`, von der Einrichtung geöffnet, beim
// Kesseltausch geerbt) rechnet eine Anlage mit eigener Heizkostenabrechnung wie mit freien Schlüsseln
// (Durchsicht von #239, I1, W1, W2): § 6 Abs. 4 HeizkostenV lässt die Wahl nur für künftige
// Abrechnungszeiträume zu. `keysOf` nennt die Heizperioden des Schnappschusses je Anlage; die Abrechnung
// entscheidet je Heizperiode noch einmal (`selfAt` in calc.ts, N3).
// Nach dem Zurückschalten (geschlossener Zeitraum) rechnen die abgeschlossenen Heizperioden der eigenen Abrechnung
// weiter nach ihr, sonst wiche die heutige Rechnung von der zugestellten ab (Runde 3).
export const selfAt = <P extends SnapshotHeatingPlant>(p: P, key: string): P => {
  const active = selfActive(p, key)
  if (active && p.method !== 'self') return { ...p, method: 'self' }
  if (!active && p.method === 'self') return { ...p, method: 'manual' }
  return p
}
function withSelfBegin<P extends SnapshotHeatingPlant>(plants: readonly P[], keysOf: (p: P) => string[]): P[] {
  return plants.map((p) => {
    const keys = keysOf(p)
    if (keys.length === 0) return p
    return selfAt(p, keys.find((k) => selfActive(p, k)) ?? keys[0] ?? '')
  })
}

// Antworten zu Zwischenablesungen und eingefrorene Endstände (Heizung PR 10). Nur, wenn es sie gibt:
// Ein Schnappschuss ohne sie bleibt Feld für Feld, wie er war (der Gleichheitstest zwischen
// `snapshotFor` und `snapshotOf` aus PR 2 vergleicht ganze Objekte).
// Der eingefrorene Endstand kommt aus der Abrechnung des Objekts und, bei einer Heizperiode nach Weg d,
// aus der eigenen Heizkostenabrechnung der Anlage (Durchsicht von #239, I2).
function selfExtrasOf(
  source: { interimGaps?: InterimGap[]; closedHeatingSettlements?: readonly (object & { plantId: string })[]; heatingServiceValues?: HeatingServiceValue[]; heatingEstimates?: HeatingEstimate[]; monthlyInfoRows?: MonthlyInfoRow[] },
  narrowed: { units: readonly { id: string }[]; closedSettlements: readonly object[] },
  plantIds: readonly string[],
  servicePlantIds: readonly string[] = plantIds,
): Pick<Snapshot, 'interimGaps' | 'selfClosedEnds' | 'heatingServiceValues' | 'heatingEstimates' | 'monthlyInfoRows'> {
  const gaps = (source.interimGaps ?? []).filter((g) => narrowed.units.some((u) => u.id === g.unitId))
  const heating = (source.closedHeatingSettlements ?? []).filter((c) => plantIds.includes(c.plantId))
  const selfClosedEnds = [...narrowed.closedSettlements, ...heating].flatMap((c) => selfClosedEndsOfEntry(c))
  // Werte der Ablesedienste (Heizung PR 12): die der Anlagen des Objekts.
  const service = (source.heatingServiceValues ?? []).filter((v) => servicePlantIds.includes(v.plantId))
  // Schätzungen nach § 9a (Heizung PR 13): wie die Werte des Ablesedienstes über die Linie, an Wohnungen des
  // Objekts.
  const estimates = (source.heatingEstimates ?? []).filter((e) => servicePlantIds.includes(e.plantId) && narrowed.units.some((u) => u.id === e.unitId))
  // Monatliche Verbrauchsinformation (Heizung PR 22): wie die Werte des Ablesedienstes über die Linie, denn sie gilt
  // dem Nutzer und nicht dem Kessel.
  const monthly = (source.monthlyInfoRows ?? []).filter((r) => servicePlantIds.includes(r.plantId))
  return {
    ...(gaps.length > 0 ? { interimGaps: gaps } : {}),
    ...(selfClosedEnds.length > 0 ? { selfClosedEnds } : {}),
    ...(service.length > 0 ? { heatingServiceValues: service } : {}),
    // Nur, wenn es Schätzungen gibt: Ein Schnappschuss ohne sie bleibt Feld für Feld, wie er war.
    ...(estimates.length > 0 ? { heatingEstimates: estimates } : {}),
    ...(monthly.length > 0 ? { monthlyInfoRows: monthly } : {}),
  }
}

// Der Schnappschuss eines Objekts in einem Abrechnungszeitraum. Die Routen rechnen nur hierüber; den
// Vorzeitraum bestimmt der Rhythmus des Objekts (#208).
//
// **Eigene Heizperiode (Heizung PR 5).** Die Positionen einer Anlage mit eigener Heizperiode tragen
// den Schlüssel ihrer Heizperiode, nicht den von P (Entwurf 3.0); ein gleicher Schlüssel hieße nicht
// dieselben Tage. Sie gehen deshalb nicht in `costItems`, sondern je Heizperiode, die in P endet, in
// `heatingParts`. Ohne eigene Heizperiode bleibt alles wie bisher.
// Was ein Abzug in einem abgeschlossenen Zeitraum den Mietern gebracht hat (P-W3, R2-W2), gelesen am
// eingefrorenen Stand: mit seinem Betrag darin (`credited`), mit einem anderen (`changed`, nach dem
// Abschluss geändert), gar nicht (`missing`, danach angelegt) oder unlesbar (`unknown`).
function creditOf(label: string, itemTotals: Record<string, number> | null | undefined, c: Pick<SnapshotCostItem, 'id' | 'amountCents'>): OperatingPowerCredit {
  if (itemTotals === null || itemTotals === undefined) return { label, state: 'unknown' }
  const frozen = Object.hasOwn(itemTotals, c.id) ? itemTotals[c.id] : undefined
  if (frozen === undefined) return { label, state: 'missing' }
  return frozen === c.amountCents ? { label, state: 'credited' } : { label, state: 'changed', frozenCents: frozen }
}

// Die Abzüge des Betriebsstroms eines Objekts (Heizung PR 15), in der Reihenfolge der Positionen. Steht
// ein Abzug in einem abgeschlossenen Zeitraum, zählt er nur mit dem, was der eingefrorene Stand führt
// (`creditOf`): Was dort nicht steht, hat kein Mieter bekommen.
export function deductionsOf(
  items: readonly (SnapshotCostItem & { propertyId: string })[],
  propertyId: string,
  closed: readonly { period: PeriodKey; itemTotals?: Record<string, number> | null }[],
  rules: PeriodRules,
): OperatingPowerDeduction[] {
  return items
    .filter((c) => c.propertyId === propertyId && c.operatingPower === 'deduction')
    .map((c) => {
      const frozen = closed.find((s) => s.period === c.period)
      const p = periodOfKey(rules, c.period)
      return {
        id: c.id, itemId: c.operatingPowerItemId ?? null, period: c.period, description: c.description, amountCents: c.amountCents,
        closed: frozen ? creditOf(p ? periodLabel(p) : String(c.period), frozen.itemTotals, c) : null,
        // N1: das Jahr der Zahlung wie in der Steuerübersicht, aus derselben Stelle (outflow.ts, #255): seit #267 das
        // der Stromrechnung, die im selben Zeitraum steht.
        taxYear: soleOutflowYear(c, p ?? { from: `${startYearOf(c.period)}-01-01` }, items.filter((x) => x.propertyId === propertyId && x.period === c.period)),
      }
    })
}

// Ein Mietverhältnis ohne lesbaren Einzug (leer oder kein Datum; so etwas kommt nur über ein Backup, den Umstieg oder
// aus der Zeit vor der Prüfung beim Speichern herein). Die Berechnung rät keinen Einzug und fängt nichts auf (siehe
// „Aufgefangen wird nichts“ in CLAUDE.md); mit ihm scheiterte sie mitten im Rechnen mit „Invalid time value“, ohne zu
// sagen, woran. Deshalb sagt es der Schnappschuss vorher, mit Mietverhältnis und Wohnung. Gefragt wird
// `readDay`, wie überall (#1374): Ein Monat 13 oder ein Tag 32 liefe in der Rechnung sonst still in den nächsten über.
export class TenancyStartMissing extends Error {
  status = 409 as const
}
export function requireTenancyStarts(tenancies: readonly Pick<Tenancy, 'tenantName' | 'unitId' | 'start'>[], units: readonly Pick<Unit, 'id' | 'name'>[]): void {
  for (const t of tenancies) {
    if (readDay(t.start) !== null) continue
    const unit = units.find((u) => u.id === t.unitId)?.name ?? ''
    throw new TenancyStartMissing(
      `Beim Mietverhältnis „${t.tenantName}“ (Wohnung „${unit}“) fehlt der Einzug oder er ist kein Datum. Tragen Sie ihn in den Stammdaten ein; ` +
        'bis dahin lässt sich für dieses Objekt nichts berechnen.',
    )
  }
}

// **Die eine Stelle, an der ein Schnappschuss seinen Bestand liest** (`snapshotFor`, `heatingSnapshotFor`, `snapshotOf`):
// Tage lesbar machen und den Einzug prüfen, **bevor** irgendetwas damit rechnet. Die Abrechnung einer Heizanlage rechnet
// schon vor dem gemeinsamen Unterbau mit den Mietverhältnissen (übernommene Vorauszahlungen, Umsatzsteuer je Monat) und
// scheiterte sonst mitten darin mit der Meldung der Zeitlogik statt mit dem Satz. Mit `propertyId` gilt die Prüfung den
// Mietverhältnissen dieses Objekts; ein anderes Objekt rechnet weiter.
function readForSnapshot<S extends { units: readonly (Pick<Unit, 'id' | 'name'> & { propertyId?: string })[]; tenancies: readonly Pick<Tenancy, 'tenantName' | 'unitId' | 'start'>[] }>(stored: S, propertyId?: string) {
  const read = withReadableDays(stored)
  const units = propertyId === undefined ? read.source.units : read.source.units.filter((u) => u.propertyId === propertyId)
  const own = new Set(units.map((u) => u.id))
  requireTenancyStarts(propertyId === undefined ? read.source.tenancies : read.source.tenancies.filter((t) => own.has(t.unitId)), units)
  return read
}

// Der Status des Vermieters an einem Tag steht in shared/vat.ts, weil der Server ihn auch beim Speichern fragt (E6).
export { landlordStatusAt } from '../../shared/vat.ts'

// Die Behandlung je Monat (#316, S1-4) für jedes Mietverhältnis mit Steuerstaffel. Ohne Staffel bleibt das
// Mietverhältnis, wie es war (kein Feld, die Golden-Stände bleiben). Art der Einheit und Status gelten am Ersten des
// Monats.
//
// **Über den Zeitraum hinaus** (S1-5): Das Mietkonto tilgt ab Beginn des Mietverhältnisses über alle Jahre und bis zu
// `FUTURE_MONTHS` im Voraus; das Soll jedes dieser Monate braucht seine Behandlung. Die Liste beginnt deshalb mit der
// ersten Stufe der Steuerstaffel (davor gibt es keine Steuer) und reicht bis zum Ende des Zeitraums, mindestens aber bis
// zum Dezember des Jahres nach der letzten Änderung (Stufe, Umbau, Status, Bestätigung) und nie über das Ende des
// Mietverhältnisses; ein Monat danach nimmt die Behandlung des letzten (`vatMonthOf` in shared/monthRate.ts).
export function withVatMonths<T extends { tenancies: SnapshotTenancy[], units: SnapshotUnit[] }>(
  narrowed: T,
  property: { ownVatEntity?: boolean, vatStatus?: readonly LandlordVatStep[] } | undefined,
  landlord: readonly LandlordVatStep[] | undefined,
  period: BillingPeriod,
): T {
  if (!narrowed.tenancies.some((t) => (t.vat?.length ?? 0) > 0)) return narrowed
  const steps = property?.ownVatEntity === true ? property.vatStatus : landlord
  const periodEnd = period.to.slice(0, 7)
  return {
    ...narrowed,
    tenancies: narrowed.tenancies.map((t) => {
      if ((t.vat?.length ?? 0) === 0) return t
      const unit = narrowed.units.find((u) => u.id === t.unitId)
      const parent = unit?.parentUnitId ? narrowed.units.find((u) => u.id === unit.parentUnitId) : undefined
      const stepMonths = (t.vat ?? []).map((v) => v.from).sort()
      // Die Monate des Zeitraums immer (die Teilung der Abrechnung liest sie), davor nur ab der ersten Stufe, nie vor dem
      // Beginn des Mietverhältnisses.
      const earliest = [stepMonths[0] ?? period.from.slice(0, 7), period.from.slice(0, 7)].sort()[0] ?? period.from.slice(0, 7)
      const first = earliest < t.start.slice(0, 7) ? t.start.slice(0, 7) : earliest
      const changes = [
        ...stepMonths,
        ...[unit, parent].flatMap((u) => (u?.kindChanges ?? []).map((c) => c.from.slice(0, 7))),
        ...(steps ?? []).map((x) => x.from.slice(0, 7)),
        ...(t.vatConfirmations ?? []).map((c) => `${c.year}-01`),
      ].sort()
      const latest = changes[changes.length - 1] ?? earliest
      let last = `${Number(latest.slice(0, 4)) + 1}-12`
      if (last < periodEnd) last = periodEnd
      if (t.end && t.end.slice(0, 7) < last) last = t.end.slice(0, 7)
      if (last < first) return t
      const vatMonths = monthsBetween(first, last).map((m) => {
        const day = `${m}-01`
        return vatTreatmentAt(t, unit ? kindAt(unit, day, parent) : null, landlordStatusAt(steps, day), m)
      })
      return { ...t, vatMonths }
    }),
  }
}

export function snapshotFor(
  stored: PropertyScopedSource & {
    // `spreadRestYear` (§ 82b Abs. 2 EStDV, #262) liest nur `taxReportFor`; in den Schnappschuss kommt es nicht.
    properties?: (SnapshotProperty & { id: string, periodRules?: PeriodRules, spreadRestYear?: number | null })[]
    heatingPlants?: (SnapshotHeatingPlant & { propertyId: string })[]
    // CO₂-Angaben und Zeilen der Heizperioden (Heizung PR 6); sie erben das Objekt über die Anlage.
    co2Statements?: Co2Statement[]
    heatingPeriodRows?: SnapshotHeatingPeriodRow[]
    // Die abgeschlossenen Heizkostenabrechnungen (Heizung PR 5), für `heatingSnapshotFor`.
    closedHeatingSettlements?: SnapshotClosedHeatingArchive[]
    // #1035, #900: Zahlungen auf sonstige Forderungen; nur `taxReportFor` liest sie, in den Schnappschuss kommen sie nicht.
    claimPayments?: SnapshotSource['claimPayments']
    tenantClaims?: SnapshotSource['tenantClaims']
    depositPaymentIds?: SnapshotSource['depositPaymentIds']
    // Antworten zu fehlenden Zwischenablesungen (Heizung PR 10).
    interimGaps?: InterimGap[]
    // Werte der Ablesedienste (Heizung PR 12).
    heatingServiceValues?: HeatingServiceValue[]
    // Schätzungen nach § 9a (Heizung PR 13).
    heatingEstimates?: HeatingEstimate[]
    // Rechtswerte des Vermieters (Heizung PR 17).
    lawOverrides?: LawOverride[]
    // Monatliche Verbrauchsinformation (Heizung PR 22).
    monthlyInfoRows?: MonthlyInfoRow[]
    // CO₂-Erstattungen an Mieter, die selbst heizen (Heizung PR 19); sie erben das Objekt über das Mietverhältnis.
    co2Refunds?: Co2Refund[]
    // Die Ausstattung (#801, Entwurf 7) für den Schlüssel nach Geräten; sie trägt ihr Objekt.
    equipment?: (SnapshotEquipment & { propertyId: string })[]
    // Umsatzsteuer (#316): der Status des Vermieters aus den Einstellungen.
    landlordVatStatus?: readonly LandlordVatStep[]
    // #988: Ratenvereinbarungen; die über einen Mietrückstand stunden in der Tilgung (`deferredRent`).
    installmentPlans?: readonly InstallmentPlan[]
  } & FuelSource,
  propertyId: string,
  period: BillingPeriod,
): Snapshot {
  const { source, notes } = readForSnapshot(stored, propertyId)
  const found = source.properties?.find((p) => p.id === propertyId)
  const objectRules = rulesOf(found)
  const narrowed = withVatMonths(narrowToProperty(source, propertyId), found, source.landlordVatStatus, period)
  requireTenancyStarts(narrowed.tenancies, narrowed.units)
  // Heizung PR 16: Contracting rechnet wie Fernwärme (die Naht `asBilledPlant`).
  const plants = withSelfBegin((source.heatingPlants ?? []).filter((p) => p.propertyId === propertyId).map(asBilledPlant),
    (p) => (hasOwnRhythm(wayOf(p)) ? heatingPeriodsEndingIn(plantRules(wayOf(p), objectRules), period).map((h) => String(h.key)) : [String(period.key)]))
  const own = plants.filter((p) => (p.periodStartMonth ?? null) !== null)
  const ownIds = new Set(own.map((p) => p.id))
  const general = {
    ...narrowed,
    costItems: narrowed.costItems.filter((c) => !(c.heatingPlantId && ownIds.has(c.heatingPlantId))),
    tenancies: withRentTransfer(found, withRentElsewhere(found, withDeferred(source.installmentPlans, withAbsorbed(narrowed.tenancies, narrowed.units, plants, objectRules, narrowed.closedSettlements, (source.closedHeatingSettlements ?? []).filter((c) => plants.some((p) => p.id === c.plantId)), { source, propertyId })))),
  }
  const heatingParts = own.flatMap((plant) => {
    const way = wayOf(plant)
    const rules = plantRules(way, objectRules)
    const mine = narrowed.costItems.filter((c) => c.heatingPlantId === plant.id)
    const priorP = previousPeriod(objectRules, period).key
    const ways = own.map((p) => ({ ...wayOf(p), id: p.id }))
    const prior = narrowed.costItems.filter((c) =>
      (c.heatingPlantId === plant.id || (!c.heatingPlantId && c.category === HEATING_CATEGORY)) && settlementKeyOf(c, objectRules, ways).key === priorP)
    return heatingPeriodsEndingIn(rules, period).map((h): SnapshotHeatingPart => {
      const previous = previousPeriod(rules, h)
      return {
        plantId: plant.id, period: h, previous,
        items: mine.filter((c) => c.period === h.key),
        previousItems: mine.filter((c) => c.period === previous.key),
        comparableItems: prior.map((c) => (c.period === previous.key ? c : { ...c, period: previous.key })),
        separate: settledSeparately(way, objectRules, h),
      }
    })
  })
  const fuel = fuelSnapshotOf(source, propertyId, narrowed, plants, objectRules)
  // Brennstoffvorrat (Heizung PR 8): je Anlage mit Vorratsenergie die Kette ihrer Heizperioden in P.
  // Eine Anlage mit eigener Heizperiode rechnet in jeder Heizperiode, die in P endet.
  const stockSource: StockChainSource = {
    costItems: narrowed.costItems,
    closedSettlements: narrowed.closedSettlements,
    closedHeatingSettlements: source.closedHeatingSettlements,
    heatingPeriodRows: source.heatingPeriodRows,
    fuelDeliveries: source.fuelDeliveries,
  }
  const stockChains = plants.flatMap((p) =>
    stockChainsOf(stockSource, p, objectRules, hasOwnRhythm(wayOf(p)) ? heatingPeriodsEndingIn(plantRules(wayOf(p), objectRules), period) : [period], plants))
  // CO₂-Erstattungen (Heizung PR 19): die der Mietverhältnisse dieses Objekts, mit den Versanddaten seiner Abschlüsse.
  const tenancyIds = new Set(narrowed.tenancies.map((t) => t.id))
  const refunds = (source.co2Refunds ?? []).filter((r) => tenancyIds.has(r.tenancyId))
  const refundPart = refunds.length > 0
    ? {
        co2Refunds: refunds,
        settlementsSent: narrowed.closedSettlements.map((c) => ({ period: c.period, sentAt: 'sentAt' in c && typeof c.sentAt === 'string' ? c.sentAt : null, ...(c.dispatches ? { dispatches: c.dispatches } : {}) })),
      }
    : {}
  return {
    ...snapshotOfPeriod(general, period, previousPeriod(objectRules, period)),
    ...dayNotesOf(notes, propertyId, narrowed, plants),
    propertyId,
    property: found ? { kind: found.kind, cableBuiltBeforeDec2021: found.cableBuiltBeforeDec2021 ?? null, tightMarket: found.tightMarket ?? null, tightMarketFrom: found.tightMarketFrom ?? null, tightMarketTo: found.tightMarketTo ?? null, state: found.state ?? null, ...(found.combineSameCategory === true ? { combineSameCategory: true } : {}), ...(found.rentElsewhereFrom !== undefined ? { rentElsewhereFrom: found.rentElsewhereFrom } : {}) } : null,
    ...ownershipOf(found),
    ...arrearsClaimsOf(source, found, narrowed.payments, narrowed.tenancies),
    // Die Anlagen tragen ihr Objekt wie die Wurzeln in `narrowToProperty`; eingegrenzt wird hier.
    heatingPlants: plants,
    co2Statements: (source.co2Statements ?? []).filter((c) => plants.some((p) => p.id === c.plantId)),
    heatingPeriodRows: (source.heatingPeriodRows ?? []).filter((r) => plants.some((p) => p.id === r.plantId)),
    objectRules,
    ...(heatingParts.length > 0 ? { heatingParts } : {}),
    ...(fuel ? { fuel } : {}),
    ...(stockChains.length > 0 ? { stockChains } : {}),
    ...selfExtrasOf(source, narrowed, plants.map((p) => p.id)),
    ...((source.lawOverrides?.length ?? 0) > 0 ? { lawOverrides: source.lawOverrides } : {}),
    // Betriebsstrom (Heizung PR 15): Abzüge aus allen Zeiträumen des Objekts.
    operatingPowerDeductions: deductionsOf(narrowed.costItems, propertyId, narrowed.closedSettlements, objectRules),
    ...refundPart,
    ...equipmentPart(source.equipment, propertyId),
  }
}

// Die Geräte des Objekts für den Schlüssel nach Geräten (#801); ohne Geräte fehlt das Feld.
function equipmentPart(all: readonly (SnapshotEquipment & { propertyId: string })[] | undefined, propertyId: string): { equipment?: SnapshotEquipment[] } {
  const own = (all ?? []).filter((e) => e.propertyId === propertyId)
    .map((e): SnapshotEquipment => ({ id: e.id, unitId: e.unitId, kind: e.kind, label: e.label, quantity: e.quantity, installedOn: e.installedOn ?? null, removedOn: e.removedOn ?? null, ownership: e.ownership ?? null, responsible: e.responsible ?? null, ...(e.tenantReimbursed != null ? { tenantReimbursed: e.tenantReimbursed } : {}) }))
  return own.length > 0 ? { equipment: own } : {}
}

// Die Hinweise zu krummen Tagen dieses Objekts (#1363); ohne solche fehlt das Feld.
function dayNotesOf(notes: DayNote[], propertyId: string, own: { units: { id: string }[]; tenancies: { id: string }[]; meters: { id: string }[]; costItems: { id: string }[] }, plants: readonly { id: string }[]): { dayNotes?: DayNote[] } {
  if (notes.length === 0) return {}
  // Leer: gilt für jede Abrechnung (Status des Vermieters, eigener Rechtswert)
  const ids = new Set(['', propertyId, ...[own.units, own.tenancies, own.meters, own.costItems, plants].flatMap((list) => list.map((e) => e.id))])
  const mine = notes.filter((n) => ids.has(n.owner))
  return mine.length > 0 ? { dayNotes: mine } : {}
}

// Der Schnappschuss der Heizkostenabrechnung einer Heizperiode nach Weg d (Heizung PR 5, Entwurf
// 3.1, 6.1 Nr. 7): nur die Positionen der Anlage unter dieser Heizperiode; Mietverhältnisse,
// Ablesungen und Zahlungen wie immer vollständig. Der abgeschlossene Stand ist der der
// Heizkostenabrechnung und nie der einer Abrechnung des Objekts mit zufällig gleichem Schlüssel.
// Ob die Heizperiode wirklich getrennt abgerechnet wird, prüft die Route; `null` ohne Anlage.
export function heatingSnapshotFor(stored: Parameters<typeof snapshotFor>[0], propertyId: string, plantId: string, h: BillingPeriod): Snapshot | null {
  const { source, notes } = readForSnapshot(stored, propertyId)
  const found = source.properties?.find((p) => p.id === propertyId)
  const objectRules = rulesOf(found)
  const plants = withSelfBegin((source.heatingPlants ?? []).filter((p) => p.propertyId === propertyId).map(asBilledPlant), () => [String(h.key)])
  const plant = plants.find((p) => p.id === plantId)
  if (!plant) return null
  // Die Zeilen der Linie (Durchsicht von #239, I3): Der Anteil nach Verbrauch gilt über den Tausch.
  const line = new Set(plants.filter((p) => lineRoot(p, plants) === lineRoot(plant, plants)).map((p) => p.id))
  const rules = plantRules(wayOf(plant), objectRules)
  // #316: die Behandlung je Monat wie in der Abrechnung des Objekts. Mit ihr rechnet diese Abrechnung ein eigenes `charge`
  // (S1-6d): die Heizvorauszahlung brutto mit ihrer Steuer (`heatingPrepaymentCents`), die Kosten netto umgelegt. Eine
  // Position ohne Angabe zur enthaltenen Steuer und die Rückfälle sperren auch diesen Abschluss (S1-6a.3).
  const narrowed = withVatMonths(narrowToProperty(source, propertyId), found, source.landlordVatStatus, h)
  const mine = narrowed.costItems.filter((c) => c.heatingPlantId === plantId)
  const frozen = (source.closedHeatingSettlements ?? []).find((c) => c.plantId === plantId && c.period === h.key)
  const fuel = fuelSnapshotOf(source, propertyId, narrowed, plants, objectRules)
  // Heizung PR 8: die Kette des Vorrats für diese eine Heizperiode.
  const stockChains = stockChainsOf({
    costItems: narrowed.costItems,
    closedSettlements: narrowed.closedSettlements,
    closedHeatingSettlements: source.closedHeatingSettlements,
    heatingPeriodRows: source.heatingPeriodRows,
    fuelDeliveries: source.fuelDeliveries,
  }, plant, objectRules, [h])
  return {
    ...snapshotOfPeriod({
      ...narrowed, costItems: mine, closedSettlements: [],
      tenancies: withRentTransfer(found, withRentElsewhere(found, withDeferred(source.installmentPlans, withAbsorbed(narrowed.tenancies, narrowed.units, plants, objectRules, narrowed.closedSettlements, (source.closedHeatingSettlements ?? []).filter((c) => plants.some((p) => p.id === c.plantId)), { source, propertyId })))),
    }, h, previousPeriod(rules, h)),
    ...dayNotesOf(notes, propertyId, narrowed, plants),
    propertyId,
    property: found ? { kind: found.kind, cableBuiltBeforeDec2021: found.cableBuiltBeforeDec2021 ?? null, tightMarket: found.tightMarket ?? null, tightMarketFrom: found.tightMarketFrom ?? null, tightMarketTo: found.tightMarketTo ?? null, state: found.state ?? null, ...(found.combineSameCategory === true ? { combineSameCategory: true } : {}), ...(found.rentElsewhereFrom !== undefined ? { rentElsewhereFrom: found.rentElsewhereFrom } : {}) } : null,
    // Kauf und Verkauf für die Anlage V, wie in der Abrechnung des Objekts (#1603)
    ...ownershipOf(found),
    // Ohne sie verteilte der Schlüssel nach Geräten hier nichts (#1607).
    ...equipmentPart(source.equipment, propertyId),
    heatingPlants: plants,
    co2Statements: (source.co2Statements ?? []).filter((c) => c.plantId === plantId),
    heatingPeriodRows: (source.heatingPeriodRows ?? []).filter((r) => r.plantId === plantId || line.has(r.plantId)),
    objectRules,
    closedSettlement: frozen
      ? {
          selfUsedShareCents: frozen.selfUsedShareCents,
          prepaymentCents: frozen.prepaymentCents,
          prepaymentOverridden: frozen.prepaymentOverridden,
          selfUseByItem: frozen.selfUseByItem ?? null,
          itemTotals: frozen.itemTotals ?? null,
        }
      : null,
    scope: { kind: 'heating', plant },
    ...(fuel ? { fuel } : {}),
    ...(stockChains.length > 0 ? { stockChains } : {}),
    // Die Werte eines Ablesedienstes über die Linie (Durchsicht von #241, I1).
    ...selfExtrasOf(source, narrowed, [plantId], [...line]),
    ...((source.lawOverrides?.length ?? 0) > 0 ? { lawOverrides: source.lawOverrides } : {}),
    // Betriebsstrom (Heizung PR 15): Der Allgemeinstrom gehört zur Abrechnung des Objekts, und
    // abgeschlossen ist er mit ihr.
    operatingPowerDeductions: deductionsOf(narrowed.costItems, propertyId, narrowed.closedSettlements, objectRules),
  }
}

// Baut den Schnappschuss eines Abrechnungszeitraums aus dem Datenbestand.
//
// Nach Zeitraum eingegrenzt wird nur, was seinen Zeitraum als Feld trägt: die Kostenpositionen und
// die abgeschlossenen Abrechnungen. Dort heißt Eingrenzen, zu lesen, was dasteht. Bei allen
// anderen Sammlungen müsste die Zugehörigkeit hergeleitet werden, und eine Herleitung an
// dieser Grenze schneidet im Zweifel etwas weg, das die Abrechnung braucht:
//
//   Ablesungen         Der Verbrauch wird zwischen zwei Ablesungen tagesanteilig interpoliert.
//                      Der Anfangsstand des Zeitraums ist die Ablesung vom Tag vor seinem
//                      Beginn, im Kalenderjahr die vom 31. Dezember des Vorjahres. Ohne sie entsteht kein Verbrauchssegment, und der
//                      Jahresverbrauch wäre 0. Die ganze Position fiele dem Vermieter zu,
//                      ohne dass irgendwo ein Fehler stünde.
//   Mietverhältnisse   Welche in den Zeitraum fallen, entscheidet die Berechnung:
//                      inklusive Grenzen, `end: null` = offen. Ebenso wichtig sind die
//                      Staffeln im Mietverhältnis selbst (Personenzahl, Vorauszahlung,
//                      Kaltmiete). Sie gelten „ab diesem Datum“, und der maßgebliche Eintrag
//                      kann Jahre alt sein. Beides bleibt unangetastet.
//   Zahlungen          Welche Zahlung zum Zeitraum zählt, entscheidet das Mietkonto nach ihrem
//                      Datum. Diese Regel bleibt dort, wo sie kommentiert und geprüft ist.
//   Wohnungen, Zähler  tragen gar keinen Zeitraum. Sie gehören zum Haus, nicht zur Abrechnung.
export function snapshotOfPeriod(source: SnapshotSource, period: BillingPeriod, previous: BillingPeriod): Snapshot {
  // Die Datensätze werden durchgereicht, nicht Feld für Feld neu gebaut. Der Schnappschuss ist
  // eine Sicht, keine Kopie; die Berechnung ändert nichts an ihm.
  //
  // Hier steht bewusst kein `?? []` an den Sammlungen. Der Typ verlangt sie, und wenn eine
  // trotzdem `null` ist (in der Datei steht `"costItems": null`, siehe #59), soll es krachen.
  // Ein aufgefangenes `null` ergäbe eine leere Abrechnung ohne Kosten, ohne Zeilen und ohne
  // Warnung, in der jeder Mieter seine Vorauszahlung voll erstattet bekommt. Sie sähe stimmig
  // aus und wäre falsch, und das ist der schlimmere der beiden Ausgänge. Ein Test in
  // calc.test.ts hält das fest.
  // Der Einzug wird **hier** geprüft, am gemeinsamen Unterbau (#1374): `snapshotFor`, `heatingSnapshotFor` und der
  // Eingang im Kalenderjahr kommen alle hier durch, ein neuer Weg zu einem Schnappschuss kann es nicht vergessen.
  // `snapshotFor` fragt zusätzlich vorher, weil es schon vor diesem Aufruf mit den Mietverhältnissen rechnet.
  requireTenancyStarts(source.tenancies, source.units)
  const closed = source.closedSettlements.find((c) => c.period === period.key)
  const receipted = [...new Set(source.costItems.filter((c) => c.sourceId && c.invoiceFile).map((c) => c.sourceId as string))]
  // Zimmer einer Wohnung (#573): die Sicht der Rechnung, **nur hier** gesetzt. `snapshotFor`, `heatingSnapshotFor` und
  // `snapshotFromDb` kommen alle hier durch; `narrowToProperty` bleibt beim Bestand, denn die Routen listen über sie
  // (die Stammdaten zeigen das Zimmer mit seinem eigenen Namen und seiner Fläche). Zweimal angewandt hieße der Name
  // „… in der Wohnung … in der Wohnung …“.
  // Danach, ebenfalls nur hier, die geschätzten Flächen beteiligter Zimmer mit 0 m² (#1615, #1627).
  const rooms = roomView(source.units)
  return withRoomEstimates({
    period,
    previousPeriod: previous,
    year: Number(period.from.slice(0, 4)),
    propertyId: null,
    units: rooms.units,
    ...(rooms.flatOf.size > 0 ? { rooms: { flatOf: rooms.flatOf, roomsOf: rooms.roomsOf, rawArea: rooms.rawArea } } : {}),
    tenancies: source.tenancies,
    costItems: source.costItems.filter((c) => c.period === period.key),
    // Der Vorzeitraum nur für den Vergleich der Schlüssel (#141) und der Doppelungen; dieselbe
    // Eingrenzung nach dem Feld `period`, deshalb hier und nicht in `snapshotFor`.
    previousCostItems: source.costItems.filter((c) => c.period === previous.key),
    ...(receipted.length > 0 ? { receiptedSources: receipted } : {}),
    meters: source.meters,
    readings: source.readings,
    // Die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten (#830) **nur hier**, wie die Zimmer: Mietkonto,
    // Steuer, Abrechnungsreife und Auszug lesen so dieselbe Tilgung. Ohne Vergütung dieselbe Liste.
    payments: withCaretakerOffsets(source.payments, source.tenancies, period),
    closedSettlement: closed
      ? {
          selfUsedShareCents: closed.selfUsedShareCents,
          prepaymentCents: closed.prepaymentCents,
          prepaymentOverridden: closed.prepaymentOverridden,
          selfUseByItem: closed.selfUseByItem ?? null,
          itemTotals: closed.itemTotals ?? null,
        }
      : null,
  }, period)
}

// Der Eingang im Kalenderjahr: db.json, Umstieg, Regression und Tests. Die db.json kannte nichts
// anderes, und hier ist der Vorzeitraum wirklich das Vorjahr.
export function snapshotOf(stored: SnapshotSource, year: number): Snapshot {
  const { source, notes } = readForSnapshot(stored)
  return { ...snapshotOfPeriod(source, calendarYearPeriod(year), calendarYearPeriod(year - 1)), ...(notes.length > 0 ? { dayNotes: notes } : {}) }
}

// Die Jahreskorrektur der db.json und der Datenbank von 0000 ist nach Jahr geschlüsselt („2024“),
// die Berechnung fragt nach dem Zeitraum (#208). Ein Jahr ist dort immer ein Kalenderjahr. Ein
// Schlüssel, der schon ein Zeitraum ist, bleibt; alles andere las die Berechnung nie und fällt weg.
export function overridesByPeriod(overrides: Record<string, number>): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [schluessel, betrag] of Object.entries(overrides)) {
    if (/^\d{4}$/.test(schluessel)) result[calendarPeriod(Number(schluessel))] = betrag
    else if (parsePeriodKey(schluessel) !== null) result[schluessel] = betrag
  }
  return result
}

// Der Schnappschuss aus dem Bestand der JSON-Datei. Der Schnappschuss reicht die Datensätze durch
// und kopiert sie nicht. Die Mietverhältnisse der Datei sind die Ausnahme: Ihre Jahreskorrektur
// wird auf Zeiträume umgeschlüsselt (#208), und das geht nur an einer Kopie.
export function snapshotFromDb(db: Db, year: number): Snapshot {
  return snapshotOf(
    {
      units: db.units,
      tenancies: db.tenancies.map((t) => ({ ...t, prepaymentOverrides: overridesByPeriod(t.prepaymentOverrides ?? {}) })),
      costItems: db.costItems.map((c) => ({ ...c, period: calendarPeriod(c.year) })),
      meters: db.meters,
      readings: db.readings,
      payments: db.payments,
      // Der Auszug steht in `frozenSettlementOf` und gilt für beide Wege; die Begründung dort.
      // Kein `?? []` um die Sammlung selbst: Ist sie `null`, soll es krachen, und `map` tut das.
      closedSettlements: db.closedSettlements.map((c) => ({
        period: calendarPeriod(c.year),
        closedAt: c.closedAt,
        ...frozenSettlementOf(c.settlement),
      })),
    },
    year,
  )
}
