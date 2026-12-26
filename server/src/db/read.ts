// Den ganzen Datenbestand aus der Datenbank lesen (#55).
//
// **Der Leser der Routen**, also der für den heutigen Stand des Schemas. Der Umstieg benutzt ihn
// ausdrücklich **nicht**: In seiner Umstiegsdatei steht zu diesem Zeitpunkt nur Migration 0000,
// und dafür gibt es `legacy/read.ts`. Ein Test hält das fest, denn läse der Umstieg von hier,
// scheiterte er an der ersten Migration, die eine Spalte hinzufügt.
//
// Das Gegenstück zum Schreiben steht seit Aufgabe 6 nicht mehr an einer Stelle: Die Routen
// schreiben über `db/repository.ts`, `db/write.ts` legt nur noch die Einstellungszeilen an, und
// den ganzen Bestand schreibt `legacy/write.ts` beim Umstieg.
//
// **Gelesen wird in der Reihenfolge, in der die Zeilen angelegt wurden** (`rowid`), und das ist
// keine Kosmetik. Zwei Ablesungen mit demselben Datum sortiert die Berechnung stabil, es gilt
// also die Reihenfolge der Datei: Welcher der beiden Stände der spätere ist, entscheidet über
// den Verbrauch und damit über Geld. Dasselbe in klein gilt für die Anzeige, denn die Zeilen
// der Abrechnung stehen in der Reihenfolge der Kostenpositionen. Ohne `ORDER BY` liefert SQLite
// zwar in aller Regel die rowid-Reihenfolge, zugesichert ist das aber nicht; sobald ein Index
// die Abfrage bedient, kann es anders kommen.

import { readLabor35aKind } from '../../../shared/labor35a.ts'
import { isSpreadYears } from '../../../shared/spread.ts'
import { and, asc, Column, eq, getTableColumns, inArray, is, ne, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import { compareName } from '../../../shared/compareName.ts'
import type { LockKey, LandlordVatStep, PrepaymentInvoicedStep, TenancyVatStep, VatByRate, VatConfirmation, AiConsent, AiSettings, AiSlot, Co2Refund, Co2Statement, CostItem, DegreeDayValue, DepositEntry, FrozenFuelCarry, FuelDelivery, HeatingEstimate, HeatingPeriodData, HeatingPlant, HeatingServiceValue, InstallmentPlan, InterimGap, StoredTenantClaim, LawOverride, Meter, MeterRest, MeterRestTarget, MonthlyInfoRow, ParkingMode, Payment, PeriodKey, Property, Reading, RentEntry, SettlementDispatch, Settings, Tenancy, Unit } from '../../../shared/types.ts'
import { readLawOverrides } from './lawOverrides.ts'
import { readInstallmentPlans } from './installments.ts'
import { readStoredTenantClaims } from './tenantClaims.ts'
import { readClaimNumbers } from './claimNumbers.ts'
import type { ClaimNumber } from '../../../shared/claimNumber.ts'
import { readIssuedInvoices, type IssuedInvoiceRow } from './issuedInvoices.ts'
import { asBrowserId } from '../browser.ts'
import { periodKey } from '../../../shared/period.ts'
import { migrateAi, type MigratedSettings } from '../ai/settings.ts'
import { DEFAULT_SETTINGS } from '../defaults.ts'
import { personsOf } from '../schedule.ts'
import { frozenSettlementOf, type FrozenCarry, type FrozenItemSelfUse, type SnapshotEquipment, type SnapshotSource } from '../snapshot.ts'
import { isDeviceKeyKind } from '../../../shared/deviceKey.ts'
import { isEquipmentKind } from '../../../shared/equipment.ts'
import { dispatchesByClosing, dispatchesIn } from './settlementDispatches.ts'
import { readSupplements, type StoredSupplement } from './supplements.ts'
import type { EarlierClosing } from '../settlementClaims.ts'
import { settledTenantsIn } from '../settlementDispatch.ts'
import { standExtract, UNOPENED } from './standText.ts'
import { deepFreeze, freezeTree, markFrozenThrough, stockChangedRowsOf, stockCountsOf, stockRowLogSeqOf, stockStateOf } from './stockCache.ts'
import { listeningToSql, type Executor } from './client.ts'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { withReadableDays, type DayNote } from '../readableDays.ts'
import { withUnreadable } from '../unreadableEntries.ts'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD } from '../frozenStand.ts'
import {
  aiSlots, baseRents, closedHeatingSettlements, co2Refunds, co2Statements, co2TenantReliefs, closedHeatingSettlementHistory, closedSettlementHistory, degreeDayValues, fuelCarryFrozen, fuelDeliveries, fuelDeliveryParts, heatingPeriods, closedSettlements, costItemAmounts, costItemCaretaker, costItemSmallRepair, tenancySmallRepair, costItemContract, costItemCommercialShare, costItemDevice, costItemKeyAgreed, equipment, costItemMeterRest, costItemMeterRestBehind, costItemMeterRestSubs, costItemMeterRestUnits, costItemParticipants, costItemSelfAmounts, costItemShares, costItems, depositEntries, unitLocalRents, unitFeatures, unitNoConnection, unitKindChanges, unitUsageChanges, unitVacancyRents, unitLockKeys, propertyLockKeys, meters, payments,
  flatRates, tenancyDirectCharges, tenancyParking, tenancyParkingUnits, parkingRents, tenancyCaretakerTasks, tenancyCaretakerFees, heatingPeriodChanges, heatingPlants, heatingPlantUnits, heatingPrepaymentOverrides, heatingPrepayments, heatingSelfSpans, heatingSeparateSpans, heatingServiceValues, periodChanges, personHistory, prepaymentOverrides, prepayments, properties, readings, settings, tenancies, units,
  interimReadingGaps, heatingEstimates, heatingMonthlyInfo,
  propertyVatStatus, tenancyPrepaymentInvoiced, tenancyVat, tenancyVatConfirmations, vatStatus,
} from './schema.ts'

// Eine abgeschlossene Abrechnung, wie sie in der Datenbank steht. `settlement` bleibt
// `unknown`: Es ist ein Archivstück, das wortgleich erhalten bleiben soll, und ein Typ darüber
// wäre eine Behauptung über etwas, das eine frühere Version geschrieben hat. Die Berechnung
// liest daraus nur den Eigenanteil und die Vorauszahlungen, und die holt `frozenSettlementOf`
// aus snapshot.ts heraus - dieselbe Funktion wie auf dem Weg über die Datei.
export type StoredClosedSettlement = {
  id: string
  propertyId: string
  // Der Zeitraum der Abrechnung (#208).
  period: PeriodKey
  closedAt: string
  sentAt: string | null
  // Versand je Mieter (#699), nur wo er abweicht oder die Zustellung notiert ist; fehlt sonst. Wer für einen Mieter fragt,
  // nimmt `tenantSentAt` (shared/sentAt.ts), nie `sentAt` allein.
  dispatches?: SettlementDispatch[]
  selfUsedShareCents: number
  prepaymentCents: number
  prepaymentOverridden: boolean
  // Eigenanteile je Position (#163), ebenfalls aus `frozenSettlementOf`
  selfUseByItem: Record<string, FrozenItemSelfUse> | null
  itemTotals: Record<string, number> | null
  settlement: unknown
}

// Der Bestand, wie er in der Datenbank liegt. Er erfüllt `SnapshotSource` (snapshot.ts), lässt
// sich also unmittelbar zu einem Schnappschuss eines Jahres machen.
export type Stock = Omit<SnapshotSource, 'claimPayments'> & {
  properties: Property[]
  units: Unit[]
  tenancies: Tenancy[]
  costItems: CostItem[]
  meters: Meter[]
  heatingPlants: HeatingPlant[]
  // CO₂-Angaben und Zeilen der Heizperioden (Heizung PR 6)
  co2Statements: Co2Statement[]
  // CO₂-Erstattungen an Mieter, die selbst heizen (Heizung PR 19)
  co2Refunds: Co2Refund[]
  heatingPeriodRows: HeatingPeriodData[]
  // Antworten zu fehlenden Zwischenablesungen (Heizung PR 10)
  interimGaps: InterimGap[]
  // Werte der Ablesedienste (Heizung PR 12)
  heatingServiceValues: HeatingServiceValue[]
  // Schätzungen nach § 9a (Heizung PR 13)
  heatingEstimates: HeatingEstimate[]
  // Rechtswerte, die der Vermieter eingetragen hat (Heizung PR 17); installationsweit.
  lawOverrides: LawOverride[]
  // Monatliche Verbrauchsinformation je Anlage und Monat (Heizung PR 22)
  monthlyInfoRows: MonthlyInfoRow[]
  // Lieferungen, eingefrorene Überträge, Ortswerte (Heizung PR 7)
  fuelDeliveries: FuelDelivery[]
  fuelCarryFrozen: FrozenFuelCarry[]
  degreeDayValues: (DegreeDayValue & { propertyId: string })[]
  readings: Reading[]
  // Miete und Abrechnung (`kind` `rent`, `settlement`); die Zahlungen auf sonstige Forderungen stehen in `claimPayments`.
  payments: Payment[]
  claimPayments: Payment[]
  closedSettlements: StoredClosedSettlement[]
  closedHeatingSettlements: StoredClosedHeatingSettlement[]
  // Nachberechnungen (#1021), die älteste zuerst; ein Bestand ohne (Umstieg, Tests) hat keine.
  supplements?: StoredSupplement[]
  // Tage früherer Abschlüsse wieder geöffneter Abrechnungen (#1336), für die Reihenfolge der offenen Posten
  earlierClosings?: EarlierClosing[]
  // Das Archiv der ausgestellten Rechnungen (#316, N4): Die offenen Posten nennen die geltende Rechnung daraus, nicht die
  // Nummer im eingefrorenen Stand (`closedBalancesOf`).
  issuedInvoices?: IssuedInvoiceRow[]
  // Umsatzsteuer (#316): der Status des Vermieters aus den Einstellungen (ein Objekt mit eigenem Status trägt seinen am
  // Objekt); aufgelöst im Schnappschuss.
  landlordVatStatus?: LandlordVatStep[]
  // Die Ausstattung, soweit die Berechnung sie liest (#801, Schlüssel nach Geräten); fehlt sie, gibt es keine.
  equipment?: (SnapshotEquipment & { propertyId: string })[]
  // #988: Ratenvereinbarungen (db/installments.ts); die über einen Mietrückstand stunden im Schnappschuss.
  installmentPlans?: InstallmentPlan[]
  // #900: gespeicherte Forderungen gegen den Mieter (db/tenantClaims.ts); eigener Leser, damit Steuer und Mietkonto einer
  // Änderung folgen (Durchsicht M2).
  tenantClaims?: StoredTenantClaim[]
  // #1250: die Nummern der Forderungen, auch die gelöschter
  claimNumbers?: ClaimNumber[]
  // #900 (Durchsicht M1): die Zahlungen, die eine Verrechnung der Kaution angelegt hat. Sie beginnen kein Mietkonto; sonst
  // höbe die Verrechnung mit „Mietrückstand“ einen Rückstand aus einem anderen Programm stillschweigend auf.
  depositPaymentIds?: string[]
  settings: MigratedSettings
  // Krumm gespeicherte Tage, mit welchem Tag gerechnet wird und was wegfällt (readableDays.ts); fehlt ohne solche.
  dayNotes?: DayNote[]
}

// Ein fehlendes Feld kommt aus der Datenbank als NULL zurück. Im Datenmodell steht dort ein
// optionales Feld, also `undefined`. Der Unterschied ist für die Berechnung keiner (beide sind
// „nichts“), und `JSON.stringify` lässt ein `undefined` wieder ganz weg, sodass die Oberfläche
// genau das sieht, was sie heute sieht. Wo das Datenmodell `null` ausdrücklich zulässt (das
// offene Mietverhältnis, der Hauptzähler ohne Wohnung), bleibt das `null` stehen.
const orUndefined = <T>(value: T | null): T | undefined => value ?? undefined

// Zeilen nach ihrer Kennung bündeln, in der Reihenfolge, in der sie gelesen wurden.
function groupBy<T, K>(rows: T[], keyOf: (row: T) => string, valueOf: (row: T) => K): Map<string, K[]> {
  const groups = new Map<string, K[]>()
  for (const row of rows) {
    const key = keyOf(row)
    const list = groups.get(key)
    if (list) list.push(valueOf(row))
    else groups.set(key, [valueOf(row)])
  }
  return groups
}

