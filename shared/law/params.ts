// Alle Parameter des Registers, für die Prüfungen in server/test/law.test.ts und den Wächter. Wer
// einen Parameter anlegt, trägt ihn hier ein; ein Test sucht in shared/law/ nach `LawParam`-
// Konstanten, die hier fehlen.
import type { LawParam, Timing } from './register.ts'
import type { LawValue } from '../types.ts'
import { bgbIndexRent, bgbRentCap, bgbRentIncreaseConsent, bgbRentIncreaseLockMonths, bgbRentIncreaseWaitMonths, bgbRentSurveyUpdateYears, bgbStaggeredRent, bgbTenantFixturesExcluded, bgbRentComparablesEquipment, bgbRegularLimitationYears, bgbReturnClaimsMonths } from './bgb-betrkv.ts'
import { aoAssessmentStartLatestYears, aoAssessmentYears } from './ao.ts'
import { betrkvGenerationPower, betrkvTvSignal, bgbDeadlineMonths, bgbSupplementMonths, bgbDepositMaxMonths, bgbDepositRates, bgbDepositTerminationMonths, bgbDeadlineOnWorkday, bgbHeatDeliverySwitch, bgbMaxPeriodMonths, bgbObjectionMonths, bgbRentDueAtStart, bgbRentDueSaturday, bgbRentDueWorkday, bgbTransferExecutionDays } from './bgb-betrkv.ts'
import { HOLIDAY_PARAMS } from './feiertagsgesetze.ts'
import { co2ApplicableFrom, co2CostsBefore, co2CutMissing, co2DistrictEtsNew, co2EbevFactors, co2HalfSplit, co2HalfSplitEmergency, co2HalfSplitNewBuildings, co2HalfSplitTwoFamily, co2NonResidential, co2Price, co2PriceEts, co2Restriction, co2RoundingDecimals, co2SelfSupply, co2StageTable } from './co2kostaufg.ts'
import { estgAcquisitionRelated, estgCheapRent, estgPrivateSaleYears, estgShortPeriodDays } from './estg.ts'
import { gmodgHeating43 } from './gmodg.ts'
import { hkvConsumptionShare, hkvConsumptionShareForced, hkvCutInformation, hkvCutNotByConsumption, hkvCutRemoteReading, hkvDegreeDays, hkvDhwAreaFormula, hkvDhwFactors, hkvDhwVolumeFormula, hkvEstimateThreshold, hkvExemptions, hkvGenerationPower, hkvHeatingValues, hkvHeatPumpCapture, hkvInfoDistrict, hkvMonthlyInfo, hkvRenewableExemption, hkvRemoteReadingNewDevices, hkvRemoteReadingRetrofit, hkvSettlementInfo } from './heizkostenv.ts'
import { messevCalibrationYears } from './messev.ts'
import { awsvHeatingOilWgk, awsvTankInspection, betrsichvElevatorInterim, betrsichvElevatorMain, bimschvFirstMeasurement, bimschvMeasurementOilGas, bimschvMeasurementSolid, din14676Inspection, din14676Replacement, gmodgHeatPumpCheck, gmodgHeatingCheck, gmodgHydraulicBalance, gmodgMaintenance, gmodgOptimizationFollowup, kuoIntervals, practiceBackflowService, practiceExtinguisherService, practiceGasPipeCheck, practiceHeatingServiceMonths, practicePlaygroundInspection, schfhwgInspection, trinkwvLegionella, trinkwvRecordRetention, SMOKE_ALARM_BY_STATE } from './maintenance.ts'
import { practicePrivateSaleMarginMonths, practiceRentIncreaseRounding, practiceVpiSeries } from './practice.ts'
import { practiceBankClosedDays, practiceObjectionEndOfMonth, practiceCreditBookingDays, practiceEvaporatorWindow, practiceMeterRestHigh, practiceReadingOffWarning, practiceVacancyPersons, practiceSmallRepairPerRepair, practiceSmallRepairYearPercent } from './practice.ts'
import { ustgAdvanceReturnDay, ustgEInvoiceTolerance, ustgEInvoiceTransition, ustgGasHeatNetworkRate, ustgInvoiceDueMonths, ustgInvoiceRetentionYears, ustgReducedRate, ustgSmallBusiness, ustgSmallInvoiceLimit, ustgStandardRate } from './ustg.ts'