// Die Reihenfolge, in der die Zeilen angelegt wurden. Siehe oben; steht als Konstante da, damit
// keine Abfrage sie vergisst.
export const INSERTION_ORDER = sql`rowid`
// Die rowid als Spalte einer Abfrage (#1079): Die großen Sammlungen merken sich, welche Zeile welcher Eintrag ist.
const ROWID = sql<number>`rowid`.mapWith(Number)
type Rowed<T> = { rowid: number; value: T }

// Die Zeilen einer Abfrage ohne die Abbildung von Drizzle je Zeile (#1084): Sie fragt je Zeile und Spalte nach der Art
// des Feldes und kostete bei Ablesungen und Zahlungen des Messbestands `xl` (250.000 Zeilen) beim ersten Lesen rund
// 0,3 s. Hier wird je Spalte einmal entschieden; eine Spalte wandelt ihren Wert wie in Drizzle (`mapFromDriverValue`,
// etwa 0/1 zu `false`/`true`), `null` bleibt `null`, ein anderes Feld (die rowid) bleibt, wie SQLite es liefert. `T` ist
// der Typ, den `db.select(fields)` hätte; dass die Zeilen ihn haben, prüft stock-zeilen-ohne-drizzle.test.ts.
async function plainRows<T>(db: Executor, query: SQLWrapper, fields: Record<string, unknown>): Promise<T[]> {
  const decoders = Object.entries(fields).map(([key, field]) => [key, is(field, Column) ? (v: unknown) => field.mapFromDriverValue(v) : (v: unknown) => v] as const)
  const rows: unknown[] = await db.all(query.getSQL())
  return rows.map((row) => {
    const values = Array.isArray(row) ? row : []
    const out: Record<string, unknown> = {}
    for (let i = 0; i < decoders.length; i++) {
      const decoder = decoders[i]
      if (decoder === undefined) continue
      const value: unknown = values[i]
      out[decoder[0]] = value === null || value === undefined ? null : decoder[1](value)
    }
    // Die Felder sind die der Abfrage, in ihrer Reihenfolge; ihren Typ beschreibt der Aufrufer (siehe oben).
    return out as T
  })
}

// ---------- Je Sammlung ein Leser ----------
//
// Jede Sammlung hat ihren eigenen Leser, und `readStock` setzt sie nur zusammen. Der Grund ist
// die Route: `GET /api/units` braucht die Wohnungen und nicht den ganzen Bestand. Damit steht
// die Naht zwischen Zeile und Domänentyp je Sammlung an genau einer Stelle, und sie ist eine
// benannte Funktion und keine Zusicherung (dasselbe Muster wie bei der KI-Auswertung, #63).

export async function readProperties(db: Executor): Promise<Property[]> {
  const rows = await db.select().from(properties).orderBy(INSERTION_ORDER)
  // Die Wechsel aufsteigend nach Monat, nicht nach Anlage: shared/period.ts verlangt sie so.
  const changeRows = await db.select().from(periodChanges).orderBy(periodChanges.fromMonth)
  const changes = groupBy(changeRows, (r) => r.propertyId, (r) => r.fromMonth)
  // Umsatzsteuer (#316): der eigene Status eines Objekts ab Tag, nur mit Zeilen.
  const ownStatus = groupBy(await db.select().from(propertyVatStatus).orderBy(asc(propertyVatStatus.propertyId), asc(propertyVatStatus.from)), (r) => r.propertyId, (r): LandlordVatStep => ({ from: r.from, status: r.status }))
  // Schlüssel (#1198), in der Reihenfolge der Eingabe; nur, wenn es Einträge gibt.
  const lockKeys = groupBy(await db.select().from(propertyLockKeys).orderBy(asc(propertyLockKeys.propertyId), asc(propertyLockKeys.position)), (r) => r.propertyId, (r): LockKey => ({ kind: r.kind, count: r.count }))
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    address: p.address,
    ...(lockKeys.has(p.id) ? { lockKeys: lockKeys.get(p.id) } : {}),
    // Hier bleibt `null` stehen und wird nicht zu `undefined`: Es heißt „die Vorgabe gilt“ und
    // ist damit eine Auskunft, kein fehlendes Feld.
    landlordName: p.landlordName,
    iban: p.iban,
    paymentDeadlineDays: p.paymentDeadlineDays,
    // Teil 2 von #415, wie die drei davor: `null` heißt „die Vorgabe gilt“.
    landlordAddress: p.landlordAddress,
    landlordContact: p.landlordContact,
    printLetter: p.printLetter,
    // #946: nur mit Haken; ohne bleibt das Objekt, wie es war.
    ...(p.combineSameCategory === true ? { combineSameCategory: true } : {}),
    // #1119: nur mit Angabe.
    ...(p.rentElsewhereFrom !== null ? { rentElsewhereFrom: p.rentElsewhereFrom } : {}),
    cableBuiltBeforeDec2021: p.cableBuiltBeforeDec2021,
    // Angespannter Wohnungsmarkt (§ 5d CO2KostAufG, Heizung PR 18); `null` heißt unbekannt.
    tightMarket: p.tightMarket,
    tightMarketFrom: p.tightMarketFrom,
    tightMarketTo: p.tightMarketTo,
    // Das Bundesland für Fristen und Feiertage; `null` heißt unbekannt.
    state: p.state,
    // Kopf der Anlage V (#96 PR 2): nur mit Wert, damit ein Objekt ohne Angabe so gelesen wird wie vorher.
    ...(p.groundTaxFileNumber === null ? {} : { groundTaxFileNumber: p.groundTaxFileNumber }),
    ...(p.purchaseContractOn === null ? {} : { purchaseContractOn: p.purchaseContractOn }),
    ...(p.ownershipTransferOn === null ? {} : { ownershipTransferOn: p.ownershipTransferOn }),
    ...(p.buildingApplicationOn === null ? {} : { buildingApplicationOn: p.buildingApplicationOn }),
    ...(p.completedOn === null ? {} : { completedOn: p.completedOn }),
    // Vorzeitiges Ende der Verteilungen nach § 82b Abs. 2 EStDV (#262); `null` heißt keines.
    spreadRestYear: p.spreadRestYear,
    // Kappungsgrenzen-Verordnung (#191): nur mit Angabe, damit ein Objekt ohne sich liest wie vorher.
    ...(p.rentCapReduced !== null ? { rentCapReduced: p.rentCapReduced } : {}),
    // Hinweis zur 15-%-Grenze (#801, PR 7): nur mit Angabe, damit ein Objekt ohne sich liest wie vorher.
    ...(p.buildingAcquisitionCostCents !== null ? { buildingAcquisitionCostCents: p.buildingAcquisitionCostCents } : {}),
    ...(p.acquisitionWarnPercent !== null ? { acquisitionWarnPercent: p.acquisitionWarnPercent } : {}),
    // Kauf (#1148): nur mit Angabe, damit ein Objekt ohne sich liest wie vorher.
    ...(p.purchasePriceCents !== null ? { purchasePriceCents: p.purchasePriceCents } : {}),
    ...(p.purchaseCostsCents !== null ? { purchaseCostsCents: p.purchaseCostsCents } : {}),
    ...(p.rentedPurchasePriceCents !== null ? { rentedPurchasePriceCents: p.rentedPurchasePriceCents } : {}),
    // Archivieren (#802): nur mit Angabe, damit ein Objekt ohne sich liest wie vorher. Gesetzt nur über die eigene Route
    // (PR 3), nie über `PUT /api/properties/:id`.
    ...(p.archivedOn !== null ? { archivedOn: p.archivedOn } : {}),
    ...(p.archiveReason !== null ? { archiveReason: p.archiveReason } : {}),
    ...(p.saleContractOn !== null ? { saleContractOn: p.saleContractOn } : {}),
    // Umsatzsteuer (#316): nur mit Angabe, damit ein Objekt ohne sich liest wie vorher.
    ...(p.taxNumber !== null ? { taxNumber: p.taxNumber } : {}),
    ...(p.vatId !== null ? { vatId: p.vatId } : {}),
    ...(p.ownVatEntity === true ? { ownVatEntity: true } : {}),
    ...(ownStatus.has(p.id) ? { vatStatus: ownStatus.get(p.id) } : {}),
    ...(p.code !== null ? { code: p.code } : {}),
    // Der Rhythmus (#208). Immer mitgeliefert, damit niemand ihn erraten muss.
    periodRules: { startMonth: p.periodStartMonth, changes: changes.get(p.id) ?? [] },
  }))
}

export async function readUnits(db: Executor): Promise<Unit[]> {
  const rows = await db.select().from(units).orderBy(INSERTION_ORDER)
  const noConnectionRows = await db.select().from(unitNoConnection).orderBy(INSERTION_ORDER)
  const noConnection = groupBy(noConnectionRows, (r) => r.unitId, (r) => r.meterType)
  // Die ortsübliche Miete (#257), nach Monat; nur, wenn es Einträge gibt.
  const localRentRows = await db.select().from(unitLocalRents).orderBy(asc(unitLocalRents.unitId), asc(unitLocalRents.from))
  const localRents = groupBy(localRentRows, (r) => r.unitId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents, source: r.source, sourceDate: r.sourceDate }))
  // Die Leerstandsmiete (#1199), nach Monat; nur, wenn es Einträge gibt.
  const vacancyRentRows = await db.select().from(unitVacancyRents).orderBy(asc(unitVacancyRents.unitId), asc(unitVacancyRents.from))
  const vacancyRents = groupBy(vacancyRentRows, (r) => r.unitId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  // Schlüssel (#1198), in der Reihenfolge der Eingabe; nur, wenn es Einträge gibt.
  const lockKeys = groupBy(await db.select().from(unitLockKeys).orderBy(asc(unitLockKeys.unitId), asc(unitLockKeys.position)), (r) => r.unitId, (r): LockKey => ({ kind: r.kind, count: r.count }))
  // Die Nutzungswechsel (#259), nach Datum; nur, wenn es welche gibt, wie bei den Anschlüssen.
  const usageRows = await db.select().from(unitUsageChanges).orderBy(unitUsageChanges.from)
  const usageChanges = groupBy(usageRows, (r) => r.unitId, (r) => ({ from: r.from, usage: r.usage }))
  // Die Wechsel der Art (#316), nach Datum; nur, wenn es welche gibt.
  const kindRows = await db.select().from(unitKindChanges).orderBy(unitKindChanges.from)
  const kindChanges = groupBy(kindRows, (r) => r.unitId, (r) => ({ from: r.from, kind: r.kind }))
  // Merkmale (#1156), nach Namen; nur, wenn es welche gibt.
  const featureRows = await db.select().from(unitFeatures)
  const features = groupBy(featureRows, (r) => r.unitId, (r) => r.feature)
  return rows.map((u) => ({
    id: u.id,
    propertyId: u.propertyId,
    name: u.name,
    areaM2: u.areaM2,
    participates: u.participates,
    selfUsed: orUndefined(u.selfUsed),
    selfPersons: orUndefined(u.selfPersons),
    // Nur, wenn es einen Wert gibt, wie die übrigen Angaben aus #94: Eine Wohnung aus einer
    // db.json hat das Feld gar nicht.
    ...(u.mea === null ? {} : { mea: u.mea }),
    // Ebenso nur, wenn es Einträge gibt (#117).
    ...(noConnection.has(u.id) ? { noConnection: noConnection.get(u.id) } : {}),
    ...(localRents.has(u.id) ? { localRents: localRents.get(u.id) } : {}),
    ...(vacancyRents.has(u.id) ? { vacancyRents: vacancyRents.get(u.id) } : {}),
    ...(lockKeys.has(u.id) ? { lockKeys: lockKeys.get(u.id) } : {}),
    ...(usageChanges.has(u.id) ? { usageChanges: usageChanges.get(u.id) } : {}),
    // Art der Einheit (#316): nur mit Wert, wie `mea`; ohne Wahl fehlt das Feld, und der Bestand liest sich wie vorher.
    ...(u.kind === null ? {} : { kind: u.kind }),
    ...(kindChanges.has(u.id) ? { kindChanges: kindChanges.get(u.id) } : {}),
    rooms: orUndefined(u.rooms),
    // Nur mit Wert (#573): Die db.json kennt keine Zimmer.
    ...(u.parentUnitId === null ? {} : { parentUnitId: u.parentUnitId }),
    floor: orUndefined(u.floor),
    notes: orUndefined(u.notes),
    // Anschrift des Eingangs (#964): nur mit Wert, die db.json kennt das Feld nicht.
    ...(u.address === null ? {} : { address: u.address }),
    ...(features.has(u.id) ? { features: features.get(u.id)?.sort(compareName) } : {}),
  }))
}