export const LAW_PARAMS: readonly LawParam<LawValue, Timing>[] = [
  betrkvTvSignal,
  bgbDeadlineMonths,
  bgbSupplementMonths,
  bgbMaxPeriodMonths,
  co2ApplicableFrom,
  co2CostsBefore,
  co2CutMissing,
  co2DistrictEtsNew,
  co2EbevFactors,
  co2NonResidential,
  co2Price,
  co2PriceEts,
  co2Restriction,
  co2RoundingDecimals,
  co2StageTable,
  hkvConsumptionShare,
  hkvConsumptionShareForced,
  hkvSettlementInfo,
  hkvCutNotByConsumption,
  hkvCutRemoteReading,
  hkvDegreeDays,
  hkvHeatPumpCapture,
  hkvRemoteReadingRetrofit,
  hkvRemoteReadingNewDevices,
  practiceReadingOffWarning,
  practiceVacancyPersons,
  ustgGasHeatNetworkRate,
  ustgStandardRate,
  ustgReducedRate,
  ustgSmallInvoiceLimit,
  hkvDhwVolumeFormula,
  hkvDhwAreaFormula,
  hkvDhwFactors,
  hkvHeatingValues,
  hkvRenewableExemption,
  hkvEstimateThreshold,
  practiceEvaporatorWindow,
  // Heizung PR 14
  hkvCutInformation,
  hkvInfoDistrict,
  hkvMonthlyInfo,
  hkvExemptions,
  // Folge-PR zu #252 (#253)
  betrkvGenerationPower,
  hkvGenerationPower,
  // Heizung PR 16 (#213)
  bgbHeatDeliverySwitch,
  // Heizung PR 21 (#98)
  messevCalibrationYears,
  // Heizung PR 18 (#215)
  co2HalfSplit,
  co2HalfSplitEmergency,
  co2HalfSplitNewBuildings,
  co2HalfSplitTwoFamily,
  gmodgHeating43,
  // Heizung PR 19 (#97)
  co2SelfSupply,
  // Fristen nach Werktagen und die Feiertage der Länder
  bgbRentDueWorkday,
  bgbRentDueSaturday,
  bgbRentDueAtStart,
  bgbDeadlineOnWorkday,
  ...HOLIDAY_PARAMS,
  // Verbilligte Vermietung (#257)
  estgCheapRent,
  estgAcquisitionRelated,
  // Zehn-Tage-Regel (#312 PR 2)
  estgShortPeriodDays,
  // Archivieren (#802): Hinweis zu § 23 EStG
  estgPrivateSaleYears,
  practicePrivateSaleMarginMonths,
  bgbRegularLimitationYears,
  bgbReturnClaimsMonths,
  aoAssessmentYears,
  aoAssessmentStartLatestYears,
  // Garage und Umsatzsteuer (#323)
  ustgSmallBusiness,
  // Löschsperre der Dokumente (#802)
  ustgInvoiceRetentionYears,
  // Umsatzsteuer, Stufe 0 (#316): nur für Texte
  ustgEInvoiceTransition,
  ustgEInvoiceTolerance,
  ustgInvoiceDueMonths,
  ustgAdvanceReturnDay,
  // Bezugszähler und verteilter Rest (#98)
  practiceMeterRestHigh,
  // Fälligkeit am Mietverhältnis (#334)
  bgbTransferExecutionDays,
  practiceCreditBookingDays,
  practiceBankClosedDays,
  // Mietkaution (#228)
  bgbDepositMaxMonths,
  bgbDepositRates,
  bgbDepositTerminationMonths,
  bgbObjectionMonths,
  practiceObjectionEndOfMonth,
  // Kleinreparaturklausel (#982)
  practiceSmallRepairPerRepair,
  practiceSmallRepairYearPercent,
  // Mieterhöhung (#191)
  bgbRentIncreaseWaitMonths,
  bgbRentIncreaseLockMonths,
  bgbRentCap,
  bgbRentIncreaseConsent,
  bgbIndexRent,
  bgbStaggeredRent,
  practiceRentIncreaseRounding,
  practiceVpiSeries,
  bgbRentSurveyUpdateYears,
  bgbTenantFixturesExcluded,
  bgbRentComparablesEquipment,
  // Prüfpflichten der Ausstattung (#801)
  trinkwvLegionella,
  trinkwvRecordRetention,
  betrsichvElevatorMain,
  betrsichvElevatorInterim,
  bimschvMeasurementOilGas,
  bimschvMeasurementSolid,
  bimschvFirstMeasurement,
  kuoIntervals,
  schfhwgInspection,
  gmodgHeatPumpCheck,
  gmodgHeatingCheck,
  gmodgMaintenance,
  gmodgOptimizationFollowup,
  gmodgHydraulicBalance,
  awsvTankInspection,
  awsvHeatingOilWgk,
  din14676Inspection,
  din14676Replacement,
  practiceHeatingServiceMonths,
  practiceBackflowService,
  practicePlaygroundInspection,
  practiceExtinguisherService,
  practiceGasPipeCheck,
  ...Object.values(SMOKE_ALARM_BY_STATE),
]