// Stellplatz am Mietverhältnis (#829): ohne Zeile kein Feld, damit ein Mietverhältnis ohne Stellplatz gelesen wird wie
// vorher; die Staffel nur beim eigenen Posten (eine übrig gebliebene Zeile zählt nicht, `monthSoll`).
function parkingOfRow(row: { mode: ParkingMode; label: string | null } | undefined, schedule: Tenancy['parkingRents'], unitId: string | undefined): Pick<Tenancy, 'parking' | 'parkingLabel' | 'parkingRents' | 'parkingUnitId'> {
  if (row === undefined) return {}
  return {
    parking: row.mode,
    ...(row.label !== null ? { parkingLabel: row.label } : {}),
    ...(row.mode === 'separate' && schedule !== undefined ? { parkingRents: schedule } : {}),
    ...(unitId !== undefined ? { parkingUnitId: unitId } : {}),
  }
}

// Ein Mietverhältnis liegt über fünf Tabellen: sich selbst und die drei Staffeln, dazu die
// Jahreskorrektur. Deshalb liest dieser Leser mehr als einen Tisch, und deshalb ist er der
// einzige, bei dem das so ist.
export async function readTenancies(db: Executor): Promise<Tenancy[]> {
  const rows = await db.select().from(tenancies).orderBy(INSERTION_ORDER)
  const personRows = await db.select().from(personHistory).orderBy(INSERTION_ORDER)
  const prepaymentRows = await db.select().from(prepayments).orderBy(INSERTION_ORDER)
  const flatRateRows = await db.select().from(flatRates).orderBy(INSERTION_ORDER)
  const baseRentRows = await db.select().from(baseRents).orderBy(INSERTION_ORDER)
  const overrideRows = await db.select().from(prepaymentOverrides).orderBy(INSERTION_ORDER)

  const persons = groupBy(personRows, (r) => r.tenancyId, (r) => ({ from: r.from, persons: r.persons }))
  const prepaid = groupBy(prepaymentRows, (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  const flat = groupBy(flatRateRows, (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  // Direkt an Dritte gezahlte Kosten (#257), nach Monat; nur mit Einträgen.
  const direct = groupBy(await db.select().from(tenancyDirectCharges).orderBy(asc(tenancyDirectCharges.tenancyId), asc(tenancyDirectCharges.from)), (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  // Stellplatz am Mietverhältnis (#829): Art und Bezeichnung je Mietverhältnis, die Staffel nach Monat; nur mit Zeilen.
  const parkingRows = new Map((await db.select().from(tenancyParking)).map((r) => [r.tenancyId, r]))
  const parkingSchedule = groupBy(await db.select().from(parkingRents).orderBy(asc(parkingRents.tenancyId), asc(parkingRents.from)), (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  const parkingUnits = new Map((await db.select().from(tenancyParkingUnits)).map((r) => [r.tenancyId, r.unitId]))
  // Hauswarttätigkeiten und ihre Vergütung (#830), nur mit Einträgen: Ein Mietverhältnis ohne liest sich wie vorher.
  const caretakerTasks = groupBy(await db.select().from(tenancyCaretakerTasks).orderBy(asc(tenancyCaretakerTasks.tenancyId), asc(tenancyCaretakerTasks.task), asc(tenancyCaretakerTasks.from)), (r) => r.tenancyId, (r) => ({ task: r.task, from: r.from, ...(r.until === null ? {} : { until: r.until }) }))
  // Kleinreparaturklausel (#982), nur mit Zeile: Ein Mietverhältnis ohne liest sich wie vorher.
  const smallRepairClause = new Map((await db.select().from(tenancySmallRepair)).map((r) => [r.tenancyId, {
    perRepairCents: r.perRepairCents,
    ...(r.yearCents === null ? {} : { yearCents: r.yearCents }),
    ...(r.yearPercentTenths === null ? {} : { yearPercentTenths: r.yearPercentTenths }),
    ...(r.yearBasis === null ? {} : { yearBasis: r.yearBasis }),
  }]))
  // Umsatzsteuer (#316): Staffel, Bestätigungen und Frage 10, nur mit Zeilen; ein Mietverhältnis ohne liest sich wie vorher.
  const vatSteps = groupBy(await db.select().from(tenancyVat).orderBy(asc(tenancyVat.tenancyId), asc(tenancyVat.from)), (r) => r.tenancyId, (r): TenancyVatStep => ({
    from: r.from, treatment: r.treatment, onTop: r.onTop, amountsBasis: r.amountsBasis, optedAreaM2: r.optedAreaM2, endReason: r.endReason, consentOn: r.consentOn,
  }))
  const vatConfirmations = groupBy(await db.select().from(tenancyVatConfirmations).orderBy(asc(tenancyVatConfirmations.tenancyId), asc(tenancyVatConfirmations.year)), (r) => r.tenancyId, (r): VatConfirmation => ({
    year: r.year, answer: r.answer, areaM2: r.areaM2, confirmedOn: r.confirmedOn,
  }))
  const prepaymentInvoiced = groupBy(await db.select().from(tenancyPrepaymentInvoiced).orderBy(asc(tenancyPrepaymentInvoiced.tenancyId), asc(tenancyPrepaymentInvoiced.scope), asc(tenancyPrepaymentInvoiced.from)), (r) => r.tenancyId, (r): PrepaymentInvoicedStep => ({
    from: r.from, answer: r.answer, ...(r.scope === 'heating' ? { scope: 'heating' as const } : {}),
  }))
  const caretakerFees = groupBy(await db.select().from(tenancyCaretakerFees).orderBy(asc(tenancyCaretakerFees.tenancyId), asc(tenancyCaretakerFees.from)), (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  // Art und Indexwert der Stufe (#191) nur mit Angabe: Eine Staffel ohne liest sich wie vor den Spalten.
  const rents = groupBy(baseRentRows, (r) => r.tenancyId, (r): RentEntry => ({
    from: r.from,
    monthlyCents: r.monthlyCents,
    ...(r.reason !== null ? { reason: r.reason } : {}),
    ...(r.indexMonth !== null && r.indexTenths !== null && r.indexBase !== null ? { index: { month: r.indexMonth, value: r.indexTenths / 10, base: r.indexBase } } : {}),
  }))
  // Die Jahreskorrektur wird gleich zu einem Objekt (`Object.fromEntries`), deshalb Paare,
  // geschlüsselt nach Zeitraum (#208). Der
  // angeschriebene Rückgabetyp macht daraus ein Paar statt einer Liste, ohne etwas zu behaupten:
  // Er beschreibt, was danebensteht, und der Übersetzer rechnet es nach.
  const overrides = groupBy(overrideRows, (r) => r.tenancyId, (r): [string, number] => [r.period, r.amountCents])
  // Heizstaffel und Heizkorrekturen (Heizung PR 5). Wie die Pauschale nur, wenn es Zeilen gibt: So
  // bleibt ein Mietverhältnis ohne getrennte Heizvorauszahlung genau so, wie es vorher gelesen wurde.
  const heizstaffel = groupBy(await db.select().from(heatingPrepayments).orderBy(INSERTION_ORDER), (r) => r.tenancyId, (r) => ({ from: r.from, monthlyCents: r.monthlyCents }))
  const heizkorrekturen = groupBy(
    await db.select().from(heatingPrepaymentOverrides).orderBy(INSERTION_ORDER),
    (r) => r.tenancyId,
    (r) => ({ plantId: r.plantId, period: r.period, cents: r.cents, provisional: r.provisional, fromMonth: r.fromMonth, toMonth: r.toMonth }),
  )

  return rows.map((t) => ({
    id: t.id,
    unitId: t.unitId,
    tenantName: t.tenantName,
    // Mieternummer (#902); nur mit Wert, die db.json kennt das Feld nicht.
    ...(t.tenantNumber === null ? {} : { tenantNumber: t.tenantNumber }),
    // Zahlungsweg (#945); nur bei Lastschrift, ohne Angabe gilt Überweisung.
    ...(t.paymentMethod === 'lastschrift' ? { paymentMethod: 'lastschrift' as const } : {}),
    persons: personsOf(persons.get(t.id) ?? [], t.persons),
    personHistory: persons.get(t.id) ?? [],
    start: t.start,
    end: t.end,
    prepayments: prepaid.get(t.id) ?? [],
    // Nur mit Einträgen, wie die übrigen Angaben aus #93: Die db.json kennt das Feld nicht.
    ...(flat.has(t.id) ? { flatRates: flat.get(t.id) } : {}),
    ...(direct.has(t.id) ? { directCharges: direct.get(t.id) } : {}),
    ...parkingOfRow(parkingRows.get(t.id), parkingSchedule.get(t.id), parkingUnits.get(t.id)),
    ...(caretakerTasks.has(t.id) ? { caretakerTasks: caretakerTasks.get(t.id) } : {}),
    ...(caretakerFees.has(t.id) ? { caretakerFees: caretakerFees.get(t.id) } : {}),
    ...(smallRepairClause.has(t.id) ? { smallRepair: smallRepairClause.get(t.id) } : {}),
    ...(heizstaffel.has(t.id) ? { heatingPrepayments: heizstaffel.get(t.id) ?? [] } : {}),
    ...(heizkorrekturen.has(t.id) ? { heatingPrepaymentOverrides: heizkorrekturen.get(t.id) ?? [] } : {}),
    prepaymentOverrides: Object.fromEntries(overrides.get(t.id) ?? []),
    baseRents: rents.get(t.id) ?? [],
    email: orUndefined(t.email),
    phone: orUndefined(t.phone),
    correspondenceAddress: orUndefined(t.correspondenceAddress),
    // Nur mit Wert (#415, Teil 2): Die db.json kennt das Feld nicht.
    ...(t.letterSalutation === null ? {} : { letterSalutation: t.letterSalutation }),
    iban: orUndefined(t.iban),
    contractDate: orUndefined(t.contractDate),
    // Tag der Rückgabe (#1071); nur mit Wert, die db.json kennt das Feld nicht. Einen krummen liest readableDays.ts.
    ...(t.returnedOn === null || t.returnedOn === '' ? {} : { returnedOn: t.returnedOn }),
    // Mitteilung nach § 5d Abs. 4 CO2KostAufG (Heizung PR 18); nur mit Wert, die db.json kennt das Feld nicht.
    ...(t.halfSplitNoticeOn === null ? {} : { halfSplitNoticeOn: t.halfSplitNoticeOn }),
    // An Angehörige vermietet (#96 PR 2); nur „ja“, die db.json kennt das Feld nicht.
    ...(t.relative === true ? { relative: true } : {}),
    // Fälligkeit der Miete (#334); nur mit Wert, die db.json kennt die Felder nicht, und fehlend heißt gesetzlich.
    ...(t.rentDue === null ? {} : { rentDue: t.rentDue }),
    ...(t.rentDueDay === null ? {} : { rentDueDay: t.rentDueDay }),
    ...(t.firstRentAtStart === true ? { firstRentAtStart: true } : {}),
    depositCents: orUndefined(t.depositCents),
    depositStatus: orUndefined(t.depositStatus),
    // Nur mit Angabe (#228): Ein Mietverhältnis ohne liest sich wie vor der Spalte.
    ...(t.depositForm !== null ? { depositForm: t.depositForm } : {}),
    ...(t.depositHoldCents !== null ? { depositHoldCents: t.depositHoldCents } : {}),
    ...(t.depositHoldNote !== null ? { depositHoldNote: t.depositHoldNote } : {}),
    // Nur mit Wert, wie die Angaben aus #94: Ein Mietverhältnis aus einer db.json hat sie nicht.
    ...(t.costModel === null ? {} : { costModel: t.costModel }),
    ...(t.heatingModel === null ? {} : { heatingModel: t.heatingModel }),
    ...(t.selfSupplyKind === null ? {} : { selfSupplyKind: t.selfSupplyKind }),
    // Mieterhöhung (#191): nur mit Angabe, fehlend heißt nicht beantwortet.
    ...(t.rentKind !== null ? { rentKind: t.rentKind } : {}),
    ...(t.rentIncreaseExcluded !== null ? { rentIncreaseExcluded: t.rentIncreaseExcluded } : {}),
    // Umsatzsteuer (#316): nur mit Angabe.
    ...(vatSteps.has(t.id) ? { vat: vatSteps.get(t.id) } : {}),
    ...(vatConfirmations.has(t.id) ? { vatConfirmations: vatConfirmations.get(t.id) } : {}),
    ...(prepaymentInvoiced.has(t.id) ? { prepaymentInvoiced: prepaymentInvoiced.get(t.id) } : {}),
    ...(t.code !== null ? { code: t.code } : {}),
    notes: orUndefined(t.notes),
  }))
}

// Das Ziel eines Zwischenzählers aus seiner Zeile; eine Gruppe mit unlesbarer Liste (kann es wegen der Bedingung nur durch
// Handarbeit geben) hat keine Wohnungen.
function subTarget(r: { targetKind: 'landlord' | 'selfUse' | 'excluded' | 'group'; targetKey: 'area' | 'persons' | 'units' | 'direct' | null; targetUnitIds: string | null }): MeterRestTarget {
  if (r.targetKind !== 'group') return r.targetKind
  let ids: unknown = []
  try { ids = JSON.parse(r.targetUnitIds ?? '[]') } catch { /* keine Wohnungen */ }
  return { key: r.targetKey ?? 'area', unitIds: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [] }
}

function meterRestOf(
  row: { referenceMeterId: string | null; key: MeterRest['key']; unitIdsAll: boolean; behindAll: boolean } | undefined,
  unitIds: string[] | undefined,
  behind: string[] | undefined,
  subs: { meterId: string; target: MeterRestTarget }[] | undefined,
): MeterRest | undefined {
  if (!row) return undefined
  return {
    referenceMeterId: row.referenceMeterId,
    behindMeterIds: row.behindAll ? null : behind ?? [],
    key: row.key,
    unitIds: row.unitIdsAll ? null : unitIds ?? [],
    subMeters: subs ?? [],
  }
}

export async function readCostItems(db: Executor): Promise<CostItem[]> {
  const rows = await db.select().from(costItems).orderBy(INSERTION_ORDER)
  const shareRows = await db.select().from(costItemShares).orderBy(INSERTION_ORDER)
  const shares = groupBy(shareRows, (r) => r.costItemId, (r): [string, number] => [r.unitId, r.percent])
  const participantRows = await db.select().from(costItemParticipants).orderBy(INSERTION_ORDER)
  const participants = groupBy(participantRows, (r) => r.costItemId, (r) => r.unitId)
  const amountRows = await db.select().from(costItemAmounts).orderBy(INSERTION_ORDER)
  const amounts = groupBy(amountRows, (r) => r.costItemId, (r): [string, number] => [r.tenancyId, r.amountCents])
  const amountsVat = groupBy(amountRows.filter((r) => r.vatCents !== null), (r) => r.costItemId, (r): [string, number] => [r.tenancyId, r.vatCents ?? 0])
  const selfAmountRows = await db.select().from(costItemSelfAmounts).orderBy(INSERTION_ORDER)
  const selfAmounts = groupBy(selfAmountRows, (r) => r.costItemId, (r): [string, number] => [r.unitId, r.amountCents])
  const contractRows = await db.select().from(costItemContract).orderBy(INSERTION_ORDER)
  const contract = groupBy(contractRows, (r) => r.costItemId, (r): [string, boolean] => [r.tenancyId, r.inContract])
  // #830: vom Mieter als Hauswart erledigt, eine Zeile je markierter Position
  const byCaretaker = new Set((await db.select().from(costItemCaretaker)).map((r) => r.costItemId))
  // #982: dem Mieter als Kleinreparatur zugeordnet, eine Zeile je Position
  const smallRepairOf = new Map((await db.select().from(costItemSmallRepair)).map((r) => [r.costItemId, {
    tenancyId: r.tenancyId, repairedOn: r.repairedOn,
  }]))
  // #801: Art der Geräte und vereinbarte Mietverhältnisse des Schlüssels nach Geräten. Eine unbekannte Art (spätere
  // Fassung) fehlt, dann verteilt die Position nicht (`devices.none`).
  const deviceOf = new Map((await db.select().from(costItemDevice)).map((r) => [r.costItemId, r.deviceKind]))
  const keyAgreed = groupBy(await db.select().from(costItemKeyAgreed).orderBy(INSERTION_ORDER), (r) => r.costItemId, (r) => r.tenancyId)
  // #1015: Vorwegabzug für Gewerbe, eine Zeile je Position mit Angabe.
  const commercialOf = new Map((await db.select().from(costItemCommercialShare)).map((r) => [r.costItemId, r]))
  // Bezugszähler und Rest (#98): eine Zeile je Position, dazu die drei Listen.
  const restRows = new Map((await db.select().from(costItemMeterRest).orderBy(INSERTION_ORDER)).map((r) => [r.costItemId, r]))
  const restUnits = groupBy(await db.select().from(costItemMeterRestUnits).orderBy(INSERTION_ORDER), (r) => r.costItemId, (r) => r.unitId)
  const restBehind = groupBy(await db.select().from(costItemMeterRestBehind).orderBy(INSERTION_ORDER), (r) => r.costItemId, (r) => r.meterId)
  const restSubs = groupBy(await db.select().from(costItemMeterRestSubs).orderBy(INSERTION_ORDER), (r) => r.costItemId, (r) => ({ meterId: r.meterId, target: subTarget(r) }))
  return rows.map((c) => {
    const own = shares.get(c.id)
    const teilnehmer = participants.get(c.id)
    const betraege = amounts.get(c.id)
    const eigen = selfAmounts.get(c.id)
    const vertrag = contract.get(c.id)
    return {
      id: c.id,
      propertyId: c.propertyId,
      period: c.period,
      category: c.category,
      description: c.description,
      vendor: orUndefined(c.vendor),
      amountCents: c.amountCents,
      key: c.key,
      directUnitId: c.directUnitId,
      meterType: c.meterType,
      // Das Feld nur, wenn es Anteile gibt: Eine Position ohne vereinbarte Anteile hat es
      // auch in der Datei nicht.
      ...(own ? { customShares: Object.fromEntries(own) } : {}),
      // Dieselbe Haltung bei den Angaben aus #94: nur, wenn es sie gibt.
      ...(c.participantsLimited ? { participantUnitIds: teilnehmer ?? [] } : {}),
      ...(betraege ? { tenancyAmounts: Object.fromEntries(betraege) } : {}),
      ...(amountsVat.get(c.id) ? { tenancyAmountsVat: Object.fromEntries(amountsVat.get(c.id) ?? []) } : {}),
      ...(eigen ? { selfAmounts: Object.fromEntries(eigen) } : {}),
      // Die Umlagevereinbarung (#258): beide Listen, sobald es eine Zeile gibt; ohne Zeilen fehlen beide.
      ...(vertrag
        ? { notAgreedTenancyIds: vertrag.filter(([, im]) => !im).map(([id]) => id), namedTenancyIds: vertrag.filter(([, im]) => im).map(([id]) => id) }
        : {}),
      ...(byCaretaker.has(c.id) ? { doneByCaretaker: true as const } : {}),
      ...(smallRepairOf.has(c.id) ? { smallRepair: smallRepairOf.get(c.id) } : {}),
      ...(c.key === 'devices' ? deviceKeyPart(deviceOf.get(c.id), keyAgreed.get(c.id)) : {}),
      // Nur mit Zeile: Eine Position ohne Vorwegabzug liest sich wie vorher (#1015).
      ...commercialSharePart(commercialOf.get(c.id)),
      // Nur mit Zeile: Eine Position ohne Angabe liest sich wie vorher.
      ...(c.roomSplit === null ? {} : { roomSplit: c.roomSplit }),
      ...(restRows.has(c.id) ? { meterRest: meterRestOf(restRows.get(c.id), restUnits.get(c.id), restBehind.get(c.id), restSubs.get(c.id)) } : {}),
      ...(c.externalMeasure !== null && c.externalTotal !== null && c.externalTotalCents !== null
        ? { externalBasis: { measure: c.externalMeasure, total: c.externalTotal, totalCents: c.externalTotalCents } }
        : {}),
      labor35aCents: orUndefined(c.labor35aCents),
      ...((kind) => (kind === undefined ? {} : { labor35aKind: kind }))(readLabor35aKind(c.labor35aKind)),
      invoiceFile: orUndefined(c.invoiceFile),
      // Leistungszeitraum, Jahr der Zahlung, Brennstoffmerkmal (#208): der Schlüssel nur, wenn es
      // den Wert gibt, wie bei den Angaben aus #94. Ein Bestand ohne sie liest sich Schlüssel für
      // Schlüssel wie vorher (die Rundreise in db-stock.test.ts vergleicht streng).
      ...(c.serviceFrom !== null ? { serviceFrom: c.serviceFrom } : {}),
      ...(c.serviceTo !== null ? { serviceTo: c.serviceTo } : {}),
      ...(c.taxYear !== null ? { taxYear: c.taxYear } : {}),
      ...(c.paidOn !== null ? { paidOn: c.paidOn } : {}),
      // Die Verteilung nach § 82b EStDV (#262), nur wenn gewählt; ein Wert außerhalb 2 bis 5 kann es wegen der Bedingung
      // nicht geben, `isSpreadYears` sagt das dem Übersetzer.
      ...(isSpreadYears(c.spreadYears) ? { spreadYears: c.spreadYears } : {}),
      ...(c.heatingPart !== null ? { heatingPart: c.heatingPart } : {}),
      // Das Ziel bei Heizkosten (Heizung PR 10), ebenso nur, wenn es gesetzt ist.
      ...(c.heatingTarget !== null ? { heatingTarget: c.heatingTarget } : {}),
      // Die Heizanlage (Heizung PR 4), ebenso nur, wenn es sie gibt.
      ...(c.heatingPlantId !== null ? { heatingPlantId: c.heatingPlantId } : {}),
      // Die Lieferung (Heizung PR 7), ebenso nur, wenn es sie gibt.
      ...(c.fuelDeliveryId !== null ? { fuelDeliveryId: c.fuelDeliveryId } : {}),
      // Betriebsstrom (Heizung PR 15): ebenso nur, wenn es die Angabe gibt.
      ...(c.operatingPower !== null ? { operatingPower: c.operatingPower } : {}),
      ...(c.operatingPowerItemId !== null ? { operatingPowerItemId: c.operatingPowerItemId } : {}),
      ...(c.operatingPowerBasis !== null ? { operatingPowerBasis: c.operatingPowerBasis } : {}),
      ...(c.operatingPowerGeneralId !== null ? { operatingPowerGeneralId: c.operatingPowerGeneralId } : {}),
      ...(c.operatingPowerReported !== null ? { operatingPowerReported: c.operatingPowerReported } : {}),
      // Sammelbetrag des Messdienstes (#704), nur mit der Angabe.
      ...(c.includesWater === true ? { includesWater: true } : {}),
      // Umsatzsteuer (#316): nur mit Angabe, damit eine Position ohne sich liest wie vorher.
      ...(c.inputVatCents !== null ? { inputVatCents: c.inputVatCents } : {}),
      ...inputVatByRateOf(c.inputVatByRate),
      ...(c.invoiceDate !== null ? { invoiceDate: c.invoiceDate } : {}),
      // Die Notiz (#703), ebenso nur, wenn es eine gibt.
      ...(c.note !== null ? { note: c.note } : {}),
      // Die aufgeteilte Rechnung (#455), ebenso nur, wenn es sie gibt.
      ...(c.sourceId !== null ? { sourceId: c.sourceId } : {}),
    }
  })
}

export async function readMeters(db: Executor): Promise<Meter[]> {
  const rows = await db.select().from(meters).orderBy(INSERTION_ORDER)
  return rows.map((m) => ({
    id: m.id,
    propertyId: m.propertyId,
    name: m.name,
    unitId: m.unitId,
    type: m.type,
    meterNumber: orUndefined(m.meterNumber),
    unit: m.unit,
    // Heizanlage, Fernablesbarkeit und Einbau (Heizung PR 4): der Schlüssel nur, wenn es den Wert
    // gibt, wie bei den Kostenpositionen.
    ...(m.heatingPlantId !== null ? { heatingPlantId: m.heatingPlantId } : {}),
    ...(m.heatingRole !== null ? { heatingRole: m.heatingRole } : {}),
    ...(m.remoteReadable !== null ? { remoteReadable: m.remoteReadable } : {}),
    ...(m.installedOn !== null ? { installedOn: m.installedOn } : {}),
    // Skala und Bewertungsfaktor eines Heizkostenverteilers (Heizung PR 12).
    ...(m.hcaScale !== null ? { hcaScale: m.hcaScale } : {}),
    ...(m.ratingFactor !== null ? { ratingFactor: m.ratingFactor } : {}),
    // Eichjahr (Heizung PR 21).
    ...(m.calibratedUntil !== null ? { calibratedUntil: m.calibratedUntil } : {}),
    // Was ein Zähler ohne Wohnung misst (#98): nur `common` ist gespeichert.
    ...(m.scope !== null ? { scope: m.scope } : {}),
    ...(m.marketLocation !== null ? { marketLocation: m.marketLocation } : {}),
    ...(m.twoTariffs === true ? { twoTariffs: true as const } : {}),
  }))
}

// Die Heizanlagen (Heizung PR 4). Die Liste der Wohnungen gibt es nur, wenn die Anlage eine hat
// (`units_limited`); sonst versorgt sie alle Wohnungen ihres Objekts.
export async function readHeatingPlants(db: Executor): Promise<HeatingPlant[]> {
  const rows = await db.select().from(heatingPlants).orderBy(INSERTION_ORDER)
  const zeilen = await db.select().from(heatingPlantUnits).orderBy(INSERTION_ORDER)
  const byPlant = groupBy(zeilen, (z) => z.plantId, (z) => ({ unitId: z.unitId, heatedAreaM2: z.heatedAreaM2, ...(z.volumeM3 !== null ? { volumeM3: z.volumeM3 } : {}) }))
  // Wechsel und Spannen nach Weg d (Heizung PR 5), aufsteigend.
  const wechsel = groupBy(await db.select().from(heatingPeriodChanges).orderBy(heatingPeriodChanges.fromMonth), (w) => w.plantId, (w) => w.fromMonth)
  const spannen = groupBy(await db.select().from(heatingSeparateSpans).orderBy(heatingSeparateSpans.from), (s) => s.plantId, (s) => ({ from: s.from, until: s.until }))
  // Zeiträume der eigenen Heizkostenabrechnung (Durchsicht von #239), aufsteigend.
  const eigene = groupBy(await db.select().from(heatingSelfSpans).orderBy(heatingSelfSpans.from), (s) => s.plantId, (s) => ({ from: s.from, until: s.until, ...(s.capture !== null ? { capture: s.capture } : {}), ...(s.hotWater !== null ? { hotWater: s.hotWater } : {}) }))
  return rows.map((p) => ({
    id: p.id,
    propertyId: p.propertyId,
    name: p.name,
    energy: p.energy,
    supply: p.supply,
    method: p.method,
    separateSettlement: p.separateSettlement,
    devicesRemote: p.devicesRemote,
    devicesInstalledAfter2021: p.devicesInstalledAfter2021,
    newDevicesInstall: p.newDevicesInstall,
    source: p.source,
    captureInstalledOn: p.captureInstalledOn,
    capturedOnOct2024: p.capturedOnOct2024,
    warmRentAverageCents: p.warmRentAverageCents,
    changeSplit: p.changeSplit,
    nonResidential: p.nonResidential,
    restriction: p.restriction,
    districtEtsNew: p.districtEtsNew,
    secondPrepaymentCoversWater: p.secondPrepaymentCoversWater,
    periodStartMonth: p.periodStartMonth,
    periodChanges: wechsel.get(p.id) ?? [],
    separateSpans: spannen.get(p.id) ?? [],
    units: p.unitsLimited ? (byPlant.get(p.id) ?? []) : null,
    // #322: ohne Liste die Werte für die Grundkosten der Heizung (Zeilen ohne Bedeutung für die Versorgung).
    ...(!p.unitsLimited && (byPlant.get(p.id) ?? []).length > 0 ? { basisValues: byPlant.get(p.id) ?? [] } : {}),
    endsOn: p.endsOn,
    replacesPlantId: p.replacesPlantId,
    buildingWith: p.buildingWith,
    takesOverStock: p.takesOverStock,
    // Eigene Heizkostenabrechnung (Heizung PR 10).
    hotWater: p.hotWater,
    capture: p.capture,
    areaBasisHeat: p.areaBasisHeat,
    heatPumpInstalledOn: p.heatPumpInstalledOn,
    heatGeneration: p.heatGeneration,
    heatPumpMajority: p.heatPumpMajority,
    operatingPowerHandling: p.operatingPowerHandling,
    // Wärmelieferung (Heizung PR 16).
    contracting: p.contracting,
    heatDeliverySince: p.heatDeliverySince,
    previousSupply: p.previousSupply,
    switchAnnouncedOn: p.switchAnnouncedOn,
    // §§ 5a, 5b, 5d CO2KostAufG (Heizung PR 18).
    gmodg43InstalledOn: p.gmodg43InstalledOn,
    emergencyInstall: p.emergencyInstall,
    emergencyPriorDuty: p.emergencyPriorDuty,
    newBuildingFirstUse: p.newBuildingFirstUse,
    buildingApplicationBefore20260513: p.buildingApplicationBefore20260513,
    selfSpans: eigene.get(p.id) ?? [],
  }))
}

// Die Werte der Ablesedienste (Heizung PR 12), mit Anlage und Heizperiode aus `heating_periods`, in der
// Reihenfolge, in der sie angelegt wurden.
export async function readHeatingServiceValues(db: Executor): Promise<HeatingServiceValue[]> {
  const rows = await db
    .select({ v: heatingServiceValues, plantId: heatingPeriods.plantId, period: heatingPeriods.period })
    .from(heatingServiceValues)
    .innerJoin(heatingPeriods, eq(heatingServiceValues.heatingPeriodId, heatingPeriods.id))
    .orderBy(sql`"heating_service_values".rowid`)
  return rows.map(({ v, plantId, period }) => ({
    plantId, period: periodKey(String(period)), unitId: v.unitId, from: v.from, to: v.to, heatValue: v.heatValue, waterValue: v.waterValue, heatUnit: v.heatUnit,
  }))
}

// Schätzungen nach § 9a (Heizung PR 13), mit Anlage und Heizperiode aus der Zeile der Heizperiode.
export async function readHeatingEstimates(db: Executor): Promise<HeatingEstimate[]> {
  const rows = await db
    .select({ e: heatingEstimates, plantId: heatingPeriods.plantId, period: heatingPeriods.period })
    .from(heatingEstimates)
    .innerJoin(heatingPeriods, eq(heatingEstimates.heatingPeriodId, heatingPeriods.id))
    .orderBy(heatingPeriods.plantId, heatingPeriods.period, heatingEstimates.unitId, heatingEstimates.part)
  return rows.map(({ e, plantId, period }) => ({
    plantId, period: periodKey(String(period)), unitId: e.unitId, part: e.part, value: e.value, method: e.method, reason: e.reason, confirmed: e.confirmed,
    cause: e.cause, capture: e.capture, valueUnit: e.valueUnit,
  }))
}

// Die CO₂-Angaben je Heizperiode (Heizung PR 6), mit Anlage und Heizperiode aus `heating_periods`
// und den Beträgen „vom Vermieter übernommen“ je Mietverhältnis.
export async function readCo2Statements(db: Executor): Promise<Co2Statement[]> {
  const rows = await db
    .select({ statement: co2Statements, plantId: heatingPeriods.plantId, period: heatingPeriods.period })
    .from(co2Statements)
    .innerJoin(heatingPeriods, eq(co2Statements.heatingPeriodId, heatingPeriods.id))
    .orderBy(sql`"co2_statements".rowid`)
  const reliefs = await db.select().from(co2TenantReliefs).orderBy(INSERTION_ORDER)
  const byStatement = groupBy(reliefs, (r) => r.statementId, (r) => ({ tenancyId: r.tenancyId, cents: r.cents }))
  return rows.map(({ statement, plantId, period }) => ({
    ...statement,
    plantId,
    period: periodKey(String(period)),
    reliefs: byStatement.get(statement.heatingPeriodId) ?? [],
  }))
}

// Die CO₂-Erstattungen an Mieter, die selbst heizen (Heizung PR 19), in der Reihenfolge der Anlage.
export async function readCo2Refunds(db: Executor): Promise<Co2Refund[]> {
  const rows = await db.select().from(co2Refunds).orderBy(INSERTION_ORDER)
  return rows.map((r) => ({
    id: r.id, tenancyId: r.tenancyId, supplierBilledAt: r.supplierBilledAt, claimedAt: r.claimedAt, amountCents: r.amountCents,
    settlePeriod: r.settlePeriod === null ? null : periodKey(String(r.settlePeriod)), paidOutOn: r.paidOutOn, billedFrom: r.billedFrom, billedTo: r.billedTo,
    emissionsKg: r.emissionsKg, co2CostCents: r.co2CostCents, areaM2: r.areaM2,
    ownAppliances: r.ownAppliances, commercialUse: r.commercialUse, commercialMetered: r.commercialMetered, nonResidential: r.nonResidential,
    restriction: r.restriction, halfSplitFrom: r.halfSplitFrom, gridFeeCents: r.gridFeeCents, bioCostCents: r.bioCostCents,
  }))
}

// Die Zeilen der Heizperioden (PR 4), für die Angaben zum Warmwasser im Schnappschuss.
export async function readHeatingPeriodRows(db: Executor): Promise<HeatingPeriodData[]> {
  return await db.select().from(heatingPeriods).orderBy(INSERTION_ORDER)
}

// Die Antworten zu fehlenden Zwischenablesungen (Heizung PR 10, Abweichung 8), nach Wohnung und Datum.
export async function readInterimGaps(db: Executor): Promise<InterimGap[]> {
  const rows = await db.select().from(interimReadingGaps).orderBy(interimReadingGaps.unitId, interimReadingGaps.date)
  return rows.map((r) => ({ unitId: r.unitId, date: r.date, status: r.status, reason: r.reason }))
}

// Die Brennstofflieferungen samt Teilmengen (Heizung PR 7), die Teilmengen nach Beginn.
export async function readFuelDeliveries(db: Executor): Promise<FuelDelivery[]> {
  const rows = await db.select().from(fuelDeliveries).orderBy(INSERTION_ORDER)
  const parts = await db.select().from(fuelDeliveryParts).orderBy(fuelDeliveryParts.deliveryId, fuelDeliveryParts.from)
  const byDelivery = groupBy(parts, (p) => p.deliveryId, (p) => ({
    from: p.from, to: p.to, energyKwh: p.energyKwh, amountCents: p.amountCents, fixedCents: p.fixedCents, emissionsKg: p.emissionsKg, co2CostCents: p.co2CostCents,
  }))
  return rows.map((d) => ({ ...d, parts: byDelivery.get(d.id) ?? [] }))
}

// Was abgeschlossene Heizperioden je Lieferung eingefroren haben (Heizung PR 7, G-A4), mit Anlage und
// Heizperiode aus `heating_periods`.
export async function readFuelCarryFrozen(db: Executor): Promise<FrozenFuelCarry[]> {
  const rows = await db
    .select({ f: fuelCarryFrozen, plantId: heatingPeriods.plantId, period: heatingPeriods.period })
    .from(fuelCarryFrozen)
    .innerJoin(heatingPeriods, eq(fuelCarryFrozen.heatingPeriodId, heatingPeriods.id))
    .orderBy(sql`"fuel_carry_frozen".rowid`)
  return rows.map(({ f, plantId, period }) => ({
    deliveryId: f.deliveryId, plantId, period: periodKey(String(period)), cents: f.cents, emissionsKg: f.emissionsKg, co2Cents: f.co2Cents,
  }))
}

// Die Gradtagzahlen der Orte (Heizung PR 7), je Objekt nach Monat.
export async function readDegreeDayValues(db: Executor): Promise<(DegreeDayValue & { propertyId: string })[]> {
  return await db.select().from(degreeDayValues).orderBy(degreeDayValues.propertyId, degreeDayValues.month)
}

export async function readReadings(db: Executor): Promise<Reading[]> {
  return (await db.select().from(readings).orderBy(INSERTION_ORDER)).map(readingOf)
}

// Die Ablesungen mit ihrer rowid, auf Wunsch nur die genannten Zeilen (#1079, Nachlesen im Bestand).
async function readReadingRows(db: Executor, rowids: readonly number[] | null): Promise<Rowed<Reading>[]> {
  const fields = { ...getTableColumns(readings), rowid: ROWID }
  const rows = await plainRows<typeof readings.$inferSelect & { rowid: number }>(db, db.select(fields).from(readings).where(rowids === null ? undefined : inArray(ROWID, [...rowids])).orderBy(INSERTION_ORDER), fields)
  return rows.map((r) => ({ rowid: r.rowid, value: readingOf(r) }))
}

function readingOf(r: typeof readings.$inferSelect): Reading {
  return ({
    id: r.id,
    meterId: r.meterId,
    date: r.date,
    value: r.value,
    replacement: orUndefined(r.replacement),
    oldEndValue: orUndefined(r.oldEndValue),
    ...(r.lowValue !== null ? { lowValue: r.lowValue } : {}),
    ...(r.oldEndLowValue !== null ? { oldEndLowValue: r.oldEndLowValue } : {}),
    note: orUndefined(r.note),
    // Grenze einer Ablesung aus dem Mieterwechsel (Heizung PR 10), nur wenn gesetzt.
    ...(r.interimFor !== null ? { interimFor: r.interimFor } : {}),
    // Geschätzte Ablesung (#98), nur wenn gesetzt.
    ...(r.estimated === true ? { estimated: true, ...(r.estimateReason !== null ? { estimateReason: r.estimateReason } : {}) } : {}),
  })
}

// Die Kautionsbuchungen (#228) in Einfügereihenfolge: Am selben Tag entscheidet sie, was zuerst geschah
// (depositProblem in shared/deposit.ts).
export async function readDepositPaymentIds(db: Executor): Promise<string[]> {
  return (await db.select({ id: depositEntries.paymentId }).from(depositEntries)).flatMap((r) => (r.id ? [r.id] : []))
}

export async function readDepositEntries(db: Executor): Promise<DepositEntry[]> {
  const rows = await db.select().from(depositEntries).orderBy(INSERTION_ORDER)
  // #900, #1119: die Forderung einer Verrechnung steht an ihrer gebundenen Zahlung (auch beim Zweck Mietrückstand).
  const claimOf = rows.some((d) => d.paymentId !== null && d.purpose !== 'settlement')
    ? new Map((await db.select({ id: payments.id, designatedClaim: payments.designatedClaim }).from(payments).where(eq(payments.kind, 'tenantClaim'))).map((p) => [p.id, p.designatedClaim]))
    : new Map<string, string | null>()
  return rows.map((d) => ({
    id: d.id,
    tenancyId: d.tenancyId,
    date: d.date,
    kind: d.kind,
    amountCents: d.amountCents,
    ...(d.purpose !== null ? { purpose: d.purpose } : {}),
    ...(d.paymentId !== null ? { paymentId: d.paymentId } : {}),
    ...(d.paymentId !== null && claimOf.get(d.paymentId) ? { designatedClaim: claimOf.get(d.paymentId) ?? '' } : {}),
    ...(d.note !== null ? { note: d.note } : {}),
  }))
}

// Alle Zahlungen, jeder Art (Repository, Liste im Mietkonto).
export async function readPayments(db: Executor): Promise<Payment[]> {
  return paymentsOf(await db.select().from(payments).orderBy(INSERTION_ORDER))
}

// Der Bestand trennt die Zahlungen (#1035, #900): `payments` sind Miete und Abrechnung, die Tilgung, Mietkonto,
// Abrechnung, Kontoauszug und Steuer lesen; die Zahlungen auf sonstige Forderungen stehen in `claimPayments` und erreichen
// keine dieser Rechnungen (Entwurf 2.1). Die Reihenfolge ist in beiden die der Einfügung.
async function readStockPayments(db: Executor): Promise<Payment[]> {
  return paymentsOf(await db.select().from(payments).where(ne(payments.kind, 'tenantClaim')).orderBy(INSERTION_ORDER))
}
async function readClaimPayments(db: Executor): Promise<Payment[]> {
  return paymentsOf(await db.select().from(payments).where(eq(payments.kind, 'tenantClaim')).orderBy(INSERTION_ORDER))
}

// Dieselben mit ihrer rowid, auf Wunsch nur die genannten Zeilen (#1079).
async function readPaymentRows(db: Executor, kind: SQL, rowids: readonly number[] | null): Promise<Rowed<Payment>[]> {
  const fields = { ...getTableColumns(payments), rowid: ROWID }
  const rows = await plainRows<typeof payments.$inferSelect & { rowid: number }>(db, db.select(fields).from(payments)
    .where(rowids === null ? kind : and(kind, inArray(ROWID, [...rowids]))).orderBy(INSERTION_ORDER), fields)
  const values = paymentsOf(rows)
  return rows.map((r, i) => ({ rowid: r.rowid, value: values[i] as Payment }))
}

function paymentsOf(rows: (typeof payments.$inferSelect)[]): Payment[] {
  return rows.map((p) => ({
    id: p.id,
    tenancyId: p.tenancyId,
    date: p.date,
    amountCents: p.amountCents,
    note: orUndefined(p.note),
    kind: p.kind,
    // Der Monat laut Verwendungszweck (#281), nur wenn gesetzt.
    ...(p.designatedMonth !== null ? { designatedMonth: p.designatedMonth } : {}),
    // Die bestimmte Abrechnung (#763), nur wenn gesetzt.
    ...(p.designatedSettlement !== null ? { designatedSettlement: p.designatedSettlement } : {}),
    // Der bestimmte Bestandteil einer Aufrechnung im Anschreiben (#1013), nur wenn gesetzt.
    ...(p.designatedComponent === 'baseRent' ? { designatedComponent: 'baseRent' as const } : {}),
    // Die bestimmte Forderung (#1035, #900), nur wenn gesetzt.
    ...(p.designatedClaim !== null ? { designatedClaim: p.designatedClaim } : {}),
  }))
}

export async function readClosedSettlements(db: Executor): Promise<StoredClosedSettlement[]> {
  const rows = await db.select({ ...getTableColumns(closedSettlements), settlement: SETTLEMENT_TEXT(closedSettlements.settlement) }).from(closedSettlements).orderBy(INSERTION_ORDER)
  // Derselbe Auszug wie auf dem Weg über die Datei (snapshot.ts). Zwei Leser desselben
  // Archivstücks, die sich bei krummem Inhalt uneinig sind, wären genau die Sorte Unterschied,
  // die beim Umstieg als „Abrechnung weicht ab“ auffällt und die dann niemand erklären kann.
  const dispatches = await dispatchesByClosing(db, 'closed')
  return rows.map((c) => withFrozenStand({ id: c.id, propertyId: c.propertyId, period: c.period, closedAt: c.closedAt, sentAt: c.sentAt, ...dispatchesIn(dispatches, c.id) }, c.settlement))
}

// Die abgeschlossenen Heizkostenabrechnungen nach Weg d (Heizung PR 5), mit demselben Auszug aus dem
// Archivstück wie bei den Abrechnungen des Objekts.
export type StoredClosedHeatingSettlement = Omit<StoredClosedSettlement, 'propertyId'> & { plantId: string }

export async function readClosedHeatingSettlements(db: Executor): Promise<StoredClosedHeatingSettlement[]> {
  const rows = await db.select({ ...getTableColumns(closedHeatingSettlements), settlement: SETTLEMENT_TEXT(closedHeatingSettlements.settlement) }).from(closedHeatingSettlements).orderBy(INSERTION_ORDER)
  const dispatches = await dispatchesByClosing(db, 'heatingClosed')
  return rows.map((c) => withFrozenStand({ id: c.id, plantId: c.plantId, period: c.period, closedAt: c.closedAt, sentAt: c.sentAt, ...dispatchesIn(dispatches, c.id) }, c.settlement))
}

// Frühere Abschlüsse beider Arten: nur Tage und die Mieter mit Abrechnung (#1336), der Stand selbst bleibt nicht im Bestand.
export async function readEarlierClosings(db: Executor): Promise<EarlierClosing[]> {
  const [own, heating] = [await db.select().from(closedSettlementHistory).orderBy(INSERTION_ORDER), await db.select().from(closedHeatingSettlementHistory).orderBy(INSERTION_ORDER)]
  const [ofOwn, ofHeating] = [await dispatchesByClosing(db, 'history'), await dispatchesByClosing(db, 'heatingHistory')]
  const entry = (owner: string, c: (typeof own)[number] | (typeof heating)[number], dispatches: typeof ofOwn): EarlierClosing =>
    ({ owner, period: c.period, closedAt: c.closedAt, sentAt: c.sentAt, ...dispatchesIn(dispatches, c.id), tenancyIds: settledTenantsIn(c.settlement).map((t) => t.tenancyId) })
  return [...own.map((c) => entry(`objekt:${c.propertyId}`, c, ofOwn)), ...heating.map((c) => entry(`anlage:${c.plantId}`, c, ofHeating))]
}

// Der eingefrorene Stand als Text, wie er in der Spalte steht (#1084): Drizzle entpackte ihn sonst beim Lesen.
const SETTLEMENT_TEXT = (column: SQLiteColumn) => sql<string>`${column}`

// Ein Abschluss mit seinem Stand und dem Auszug daraus (`frozenSettlementOf`), **entpackt erst beim ersten Zugriff**
// (#1084): Auf dem Messbestand `xl` sind es 450 Stände mit zusammen gut 110 MB JSON, und sie beim ersten Lesen des
// Bestands alle zu entpacken und einzufrieren kostete rund 2 s, auch für eine Seite, die nur ein Objekt braucht. Der
// Eintrag hat dieselben Felder in derselben Reihenfolge wie vorher, ist eingefroren, und der Stand darin tief.
//
// Aufgeschoben wird nur, wenn das Ende des Textes das Format als bekannt ausweist (`knownFormatAtEnd`); sonst wird
// sofort entpackt, und ein Stand aus einer neueren Version wirft wie bisher schon beim Lesen (`openFrozen`).
function withFrozenStand<T extends object>(fields: T, text: string): T & FrozenCarry & { settlement: unknown } {
  if (!knownFormatAtEnd(text)) {
    const settlement: unknown = JSON.parse(text)
    return { ...fields, ...frozenSettlementOf(settlement), settlement }
  }
  // Der Auszug (`frozenSettlementOf`) ist klein und wird je Zeitraum gelesen; für ihn wird der Stand entpackt, aber nicht
  // behalten, solange niemand den ganzen Stand verlangt (#1084).
  const entry: object = { ...fields }
  UNOPENED.set(entry, { text })
  for (const key of CARRY_KEYS) Object.defineProperty(entry, key, { enumerable: true, get: () => Reflect.get(carryOf(entry), key) })
  Object.defineProperty(entry, 'settlement', { enumerable: true, get: openingGetter(entry) })
  // Die Felder liest der Übersetzer aus den Zugriffen oben; der Eintrag hat genau sie.
  return markFrozenThrough(entry) as T & FrozenCarry & { settlement: unknown }
}
// Der Text steht nur in `UNOPENED` (der Getter fasst ihn nicht selbst): Nach dem ersten erfolgreichen Entpacken hält der
// Eintrag den Stand, und der Text wird freigegeben (Integrationsdurchsicht #1084, auf `xl` sonst gut 110 MB zusätzlich).
// Scheitert das Entpacken, bleibt er, und jeder weitere Zugriff meldet den Fehler wie der erste.
function openingGetter(entry: object): () => unknown {
  let opened: { settlement: unknown } | null = null
  return () => {
    if (opened !== null) return opened.settlement
    const lazy = UNOPENED.get(entry)
    if (lazy === undefined) throw new Error('Der Stand des Abschlusses liegt nicht mehr als Text vor.')
    opened = { settlement: freezeTree(JSON.parse(lazy.text)) }
    UNOPENED.delete(entry)
    return opened.settlement
  }
}
const CARRY_KEYS: readonly string[] = Object.keys(frozenSettlementOf(null))
// Der Auszug für den Übertrag ist einer der Auszüge aus standText.ts: Mit den übrigen aus einem Entpacken gezogen und in
// Pausen vorab (`warmExtracts`), statt je Abschluss ein zweites Mal entpackt zu werden (#1084).
const carryOf = standExtract((stand): FrozenCarry => deepFreeze(frozenSettlementOf(stand)))

// Wer von frisch gelesenen Abschlüssen erfahren will (#1084): der Server, der daraus in Pausen die angerechneten
// Auszüge vorab zieht (`warmExtracts`, standText.ts). Ohne Hörer (Tests, Skripte) geschieht nichts.
let closedListener: ((entries: readonly object[]) => void) | null = null
export function onFreshClosed(listener: ((entries: readonly object[]) => void) | null): void {
  closedListener = listener
}

// Ob der Text eines Stands mit einer Kennung des Formats endet, die dieser Server kennt. `stampFrozen` setzt Format und
// Version zuletzt, und das letzte `}` schließt das äußere Objekt; was unmittelbar davor steht, gehört also zu ihm (und
// gilt bei doppelten Namen, wie in `JSON.parse`). Passt das Ende nicht (ältere Stände ohne Kennung, ein von Hand oder von
// SQLite umgeschriebener Text), entscheidet das Entpacken wie bisher.
function knownFormatAtEnd(text: string): boolean {
  const match = KNOWN_FORMAT_END.exec(text.slice(-200))
  if (match === null) return false
  const format = Number(match[1])
  return Number.isSafeInteger(format) && format >= 1 && format <= FROZEN_FORMAT
}
const KNOWN_FORMAT_END = new RegExp(`[,{]"${FROZEN_FORMAT_FIELD}":([1-9][0-9]{0,5}),"${FROZEN_VERSION_FIELD}":"(?:[^"\\\\]|\\\\.)*"\\}$`)

// Monatliche Verbrauchsinformation (Heizung PR 22): Vergleichswert und Tag der Mitteilung je Anlage und
// Monat, in der Reihenfolge des Anlegens.
export async function readMonthlyInfoRows(db: Executor): Promise<MonthlyInfoRow[]> {
  const rows = await db.select().from(heatingMonthlyInfo).orderBy(INSERTION_ORDER)
  return rows.map((x) => ({ plantId: x.plantId, month: x.month, referenceKwhPerM2: x.referenceKwhPerM2, referenceSource: x.referenceSource, sentOn: x.sentOn }))
}

// Der ganze Bestand. Braucht ihn, wer rechnet (der Schnappschuss) oder wer ihn als Ganzes
// vergleicht (der Umstieg und sein Gleichstand).
//
// **Er wird nur gelesen, wenn sich seit dem letzten Mal etwas geändert haben kann** (#651): Die
// Verbindung des Servers meldet dafür eine Marke (stockCache.ts), solange keine Änderung dazwischen
// lag, kommt derselbe Bestand zurück. Eine Transaktion, eine zweite Verbindung und jedes Lesen
// während eines Schreibvorgangs lesen frisch.
//
// **Der Bestand ist tief eingefroren**, auch ein frisch gelesener. Er gehört allen folgenden
// Anfragen; wer darin sortierte, anhängte oder ein Feld setzte, änderte deren Zahlen. So wirft der
// Versuch sofort (`TypeError` im strikten Modus der Module), und zwar auf jedem Weg gleich, nicht
// nur auf dem zwischengespeicherten. Wer verändern will, kopiert vorher.
//
// **Nach einem Schreiben wird nur neu gelesen, was sich geändert hat** (#651): Jede Sammlung des Bestands merkt sich,
// aus welchen Tabellen sie gelesen wurde (`listeningToSql`, client.ts), und die Verbindung zählt je Tabelle die
// geänderten Zeilen (`ensureStockCounts`, stockCache.ts). Hat sich keine ihrer Tabellen geändert, übernimmt der neue
// Bestand die Sammlung des alten, sonst wird sie neu gelesen. Das gilt nur, solange keine andere Verbindung
// festgeschrieben hat (`foreign`). Ändert sich gar nichts (ein Schreibvorgang ohne Änderung, ein zurückgerollter),
// bleibt es derselbe Bestand, samt allem, was an ihm gemerkt ist (stockMemo.ts).
type KeptPart = { value: unknown; tables: readonly string[] | null; rows?: { rowids: readonly number[]; seq: number } }
type Kept = { key: string; foreign: string; counts: ReadonlyMap<string, number | null>; stock: Stock; parts: ReadonlyMap<string, KeptPart> }
const keptStocks = new WeakMap<object, Kept>()

// Die großen Sammlungen lesen nach einem Schreiben nur die geänderten Zeilen nach (#1079): Ablesungen und Zahlungen,
// je mit der Tabelle, deren Protokoll (stockCache.ts, `ROW_LOGGED_TABLES`) die geänderten Zeilen nennt, und einem Leser,
// der dieselben Einträge in derselben Reihenfolge wie der Leser in `STOCK_READERS` liefert, auf Wunsch nur für die
// genannten Zeilen (eine Zeile, die der Leser nicht mehr liefert, ist gelöscht oder gehört nicht mehr in die Sammlung).
type RowReader = { table: string; read: (db: Executor, rowids: readonly number[] | null) => Promise<Rowed<unknown>[]> }
const STOCK_ROW_READERS: Partial<Record<keyof Stock, RowReader>> = {
  readings: { table: 'readings', read: readReadingRows },
  payments: { table: 'payments', read: (db, rowids) => readPaymentRows(db, ne(payments.kind, 'tenantClaim'), rowids) },
  claimPayments: { table: 'payments', read: (db, rowids) => readPaymentRows(db, eq(payments.kind, 'tenantClaim'), rowids) },
}
// Ab so vielen geänderten Zeilen wird die Sammlung wieder ganz gelesen (ein Wiederherstellen, ein großes Einlesen).
const ROW_PATCH_LIMIT = 2000

// Der Bestand für jede Auswertung: mit lesbaren Tagen (#1374, readableDays.ts). Ohne krumme Tage derselbe Gegenstand wie
// `readStoredStock`.
// Was dabei an Forderungen und Raten wegfällt, trägt er für die Ansichten mit (#1395, unreadableEntries.ts).
export async function readStock(db: Executor): Promise<Stock> {
  const stored = await readStoredStock(db)
  return withUnreadable(stored, withReadableDays(stored).source)
}

// Der Bestand, wie er gespeichert ist: für die Listen und Formulare, in denen man einen krummen Tag berichtigt.
export async function readStoredStock(db: Executor): Promise<Stock> {
  const state = stockStateOf(db)
  if (state === null) return deepFreeze(await readWholeStock(db))
  const kept = keptStocks.get(db)
  if (kept?.key === state.key) return kept.stock
  const counts = stockCountsOf(db) ?? new Map<string, number | null>()
  const reusable = kept !== undefined && kept.foreign === state.foreign ? kept : null
  const seq = stockRowLogSeqOf(db)
  const parts = new Map<string, KeptPart>()
  let changed = reusable === null
  for (const [name, reader] of STOCK_PARTS) {
    const before = reusable?.parts.get(name)
    if (before !== undefined && reusable !== null && unchanged(before.tables, reusable.counts, counts)) {
      parts.set(name, before)
      continue
    }
    changed = true
    const rowReader = seq === null ? undefined : STOCK_ROW_READERS[name as keyof Stock]
    if (rowReader !== undefined && seq !== null) {
      const patched = before !== undefined && reusable !== null ? await patchedPart(db, rowReader, before, reusable.counts, counts) : null
      if (patched !== null) {
        parts.set(name, patched)
        continue
      }
      const { result, statements } = await listeningToSql(db, () => rowReader.read(db, null))
      parts.set(name, {
        value: Object.freeze(result.map((r) => freezeTree(r.value))),
        tables: statements === null ? null : tablesIn(statements, counts),
        rows: { rowids: result.map((r) => r.rowid), seq },
      })
      continue
    }
    const { result, statements } = await listeningToSql(db, () => reader(db))
    parts.set(name, { value: deepFreeze(result), tables: statements === null ? null : tablesIn(statements, counts) })
  }
  const stock = !changed && reusable !== null ? reusable.stock : Object.freeze(stockOf(parts))
  keptStocks.set(db, { key: state.key, foreign: state.foreign, counts, stock, parts })
  if (closedListener !== null && stock !== reusable?.stock) closedListener([...stock.closedSettlements, ...stock.closedHeatingSettlements])
  return stock
}

// Die Tabellen, aus denen der Bestand gelesen wird, beim Lesen mitgehört (#1373); `null`, wenn sich das nicht feststellen lässt.
// Was nicht darunter ist, sieht keine Berechnung aus dem Bestand.
export async function stockTables(db: Executor): Promise<ReadonlySet<string> | null> {
  await readStock(db)
  const out = new Set<string>()
  for (const part of keptStocks.get(db)?.parts.values() ?? []) {
    if (part.tables === null || part.tables.includes(UNTRACKED)) return null
    for (const t of part.tables) out.add(t)
  }
  return out.size > 0 ? out : null
}

// Eine große Sammlung, in der nur Zeilen ihrer eigenen Tabelle geändert sind: die übrigen Einträge bleiben dieselben
// Gegenstände, die geänderten Zeilen werden nachgelesen und nach der rowid einsortiert (dieselbe Reihenfolge wie
// `INSERTION_ORDER`). `null`, wenn sich das nicht sicher sagen lässt; dann wird sie ganz gelesen.
async function patchedPart(db: Executor, rowReader: RowReader, before: KeptPart, countsBefore: ReadonlyMap<string, number | null>, countsNow: ReadonlyMap<string, number | null>): Promise<KeptPart | null> {
  if (before.rows === undefined || before.tables === null || !Array.isArray(before.value)) return null
  if (!before.tables.includes(rowReader.table)) return null
  // Nur die eigene Tabelle darf sich geändert haben; jede andere hieße, dass sich ein Eintrag ohne Zeile hier ändern kann.
  if (!unchanged(before.tables.filter((t) => t !== rowReader.table), countsBefore, countsNow)) return null
  const changedRows = stockChangedRowsOf(db, rowReader.table, before.rows.seq, ROW_PATCH_LIMIT)
  if (changedRows === null) return null
  const touched = new Set(changedRows.rowids)
  const fresh = touched.size === 0 ? [] : await rowReader.read(db, changedRows.rowids)
  const oldValues: readonly unknown[] = before.value
  const oldRowids = before.rows.rowids
  const values: unknown[] = []
  const rowids: number[] = []
  let j = 0
  for (let i = 0; i < oldRowids.length; i++) {
    const rowid = oldRowids[i] as number
    while (j < fresh.length && (fresh[j] as Rowed<unknown>).rowid < rowid) {
      const f = fresh[j++] as Rowed<unknown>
      values.push(deepFreeze(f.value))
      rowids.push(f.rowid)
    }
    if (touched.has(rowid)) continue
    values.push(oldValues[i])
    rowids.push(rowid)
  }
  for (; j < fresh.length; j++) {
    const f = fresh[j] as Rowed<unknown>
    values.push(deepFreeze(f.value))
    rowids.push(f.rowid)
  }
  return { value: Object.freeze(values), tables: before.tables, rows: { rowids, seq: changedRows.seq } }
}

// Ob keine der Tabellen einer Sammlung sich geändert hat. Eine Tabelle ohne Zählung (`null` oder nicht in der Liste)
// gilt als geändert, ebenso eine Sammlung, deren Tabellen sich nicht feststellen ließen.
function unchanged(tables: readonly string[] | null, before: ReadonlyMap<string, number | null>, now: ReadonlyMap<string, number | null>): boolean {
  if (tables === null) return false
  return tables.every((t) => {
    const a = before.get(t)
    const b = now.get(t)
    return a !== undefined && a !== null && a === b
  })
}

// Die Tabellen, die in den gehörten Anweisungen vorkommen: jedes Wort, das wie eine Tabelle heißt. Ein Wort zu viel
// (eine Spalte, die wie eine Tabelle heißt) lässt nur öfter neu lesen; fehlen kann keine, denn wer eine Tabelle liest,
// nennt sie.
export function tablesIn(statements: readonly string[], counts: ReadonlyMap<string, number | null>): string[] {
  const found = new Set<string>()
  for (const statement of statements) {
    // Eine Quelle ohne Zählung (TEMP-Tabelle, Pragma-Funktion, Katalog von SQLite) macht die Sammlung unerkennbar
    // (Durchsicht): Eine Änderung dort sähe niemand.
    if (/\b(temp|pragma_\w+|sqlite_\w+)\b/i.test(statement)) return [UNTRACKED]
    for (const match of statement.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) if (counts.has(match[0])) found.add(match[0])
  }
  // Eine Sammlung ohne erkannte Tabelle (alle Anweisungen an Drizzle vorbei) ließe sich nie als geändert erkennen.
  return found.size > 0 ? [...found] : [UNTRACKED]
}
// Kein Name einer Tabelle, gilt also immer als geändert.
const UNTRACKED = '(nicht erkennbar)'

// Vorwegabzug für Gewerbe (#1015): das Feld nur mit Zeile; die Bedingung der Tabelle sorgt dafür, dass genau eine
// Angabe passt.
function commercialSharePart(r: { mode: 'amount' | 'percent'; amountCents: number | null; basisPoints: number | null } | undefined): Pick<CostItem, 'commercialShare'> {
  if (!r) return {}
  if (r.mode === 'amount' && r.amountCents !== null) return { commercialShare: { mode: 'amount', amountCents: r.amountCents } }
  if (r.mode === 'percent' && r.basisPoints !== null) return { commercialShare: { mode: 'percent', basisPoints: r.basisPoints } }
  return {}
}

// Nur mit `key = 'devices'`: Art (wenn bekannt) und die vereinbarten Mietverhältnisse, auch leer.
function deviceKeyPart(kind: string | undefined, agreed: string[] | undefined): Pick<CostItem, 'deviceKind' | 'keyAgreedTenancyIds'> {
  return { ...(isDeviceKeyKind(kind) ? { deviceKind: kind } : {}), keyAgreedTenancyIds: agreed ?? [] }
}

// Die Ausstattung für die Berechnung (#801): nur die Felder des Schlüssels nach Geräten.
async function readEquipmentForStock(db: Executor): Promise<(SnapshotEquipment & { propertyId: string })[]> {
  return (await db.select().from(equipment).orderBy(sql`rowid`)).flatMap((r) => isEquipmentKind(r.kind)
    ? [{ id: r.id, propertyId: r.propertyId, unitId: r.unitId, kind: r.kind, label: r.label, quantity: r.quantity, installedOn: r.installedOn, removedOn: r.removedOn, ownership: r.ownership, responsible: r.responsible }]
    : [])
}

// Die Sammlungen des Bestands, je mit ihrem Leser, in der Reihenfolge, in der sie im Bestand stehen. Der Übersetzer
// verlangt für jedes Feld von `Stock` einen Leser mit passendem Ergebnis.
const STOCK_READERS = {
  landlordVatStatus: readLandlordVatStatus,
  properties: readProperties,
  units: readUnits,
  tenancies: readTenancies,
  costItems: readCostItems,
  meters: readMeters,
  heatingPlants: readHeatingPlants,
  co2Statements: readCo2Statements,
  co2Refunds: readCo2Refunds,
  heatingPeriodRows: readHeatingPeriodRows,
  interimGaps: readInterimGaps,
  heatingServiceValues: readHeatingServiceValues,
  heatingEstimates: readHeatingEstimates,
  lawOverrides: readLawOverrides,
  monthlyInfoRows: readMonthlyInfoRows,
  fuelDeliveries: readFuelDeliveries,
  fuelCarryFrozen: readFuelCarryFrozen,
  degreeDayValues: readDegreeDayValues,
  readings: readReadings,
  payments: readStockPayments,
  claimPayments: readClaimPayments,
  closedSettlements: readClosedSettlements,
  closedHeatingSettlements: readClosedHeatingSettlements,
  supplements: readSupplements,
  earlierClosings: readEarlierClosings,
  issuedInvoices: readIssuedInvoices,
  equipment: readEquipmentForStock,
  installmentPlans: readInstallmentPlans,
  tenantClaims: readStoredTenantClaims,
  claimNumbers: readClaimNumbers,
  depositPaymentIds: readDepositPaymentIds,
  settings: readSettings,
} satisfies { [K in Exclude<keyof Stock, 'dayNotes'>]-?: (db: Executor) => Promise<NonNullable<Stock[K]>> }
const STOCK_PARTS: readonly (readonly [string, (db: Executor) => Promise<unknown>])[] = Object.entries(STOCK_READERS)

// Setzt den Bestand aus den Sammlungen zusammen; der Status des Vermieters zur Umsatzsteuer steht nur mit Stufen darin.
function stockOf(parts: ReadonlyMap<string, { value: unknown }>): Stock {
  const stock: Record<string, unknown> = {}
  for (const [name] of STOCK_PARTS) {
    const value = parts.get(name)?.value
    if (name === 'landlordVatStatus' && (!Array.isArray(value) || value.length === 0)) continue
    stock[name] = value
  }
  // Die Leser liefern je Sammlung den Typ ihres Felds in `Stock`; die Liste oben ordnet sie nur nach Namen zu.
  return stock as Stock
}

async function readWholeStock(db: Executor): Promise<Stock> {
  const parts = new Map<string, { value: unknown }>()
  for (const [name, reader] of STOCK_PARTS) parts.set(name, { value: await reader(db) })
  return stockOf(parts)
}

// Die Einstellungen samt der beiden KI-Plätze.
//
// **Fehlt die Zeile, gelten die Vorgabewerte einer neuen Einrichtung.** Das ist der häufigste
// Fall überhaupt, nämlich jeder erste Start, denn die Zeile entsteht erst beim ersten Speichern.
// Früher beantwortete das `load()` in store.ts, indem es eine fehlende db.json mit `DEFAULT_DB`
// auffüllte; die Datenbank ist deren Nachfolgerin und antwortet deshalb genauso.
//
// Entschieden wird das an der **Zeile** und nie an einem Wert. Ein Feld, das der Nutzer geleert
// hat, bleibt leer; eine Adresse still durch die Voreinstellung zu ersetzen, wäre eine Änderung
// hinter seinem Rücken. Deshalb steht der Rückfall ganz oben und nicht als `?? ''` an jedem
// einzelnen Feld.
export async function readSettings(db: Executor): Promise<MigratedSettings> {
  const rows = await db.select().from(settings).orderBy(INSERTION_ORDER)
  const row = rows[0]
  // Der Status zur Umsatzsteuer (#316) steht in eigener Tabelle; eine Option schreibt ihn auch ohne Zeile der Einstellungen (E6).
  if (!row) return migrateAi({ ...DEFAULT_SETTINGS, ...await landlordVatStatusPart(db) })
  const slotRows = await db.select().from(aiSlots).orderBy(INSERTION_ORDER)
  const slotOf = (name: 'text' | 'images'): AiSlot | null => {
    const found = slotRows.find((s) => s.slot === name)
    if (!found) return null
    return { provider: found.provider, preset: found.preset, url: found.url, model: found.model, vision: found.vision }
  }
  const consent: Partial<Record<'text' | 'images', AiConsent>> = {}
  for (const slot of slotRows) {
    if (slot.consentUrl !== null && slot.consentModel !== null && slot.consentDate !== null) {
      consent[slot.slot] = { url: slot.consentUrl, model: slot.consentModel, date: slot.consentDate }
    }
  }
  // Ohne Zeile für den Standard-Platz gäbe es keinen Anbieter. Durch Mietfuchs selbst kann das
  // nicht entstehen: Einstellungen und Plätze werden immer zusammen in einer Transaktion
  // geschrieben. Ein Wert muss hier trotzdem stehen, weil der Typ einen verlangt, und die alten
  // Ollama-Felder derselben Zeile sind das Nächstliegende.
  const text = slotOf('text') ?? { provider: 'ollama', preset: 'ollama-local', url: row.ollamaUrl, model: row.ollamaModel, vision: null }
  const ai: AiSettings = {
    text,
    images: slotOf('images'),
    timeoutSeconds: row.aiTimeoutSeconds,
    numCtx: row.aiNumCtx,
    maxOutputTokens: row.aiMaxOutputTokens,
    pageImageEdge: row.aiPageImageEdge,
    jsonMode: row.aiJsonMode,
    reasoningEffort: row.aiReasoningEffort,
    extraInstructions: row.aiExtraInstructions,
    consent,
  }
  // Nur eine bekannte Kennung (#735); eine andere zählt als „Standardbrowser“
  const openWith = asBrowserId(row.openWith)
  const stored: Settings = {
    houseName: row.houseName,
    address: row.address,
    landlordName: row.landlordName,
    iban: row.iban,
    paymentDeadlineDays: row.paymentDeadlineDays,
    ollamaUrl: row.ollamaUrl,
    ollamaModel: row.ollamaModel,
    // Diese vier gibt es nur, wenn ein Wert dasteht. Ein Feld mit dem Wert `undefined` wäre
    // etwas anderes als ein fehlendes Feld, sobald jemand zwei Stände vergleicht - und genau
    // das tut der Umstieg.
    ...(row.printAdjustSuggestion == null ? {} : { printAdjustSuggestion: row.printAdjustSuggestion }),
    ...(row.printAttachments == null ? {} : { printAttachments: row.printAttachments }),
    ...(row.printFoldMarks == null ? {} : { printFoldMarks: row.printFoldMarks }),
    ...(row.printLetter == null ? {} : { printLetter: row.printLetter }),
    ...(row.printFooter == null ? {} : { printFooter: row.printFooter }),
    ...(row.printPaymentQr == null ? {} : { printPaymentQr: row.printPaymentQr }),
    ...(row.printTenantNumber == null ? {} : { printTenantNumber: row.printTenantNumber }),
    ...(row.printLandlord == null ? {} : { printLandlord: row.printLandlord }),
    ...(row.landlordAddress == null ? {} : { landlordAddress: row.landlordAddress }),
    ...(row.landlordContact == null ? {} : { landlordContact: row.landlordContact }),
    ...(row.updateCheck == null ? {} : { updateCheck: row.updateCheck }),
    ...(row.updateDismissed == null ? {} : { updateDismissed: row.updateDismissed }),
    ...(row.loanStatementsLater == null ? {} : { loanStatementsLater: row.loanStatementsLater }),
    ...(row.desktopHintDismissed == null ? {} : { desktopHintDismissed: row.desktopHintDismissed }),
    ...(openWith === null ? {} : { openWith }),
    // Umsatzsteuer (#316): nur mit Angabe; ohne Stufe gilt `none`, das bisherige Verhalten.
    ...(row.taxNumber == null ? {} : { taxNumber: row.taxNumber }),
    ...(row.vatId == null ? {} : { vatId: row.vatId }),
    ...await landlordVatStatusPart(db),
    ai,
  }
  return { ...stored, ai }
}

// Der Status des Vermieters ab Tag (#316, Einstellungen), nach Tag; ohne Zeile fehlt das Feld.
export async function readLandlordVatStatus(db: Executor): Promise<LandlordVatStep[]> {
  return (await db.select().from(vatStatus).orderBy(asc(vatStatus.from))).map((r) => ({ from: r.from, status: r.status }))
}
async function landlordVatStatusPart(db: Executor): Promise<{ vatStatus?: LandlordVatStep[] }> {
  const steps = await readLandlordVatStatus(db)
  return steps.length > 0 ? { vatStatus: steps } : {}
}

// Die enthaltene Steuer je Satz (#316) aus ihrer JSON-Spalte; unlesbar heißt keine Aufteilung (die Summe bleibt in
// `inputVatCents`).
function inputVatByRateOf(raw: string | null): { inputVatByRate?: VatByRate[] } {
  if (raw === null) return {}
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return {} }
  if (!Array.isArray(parsed)) return {}
  const rows = parsed.flatMap((x): VatByRate[] => {
    if (typeof x !== 'object' || x === null) return []
    const r = x as Record<string, unknown>
    return typeof r.rate === 'number' && typeof r.netCents === 'number' && typeof r.vatCents === 'number'
      ? [{ rate: r.rate, included: r.included === true, netCents: r.netCents, vatCents: r.vatCents }]
      : []
  })
  return rows.length > 0 ? { inputVatByRate: rows } : {}
}
