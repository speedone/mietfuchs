import { plansToShow, stockForTaxes, undatedNotTaxed, unreadableOf, withStoredDays } from './unreadableEntries.ts'
import { takenClaimNumbers, tenantClaimsView } from './tenantClaims.ts'
import { smallRepairClauseNotes, smallRepairCommercial, smallRepairCommercialOn, smallRepairDoubleCount, smallRepairOpted, smallRepairOutsideNotes, smallRepairPaid, smallRepairYear, yearOfRepair, type SmallRepairOverviewRow } from '../../shared/smallRepair.ts'
import express, { type NextFunction, type Request, type Response } from 'express'
import crypto from 'node:crypto'
import { compareName } from '../../shared/compareName.ts'
import { compareText } from './apportion.ts'
import { isTrackedMonth, ledgerTenancy, recordingStart, rentElsewhereOf } from './rentAllocation.ts'
import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import { createRequire } from 'node:module'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import yazl from 'yazl'
import { openZip, ZipRefusal, type ZipItem, type ZipLimits, type ZipReader } from './zipRead.ts'
import { backupTempPrefix, cleanBackupTempDirs, cleanRestoreLeftovers, diskFullMessage, exchangeName, freeBytes, moveIntoPlace, restoreSpaceNeeded, restoreUploadPath, stagedCopyName } from './restoreFiles.ts'
import { beginExchange, clearPreparation, clearRestoreNote, exchangeDatabase, markPreparation, readRestoreNote, resumeRestore, takeUnfinishedPreparation, type RestoreNote } from './restoreExchange.ts'
import type { Payment, DepositStatementInfo, AiFailure, AiSettings, AiSlotName, AiStatus, AssessmentView, BrowserChoice, BrowserId, Extraction, Settings, StoredDocument, UpdateStatus, UploadCoverage, UploadEntry, UploadLinks, UpcomingDeadlines } from '../../shared/types.ts'
import { detectedYear, linesFromExtraction, serviceOfExtraction } from './assessment.ts'
import { bookingResponse, bookingTitle, parseDecisions } from './bookingPlan.ts'
import { assessmentHeads, bookedFiles, followInvoiceDate, forgetAssessment, periodAfterPlacing, placeAssessment, readAssessment, readAssessmentOfFile, saveAssessment, uploadLinks } from './db/assessments.ts'
import { plausiblePaidOn } from '../../shared/assessment.ts'
import { BookingRefusal, bookAssessment, previewBooking, viewAssessment, viewAssessments, viewRecord } from './db/booking.ts'
import { newId, UPLOAD_DIR, DATA_DIR } from './store.ts'
import { archivedInvoiceMaps, archivedInvoices, frozenLettersOf, transactionRemovingOnRollback, invoiceDatesOf, withArchivedInvoices, withArchivedLetters, type ArchivedInvoice, tenancyInvoices, insertInvoiceDocument, invoiceDocuments, invoiceView, issueForSettlement, modelFingerprint, pendingInvoices, type InvoiceModel, type IssueOutcome } from './invoice.ts'
import { readIssuedInvoices, type IssuedInvoiceRow } from './db/issuedInvoices.ts'
import type { RentLedger, InstallmentOptions, InstallmentPlan, InstallmentPlanView, Statement, StatementCharge } from '../../shared/types.ts'
import { DEFAULT_SETTINGS } from './defaults.ts'
import { compareWithFrozen } from './settlementDiff.ts'
import { isRentPayment, computeSettlement, consumptionOverview, rentLedger, rentOpenByMonth, rentViaStatementByMonth, rentSlicesOf, rentStatement, statementShared, trackedTenancyOf, taxPartsFor, taxReportFor, type ComputedSettlement, type LedgerOptions, type LedgerStatement, type SettlementOptions } from './calc.ts'
import { markPaidRequestOf, markPaidTitle, markPaidToken, markPaidWrites, planMarkPaid, type LedgerView, type MarkPaidRequest } from './markPaid.ts'
import { taxOverview } from './taxOverview.ts'
import { surplusYears, surplusYearsCsv } from './surplusYears.ts'
import { cashFlowOf } from './cashFlow.ts'
import { loanFixedEndsOf } from './loanFlow.ts'
import { propertyReturnOf } from './propertyReturn.ts'
import type { PropertyReturn } from '../../shared/propertyReturn.ts'
import { surplusCsvFilename, type SurplusScope } from '../../shared/surplusYears.ts'
import { vacancyCsv, vacancyReport } from './vacancy.ts'
import { vacancyFilename } from '../../shared/vacancy.ts'
import { ledgerStatementsFor, ledgerStatementsOfYear } from './ledgerStatements.ts'
import { ClosedAtUnreadable } from './absorbedPrepayments.ts'
import { warmExtracts } from './db/standText.ts'
import { heatingSnapshotFor, narrowToProperty, requireTenancyStarts, snapshotFor, TenancyStartMissing, wayOf, type Snapshot } from './snapshot.ts'
import { NewerFrozenFormat, openFrozen, stampFrozen, type StoredSettlement } from './frozenStand.ts'
import { onStock } from './stockMemo.ts'
import { booksFuelOfStock, consumptionOfStock, laterPrepaymentsOfProperty, offsetOpenOfStock, propertySliceOf, rentIncreaseOverviewOfStock, rentLedgerOfStock, settlementOfStock, taxReportOfStock, unitConsumptionOfStock } from './propertyMemo.ts'
import { roundLetters, roundMembers, withIncreases } from './rentIncreaseOverview.ts'
import { GROUP_QUALIFIED_SURVEY } from '../../shared/rentIncreaseGroup.ts'
import { frozenGroupRequest, GROUP_MAX_MEMBERS, groupMemberLetter, groupMemberRequest, groupShapeProblem, ownComparableProblem, planGroupMember, rentIncreaseGroupBodyOf, type RentIncreaseGroupBody, type RentIncreaseGroupLetter } from './rentIncreaseGroup.ts'
import { AMOUNT_MAX_CENTS } from '../../shared/epcQr.ts'
import { FREE_LETTER_REQUEST_LIMIT } from '../../shared/freeLetter.ts'
import { calendarYearPeriod, isCalendarRules, nextPeriod, parsePeriodKey, periodContaining, periodLabel, periodOfKey, periodsBetween, resolvePeriodParam, rulesOf, settlementDeadline, settlementPeriod, startYearOf } from '../../shared/period.ts'
import type { LedgerAccounts } from './api/ledger.ts'
import type { SettlementComparison, SupplementPreview, SupplementsAnswer, TenantClaims, TakenConflict, SettlementDispatch, SettlementObjections, BillingPeriod, CostItem, Meter, FuelGapQuestion, HeatingPlant, LetterDesigns, LetterTemplates, RentLetterTemplates, DemandLetterKind, RentIncreaseKind, MarkPaidPlan, Notice, NotDemandable, SettlementClaims, PrepaymentEntry, PrepaymentStepPlan, PrepaymentStepSchedule, StatementLetter, Tenancy, Unit, RentEntry, RentIncrease, RentComparable, RentIncreaseGroupPlan, RentIncreaseGroupPropertyLetter, RentIncreaseGroupShared, RentIncreasePlan, RentIncreasePlanView, RentIncreaseRequest, RentLetterEquipment, RentIncreaseOverview, RentIncreaseRounds, RentStatementView, Property, ReadingImportPreview, TenancyImportPreview, PeriodRules, PeriodKey, PrepaymentArrear } from '../../shared/types.ts'
import { closeWithQuestions, type CloseQuestion, type FuelAnswer, type PrepaymentAnswer } from './closeQuestion.ts'
import { euro } from '../../shared/operatingPower.ts'
import { planRentIncrease, rentIncreaseRequestOf } from './rentIncrease.ts'
import { comparableUses, rentComparablesOf } from './rentComparables.ts'
import { buildBasis, prepaymentAnnouncements, decided as decidedRentIncrease, decisionProblem, sentOf as sentRentIncrease, DECISION_TITLES as RENT_INCREASE_DECISION_TITLES, undoOf as undoRentIncrease, draftOf as draftOfRentIncrease, draftProblem, increaseToken as rentIncreaseToken, isDecision as isRentIncreaseDecision, isOpen as isOpenRentIncrease, planToken, RentIncreaseError, sendProblem, sendRequest, stepOf as rentIncreaseStepOf, stepWritten as rentStepWritten, viewOf as rentIncreaseViewOf, withoutStep, withStep, writesStep } from './rentIncreaseSave.ts'
import { deleteRentIncrease, insertRentIncrease, readRentIncrease, readRentIncreases, readRentIncreasesOf, replaceRentIncrease } from './db/rentIncreases.ts'
import { changeRoundLetters, createGroupRound, createRound, dissolveRound, dropRoundIfEmpty, readRentIncreaseRounds, renameRound, RentRoundError, roundIdOfLetter } from './db/rentIncreaseRounds.ts'
import { rentIncreaseBasisProblem, rentIncreaseLetterOf, rentSenderWarning } from '../../shared/rentIncreaseLetter.ts'
import { rentEquipmentFeatureProblem, rentEquipmentIdsOf, rentLetterEquipmentOf } from '../../shared/rentEquipment.ts'
import { effectiveLandlord } from '../../shared/landlord.ts'
import { frozenStepLetters, frozenWithoutHeating, heatingSeparateAtFor, planPrepaymentSteps, stepMonthProblem, stepToken, stepWrites, type AnnouncedBefore, type StepInput } from './prepaymentSteps.ts'
import { statedInSettlement } from '../../shared/notDemandable.ts'
import { blockingErrors } from '../../shared/notices.ts'
import { sentAtProblem, sentAtProblemText, tenantSentAt } from '../../shared/sentAt.ts'
import { closedInfoOf, dispatchOf, settledTenantsIn } from './settlementDispatch.ts'
import { objectionsView, objectionValues, objectionView, recipientsOf, type ObjectionLaw, type Version } from './objections.ts'
import { insertObjection, objectionClosings, openObjections, readObjections, removeObjection, updateObjection, type ObjectionClosing, type ObjectionValues, type StoredObjection } from './db/settlementObjections.ts'
import { objectionLate, versionFor } from '../../shared/objection.ts'
import { setDispatch } from './db/settlementDispatches.ts'
import { insertSupplement, readSupplements, removeSupplement, setSupplementSentAt } from './db/supplements.ts'
import { openReservations, reservationsIn, supplementBalances, supplementOf, supplementParts, withHeatingPlants } from './supplement.ts'
import { closedVersionOf, frozenReplayed, replayedOf, supplementCause, withCause, type Replayed } from './deviationCause.ts'
import { measureAtClosing, REPLAY_LIMIT, type ReplayAnchor } from './db/closingReplay.ts'
import { hasOwnRhythm, heatingChoices, plantRules, separateHeatingPlant, separateOwner, servesUnit, settledSeparately, monthSpanText } from '../../shared/heatingPeriod.ts'
import { extractFromFile, classifyDocType, extractMeterReading, toExtraction, type AskProgressEvent, type AskStats } from './extract.ts'
import { isEInvoiceDocument, readEInvoice, viewEInvoice, type EInvoiceResult } from './eInvoice/index.ts'
import type { PositionInputVat, PositionService } from './eInvoice/toRaw.ts'
import { normalizeAmounts } from './invoiceAmounts.ts'
import { extractFuelInvoice, extractServiceStatement } from './extractHeating.ts'
import { extractReadingList, listPagesOf, READING_LIST_MAX_PAGES } from './extractReadingList.ts'
import { listOllamaModels, findOllama, defaultCandidates, pullOllamaModel } from './ai/ollama.ts'
import { createRecommendations } from './ai/recommendations.ts'
import { listOpenAiModels } from './ai/openai.ts'
import { archiveConnection, bindOldKeys, calendarFeedEnabled, calendarFeedMatches, checkKeyEnvironment, deleteKey, forgetSecretsCache, keyInfo, removeCalendarFeed, renewCalendarFeed, setKey } from './secrets.ts'
import {
  SLOTS, aiFromEnv, applyAiChanges, effectiveAi, fixedFields, isExternalUrl, migrateAi,
  type MigratedSettings,
} from './ai/settings.ts'
import { PRESETS, presetById } from './ai/presets.ts'
import { providerConfig } from './ai/index.ts'
import { isProviderError, reasonOf } from './ai/errors.ts'
import { databaseUnavailable, healthReport, type DatabaseState } from './health.ts'
import { copyDatabase } from './db/databaseFiles.ts'
import { databaseFile, openDatabase, setAsideName, UnfinishedUpdateError, type OpenedDatabase } from './db/open.ts'
import { changeoverWithoutDatabase, replaceFile, runChangeover, type ChangeoverResult } from './db/changeover.ts'
import { acknowledgeNotice, clearNotice, clearUpdateStart, NOTICE_NAME, noticeKey, readNotice, recordNotice, type MigrationNotice } from './db/migrationNotice.ts'
import { connect, loadMigrations, type Database, type Executor } from './db/client.ts'
import { databaseProblem } from './db/errors.ts'
import { archiveChangeOf, ArchiveError, archiveProperty } from './db/archive.ts'
import { archiveOpenItems, handOverProblem, handOverQuestion, isArchived, passesToAcquirer, rentTransferMonth } from '../../shared/archive.ts'
import { localDay } from '../../shared/today.ts'
import type { BankTablePreview } from '../../shared/bankTable.ts'
import { ARCHIVE_REASONS } from './db/schema.ts'
import type { ArchiveReason, FederalState, StoredTenantClaim, TenancyObjection, TenantClaimView, TenantNumberEntry } from '../../shared/types.ts'
import { mayBeDiscardedFrom } from '../../shared/discard.ts'
import { depositReleaseForm, depositReleaseTitle, depositState } from '../../shared/deposit.ts'
import { costPerAreaCsv, costPerAreaReport } from './costPerArea.ts'
import { costPerAreaFilename } from '../../shared/costPerArea.ts'
import { everyClaim, storedClaimDesignation, takesPayment } from '../../shared/claims.ts'
import { RentElsewhereError, RentElsewhereQuestion, rentElsewhereChange, wantsRentElsewhere } from './db/rentElsewhere.ts'
import { readKeysFile } from './api/keys.ts'
import { createAccessKeys } from './api/keysServer.ts'
import { ApiProblem, type Source } from './api/action.ts'
import { HEAD_BYTES, submitReading, submitReceipt, sentFileName, sentFileProblem } from './sendings.ts'
import { apiErrors, apiRouter, apiWrite } from './api/routes.ts'
import { addReading, addReceipt } from './api/writes.ts'
import { onFreshClosed, readClosedHeatingSettlements, readClosedSettlements, readCostItems, readDepositEntries, readMeters, readProperties as readStoredProperties, readReadings, readSettings, readStock, readStoredStock, readTenancies as readStoredTenancies, readUnits as readStoredUnits, readLandlordVatStatus, type Stock, type StoredClosedHeatingSettlement, type StoredClosedSettlement } from './db/read.ts'
import { listEquipment, listProperties, readHeatingPlants, readProperties, readTenancies, readUnits, shownProperty } from './db/readable.ts'
import { lettersFor, letterDoc } from './letter.ts'
import { readInstallationRentLetterTexts, readPropertyRentLetterTexts, saveInstallationRentLetterTexts, savePropertyRentLetterTexts } from './db/rentLetterTexts.ts'
import { readInstallationDemandLetterTexts, readPropertyDemandLetterTexts, saveInstallationDemandLetterTexts, savePropertyDemandLetterTexts } from './db/demandLetterTexts.ts'
import { DEMAND_LETTER_SETS, isDemandLetterKind, parseDemandLetterTexts, type DemandLetterTemplates } from '../../shared/demandLetterTexts.ts'
import { DEFAULT_RENT_LETTER_TEXTS, mergeRentLetterTexts, parseRentLetterTexts } from '../../shared/rentLetterTexts.ts'
import { saveTakenStep, savePropertyPrintLetter, readInstallationLetterTexts, readPropertyLetterTexts, readTenancyLetters, saveInstallationLetterTexts, savePropertyLetterTexts, saveTenancyLetter, readInstallationAdjustRules, readPropertyAdjustRules, saveInstallationAdjustRules, savePropertyAdjustRules, readInstallationLetterDates, readPropertyLetterDates, saveInstallationLetterDates, savePropertyLetterDates } from './db/letters.ts'
import { adjustedCents, adjustFromFor, adjustmentDefault, DEFAULT_LETTER_TEXTS, SETTLEMENT_WORD, isMonthKey, isVatInvoice, lettersOf, OFFSET_BENEFITS_CONFIRMATION, OFFSET_BENEFITS_EXCLUDED, parseLetterAdjustment, parseLetterTexts } from '../../shared/letter.ts'
import { effectiveAdjustRules, parseAdjustRules } from '../../shared/adjustRules.ts'
import { effectiveLetterDates, parseLetterDates } from '../../shared/letterDates.ts'
import { readInstallationDesign, readPropertyDesign, referencedDesignFiles, saveInstallationDesign, savePropertyDesign } from './db/letterDesign.ts'
import { LETTER_DESIGN_LIMITS, LIMIT_TEXT, MIME_TYPES, designFileType, isDesignFileName, letterDesignFiles } from '../../shared/letterDesign.ts'
import { LetterDesignError, archivedDesignProblem, designDir, designFilePath, designFilesOnDisk, nextDesign, parseDesignRequest, prepareDesignFiles, presentDesign, removeUnreferenced, writeDesignFiles } from './letterDesign.ts'
import {
  closeHeatingSettlement, findClosedHeatingSettlement, heatingSettlementHistory, reopenHeatingSettlement, separateHeatingSettlements, separateHeatingSettlementsOf, setHeatingSentAt,
} from './db/heatingSettlements.ts'
import {
  changeTenant, closeSettlement, createEntity, DepositHoldError, rulesForProperty, insertPayments, createProperty, createReading, ContractError, smallRepairDroppedText, CrossPropertyError, LocalRentError, LetterInputError, RentDataError, findClosedSettlement, HeatingError, PaidOnQuestion, PaymentError, ServicePeriodQuestion, SpreadQuestion, TaxYearQuestion, PeriodConflict, PeriodError, StaleRecordError, StaleTenancyError, invoiceFilesInUse, previewCostItemSplit, closedCommercialParts, saveCostItemSplit, setCostItemsInputVat, bulkCostItems, deleteCostItems, CostBulkError, COST_BULK_MAX, insertReadings, readingRefusal, paymentRefusal, unitRefusal, writeTableUnits, insertTenancies, tenancyRefusal,
  findEntity, listProperties as listStoredProperties, patchTenancyIn, propertyContents, propertyInUseText, propertyReceiptsText, PROPERTY_LAST_TEXT, removeEntity, removeProperty, reopenSettlement, setSentAt, settlementDesignationProblem, claimDesignationProblem, settlementHistory, updateEntity, updateProperty, setPaidPrepayments,
  TenantChangeError, unitDependents, writeSettings, writeSettingsIn, nullableBoolean, nullableLine, seenPartChanged, type CollectionName, tenancySmallRepairCounts,
  requireUnchanged, insertCostItems, previewCostItem,
} from './db/repository.ts'
import { recordMark } from '../../shared/recordMark.ts'
import { MeterRestError } from './db/meterRest.ts'
import { CaptureQuestion, removeInterimGap, saveDistribution, saveInterimGap, SelfItemsError, setUpSelf } from './db/heatingSelf.ts'
import { saveHeatingInfo, saveHeatingRules } from './db/heatingInfo.ts'
import { monthlyInfoView, saveMonthlyInfoRow } from './db/monthlyInfo.ts'
import { bookOffsets, dropOffsetPayments, frozenOffsets, offsetChangedText, offsetChangesOf, openBaseRentReader, planOffsets, stockAsOf, type OffsetChange } from './letterOffset.ts'
import { offsetPaymentDocs, offsetPaymentIds, offsetPaymentsOf } from './db/letterOffsets.ts'
import { createRefund, listRefunds, removeRefund, updateRefund } from './db/co2Refunds.ts'
import type { MatchContext } from './bank/match.ts'
import type { OpenSettlement, RentAccount } from './bank/settlementMatch.ts'
import { supplementDesignation, claimsOfStock, settlementClaimsView, settlementVatInYear, withArrearsOffsets } from './settlementClaims.ts'
import { laterPrepayments } from './laterPrepayments.ts'
import { designationChangesNothing } from './bank/monthEffect.ts'
import { applyBankImport, applyBankLinks, BankError, readBankAccounts, readBankState, readBankStock, readTenancyPayers, removeBankAccount, removeBankImport, removeBankLink, removeRefusedStatement, removeTenancyPayer, setForeignDayDone, setTransactionAside, updateBankAccount } from './db/bank.ts'
import { linkToken, parseLinkDecisions, planBankLinks, type LinkDecision, type LinkPlan } from './bank/linkPlan.ts'
import { decisionsOf, importToken, planBankImport, type ImportPlan } from './bank/importPlan.ts'
import { isTableFile, looksLikeBankFile, MAX_ZIP_TOTAL_BYTES, readBankFile } from './bank/read.ts'
import { OTHERS_READ } from './bank/statement.ts'
import { bankAccountChoices, bankTableDecisionsOf, readBankTable } from './bank/table.ts'
import { suggestForQuestion } from './bank/importSuggest.ts'
import { csvTemplate, MAX_TABLE_BYTES, readCsv } from './tableImport/csv.ts'
import { hasTwoTariffMeter, planReadingImport, READING_TEMPLATE, READING_TEMPLATE_TWO_TARIFFS, readingDecisionsOf, readingImportTitle, readingImportToken, readingTableProblem, type ReadingImportPlan } from './tableImport/readingImport.ts'
import { closedForReadings, closedHeatingOf } from './tableImport/closedReadings.ts'
import { heatingClosedForTenancy } from './tableImport/heatingClosed.ts'
import { planTenancyImport, TENANCY_TEMPLATE, tenancyDecisionsOf, tenancyImportTitle, tenancyImportToken, tenancyTableProblem, type TenancyImportPlan } from './tableImport/tenancyImport.ts'
import { allNonResidential, UPCOMING_HORIZON_DAYS, unsentHeatingSettlements, upcomingDeadlines, type UpcomingInput } from './upcomingDeadlines.ts'
import { CALENDAR_HORIZON_DAYS, calendarText, type CalendarEntry } from './calendar.ts'
import { backupStatus, createBackupMark } from './backupMark.ts'
import { isCalendarDay } from '../../shared/calendarDay.ts'
import { impossibleDays, impossibleDaysNote, storedDays } from './db/calendarDays.ts'
import { refuseImpossibleDays } from './dayGuard.ts'
import { writable } from './paths.ts'
import { planTaxDocuments, takesUnassignedDocuments } from './taxDocuments.ts'
import { raiseSerialCounter, serialFloor } from './db/serials.ts'
import { planArchiveZip, viewOf, type ArchiveView } from './archiveZip.ts'
import type { ArchiveInput } from '../../shared/archiveTree.ts'
import { runSearch } from './search.ts'
import { readSearchIndex } from './searchIndex.ts'
import { SEARCH_MAX_LENGTH } from '../../shared/search.ts'
import { readLandlordVatSteps, readTaxIdentifier, VAT_CONVERSION, VatDataError } from './db/vatData.ts'
import { conversionContext, planConversion, skippedReason, type ConvertPlan } from '../../shared/vatConvert.ts'
import { requireSettingsStatusConfirmed } from './db/vatStatusGuard.ts'
import { clearLockedPending, keepLockedPending, keepLockedRows, keptNotes, type LockedRows, lockedCount, lockedRows, NO_LOCKED_ROWS, readLockedPending } from './retention.ts'
import { fileLetters, insertFreeLetterTemplate, listFiledLetters, listFreeLetterTemplates, listTenantNames, SameLetterQuestion, NO_FREE_LETTER_TEMPLATE, readFiledLetter, removeFreeLetterTemplate, updateFreeLetterTemplate } from './db/freeLetters.ts'
import { insertReportView, listReportViews, NO_REPORT_VIEW, removeReportView, ReportViewError, updateReportView } from './db/reportViews.ts'
import type { ContractorBatchResult } from '../../shared/contractors.ts'
import type { ContractorImportPlan, ContractorImportPreview } from '../../shared/contractorImport.ts'
import { hasVatTenancyIn } from '../../shared/vat.ts'
import { PAYMENT_TABLE, PAYMENT_TEMPLATE, paymentDecisionsOf, paymentImportSentence, paymentImportTitle, paymentImportToken, planPaymentImport, type PaymentImportPlan } from './tableImport/paymentImport.ts'
import type { PaymentImportPreview } from '../../shared/paymentImport.ts'
import { planUnitImport, UNIT_TABLE, UNIT_TEMPLATE, unitDecisionsOf, unitImportTitle, unitImportToken, type UnitImportPlan } from './tableImport/unitImport.ts'
import type { UnitImportPreview } from '../../shared/unitImport.ts'
import { rejectedText } from '../../shared/tableImport.ts'
import { COST_TABLE, COST_TEMPLATE, costDecisionsOf, costImportSentence, costImportTitle, costImportToken, planCostImport, type CostImportPlan } from './tableImport/costImport.ts'
import type { CostImportPreview } from '../../shared/costImport.ts'
import { CONTRACTOR_SPLIT, CONTRACTOR_TABLE, CONTRACTOR_TEMPLATE, contractorDecisionsOf, contractorImportTitle, contractorImportToken, planContractorImport } from './tableImport/contractorImport.ts'
import { extractVendorAddress } from './extractVendorAddress.ts'
import { contractorInvoices, sellerAddressOf } from './contractorInvoices.ts'
import { insertContractor, invoiceNumbersOfWork, listContractors, NO_CONTRACTOR, readContractorList, removeContractor, updateContractor, writeContractorBatch } from './db/contractors.ts'
import { completeReminder, insertReminder, listReminders, NO_REMINDER, ReminderError, removeReminder, updateReminder } from './db/customReminders.ts'
import { DutySettingError, lastDoneOfBody, listDutySettings, recordLastDone, saveDutySetting } from './db/dutySettings.ts'
import { isEquipmentKind } from '../../shared/equipment.ts'
import { byNextDue, propertyDuties } from './duties.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import { costsByUnit, costsByUnitCsv } from './costsByUnit.ts'
import { maintenanceHistory, maintenanceHistoryCsv } from './maintenanceHistory.ts'
import { maintenanceFilename } from '../../shared/maintenanceHistory.ts'
import { WASTE_COUNT_DAY_DEFAULT, wasteReport, wasteReportCsv } from './wasteReport.ts'
import { wasteReportFilename } from '../../shared/wasteReport.ts'
import { rentHistoryCsv, rentHistoryReport } from './rentHistory.ts'
import { quotedCategories, REOPEN_WITH_SUPPLEMENT } from '../../shared/supplement.ts'
import { parseReservations, reservationParagraph } from '../../shared/reservation.ts'
import { rentHistoryFilename } from '../../shared/rentHistory.ts'
import { insertWork, listWorks, NO_WORK, removeWork, updateWork, workDoneOf, WorkError } from './db/works.ts'
import { deleteUnitFeature, listUnitFeatures, renameUnitFeature, UnitFeatureError } from './db/unitFeatures.ts'
import { DamageError, insertDamage, listDamages, NO_DAMAGE, removeDamage, updateDamage } from './db/damages.ts'
import { carryItemFinancing, listItemFinancing, removeItemFinancing, saveItemFinancing } from './db/itemFinancing.ts'
import { allLoans, attachLoanFile, detachLoanFile, filesAtLoans, insertLoan, insertLoanRepayment, listLoans, LoanError, loanFileProperties, loanLinksByFile, NO_LOAN, propertiesOfLoan, RECEIPT_AT_LOAN, removeLoan, removeLoanRepayment, removeLoanYear, saveLoanYear, updateLoan, updateLoanRepayment } from './db/loans.ts'
import { loanFileTitle } from '../../shared/archiveTree.ts'
import { loanPropertiesOfYear } from '../../shared/loanShares.ts'
import { isFullDay } from '../../shared/equipment.ts'
import { loanPropertyIds } from '../../shared/loans.ts'
import type { Loan, MissingFile, UploadLoanLink } from '../../shared/types.ts'
import { andList } from '../../shared/wording.ts'
import { acquisitionRelatedSum } from './taxAcquisition.ts'
import { EquipmentError, insertEquipment, insertSmokeAlarms, listEquipment as listStoredEquipment, NO_EQUIPMENT, removeEquipment, renewEquipment, updateEquipment } from './db/equipment.ts'
import { createFolder, documentsOnRemovalOf, FolderError, keepDocumentsOfTenancy, keepDocumentsOfUnit, NO_FOLDER, placeDocument, readFolders, removeFolder, tenancyDocumentCounts, updateFolder, uploadFolderOf } from './db/folders.ts'
import { allDocuments, attachGeneratedFile, DocumentError, fileGenerated, type DocumentFile, insertDocument, listDocuments, NO_DOCUMENT, prepareDocument, readDocument, removeDocument, resolveSubject, updateDocument } from './db/documents.ts'
import { contentDisposition, DOCUMENT_MAX_BYTES, DOCUMENT_SCRIPT_REFUSAL, documentFileName, documentFilesOnDisk, documentPath, documentResponseType, documentsDir, isDocumentFileName, refusesDocumentType } from './documents.ts'
import { saveClaimNumber, saveClaimNumbers } from './db/claimNumbers.ts'
import { mergeTenantClaim, NO_TENANT_CLAIM, readStoredTenantClaims, removeTenantClaim, TenantClaimError, writeTenantClaim } from './db/tenantClaims.ts'
import { InstallmentError, mergeInstallmentPlan, NO_INSTALLMENT_PLAN, readInstallmentPlans, removeInstallmentPlan, writeInstallmentPlan } from './db/installments.ts'
import { planViews, rateProposalOf, withClaimInstallments, withInstallments } from './installments.ts'
import { createDepositEntry, DepositError, depositStatements, insertTablePayments, listDepositEntries, type OpenClaimInfo, moveToDeposit, removeDepositEntry, updateDepositEntry, withoutBoundDeposits } from './db/deposits.ts'
import { heatingPeriodViews, removeCo2Statement, saveCo2Statement, saveDhwTemperature, saveHotWater } from './db/co2.ts'
import { saveServiceValues } from './db/serviceValues.ts'
import { removeEstimate, saveEstimate } from './db/heatingEstimates.ts'
import { co2SheetFor } from './co2Sheet.ts'
import { heatingPeriodOf, plantContext } from './db/heatingPeriodContext.ts'
import { LawOverrideError, lawOverrideSlots, readLawOverrides, removeLawOverride, saveLawOverride } from './db/lawOverrides.ts'
import { removeStock, saveStock } from './db/fuelStock.ts'
import { createDelivery, createEstimates, freezeFuelCarries, fuelGapQuestions, listDegreeDays, listDeliveries, reassignCredit, removeDelivery, saveDegreeDays, unfreezeFuelCarries, updateDelivery } from './db/fuel.ts'
import { assignableHeatingItems, createHeatingPlant, heatingPlantOpenItems, heatingPlantRemovalBlock, heatingSystemRefusal, listHeatingPlants, splitRefusal, removeHeatingPlant, replaceHeatingPlant, updateHeatingPlant, type PlantRemoval } from './db/heating.ts'
import { bookOperatingPower, OperatingPowerQuestion } from './db/operatingPower.ts'
import { applyHeatingPeriodChange, previewHeatingPeriodChange } from './db/heatingPeriodChange.ts'
import { serverDay, serverNow, testTodayOf } from './testToday.ts'
import { applySeparate, previewSeparate } from './db/separateSettlement.ts'
import { applyPeriodChange, previewPeriodChange } from './db/periodChange.ts'
import {
  ARCHIVE_DB_NAME, ARCHIVE_INFO_NAME, DB_BEFORE_RESTORE,
  archiveDatabaseProblem, archiveInfoText, missingFilesOf, originText, stripJournal, writeDatabaseSnapshot, type ArchiveMissing,
} from './db/backup.ts'
import { findingsText, validateDb } from './legacy/validate.ts'
import { createUpdateChecker, forOtherDevice, mayAskGitHub, UPDATE_URL } from './update.ts'
import { APP_VERSION, IN_WINDOW, PARENT_PORT, RUNTIME, STANDALONE } from './version.ts'
import { routePath } from './routePath.ts'
import { ciSet } from './ci.ts'
import { acceptOpenWith, asBrowserId, browserPlan, findBrowsers, launchBrowser, systemProbe, usableBrowserEnv } from './browser.ts'
import { DEFAULT_PORTS, findTwin, removeRunFile, RUN_FILE, SILENT_WAIT_MS, twinMessage, writeRunFile, type Self } from './instanceGuard.ts'
import { checkRequest, guardPolicy, originHostRefusal } from './requestGuard.ts'
import { authSetting, fromThisComputer as fromThisComputerAt, readEnvPassword } from './access.ts'
import { createProxyTrust } from './trustProxy.ts'
import { createAccess } from './accessServer.ts'
import { createDualServer } from './dualPort.ts'
import { ensureCertificate, readCertificate } from './tls.ts'
import { hasStock, locationsFile, recordDataLocation, shouldRecord } from './dataLocations.ts'
import {
  ADOPT_UNCHANGED, classifyChoice, damagedStockText, placeOf, copyErrorText, copyMismatch, describeCandidate, earlyMietfuchs, searchDirsFromEnv, markStock, stockChanged, memoByStamp, copyAndHash, writePending, readPending, clearPending, switchedOver, type StockMark, fixedPlaces, folderFromChoice, liveDataDir, movedAwayMessage, movedDate, originalCounts, readDecision,
  readMovedMarker, relocationHome, rememberedFolders, runningFor, samePath, searchProgramFolders, searchRoots, stockKind,
  writeDecision, writeMovedMarker, type CandidateInfo, type FileSize, type MovedMarker,
} from './relocation.ts'
import { filesInScope, type UploadScope } from './uploadScope.ts'
import { stockStateOf } from './db/stockCache.ts'
import { BANK_FILE_TEXT, SCRIPT_REFUSAL, UPLOAD_MAX_BYTES, carriesScript, describeFile, describeFolder, hashFile, listedUploads, mimeTypeOf, servedTypeOf, sha256Of as sha256OfBuffer, storedNameOf, storedTypeOf, uploadedAtOf } from './uploads.ts'
import { acceptIban, IbanRefusal } from './iban.ts'
import { IBAN_LABELS } from '../../shared/iban.ts'
import { roomView } from '../../shared/rooms.ts'
import { unitsAsBilled } from './kernel/roomAreas.ts'
import { filterOverview, frozenOverviewOf, heatingRows, mergeRows, operatingRows, overviewCsv, overviewFilename, overviewOf, overviewPart, type RowContext, type TenancyEnd } from './tenantOverview.ts'
import { resultHistoryCsv, resultHistoryReport } from './resultHistory.ts'
import { resultHistoryFilename } from '../../shared/resultHistory.ts'
import type { OverviewPart, OverviewRow, OverviewSettledRow, OverviewState } from '../../shared/tenantOverview.ts'
import { exportFilename, frozenExportable, settlementExportCsv, settlementExportJson, type ExportableSettlement } from './settlementExport.ts'
import { derivedTaxLines, incomeCsv, partsBySource, planTaxArchive, taxArchiveItems } from './taxReceipts.ts'
import { carriesStock, createPriorVersion, mayCreatePriorVersion, PRIOR_CHECK_INTERVAL_MS, PRIOR_DIR, priorVersionsBlocked } from './db/priorVersions.ts'
import { assessments as assessmentsTable, BANK_SET_ASIDE, bankTransactionLinks, bankTransactions as bankTransactionsTable, changeGroups, costItems as costItemsTable, payments as paymentsTable, properties as propertiesTable, tenancies as tenanciesTable, units as unitsTable, uploads as uploadsTable } from './db/schema.ts'
import { isJournalKind, journalGroup, listJournal, pruneJournal, retitleCurrentGroup, unjournaled, type JournalBarrier } from './db/journal.ts'
import { applyRevert, consentSnapshot, isRevertMode, previewRevert, restoreConsent, RevertRefused, type ConsentSnapshot, type RevertPreview } from './db/revert.ts'
import { cleanSnapshots, interleaveSnapshots, listSnapshots, parseSnapshotName, snapshotFile, snapshotLastGroup, type SnapshotNotice, type SnapshotPoint } from './db/snapshots.ts'
import { previewSnapshot, snapshotToken, type SnapshotPreview } from './db/snapshotPreview.ts'
import { releaseStepsOf } from './db/releaseSteps.ts'
import { count, eq, sql } from 'drizzle-orm'
import { reconcileFiles, trashKeep } from './db/fileRefs.ts'
import { cleanTrash, danglingLinkToTrash, FILE_STORES, moveToTrash, trashDir, type FileStore } from './trash.ts'
import { dataAccess } from './dataAccess.ts'
import { bodyObject, inRequest, isObject, requestScope, RouteProblem } from './requestContext.ts'
import { COLLECTIONS, periodOf, propertyOf, propertyOfRecord, requireInProperty, requireReferenceInProperty, requireReferencesInProperty, type OwnedKind } from './requestProperty.ts'
import { IN_BUNDLE } from './bundle.ts'
import { openClientPack } from './clientPack.ts'
import { spaFallback, SPA_PATHS } from './spaFallback.ts'
import { diskAssets, gzipAssets, packedAssets } from './clientGzip.ts'
import { describeMissing, driveDoubtful, removeMissing, type MissingRow } from './db/missingFiles.ts'
import { FolderUnreadable, NAMED_FILES, folderFiles, isLost, namedFiles, type FolderFiles } from './folderFiles.ts'
import { documentArchive, unlistedUploads, waitingDirOf } from './documentArchive.ts'
import { archiveSource, fetchedByUpload, fetchedRows, keepFetched, type FetchedDocument } from './db/fetchedDocuments.ts'
import { forgetUpload, placeUpload, recordIfMissing, recordUpload, rowOf, uploadRows, type Placement, type UploadRow } from './db/uploads.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
// Liegt im eigenen Datenordner ein Vermerk (#517), ist er ins Programmfenster umgezogen: Diese Fassung zeigt ihn nur noch
// an, Schreibrouten antworten mit 423 (siehe „Umzug ins Programmfenster“ unten).
const MOVED_AWAY: MovedMarker | null = readMovedMarker(DATA_DIR)
// Umgezogen, beim Start oder seither (ein anderes Fenster hat die Daten übernommen, während diese Fassung läuft)
const movedNow = (): boolean => (MOVED_AWAY ?? readMovedMarker(DATA_DIR)) !== null

// Content-Security-Policy der Oberfläche (#517, Durchsicht): nur Skripte vom eigenen Ursprung (der Build von Vite hat
// kein Skript in der index.html), WebAssembly für die Dekoder von pdf.js (JBIG2, JPEG 2000), keine Plugins, keine
// fremde Basis-Adresse und nicht in fremden Rahmen. Bilder, Stile und Verbindungen bleiben frei: Vorschaubilder kommen
// als data:-Adressen, React setzt Stile am Element. Sie gilt für jede Antwort außer unter /uploads (Belege haben
// `sandbox`), auch für /api: Dort schadet sie JSON nicht, und /API/… (Express unterscheidet Groß und Klein nicht, die
// Auslieferung der Seite unten schon) bekäme sonst die index.html ohne sie (Durchsicht). Beim Entwickeln liefert Vite
// die Seite, ohne diesen Header. Gesetzt vor allem anderen, damit jede Route und jede Ablehnung ihn trägt.
const APP_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"
app.use((req, res, next) => {
  if (!/^\/uploads(\/|$)/i.test(req.path)) res.setHeader('Content-Security-Policy', APP_CSP)
  next()
})

// Host und Origin prüfen (#517), vor allem anderen, auch vor dem Lesen des Rumpfs; die Gründe stehen in
// requestGuard.ts. Ohne NKA_ALLOWED_HOSTS in Docker und npm aus.
const GUARD = guardPolicy(RUNTIME, process.env)
app.use((req, res, next) => {
  const header = (name: string): string | undefined => {
    const value = req.headers[name]
    return Array.isArray(value) ? value[0] : value
  }
  const reason = checkRequest({ method: req.method, host: header('host'), origin: header('origin'), secFetchSite: header('sec-fetch-site') }, GUARD)
  if (reason) return void res.status(403).type('text/plain; charset=utf-8').send(reason)
  next()
})
// Anmeldung (#528): Lauscht Mietfuchs nicht nur auf diesem Rechner, braucht jede Anfrage an Daten, Belege und Beenden
// eine Sitzung (accessServer.ts, Regeln in server/src/CLAUDE.md „Anmeldung“). Vor dem Vermerk „umgezogen“, damit die
// Anmeldung auch dort geht, und vor `express.json()`, damit ungeprüfte Rümpfe nicht gelesen werden. Der Zustand entsteht
// beim Start (`ACCESS.start` vor dem Öffnen der Datenbank); bis dahin wartet jede Anfrage.
const AUTH_SETTING = authSetting(process.env)
// Der Fensterschlüssel (#528) gilt nur im Fenster; gelesen und aus der Umgebung genommen, damit ihn kein Kindprozess erbt.
// In der Umgebung des Prozesses selbst (/proc/<pid>/environ) bleibt er für denselben Benutzer lesbar: hingenommen, der
// liest auch die Datenbank.
const WINDOW_KEY = process.env.NKA_WINDOW_KEY?.trim() || null
delete process.env.NKA_WINDOW_KEY
// Passwort aus der Umgebung (#528), ebenso gelesen und aus der Umgebung genommen
const ENV_PASSWORD = readEnvPassword(process.env, (file) => fs.readFileSync(file, 'utf8'))
delete process.env.NKA_PASSWORD
delete process.env.NKA_PASSWORD_FILE
// NKA_TRUST_PROXY (#528, Kopplung über einen Proxy): ein ungültiger Eintrag gilt nicht und steht auf der Fehlerausgabe;
// Namen werden erst bei der ersten Anfrage mit Proxy-Kopfzeilen aufgelöst (Caddy startet nach Mietfuchs)
const PROXY_TRUST = createProxyTrust(process.env.NKA_TRUST_PROXY, { logError: (line) => console.error(line) })
for (const line of PROXY_TRUST.problems) console.error(line)
const ACCESS = createAccess({
  dataDir: DATA_DIR,
  host: process.env.NKA_HOST,
  setting: typeof AUTH_SETTING === 'string' ? AUTH_SETTING : 'on',
  allowedHosts: process.env.NKA_ALLOWED_HOSTS,
  runtime: RUNTIME,
  inWindow: IN_WINDOW,
  windowKey: WINDOW_KEY,
  envPassword: ENV_PASSWORD,
  version: APP_VERSION,
  trustProxy: PROXY_TRUST,
  originRefusal: (hostname) => originHostRefusal(hostname, GUARD),
  // Erst beim Zurücksetzen gerufen, also nach dem Anlegen von ACCESS_KEYS
  removeAccessKeys: () => ACCESS_KEYS.removeAll(),
  // Testgriff: verkürzt die Gültigkeit eines Kopplungscodes (sonst 10 Minuten); das Fenster löscht NKA_TEST_*
  ...(Number(process.env.NKA_TEST_PAIRING_SECONDS) > 0 ? { pairingSeconds: Number(process.env.NKA_TEST_PAIRING_SECONDS) } : {}),
  // Testgriff (#774): wie lang eine Minute der Abmeldezeit dauert, damit eine Prüfung im Browser nicht 15 Minuten wartet
  ...(Number(process.env.NKA_TEST_SESSION_MINUTE_MS) > 0 ? { sessionMinuteMs: Number(process.env.NKA_TEST_SESSION_MINUTE_MS) } : {}),
  // Das Zertifikat kommt erst unten (vor dem Binden gelesen oder danach erzeugt) über `useTls`
  tls: null,
})
app.use(ACCESS.middleware)
// Schnittstelle für andere Programme (#1244): die Tür unmittelbar nach der Anmeldung, damit jeder Weg nach /api/v1 durch sie
// führt und kein ungeprüfter Rumpf gelesen wird
const ACCESS_KEYS = createAccessKeys({
  dataDir: DATA_DIR,
  today: () => today(),
  mayManage: ACCESS.mayManageKeys,
  atThisComputer: (req) => !IN_WINDOW || fromThisComputer(req),
  ownPageRefusal: ACCESS.ownPageRefusal,
  writeProtected: ACCESS.writeProtected,
  movedAway: () => (MOVED_AWAY ?? readMovedMarker(DATA_DIR)) !== null,
  propertyIds: async () => (await readData(readProperties)).map((p) => p.id),
})
app.use('/api/v1', ACCESS_KEYS.door)
ACCESS.install(app)
// Ein umgezogener Datenordner (#517, Vermerk `umgezogen.json`): ansehen ja, ändern nein. Jede Anfrage, die etwas
// ändern könnte, bekommt den Satz mit dem neuen Ort; nur Beenden und die Frage nach Updates bleiben.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  // In jeder Schreibweise, die Express auf diese Routen bringt (#585)
  if (['/api/quit', '/api/update/check'].includes(routePath(req.path))) return next()
  // Je Anfrage gelesen, nicht nur beim Start: Zieht das Fenster die Daten um, während diese Fassung läuft, gilt der
  // Vermerk ab sofort (Durchsicht D5).
  const moved = MOVED_AWAY ?? readMovedMarker(DATA_DIR)
  if (!moved) return next()
  req.resume()
  res.status(423).json({ error: movedAwayMessage(moved), moved })
})
// Mehrere Belege auf einmal löschen (#974) nennt bis zu 1000 Namen; lange Namen sind dann mehr als die 100 kB, die
// express.json() sonst annimmt. Nur diese Route bekommt mehr, an derselben Stelle wie das allgemeine Lesen.
app.use('/api/uploads/delete', express.json({ limit: '1mb' }))
// Ebenso mehrere Kostenpositionen (#1012): bis zu 1000 Kennungen mit ihrem Stand als Prüfwert.
app.use(['/api/cost-items/bulk', '/api/cost-items/delete'], express.json({ limit: '1mb' }))
// Mehrere Dienstleister auf einmal (#1277): bis zu 5.000 mit Anschrift
app.use('/api/contractors/batch', express.json({ limit: '4mb' }))
// Briefe an mehrere Mieter (#1227): bis zu 500 fertige Briefe in einem Lauf.
app.use('/api/letters', express.json({ limit: FREE_LETTER_REQUEST_LIMIT }))
app.use(express.json())

// Die laufende Anfrage für den Verlauf (requestContext.ts), erst nach `express.json()`
app.use(inRequest)
// Ein Datum, das es nicht gibt, kommt in keine Route (#1363). Die Schnittstelle /api/v1 prüft im eigenen Format.
app.use('/api', refuseImpossibleDays((days) => readData((db) => storedDays(db, days))))

// ---------- Kleine Helfer ----------
// Die Meldung eines geworfenen Fehlers, wie zuvor `String(err.message || err)`. In einem catch
// ist der Fehler `unknown`: Wer wirft, bestimmt, was ankommt.
const messageOf = (err: unknown): string => {
  // Ein Fehler der Datenbank nie roh (#758): Drizzles Meldung trägt SQL und Werte, SQLite meldet „database is locked“
  const known = databaseProblem(err)
  if (known) return known.message
  const message = isObject(err) && typeof err.message === 'string' ? err.message : ''
  return message || String(err)
}

// Fehler aus ai/settings.ts und secrets.ts tragen ein `status` für die Antwort der Route (dort
// mit Object.assign an den Error gehängt). Fehlt es, bleibt es wie bisher bei 500.
const statusOf = (err: unknown): number => (isObject(err) && typeof err.status === 'number' ? err.status : 500)

// Mit upload.fields() ist `req.files` ein Objekt je Feldname; die Listenform entsteht nur bei
// upload.array(), das hier niemand benutzt. Diese Sicht hält den Zugriff typisiert.
const filesOf = (req: Request): Record<string, Express.Multer.File[]> =>
  req.files && !Array.isArray(req.files) ? req.files : {}

// Belege landen im Belegordner auf der Platte. Seitenbilder, die der Browser aus einem
// gescannten PDF rendert (Feld `pages`), braucht nur die KI-Auswertung: Sie bleiben im
// Arbeitsspeicher und tauchen nie im Belegordner auf.
let lastStamp = 0
const diskStore = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => {
    // Nie zweimal derselbe: Zwei Programme schicken gleichnamige Dateien auch in derselben Millisekunde (#1247)
    lastStamp = Math.max(Date.now(), lastStamp + 1)
    cb(null, storedNameOf(file.originalname, lastStamp))
  },
})
const memoryStore = multer.memoryStorage()
// Seitenbilder und das XML einer E-Rechnung aus einem PDF (#189) braucht nur die Auswertung: Arbeitsspeicher, nie der Ordner.
const IN_MEMORY_FIELDS = new Set(['pages', 'eInvoiceXml'])
const storageFor = (file: Express.Multer.File): multer.StorageEngine => (IN_MEMORY_FIELDS.has(file.fieldname) ? memoryStore : diskStore)
// Die Routen, auf denen ein Beleg eine E-Rechnung als XML-Datei sein darf (#189). Die Heizrouten nicht: Dort liest nur die KI.
const E_INVOICE_XML_ROUTES = new Set(['/api/upload', '/api/intake', '/api/extract', '/api/v1/receipts'])
const upload = multer({
  storage: {
    _handleFile: (req, file, cb) => storageFor(file)._handleFile(req, file, cb),
    _removeFile: (req, file, cb) => storageFor(file)._removeFile(req, file, cb),
  },
  limits: { fileSize: UPLOAD_MAX_BYTES },
  // Kein Beleg, der Skript tragen kann (#517, uploads.ts). Abgelehnt wird, bevor etwas auf die Platte kommt. Seitenbilder
  // (Feld `pages`) bleiben im Arbeitsspeicher und werden nie ausgeliefert; was kein Bild ist, übergeht die Auswertung
  // wie bisher (api-ki-beleg.test.ts).
  fileFilter: (req, file, cb) => {
    // `eInvoiceXml` ist XML, wird aber nie gespeichert oder ausgeliefert, nur gelesen (eInvoice/, ohne Entitäten).
    // Eine E-Rechnung als XML-Datei lässt der Filter nur auf den Routen der Belege durch; den Inhalt prüft `checkXmlReceipt`.
    // `routePath`: Express nimmt die Route auch als /API/Upload oder /api/upload/ an (#585)
    if (routePath(req.path) === '/api/v1/receipts') file.originalname = sentFileName(file.originalname)
    const eInvoiceXml = file.fieldname === 'file' && E_INVOICE_XML_ROUTES.has(routePath(req.path))
    if (!IN_MEMORY_FIELDS.has(file.fieldname) && carriesScript(file.originalname, file.mimetype, { eInvoiceXml })) cb(new RouteProblem(400, SCRIPT_REFUSAL))
    else cb(null, true)
  },
  // Browser schicken Dateinamen als UTF-8. Mit dem Standard latin1 zerfiel „Müll.pdf“ zu
  // „M__ll.pdf“, weil jedes Byte des Umlauts einzeln ersetzt wurde.
  defParamCharset: 'utf8',
})

// Beleg plus Material für die KI-Auswertung: höchstens vier Seitenbilder (so viele rendert
// der Browser) und die Textebene im Feld `pdfText`.
const MAX_PAGES = 4
// Echte Seitenbilder sind deutlich unter 1 MB. Die Grenze hält den Arbeitsspeicher klein, denn
// Seitenbilder werden dort gehalten und für Ollama noch einmal als Base64 kopiert.
const PAGE_MAX_BYTES = 5 * 1024 * 1024
// Ein hochgeladener Beleg, wie die Routen ihn weiterreichen. Name und Pfad nimmt `storedUpload` nicht
// ungeprüft von multer, sondern bildet den Pfad aus dem Namen im Belegordner neu (siehe dort).
type StoredUpload = { path: string, filename: string, originalname: string, mimetype: string, size: number }

// Den Namen vergibt diskStore selbst (Zeitstempel, Filter ohne Schrägstriche), und `destination` ist fest
// der Belegordner; ein Ausbruch ist also heute nicht möglich. Trotzdem wird der Pfad hier aus dem Namen neu
// gebildet und nur ein reiner Dateiname angenommen: So hängt jeder Zugriff auf die Platte an dieser einen
// Prüfung und nicht daran, dass multer und der Filter oben so bleiben (CodeQL js/path-injection). Ein Name,
// der keiner ist, ergibt `null`, als wäre nichts hochgeladen.
function storedUpload(file: Express.Multer.File | undefined): StoredUpload | null {
  if (!file) return null
  const name = path.basename(file.filename)
  if (name !== file.filename || name === '' || name === '.' || name === '..') return null
  return { path: path.join(UPLOAD_DIR, name), filename: name, originalname: file.originalname, mimetype: file.mimetype, size: file.size }
}

// Eine schon abgelegte Datei wieder entfernen, wenn die Anfrage abgelehnt wird
function dropUpload(req: Request): void {
  const file = storedUpload(req.file)
  if (file) fs.rmSync(file.path, { force: true })
}

// Belege eines anderen Programms (#1247), die Datenbank liegt auf derselben Platte: Ist sie voll, speichert auch die Oberfläche
// nichts mehr. Geprüft, bevor der Rumpf gelesen wird; kennt das System den freien Platz nicht, geht es weiter.
const STORAGE_RESERVE_BYTES = 500 * 1024 * 1024 + UPLOAD_MAX_BYTES
function keepStorageFree(_req: Request, _res: Response, next: NextFunction): void {
  const free = freeBytes(UPLOAD_DIR)
  if (free === null || free >= STORAGE_RESERVE_BYTES) return next()
  next(new ApiProblem(507, `Auf dem Datenträger des Datenordners ist zu wenig Platz (unter ${STORAGE_RESERVE_BYTES / 1024 ** 2} MB frei). Bitte schaffen Sie Platz, danach nimmt Mietfuchs wieder Belege an.`, 'storageFull'))
}
async function checkSentFile(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const file = storedUpload(req.file)
  if (!file || !req.file) return next()
  const handle = await fs.promises.open(file.path)
  let head: Buffer
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    head = buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
  const problem = sentFileProblem(file.filename, head)
  // Die Art kommt aus dem geprüften Inhalt; viele Programme schicken nur `application/octet-stream`
  if (problem === null) req.file.mimetype = mimeTypeOf(file.filename)
  else dropUpload(req)
  next(problem === null ? undefined : new ApiProblem(400, problem))
}

const checkPageSizes = (req: Request, res: Response, next: NextFunction): void => {
  if (!(filesOf(req).pages ?? []).some((p) => p.size > PAGE_MAX_BYTES)) return next()
  // Der Beleg liegt da schon auf der Platte: wieder entfernen, sonst bliebe ein Rest im Archiv
  const file = storedUpload(filesOf(req).file?.[0])
  if (file) fs.rmSync(file.path, { force: true })
  res.status(400).json({ error: 'Ein Seitenbild ist größer als 5 MB.' })
}
// Eine XML-Datei als Beleg (#189) bleibt nur liegen, wenn sie eine E-Rechnung ist. multer entscheidet vor dem Schreiben
// ohne Inhalt; hier wird der Inhalt gelesen und alles andere wieder gelöscht, bevor eine Zeile in `uploads` entsteht.
// Kontoauszüge gehören in den Reiter „Kontoauszug“ des Mietkontos (#188): Bankdaten gehen nie an eine KI. Vor jeder Prüfung und Auswertung
// erkannt am Inhalt (`looksLikeBankFile`), nicht am Namen; die Datei, die multer schon abgelegt hat, wird sofort wieder
// gelöscht, im Belegordner bleibt nichts.
async function refuseBankFile(req: Request, res: Response, next: NextFunction): Promise<void> {
  const file = storedUpload(req.file ?? filesOf(req).file?.[0])
  if (!file) return next()
  const content = await fs.promises.readFile(file.path).catch(() => null)
  if (content === null || !looksLikeBankFile(content, file.originalname)) return next()
  fs.rmSync(file.path, { force: true })
  res.status(422).json({ error: BANK_FILE_TEXT, bankFile: true })
}
async function checkXmlReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
  const file = storedUpload(req.file ?? filesOf(req).file?.[0])
  if (!file || path.extname(file.filename).toLowerCase() !== '.xml') return next()
  // Lässt sich die Datei nicht lesen, bleibt sie nicht ohne Zeile im Ordner liegen
  const content = await fs.promises.readFile(file.path).catch(() => null)
  if (content !== null && isEInvoiceDocument(content)) return next()
  fs.rmSync(file.path, { force: true })
  res.status(400).json({ error: SCRIPT_REFUSAL })
}
const fileWithPages = [upload.fields([{ name: 'file', maxCount: 1 }, { name: 'pages', maxCount: MAX_PAGES }, { name: 'eInvoiceXml', maxCount: 1 }]), checkPageSizes, refuseBankFile, checkXmlReceipt, inRequest]

// Die E-Rechnung zum Beleg (#189): die Datei selbst, wenn sie eine XML-Datei ist (PR 3), sonst das XML, das der Browser
// aus dem PDF mitgeschickt hat. `null`: keine mitgeschickt.
const isXmlDocument = (file: DocumentSource): boolean => path.extname(file.filename).toLowerCase() === '.xml'
async function eInvoiceOf(req: Request, file: DocumentSource): Promise<EInvoiceResult | null> {
  if (isXmlDocument(file)) return readEInvoice(await fs.promises.readFile(file.path))
  const xml = filesOf(req).eInvoiceXml?.[0]?.buffer
  return xml ? readEInvoice(xml) : null
}
// Eine XML-Datei, die Mietfuchs nicht übernimmt: Sie bleibt gespeichert, die KI liest kein XML. Der Grund steht im Satz.
function notTaken(file: DocumentSource, e: EInvoiceResult | null, stats: AskStats[]): AiFailure & { stats: AskStats[] } {
  const reason = e?.kind === 'refused' ? e.reason : 'Die Datei ließ sich nicht als E-Rechnung lesen.'
  return { file: file.filename, error: `Die E-Rechnung wird nicht übernommen. ${reason}`, reason: 'e-invoice', kept: true, eInvoiceRefusal: reason, stats }
}
const refusalOf = (e: EInvoiceResult | null): { eInvoiceRefusal?: string } => (e?.kind === 'refused' ? { eInvoiceRefusal: e.reason } : {})
const uploadedFile = (req: Request): StoredUpload | null => storedUpload(filesOf(req).file?.[0])

// Ein Beleg, der schon im Belegordner liegt (#170, Posteingang), statt eines neu hochgeladenen:
// Das Feld `existingFile` nennt ihn. Er wird nur gelesen und bei einem Abbruch nicht gelöscht,
// denn er gehörte schon vorher dem Vermieter. `undefined`: nicht angefragt; `null`: angefragt,
// aber kein Beleg dieses Namens im Ordner.
type DocumentSource = { path: string, filename: string, mimetype: string }
const existingDocument = (req: Request): DocumentSource | null | undefined => {
  const name: unknown = req.body?.existingFile
  if (name === undefined) return undefined
  if (typeof name !== 'string' || name === '' || path.basename(name) !== name) return null
  const full = path.join(UPLOAD_DIR, name)
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null
  return { path: full, filename: name, mimetype: mimeTypeOf(name) }
}
const NO_EXISTING = 'Diesen Beleg gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const aiInput = (req: Request): { pdfText: string, pages: { mimeType: string, data: string }[] } => {
  const pdfText: unknown = req.body?.pdfText
  return {
    pdfText: typeof pdfText === 'string' ? pdfText : '',
    pages: (filesOf(req).pages ?? [])
      .filter((p) => p.mimetype.startsWith('image/'))
      .map((p) => ({ mimeType: p.mimetype, data: p.buffer.toString('base64') })),
  }
}

// ---------- Einstellungen ----------
// Den KI-Anbieter kann der Betreiber per Umgebungsvariable festlegen, etwa im Container (siehe
// aiFromEnv in ai/settings.ts). Dann gelten die Werte vor den gespeicherten, und `fixedByEnv`
// sagt der Oberfläche, welche Felder sie nur anzeigen soll. In die db.json gelangen sie nicht.
const AI_ENV = aiFromEnv()

// `settings.ai` ist im Datenmodell optional, weil eine db.json von vor #18 es noch nicht kennt.
// Beim Laden ergänzt store.ts es immer (migrateAi in load()), hier ist es also gesetzt. Die
// Prüfung benennt den Fall mit einer lesbaren Meldung, statt ihn zu verdecken.
// ---------- Die Einstellungen im Arbeitsspeicher ----------
//
// Sie liegen als Kopie hier, beim Start geladen und nach jeder Änderung neu gelesen.
//
// **Warum nicht bei jeder Anfrage aus der Datenbank?** Es ist eine einzige Zeile, und sie wird
// auf fast jedem Weg gelesen: bei jeder KI-Anfrage, bei jedem Update-Hinweis, auf jeder Seite
// der Oberfläche. Ein Lesen je Zugriff machte ein Dutzend synchroner Helfer asynchron und zöge
// die Änderung durch die halbe Datei, ohne dass jemand etwas davon hätte.
//
// **Warum das hier trägt:** Mietfuchs ist ein Prozess, und dieser Prozess ist der einzige, der
// schreibt. Was den Zwischenspeicher ungültig machen kann, ist deshalb aufzählbar, und jede
// dieser Stellen frischt ihn auf: der Start, `PUT /api/settings`, die beiden Bestätigungsrouten,
// das Wiederherstellen eines Backups und der Umstieg. Käme je ein zweiter Schreiber dazu, wäre
// dieser Zwischenspeicher das Erste, was fällt - und dann gehört er auch weg.
//
// Aufgefrischt wird **aus der Datenbank** und nicht aus dem, was hineingeschrieben wurde: Was
// die Spalten nicht aufnehmen, fehlt danach, und die Oberfläche soll denselben Stand sehen wie
// der nächste Start.
let storedSettings: MigratedSettings = migrateAi({ ...DEFAULT_SETTINGS })

async function refreshSettings(): Promise<void> {
  storedSettings = await readData(readSettings)
}

// Geschrieben werden die Einstellungen nur in einem Schreibvorgang, der sie vorher aus der Datenbank liest
// (`readSettings(db)`), nie aus diesem Zwischenspeicher: Eine Kopie von ihm schriebe den Stand von vor einem
// gleichzeitigen Speichern zurück (Nachprüfung zu #692). Danach übernimmt `refreshSettings`, was wirklich dasteht.

function aiOf(settings: Settings): AiSettings {
  if (!settings.ai) throw new Error('Die KI-Einstellungen fehlen im Datenbestand.')
  return settings.ai
}

// Was tatsächlich gilt: gespeicherte Einstellungen, überlagert von der Umgebung. ollamaUrl und
// ollamaModel zeigen dabei, was für Ollama gilt, für Tabs von vor dem Update.
function effectiveSettings(settings: Settings = storedSettings): Settings & { ai: AiSettings } {
  const ai = effectiveAi(aiOf(settings), AI_ENV)
  const legacy = ai.text.provider === 'ollama' ? { ollamaUrl: ai.text.url, ollamaModel: ai.text.model } : {}
  return { ...settings, ...legacy, ai }
}

// Die Adresse je Platz, wie sie gilt (für die Bindung der Schlüssel in secrets.ts)
function aiAddresses(): Record<AiSlotName, string | null> {
  const { text, images } = effectiveSettings().ai
  return { text: text.url, images: images?.url ?? null }
}

// Pfade wie 'ai.text.url', dazu die alten Namen, die ein Tab von vor dem Update kennt
function fixedByEnv(settings: Settings = storedSettings): string[] {
  const ai = aiOf(settings)
  const paths = fixedFields(ai, AI_ENV)
  const legacy = effectiveAi(ai, AI_ENV).text.provider === 'ollama'
    ? [['ai.text.url', 'ollamaUrl'], ['ai.text.model', 'ollamaModel']].filter(([p]) => paths.includes(p)).map(([, name]) => name)
    : []
  return [...legacy, ...paths]
}

// `aiKeys` sagt nur, ob ein API-Schlüssel gesetzt ist (siehe secrets.ts), nie welcher.
// `aiExternal` sagt je Platz, ob die Adresse aus dem Haus zeigt und die Belege deshalb erst nach
// einer Bestätigung dorthin gehen. So entscheidet allein der Server, was als extern gilt.
// `req`: für die Wahl des Browsers (#735), ob die Anfrage vom Rechner selbst kommt
function settingsForClient(req: Request, stored: Settings = storedSettings) {
  // Name und Adresse gehören seit #92 zum Objekt. Die Spalten stehen noch da, weil der
  // eingefrorene Eingang sie schreibt und Migration 0001 sie abliest; ausgeliefert werden sie
  // nicht mehr, sonst zeigte die Oberfläche zwei Wahrheiten.
  const { houseName: _houseName, address: _address, ...settings } = effectiveSettings(stored)
  const aiExternal = { text: isExternalUrl(settings.ai.text.url), images: settings.ai.images ? isExternalUrl(settings.ai.images.url) : false }
  return { ...settings, fixedByEnv: fixedByEnv(stored), aiKeys: keyInfo(), aiExternal, ...(OPENS_BROWSER ? { browsers: browserChoice(req) } : {}) }
}

// „Mietfuchs öffnen mit“ (#735): nur, wo Mietfuchs beim Start selbst einen Browser öffnet (Programmdatei, Linux-Paket,
// Programmdatei aus dem Store), nicht im Programmfenster, in Docker oder bei `npm start`. Gesucht wird je Anfrage (ein paar
// Dateiabfragen), damit ein eben installierter Browser ohne Neustart in der Liste steht.
const OPENS_BROWSER = STANDALONE && !IN_WINDOW
// Ändern nur am Rechner selbst (Durchsicht K7, wie die Update-Prüfung im Fenster): Womit sich Mietfuchs hier öffnet,
// entscheidet, wer davor sitzt, nicht ein Handy im Heimnetz.
function browserChoice(req: Request): BrowserChoice {
  const probe = systemProbe()
  return { found: findBrowsers(probe).map(({ id, label }) => ({ id, label })), fromEnv: usableBrowserEnv(probe), atThisComputer: fromThisComputer(req) }
}
const OPEN_WITH_HERE = 'Womit sich Mietfuchs beim Start öffnet, legen Sie nur am Rechner fest, auf dem Mietfuchs läuft.'

// Im Fenster gehört einiges an den Rechner selbst, nicht ans Handy im Heimnetz (Durchsicht vor 0.15.0, K6): Beenden
// (aus dem Heimnetz beendete es das Fenster mit), KI-Schlüssel und die Bestätigung externer Dienste, und die Zustimmung
// zur Update-Prüfung (unter Windows lädt das Fenster danach auch herunter). Zustimmen soll, wer vor dem Rechner sitzt.
// Nur im Fenster: Im Container und im npm-Betrieb kommt jede Anfrage von außen, auch die vom eigenen Rechner.
// Verglichen wird `routePath(req.path)`: Express nimmt `/API/QUIT` und `/api/quit/` als `/api/quit` an (#585).
const AT_THIS_COMPUTER: [RegExp, string][] = [
  [/^\/api\/quit$/, 'Beenden geht nur am Rechner, auf dem Mietfuchs läuft.'],
  [/^\/api\/ai\/(key|consent)(\/|$)/, 'KI-Schlüssel und Zustimmungen ändern Sie nur am Rechner, auf dem Mietfuchs läuft.'],
  [/^\/api\/document-archive\/connection(\/|$)/, 'Die Verbindung zu Paperless-ngx ändern Sie nur am Rechner, auf dem Mietfuchs läuft.'],
]
const UPDATE_CHECK_HERE = 'Die Update-Prüfung schalten Sie nur am Rechner ein oder aus, auf dem Mietfuchs läuft.'
app.use((req, res, next) => {
  if (!IN_WINDOW || req.method === 'GET' || req.method === 'HEAD' || fromThisComputer(req)) return next()
  const route = routePath(req.path)
  const refusal = AT_THIS_COMPUTER.find(([pattern]) => pattern.test(route))?.[1]
  if (refusal) return void res.status(403).json({ error: refusal })
  next()
})

// Wo geändert wurde, weiß der Server nicht (auch eine andere Karte im selben Tab schreibt): kein „zweites Fenster“.
// Was die Karte ohne Angabe zeigt und so speichert, gleicht der fehlenden Angabe (Durchsicht K2, Nachprüfung): eine
// fehlende Zahlungsfrist die Voreinstellung von 30 Tagen, ein fehlender Druckschalter „aus“.
const SHOWN_DEFAULTS: Record<string, unknown> = {
  paymentDeadlineDays: DEFAULT_SETTINGS.paymentDeadlineDays,
  printFoldMarks: false, printAttachments: false, printFooter: false, printPaymentQr: false, printTenantNumber: false, printLandlord: false,
}
// Im gesehenen Stand nur für mitgeschickte Schlüssel (verglichen wird nur, was die Karte nennt), im Stand von jetzt auch
// für fehlende: Ein nie gespeicherter Schalter steht dort gar nicht.
const withShownDefaults = (x: Record<string, unknown>, missingToo = false): Record<string, unknown> => {
  const out = { ...x }
  for (const [key, shown] of Object.entries(SHOWN_DEFAULTS)) if ((missingToo || Object.hasOwn(out, key)) && out[key] == null) out[key] = shown
  return out
}
const SETTINGS_STALE = 'Die Einstellungen wurden inzwischen geändert. Gespeichert wurde nichts, damit diese Änderung nicht verloren geht.'
app.get('/api/settings', (req, res) => res.json(settingsForClient(req)))
app.put('/api/settings', async (req, res) => {
  const body = bodyObject(req)
  // Mitgeschickt, aber unverändert, geht durch: Ein Tab schickt die Einstellungen vielleicht ganz (K6, oben)
  if (IN_WINDOW && !fromThisComputer(req) && Object.hasOwn(body, 'updateCheck') && body.updateCheck !== storedSettings.updateCheck) {
    return res.status(403).json({ error: UPDATE_CHECK_HERE })
  }
  // `houseName` und `address` schickt nur ein Tab von vor #92; sie gehören jetzt zum Objekt und
  // werden hier verworfen, statt eine Spalte zu beschreiben, die niemand mehr liest.
  // `browsers` liefert nur der Server (#735); `openWith` wird unten geprüft und eigens gesetzt
  const { fixedByEnv, aiKeys, aiExternal, browsers, openWith, ai, ollamaUrl, ollamaModel, houseName, address, ifUnchanged, ...changes } = body
  // Zwei Fenster, eine Zeile (Systemprüfung): Die Karte schickt die Schlüssel mit, die sie schreibt, wie sie sie geladen
  // hat (`ifUnchanged`); gleicht einer dem Stand von jetzt nicht mehr, wird nichts gespeichert, und die Antwort nennt
  // diesen Stand. Verglichen wird mit dem, was `GET /api/settings` ausliefert (wirksame KI-Werte), denn das hat die
  // Karte gesehen. Ohne die Angabe gilt wie bisher der letzte (Skripte, ältere Tabs, Teilrümpfe wie die Antwort zur
  // Update-Prüfung), und ein Rumpf, der genau den Stand herstellt, der schon gilt, ist Erfolg (Doppelklick).
  // **Lesen, Prüfen und Schreiben sind ein Vorgang in der Schlange** (Durchsicht K1, wie `requireUnchanged`): Gearbeitet
  // wird auf dem Stand der Datenbank in diesem Schreibvorgang, nicht auf dem Zwischenspeicher, sonst prüften zwei
  // gleichzeitige Anfragen beide gegen denselben alten Stand, und die zweite schriebe ihn mit der Änderung der ersten
  // zurück. Scheitert etwas, ist nichts geschrieben, und der Zwischenspeicher zeigt nichts, das nirgends steht.
  try {
    await writeData(async (db) => {
      const stored = await readSettings(db)
      const next = structuredClone(stored)
      // Erst die KI-Einstellungen prüfen: Ist dort etwas ungültig, bleibt alles beim Alten
      applyAiChanges(next, body, AI_ENV)
      // Die IBAN des Vermieters nur, wenn sie neu gesetzt oder geändert wird (#279, siehe iban.ts).
      if (Object.hasOwn(changes, 'iban')) changes.iban = acceptIban(changes.iban, stored.iban, IBAN_LABELS.settings) ?? ''
      // Teil 2 von #415: Anschrift und Kontakt als Zeile, die Schalter des Drucks als ja/nein. Eine Angabe anderer Art
      // ist eine 400, statt still in eine Spalte zu geraten.
      for (const [key, label] of [['landlordAddress', 'Die Anschrift des Vermieters'], ['landlordContact', 'Der Kontakt des Vermieters']] as const) {
        if (Object.hasOwn(changes, key)) changes[key] = nullableLine(changes[key], label) ?? ''
      }
      for (const [key, label] of [['printLetter', '„Anschreiben mitdrucken“'], ['printFooter', '„Fußzeile mit Kontakt und Bank“'], ['printPaymentQr', '„QR-Code zum Bezahlen bei Nachzahlung“'], ['printTenantNumber', '„Mieternummer“'], ['printLandlord', '„Vermieter auf Berichten und Listen nennen“']] as const) {
        if (Object.hasOwn(changes, key) && changes[key] !== null && typeof changes[key] !== 'boolean') throw new LetterInputError(`${label} ist ja oder nein.`)
      }
      // Womit sich Mietfuchs öffnet (#735): nur eine Kennung eines hier gefundenen Browsers, nie ein Pfad oder Befehl, und
      // geändert nur am Rechner selbst; unverändert Mitgeschicktes geht auch von einem anderen Gerät durch
      if (Object.hasOwn(body, 'openWith')) {
        const same = (openWith ?? null) === (stored.openWith ?? null) || (openWith === '' && !stored.openWith)
        if (!same && !fromThisComputer(req)) throw Object.assign(new Error(OPEN_WITH_HERE), { status: 403 })
        const accepted = acceptOpenWith(openWith, { stored: stored.openWith ?? null, found: OPENS_BROWSER ? browserChoice(req).found.map((b) => b.id) : null })
        if ('error' in accepted) throw new LetterInputError(accepted.error)
        if (accepted.value === null) delete next.openWith
        else next.openWith = accepted.value
      }
      // Umsatzsteuer (#316): Status ab Tag, Steuernummer und USt-IdNr. geprüft; ein Wechsel des Status, der
      // Mietverhältnisse mit Umsatzsteuer berührt, fragt mit Liste nach (`confirmVatStatus`).
      if (Object.hasOwn(changes, 'vatStatus')) {
        const vatSteps = readLandlordVatSteps(changes.vatStatus) ?? []
        await requireSettingsStatusConfirmed(db, stored.vatStatus ?? [], vatSteps, body.confirmVatStatus === true)
        changes.vatStatus = vatSteps
      }
      delete changes.confirmVatStatus
      // „Prüfe ich später“ (#1148): ein Tag oder nichts
      if (Object.hasOwn(changes, 'loanStatementsLater') && changes.loanStatementsLater != null && !(typeof changes.loanStatementsLater === 'string' && isFullDay(changes.loanStatementsLater))) throw new LetterInputError('Der Tag, ab dem Mietfuchs wieder nach den Jahresauszügen fragt, ist ungültig.')
      if (Object.hasOwn(changes, 'taxNumber')) changes.taxNumber = readTaxIdentifier(changes.taxNumber, 'Die Steuernummer')
      if (Object.hasOwn(changes, 'vatId')) changes.vatId = readTaxIdentifier(changes.vatId, 'Die USt-IdNr.')
      // `changes` trägt alles, was nicht KI ist. Unbekannte Schlüssel kommen hier zwar noch mit,
      // finden in den Spalten aber keinen Ort mehr und sind nach dem Zurücklesen verschwunden (#60).
      Object.assign(next, changes)
      const current = settingsForClient(req, stored)
      if (isObject(ifUnchanged) && seenPartChanged(withShownDefaults(ifUnchanged), withShownDefaults(current, true)) && recordMark(next) !== recordMark(stored)) {
        throw new StaleRecordError(SETTINGS_STALE, current)
      }
      await writeSettings(db, next)
    })
  } catch (err) {
    if (err instanceof StaleRecordError) return res.status(409).json({ error: err.message, stale: true, current: err.current })
    if (err instanceof VatDataError) return res.status(err.status).json({ error: err.message, ...(err.details ?? {}) })
    return res.status(statusOf(err)).json({ error: messageOf(err) })
  }
  await refreshSettings()
  res.json(settingsForClient(req))
})

// API-Schlüssel haben eigene Routen statt PUT /api/settings: Ein Schlüssel geht nur zum Server,
// nie zurück, und nur, wenn jemand ihn neu eingibt. Ein unverändertes Formular überschreibt so
// nichts.
const keyRoute = (change: (req: Request) => void) => (req: Request, res: Response) => {
  try {
    change(req)
  } catch (err) {
    return res.status(statusOf(err)).json({ error: messageOf(err) })
  }
  res.json(keyInfo())
}
// Beide Routen geben den Platz weiter, wie er hereinkommt: secrets.ts nimmt ihn als `unknown`
// und prüft ihn gegen die bekannten Plätze. Das deckt auch den Fall ab, dass Express für einen
// wiederholbaren Parameter eine Liste liefert (`keyRoute` reicht ein allgemeines `Request`
// durch, in dem jeder Parameter `string | string[]` ist): Eine Liste ist kein bekannter Platz.
app.put('/api/ai/key', keyRoute((req) => setKey(req.body?.slot, req.body?.key, req.body?.url, aiAddresses())))
app.delete('/api/ai/key/:slot', keyRoute((req) => deleteKey(req.params.slot)))

// Die Plätze der KI-Einstellungen. Eine Angabe aus der Oberfläche wird in der Liste gesucht,
// und was dort steht, ist ein `AiSlotName`. Deshalb braucht es dafür weder eine Zusicherung
// noch ein Prädikat, dessen Rumpf der Übersetzer nicht prüft.
const slotNameOf = (value: unknown): AiSlotName | null => SLOTS.find((known) => known === value) ?? null

// Bestätigung, dass Belege an einen externen Dienst gehen dürfen (siehe consentProblem in
// ai/settings.ts). Sie gilt für die Adresse und das Modell, die gerade für diesen Platz gelten,
// auch wenn sie aus der Umgebung kommen.
const NO_SLOT = 'Für diesen Platz ist kein KI-Anbieter eingerichtet.'
app.post('/api/ai/consent', async (req, res) => {
  const slot = slotNameOf(req.body?.slot)
  const effective = effectiveSettings().ai
  if (!slot) return res.status(400).json({ error: NO_SLOT })
  const target = effective[slot]
  if (!target) return res.status(400).json({ error: NO_SLOT })
  const { url, model } = target
  // Auf dem Stand der Datenbank im selben Schreibvorgang (Nachprüfung zu #692): Eine Kopie des Zwischenspeichers schriebe
  // sonst den Stand von vor einem gleichzeitigen Speichern der Einstellungen zurück.
  await writeData(async (db) => {
    const next = await readSettings(db)
    const ai = aiOf(next)
    ai.consent = { ...ai.consent, [slot]: { url, model, date: localDay(new Date()) } }
    await writeSettings(db, next)
  })
  await refreshSettings()
  res.json(settingsForClient(req))
})

app.delete('/api/ai/consent/:slot', async (req, res) => {
  const slot = slotNameOf(req.params.slot)
  if (!slot) return res.status(400).json({ error: 'Unbekannter Platz.' })
  await writeData(async (db) => {
    const next = await readSettings(db)
    const ai = aiOf(next)
    const { [slot]: _revoked, ...rest } = ai.consent
    ai.consent = rest
    await writeSettings(db, next)
  })
  await refreshSettings()
  res.json(settingsForClient(req))
})

// ---------- Der Zugang zu den Daten ----------
// Jeder Zugriff geht durch diese (dataAccess.ts), nie über `database.db` unmittelbar.
const { onDatabase, readData, writeData, writeBarrier } = dataAccess(() => database, databaseState)

// ---------- Generische CRUD-Routen für Stammdaten & Kosten ----------
// Die generischen Routen behandeln alle Collections gleich und brauchen von einem Datensatz nur
// die Kennung.
//
// Was mit einem Datensatz geschieht, steht jetzt in db/repository.ts, und zwar aus zwei Gründen:
// `Object.assign` übernahm jeden Schlüssel des Rumpfes, auch einen erfundenen (#60), und die
// Kaskade beim Löschen lief als Schleife hier, die mittendrin abbrechen konnte. Beides erledigt
// jetzt die Datenbank, das eine über ihre Spalten, das andere über ihre Fremdschlüssel.
//
// Ein Fehler wird hier nicht abgefangen: Express 5 reicht eine abgelehnte Zusage an die
// Fehlerbehandlung weiter, und dort steht die Übersetzung an einer Stelle.

// Ein neu gesetzter oder geänderter Beleg an einer Kostenposition muss im Belegordner liegen (Durchsicht von PR #439, K2;
// Muster wie bei der IBAN): Sonst verwiese die Position auf eine Datei, die ein Rücksprung oder ein Abbruch gerade
// weggelegt hat. Ein unveränderter alter Verweis hindert das Speichern nicht.
function requireInvoiceFile(body: Record<string, unknown>, current: string | null | undefined): void {
  const sent = body.invoiceFile
  if (typeof sent !== 'string' || sent === '' || sent === current) return
  const name = path.basename(sent)
  if (name !== sent || !fs.existsSync(path.join(UPLOAD_DIR, name)) || !fs.statSync(path.join(UPLOAD_DIR, name)).isFile()) {
    throw new RouteProblem(400, `Den Beleg „${sent}“ gibt es nicht (mehr). Bitte wählen Sie ihn neu oder laden Sie ihn hoch.`)
  }
}
// Die Sammlungen, die ein Objekt tragen; die übrigen erben es über ihre Wurzel (#92).
const ROOTS: CollectionName[] = ['units', 'costItems', 'meters']

// Eine kalte Rechnung über zwei Abrechnungszeiträume (#208, Entwurf 3.4): erst die Vorschau mit
// den Beträgen je Zeitraum, dann das Speichern aller Teile in einer Transaktion. Begründung in
// serviceSplit.ts und db/repository.ts.
// Umsatzsteuer nachtragen (#316, Plan S1-4.3): enthaltene Steuer vieler Positionen in einem Schritt, eine Gruppe im Verlauf.
// PUT statt PATCH wie im Plan: Alle schreibenden Routen sind POST, PUT oder DELETE, und darauf verlassen sich die Wächter
// des Verlaufs (journal-routes.test.ts).
app.put('/api/cost-items/input-vat', async (req, res) => {
  res.json(await writeData(async (db) => {
    const body = bodyObject(req)
    const rows = Array.isArray(body.items) ? body.items : []
    for (const row of rows) {
      const id = typeof row === 'object' && row !== null ? Reflect.get(row, 'id') : undefined
      if (typeof id === 'string') await requireInProperty(db, req, 'costItems', id)
    }
    return setCostItemsInputVat(db, body)
  }))
})
// Mehrere Positionen gemeinsam ändern oder löschen (#1012): ganz oder gar nicht, ein Eintrag im Verlauf. Das Objekt ist
// Pflicht (`propertyOf`), jede Position muss dazu gehören (`requireInProperty` nennt dann beide Objekte).
app.put('/api/cost-items/bulk', async (req, res) => {
  res.json(await writeData(async (db) => {
    await requireBulkInProperty(db, req)
    return bulkCostItems(db, await propertyOf(db, req), bodyObject(req))
  }))
})
app.post('/api/cost-items/delete', async (req, res) => {
  res.json(await writeData(async (db) => {
    await requireBulkInProperty(db, req)
    return { deleted: await deleteCostItems(db, await propertyOf(db, req), bodyObject(req)) }
  }))
})
async function requireBulkInProperty(db: Database, req: Request): Promise<void> {
  const rows = bodyObject(req).items
  // Die Obergrenze prüft `bulkSelection`; vorher keine Nachschlage je Kennung (Durchsicht K8)
  if (!Array.isArray(rows) || rows.length > COST_BULK_MAX) return
  for (const row of rows) {
    const id = typeof row === 'object' && row !== null ? Reflect.get(row, 'id') : undefined
    if (typeof id === 'string') await requireInProperty(db, req, 'costItems', id)
  }
}
app.post('/api/costItems/split/preview', async (req, res) => {
  res.json(await readData(async (db) => ({ parts: await previewCostItemSplit(db, await propertyOf(db, req, true), bodyObject(req), null) })))
})
app.post('/api/costItems/split', async (req, res) => {
  const { financingFrom, ...body } = bodyObject(req)
  res.status(201).json(await writeData(async (db) => {
    const parts = await saveCostItemSplit(db, await propertyOf(db, req, true), body, null, newId)
    if (typeof financingFrom === 'string') await carryItemFinancing(db, financingFrom, parts.map((p) => p.id))
    return parts
  }))
})
// Durchsicht von fix/vorwegabzug-teile, S1: die Teile derselben Rechnung in einer abgeschlossenen Abrechnung, der
// bearbeitete eingeschlossen, mit ihrem Vorwegabzug; das Formular nennt sie, bevor eine Änderung mit 409 abgelehnt würde.
// Objekt geprüft wie die Nachbarrouten, 404 für eine unbekannte Position.
app.get('/api/costItems/:id/commercial-closed', async (req, res) => {
  res.json(await readData(async (db) => {
    await requireInProperty(db, req, 'costItems', req.params.id)
    const parts = await closedCommercialParts(db, req.params.id)
    if (parts === null) throw new RouteProblem(404, GONE.costItems)
    return { parts }
  }))
})
app.post('/api/costItems/:id/split/preview', async (req, res) => {
  res.json(await readData(async (db) => ({ parts: await previewCostItemSplit(db, null, bodyObject(req), req.params.id) })))
})
app.put('/api/costItems/:id/split', async (req, res) => {
  res.json(await writeData(async (db) => {
    await requireInProperty(db, req, 'costItems', req.params.id)
    return saveCostItemSplit(db, null, bodyObject(req), req.params.id, newId)
  }))
})

// Zuordnung zur Finanzierung (#1148, Schritt 4; db/itemFinancing.ts), nur für den Bericht „Rendite und Geldfluss“. Eigene
// Antwort und kein Feld der Kostenposition: Steuer und Abrechnung lesen sie nicht.
app.get('/api/item-financing', async (req, res) => {
  res.json(await readData(async (db) => listItemFinancing(db, await propertyOf(db, req))))
})
app.put('/api/costItems/:id/financing', async (req, res) => {
  const saved = await writeData(async (db) => {
    await requireInProperty(db, req, 'costItems', req.params.id)
    return db.transaction((tx) => saveItemFinancing(tx, req.params.id, bodyObject(req), today()))
  })
  if (!saved) return res.status(404).json({ error: GONE.costItems })
  res.json(saved)
})
app.delete('/api/costItems/:id/financing', async (req, res) => {
  const removed = await writeData(async (db) => {
    await requireInProperty(db, req, 'costItems', req.params.id)
    return removeItemFinancing(db, req.params.id)
  })
  if (!removed) return res.status(404).json({ error: 'Diese Position ist nicht (mehr) zugeordnet. Bitte laden Sie die Seite neu.' })
  res.json({ ok: true })
})

// Jemand speichert an einem Datensatz, den ein anderes Fenster oder Gerät inzwischen gelöscht hat: ein Satz statt
// „Nicht gefunden“. Er stimmt mit und ohne Formular (auch „Beleg zuordnen“ oder „Betrag prüfen“ kommen hier an).
const GONE_REST = 'wurde inzwischen gelöscht. Gespeichert wurde nichts. Bitte laden Sie die Seite neu.'
const GONE: Record<CollectionName, string> = {
  units: `Diese Wohnung ${GONE_REST}`,
  tenancies: `Dieses Mietverhältnis ${GONE_REST}`,
  costItems: `Diese Kostenposition ${GONE_REST}`,
  meters: `Dieser Zähler ${GONE_REST}`,
  readings: `Diese Ablesung ${GONE_REST}`,
  payments: `Diese Zahlung ${GONE_REST}`,
}
// Dieselbe Prüfung für die übrigen Routen an einem Datensatz eines Objekts (#692): Heizanlage samt allem unter ihr
// (Heizperioden, Lieferungen anlegen, eigene Abrechnung, Zeitraum, getrennte Heizkostenabrechnung), Lieferung,
// CO₂-Erstattung, Kautionsbuchung, Mieterhöhung, und unter Mietverhältnis und Wohnung die Unterrouten (Mieterwechsel,
// Mieterhöhung anlegen, Zwischenablesung; das Aufteilen einer Kostenposition prüft seine Route selbst). Jede schreibende
// Anfrage (auch eine Vorschau per POST) geht vor der Route durch die Vorschaltung unten; GET liest nur.
// Nicht dabei, mit Grund: `/api/properties/:id/…` (die Kennung ist das Objekt selbst); Belege, Kontoauszug, Rechtswerte,
// KI, Verlauf, Vorversionen und Geräte (installationsweit); Auswertungen (`/api/assessments/:id`: Sie hängen an einem
// Beleg und wählen ihr Objekt selbst, gebucht wird immer in diesem, und nach der ersten gebuchten Zeile ist es fest,
// `placeAssessment`); `/api/settlement/:period/…` und `/api/rentledger/:year/…` (das Objekt kommt ohnehin aus
// `?property=`); Briefe je Mietverhältnis (`letterTarget` prüft das Objekt schon).
// Geprüft wird in einem eigenen Lesevorgang vor dem Schreiben; dass zwischen beiden ein Datensatz das Objekt wechselt
// (nur eine Wohnung kann das, mit ihr ihre Mietverhältnisse), ist hingenommen.
// Die längere Adresse zuerst: `/api/deposit-entries/from-payment/:id` nennt eine Zahlung, nicht eine Buchung.
const RECORD_ROUTES: [string, CollectionName | OwnedKind][] = [
  ['/api/heating-plants/:id', 'heatingPlants'],
  ['/api/heating-settlement/:id', 'heatingPlants'],
  ['/api/fuel-deliveries/:id', 'fuelDeliveries'],
  ['/api/co2-refunds/:id', 'co2Refunds'],
  ['/api/deposit-entries/from-payment/:id', 'payments'],
  ['/api/deposit-entries/:id', 'depositEntries'],
  ['/api/rent-increases/:id', 'rentIncreases'],
  ['/api/documents/:id', 'documents'],
  ['/api/equipment/:id', 'equipment'],
  ['/api/custom-reminders/:id', 'customReminders'],
  ['/api/works/:id', 'works'],
  ['/api/damages/:id', 'damages'],
  ['/api/tenancies/:id', 'tenancies'],
  ['/api/units/:id', 'units'],
]
for (const [route, kind] of RECORD_ROUTES) {
  app.use(route, async (req, _res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next()
    const id = req.params.id
    // `from-payment` unter `/api/deposit-entries/:id` ist keine Buchung; sie prüft der Eintrag davor.
    if (typeof id === 'string' && !(kind === 'depositEntries' && id === 'from-payment')) await readData((db) => requireInProperty(db, req, kind, id))
    next()
  })
}
for (const coll of COLLECTIONS) {
  // Aufgelistet wird über `narrowToProperty`, dieselbe Regel wie beim Rechnen; eine zweite
  // Fassung für die Listen liefe irgendwann anders als die der Abrechnung.
  app.get(`/api/${coll}`, async (req, res) => {
    res.json(await readData(async (db) => {
      const propertyId = await propertyOf(db, req)
      // Der gespeicherte Stand: Die Listen füllen die Formulare, in denen man einen krummen Tag berichtigt (#1374)
      const stock = await readStoredStock(db)
      // Je Bestand und Objekt gemerkt (#651, #700): Die Übersicht über alle Objekte fragt mehrere Listen je Objekt, und jede
      // Eingrenzung ginge sonst durch alle Ablesungen und Zahlungen der Installation.
      const scoped = onStock(stock, `scoped:${propertyId}`, () => narrowToProperty(stock, propertyId))
      // Zahlungen aus einer Verrechnung der Kaution (#228) tragen `fromDeposit`, damit das Mietkonto sie sperrt. Gelesen
      // aus dem Verweis der Buchung, keine Spalte; Berechnung und Schnappschuss sehen es nicht.
      if (coll === 'payments') {
        const bound = new Set((await readDepositEntries(db)).flatMap((e) => (e.paymentId ? [e.paymentId] : [])))
        // Einem Kontoumsatz zugeordnet (#188): Vermerk „aus dem Kontoauszug“.
        const linked = new Set((await db.select({ id: bankTransactionLinks.paymentId }).from(bankTransactionLinks)).flatMap((l) => (l.id ? [l.id] : [])))
        // #1013: gebundene Buchung einer Aufrechnung im Anschreiben
        const offset = await offsetPaymentIds(db)
        // #1035, #900: Die Zahlungen auf sonstige Forderungen stehen im Bestand getrennt (`claimPayments`); die Liste im
        // Mietkonto zeigt beide.
        const own = new Set(scoped.tenancies.map((t) => t.id))
        const claimed = stock.claimPayments.filter((p) => own.has(p.tenancyId))
        // K2: beide Listen in der Reihenfolge der Erfassung, also wieder ineinander wie in der Tabelle.
        const rank = claimed.length === 0 ? null : new Map((await db.select({ id: paymentsTable.id }).from(paymentsTable).orderBy(sql`rowid`)).map((r, i) => [r.id, i]))
        const all = rank === null ? scoped.payments : [...scoped.payments, ...claimed].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
        return all.map((p) => ({ ...p, ...(bound.has(p.id) ? { fromDeposit: true as const } : {}), ...(linked.has(p.id) ? { fromBank: true as const } : {}), ...(offset.has(p.id) ? { fromOffset: true as const } : {}) }))
      }
      if (coll !== 'costItems' && coll !== 'tenancies') return scoped[coll]
      // Ein Tab von vor dem Update filtert die Kostenpositionen nach `year` (#208). Bei einem reinen
      // Kalenderobjekt bekommt er es weiter; sonst sähe er eine leere Liste und erfasste alles noch
      // einmal. Bei einem anderen Rhythmus gibt es kein Jahr, das stimmte; dort lehnt das Schreiben ab.
      const calendar = isCalendarRules(rulesOf(stock.properties.find((p) => p.id === propertyId)))
      if (coll === 'costItems') return calendar ? scoped.costItems.map((c) => ({ ...c, year: startYearOf(c.period) })) : scoped.costItems
      // Ebenso die Jahreskorrektur (Durchsicht von #222, M1): Ein alter Tab setzt sie zurück, indem er
      // den Schlüssel des Jahres löscht und den Rest schickt. Nennt er Jahreszahlen, gilt sein Stand
      // vollständig (repository.ts, `readOverrides`). Die Oberfläche dieser Version liest beides und
      // schickt Zeiträume (Abrechnung.tsx, `savePpOverride`); die Jahreszahlen bleiben für alte Tabs.
      return calendar
        ? scoped.tenancies.map((t) => ({ ...t, prepaymentOverrides: Object.fromEntries(Object.entries(t.prepaymentOverrides).map(([key, cents]) => [key.slice(0, 4), cents])) }))
        : scoped.tenancies
    }))
  })
  app.post(`/api/${coll}`, async (req, res) => {
    // `financingFrom` (#1148): die Vorjahresposition, deren Zuordnung zur Finanzierung mitgeht
    const { financingFrom, ...body } = bodyObject(req)
    if (coll === 'costItems') requireInvoiceFile(body, undefined)
    res.status(201).json(await writeData(async (db) => {
      await requireReferencesInProperty(db, req, coll, body)
      const withProperty = ROOTS.includes(coll) ? { ...body, propertyId: await propertyOf(db, req, true) } : body
      if (coll === 'readings') return createReading(db, newId(), withProperty)
      const created = await createEntity(db, coll, newId(), withProperty)
      if (coll === 'costItems' && typeof financingFrom === 'string') await carryItemFinancing(db, financingFrom, [created.id])
      return created
    }))
    // Eine Option kann den Status des Vermieters gesetzt haben (#316, E6).
    if (coll === 'tenancies') await refreshSettings()
  })
  app.put(`/api/${coll}/:id`, async (req, res) => {
    const notes: string[] = []
    const item = await writeData(async (db) => {
      await requireInProperty(db, req, coll, req.params.id)
      // Ein neuer Verweis im Rumpf wie beim Anlegen (Integrationsdurchsicht): sonst hinge eine Zahlung still in ein anderes Objekt.
      await requireReferencesInProperty(db, req, coll, bodyObject(req))
      if (coll !== 'costItems') return updateEntity(db, coll, req.params.id, bodyObject(req))
      const current = await findEntity(db, 'costItems', req.params.id)
      requireInvoiceFile(bodyObject(req), current && 'invoiceFile' in current ? current.invoiceFile : undefined)
      const updated = await updateEntity(db, coll, req.params.id, bodyObject(req))
      // #982, Gegenprüfung: Eine unbezahlte Kleinreparatur fällt mit dem Wechsel der Kostenart weg; die Antwort sagt es.
      const before = current && 'category' in current && 'smallRepair' in current ? current.smallRepair : undefined
      const after = updated && 'category' in updated ? updated : undefined
      if (before !== undefined && 'tenancyId' in before && after !== undefined && current && 'category' in current && after.category !== current.category && after.smallRepair === undefined) {
        const t = await findEntity(db, 'tenancies', before.tenancyId)
        notes.push(smallRepairDroppedText(t && 'tenantName' in t ? t.tenantName : ''))
      }
      return updated
    })
    if (!item) return res.status(404).json({ error: GONE[coll] })
    if (coll === 'tenancies') await refreshSettings()
    res.json(notes.length > 0 ? { ...item, notes } : item)
  })
  app.delete(`/api/${coll}/:id`, async (req, res) => {
    // Unterlagen von Wohnung und Mietverhältnis bleiben zusammen (#802, Entwurf 5.1a): `documents` im Rumpf oder in der
    // Adresse, `keep` (Voreinstellung) oder `delete`.
    const mode = documentsOnRemovalOf(bodyObject(req).documents ?? req.query.documents)
    let trashed: string[] = []
    const keep = coll === 'tenancies' || coll === 'units'
      ? async (tx: Executor) => {
        const now = new Date().toISOString()
        trashed = (coll === 'units'
          ? await keepDocumentsOfUnit(tx, req.params.id, mode, today(), now, newId)
          : await keepDocumentsOfTenancy(tx, req.params.id, mode, today(), now, newId)).trashed
      }
      : undefined
    const geloescht = await writeData(async (db) => {
      await requireInProperty(db, req, coll, req.params.id)
      return removeEntity(db, coll, req.params.id, keep, { sameDevice: req.query.sameDevice === '1' })
    })
    if (!geloescht) return res.status(404).json({ error: 'Nicht gefunden' })
    for (const file of trashed) {
      try {
        await moveToTrash(DATA_DIR, 'dokumente', file)
      } catch (err) {
        console.error(`Das Dokument ${file} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
      }
    }
    res.json({ ok: true })
  })
}

// Was das Löschen einer Wohnung mitnähme (#142), für die Löschfrage der Oberfläche.
app.get('/api/units/:id/dependents', async (req, res) => {
  const deps = await readData((db) => unitDependents(db, req.params.id, today()))
  if (!deps) return res.status(404).json({ error: 'Diese Wohnung gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(deps)
})
// Was das Löschen eines Mietverhältnisses mit seinen Unterlagen macht (#802, Entwurf 5.1a), für die Löschfrage.
app.get('/api/tenancies/:id/dependents', async (req, res) => {
  const counts = await readData(async (db) => {
    if (!(await readTenancies(db)).some((t) => t.id === req.params.id)) return null
    // Durchsicht S5 zu #982: Zuordnungen von Kleinreparaturen gehen mit, die bezahlten verlassen die Steuer. Nur genannt,
    // wenn es welche gibt (ohne bleibt die Antwort wie bisher).
    const repairs = await tenancySmallRepairCounts(db, req.params.id)
    return { ...(await tenancyDocumentCounts(db, req.params.id, today())), ...(repairs.smallRepairs > 0 ? repairs : {}) }
  })
  if (!counts) return res.status(404).json({ error: 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(counts)
})

// Der Mieterwechsel in einem Schritt (#150): altes Mietverhältnis beenden, Zwischenablesungen,
// Nachmieter, alles in einer Transaktion. Begründung und Prüfungen in db/repository.ts.
// Umstieg brutto erfasster Staffeln (#316, Plan S1-4.4, Spezifikation 15.11, shared/vatConvert.ts): GET zeigt je Stufe
// brutto, netto, Steuer und die Abweichung der Rundung; PUT stellt die Stufen ab dem Monat der Option auf netto und die
// Steuerstufe auf `amountsBasis 'net'`, in einer Gruppe des Verlaufs (Rücksprung stellt beides zurück). Stellt eine
// Stufe nichts um (kein Zuschlag, schon netto), 409.
const NOTHING_TO_CONVERT = 'Ab diesem Monat ist nichts umzustellen: Die Umsatzsteuer kommt dort nicht hinzu, oder die Beträge sind schon netto erfasst. Bitte laden Sie die Seite neu.'
const TENANCY_GONE = 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
function convertMonthOf(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new RouteProblem(400, 'Der Monat des Umstiegs fehlt oder ist kein Monat (JJJJ-MM). Bitte laden Sie die Seite neu.')
  return v
}
async function conversionOf(db: Database, req: Request, id: string, month: unknown): Promise<{ tenancy: Tenancy; plan: ConvertPlan } | undefined> {
  const from = convertMonthOf(month)
  await requireInProperty(db, req, 'tenancies', id)
  const tenancy = await findEntity(db, 'tenancies', id)
  if (!tenancy || !('tenantName' in tenancy)) return undefined
  const units = await readStoredUnits(db)
  const unit = units.find((u) => u.id === tenancy.unitId)
  const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
  const property = unit === undefined ? undefined : (await readStoredProperties(db)).find((p) => p.id === unit.propertyId)
  const statusSteps = property?.ownVatEntity === true ? property.vatStatus : await readLandlordVatStatus(db)
  const plan = planConversion(tenancy, from, conversionContext(tenancy, unit, parent, statusSteps))
  if (plan === null) throw new RouteProblem(409, NOTHING_TO_CONVERT)
  if ('refused' in plan) {
    const reasons = [...new Set(plan.skipped.map((r) => skippedReason(r.reason)))].join('; ')
    throw new RouteProblem(409, `Ab diesem Monat ist nichts umzustellen: In keinem Monat dieser Stufe berechnet Mietfuchs Umsatzsteuer, denn ${reasons}. Geändert wurde nichts.`)
  }
  return { tenancy, plan }
}
app.get('/api/tenancies/:id/vat-convert', async (req, res) => {
  const found = await readData(async (db) => conversionOf(db, req, req.params.id, req.query.from))
  if (!found) return res.status(404).json({ error: TENANCY_GONE })
  res.json({ from: found.plan.from, until: found.plan.until, rows: found.plan.rows, skipped: found.plan.skipped })
})
app.put('/api/tenancies/:id/vat-convert', async (req, res) => {
  const item = await writeData(async (db) => {
    const found = await conversionOf(db, req, req.params.id, bodyObject(req).from)
    return found ? updateEntity(db, 'tenancies', found.tenancy.id, { ...found.plan.patch, [VAT_CONVERSION]: true }) : undefined
  })
  if (!item) return res.status(404).json({ error: TENANCY_GONE })
  await refreshSettings()
  res.json(item)
})

app.post('/api/tenancies/:id/change', async (req, res) => {
  const result = await writeData(async (db) => changeTenant(db, await propertyOf(db, req), req.params.id, bodyObject(req), newId))
  if (!result) return res.status(404).json({ error: 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(result)
})

// Die vergebenen Mieternummern (#902) über alle Objekte, nur lesend und ohne `?property=`: Das Formular des
// Mietverhältnisses sagt damit an, wenn dieselbe Nummer schon an einem anderen steht. Kein Verbot, deshalb keine Prüfung
// beim Speichern.
app.get('/api/tenant-numbers', async (_req, res) => {
  res.json(await readData(async (db): Promise<TenantNumberEntry[]> => {
    const properties = new Map((await listProperties(db)).map((p) => [p.id, p.name]))
    const stock = await readStock(db)
    const units = new Map((stock.units as readonly Unit[]).map((u) => [u.id, u]))
    return (stock.tenancies as readonly Tenancy[]).flatMap((t) => {
      const unit = units.get(t.unitId)
      if (t.tenantNumber === undefined || unit === undefined) return []
      return [{ tenancyId: t.id, tenantNumber: t.tenantNumber, tenantName: t.tenantName, propertyId: unit.propertyId, propertyName: properties.get(unit.propertyId) ?? '', unitName: unit.name }]
    })
  }))
})

// Merkmale der Wohnungen (#1156, db/unitFeatures.ts) über alle Objekte, ohne `?property=`: Begriffe gelten überall gleich, und
// Umbenennen, Zusammenführen und Löschen wirken in einem Schritt auf jede Einheit, auch archivierter Objekte.
app.get('/api/unit-features', async (_req, res) => {
  res.json(await readData(listUnitFeatures))
})
app.post('/api/unit-features/rename', async (req, res) => {
  res.json(await writeData(async (db) => renameUnitFeature(db, bodyObject(req))))
})
app.post('/api/unit-features/delete', async (req, res) => {
  res.json(await writeData(async (db) => deleteUnitFeature(db, bodyObject(req))))
})

// ---------- Objekte (#92) ----------

app.get('/api/properties', async (req, res) => {
  res.json((await readData(listStoredProperties)).map(shownProperty))
})
app.post('/api/properties', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    wantsRentElsewhere(bodyObject(req))
    const created = await createProperty(db, newId(), bodyObject(req))
    const elsewhere = await rentElsewhereChange(db, created.id, bodyObject(req), today())
    return elsewhere === undefined ? created : updateProperty(db, created.id, {}, { rentElsewhereFrom: elsewhere })
  }))
})
app.put('/api/properties/:id', async (req, res) => {
  const property = await writeData(async (db) => {
    const elsewhere = await rentElsewhereChange(db, req.params.id, bodyObject(req), today())
    const saved = await updateProperty(db, req.params.id, bodyObject(req), elsewhere === undefined ? {} : { rentElsewhereFrom: elsewhere })
    return saved && shownProperty(saved)
  })
  if (!property) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  res.json(property)
})
// Der Stichtag der Abrechnung (#133): heute, als JJJJ-MM-TT nach der Ortszeit des Rechners (#1231, shared/today.ts). Er
// begrenzt nur den Hinweis auf einen Rückstand auf die schon fälligen Monate. Der Wechsel des
// Zeitraums (#208) braucht ihn für die Liste der Zeiträume in der Vorschau.
// Testgriff `NKA_TEST_TODAY` (testToday.ts): ein fester Tag nur für Tests. Ohne ihn der wirkliche Tag.
const TEST_TODAY = testTodayOf(process.env.NKA_TEST_TODAY)
const today = (): string => serverDay()
// Wann eine Rechnung ausgestellt ist (#316): der Zeitpunkt in UTC und sein örtlicher Tag, aus derselben Uhr.
const issueMoment = (): { at: string; issuedOn: string } => {
  const now = serverNow()
  return { at: now.toISOString(), issuedOn: localDay(now) }
}

// Rechtswerte, die eine Behörde später veröffentlicht (Heizung PR 17, Entwurf 4.5): je Parameter und
// Jahr ein Eintrag des Vermieters mit Quelle. Installationsweit, deshalb ohne `?property=`.
app.get('/api/law-overrides', async (_req, res) => {
  res.json(lawOverrideSlots(await readData(readLawOverrides), today()))
})
app.put('/api/law-overrides/:paramId/:year', async (req, res) => {
  res.json(await writeData((db) => saveLawOverride(db, req.params.paramId, Number(req.params.year), bodyObject(req), today())))
})
app.delete('/api/law-overrides/:paramId/:year', async (req, res) => {
  const removed = await writeData((db) => removeLawOverride(db, req.params.paramId, Number(req.params.year)))
  res.json({ ok: true, removed })
})

// Objekte archivieren (#802, Entwurf 15, shared/archive.ts): Übergang von Nutzen und Lasten, Grund, beim Verkauf freiwillig
// der Kaufvertrag; `archivedOn: null` stellt wieder her. PUT statt PATCH, weil Verlauf und Wächter die Verben POST, PUT und
// DELETE kennen. Verhindert nichts; bei „verkauft“ und „übertragen“ endet das Mietkonto mit dem Übergang (#1161), sonst
// ändert sich keine Zahl.
app.put('/api/properties/:id/archive', async (req, res) => {
  const change = archiveChangeOf(bodyObject(req))
  const found = await writeData((db) => archiveProperty(db, String(req.params.id), change))
  if (!found) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  res.json((await readData(listProperties)).find((p) => p.id === req.params.id) ?? null)
})
// Was beim Archivieren offen bleibt (Rückfrage, Cockpit über alle Objekte): abgelaufene Zeiträume ohne versandte Abrechnung
// (aus `upcomingOf` mit dem Fenster des Kalenders), Kaution je Mietverhältnis mit Bestand, Belege ohne Position, offene
// Posten aus Abrechnungen. Nur lesend.
app.get('/api/properties/:id/archive-check', async (req, res) => {
  const result = await readData(async (db) => {
    const propertyId = String(req.params.id)
    const property = (await listProperties(db)).find((p) => p.id === propertyId)
    if (!property) return null
    const stock = await readStock(db)
    const day = today()
    // Gemessen wird am Übergang: gespeichert, sonst der im Fenster eingegebene (`?archivedOn=`, vor dem Archivieren),
    // sonst heute.
    const asked = typeof req.query.archivedOn === 'string' && isCalendarDay(req.query.archivedOn) ? req.query.archivedOn : null
    const asOf = property.archivedOn ?? asked ?? day
    const upcoming = await upcomingOf(db, stock, propertyId, CALENDAR_HORIZON_DAYS)
    // Sache des Veräußerers sind nur Zeiträume, die beim Wechsel abgelaufen sind (BGH VIII ZR 168/03, Leitsatz):
    // Ende bis zum Übergang (`archivedOn` ist der letzte Tag des Veräußerers, wie bei `endsWithTransfer`) und vor heute.
    // Den laufenden Zeitraum regelt der Kaufvertrag; das sagt die Rückfrage (`archiveQuestion`), nicht diese Liste.
    const rules = await rulesForProperty(db, propertyId)
    const ended = (key: PeriodKey) => periodOfKey(rules, key)?.to ?? day
    const openSettlements = upcoming.items.flatMap((i) => (i.kind === 'settlement' && i.heating === undefined && ended(i.period) < day && ended(i.period) <= asOf ? [{ label: i.label, deadline: i.date, ...(i.missing ? { missing: i.missing } : {}) }] : []))
    // Getrennte Heizkostenabrechnungen, gemessen wie die Abrechnung des Objekts
    const scoped = narrowToProperty(stock, propertyId)
    const openHeating = unsentHeatingSettlements({
      rules, tenancies: scoped.tenancies as readonly Tenancy[], units: scoped.units as readonly Unit[], costItems: scoped.costItems as readonly CostItem[],
      heatingPlants: stock.heatingPlants.filter((p) => p.propertyId === propertyId), closedHeating: stock.closedHeatingSettlements,
      booksFuel: (plantId, h) => booksFuelOfStock(stock, propertyId, plantId, h),
    }, day).filter((h) => h.to <= asOf).map(({ item: i }) => ({ label: i.label, deadline: i.date, heating: true, ...(i.missing ? { missing: i.missing } : {}) }))
    // Offene Einwendungen (#1016) ohne Grenze am Übergang: Sie richten sich gegen eine Abrechnung des Veräußerers. Nicht aus
    // `upcoming`: Mit dem Fenster des Kalenders fehlen dort Einträge ohne Termin.
    const objections = ((await openObjectionsOf(db, propertyId, stock.units as readonly Unit[], stock.tenancies as readonly Tenancy[], property.state ?? null)) ?? [])
      .map((o) => ({ tenancyId: o.tenancyId, tenantName: o.tenantName, label: o.label, receivedOn: o.date, heating: o.heating !== undefined }))
    const unitIds = new Set((stock.units as readonly Unit[]).filter((u) => u.propertyId === propertyId).map((u) => u.id))
    // Kaution je Mietverhältnis mit Bestand, auch eines vor dem Übergang beendeten (Praxistest vor 0.22): Dessen Kaution
    // rechnet der Veräußerer nach dem Auszug selbst ab (BGH VIII ZR 219/06, Leitsatz a), sie bleibt also offen; `endedOn` wählt den Satz.
    const entries = await listDepositEntries(db, propertyId)
    const deposits = (stock.tenancies as readonly Tenancy[]).filter((t) => unitIds.has(t.unitId)).flatMap((t) => {
      const balanceCents = depositState(t, entries.filter((e) => e.tenancyId === t.id)).balanceCents
      if (balanceCents <= 0) return []
      return [{ tenancyId: t.id, tenantName: t.tenantName, balanceCents, ...(t.end !== null && t.end < asOf ? { endedOn: t.end } : {}) }]
    })
    const rows = [...(await uploadRows(db)).values()].filter((r) => r.propertyId === propertyId && r.kind === 'receipt')
    const files = rows.map((r) => r.file)
    const inUse = new Set([...await invoiceFilesInUse(db, files), ...await filesAtLoans(db, files)])
    const openClaims = claimsViewOf(stock, propertyId, day).claims.filter((c) => c.openCents !== 0).map((c) => ({ tenancyId: c.tenancyId, tenantName: c.tenantName, cents: c.openCents, label: c.label }))
    // Tritt ein anderer ein (verkauft, übertragen; gespeichert, sonst `?reason=` aus dem Fenster), endet das Mietkonto mit dem
    // Übergang (#1161, `rentTransferMonth`); die Rückfrage nennt dann Mietverhältnisse, die erst danach beginnen, und
    // Ratenvereinbarungen über Mieten, die dem Erwerber gebühren.
    const askedReason = typeof req.query.reason === 'string' && (ARCHIVE_REASONS as readonly string[]).includes(req.query.reason) ? req.query.reason as ArchiveReason : null
    const transfer = passesToAcquirer(property.archiveReason ?? askedReason)
    const unitName = new Map((stock.units as readonly Unit[]).map((u) => [u.id, u.name]))
    // Durchsicht #802, Befund 4: Was erst nach dem Übergang beginnt, gehört nicht in den Bestand
    const following = transfer
      ? (stock.tenancies as readonly Tenancy[]).filter((t) => unitIds.has(t.unitId) && t.start > asOf).map((t) => ({ tenancyId: t.id, tenantName: t.tenantName, unitName: unitName.get(t.unitId) ?? '', start: t.start }))
      : []
    const transferMonth = rentTransferMonth({ archivedOn: asOf, archiveReason: property.archiveReason ?? askedReason, state: property.state ?? null })
    const installments = transferMonth === null ? [] : (stock.tenancies as readonly Tenancy[]).filter((t) => unitIds.has(t.unitId)).flatMap((t) => {
      const first = (stock.installmentPlans ?? []).filter((p) => p.tenancyId === t.id && p.subject === 'arrears')
        .flatMap((p) => (p.months ?? []).map((m) => m.month)).filter((m) => compareText(m, transferMonth) >= 0).sort(compareText)[0]
      return first === undefined ? [] : [{ tenancyId: t.id, tenantName: t.tenantName, from: first }]
    })
    const cut = asOf < day ? asOf : day
    const rentArrears = rentArrearsUntil(stock, propertyId, cut, day)
    return { items: archiveOpenItems({ openSettlements: [...openSettlements, ...openHeating], objections, deposits, inboxCount: rows.filter((r) => !inUse.has(r.file)).length, openClaims, transferOn: asOf, cut, reason: property.archiveReason ?? askedReason, following, installments, rentArrears }) }
  })
  if (!result) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  res.json(result)
})

// Offene Posten im Mietkonto bis zum Stichtag `cut` (Entwurf 15, Rückfrage): der mahnfähige Rückstand wie die Seite
// Mietkonto des Jahres (`currentArrearsOf`, mit den Abrechnungen bis zum 31.12.), dazu seine offenen Monate über alle Jahre
// (`rentStatement(...).open`, Durchsicht #802, Befund 6). **Nur, wenn das Objekt das Mietkonto führt** (Befund 1): ohne
// eine erfasste Mietzahlung stünde sonst die ganze Miete als offen da. Dieselbe Regel wie das Mietkonto
// (`recordingStart(...).fromPayment`, `isRecordedRent`): Eine Verrechnung der Vergütung für Hauswarttätigkeiten ist keine
// Zahlung. Wem der Rückstand zusteht, sagt `archiveOpenItems`. Ein Objekt, das sich nicht rechnen lässt (Einzug ohne Tag),
// nennt nichts; sein Mietkonto sagt es.
// Ob eine offene Vorauszahlung schon in einer versandten Abrechnung steckt, misst `day` (heute), wie die offenen Posten
// daneben (Praxistest vor 0.22): Sonst stünde sie nach „Gezahlte ansetzen“ als Rückstand und in der Nachzahlung.
// Gedeckt ist der Rückstand nur durch Zahlungen bis zum Übergang (`paymentsUntil`, Durchsicht K4): Eine Zahlung danach
// ändert nichts daran, was am Übergang offen war.
// Gestundetes zählt mit (#1184, `deferredAsArrears`): Es ist nicht überfällig, aber offen. Die Vereinbarungen bleiben im
// Schnappschuss, sonst tilgte die laufende Miete den gestundeten Monat (Durchsicht M1).
function rentArrearsUntil(stock: Stock, propertyId: string, cut: string, day: string): { tenancyId: string; tenantName: string; cents: number; months: string[] }[] {
  const year = Number(cut.slice(0, 4))
  try {
    const span = calendarYearPeriod(year)
    const snapshot = snapshotFor(stock, propertyId, span)
    if (!recordingStart(snapshot.payments, year).fromPayment) return []
    const options = { asOf: cut, maturityAsOf: day, paymentsUntil: cut, deferredAsArrears: true, statements: ledgerStatementsOfYear(stock, snapshot, propertyId, span) }
    const ledger = rentLedger(snapshot, options)
    const monthsOf = (tenancyId: string): string[] => (rentStatement(snapshot, tenancyId, options)?.open ?? []).map((o) => o.month)
    const out: { tenancyId: string; tenantName: string; cents: number; months: string[] }[] = []
    for (const row of ledger.rows) if (row.arrearsCents > 0) out.push({ tenancyId: row.tenancyId, tenantName: row.tenantName, cents: row.arrearsCents, months: monthsOf(row.tenancyId) })
    for (const c of ledger.carriedOnly) if (c.openCents > 0) out.push({ tenancyId: c.tenancyId, tenantName: c.tenantName, cents: c.openCents, months: monthsOf(c.tenancyId) })
    return out
  } catch (e) {
    if (e instanceof TenancyStartMissing) return []
    throw e
  }
}

// #761: Was das Löschen sperrt, vorab für die Rückfrage der Karte „Objekt“ (wie `/api/heating-plants/:id/removal`). Ohne
// Sperre der Satz zu den Belegen, die ohne Objekt bleiben.
app.get('/api/properties/:id/removal', async (req, res) => {
  const c = await readData((db) => propertyContents(db, req.params.id))
  if (!c.exists) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  const blocked = c.last ? PROPERTY_LAST_TEXT : c.inUse.length > 0 ? propertyInUseText(c.inUse) : null
  res.json({ blocked, note: blocked === null ? propertyReceiptsText(c.receipts) : '' })
})

app.delete('/api/properties/:id', async (req, res) => {
  // Logo und Briefpapier einer eigenen Gestaltung gehen mit dem Objekt (#415, Teil 2b), soweit niemand sonst sie nennt.
  const result = await writeData(async (db) => {
    const own = await readPropertyDesign(db, req.params.id)
    const removed = await removeProperty(db, req.params.id)
    if (removed.removed && own) await removeUnreferenced(DATA_DIR, letterDesignFiles(own), await referencedDesignFiles(db))
    return removed
  })
  if (result.removed) return res.json({ ok: true })
  if (result.reason !== 'inUse') {
    return result.reason === 'missing'
      ? res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
      : res.status(409).json({ error: PROPERTY_LAST_TEXT })
  }
  res.status(409).json({ error: `Dieses Objekt enthält noch ${result.inUse}. Gelöscht wird nur ein leeres Objekt, damit keine Abrechnung und keine bezahlte Rechnung verloren geht.` })
})

// ---------- Heizanlage (Heizung PR 4) ----------
// Was eine Anlage ist und was sie in dieser Version tut, steht in db/heating.ts. Das Objekt kommt
// wie bei den übrigen Datenrouten aus `?property=` (beim Anlegen auch aus dem Rumpf); bei genau
// einem Objekt gilt dieses.

app.get('/api/heating-plants', async (req, res) => {
  res.json(await readData(async (db) => listHeatingPlants(db, await propertyOf(db, req), today())))
})
// Die Vorschau der Einrichtung: welche Heizpositionen beim Anlegen zur Anlage kommen.
app.get('/api/heating-plants/assignable', async (req, res) => {
  res.json(await readData(async (db) => assignableHeatingItems(db, await propertyOf(db, req))))
})
app.post('/api/heating-plants', async (req, res) => {
  res.status(201).json(await writeData(async (db) => createHeatingPlant(db, newId(), await propertyOf(db, req, true), bodyObject(req))))
})
// Kesseltausch (Heizung PR 9): Die Anlage endet am Tag vor `date`, eine neue beginnt mit denselben
// Wohnungen (db/heating.ts, `replaceHeatingPlant`).
app.post('/api/heating-plants/:id/replace', async (req, res) => {
  const result = await writeData((db) => replaceHeatingPlant(db, req.params.id, newId(), bodyObject(req)))
  if (!result) return res.status(404).json({ error: 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.status(201).json(result)
})
// Betriebsstrom und Abzug beim Allgemeinstrom gemeinsam anlegen (Heizung PR 15, #212).
app.post('/api/heating-plants/:id/operating-power', async (req, res) => {
  let booked: Awaited<ReturnType<typeof bookOperatingPower>>
  try {
    booked = await writeData((db) => bookOperatingPower(db, req.params.id, bodyObject(req), newId))
  } catch (err) {
    // Nachprüfung von #252, G2-H1: die Rückfrage mit eigenem Kennzeichen.
    // #891: dazu der Abzug einer eindeutigen Buchung, die sich stattdessen ändern ließe (`replaceable`).
    if (err instanceof OperatingPowerQuestion) return res.status(409).json({ error: err.message, question: 'despiteExisting', replaceable: err.replaceable })
    throw err
  }
  if (!booked) return res.status(404).json({ error: 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  // #891: Geänderte Positionen sind keine neuen.
  res.status(booked.replaced ? 200 : 201).json(booked)
})
app.put('/api/heating-plants/:id', async (req, res) => {
  const plant = await writeData((db) => updateHeatingPlant(db, req.params.id, bodyObject(req)))
  if (!plant) return res.status(404).json({ error: 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(plant)
})
// Der Satz zu einer Sperre des Entfernens; derselbe in der Ablehnung und in der Auskunft davor (#720).
function plantRemovalRefusal(result: Exclude<PlantRemoval, { removed: true } | { reason: 'missing' }>): string {
  if (result.reason === 'co2') {
    return `Zu dieser Heizanlage sind CO₂-Angaben erfasst (Heizperiode ${result.periods.join(', ')}). Entfernen Sie sie auf der Seite Heizkosten, ` +
      'wenn die Anlage wirklich entfallen soll; sonst gingen sie mit ihr verloren.'
  }
  if (result.reason === 'deliveries') {
    return `An dieser Heizanlage stehen ${result.count === 1 ? 'eine Lieferung' : `${result.count} Lieferungen`}. Entfernen Sie sie auf der Seite Heizkosten, wenn die Anlage wirklich entfallen soll.`
  }
  if (result.reason === 'split') return splitRefusal(result)
  if (result.reason === 'separate') {
    return 'Die Heizkosten dieser Anlage werden getrennt abgerechnet, oder es gibt abgeschlossene Heizkostenabrechnungen oder Korrekturen der ' +
      'Heizvorauszahlung. Schalten Sie zuerst die getrennte Heizkostenabrechnung aus. Abgeschlossene Heizkostenabrechnungen bleiben als Archiv; ' +
      'solange es sie gibt, bleibt die Anlage bestehen.'
  }
  if (result.reason === 'heatingSystem') return heatingSystemRefusal(result.items, result.self, result.name)
  return `An der Heizanlage hängen noch Zähler (${result.meters.map((n) => `„${n}“`).join(', ')}). Ordnen Sie sie auf der Seite ` +
    'Zähler neu zu oder löschen Sie sie; dann lässt sich die Anlage entfernen.'
}
// Auskunft vor dem Entfernen (#720): `blocked` ist der Satz der Sperre oder `null`, `items` die Heizpositionen der Anlage
// in offenen Zeiträumen (Durchsicht von #720, M1 b; die Rückfrage der Karte nennt sie). Nichts wird geändert.
app.get('/api/heating-plants/:id/removal', async (req, res) => {
  const { block, items } = await readData(async (db) => ({ block: await heatingPlantRemovalBlock(db, req.params.id, today()), items: await heatingPlantOpenItems(db, req.params.id) }))
  if (block?.reason === 'missing') return res.status(404).json({ error: 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json({ blocked: block ? plantRemovalRefusal(block) : null, items })
})
app.delete('/api/heating-plants/:id', async (req, res) => {
  const result = await writeData((db) => removeHeatingPlant(db, req.params.id, today()))
  if (result.removed) return res.json({ ok: true, released: result.released, notice: result.notice })
  if (result.reason === 'missing') return res.status(404).json({ error: 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.status(409).json({ error: plantRemovalRefusal(result) })
})

// ---------- Heizperioden: CO₂ und Warmwasser (Heizung PR 6) ----------
// Was gespeichert wird und was nicht, steht in db/co2.ts. `:period` ist der Schlüssel der
// Heizperiode (JJJJ-MM), `?period=` beim Lesen der Zeitraum des Objekts wie bei den übrigen Routen.
const NO_PLANT = 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
app.get('/api/heating-plants/:id/periods', async (req, res) => {
  const period = typeof req.query.period === 'string' ? req.query.period : ''
  const views = await readData((db) => heatingPeriodViews(db, req.params.id, period, today()))
  if (!views) return res.status(404).json({ error: NO_PLANT })
  res.json(views)
})
app.put('/api/heating-plants/:id/periods/:period/co2', async (req, res) => {
  const saved = await writeData((db) => saveCo2Statement(db, req.params.id, req.params.period, bodyObject(req)))
  if (!saved) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
app.delete('/api/heating-plants/:id/periods/:period/co2', async (req, res) => {
  const removed = await writeData((db) => removeCo2Statement(db, req.params.id, req.params.period))
  if (removed === null) return res.status(404).json({ error: NO_PLANT })
  res.json({ ok: true, removed })
})
app.put('/api/heating-plants/:id/periods/:period/hot-water', async (req, res) => {
  const saved = await writeData((db) => saveHotWater(db, req.params.id, req.params.period, bodyObject(req)))
  if (!saved) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
// Werte eines Ablesedienstes je Wohnung und Nutzungszeitraum (Heizung PR 12): die ganze Liste der
// Heizperiode, in einer Transaktion ersetzt (db/serviceValues.ts).
app.put('/api/heating-plants/:id/periods/:period/service-values', async (req, res) => {
  const saved = await writeData((db) => saveServiceValues(db, req.params.id, req.params.period, bodyObject(req)))
  if (saved === null) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
// Schätzung nach § 9a (Heizung PR 13): je Heizperiode, Wohnung und Topf (`heat`, `water`), db/heatingEstimates.ts.
app.put('/api/heating-plants/:id/periods/:period/estimates/:unitId/:part', async (req, res) => {
  const saved = await writeData((db) => saveEstimate(db, req.params.id, req.params.period, req.params.unitId, req.params.part, bodyObject(req)))
  if (saved === null) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
app.delete('/api/heating-plants/:id/periods/:period/estimates/:unitId/:part', async (req, res) => {
  const removed = await writeData((db) => removeEstimate(db, req.params.id, req.params.period, req.params.unitId, req.params.part))
  if (removed === null) return res.status(404).json({ error: NO_PLANT })
  res.json({ ok: true, removed })
})

// Vorrat je Heizperiode (Heizung PR 8): Was gespeichert wird, steht in db/fuelStock.ts.
app.put('/api/heating-plants/:id/periods/:period/stock', async (req, res) => {
  const saved = await writeData((db) => saveStock(db, req.params.id, req.params.period, bodyObject(req)))
  if (!saved) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
app.delete('/api/heating-plants/:id/periods/:period/stock', async (req, res) => {
  const removed = await writeData((db) => removeStock(db, req.params.id, req.params.period))
  if (removed === null) return res.status(404).json({ error: NO_PLANT })
  res.json({ ok: true, removed })
})

// ---------- Eigene Heizkostenabrechnung (Heizung PR 10) ----------

// Einrichtung Schritt 7 (Entwurf 11.2): Umstellung auf die eigene Abrechnung in einer Transaktion,
// samt Anteil, Zählern und Positionen (db/heatingSelf.ts). 409 mit der Liste offener Positionen, die
// Teil und Ziel brauchen.
app.put('/api/heating-plants/:id/self', async (req, res) => {
  const body = bodyObject(req)
  const result = await writeData(async (db) => {
    const done = await setUpSelf(db, req.params.id, body, today(), newId)
    // #690, Durchsicht S1: „Erfassung ändern“ ist keine Einrichtung; der Verlauf nennt, was geschehen ist.
    if (done && body.captureOnly === true) await retitleCurrentGroup(db, 'Erfassung der Heizkostenabrechnung geändert')
    return done
  })
  if (!result) return res.status(404).json({ error: NO_PLANT })
  res.json(result)
})

// Anteil nach Verbrauch einer Heizperiode (§ 6 Abs. 4, § 7 Abs. 1 Satz 2).
app.put('/api/heating-plants/:id/periods/:period/distribution', async (req, res) => {
  const result = await writeData((db) => saveDistribution(db, req.params.id, req.params.period, bodyObject(req), today()))
  if (!result) return res.status(404).json({ error: NO_PLANT })
  res.json(result)
})

// Angaben nach § 6a HeizkostenV je Heizperiode, und Ausnahme nach § 11, Vereinbarung nach § 2, monatliche
// Information und Verbrauchervertrag ab einer Heizperiode (Heizung PR 14).
app.put('/api/heating-plants/:id/periods/:period/info', async (req, res) => {
  const result = await writeData((db) => saveHeatingInfo(db, req.params.id, req.params.period, bodyObject(req)))
  if (!result) return res.status(404).json({ error: NO_PLANT })
  res.json(result)
})
app.put('/api/heating-plants/:id/periods/:period/rules', async (req, res) => {
  const result = await writeData((db) => saveHeatingRules(db, req.params.id, req.params.period, bodyObject(req)))
  if (!result) return res.status(404).json({ error: NO_PLANT })
  res.json(result)
})

// Monatliche Verbrauchsinformation (Heizung PR 22, § 6a Abs. 1 Nr. 2, Abs. 2 HeizkostenV): die Monate einer
// Heizperiode je Mieter, und je Anlage und Monat Vergleichswert und Tag der Mitteilung (db/monthlyInfo.ts).
app.get('/api/heating-plants/:id/periods/:period/monthly-info', async (req, res) => {
  const view = await readData((db) => monthlyInfoView(db, req.params.id, req.params.period, today()))
  if (!view) return res.status(404).json({ error: NO_PLANT })
  res.json(view)
})
// Die mittlere Warmwassertemperatur bei getrenntem Warmwasser, für die Umrechnung in der Verbrauchsinformation.
app.put('/api/heating-plants/:id/periods/:period/dhw-temperature', async (req, res) => {
  const saved = await writeData((db) => saveDhwTemperature(db, req.params.id, req.params.period, bodyObject(req)))
  if (!saved) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})
app.put('/api/heating-plants/:id/monthly-info/:month', async (req, res) => {
  const saved = await writeData((db) => saveMonthlyInfoRow(db, req.params.id, req.params.month, bodyObject(req), today()))
  if (!saved) return res.status(404).json({ error: NO_PLANT })
  res.json(saved)
})

// Keine Zwischenablesung an einer Grenze: nicht möglich oder nicht durchgeführt (Entwurf 3.5).
app.put('/api/units/:id/interim-gaps/:date', async (req, res) => {
  const result = await writeData((db) => saveInterimGap(db, req.params.id, req.params.date, bodyObject(req)))
  if (!result) return res.status(404).json({ error: 'Diese Wohnung gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(result)
})
app.delete('/api/units/:id/interim-gaps/:date', async (req, res) => {
  res.json({ ok: true, removed: await writeData((db) => removeInterimGap(db, req.params.id, req.params.date)) })
})

// ---------- CO₂-Erstattung an Mieter, die selbst heizen (Heizung PR 19, #97) ----------
// Das Objekt ergibt sich beim Schreiben aus dem Mietverhältnis; gelistet wird je Objekt. Die Prüfungen stehen in
// db/co2Refunds.ts; HeatingError und PeriodError gibt die Fehlerbehandlung mit ihrem Status weiter.
const NO_REFUND = 'Diese Erstattung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
app.get('/api/co2-refunds', async (req, res) => {
  res.json(await readData(async (db) => listRefunds(db, await propertyOf(db, req))))
})
app.post('/api/co2-refunds', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    await requireReferenceInProperty(db, req, 'tenancies', bodyObject(req).tenancyId)
    return createRefund(db, newId(), bodyObject(req))
  }))
})
app.put('/api/co2-refunds/:id', async (req, res) => {
  const r = await writeData(async (db) => {
    await requireReferenceInProperty(db, req, 'tenancies', bodyObject(req).tenancyId)
    return updateRefund(db, req.params.id, bodyObject(req))
  })
  if (!r) return res.status(404).json({ error: NO_REFUND })
  res.json(r)
})
app.delete('/api/co2-refunds/:id', async (req, res) => {
  const removed = await writeData((db) => removeRefund(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_REFUND })
  res.json({ ok: true })
})

// ---------- Kontoauszug (#188) ----------
// Einlesen in zwei Schritten wie „als bezahlt erfassen“: Die Vorschau plant und schreibt nichts, das Übernehmen plant in
// der Schreibschlange neu und schreibt nur, wenn die Marke noch stimmt. Die Datei kommt beide Male vom Browser und wird
// nie auf die Platte geschrieben (eigener multer im Arbeitsspeicher). Bankdaten gehen nie an eine KI (bank-waechter.test.ts).
const bankUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ZIP_TOTAL_BYTES, files: 1 }, defParamCharset: 'utf8' })
const BANK_TOO_BIG = `Die Datei ist zu groß für Kontoauszüge; höchstens ${MAX_ZIP_TOTAL_BYTES / 1024 / 1024} MB sind möglich. Bitte rufen Sie bei Ihrer Bank kürzere Zeiträume ab.`
// `table`: die Spalten einer CSV-Datei der Bank (#1018); ohne Plan, solange dazu etwas offen ist
type BankPlan = { plan: ImportPlan | null, token: string, table?: BankTablePreview }
async function bankPlanOf(db: Database, req: Request): Promise<BankPlan> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine Datei mit Kontoauszügen.')
  const decisions = decisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const stock = await readBankStock(db)
  let table: BankTablePreview | undefined
  let read = null
  if (isTableFile(file.buffer, file.originalname)) {
    const choices = bankTableDecisionsOf(bodyObject(req).table)
    if (!choices) throw new RouteProblem(400, 'Die Zuordnung der Spalten ist nicht lesbar. Bitte laden Sie die Seite neu.')
    const result = readBankTable(file.buffer, choices, { accounts: bankAccountChoices(stock), today: today() })
    if ('problem' in result) throw new RouteProblem(400, result.problem)
    table = result.preview
    if (result.read === null) return { plan: null, token: '', table }
    read = result.read
  }
  read ??= readBankFile(file.buffer, file.originalname)
  if (read.statements.length === 0) throw new RouteProblem(400, [...new Set(read.problems.map((p) => p.message))].join(' ') || 'Die Datei enthält keinen Kontoauszug.')
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex')
  const plan = planBankImport(read, stock, decisions, { sha256, name: file.originalname }, newId, new Date().toISOString())
  // Bringt die CSV-Datei nichts Neues, werden auch keine „übrigen Umsätze“ eingelesen (#1387)
  if (table && plan.questions.length === 0 && plan.writes.days.length === 0) table = { ...table, notices: table.notices.map((n) => ({ ...n, text: n.text.replace(OTHERS_READ, '') })) }
  return { plan, token: importToken(plan, decisions), ...(table ? { table } : {}) }
}
const bankPreview = ({ plan, token, table }: BankPlan) => ({
  questions: plan?.questions ?? [], findings: plan?.findings ?? [], summary: plan?.summary ?? { stored: 0, knownDays: 0, pending: 0 }, sentence: plan?.sentence ?? '',
  ready: plan?.ready ?? false, token, ...(table ? { table } : {}),
})
// Zu jeder Rückfrage nach einem Eingang ein Vorschlag, wenn die Mieternummer im Zweck (#1085, über alle Objekte) oder
// Name und Betrag zu genau einem Mietverhältnis passen (bank/importSuggest.ts). Nur in der Antwort der Vorschau; Plan
// und Prüfmarke bleiben, wie sie sind.
async function withSuggestions(db: Database, preview: ReturnType<typeof bankPreview>): Promise<ReturnType<typeof bankPreview>> {
  const entries = preview.questions.filter((q) => q.type === 'entry')
  if (entries.length === 0) return preview
  const years = new Set(entries.flatMap((q) => {
    const y = Number(q.bookingDate.slice(0, 4))
    return [y - 1, y, y + 1]
  }))
  const [blocked, soll, rows] = await Promise.all([
    blockedTenanciesOf(db),
    bankLedgerOf(db, years, { sollOnly: true }).then((l) => l.monthlySollCents),
    db.select({ id: tenanciesTable.id, tenantName: tenanciesTable.tenantName, start: tenanciesTable.start, end: tenanciesTable.end, tenantNumber: tenanciesTable.tenantNumber }).from(tenanciesTable),
  ])
  return {
    ...preview,
    questions: preview.questions.map((q) => {
      if (q.type !== 'entry') return q
      const suggestion = suggestForQuestion(q, rows, soll, blocked)
      return suggestion ? { ...q, suggestion } : q
    }),
  }
}
app.post('/api/bank/import/plan', bankUpload.single('statement'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => withSuggestions(db, bankPreview(await bankPlanOf(db, req)))))
})
app.post('/api/bank/import', bankUpload.single('statement'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Übernommen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: BankPlan } | { done: BankPlan }> => {
    const planned = await bankPlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan?.ready) throw new RouteProblem(400, 'Bitte beantworten Sie zuerst die Rückfragen.')
    await applyBankImport(db, planned.plan.writes)
    return { done: planned }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: bankPreview(result.stale) })
  res.json({ ok: true, sentence: result.done.plan?.sentence ?? '' })
})
// ---------- Einlesen aus einer Tabelle (#695) ----------
// Zählerstände aus einer CSV-Datei, in zwei Schritten wie der Kontoauszug: Die Vorschau plant und schreibt nichts, das
// Einlesen plant in der Schreibschlange neu und schreibt nur, wenn die Marke noch stimmt. Das Objekt kommt aus
// `?property=`, nie aus einer Spalte. Die Datei bleibt im Arbeitsspeicher. Regeln in tableImport/readingImport.ts.
const eInvoiceXmlUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: UPLOAD_MAX_BYTES, files: 1 } })
const tableUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_TABLE_BYTES, files: 1 }, defParamCharset: 'utf8' })
const tableTooBig = (split = 'zum Beispiel je Jahr') => `Die Datei ist zu groß für eine Tabelle; höchstens ${MAX_TABLE_BYTES / 1024 / 1024} MB sind möglich. Bitte teilen Sie die Tabelle auf, ${split}.`
type ReadingTablePlan = { plan: ReadingImportPlan, token: string }
async function readingTablePlanOf(db: Database, req: Request): Promise<ReadingTablePlan> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Zählerständen.')
  const decisions = readingDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const propertyId = await propertyOf(db, req)
  const stock = await readStock(db)
  const scoped = narrowToProperty(stock, propertyId)
  const problem = readingTableProblem(read.table, hasTwoTariffMeter(scoped.meters))
  if (problem !== null) throw new RouteProblem(400, problem)
  const plan = await planReadingImport(read.table, scoped, decisions, {
    today: today(),
    ...closedForReadings(stock, propertyId),
    refusal: (reading) => readingRefusal(db, reading),
  })
  return { plan, token: readingImportToken(plan, decisions) }
}
const readingTablePreview = ({ plan, token }: ReadingTablePlan): ReadingImportPreview =>
  ({ rows: plan.rows, choices: plan.choices, meters: plan.meters, ...(plan.numberQuestion ? { numberQuestion: plan.numberQuestion } : {}), ...(plan.tariffHints ? { tariffHints: plan.tariffHints } : {}), summary: plan.summary, ready: plan.ready, token })
// Hat das Objekt einen Zähler mit zwei Tarifen (#1023), kennen Vorlage und Ableseliste die Spalte „Stand NT“.
const hasTwoTariffs = async (db: Database, req: Request): Promise<boolean> => {
  const stock = await readStock(db)
  return hasTwoTariffMeter((typeof req.query.property === 'string' ? narrowToProperty(stock, await propertyOf(db, req)) : stock).meters)
}
app.get('/api/import/readings/template', async (req, res) => {
  const two = await readData((db) => hasTwoTariffs(db, req))
  res.set('Content-Disposition', 'attachment; filename="zaehlerstaende-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(two ? READING_TEMPLATE_TWO_TARIFFS : READING_TEMPLATE))
})
app.post('/api/import/readings/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => readingTablePreview(await readingTablePlanOf(db, req))))
})
app.post('/api/import/readings', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: ReadingTablePlan } | { done: number }> => {
    const planned = await readingTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan.ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    await insertReadings(db, planned.plan.writes, newId, readingImportTitle(planned.plan.writes.length))
    return { done: planned.plan.writes.length }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: readingTablePreview(result.stale) })
  res.json({ ok: true, sentence: `${readingImportTitle(result.done)}.`, written: result.done })
})

// Zählerstände zu einem Stichtag (#1004): alle Zähler eines Objekts mit einem Datum in einer Tabelle. Ganz oder gar
// nicht, je Stand derselbe Wächter wie POST /api/readings (`readingRefusal`), alle Ablehnungen auf einmal mit dem Namen
// des Zählers; ein Eintrag im Verlauf, dessen Gruppe die Antwort für „Rückgängig“ nennt.
const onDateTitle = (n: number, date: string): string =>
  `${n.toLocaleString('de-DE')} ${n === 1 ? 'Zählerstand' : 'Zählerstände'} zum ${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)} erfasst`
app.post('/api/readings/on-date', async (req, res) => {
  const body = bodyObject(req)
  const date = body.date
  if (typeof date !== 'string' || !isCalendarDay(date)) throw new RouteProblem(400, 'Bitte geben Sie das Datum der Ablesung an.')
  const list = Array.isArray(body.readings) ? body.readings : []
  if (list.length === 0) throw new RouteProblem(400, 'Bitte tragen Sie mindestens einen Zählerstand ein.')
  const entries = list.map((r: unknown) => (r !== null && typeof r === 'object' ? r as Record<string, unknown> : {}))
  const meterIds = entries.map((r) => r.meterId)
  if (meterIds.some((id) => typeof id !== 'string' || id === '')) throw new RouteProblem(400, 'Ein Zählerstand nennt keinen Zähler.')
  if (new Set(meterIds).size !== meterIds.length) throw new RouteProblem(400, 'Ein Zähler steht zweimal in der Liste.')
  const result = await writeData(async (db) => {
    const meters = new Map((await readStock(db)).meters.map((m) => [m.id, m]))
    const bodies = entries.map((r) => ({ meterId: r.meterId, date, value: r.value, ...(r.lowValue != null ? { lowValue: r.lowValue } : {}), ...(typeof r.note === 'string' && r.note.trim() !== '' ? { note: r.note } : {}) }))
    const refusals: string[] = []
    // Ein Lauf gehört zu einem Objekt, auch ohne `?property=` (Durchsicht S4): Die Route ist neu, kein alter Aufrufer
    // schickt Zähler mehrerer Objekte, und ein Eintrag im Verlauf über zwei Häuser wäre schwer zu verstehen.
    const found = bodies.map((b) => meters.get(String(b.meterId)))
    if (found.some((m) => m === undefined)) throw new RouteProblem(400, 'Einen der Zähler gibt es nicht mehr. Bitte laden Sie die Seite neu.')
    const owners = await Promise.all(bodies.map((b) => propertyOfRecord(db, 'meters', String(b.meterId))))
    if (new Set(owners).size > 1) throw new RouteProblem(400, 'Die Zähler gehören zu verschiedenen Objekten. Erfassen Sie die Stände je Objekt.')
    for (const b of bodies) {
      const meter = meters.get(String(b.meterId))
      if (!meter) continue
      await requireReferenceInProperty(db, req, 'meters', b.meterId)
      if (typeof b.value !== 'number' || !Number.isFinite(b.value) || b.value < 0) {
        refusals.push(`${meter.name}: Der Zählerstand fehlt oder ist keine Zahl ab 0.`)
        continue
      }
      const refusal = await readingRefusal(db, b)
      if (refusal !== null) refusals.push(`${meter.name}: ${refusal}`)
    }
    if (refusals.length > 0) throw new RouteProblem(400, `${refusals.join(' ')} Gespeichert wurde nichts.`)
    const title = onDateTitle(bodies.length, date)
    const { groupId } = await insertReadings(db, bodies, newId, title)
    return { written: bodies.length, sentence: `${title}.`, groupId }
  })
  res.json({ ok: true, ...result })
})

// Eine Ableseliste als PDF oder Bild per KI lesen (#896). Die Route schreibt nichts: Sie gibt die gelesenen Zeilen als
// CSV-Datei zurück, und der Browser plant und liest sie über die beiden Routen oben ein, genau wie eine eigene Tabelle.
// Das PDF liest der Browser (client/src/readingListIntake.ts): je Seite der Text oder ein Bild (`layout`, Bilder im Feld
// `pages`), ein Foto als einziges Bild. Alles bleibt im Arbeitsspeicher, nichts kommt in den Belegordner (eine
// Ableseliste ist kein Beleg). Anbieter und Bestätigung externer Dienste wie bei den Belegen (ai/index.ts), Strom und
// Abbruch über `aiResponse`. Regeln und Gegenprüfung in extractReadingList.ts.
const LIST_IMAGE_MAX_BYTES = 20 * 1024 * 1024
const listUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIST_IMAGE_MAX_BYTES, files: READING_LIST_MAX_PAGES, fieldSize: 2 * 1024 * 1024 }, defParamCharset: 'utf8' })
const LIST_TOO_BIG = `Ein Bild der Liste ist größer als ${LIST_IMAGE_MAX_BYTES / 1024 / 1024} MB. Bitte verkleinern Sie das Foto oder wählen Sie das PDF.`
// Alle Bilder zusammen: Sie liegen im Arbeitsspeicher, 30 Bilder zu je 20 MB wären 600 MB. Eine Liste aus 30 Seiten
// mit der Kante 1800 braucht als JPEG rund 15 MB. Geprüft wird die angekündigte Länge vor dem Lesen und die Summe danach
// (ohne Angabe der Länge). Vor dem Lesen wird der Rumpf verworfen, nicht gespeichert, und erst dann geantwortet: Ein
// Browser, dem die Verbindung mitten im Senden geschlossen wird, meldet nur einen Netzfehler statt des Satzes.
const LIST_TOTAL_MAX_BYTES = 60 * 1024 * 1024
const LIST_TOTAL_TOO_BIG = `Die Bilder der Liste sind zusammen größer als ${LIST_TOTAL_MAX_BYTES / 1024 / 1024} MB. Bitte teilen Sie die Liste auf oder verkleinern Sie die Fotos.`
// Ohne angekündigte Länge (stückweise gesendet) ließe sich die Summe erst nach dem Lesen prüfen; ein Browser kündigt
// sie bei einem Formular immer an, deshalb wird eine solche Anfrage abgelehnt (411), ebenfalls erst nach dem Verwerfen.
const LIST_LENGTH_MISSING = 'Die Anfrage nennt ihre Länge nicht. Bitte laden Sie die Seite neu und wählen Sie die Datei noch einmal.'
const listTotalLimit = (req: Request, res: Response, next: NextFunction) => {
  const length = req.headers['content-length']
  const refuse = length === undefined ? { status: 411, error: LIST_LENGTH_MISSING }
    : Number(length) > LIST_TOTAL_MAX_BYTES + LIST_LAYOUT_ALLOWANCE ? { status: 413, error: LIST_TOTAL_TOO_BIG }
    : null
  if (refuse) {
    req.on('end', () => res.status(refuse.status).json({ error: refuse.error }))
    req.resume()
    return
  }
  next()
}
// Platz für `layout` (Text der Seiten) und die Ränder der Formularteile neben den Bildern.
const LIST_LAYOUT_ALLOWANCE = 4 * 1024 * 1024
app.post('/api/import/readings/read', listTotalLimit, listUpload.array('pages', READING_LIST_MAX_PAGES), inRequest, async (req, res) => {
  const images = Array.isArray(req.files) ? req.files : []
  if (images.reduce((sum, i) => sum + i.size, 0) > LIST_TOTAL_MAX_BYTES) return res.status(413).json({ error: LIST_TOTAL_TOO_BIG })
  const read = listPagesOf(bodyObject(req).layout, images, bodyObject(req).shortened)
  if ('problem' in read) return res.status(400).json({ error: read.problem })
  const twoTariffs = await readData((db) => hasTwoTariffs(db, req))
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  try {
    const result = await extractReadingList(read, effectiveSettings(), { signal, stats, onProgress, twoTariffs })
    answer.done({ ...result, stats })
  } catch (err) {
    const service = isProviderError(err) ? err.service : undefined
    const provider = isProviderError(err) ? err.provider : undefined
    answer.fail({ error: messageOf(err), reason: reasonOf(err), ...(service ? { service } : {}), ...(provider ? { provider } : {}), stats })
  }
})

// Mietverhältnisse aus einer CSV-Datei (#695, zweite Stufe), derselbe Ablauf. Regeln in tableImport/tenancyImport.ts.
type TenancyTablePlan = { plan: TenancyImportPlan, token: string }
async function tenancyTablePlanOf(db: Database, req: Request): Promise<TenancyTablePlan> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Mietverhältnissen.')
  const decisions = tenancyDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const problem = tenancyTableProblem(read.table)
  if (problem !== null) throw new RouteProblem(400, problem)
  const propertyId = await propertyOf(db, req)
  const stock = await readStock(db)
  const scoped = narrowToProperty(stock, propertyId)
  const rules = rulesOf(stock.properties.find((p) => p.id === propertyId))
  // Abgeschlossene Zeiträume des Objekts; ein Mietverhältnis, das einen davon berührt, wird nicht angelegt.
  const closed = scoped.closedSettlements.flatMap((c) => {
    const period = periodOfKey(rules, c.period)
    return period ? [period] : []
  }).sort((a, b) => compareText(a.from, b.from))
  const heating = closedHeatingOf(stock, propertyId, rules)
  const plan = await planTenancyImport(read.table, { units: scoped.units, tenancies: scoped.tenancies }, decisions, {
    closedAt: (span) => {
      const hit = closed.find((p) => compareText(span.start, p.to) <= 0 && (span.end === null || compareText(span.end, p.from) >= 0))
      return hit ? periodLabel(hit) : null
    },
    heatingClosedAt: (unitId, span) => heatingClosedForTenancy(unitId, span, heating.periods, heating.plants, scoped.units),
    separateHeatingAt: (unitId, span) => {
      const unit = scoped.units.find((u) => u.id === unitId)
      const plant = unit ? separateHeatingPlant(unit, heating.plants) : null
      if (!plant) return null
      // Mit eigener Heizperiode (Weg d) erst ab dem Beginn der offenen Spanne; bei H = P gilt die Aufteilung durchgehend.
      const open = plant.separateSpans.find((sp) => sp.until === null)
      if (hasOwnRhythm(plant) && open && span.end !== null && compareText(span.end.slice(0, 7), open.from) < 0) return null
      return plant.name
    },
    refusal: (body) => tenancyRefusal(db, body),
  })
  return { plan, token: tenancyImportToken(plan, decisions) }
}
const tenancyTablePreview = ({ plan, token }: TenancyTablePlan): TenancyImportPreview =>
  ({ entries: plan.entries, choices: plan.choices, units: plan.units, rows: plan.rows, summary: plan.summary, ready: plan.ready, token })
app.get('/api/import/tenancies/template', (_req, res) => {
  res.set('Content-Disposition', 'attachment; filename="mietverhaeltnisse-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(TENANCY_TEMPLATE))
})
app.post('/api/import/tenancies/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => tenancyTablePreview(await tenancyTablePlanOf(db, req))))
})
app.post('/api/import/tenancies', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: TenancyTablePlan } | { done: number }> => {
    const planned = await tenancyTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan.ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    await insertTenancies(db, planned.plan.writes, newId, tenancyImportTitle(planned.plan.writes.length))
    return { done: planned.plan.writes.length }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: tenancyTablePreview(result.stale) })
  res.json({ ok: true, sentence: `${tenancyImportTitle(result.done)}.`, written: result.done })
})

// Dienstleister aus einer CSV-Datei (#1277), derselbe Ablauf, für den ganzen Bestand. Regeln in tableImport/contractorImport.ts.
async function contractorTablePlanOf(db: Database, req: Request): Promise<{ plan: ContractorImportPlan, token: string }> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Dienstleistern.')
  const decisions = contractorDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer, CONTRACTOR_TABLE)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const plan = planContractorImport(read.table, await listContractors(db), decisions)
  return { plan, token: contractorImportToken(plan) }
}
const contractorTablePreview = ({ plan: { batch: _batch, ...plan }, token }: { plan: ContractorImportPlan, token: string }): ContractorImportPreview => ({ ...plan, token })
app.get('/api/import/contractors/template', (_req, res) => {
  res.set('Content-Disposition', 'attachment; filename="dienstleister-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(CONTRACTOR_TEMPLATE))
})
app.post('/api/import/contractors/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => contractorTablePreview(await contractorTablePlanOf(db, req))))
})
app.post('/api/import/contractors', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: { plan: ContractorImportPlan, token: string } } | { done: ContractorBatchResult }> => {
    const planned = await contractorTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    const { batch, ready } = planned.plan
    if (!ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    return { done: await writeContractorBatch(db, batch, newId, contractorImportTitle(batch.create.length, batch.fill.length)) }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: contractorTablePreview(result.stale) })
  res.json({ ok: true, ...result.done })
})
// Kosten eines Objekts (#1024), derselbe Ablauf. Regeln in tableImport/costImport.ts.
async function costTablePlanOf(db: Database, req: Request): Promise<{ plan: CostImportPlan, token: string }> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Kosten.')
  const decisions = costDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer, COST_TABLE)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const propertyId = await propertyOf(db, req)
  const stock = await readStock(db)
  const property = stock.properties.find((p) => p.id === propertyId)
  const scoped = narrowToProperty(stock, propertyId)
  const within = hasVatTenancyIn(stock.tenancies, stock.units, propertyId)
  const plan = await planCostImport(read.table, {
    property: { id: propertyId, name: property?.name ?? '', kind: property?.kind ?? null }, properties: stock.properties, units: scoped.units, items: scoped.costItems, rules: rulesOf(property),
    closed: new Set(scoped.closedSettlements.map((c) => c.period)), vatIn: within('0000-01-01', '9999-12-31') ? within : null, today: today(),
  }, decisions, (write) => previewCostItem(db, write))
  return { plan, token: costImportToken(plan) }
}
const costTablePreview = ({ plan: { writes: _writes, ...plan }, token }: { plan: CostImportPlan, token: string }): CostImportPreview => ({ ...plan, token })
app.get('/api/import/costs/template', (_req, res) => {
  res.set('Content-Disposition', 'attachment; filename="kosten-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(COST_TEMPLATE))
})
app.post('/api/import/costs/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => costTablePreview(await costTablePlanOf(db, req))))
})
app.post('/api/import/costs', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: { plan: CostImportPlan, token: string } } | { done: CostImportPlan }> => {
    const planned = await costTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan.ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    await insertCostItems(db, planned.plan.writes, newId, costImportTitle(planned.plan.writes.length))
    return { done: planned.plan }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: costTablePreview(result.stale) })
  res.json({ ok: true, created: result.done.writes.length, sentence: costImportSentence(result.done), rejected: rejectedText(result.done.rows) })
})

// Wohnungen eines Objekts (#1019), derselbe Ablauf. Regeln in tableImport/unitImport.ts.
async function unitTablePlanOf(db: Database, req: Request): Promise<{ plan: UnitImportPlan, token: string, propertyId: string }> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Wohnungen.')
  const decisions = unitDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer, UNIT_TABLE)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const propertyId = await propertyOf(db, req)
  const stock = await readStock(db)
  const property = stock.properties.find((p) => p.id === propertyId)
  // Nicht aus `readStock`: Dem fehlen die Angaben ohne Einfluss auf die Rechnung (Etage, Notiz)
  const units = (await readStoredUnits(db)).filter((u) => u.propertyId === propertyId)
  const plan = await planUnitImport(read.table, {
    property: { id: propertyId, name: property?.name ?? '', kind: property?.kind ?? null }, properties: stock.properties, units, today: today(),
  }, decisions, (id, body) => unitRefusal(db, id, id === null ? { ...body, propertyId } : body))
  return { plan, token: unitImportToken(plan), propertyId }
}
const unitTablePreview = ({ plan: { creates: _creates, fills: _fills, ...plan }, token }: { plan: UnitImportPlan, token: string }): UnitImportPreview => ({ ...plan, token })
app.get('/api/import/units/template', (_req, res) => {
  res.set('Content-Disposition', 'attachment; filename="wohnungen-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(UNIT_TEMPLATE))
})
app.post('/api/import/units/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => unitTablePreview(await unitTablePlanOf(db, req))))
})
app.post('/api/import/units', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: { plan: UnitImportPlan, token: string } } | { done: UnitImportPlan }> => {
    const planned = await unitTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan.ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    await writeTableUnits(db, planned.plan, planned.propertyId, newId, unitImportTitle(planned.plan))
    return { done: planned.plan }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: unitTablePreview(result.stale) })
  res.json({ ok: true, created: result.done.creates.length, sentence: `${unitImportTitle(result.done)}.`, rejected: rejectedText(result.done.rows) })
})

// Zahlungen und Kautionen eines Objekts (#1024), derselbe Ablauf. Regeln in tableImport/paymentImport.ts.
async function paymentTablePlanOf(db: Database, req: Request): Promise<{ plan: PaymentImportPlan, token: string }> {
  const file = req.file
  if (!file) throw new RouteProblem(400, 'Bitte wählen Sie eine CSV-Datei mit Zahlungen.')
  const decisions = paymentDecisionsOf(bodyObject(req).decisions)
  if (!decisions) throw new RouteProblem(400, 'Die Antworten auf die Rückfragen sind nicht lesbar. Bitte laden Sie die Seite neu.')
  const read = readCsv(file.buffer, PAYMENT_TABLE)
  if ('problem' in read) throw new RouteProblem(400, read.problem)
  const propertyId = await propertyOf(db, req)
  const stock = await readStock(db)
  const property = stock.properties.find((p) => p.id === propertyId)
  const scoped = narrowToProperty(stock, propertyId)
  const own = new Set(scoped.tenancies.map((t) => t.id))
  const deposits = (await readDepositEntries(db)).filter((e) => own.has(e.tenancyId))
  const [linked, offset] = [await db.select({ payment: bankTransactionLinks.paymentId, deposit: bankTransactionLinks.depositEntryId }).from(bankTransactionLinks), await offsetPaymentIds(db)]
  const fromBank = new Set(linked.flatMap((l) => [l.payment, l.deposit]))
  // Ohne Geldfluss: die Verrechnung der Kaution und die Aufrechnung im Anschreiben, wie beim Kontoauszug (db/bank.ts)
  const bound = new Set([...deposits.flatMap((e) => (e.paymentId ? [e.paymentId] : [])), ...offset])
  const { views } = await readBankState(db, { monthlySollCents: () => null })
  const started = recordingStart(scoped.payments, Number(today().slice(0, 4)))
  const [elsewhere, transfer] = [property?.rentElsewhereFrom ?? null, property ? rentTransferMonth(property) : null]
  const plan = await planPaymentImport(read.table, {
    property: { id: propertyId, name: property?.name ?? '' }, properties: stock.properties, units: scoped.units, tenancies: scoped.tenancies,
    elsewhere: stock.properties.filter((p) => p.id !== propertyId).flatMap((p) => narrowToProperty(stock, p.id).tenancies.map((t) => ({ tenantName: t.tenantName, property: p.name }))),
    recorded: [
      ...[...scoped.payments, ...stock.claimPayments.filter((p) => own.has(p.tenancyId))].filter((p) => !bound.has(p.id))
        .map((p) => ({ tenancyId: p.tenancyId, date: p.date, amountCents: p.amountCents, type: p.kind ?? 'rent', month: p.designatedMonth ?? null, note: p.note ?? '', fromBank: fromBank.has(p.id) })),
      ...deposits.filter((e) => e.kind === 'received' || e.kind === 'refunded').map((e) => ({ tenancyId: e.tenancyId, date: e.date, amountCents: e.kind === 'refunded' ? -e.amountCents : e.amountCents, type: 'deposit' as const, month: null, note: e.note ?? '', fromBank: fromBank.has(e.id) })),
    ],
    deposits,
    openBank: views.flatMap((v) => (v.openCents !== 0 && (v.suggestion === null || own.has(v.suggestion.tenancyId)) ? [{ tenancyId: v.suggestion?.tenancyId ?? null, date: v.bookingDate, amountCents: v.openCents }] : [])),
    ledgerStart: started.fromPayment ? started.start.slice(0, 7) : null,
    rentEnds: transfer !== null && (elsewhere === null || transfer <= elsewhere) ? { from: transfer, why: 'transfer' } : elsewhere !== null ? { from: elsewhere, why: 'elsewhere' } : null,
    today: today(),
  }, decisions, (body) => paymentRefusal(db, body))
  return { plan, token: paymentImportToken(plan) }
}
const paymentTablePreview = ({ plan: { payments: _payments, deposits: _deposits, ...plan }, token }: { plan: PaymentImportPlan, token: string }): PaymentImportPreview => ({ ...plan, token })
app.get('/api/import/payments/template', (_req, res) => {
  res.set('Content-Disposition', 'attachment; filename="zahlungen-vorlage.csv"')
  res.type('text/csv; charset=utf-8').send(csvTemplate(PAYMENT_TEMPLATE))
})
app.post('/api/import/payments/plan', tableUpload.single('table'), inRequest, async (req, res) => {
  res.json(await readData(async (db) => paymentTablePreview(await paymentTablePlanOf(db, req))))
})
app.post('/api/import/payments', tableUpload.single('table'), inRequest, async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Eingelesen wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: { plan: PaymentImportPlan, token: string } } | { done: PaymentImportPlan }> => {
    const planned = await paymentTablePlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (!planned.plan.ready) throw new RouteProblem(400, 'In dieser Tabelle ist nichts einzulesen, oder eine Rückfrage der Vorschau ist noch nicht beantwortet.')
    await insertTablePayments(db, planned.plan, newId, paymentImportTitle(planned.plan.summary.create))
    return { done: planned.plan }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: paymentTablePreview(result.stale) })
  res.json({ ok: true, created: result.done.summary.create, sentence: paymentImportSentence(result.done), rejected: rejectedText(result.done.rows) })
})

app.get('/api/bank/accounts', async (_req, res) => {
  res.json(await readData((db) => readBankAccounts(db)))
})
app.put('/api/bank/accounts/:id', async (req, res) => {
  res.json(await writeData((db) => updateBankAccount(db, req.params.id, bodyObject(req), new Date().toISOString())))
})
app.put('/api/bank/accounts/:id/foreign-days/:day', async (req, res) => {
  const { done } = bodyObject(req)
  if (typeof done !== 'boolean') throw new RouteProblem(400, 'Der Hinweis ist entweder erledigt oder offen.')
  await writeData((db) => setForeignDayDone(db, req.params.id, req.params.day, done))
  res.json({ ok: true })
})
app.delete('/api/bank/refused-statements/:id', async (req, res) => {
  await writeData((db) => removeRefusedStatement(db, req.params.id))
  res.json({ ok: true })
})
// Gemerkte Zahler (Rückfrage beim Einlesen): ansehen und entfernen. Entfernt fragt das nächste Einlesen wieder nach;
// schon gespeicherte Umsätze und Zuordnungen bleiben.
app.get('/api/bank/payers', async (_req, res) => {
  res.json(await readData((db) => readTenancyPayers(db)))
})
app.delete('/api/bank/payers/:id', async (req, res) => {
  await writeData((db) => removeTenancyPayer(db, req.params.id))
  res.json({ ok: true })
})
app.delete('/api/bank/accounts/:id', async (req, res) => {
  await writeData((db) => removeBankAccount(db, req.params.id))
  res.json({ ok: true })
})
app.delete('/api/bank/imports/:id', async (req, res) => {
  await writeData((db) => removeBankImport(db, req.params.id))
  res.json({ ok: true })
})

// #790, zweite Durchsicht M1: gezahlte Vorauszahlungen, die eine abgeschlossene Abrechnung nicht anrechnet, je Posten
// (laterPrepayments.ts). Gerechnet zum Tag `asOf`, mit derselben Tilgung und denselben Abrechnungen wie das Mietkonto. Ein
// Objekt, das sich nicht rechnen lässt (Einzug ohne Tag, `requireTenancyStarts`, oder ein anderer Fehler seiner Rechnung),
// trägt nichts bei und hält die übrigen nicht auf; sein Mietkonto und seine Abrechnung sagen es dem Vermieter. Je Bestand
// und Tag gemerkt (`onStock`), denn Mietkonto, Übersicht und Kontoauszug fragen es jeweils.
// Vierte Durchsicht S3: im selben Durchgang der mahnfähige Rückstand heute je Mietverhältnis (`arrears`, wie das Mietkonto
// des laufenden Jahres mit Übertrag), damit der Posten sagen kann, was sich damit ausgleicht.
type LedgerFacts = { later: ReadonlyMap<string, number>; arrears: ReadonlyMap<string, number> }
// Der Rückstand heute je Mietverhältnis aus dem Mietkonto des laufenden Jahres, gerechnet wie die Seite Mietkonto
// (`ledgerInputOf`: Abrechnungen bis zum 31.12. des Jahres). Die eine Stelle für den Kontoauszug und den Ausgleich mit
// nachgezahlten Vorauszahlungen (#790, fünfte Durchsicht KANN): Beide lesen denselben Betrag.
function currentArrearsOf(ledger: ReturnType<typeof rentLedger>): Map<string, Omit<RentAccount, 'month'>> {
  const uncertainOf = (list: readonly NotDemandable[]) => list.some((n) => n.reason === 'creditedAsPaid')
  const out = new Map<string, Omit<RentAccount, 'month'>>()
  for (const row of ledger.rows) out.set(row.tenancyId, { arrearsCents: row.arrearsCents, uncertain: uncertainOf(row.notDemandable) })
  for (const c of ledger.carriedOnly) out.set(c.tenancyId, { arrearsCents: c.openCents, uncertain: uncertainOf(c.notDemandable) })
  return out
}
// Die abgeschlossenen Abrechnungen eines Objekts für das Mietkonto eines Kalenderjahrs: `ledgerStatementsOfYear`
// (ledgerStatements.ts), dieselbe Stelle für Mietkonto, Rückstand und Kontoauszug.
function ledgerFactsOfStock(stock: Stock, asOf: string): LedgerFacts {
  return onStock(stock, `ledgerFacts:${asOf}`, () => computeLedgerFacts(stock, asOf))
}
const laterPrepaymentsOfStock = (stock: Stock, asOf: string): ReadonlyMap<string, number> => ledgerFactsOfStock(stock, asOf).later
function computeLedgerFacts(stock: Stock, asOf: string): LedgerFacts {
  const out = new Map<string, number>()
  const arrears = new Map<string, number>()
  const closedOfStock: readonly StoredClosedSettlement[] = stock.closedSettlements
  const closedHeatingOfStock: readonly StoredClosedHeatingSettlement[] = stock.closedHeatingSettlements
  if (closedOfStock.length === 0 && closedHeatingOfStock.length === 0) return { later: out, arrears }
  const year = Number(asOf.slice(0, 4))
  for (const property of stock.properties) {
    try {
      // #651: je Objekt gemerkt am Ausschnitt (propertyMemo.ts); ein Schreiben an einem anderen Objekt rechnet nur dieses
      // neu. Bis zum Ende des Folgejahrs, damit auch ein vor seinem Ende abgeschlossener Zeitraum dabei ist.
      for (const [key, cents] of laterPrepaymentsOfProperty(stock, property.id, asOf)) out.set(key, cents)
      // Der Rückstand dagegen wie im Mietkonto und im Kontoauszug (`currentArrearsOf`), dasselbe Gemerkte wie die Seite.
      const ledger = rentLedgerOfStock(stock, property.id, year, asOf)
      for (const [tenancyId, a] of currentArrearsOf(ledger)) if (a.arrearsCents > 0) arrears.set(tenancyId, a.arrearsCents)
    } catch (e) {
      if (!(e instanceof TenancyStartMissing)) console.error(`Nachgezahlte Vorauszahlungen für Objekt ${property.id} nicht berechnet: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { later: out, arrears }
}
const withLaterPrepayments = (stock: Stock, asOf: string) => ({ ...stock, laterPrepayments: laterPrepaymentsOfStock(stock, asOf) })
// `claimsOfStock` über die ganze Installation, je Bestand und Tag einmal (#1079): Die offenen Posten jedes Objekts lesen
// daraus nur ihren Teil, und die Übersicht aller Objekte fragt sie für jedes Objekt.
const claimsLedgerOf = (stock: Stock, asOf: string): ReturnType<typeof claimsOfStock> =>
  onStock(stock, `claimsLedger:${asOf}`, () => claimsOfStock(withLaterPrepayments(stock, asOf)))

// Zuordnen und Buchen (#188, Teil 2). Das Monats-Soll für den Vorschlag kommt aus dem Mietkonto jedes Objekts und jedes
// Jahres, in dem ein Umsatz liegt; neu gerechnet wird es nie.
// Für den Vorschlag am Betrag (#308) dazu aus demselben Mietkonto (mit den Abrechnungen für die Abrechnungsreife, wie die
// Seite Mietkonto) der Buchungsmonat und der Rückstand heute (Ansicht des laufenden Jahres, über alle Jahre), und aus den
// aktuellen Abschlüssen die offenen Nachzahlungen und Guthaben (settlementClaims.ts). `sollOnly`: nur das Soll, für
// den Vorschlag zur Rückfrage beim Einlesen.
// Objekte mit einem Mietverhältnis ohne lesbaren Einzug (#1374): ihre Kennungen, alle ihre Mietverhältnisse (`blocked`: für sie
// gibt es im Kontoauszug kein Soll und keinen Vorschlag) und je betroffenem Mietverhältnis der Satz von `requireTenancyStarts`.
function unreadableStartsOf(tenancies: readonly Pick<Tenancy, 'id' | 'tenantName' | 'unitId' | 'start'>[], units: readonly Pick<Unit, 'id' | 'name' | 'propertyId'>[]): { propertyIds: string[]; blocked: Set<string>; sentences: Map<string, string> } {
  const propertyOfUnit = new Map(units.map((u) => [u.id, u.propertyId]))
  const sentences = new Map<string, string>()
  for (const t of tenancies) {
    try {
      requireTenancyStarts([t], units)
    } catch (e) {
      if (!(e instanceof TenancyStartMissing)) throw e
      sentences.set(t.id, e.message)
    }
  }
  const propertyIds = [...new Set(tenancies.flatMap((t) => { const id = propertyOfUnit.get(t.unitId); return sentences.has(t.id) && id !== undefined ? [id] : [] }))]
  return { propertyIds, blocked: new Set(tenancies.filter((t) => propertyIds.includes(propertyOfUnit.get(t.unitId) ?? '')).map((t) => t.id)), sentences }
}
async function blockedTenanciesOf(db: Database): Promise<Set<string>> {
  const [rows, unitRows] = await Promise.all([
    db.select({ id: tenanciesTable.id, tenantName: tenanciesTable.tenantName, unitId: tenanciesTable.unitId, start: tenanciesTable.start }).from(tenanciesTable),
    db.select({ id: unitsTable.id, name: unitsTable.name, propertyId: unitsTable.propertyId }).from(unitsTable),
  ])
  return unreadableStartsOf(rows, unitRows).blocked
}
async function bankLedgerOf(db: Database, onlyYears?: ReadonlySet<number>, { sollOnly = false } = {}): Promise<Pick<MatchContext, 'monthlySollCents' | 'monthlyParkingCents' | 'openSettlements' | 'rentAccount' | 'rentElsewhere' | 'monthChangesNothing' | 'openTenantClaims'>> {
  const stock = await readStock(db)
  const asOf = today()
  const currentYear = Number(asOf.slice(0, 4))
  // Zu jedem Jahr mit Umsätzen auch das davor und das danach (#693): „Miete Dezember“ vom 04.01. und „Miete Januar“ vom
  // 28.12. nennen einen Monat im Nachbarjahr, und ohne dessen Soll gäbe es keinen Vorschlag.
  const years = new Set(onlyYears ?? (await db.select({ date: bankTransactionsTable.bookingDate }).from(bankTransactionsTable)).flatMap((r) => {
    const y = Number(r.date.slice(0, 4))
    return [y - 1, y, y + 1]
  }))
  if (!sollOnly) years.add(currentYear)
  // Mietverhältnis und Zahlungen seines Objekts, wie die Tilgung sie liest (für `monthChangesNothing`). Der Schnappschuss
  // trägt beides vollständig; die Verrechnung der Hauswartvergütung (#830) aber nur bis Dezember seines Jahres, deshalb
  // je Mietverhältnis und Jahr, gelesen mit dem Jahr des Umsatzes (Durchsicht S2).
  const allocationOf = new Map<string, { tenancy: Snapshot['tenancies'][number]; payments: Snapshot['payments']; tenancies: Snapshot['tenancies'] }>()
  const soll = new Map<string, number>()
  // #890: davon der Stellplatz als eigener Posten, wie im Soll (mit Umsatzsteuer, wenn das Soll sie trägt).
  const parking = new Map<string, number>()
  const months = new Map<string, NonNullable<RentAccount['month']>>()
  const arrears = new Map<string, Omit<RentAccount, 'month'>>()
  // #1119: je Mietverhältnis, ab wann ein anderes Programm die Mieten führt (`from: null`: alle Monate).
  const elsewhere = new Map<string, { from: string | null }>()
  // Die Abschlüsse liest `ledgerStatementsOfYear`, wie in `ledgerInputOf`.
  // #1374: Ein Objekt mit unlesbarem Einzug lässt sich nicht rechnen. Es trägt kein Soll bei und hält die übrigen nicht auf;
  // `unreadableStartsOf` nennt seine Mietverhältnisse, damit kein Umsatz, der ihnen gehören könnte, einen Vorschlag bekommt.
  const unreadable = new Set(unreadableStartsOf(stock.tenancies, stock.units).propertyIds)
  for (const property of stock.properties) {
    if (unreadable.has(property.id)) continue
    for (const year of years) {
      const span = calendarYearPeriod(year)
      const snapshot = snapshotFor(stock, property.id, span)
      for (const t of snapshot.tenancies) {
        allocationOf.set(`${t.id}|${year}`, { tenancy: t, payments: snapshot.payments, tenancies: snapshot.tenancies })
        const other = rentElsewhereOf(t, snapshot.payments, year, snapshot.tenancies)
        if (other !== null) elsewhere.set(t.id, other)
      }
      // #830, Durchsicht S2: Mit der Vergütung verrechnet überweist der Mieter nur den Rest; der Vorschlag am Betrag
      // vergleicht mit dem Soll abzüglich der Verrechnung des Monats.
      const offsets = new Map<string, number>()
      for (const p of snapshot.payments) {
        if (p.caretakerOffset === true && typeof p.designatedMonth === 'string') offsets.set(`${p.tenancyId}|${p.designatedMonth}`, (offsets.get(`${p.tenancyId}|${p.designatedMonth}`) ?? 0) + p.amountCents)
      }
      const statements = sollOnly ? [] : ledgerStatementsOfYear(stock, snapshot, property.id, span)
      const ledger = rentLedger(snapshot, sollOnly ? { asOf } : { asOf, statements })
      for (const row of ledger.rows) {
        for (const m of row.months) {
          const key = `${row.tenancyId}|${year}-${String(m.month).padStart(2, '0')}`
          soll.set(key, m.sollCents - (offsets.get(key) ?? 0))
          if (m.parkingRentCents !== undefined && m.parkingRentCents > 0) parking.set(key, m.parkingRentCents)
          // Vor dem Beginn der Erfassung weiß das Mietkonto über den Monat nichts.
          if (m.status !== 'notRecorded') months.set(key, { sollCents: m.sollCents, paidCents: m.paidCents, overdue: m.status === 'open' })
        }
      }
      if (year !== currentYear) continue
      for (const [tenancyId, a] of currentArrearsOf(ledger)) arrears.set(tenancyId, a)
      // Ohne Zeile und ohne Übertrag ist ausgeglichen nur, wer vor dem Jahr auszog und dessen Konto geführt war (wie die
      // Bedingung von `carriedOnly` in calc.ts). Endete es vor dem Beginn der Erfassung oder beginnt es erst später, weiß
      // das Mietkonto nichts: unbekannt, also kein Vorschlag (Durchsicht PR #654, 4).
      for (const t of snapshot.tenancies) {
        if (arrears.has(t.id) || t.end === null || compareText(t.end, span.from) >= 0) continue
        // #1119: ebenso, wessen letzte Monate ein anderes Programm führt.
        if (isTrackedMonth(ledgerTenancy(t, snapshot.payments, year, snapshot.tenancies), t.end.slice(0, 7))) arrears.set(t.id, { arrearsCents: 0, uncertain: false })
      }
    }
  }
  if (sollOnly) return { monthlySollCents: (tenancyId, month) => soll.get(`${tenancyId}|${month}`) ?? null }
  // Die eine Stelle für „offen aus der Abrechnung“ (settlementClaims.ts, #763), dieselbe wie Mietkonto und Cockpit.
  // Mit dem Ausgleich gegen den Rückstand im Mietkonto (#790): Dieser Teil ist keine Auszahlung.
  const open = withArrearsOffsets(claimsOfStock(withLaterPrepayments(stock, asOf)).open, ledgerFactsOfStock(stock, asOf).arrears)
  const openByTenancy = new Map<string, OpenSettlement[]>()
  for (const o of open) openByTenancy.set(o.tenancyId, [...(openByTenancy.get(o.tenancyId) ?? []), o])
  // #1035, #900: offene sonstige Forderungen je Mietverhältnis, aus derselben Stelle wie die Karte im Mietkonto. Auch zu
  // viel gezahlte (offen unter 0, #1086): deren Erstattung ist ein Ausgang (match.ts, Integrationsdurchsicht 0.27.0, S1). Beglichene
  // mit 0: Der Zweck einer Überweisung kann sie noch nennen (#1220).
  const otherClaims = new Map<string, { designation: string; label: string; openCents: number; number?: string }[]>()
  for (const property of stock.properties) {
    if (unreadable.has(property.id)) continue
    for (const c of everyClaim(tenantClaimsView(stock, property.id))) {
      // Auf einen Mietrückstand aus einem anderen Programm nur mit der Angabe am Objekt (#900, #1119).
      if (takesPayment(c)) otherClaims.set(c.tenancyId, [...(otherClaims.get(c.tenancyId) ?? []), { designation: c.designation, label: c.label, openCents: c.openCents, ...(c.number !== undefined ? { number: c.number } : {}) }])
    }
  }
  return {
    openTenantClaims: (tenancyId) => otherClaims.get(tenancyId) ?? [],
    monthlySollCents: (tenancyId, month) => soll.get(`${tenancyId}|${month}`) ?? null,
    monthlyParkingCents: (tenancyId, month) => parking.get(`${tenancyId}|${month}`) ?? null,
    openSettlements: (tenancyId) => openByTenancy.get(tenancyId) ?? [],
    rentElsewhere: (tenancyId, month) => {
      const other = elsewhere.get(tenancyId)
      return other !== undefined && (other.from === null || compareText(month, other.from) >= 0)
    },
    // Unbekannt (`null`) ohne Angabe aus der Ansicht des laufenden Jahres.
    rentAccount: (tenancyId, month) => {
      const known = arrears.get(tenancyId)
      return known ? { ...known, month: months.get(`${tenancyId}|${month}`) ?? null } : null
    },
    monthChangesNothing: (tenancyId, tx, month, pending = []) => {
      const known = allocationOf.get(`${tenancyId}|${tx.bookingDate.slice(0, 4)}`) ?? allocationOf.get(`${tenancyId}|${currentYear}`)
      // Offene Eingänge desselben Lauf als Mietzahlungen ohne Monat; ihre Kennungen liegen zwischen der ersten und der
      // letzten, die monthEffect.ts für den Eingang selbst probiert.
      const planned = pending.map((p, i) => ({ id: `offen-${i}`, tenancyId, date: p.date, amountCents: p.amountCents, kind: 'rent' as const }))
      return known !== undefined && designationChangesNothing(known.tenancy, [...known.payments, ...planned], { date: tx.bookingDate, amountCents: tx.amountCents }, month, known.tenancies)
    },
  }
}
// Die sonstigen Forderungen aller Objekte für die Auswahl „Für Forderung“ im Kontoauszug (#1035, #900): Ein Konto empfängt
// Zahlungen mehrerer Häuser. Je Forderung Mietverhältnis, Bestimmung, Beschriftung und offener Rest.
app.get('/api/bank/tenant-claims', async (_req, res) => {
  res.json(await readData(async (db) => {
    const stock = await readStock(db)
    return onStock(stock, 'tenantClaims:alle', () => stock.properties.flatMap((p) => everyClaim(tenantClaimsView(stock, p.id))
      .filter(takesPayment)
      .map((c) => ({ tenancyId: c.tenancyId, designation: c.designation, label: c.label, openCents: c.openCents, ...(c.kind === 'arrears' ? { arrears: true as const } : {}) }))))
  }))
})
// Alle Mietverhältnisse aller Objekte für die Auswahl im Mietkonto im Reiter „Kontoauszug“: Ein Konto empfängt Mieten mehrerer
// Häuser. Beschriftung „Mieter, Wohnung (Objekt)“, ausgezogene mit Ende.
app.get('/api/bank/tenancies', async (_req, res) => {
  res.json(await readData(async (db) => {
    const [rows, unitRows, propertyRows] = await Promise.all([
      db.select({ id: tenanciesTable.id, tenantName: tenanciesTable.tenantName, unitId: tenanciesTable.unitId, start: tenanciesTable.start, end: tenanciesTable.end }).from(tenanciesTable),
      db.select({ id: unitsTable.id, name: unitsTable.name, propertyId: unitsTable.propertyId }).from(unitsTable),
      db.select({ id: propertiesTable.id, name: propertiesTable.name, archivedOn: propertiesTable.archivedOn, archiveReason: propertiesTable.archiveReason }).from(propertiesTable),
    ])
    const unitOf = new Map(unitRows.map((u) => [u.id, u]))
    const propertyById = new Map(propertyRows.map((p) => [p.id, p]))
    const day = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
    // #1374: der Satz zum unlesbaren Einzug am Mietverhältnis; die Seite nennt ihn, statt ganz gesperrt zu sein
    const { sentences } = unreadableStartsOf(rows, unitRows)
    return rows.map((t) => {
      const unit = unitOf.get(t.unitId)
      const owner = unit ? propertyById.get(unit.propertyId) : undefined
      const property = (owner?.name ?? '').trim()
      const place = unit ? `, ${unit.name}${property ? ` (${property})` : ''}` : ''
      // `mayHandOver` (#1169): Die Auswahl „Kaution an den Erwerber übergeben“ gibt es nur hier; `handOverQuestion` fragt die Seite vorher
      const question = owner ? handOverQuestion(t, owner) : null
      return { id: t.id, label: `${t.tenantName}${place}${t.end ? `, bis ${day(t.end)}` : ''}`, ...(owner && handOverProblem(owner) === null ? { mayHandOver: true as const } : {}), ...(question !== null ? { handOverQuestion: question } : {}), ...(sentences.has(t.id) ? { problem: sentences.get(t.id) } : {}) }
    }).sort((a, b) => compareName(a.label, b.label))
  }))
})
// Für die Zeile im Cockpit: nur die Zahl der offenen Umsätze, ohne das Monats-Soll für die Vorschläge.
app.get('/api/bank/open-count', async (_req, res) => {
  res.json(await readData(async (db) => ({ count: (await readBankState(db, { monthlySollCents: () => null })).views.filter((v) => v.openCents !== 0).length })))
})
app.get('/api/bank/transactions', async (req, res) => {
  const state = req.query.state === 'done' ? 'done' : 'open'
  res.json(await readData(async (db) => {
    const { views } = await readBankState(db, await bankLedgerOf(db), await blockedTenanciesOf(db))
    return views.filter((v) => (state === 'open' ? v.openCents !== 0 : v.openCents === 0))
  }))
})
type LinkPlanned = { plan: LinkPlan, decisions: LinkDecision[], token: string }
async function linkPlanOf(db: Database, req: Request): Promise<LinkPlanned> {
  const parsed = parseLinkDecisions(bodyObject(req).decisions)
  if ('error' in parsed) throw new RouteProblem(400, parsed.error)
  const { ctx, views } = await readBankState(db, await bankLedgerOf(db))
  // #791: Bestimmungen für eine Abrechnung schon in der Vorschau gegen den Bestand prüfen, je Mietverhältnis und Schlüssel einmal.
  const designations = new Map<string, string | null>()
  // #1035, #900: ebenso die Forderung einer Zahlung der Art „Forderung“.
  const claimDesignations = new Map<string, string | null>()
  for (const d of parsed.decisions) {
    if (!('parts' in d)) continue
    for (const p of d.parts) {
      const key = p.target.type === 'newPayment' ? p.target.designatedSettlement : undefined
      if (key !== undefined && !designations.has(`${p.tenancyId}\n${key}`)) designations.set(`${p.tenancyId}\n${key}`, await settlementDesignationProblem(db, p.tenancyId, key))
      const claim = p.target.type === 'newPayment' ? p.target.designatedClaim : undefined
      if (claim !== undefined && !claimDesignations.has(`${p.tenancyId}\n${claim}`)) claimDesignations.set(`${p.tenancyId}\n${claim}`, await claimDesignationProblem(db, p.tenancyId, claim))
    }
  }
  const plan = planBankLinks(parsed.decisions, views.filter((v) => v.openCents !== 0).map((v) => ({ tx: v, openCents: v.openCents })), ctx,
    (tenancyId, key) => designations.get(`${tenancyId}\n${key}`) ?? null, (tenancyId, key) => claimDesignations.get(`${tenancyId}\n${key}`) ?? null)
  return { plan, decisions: parsed.decisions, token: linkToken(plan, parsed.decisions) }
}
const linkPreview = ({ plan, token }: LinkPlanned) => ({ problems: plan.problems, sentence: plan.sentence, token })
app.post('/api/bank/links/plan', async (req, res) => {
  res.json(linkPreview(await readData((db) => linkPlanOf(db, req))))
})
app.post('/api/bank/links', async (req, res) => {
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Gebucht wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  const result = await writeData(async (db): Promise<{ stale: LinkPlanned } | { done: LinkPlanned }> => {
    const planned = await linkPlanOf(db, req)
    if (planned.token !== token) return { stale: planned }
    if (planned.plan.problems.length > 0) throw new RouteProblem(400, planned.plan.problems.map((p) => p.message).join(' '))
    await applyBankLinks(db, planned.plan.writes, newId)
    return { done: planned }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: linkPreview(result.stale) })
  res.json({ ok: true, sentence: result.done.plan.sentence })
})
app.delete('/api/bank/links/:id', async (req, res) => {
  await writeData((db) => removeBankLink(db, req.params.id, req.query.payment === 'delete'))
  res.json({ ok: true })
})
app.put('/api/bank/transactions/:id', async (req, res) => {
  const raw: unknown = bodyObject(req).setAside
  if (raw !== null && !(typeof raw === 'string' && (BANK_SET_ASIDE as readonly string[]).includes(raw))) {
    throw new RouteProblem(400, 'Ein Umsatz wird als Umbuchung, als nicht zur Vermietung gehörend oder aus anderem Grund beiseitegelegt.')
  }
  await writeData((db) => setTransactionAside(db, req.params.id, raw as (typeof BANK_SET_ASIDE)[number] | null))
  res.json({ ok: true })
})

// ---------- Kautionsbuchungen (#228) ----------
// Das Objekt ergibt sich beim Schreiben aus dem Mietverhältnis; gelistet wird je Objekt. Die Prüfungen stehen in
// db/deposits.ts; DepositError gibt die Fehlerbehandlung mit seinem Status weiter.
const NO_DEPOSIT_ENTRY = 'Diese Kautionsbuchung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
app.get('/api/deposit-entries', async (req, res) => {
  res.json(await readData(async (db) => listDepositEntries(db, await propertyOf(db, req))))
})
// Für die Aufstellung zum Auszug: je Mietverhältnis des Objekts die letzte abgeschlossene Abrechnung und was aussteht.
app.get('/api/deposit-entries/statements', async (req, res) => {
  res.json(await readData(async (db) => {
    // Was laut Mietkonto des laufenden Jahres geschuldet ist, auch Monate, die heute noch nicht fällig sind (Durchsicht
    // W1: Wer im November den November abwohnen lässt, überzahlt nicht): der Endsaldo zum 31.12., als Schuld. Ausgezogene
    // aus Vorjahren stehen unter `carriedOnly`.
    const { snapshot, options, stock, property } = await ledgerInputOf(db, req, Number(today().slice(0, 4)))
    const ledger = rentLedger(snapshot, options)
    // Ohne die offenen Vorauszahlungen, die eine erteilte Abrechnung schon im Saldo führt (`statedInSettlement`, etwa nach
    // „gezahlte ansetzen“, #790): Sie stecken in der Nachzahlung, nicht in der Miete (Integrationsdurchsicht 0.21 K2).
    const openRent = new Map<string, number>([
      ...ledger.rows.map((r): [string, number] => [r.tenancyId, Math.max(0, -r.closingBalanceCents - statedInSettlement(r.notDemandable))]),
      ...ledger.carriedOnly.map((c): [string, number] => [c.tenancyId, Math.max(0, c.openCents + c.notDemandableCents - statedInSettlement(c.notDemandable))]),
    ])
    // #1288: zu viel gezahlte Miete nach dem Auszug, wie „Offene Posten“ sie nennt
    const left = new Set(snapshot.tenancies.filter((t) => t.end !== null && t.end <= today()).map((t) => t.id))
    const rentCredit = new Map<string, number>([
      ...ledger.rows.filter((r) => left.has(r.tenancyId) && r.arrearsCents <= 0 && !r.rentUnknown && r.closingBalanceCents > 0).map((r): [string, number] => [r.tenancyId, r.closingBalanceCents]),
      ...(ledger.creditOnly ?? []).map((c): [string, number] => [c.tenancyId, c.creditCents]),
    ])
    // #791: der offene Rest der letzten Abrechnung aus den offenen Posten (#763), im Vorzeichen des Saldos (Guthaben positiv),
    // mit den nach dem Abschluss gezahlten Vorauszahlungen wie Mietkonto, Cockpit und Kontoauszug (#790, Integrationsdurchsicht
    // 0.21 S2). Der Rest kann das Vorzeichen des Saldos wechseln: Nachzahlung bezahlt, der Vermieter schuldet das Nachgezahlte.
    // Dazu das Nachgezahlte und der Ausgleich mit dem Rückstand im Mietkonto wie dort (Durchsicht S-b, K-d); der Bestand
    // ist derselbe wie der des Mietkontos (K-c).
    const asOf = options.asOf
    const open = withArrearsOffsets(claimsOfStock(withLaterPrepayments(stock, asOf)).open, ledgerFactsOfStock(stock, asOf).arrears)
    const openClaims = new Map(open.map((o): [string, OpenClaimInfo] => [o.key, {
      openCents: -o.openCents,
      ...(o.laterPrepaymentCents ? { laterCents: o.laterPrepaymentCents } : {}),
      ...(o.rentArrearsOffsetCents ? { offsetCents: o.rentArrearsOffsetCents } : {}),
    }]))
    // #1021: Eine Nachberechnung zählt bei ihrer Abrechnung mit, auch wenn die selbst ausgeglichen war und keinen Posten hat.
    for (const o of open) {
      if (o.source.kind !== 'property' || o.source.supplement === undefined) continue
      const key = `objekt:${o.source.propertyId}|${o.source.period}|${o.tenancyId}`
      const own = openClaims.get(key)
      openClaims.set(key, { ...own, openCents: (own?.openCents ?? 0) - o.openCents })
    }
    return (await depositStatements(db, property, asOf, openRent, openClaims)).map((i): DepositStatementInfo => {
      const cents = rentCredit.get(i.tenancyId)
      return cents === undefined ? i : { ...i, rentCreditCents: cents }
    })
  }))
})
app.post('/api/deposit-entries', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    await requireReferenceInProperty(db, req, 'tenancies', bodyObject(req).tenancyId)
    return createDepositEntry(db, bodyObject(req), newId)
  }))
})
app.post('/api/deposit-entries/from-payment/:paymentId', async (req, res) => {
  const entry = await writeData((db) => moveToDeposit(db, req.params.paymentId, newId))
  if (!entry) return res.status(404).json({ error: 'Diese Zahlung gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.status(201).json(entry)
})
app.put('/api/deposit-entries/:id', async (req, res) => {
  const entry = await writeData(async (db) => {
    await requireReferenceInProperty(db, req, 'tenancies', bodyObject(req).tenancyId)
    return updateDepositEntry(db, req.params.id, bodyObject(req), newId)
  })
  if (!entry) return res.status(404).json({ error: NO_DEPOSIT_ENTRY })
  res.json(entry)
})
app.delete('/api/deposit-entries/:id', async (req, res) => {
  const removed = await writeData((db) => removeDepositEntry(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_DEPOSIT_ENTRY })
  res.json({ ok: true })
})

// ---------- Dokumentenablage (#802, #192, Entwurf 11) ----------
// Verträge, Protokolle, Nachweise und Notizen je Objekt, Wohnung und Mietverhältnis, im eigenen Ordner `dokumente/`
// (documents.ts), nie als Beleg. Regeln und Sätze in db/documents.ts; DocumentError gibt die Fehlerbehandlung weiter.
// Die Datei kommt in den Arbeitsspeicher (höchstens 25 MB wie ein Beleg) und wird erst nach der Prüfung des Rumpfs
// unter dem Namen geschrieben, den die Kennung vorgibt; scheitert das Speichern der Zeile, geht sie wieder weg.
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: DOCUMENT_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (refusesDocumentType(file.originalname, file.mimetype)) cb(new RouteProblem(400, DOCUMENT_SCRIPT_REFUSAL))
    else cb(null, true)
  },
  defParamCharset: 'utf8',
})
// Das Objekt der Ablage: aus `?property=` oder dem Rumpf; ohne beides und ohne Bezug wie überall (ein einziges Objekt gilt).
async function documentPropertyOf(db: Database, req: Request, body: Record<string, unknown>): Promise<string | null> {
  const query: unknown = req.query.property
  if (typeof query === 'string' && query !== '') return propertyOf(db, req)
  if (typeof body.propertyId === 'string' && body.propertyId !== '') return propertyOf(db, req, true)
  if (['unitId', 'tenancyId', 'equipmentId', 'workId', 'damageId'].some((k) => typeof body[k] === 'string' && body[k] !== '')) return null
  return propertyOf(db, req)
}
app.get('/api/documents', async (req, res) => {
  res.json(await readData(async (db) => {
    const all = await listDocuments(db, await propertyOf(db, req))
    const tenancy: unknown = req.query.tenancy
    const unit: unknown = req.query.unit
    const equipmentQuery: unknown = req.query.equipment
    const work: unknown = req.query.work
    // Auch die Dokumente an einem Schaden dieses Mieters und an dessen Arbeiten (#1168)
    if (typeof tenancy === 'string' && tenancy !== '') {
      const property = await propertyOf(db, req)
      const damages = new Set((await listDamages(db, property)).filter((d) => d.tenancyId === tenancy).map((d) => d.id))
      const works = new Set((await listWorks(db, property)).filter((w) => w.damageId !== null && damages.has(w.damageId)).map((w) => w.id))
      return all.filter((d) => d.tenancyId === tenancy || (d.damageId != null && damages.has(d.damageId)) || (d.workId != null && works.has(d.workId)))
    }
    // Am Gerät auch die Dokumente seiner Arbeiten (#801, PR 5)
    if (typeof equipmentQuery === 'string' && equipmentQuery !== '') return all.filter((d) => d.equipmentId === equipmentQuery)
    if (typeof work === 'string' && work !== '') return all.filter((d) => d.workId === work)
    const damage: unknown = req.query.damage
    if (typeof damage === 'string' && damage !== '') return all.filter((d) => d.damageId === damage)
    if (typeof unit === 'string' && unit !== '') {
      // Eine Wohnung samt ihren Zimmern, dazu die Dokumente an einem Schaden am Haus, der ihren Mieter betrifft (#1168)
      const ids = new Set((await readUnits(db)).filter((u) => u.id === unit || u.parentUnitId === unit).map((u) => u.id))
      const ofUnit = new Set((await readTenancies(db)).filter((t) => ids.has(t.unitId)).map((t) => t.id))
      const damages = new Set((await listDamages(db, await propertyOf(db, req))).filter((d) => d.tenancyId !== null && ofUnit.has(d.tenancyId)).map((d) => d.id))
      return all.filter((d) => (d.unitId !== null && ids.has(d.unitId)) || (d.tenancyId !== null && ofUnit.has(d.tenancyId)) || (d.damageId != null && damages.has(d.damageId)))
    }
    return all
  }))
})
app.post('/api/documents', documentUpload.single('file'), inRequest, async (req, res) => {
  const body = bodyObject(req)
  const upload = req.file
  const id = newId()
  const file: DocumentFile | null = upload
    ? { file: documentFileName(id, upload.originalname), originalName: upload.originalname.normalize('NFC'), mimeType: storedTypeOf(upload.originalname, upload.mimetype), sizeBytes: upload.size, sha256: sha256OfBuffer(upload.buffer) }
    : null
  // Die Datei entsteht im Vorgang; scheitert er, auch erst beim Festschreiben (Durchsicht K3), geht sie wieder weg.
  let written: string | null = null
  let created: StoredDocument
  try {
    created = await writeData(async (db) => {
      // In einen eigenen Ordner (Seite Unterlagen, Entwurf 5.3): Der Ordner bestimmt den Platz; einer ganz oben gehört zu
      // keinem Objekt, das Dokument entsteht dann am ersten und wandert im selben Vorgang hinein.
      const folderId = typeof body.folderId === 'string' && body.folderId !== '' ? body.folderId : null
      const folder = folderId === null ? null : (await readFolders(db)).find((f) => f.id === folderId)
      if (folder === undefined) throw new RouteProblem(404, NO_FOLDER)
      const wanted = folder === null ? await documentPropertyOf(db, req, body) : folder.propertyId ?? (await listProperties(db))[0]?.id ?? null
      const prepared = await prepareDocument(db, wanted, body, file !== null)
      const target = file ? documentPath(DATA_DIR, file.file) : null
      if (file && upload) {
        if (!target) throw new RouteProblem(400, DOCUMENT_SCRIPT_REFUSAL)
        fs.mkdirSync(documentsDir(DATA_DIR), { recursive: true })
        fs.writeFileSync(target, upload.buffer, { flag: 'wx' })
        written = target
      }
      const inserted = await insertDocument(db, id, prepared, file, new Date().toISOString())
      return folder === null ? inserted : (await placeDocument(db, id, { folderId: folder.id }, true)) ?? inserted
    })
  } catch (err) {
    if (written !== null) fs.rmSync(written, { force: true })
    throw err
  }
  res.status(201).json(created)
})
// „PDF dazulegen“ an einen Eintrag „von Mietfuchs“ (#802, Entwurf 14.2): Wer die gedruckte Abrechnung oder das Schreiben als
// Datei will, legt das PDF an denselben Eintrag; Nummer und Bezug bleiben. Nur eine PDF, nur an einen Eintrag ohne Datei.
app.post('/api/documents/:id/attach-pdf', documentUpload.single('file'), inRequest, async (req, res) => {
  const upload = req.file
  if (!upload || !/\.pdf$/i.test(upload.originalname) || !upload.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    return res.status(400).json({ error: 'Bitte wählen Sie eine PDF-Datei, etwa die gedruckte Abrechnung als PDF gespeichert.' })
  }
  const docId = String(req.params.id)
  const originalName = upload.originalname.normalize('NFC')
  const file: DocumentFile = { file: documentFileName(docId, originalName), originalName, mimeType: 'application/pdf', sizeBytes: upload.size, sha256: sha256OfBuffer(upload.buffer) }
  const target = documentPath(DATA_DIR, file.file)
  if (!target) return res.status(400).json({ error: DOCUMENT_SCRIPT_REFUSAL })
  let written: string | null = null
  let updated: StoredDocument | null
  try {
    updated = await writeData(async (db) => {
      const current = await readDocument(db, docId)
      if (current && current.generatedRef !== null && current.file === null) {
        fs.mkdirSync(documentsDir(DATA_DIR), { recursive: true })
        fs.writeFileSync(target, upload.buffer, { flag: 'wx' })
        written = target
      }
      return attachGeneratedFile(db, docId, file)
    })
  } catch (err) {
    if (written !== null) fs.rmSync(written, { force: true })
    throw err
  }
  if (!updated) return res.status(404).json({ error: 'Diesen Eintrag gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(updated)
})
// Ein Beleg aus dem Posteingang wird ein Dokument (#802, Entwurf 8 und 14.5): „Passt“ als Dokument im Eingang. Jede Datei
// liegt nach dem Hochladen als Beleg im Posteingang; erst die Bestätigung zieht sie nach `dokumente/`. Erst kopieren und
// die Zeile anlegen, die Zeile des Belegs vergessen (alles in einem Vorgang), dann die alte Datei in den Papierkorb. Die
// Belegnummer vergibt `insertDocument`, also erst hier; ein Hin und Her zwischen „Rechnung“ und „Dokument“ im Eingang
// verbraucht keine. Ein Beleg an einer Position oder mit gebuchter Zeile bleibt Rechnung (409). Der Rumpf ist der von
// `POST /api/documents` ohne Datei; ohne Objekt gilt das des Belegs.
app.post('/api/uploads/:file/as-document', async (req, res) => {
  const name = path.basename(req.params.file)
  const from = path.join(UPLOAD_DIR, name)
  if (name !== req.params.file || !fs.existsSync(from) || !fs.statSync(from).isFile()) return res.status(404).json({ error: NO_EXISTING })
  const body = bodyObject(req)
  const id = newId()
  let written: string | null = null
  let created: StoredDocument
  try {
    created = await writeData(async (db) => {
      if ((await invoiceFilesInUse(db, [name])).has(name)) {
        throw new RouteProblem(409, 'Dieser Beleg hängt an einer Kostenposition und bleibt deshalb eine Rechnung. Lösen Sie ihn erst von der Position, wenn er ein Dokument sein soll.')
      }
      if ((await filesAtLoans(db, [name])).has(name)) throw new RouteProblem(409, RECEIPT_AT_LOAN)
      const row = (await uploadRows(db)).get(name) ?? (() => { const d = describeFile(UPLOAD_DIR, name); return d ? rowOf(d) : null })()
      if (!row) throw new RouteProblem(404, NO_EXISTING)
      const originalName = (row.originalName || name).normalize('NFC')
      if (refusesDocumentType(originalName, row.mimeType)) throw new RouteProblem(400, DOCUMENT_SCRIPT_REFUSAL)
      const content = fs.readFileSync(from)
      if (content.length > DOCUMENT_MAX_BYTES) throw new RouteProblem(400, 'Dokumente dürfen höchstens 25 MB groß sein.')
      const folderId = typeof body.folderId === 'string' && body.folderId !== '' ? body.folderId : null
      const folder = folderId === null ? null : (await readFolders(db)).find((f) => f.id === folderId)
      if (folder === undefined) throw new RouteProblem(404, NO_FOLDER)
      const withProperty = body.propertyId === undefined && row.propertyId !== null ? { ...body, propertyId: row.propertyId } : body
      const wanted = folder === null ? await documentPropertyOf(db, req, withProperty) : folder.propertyId ?? (await listProperties(db))[0]?.id ?? null
      const prepared = await prepareDocument(db, wanted, body, true)
      const file: DocumentFile = { file: documentFileName(id, originalName), originalName, mimeType: storedTypeOf(originalName, row.mimeType), sizeBytes: content.length, sha256: sha256OfBuffer(content) }
      const target = documentPath(DATA_DIR, file.file)
      if (!target) throw new RouteProblem(400, DOCUMENT_SCRIPT_REFUSAL)
      fs.mkdirSync(documentsDir(DATA_DIR), { recursive: true })
      fs.writeFileSync(target, content, { flag: 'wx' })
      written = target
      const inserted = await insertDocument(db, id, prepared, file, new Date().toISOString())
      // Ein älterer Beleg ohne Zeile bekommt sie vorher (wie beim Löschen), damit ein Rücksprung ihn zurückholt
      if (!(await uploadRows(db)).has(name)) await unjournaled(db, () => recordIfMissing(db, row))
      await forgetUpload(db, name)
      await forgetAssessment(db, name)
      return folder === null ? inserted : (await placeDocument(db, id, { folderId: folder.id }, true)) ?? inserted
    })
  } catch (err) {
    if (written !== null) fs.rmSync(written, { force: true })
    throw err
  }
  // Die alte Datei in den Papierkorb (trash.ts); scheitert das, gleicht der nächste Start ab (`reconcileFiles`).
  try {
    await moveToTrash(DATA_DIR, 'uploads', name)
  } catch (err) {
    console.error(`Der Beleg ${name} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
  }
  res.status(201).json(created)
})
app.put('/api/documents/:id', async (req, res) => {
  const query: unknown = req.query.property
  const wanted = typeof query === 'string' && query !== '' ? query : null
  const doc = await writeData((db) => updateDocument(db, req.params.id, wanted, bodyObject(req), today()))
  if (!doc) return res.status(404).json({ error: NO_DOCUMENT })
  res.json(doc)
})
app.delete('/api/documents/:id', async (req, res) => {
  const removed = await writeData((db) => removeDocument(db, req.params.id, today(), req.query.confirm === '1'))
  if (!removed) return res.status(404).json({ error: NO_DOCUMENT })
  // In den Papierkorb (trash.ts); scheitert es, bleibt die Datei liegen und die Konsole sagt es (wie bei Belegen).
  if (removed.file) {
    try {
      await moveToTrash(DATA_DIR, 'dokumente', removed.file)
    } catch (err) {
      console.error(`Das Dokument ${removed.file} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
    }
  }
  res.json({ ok: true })
})
// ---------- Eigene Ordner der Unterlagen (#802, Entwurf 5.1) ----------
// Regeln in db/folders.ts. Installationsweit (ein Ordner ganz oben gehört zu keinem Objekt); das Objekt eines Ordners
// ergibt sich aus seinem Platz. Ändert ein Verschieben den Bezug, 409 mit `subjectChange`, mit `?confirm=1` ausgeführt.
app.get('/api/document-folders', async (_req, res) => {
  res.json(await readData((db) => readFolders(db)))
})
app.post('/api/document-folders', async (req, res) => {
  res.status(201).json(await writeData((db) => createFolder(db, newId(), bodyObject(req), new Date().toISOString())))
})
app.put('/api/document-folders/:id', async (req, res) => {
  const folder = await writeData((db) => updateFolder(db, req.params.id, bodyObject(req), req.query.confirm === '1'))
  if (!folder) return res.status(404).json({ error: NO_FOLDER })
  res.json(folder)
})
app.delete('/api/document-folders/:id', async (req, res) => {
  if (!(await writeData((db) => removeFolder(db, req.params.id)))) return res.status(404).json({ error: NO_FOLDER })
  res.json({ ok: true })
})
app.put('/api/documents/:id/place', async (req, res) => {
  const doc = await writeData((db) => placeDocument(db, req.params.id, bodyObject(req), req.query.confirm === '1'))
  if (!doc) return res.status(404).json({ error: NO_DOCUMENT })
  res.json(doc)
})
// Ein Beleg in einen eigenen Ordner; seine Kostenposition ändert sich dadurch nie (Entwurf 5.2). `folderId: null` legt
// ihn zurück an den Platz seiner Position.
app.put('/api/uploads/:file/place', async (req, res) => {
  const name = path.basename(req.params.file)
  const full = path.join(UPLOAD_DIR, name)
  if (name !== req.params.file || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).json({ error: 'Datei nicht gefunden' })
  const raw: unknown = bodyObject(req).folderId
  const row = await writeData(async (db) => placeUpload(db, name, { folderId: await uploadFolderOf(db, name, raw) }, () => describeFile(UPLOAD_DIR, name)))
  const info = row ? describeFile(UPLOAD_DIR, name, row) : null
  if (!info) return res.status(404).json({ error: 'Datei nicht gefunden' })
  res.json(info)
})
// ZIP der Unterlagen (#802, Entwurf 5.3, 5.4, 7.2; archiveZip.ts): `?node=` ein Knoten des Baums (shared/archiveTree.ts),
// `?view=year:JJJJ|kind:<Art>|category:<Kostenart>` eine Sicht über alle Objekte. Installationsweit, nur lesend.
// Was der Baum der Unterlagen braucht (shared/archiveTree.ts), über alle Objekte: für die Seite und das ZIP derselbe Stand.
async function archiveInputOf(db: Database): Promise<ArchiveInput> {
  const properties = await listProperties(db)
  const whole = await readStock(db)
  const perProperty = async <T>(list: (db: Executor, propertyId: string) => Promise<T[]>): Promise<T[]> => (await Promise.all(properties.map((p) => list(db, p.id)))).flat()
  const links = await uploadLinks(db)
  return {
    properties, units: whole.units, tenancies: whole.tenancies, costItems: whole.costItems,
    equipment: await perProperty(listEquipment), damages: await perProperty(listDamages), works: await perProperty(listWorks),
    folders: await readFolders(db), documents: await allDocuments(db), uploads: describeFolder(UPLOAD_DIR, await uploadRows(db)),
    uploadLinks: Object.fromEntries([...links].map(([file, l]) => [file, l.bookedItemIds])),
    claims: archiveClaimsOf(whole),
    loans: (await allLoans(db)).filter((l) => l.files.length > 0).map((l) => ({ id: l.id, label: l.label, propertyIds: loanPropertyIds(l), files: l.files.map((f) => ({ file: f.file, year: f.year })) })),
  }
}
// Die Forderungen gegen den Mieter aller Objekte für den Ordner des Mieters (#1083), aus derselben Stelle wie das Mietkonto
// (tenantClaims.ts). Nur Objekte mit einer Kleinreparatur, einer gespeicherten Forderung oder einer Zahlung darauf werden
// gerechnet (#651: Die Seite lädt den Baum über alle Objekte).
function archiveClaimsOf(stock: Stock): TenantClaimView[] {
  return onStock(stock, 'tenantClaims:unterlagen', () => {
    const unitProperty = new Map((stock.units as readonly Unit[]).map((u) => [u.id, u.propertyId]))
    const tenancyProperty = new Map(stock.tenancies.map((t) => [t.id, unitProperty.get(t.unitId)]))
    const touched = new Set<string | undefined>([
      ...(stock.costItems as readonly CostItem[]).filter((c) => c.smallRepair).map((c) => c.propertyId),
      ...([...(stock.tenantClaims ?? []), ...unreadableOf(stock).tenantClaims] as readonly StoredTenantClaim[]).map((c) => tenancyProperty.get(c.tenancyId)),
      ...stock.claimPayments.map((p) => tenancyProperty.get(p.tenancyId)),
    ])
    // Je Objekt dasselbe Gemerkte wie GET /api/tenant-claims (Durchsicht #1083 K6).
    return stock.properties.filter((p) => touched.has(p.id)).flatMap((p) => everyClaim(onStock(stock, `tenantClaims:${p.id}`, () => tenantClaimsView(stock, p.id))))
  })
}
// Die Seite Unterlagen (#802, Entwurf 5) baut daraus den Baum, sucht und filtert selbst; installationsweit, nur lesend.
app.get('/api/archive', async (_req, res) => {
  res.json(await readData((db) => archiveInputOf(db)))
})
// Globale Suche über alle Objekte (#1060, server/src/search.ts): `q` die Anfrage, `only` grenzt auf ein Objekt ein,
// `prefer` stellt das gewählte in derselben Stufe nach vorn. Nicht `?property=`: Die Suche gilt allen Objekten.
// Der Index wird in Teilen gemerkt, je nachdem, woher sie lesen (searchIndex.ts): am Bestand, an den Zählern von
// Dokumenten und Schäden, Belege je Anfrage. Nichts darin hängt am Tag.
app.get('/api/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : ''
  if (q.length > SEARCH_MAX_LENGTH) return res.status(400).json({ error: `Die Suche ist zu lang (höchstens ${SEARCH_MAX_LENGTH} Zeichen).` })
  const param = (name: string): string | undefined => (typeof req.query[name] === 'string' && req.query[name] !== '' ? req.query[name] : undefined)
  const only = param('only')
  const prefer = param('prefer')
  const index = await readData(async (db) => {
    const parts = await readSearchIndex(db, UPLOAD_DIR)
    return [parts.stock, parts.records, parts.uploads]
  })
  res.json(runSearch(index, q, { ...(only ? { only } : {}), ...(prefer ? { prefer } : {}) }))
})
// Sicht „Kann weg“ (#802, Entwurf 5.1a, shared/discard.ts): je beendetem Mietverhältnis der Tag, ab dem sein Ordner angeboten
// wird, nur lesend. Abgerechnete Perioden sind die mit Kosten oder Abschluss, die das Mietverhältnis berühren; eine davon
// ohne Versanddatum oder noch laufend sperrt. Getrennte Heizkostenabrechnungen (Weg d) zählen hier nicht.
app.get('/api/archive/discardable', async (_req, res) => {
  res.json(await readData(async (db) => {
    const day = today()
    const stock = await readStock(db)
    const properties = await listProperties(db)
    const documents = await allDocuments(db)
    const disputed = (await openObjections(db)).map((o) => o.objection.tenancyId)
    const units = stock.units as readonly Unit[]
    const out: { tenancyId: string, propertyId: string, propertyName: string, unitName: string, tenantName: string, end: string, from: string, documents: number }[] = []
    for (const property of properties) {
      const unitById = new Map(units.filter((u) => u.propertyId === property.id).map((u) => [u.id, u]))
      const ended = (stock.tenancies as readonly Tenancy[]).filter((t) => unitById.has(t.unitId) && t.end !== null && t.end < day)
      if (ended.length === 0) continue
      const rules = await rulesForProperty(db, property.id)
      const costPeriods = new Set((stock.costItems as readonly CostItem[]).filter((c) => c.propertyId === property.id).map((c) => c.period))
      const closed = (stock.closedSettlements as readonly StoredClosedSettlement[]).filter((c) => c.propertyId === property.id)
      const entries = await listDepositEntries(db, property.id)
      const claims = claimsViewOf(stock, property.id, day).claims
      const arrears = ledgerFactsOfStock(stock, day).arrears
      // #1035, #900 (Durchsicht des Entwurfs S2): offene sonstige Forderungen halten die Unterlagen wie ein offener Posten,
      // auch zu viel gezahlte (Integrationsdurchsicht 0.27): Dann schuldet der Vermieter die Erstattung.
      const otherClaims = everyClaim(tenantClaimsView(stock, property.id))
      for (const t of ended) {
        const end = t.end as string
        const sent = periodsBetween(rules, t.start, end)
          .filter((p) => costPeriods.has(p.key) || closed.some((c) => c.period === p.key))
          .map((p) => {
            const c = p.to >= day ? undefined : closed.find((x) => x.period === p.key)
            return c ? tenantSentAt(c, t.id) : null
          })
        const own = entries.filter((e) => e.tenancyId === t.id)
        const balance = depositState(t, own).balanceCents
        const outs = own.filter((e) => e.kind === 'applied' || e.kind === 'refunded' || e.kind === 'handedOver').map((e) => e.date).sort()
        const held = own.length === 0 && (t.depositStatus === 'erhalten' || t.depositStatus === 'teilweise')
        const deposit = own.length === 0 && !held ? null : { settledOn: held || balance > 0 ? null : outs.at(-1) ?? null }
        // Auch eine Zahlung auf eine sonstige Forderung ist eine Einnahme (#1035) und verlängert die Aufbewahrung.
        const paid = [...stock.payments, ...stock.claimPayments].filter((p) => p.tenancyId === t.id).map((p) => p.date).sort()
        const docs = documents.filter((d) => d.tenancyId === t.id)
        const from = mayBeDiscardedFrom({
          end,
          settlementsSentAt: sent,
          deposit,
          // #1016: Ein offener Streit über eine Abrechnung hält die Unterlagen wie ein offener Posten.
          openClaims: disputed.filter((id) => id === t.id).length + claims.filter((c) => c.tenancyId === t.id && c.openCents !== 0).length + ((arrears.get(t.id) ?? 0) > 0 ? 1 : 0)
            + otherClaims.filter((c) => c.tenancyId === t.id && c.openCents !== 0).length,
          lastIncomeOn: paid.at(-1) ?? null,
          lockedUntil: docs.flatMap((d) => (d.lockedUntil ? [d.lockedUntil] : [])),
          retainUntil: docs.flatMap((d) => (d.retainUntil ? [d.retainUntil] : [])),
          depositAppliedOn: own.filter((e) => e.kind === 'applied').map((e) => e.date),
          // Nur bei Verkauf und Übertragung tritt ein Erwerber ein (§§ 566, 566a BGB), nicht bei Eigennutzung oder Sonstigem.
          // Eine gebuchte Übergabe der Kaution (#1169) zählt auch nach dem Wiederherstellen: Die Haftung bleibt (§ 566a Satz 2 BGB)
          transferred: own.some((e) => e.kind === 'handedOver') || !!property.archivedOn && passesToAcquirer(property.archiveReason) && end >= property.archivedOn,
        }, day)
        if (from === null || from > day) continue
        out.push({ tenancyId: t.id, propertyId: property.id, propertyName: property.name, unitName: unitById.get(t.unitId)?.name ?? '', tenantName: t.tenantName, end, from, documents: docs.length })
      }
    }
    return out
  }))
})
app.get('/api/archive/zip', async (req, res) => {
  const node = typeof req.query.node === 'string' && req.query.node !== '' ? req.query.node : null
  const view = node === null ? viewOf(req.query.view) : null
  if (node === null && view === null) return res.status(400).json({ error: 'Bitte wählen Sie einen Ordner oder eine Sicht.' })
  const plan = await readData(async (db) => planArchiveZip(await archiveInputOf(db), today(), node !== null ? { node } : { view: view as ArchiveView }))
  if (!plan) return res.status(404).json({ error: 'Diesen Ordner gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  const out = createZip()
  for (const { zipPath, source, file } of plan.files) {
    const full = source === 'upload' ? path.join(UPLOAD_DIR, path.basename(file)) : documentPath(DATA_DIR, file)
    if (full && fs.existsSync(full)) out.addBufferFile(full, zipPath)
  }
  for (const { zipPath, text } of plan.notes) out.zip.addBuffer(Buffer.from(text, 'utf8'), zipPath)
  out.zip.addBuffer(Buffer.from(plan.csv, 'utf8'), '00 Inhaltsverzeichnis.csv')
  res.set('Content-Disposition', `attachment; filename="unterlagen.zip"; filename*=UTF-8''${encodeURIComponent('unterlagen.zip')}`)
  await sendZip(res, out)
})

// ---------- Ausstattung (#801, PR 3) ----------
// Regeln in db/equipment.ts; `PUT` ergänzt nach Anwesenheit des Schlüssels, `ifUnchanged` wie überall.
app.get('/api/equipment', async (req, res) => {
  res.json(await readData(async (db) => listStoredEquipment(db, await propertyOf(db, req))))
})
app.post('/api/equipment', async (req, res) => {
  const body = bodyObject(req)
  res.status(201).json(await writeData(async (db) => {
    // An einer Wohnung ergibt sich das Objekt aus ihr; nennt die Anfrage eines, muss es passen.
    const named = (typeof req.query.property === 'string' && req.query.property !== '') || (typeof body.propertyId === 'string' && body.propertyId !== '')
    const atUnit = typeof body.unitId === 'string' && body.unitId !== ''
    const lastDone = lastDoneOfBody(body, isEquipmentKind(body.kind) ? body.kind : null, today())
    const created = await insertEquipment(db, newId(), atUnit && !named ? null : await propertyOf(db, req, true), body)
    await recordLastDone(db, created.id, lastDone)
    return created
  }))
})
// Rauchwarnmelder für alle Wohnungen in einem Schritt (Entwurf 10.2).
app.post('/api/equipment/smoke-alarms', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    const body = bodyObject(req)
    const lastDone = lastDoneOfBody(body, 'smokeAlarm', today())
    const created = await insertSmokeAlarms(db, await propertyOf(db, req, true), body, newId)
    for (const e of created) await recordLastDone(db, e.id, lastDone)
    return created
  }))
})
app.put('/api/equipment/:id', async (req, res) => {
  const updated = await writeData((db) => updateEquipment(db, req.params.id, bodyObject(req)))
  if (!updated) return res.status(404).json({ error: NO_EQUIPMENT })
  res.json(updated)
})
app.post('/api/equipment/:id/renew', async (req, res) => {
  const result = await writeData((db) => renewEquipment(db, req.params.id, newId(), bodyObject(req)))
  if (!result) return res.status(404).json({ error: NO_EQUIPMENT })
  res.status(201).json(result)
})
app.delete('/api/equipment/:id', async (req, res) => {
  const removed = await writeData((db) => removeEquipment(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_EQUIPMENT })
  res.json({ ok: true })
})

// ---------- Prüfungen und eigene Termine (#801, PR 4) ----------
// Die Pflichten rechnet `propertyDuties` (duties.ts) aus Ausstattung, Einstellungen und Zählern; gespeichert ist nur die
// Abweichung (db/dutySettings.ts). „Demnächst fällig“ nimmt dieselbe Liste.
async function dutiesOfProperty(db: Database, stock: Stock, propertyId: string, units: readonly Unit[], meters: readonly Meter[]): Promise<DutyListItem[]> {
  const property = stock.properties.find((p) => p.id === propertyId)
  const equipmentRows = await listEquipment(db, propertyId)
  const settings = await listDutySettings(db, equipmentRows.map((e) => e.id))
  const worksDone = await workDoneOf(db, equipmentRows.map((e) => e.id))
  return propertyDuties({ property: { kind: property?.kind ?? 'mfh', state: property?.state ?? null }, units, equipment: equipmentRows, settings, meters, worksDone, today: today() })
}
app.get('/api/duties', async (req, res) => {
  res.json(await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const stock = await readStock(db)
    // Der Bestand trägt die vollständigen Datensätze; sein Typ nennt für die Berechnung nur deren Ausschnitt.
    const allUnits: readonly Unit[] = stock.units
    const allMeters: readonly Meter[] = stock.meters
    const units = allUnits.filter((u) => u.propertyId === propertyId)
    const meters = allMeters.filter((m) => m.propertyId === propertyId)
    return { today: today(), items: (await dutiesOfProperty(db, stock, propertyId, units, meters)).sort(byNextDue) }
  }))
})
// Die ganze Einstellung einer Pflicht; ohne jede Angabe wird sie gelöscht (`setting: null`).
app.put('/api/equipment/:id/duties/:dutyKey', async (req, res) => {
  const result = await writeData((db) => saveDutySetting(db, req.params.id, req.params.dutyKey, bodyObject(req), today()))
  if (!result) return res.status(404).json({ error: NO_EQUIPMENT })
  res.json(result)
})
// Termine des Objekts samt denen für alle Objekte.
app.get('/api/custom-reminders', async (req, res) => {
  res.json(await readData(async (db) => listReminders(db, await propertyOf(db, req))))
})
app.post('/api/custom-reminders', async (req, res) => {
  const body = bodyObject(req)
  res.status(201).json(await writeData(async (db) => insertReminder(db, newId(), body.allProperties === true ? null : await propertyOf(db, req, true), body)))
})
app.put('/api/custom-reminders/:id', async (req, res) => {
  const updated = await writeData((db) => updateReminder(db, req.params.id, bodyObject(req)))
  if (!updated) return res.status(404).json({ error: NO_REMINDER })
  res.json(updated)
})
app.post('/api/custom-reminders/:id/done', async (req, res) => {
  const done = await writeData((db) => completeReminder(db, req.params.id, bodyObject(req), today()))
  if (!done) return res.status(404).json({ error: NO_REMINDER })
  res.json(done)
})
app.delete('/api/custom-reminders/:id', async (req, res) => {
  const removed = await writeData((db) => removeReminder(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_REMINDER })
  res.json({ ok: true })
})

// ---------- Dienstleister (#901) ----------
// Für den ganzen Bestand. Ein neuer Name gilt auch dort, wo der alte steht (db/contractors.ts).
app.get('/api/contractors', async (_req, res) => {
  res.json(await readData(readContractorList))
})
app.post('/api/contractors', async (req, res) => {
  res.status(201).json(await writeData((db) => insertContractor(db, newId(), bodyObject(req))))
})
// Mehrere auf einmal (#1277): ein Schritt im Verlauf, Vorhandenes wird nur ergänzt, nie überschrieben.
app.post('/api/contractors/batch', async (req, res) => {
  res.json(await writeData((db) => writeContractorBatch(db, bodyObject(req), newId)))
})
// Anschriften aus vorhandenen Rechnungen (#1277): nur ein Vorschlag, gespeichert wird hier nichts.
app.get('/api/contractors/invoices', async (_req, res) => {
  res.json(await readData((db) => contractorInvoices(db, UPLOAD_DIR)))
})
// Das XML einer E-Rechnung aus einem PDF, das der Browser gelesen hat: nur die Anschrift des Verkäufers daraus.
app.post('/api/contractors/e-invoice-address', eInvoiceXmlUpload.single('eInvoiceXml'), inRequest, (req, res) => {
  res.json({ found: req.file ? sellerAddressOf(req.file.buffer) : null })
})
// Die Anschrift eines Rechnungsstellers per KI (#1277), nur auf Knopfdruck. Der Beleg liegt schon da (`existingFile`), Text und
// Seitenbilder liest der Browser; geschrieben wird nichts. Regeln in extractVendorAddress.ts.
app.post('/api/contractors/read-address', upload.fields([{ name: 'pages', maxCount: MAX_PAGES }]), checkPageSizes, inRequest, async (req: Request, res: Response) => {
  const file = await documentOf(req, res)
  if (!file) return
  const own = await readData(async (db) => {
    const { properties } = await readStock(db)
    return [effectiveSettings().landlordAddress, ...properties.flatMap((p) => [p.address, p.landlordAddress])].filter((a): a is string => typeof a === 'string' && a.trim() !== '')
  })
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  try {
    answer.done({ ...await extractVendorAddress(file.path, file.mimetype, effectiveSettings(), { ...aiInput(req), own, signal, stats, onProgress }), stats })
  } catch (err) {
    answer.fail(failureOf(file, err, stats))
  }
})
app.put('/api/contractors/:id', async (req, res) => {
  const updated = await writeData((db) => db.transaction((tx) => updateContractor(tx, req.params.id, bodyObject(req))))
  if (!updated) return res.status(404).json({ error: NO_CONTRACTOR })
  res.json(updated)
})
app.get('/api/works/:id/invoice-numbers', async (req, res) => {
  res.json(await readData(async (db) => {
    // 404 ohne die Arbeit, 409 bei einem anderen Objekt
    await resolveSubject(db, await propertyOf(db, req), null, null, null, req.params.id)
    return invoiceNumbersOfWork(db, req.params.id)
  }))
})
app.delete('/api/contractors/:id', async (req, res) => {
  const removed = await writeData((db) => removeContractor(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_CONTRACTOR })
  res.json({ ok: true })
})

// ---------- Freie Briefe (#1226) ----------
// Vorlagen gelten für alle Objekte. Abgelegt wird der fertige Brief, je Empfänger ein Eintrag in den Unterlagen.
app.get('/api/letter-templates', async (_req, res) => {
  res.json(await readData(listFreeLetterTemplates))
})
app.post('/api/letter-templates', async (req, res) => {
  res.status(201).json(await writeData((db) => insertFreeLetterTemplate(db, newId(), bodyObject(req))))
})
app.put('/api/letter-templates/:id', async (req, res) => {
  const updated = await writeData((db) => updateFreeLetterTemplate(db, req.params.id, bodyObject(req)))
  if (!updated) return res.status(404).json({ error: NO_FREE_LETTER_TEMPLATE })
  res.json(updated)
})
app.delete('/api/letter-templates/:id', async (req, res) => {
  const removed = await writeData((db) => removeFreeLetterTemplate(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_FREE_LETTER_TEMPLATE })
  res.json({ ok: true })
})
app.get('/api/letters', async (req, res) => {
  const tenancy: unknown = req.query.tenancy
  const contractor: unknown = req.query.contractor
  if (typeof tenancy === 'string' && tenancy !== '') return res.json(await readData((db) => listFiledLetters(db, { tenancyId: tenancy })))
  if (typeof contractor === 'string' && contractor !== '') return res.json(await readData((db) => listFiledLetters(db, { contractor })))
  res.status(400).json({ error: 'Für wen die Briefe sind, fehlt (Mieter oder Dienstleister).' })
})
app.get('/api/letters/tenant-names', async (_req, res) => {
  res.json(await readData(listTenantNames))
})
app.post('/api/letters', async (req, res) => {
  const body = bodyObject(req)
  res.status(201).json({ documents: await writeData((db) => db.transaction((tx) => fileLetters(tx, body, new Date().toISOString()))) })
})
app.get('/api/documents/:id/letter', async (req, res) => {
  const content = await readData((db) => readFiledLetter(db, req.params.id))
  if (!content) return res.status(404).json({ error: 'Diesen Brief gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  res.json(content)
})

// ---------- Gespeicherte Ansichten der Berichte (#1147) ----------
// Regeln in db/reportViews.ts. Ohne `?property=`: Eine Ansicht gilt für alle Objekte und nennt ihre selbst.
app.get('/api/report-views', async (_req, res) => {
  res.json(await readData(listReportViews))
})
app.post('/api/report-views', async (req, res) => {
  res.status(201).json(await writeData((db) => insertReportView(db, newId(), bodyObject(req))))
})
app.put('/api/report-views/:id', async (req, res) => {
  const updated = await writeData((db) => updateReportView(db, req.params.id, bodyObject(req)))
  if (!updated) return res.status(404).json({ error: NO_REPORT_VIEW })
  res.json(updated)
})
app.delete('/api/report-views/:id', async (req, res) => {
  const removed = await writeData((db) => removeReportView(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_REPORT_VIEW })
  res.json({ ok: true })
})

// ---------- Darlehen (#1148) ----------
// Regeln in db/loans.ts. Ein Darlehen gehört keinem Objekt: `?property=` listet die, an denen das Objekt beteiligt ist, und
// beim Schreiben muss es beteiligt sein (`requireLoanInProperty`). Jede Antwort ist das ganze Darlehen.
async function requireLoanInProperty(db: Database, req: Request, id: string): Promise<void> {
  if (typeof req.query.property !== 'string' || req.query.property === '') return
  const wanted = await propertyOf(db, req)
  const owners = await propertiesOfLoan(db, id)
  if (owners.length === 0 || owners.includes(wanted)) return
  const properties = await listProperties(db)
  const nameOf = (propertyId: string) => `„${properties.find((p) => p.id === propertyId)?.name || 'Ohne Namen'}“`
  throw new RouteProblem(409, `Dieses Darlehen gehört zu ${andList(owners.map(nameOf))}, gewählt ist ${nameOf(wanted)}. Geändert wurde nichts. Wechseln Sie das Objekt oder laden Sie die Seite neu.`)
}
app.use('/api/loans/:id', async (req, _res, next) => {
  const id = req.params.id
  if (req.method !== 'GET' && req.method !== 'HEAD' && typeof id === 'string') await readData((db) => requireLoanInProperty(db, req, id))
  next()
})
const writeLoan = (work: (tx: Executor) => Promise<Loan | null>): Promise<Loan | null> => writeData((db) => db.transaction((tx) => work(tx)))
const sendLoan = (res: Response, loan: Loan | null, status = 200) => (loan ? res.status(status).json(loan) : res.status(404).json({ error: NO_LOAN }))
// `?all=1`: alle Darlehen aller Objekte, für die Karte „Jahresauszüge der Bank“
app.get('/api/loans', async (req, res) => {
  res.json(await readData(async (db) => (req.query.all === '1' ? allLoans(db) : listLoans(db, await propertyOf(db, req)))))
})
app.post('/api/loans', async (req, res) => {
  const body = bodyObject(req)
  // Mit eigener Aufteilung braucht es kein gewähltes Objekt.
  const wanted = Array.isArray(body.splits) && typeof req.query.property !== 'string' ? null : await readData((db) => propertyOf(db, req, true))
  sendLoan(res, await writeLoan((tx) => insertLoan(tx, wanted, body, newId)), 201)
})
app.put('/api/loans/:id', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => updateLoan(tx, req.params.id, bodyObject(req), newId)))
})
app.put('/api/loans/:id/years/:year', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => saveLoanYear(tx, req.params.id, req.params.year, bodyObject(req), today())))
})
app.delete('/api/loans/:id/years/:year', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => removeLoanYear(tx, req.params.id, req.params.year)))
})
app.post('/api/loans/:id/repayments', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => insertLoanRepayment(tx, req.params.id, newId(), bodyObject(req), today())), 201)
})
app.put('/api/loans/:id/repayments/:repaymentId', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => updateLoanRepayment(tx, req.params.id, req.params.repaymentId, bodyObject(req), today())))
})
app.delete('/api/loans/:id/repayments/:repaymentId', async (req, res) => {
  sendLoan(res, await writeLoan((tx) => removeLoanRepayment(tx, req.params.id, req.params.repaymentId)))
})
// Hängt einen Beleg an, der schon in Mietfuchs liegt (`POST /api/upload` oder an einer Kostenposition).
app.post('/api/loans/:id/files', async (req, res) => {
  const { file, year } = bodyObject(req)
  if (typeof file !== 'string' || !listedUploads(UPLOAD_DIR).has(file)) return res.status(404).json({ error: NO_EXISTING })
  const described = describeFile(UPLOAD_DIR, file)
  const loan = await writeData(async (db) => {
    if (described) await unjournaled(db, () => recordIfMissing(db, rowOf(described)))
    if ((await uploadRows(db)).get(file)?.kind === 'meterPhoto') throw new RouteProblem(400, 'Das ist ein Zählerfoto und kein Beleg. Bitte wählen Sie den Auszug der Bank.')
    return attachLoanFile(db, req.params.id, file, year, today())
  })
  sendLoan(res, loan, 201)
})
// Belege, die mit dem Darlehen oder dem Entfernen nirgends mehr hängen: Zeile vergessen, Datei in den Papierkorb. Was noch
// an einer Kostenposition oder einem anderen Darlehen hängt, bleibt. Der Rücksprung holt beides zurück.
async function dropLoanFiles(work: (tx: Executor) => Promise<{ orphaned: string[] } | null>): Promise<{ trashed: string[] } | null> {
  const result = await writeData((db) => db.transaction(async (tx) => {
    const removed = await work(tx)
    for (const file of removed?.orphaned ?? []) {
      await tx.delete(uploadsTable).where(eq(uploadsTable.file, file))
      await tx.delete(assessmentsTable).where(eq(assessmentsTable.file, file))
    }
    return removed
  }))
  if (!result) return null
  for (const name of result.orphaned) {
    try {
      await moveToTrash(DATA_DIR, 'uploads', name)
    } catch (err) {
      console.error(`Der Beleg ${name} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
    }
  }
  return { trashed: result.orphaned }
}
app.delete('/api/loans/:id/files/:file', async (req, res) => {
  const removed = await dropLoanFiles((tx) => detachLoanFile(tx, req.params.id, req.params.file))
  if (!removed) return res.status(404).json({ error: NO_LOAN })
  res.json(removed)
})
app.delete('/api/loans/:id', async (req, res) => {
  const removed = await dropLoanFiles((tx) => removeLoan(tx, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_LOAN })
  res.json({ ok: true, ...removed })
})

// ---------- Erledigte Arbeiten (#801, PR 5) ----------
// Regeln in db/works.ts. Geld steht nur an den verknüpften Kostenpositionen (Entwurf 6.2); eine Prüfung oder Wartung mit
// Pflicht setzt deren letzte Prüfung (`workDoneOf` in `dutiesOfProperty`).
app.get('/api/works', async (req, res) => {
  res.json(await readData(async (db) => listWorks(db, await propertyOf(db, req))))
})
app.post('/api/works', async (req, res) => {
  const body = bodyObject(req)
  res.status(201).json(await writeData(async (db) => insertWork(db, newId(), await propertyOf(db, req, true), body, today())))
})
app.put('/api/works/:id', async (req, res) => {
  const updated = await writeData((db) => updateWork(db, req.params.id, bodyObject(req), today()))
  if (!updated) return res.status(404).json({ error: NO_WORK })
  res.json(updated)
})
app.delete('/api/works/:id', async (req, res) => {
  const removed = await writeData((db) => removeWork(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_WORK })
  res.json({ ok: true })
})
// ---------- Schäden (#801, PR 7) ----------
// Regeln in db/damages.ts. Kein Geld am Schaden (E4, E30): Kosten sind die Positionen seiner Arbeiten, eine Erstattung
// der Versicherung eine Gutschrift bei den Kosten.
app.get('/api/damages', async (req, res) => {
  res.json(await readData(async (db) => listDamages(db, await propertyOf(db, req))))
})
app.post('/api/damages', async (req, res) => {
  const body = bodyObject(req)
  res.status(201).json(await writeData(async (db) => insertDamage(db, newId(), await propertyOf(db, req, true), body, today())))
})
app.put('/api/damages/:id', async (req, res) => {
  const updated = await writeData((db) => updateDamage(db, req.params.id, bodyObject(req), today()))
  if (!updated) return res.status(404).json({ error: NO_DAMAGE })
  res.json(updated)
})
app.delete('/api/damages/:id', async (req, res) => {
  const removed = await writeData((db) => removeDamage(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_DAMAGE })
  res.json({ ok: true })
})
// Ausgeliefert nur, was eine Zeile nennt; PDF und Bilder im Browser, alles andere als Download, immer mit `nosniff` und
// der Sperre für Skripte wie bei Belegen (#517).
app.get('/api/documents/:id/file', async (req, res) => {
  const doc = await readData((db) => readDocument(db, req.params.id))
  const full = doc?.file ? documentPath(DATA_DIR, doc.file) : null
  let data: Buffer | null = null
  try {
    data = full ? fs.readFileSync(full) : null
  } catch {
    data = null
  }
  // Ein Eintrag „von Mietfuchs“ ohne PDF hat keine Datei; die Oberfläche öffnet die Druckansicht (Entwurf 14.2).
  if (doc && doc.generatedRef !== null && !doc.file) return res.status(404).json({ error: 'Dieser Eintrag ist von Mietfuchs und hat keine Datei. Öffnen Sie ihn über die Druckansicht oder legen Sie eine PDF dazu.' })
  if (!doc || !doc.file || !data) return res.status(404).json({ error: 'Diese Datei gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  const { type, inline } = documentResponseType(doc.file)
  res.set({
    'Content-Type': type,
    'Content-Disposition': contentDisposition(inline, doc.originalName ?? doc.file),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
    'Cache-Control': 'private, no-cache',
  })
  res.send(data)
})

// ---------- Brennstofflieferungen (Heizung PR 7) ----------
// Was gespeichert wird und was nicht, steht in db/fuel.ts; gerechnet wird in fuel.ts und calc.ts.
const NO_DELIVERY = 'Diese Lieferung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
// Das Blatt „CO₂-Angaben für den Messdienst“ einer Heizperiode (Heizung PR 17, #210): die Rechnungen, die
// sie berühren, mit den Angaben nach § 3 Abs. 1 CO2KostAufG und den Hinweisen der Prüfung.
app.get('/api/heating-plants/:id/periods/:period/co2-sheet', async (req, res) => {
  const sheet = await readData(async (db) => {
    const ctx = await plantContext(db, req.params.id)
    if (!ctx) return null
    const h = heatingPeriodOf(ctx, req.params.period)
    const stock = await readStock(db)
    const property = stock.properties.find((p) => p.id === ctx.plant.propertyId)
    // Dieselben Daten und dieselbe Bestandsrechnung wie die Abrechnung (Nachprüfung von #246, O2a/O2b).
    return co2SheetFor(stock, ctx.plant.propertyId, ctx.plant.id, h, today(), {
      propertyName: property?.name ?? '', address: property?.address ?? '', landlordName: property?.landlordName ?? stock.settings.landlordName,
    })
  })
  if (!sheet) return res.status(404).json({ error: NO_PLANT })
  res.json(sheet)
})
app.get('/api/heating-plants/:id/deliveries', async (req, res) => {
  const list = await readData((db) => listDeliveries(db, req.params.id))
  if (!list) return res.status(404).json({ error: NO_PLANT })
  res.json(list)
})
app.post('/api/heating-plants/:id/deliveries', async (req, res) => {
  const created = await writeData((db) => createDelivery(db, newId(), req.params.id, bodyObject(req)))
  if (!created) return res.status(404).json({ error: NO_PLANT })
  res.status(201).json(created)
})
app.put('/api/fuel-deliveries/:id', async (req, res) => {
  const saved = await writeData((db) => updateDelivery(db, req.params.id, bodyObject(req)))
  if (!saved) return res.status(404).json({ error: NO_DELIVERY })
  res.json(saved)
})
// #251: Eine Gutschrift ohne Rechnung der Lieferung zuordnen, die sie berichtigt (Antwort „Sie berichtigt eine andere
// Lieferung“); 409, solange eine der beiden Heizperioden abgeschlossen ist.
app.post('/api/fuel-deliveries/:id/reassign-credit', async (req, res) => {
  const result = await writeData((db) => reassignCredit(db, req.params.id, bodyObject(req)))
  if (!result) return res.status(404).json({ error: NO_DELIVERY })
  res.json(result)
})
app.delete('/api/fuel-deliveries/:id', async (req, res) => {
  const removed = await writeData((db) => removeDelivery(db, req.params.id))
  if (!removed) return res.status(404).json({ error: NO_DELIVERY })
  res.json({ ok: true })
})
// Die Gradtagzahlen des Orts (Stufe 4 in 3.2), je Objekt.
const NO_PROPERTY = 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
app.get('/api/properties/:id/degree-days', async (req, res) => {
  const values = await readData((db) => listDegreeDays(db, req.params.id))
  if (!values) return res.status(404).json({ error: NO_PROPERTY })
  res.json(values)
})
app.put('/api/properties/:id/degree-days', async (req, res) => {
  const values = await writeData((db) => saveDegreeDays(db, req.params.id, bodyObject(req)))
  if (!values) return res.status(404).json({ error: NO_PROPERTY })
  res.json(values)
})

// Zeitraum der Heizung (Heizung PR 5, Entwurf 3.0, 3.6): erst die Vorschau, dann der Wechsel mit den
// Antworten, in einer Transaktion. `rules: null` heißt „wie das Objekt“. Fehlt eine Antwort oder
// träfe der Wechsel Abgeschlossenes, antwortet der Server mit 409 und der neuen Vorschau.
const PLANT_GONE_TEXT = 'Diese Heizanlage gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
app.post('/api/heating-plants/:id/period/preview', async (req, res) => {
  const preview = await writeData((db) => previewHeatingPeriodChange(db, req.params.id, bodyObject(req).rules, today()))
  if (!preview) return res.status(404).json({ error: PLANT_GONE_TEXT })
  res.json(preview)
})
app.put('/api/heating-plants/:id/period', async (req, res) => {
  const body = bodyObject(req)
  const result = await writeData((db) => applyHeatingPeriodChange(db, req.params.id, body.rules, body.answers, today()))
  if (!result) return res.status(404).json({ error: PLANT_GONE_TEXT })
  if ('error' in result) return res.status(409).json(result)
  res.json(result.plant)
})
// Getrennte Heizkostenabrechnung ein- und ausschalten (Heizung PR 5, Entwurf 3.1): Vorschau, dann
// Speichern mit den Antworten in einer Transaktion. Begründung in db/separateSettlement.ts.
app.post('/api/heating-plants/:id/separate/preview', async (req, res) => {
  const preview = await writeData((db) => previewSeparate(db, req.params.id, bodyObject(req), today()))
  if (!preview) return res.status(404).json({ error: PLANT_GONE_TEXT })
  res.json(preview)
})
app.put('/api/heating-plants/:id/separate', async (req, res) => {
  const result = await writeData(async (db) => {
    const applied = await applySeparate(db, req.params.id, bodyObject(req), today())
    // Bei gleichem Zeitraum gibt es keine getrennte Abrechnung; der Verlauf nennt, was geschehen ist (#704).
    if (applied && 'plant' in applied && applied.way === 'samePeriod') {
      await retitleCurrentGroup(db, applied.separate ? 'Vorauszahlung in Heizung und übrige Betriebskosten aufgeteilt' : 'Vorauszahlung wieder zusammengeführt')
    }
    return applied
  })
  if (!result) return res.status(404).json({ error: PLANT_GONE_TEXT })
  if ('error' in result) return res.status(409).json(result)
  res.json(result.plant)
})

// ---------- Heizkostenabrechnung nach Weg d (Heizung PR 5, Entwurf 3.1, 6.1 Nr. 7, B3) ----------
// Je Anlage und getrennt abgerechneter Heizperiode eine eigene Abrechnung mit eigener Frist und
// eigenem Abschluss. Eine Heizperiode, die in der Betriebskostenabrechnung steht, hat keine; die
// Antwort sagt dann, wo ihre Heizkosten stehen.
async function heatingTargetOf(db: Database, req: Request): Promise<{ plant: HeatingPlant, period: BillingPeriod }> {
  const plant = (await readHeatingPlants(db)).find((p) => p.id === req.params.plant)
  if (!plant) throw new RouteProblem(404, PLANT_GONE_TEXT)
  const objectRules = rulesOf((await listProperties(db)).find((p) => p.id === plant.propertyId))
  const key = parsePeriodKey(String(req.params.period ?? ''))
  const period = key === null ? null : periodOfKey(plantRules(plant, objectRules), key)
  if (period === null) throw new RouteProblem(404, 'Diese Heizperiode gibt es für die Heizanlage nicht.')
  if (!settledSeparately(plant, objectRules, period)) {
    throw new RouteProblem(404,
      `Die Heizkosten ${periodLabel(period)} stehen in der Betriebskostenabrechnung ${periodLabel(periodContaining(objectRules, period.to))}; eine eigene Heizkostenabrechnung gibt es dafür nicht.`)
  }
  return { plant, period }
}

// #1050: das Ende der Heizperiode nach `target.period`, nach dem Rhythmus der Anlage.
async function nextPeriodToOf(db: Executor, target: { plant: HeatingPlant, period: BillingPeriod }): Promise<string> {
  const objectRules = rulesOf((await listProperties(db)).find((p) => p.id === target.plant.propertyId))
  return nextPeriod(plantRules(target.plant, objectRules), target.period).to
}

function computeHeating(stock: Stock, plant: HeatingPlant, period: BillingPeriod, invoice?: Pick<SettlementOptions, 'invoiceReceiptsUntil' | 'onInvoiceCharge'>): ComputedSettlement {
  const snapshot = heatingSnapshotFor(stock, plant.propertyId, plant.id, period)
  if (!snapshot) throw new RouteProblem(404, PLANT_GONE_TEXT)
  return computeSettlement(snapshot, { asOf: today(), ...invoice })
}

// „Demnächst fällig“ im Cockpit (#190): Fristen und Erinnerungen des Objekts aus den Daten (upcomingDeadlines.ts).
// Mieterhöhung (#191, PR 4): dazu Wohnungen, Land des Objekts und die Verlangen seiner Mietverhältnisse.
app.get('/api/upcoming', async (req, res) => {
  res.json(await readData(async (db) => upcomingOf(db, await readStock(db), await propertyOf(db, req), UPCOMING_HORIZON_DAYS)))
})

// Der Eingang von `upcomingDeadlines` für ein Objekt, aus dem gemerkten Bestand (#651, #700): Die Übersicht über alle
// Objekte fragt je Objekt, und jede Sammlung einzeln zu lesen (alle Ablesungen, alle eingefrorenen Abrechnungen samt JSON)
// kostete je Anfrage ein Vielfaches der Rechnung. Frisch gelesen werden nur Kautionen und Verlangen, die nicht im Bestand
// stehen. Die Kalenderdatei (#801, PR 8) fragt dieselbe Funktion je Objekt mit längerem Fenster (Entwurf 9.1).
async function upcomingOf(db: Database, stock: Stock, propertyId: string, horizonDays: number): Promise<UpcomingDeadlines> {
  // Der Bestand trägt die vollständigen Datensätze; sein Typ nennt für die Berechnung nur deren Ausschnitt.
  // Eingegrenzt über `narrowToProperty` (#1079: am Bestand einmal geteilt, nicht je Objekt durch alle Ablesungen)
  const scoped = narrowToProperty(stock, propertyId)
  // Ein Tag für Raten und Fenster (Durchsicht #1036): sonst mischte ein Wechsel um Mitternacht zwei Tage.
  const day = today()
  const units: readonly Unit[] = scoped.units
  const tenancies: readonly Tenancy[] = scoped.tenancies
  // Ohne lesbaren Einzug ein Satz mit dem Mietverhältnis statt eines Fehlers mitten im Rechnen (snapshot.ts).
  requireTenancyStarts(tenancies, units)
  const meters: readonly Meter[] = scoped.meters
  const costItems: readonly CostItem[] = scoped.costItems
  const closedOfProperty: readonly StoredClosedSettlement[] = scoped.closedSettlements
  const property = (await listProperties(db)).find((p) => p.id === propertyId)
  return upcomingDeadlines({
    rules: await rulesForProperty(db, propertyId),
    tenancies,
    units,
    state: stock.properties.find((p) => p.id === propertyId)?.state ?? null,
    rentIncreases: await readRentIncreasesOf(db, tenancies.map((t) => t.id)),
    costPeriods: new Set(costItems.map((c) => c.period)),
    costItems,
    booksFuel: (plantId, h) => booksFuelOfStock(stock, propertyId, plantId, h),
    closed: closedOfProperty,
    meters,
    readings: scoped.readings,
    deposits: await listDepositEntries(db, propertyId),
    // Prüfungen und eigene Termine (#801, PR 4): Ausstattung, Einstellungen und Termine frisch, sie stehen nicht im Bestand.
    duties: await dutiesOfProperty(db, stock, propertyId, units, meters),
    reminders: await listReminders(db, propertyId),
    // #1148: das Ende der Zinsbindung; frisch gelesen, Darlehen stehen bewusst nicht im Bestand
    loans: await listLoans(db, propertyId),
    propertyId,
    // Meldungen (#893, E9): frisch, sie stehen nicht im Bestand.
    damages: await listDamages(db, propertyId),
    supplements: (stock.supplements ?? []).filter((x) => x.propertyId === propertyId),
    openObjections: await openObjectionsOf(db, propertyId, units, tenancies, property?.state ?? null),
    // Archiviert (#802, Entwurf 15): Erinnerungen nach dem Übergang entfallen
    archivedOn: property?.archivedOn ?? null,
    // Grund nur für die Kaution nach einem Mietende am Übergang (#802, `depositMayPassToAcquirer`)
    archiveReason: property?.archiveReason ?? null,
    // #316 (S1-7.1): Rechnungen im Archiv; ohne sie steht die Frist der Rechnung da. Mit `plantId` die Rechnung H der
    // getrennten Heizkostenabrechnung und ihre Berichtigungen (R4), je Anlage und Heizperiode.
    issuedInvoices: (await readIssuedInvoices(db)).filter((r) => r.propertyId === propertyId && r.kind !== 'D').flatMap((r) => { const period = parsePeriodKey(r.period); return period ? [{ tenancyId: r.tenancyId, period, plantId: r.plantId }] : [] }),
    heatingPlants: stock.heatingPlants.filter((p) => p.propertyId === propertyId),
    closedHeating: stock.closedHeatingSettlements,
    // #1071: Verjährung der Forderungen, aus derselben Stelle wie das Mietkonto (gemerkt am Bestand)
    claims: everyClaim(onStock(stock, `tenantClaims:${propertyId}`, () => tenantClaimsView(stock, propertyId))),
    // #1036: Raten der Vereinbarungen mit ihrem Stand heute; gerechnet nur, wenn das Objekt eine hat (das Mietkonto dafür
    // kostet), gemerkt am Bestand wie die Forderungen.
    installments: tenancies.some((t) => [...(stock.installmentPlans ?? []), ...unreadableOf(stock).installmentPlans].some((p) => p.tenancyId === t.id))
      ? onStock(stock, `installmentViews:${propertyId}:${day}`, () => installmentViewsFor(installmentContextFor(stock, propertyId, day)))
      : [],
  }, day, horizonDays)
}

// Für die Schnittstelle (#1244): mit längerem Fenster die Einträge des Kalenders und dazu die ohne Termin, die nur das Cockpit
// nennt. Gerechnet wird nichts anderes; Gerät und eigener Termin kennen im Eintrag nur den Namen ihrer Einheit.
async function deadlinesForApi(propertyId: string, days: number) {
  return readData(async (db) => {
    const stock = await readStock(db)
    const near = await upcomingOf(db, stock, propertyId, UPCOMING_HORIZON_DAYS)
    const found = days > UPCOMING_HORIZON_DAYS ? await upcomingOf(db, stock, propertyId, days) : near
    const known = new Set(found.items.map((i) => i.id))
    const equipmentUnits = new Map((await listEquipment(db, propertyId)).map((e) => [e.id, e.unitId]))
    const items = [...found.items, ...near.items.filter((i) => !known.has(i.id))]
    const unitOf = new Map<string, string | null>([
      ...items.flatMap((i) => (i.kind === 'duty' ? [[i.id, equipmentUnits.get(i.equipmentId) ?? null] as const] : [])),
      ...(await listReminders(db, propertyId)).map((r) => [`custom:${r.id}`, r.unitId] as const),
    ])
    return { ...found, items, unitOf }
  })
}

// Kalenderdatei (#801, PR 8, Entwurf 9.3, calendar.ts): „Demnächst fällig“ aller Objekte oder eines (`?property=`) mit
// einem Fenster von zwei Jahren. Ab Werk ohne Namen; `names=1` nimmt Mieter und Notizen in die Beschreibung auf.
// Ein Objekt, das sich nicht rechnen lässt (Durchsicht M1, etwa ein Mietverhältnis ohne Einzug), fällt heraus und steht
// in `skipped`; die übrigen bleiben. Der Satz des Fehlers geht nicht weiter, er kann einen Mieter nennen.
type CalendarEntries = { entries: CalendarEntry[]; skipped: string[] }
async function calendarEntriesOf(db: Database, propertyIds: readonly string[] | null): Promise<CalendarEntries> {
  const stock = await readStock(db)
  const properties = await listProperties(db)
  const chosen = propertyIds === null ? properties : properties.filter((p) => propertyIds.includes(p.id))
  const entries: CalendarEntry[] = []
  const skipped: string[] = []
  for (const property of chosen) {
    const name = property.name || 'Ohne Namen'
    let items: UpcomingDeadlines['items']
    try {
      items = (await upcomingOf(db, stock, property.id, CALENDAR_HORIZON_DAYS)).items
    } catch {
      skipped.push(name)
      continue
    }
    for (const item of items) entries.push({ item, propertyId: property.id, propertyName: name })
  }
  return { entries, skipped }
}
const sendCalendar = (res: Response, text: string): void => {
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.send(text)
}
// Abo-Adresse (#801, PR 8, Entwurf 9.4): verwaltet nur mit Sitzung, das Geheimnis in secrets.json. `POST` legt ein neues
// an (ein vorhandenes gilt danach nicht mehr) und nennt die Adresse genau einmal; danach steht sie nirgends mehr.
app.get('/api/calendar-feed', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const refusal = ACCESS.ownPageRefusal(req)
  res.json({ enabled: calendarFeedEnabled(), ...(refusal === null ? {} : { createRefusal: refusal }) })
})
app.post('/api/calendar-feed', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const refusal = ACCESS.ownPageRefusal(req)
  if (refusal !== null) return void res.status(403).json({ error: refusal })
  res.json({ enabled: true, path: `/api/calendar/${renewCalendarFeed()}.ics` })
})
app.delete('/api/calendar-feed', (_req, res) => {
  removeCalendarFeed()
  res.json({ enabled: false })
})
// Die Adresse selbst, von der Anmeldung ausgenommen (access.ts, `CALENDAR_FEED_PATH`): nur lesend, immer ohne Namen und
// Notizen, über alle Objekte. Ohne gültiges Geheimnis 404 wie eine unbekannte Adresse, mit einem festen Satz: Keine
// Antwort und kein Protokoll nennt den Pfad. Keine Bremse wie bei der Anmeldung: 256 Bit errät niemand, und die Prüfung
// kostet einen SHA-256, kein scrypt.
const NO_FEED = 'Diese Kalenderadresse gibt es nicht (mehr).'
const FEED_FAILED = 'Die Termine ließen sich gerade nicht lesen.'
app.get('/api/calendar/:file', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const file = req.params.file
  const secret = typeof file === 'string' && file.endsWith('.ics') ? file.slice(0, -4) : ''
  if (!calendarFeedMatches(secret)) return void res.status(404).json({ error: NO_FEED })
  // Nie der Satz eines Fehlers: Die Adresse ist ohne Anmeldung erreichbar.
  let found: CalendarEntries
  try {
    found = await readData((db) => calendarEntriesOf(db, null))
  } catch {
    return void res.status(500).json({ error: FEED_FAILED })
  }
  sendCalendar(res, calendarText(found.entries, { stamp: new Date(), names: false }))
})
app.get('/api/calendar.ics', async (req, res) => {
  const names = req.query.names === '1'
  const { entries, skipped, single } = await readData(async (db) => {
    const wanted: unknown = req.query.property
    const single = typeof wanted === 'string' && wanted !== ''
    return { ...(await calendarEntriesOf(db, single ? [await propertyOf(db, req)] : null)), single }
  })
  // Ein einzelnes gewähltes Objekt, das sich nicht rechnen lässt: ein Satz statt einer leeren Datei.
  if (single && skipped.length > 0) {
    return void res.status(409).json({ error: `Die Termine von „${skipped[0]}“ lassen sich gerade nicht berechnen. Das Cockpit des Objekts nennt den Grund.` })
  }
  res.setHeader('Content-Disposition', 'attachment; filename="mietfuchs-termine.ics"')
  // Welche Objekte fehlen, für den Satz in der Oberfläche (JSON, kodiert für die Kopfzeile)
  if (skipped.length > 0) res.setHeader('X-Mietfuchs-Skipped', encodeURIComponent(JSON.stringify(skipped)))
  sendCalendar(res, calendarText(entries, { stamp: new Date(), names }))
})

app.get('/api/heating-settlements', async (req, res) => {
  res.json(await readData(async (db) => separateHeatingSettlements(db, await propertyOf(db, req), today())))
})

// Eine Funktion für die Route der Oberfläche und die Schnittstelle (#1244), wie `settlementAnswer`: der eingefrorene Stand,
// sonst live berechnet.
async function heatingSettlementAnswer(target: { plant: HeatingPlant, period: BillingPeriod }): Promise<Record<string, unknown>> {
  const { closed, stock } = await readData(async (db) => ({ closed: await findClosedHeatingSettlement(db, target.plant.id, target.period.key), stock: await readStock(db) }))
  const frame = {
    period: settlementPeriod(target.period),
    deadline: settlementDeadline(target.period),
    nextPeriodTo: await readData((db) => nextPeriodToOf(db, target)),
    scope: { kind: 'heating' as const, plantId: target.plant.id, plantName: target.plant.name },
  }
  if (closed) {
    const stand = openFrozen(closed.settlement) ?? {}
    // #316 (S1-7.3, E27): die Rechnung H und ihre Berichtigungen aus dem Archiv über den Stand, wie bei der Abrechnung,
    // auch im Anschreiben und in der Abweichung (D3).
    const archive = await readData((db) => archivedInvoices(db, target.plant.propertyId, target.period.key, target.plant.id))
    const frozenStatements: unknown = 'statements' in stand ? stand.statements : undefined
    const statements = withArchivedInvoices(frozenStatements, archive)
    const compared = compareWithFrozen(closed.settlement, () => computeHeating(stock, target.plant, target.period), frame.deadline, today(), archivedInvoiceMaps(frozenStatements, archive).numbers)
    const deviation = await explainDeviation(stock, closed, 'closed_heating_settlements', target.plant.propertyId, compared, (s) => computeHeating(s, s.heatingPlants.find((p) => p.id === target.plant.id) ?? target.plant, target.period))
    const letters = withArchivedLetters(frozenLettersOf(stand), statements, archive)
    const invoicePending = Array.isArray(statements) ? pendingInvoices(stock, target.plant.propertyId, target.period, statements, archive, today(), { closed: true, heating: true, letters: frozenLettersOf(stand) }) : []
    return { selfUsedShareCents: 0, ...stand, ...(Array.isArray(statements) ? { statements } : {}), ...frame, closed: closedInfoOf(closed), deviation, letters, invoicePending }
  }
  const computed = computeHeating(stock, target.plant, target.period)
  const takenConflicts: TakenConflict[] = []
  const letters = await readData((db) => openLetters(db, computed, { propertyId: target.plant.propertyId, plantId: target.plant.id, period: target.period.key }, undefined, takenConflicts))
  const archive = await readData((db) => archivedInvoices(db, target.plant.propertyId, target.period.key, target.plant.id))
  const invoicePending = pendingInvoices(stock, target.plant.propertyId, target.period, computed.statements, archive, today(), { closed: false, heating: true })
  return { ...computed, nextPeriodTo: frame.nextPeriodTo, closed: null, letters, takenConflicts, invoicePending }
}
app.get('/api/heating-settlement/:plant/:period', async (req, res) => {
  res.json(await heatingSettlementAnswer(await readData((db) => heatingTargetOf(db, req))))
})

// Einträge „von Mietfuchs“ zu einem Abschluss (#802, Entwurf 14.2): je Mieter der Abrechnung einer, datiert auf den Versand,
// sonst den Tag des Abschlusses. Ein erneuter Abschluss nach dem Wiederöffnen ist eine neue Fassung (neue Kennung).
// `target`: wohin die Druckansicht führt (Zeitraum, bei Weg d Anlage und Heizperiode, db/documents.ts).
async function fileGeneratedSettlements(tx: Executor, what: string, label: string, target: string, closedId: string, closedAt: string, sentAt: string | null, statements: readonly { tenancyId: string }[]): Promise<void> {
  for (const st of statements) {
    await fileGenerated(tx, { kind: 'abrechnung', refId: `${closedId}:${st.tenancyId}`, at: closedAt, tenancyId: st.tenancyId, date: sentAt ?? today(), title: `${what} ${label}`, target })
  }
}

app.post('/api/heating-settlement/:plant/:period/close', async (req, res) => {
  const sentAt = sentAtOf(req)
  if (sentAt === false) return res.status(400).json({ error: SENT_AT_INVALID })
  const answer = fuelAnswerOf(req)
  if (answer === false) return res.status(400).json({ error: FUEL_ANSWER_INVALID })
  const despiteErrors = despiteErrorsOf(req)
  if (despiteErrors === false) return res.status(400).json({ error: DESPITE_ERRORS_INVALID })
  // Rechnen und Einfrieren im selben Vorgang, wie bei der Abrechnung des Objekts.
  const invoiceRun: { outcome: IssueOutcome | null } = { outcome: null }
  const invoiceCharges = new Map<string, StatementCharge>()
  // Durchsicht B1: Die XML der Rechnung geht nur weg, wenn die Transaktion des Abschlusses zurückrollt (closeWithFuel).
  const written: string[] = []
  const ergebnis = await writeData(async (db) => {
    const target = await heatingTargetOf(db, req)
    const label = periodLabel(target.period)
    if (await findClosedHeatingSettlement(db, target.plant.id, target.period.key)) return { schonDa: true, label, question: null }
    checkSentAt(sentAt, null, target.period.to)
    const question = await closeWithFuel(
      db,
      written,
      answer,
      despiteErrors,
      async (tx) => {
        // R3: Die Berichtigung zählt die Vorauszahlungen zum Tag der Rechnung, die sie berichtigt.
        const until = invoiceDatesOf(await archivedInvoices(tx, target.plant.propertyId, target.period.key, target.plant.id))
        return computeHeating(await readStock(tx), target.plant, target.period, { invoiceReceiptsUntil: until, onInvoiceCharge: (id, c) => invoiceCharges.set(id, c) })
      },
      async (tx, computed) => {
        // #316 (S1-7.3, E27): die getrennte Heizkostenabrechnung ist eine eigene Rechnung (Art H, Frage 10 für die
        // Heizvorauszahlung), ausgestellt im selben Vorgang wie der Abschluss.
        const closedId = newId()
        const closedAt = new Date().toISOString()
        // #1049: BT-20 folgt dem Text der Nachzahlung, wie das Anschreiben gleich einfriert (`{Zahlungstag}`).
        const pending = await openLetters(tx, computed, { propertyId: target.plant.propertyId, plantId: target.plant.id, period: target.period.key })
        const outcome = await issueForSettlement(tx, { stock: await readStock(tx), propertyId: target.plant.propertyId, period: target.period, statements: computed.statements, ...issueMoment(), dataDir: DATA_DIR, newId, written, plantId: target.plant.id, invoiceCharges, openLetters: pending })
        invoiceRun.outcome = outcome
        const settlement = { ...computed, statements: outcome.statements }
        await closeHeatingSettlement(tx, {
          id: closedId, plantId: target.plant.id, period: target.period.key, closedAt, sentAt,
          // Mit Format und Programmversion (#759, frozenStand.ts).
          settlement: stampFrozen<StoredSettlement>({ ...settlement, letters: await openLetters(tx, settlement, { propertyId: target.plant.propertyId, plantId: target.plant.id, period: target.period.key }) }, APP_VERSION),
        })
        // Die Seite Abrechnung zeigt die Heizkostenabrechnung im Zeitraum, in dem die Heizperiode endet
        const ending = periodContaining(await rulesForProperty(tx, target.plant.propertyId), target.period.to).key
        await fileGeneratedSettlements(tx, 'Heizkostenabrechnung', label, `heizung=${target.plant.id}|${target.period.key}|${ending}`, closedId, closedAt, sentAt, settlement.statements)
      },
    )
    return { schonDa: false, label, question }
  })
  if (ergebnis.schonDa) return res.status(409).json({ error: `Die Heizkostenabrechnung ${ergebnis.label} ist bereits abgeschlossen.` })
  if (ergebnis.question) return res.status(409).json(closeQuestionBody(ergebnis.question))
  const outcome = invoiceRun.outcome
  res.status(201).json({ ok: true, invoices: { issued: outcome?.issued ?? [], pending: outcome?.pending ?? [] } })
})

// „Rechnung ausstellen“ an der abgeschlossenen getrennten Heizkostenabrechnung (#316, S1-7.3), wie bei der Abrechnung.
app.post('/api/heating-settlement/:plant/:period/invoices', async (req, res) => {
  // Durchsicht B1: in einer Transaktion; scheitert ein Mieter, rollt der ganze Vorgang zurück, und nur dann gehen die Dateien weg.
  const written: string[] = []
  const outcome = await writeData(async (db) => {
    const target = await heatingTargetOf(db, req)
    const closed = await findClosedHeatingSettlement(db, target.plant.id, target.period.key)
    if (!closed) throw new RouteProblem(409, 'Eine Rechnung entsteht erst mit dem Abschluss der Heizkostenabrechnung. Schließen Sie sie zuerst ab.')
    const stand = openFrozen(closed.settlement) ?? {}
    const frozenStatements: unknown = 'statements' in stand ? stand.statements : undefined
    if (!Array.isArray(frozenStatements)) throw new RouteProblem(409, 'Der eingefrorene Stand dieser Heizkostenabrechnung nennt keine Mieter. Öffnen Sie sie wieder und schließen Sie sie neu ab.')
    return transactionRemovingOnRollback(db, written, async (tx) => issueForSettlement(tx, { stock: await readStock(tx), propertyId: target.plant.propertyId, period: target.period, statements: frozenStatements as Statement[], ...issueMoment(), dataDir: DATA_DIR, newId, written, plantId: target.plant.id, letters: frozenLettersOf(stand) }))
  })
  res.status(outcome.issued.length > 0 ? 201 : 200).json({ issued: outcome.issued, pending: outcome.pending })
})

app.put('/api/heating-settlement/:plant/:period/close', async (req, res) => {
  const sentAt = sentAtOf(req)
  if (sentAt === false) return res.status(400).json({ error: SENT_AT_INVALID })
  const gefunden = await writeData(async (db) => {
    const target = await heatingTargetOf(db, req)
    const closed = await findClosedHeatingSettlement(db, target.plant.id, target.period.key)
    if (!closed) return false
    checkSentAt(sentAt, closed.sentAt, target.period.to)
    return setHeatingSentAt(db, target.plant.id, target.period.key, sentAt)
  })
  if (!gefunden) return res.status(404).json({ error: 'Die Heizkostenabrechnung ist nicht abgeschlossen.' })
  res.json({ ok: true })
})

app.get('/api/heating-settlement/:plant/:period/history', async (req, res) => {
  res.json(await readData(async (db) => {
    const target = await heatingTargetOf(db, req)
    // K5 der Durchsicht von #759: auch frühere Stände durch `openFrozen`, sonst läse die Seite einen neueren still falsch.
    return (await heatingSettlementHistory(db, target.plant.id, target.period.key)).map((h) => ({ ...h, settlement: openFrozen(h.settlement) }))
  }))
})

app.delete('/api/heating-settlement/:plant/:period/close', async (req, res) => {
  const gefunden = await writeData(async (db) => {
    const target = await heatingTargetOf(db, req)
    return reopenHeatingSettlement(db, target.plant.id, target.period.key, newId(), unfreezeFuelCarries)
  })
  if (!gefunden) return res.status(404).json({ error: 'Die Heizkostenabrechnung ist nicht abgeschlossen.' })
  res.json({ ok: true })
})

// Wechsel des Abrechnungszeitraums (#208, Entwurf 3.6): erst die Vorschau, dann der Wechsel mit
// den Antworten, in einer Transaktion. Fehlt eine Antwort oder träfe der Wechsel eine
// abgeschlossene Abrechnung, antwortet der Server mit 409 und der neuen Vorschau, gespeichert ist
// nichts. Begründung in db/periodChange.ts.
// Die Vorschau läuft durch die Schreibschlange: Sie rechnet Fristen und Ergebnisse in einem
// Probelauf, der in einer Transaktion schreibt und zurückrollt (db/dryRun.ts, Laienprobe B3).
app.post('/api/properties/:id/period/preview', async (req, res) => {
  const preview = await writeData((db) => previewPeriodChange(db, req.params.id, bodyObject(req).rules, today()))
  if (!preview) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  res.json(preview)
})
app.put('/api/properties/:id/period', async (req, res) => {
  const body = bodyObject(req)
  const result = await writeData((db) => applyPeriodChange(db, req.params.id, body.rules, body.answers, newId, today()))
  if (!result) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr).' })
  if ('error' in result) return res.status(409).json(result)
  res.json(result.property)
})

// ---------- Abrechnung ----------

const supplementsOfClosed = (stock: Stock, closedId: string) => (stock.supplements ?? []).filter((x) => x.closedId === closedId)
const supplementBalancesOf = (stock: Stock, closedId: string) => supplementBalances(supplementsOfClosed(stock, closedId).map((x) => x.stand))
const billedPartsOf = (stock: Stock, closedId: string) => supplementParts(supplementsOfClosed(stock, closedId).map((x) => x.stand))

// Was die heutige Berechnung aus den Angaben von damals macht (#1373, db/closingReplay.ts). Gemerkt je Datenbank: Das Ergebnis
// hängt nur an Abschluss und Tag, denn spätere Änderungen nimmt der Verlauf ja zurück. Aus demselben Grund gilt auch ein
// gescheiterter oder zu langer Versuch für den Tag; nach jeder Änderung wiederholt, stünde der Server immer wieder.
type ReplayedStatements = Parameters<typeof replayedOf>[0]
const REPLAYS_KEPT = 200
const replays = new WeakMap<Database, Map<string, Replayed | 'tooMany' | null>>()
async function replayAt(db: Database, anchor: ReplayAnchor, propertyId: string, compute: (stock: Stock) => ReplayedStatements, limit: number): Promise<Replayed | 'tooMany' | null> {
  const memo = replays.get(db) ?? new Map<string, Replayed | 'tooMany' | null>()
  replays.set(db, memo)
  const key = `${anchor.table}:${anchor.id}:${today()}`
  const known = memo.get(key)
  if (known !== undefined) return known
  const value = await measureAtClosing(db, anchor, propertyId, (stock) => replayedOf(compute(stock)), limit)
  if (memo.size >= REPLAYS_KEPT) memo.clear()
  memo.set(key, value)
  return value
}
// Den Grund ergänzen, nur wenn etwas abweicht: Alles andere kostet nichts.
async function explainDeviation(stock: Stock, closed: { id: string; settlement: unknown }, table: ReplayAnchor['table'], propertyId: string, cmp: SettlementComparison, compute: (stock: Stock) => ReplayedStatements): Promise<SettlementComparison> {
  if (!cmp.comparable || cmp.deviations.length === 0) return cmp
  const supplements = table === 'closed_settlements' ? supplementsOfClosed(stock, closed.id) : []
  const then = await readData((db) => replaysOf(db, { table, id: closed.id }, supplements, propertyId, compute))
  const explained = withCause(cmp, frozenReplayed(closed.settlement), replayedOf(compute(stock)), then.replays, supplements.map((x) => x.stand))
  return { ...explained, versions: { closed: closedVersionOf(closed.settlement), current: APP_VERSION }, ...(then.tooMany && explained.cause === 'unknown' ? { unknownReason: 'tooManyChanges' as const } : {}) }
}
// Je Ereignis (Abschluss, dann jede Nachberechnung) ein Versuch; die Obergrenze teilen sie sich, denn alle halten den Server auf.
async function replaysOf(db: Database, closing: ReplayAnchor, supplements: readonly { id: string }[], propertyId: string, compute: (stock: Stock) => ReplayedStatements): Promise<{ replays: (Replayed | null)[]; tooMany: boolean }> {
  const anchors: ReplayAnchor[] = [closing, ...supplements.map((x) => ({ table: 'supplementary_settlements' as const, id: x.id }))]
  const out: (Replayed | null)[] = []
  let tooMany = false
  for (const anchor of anchors) {
    const value = await replayAt(db, anchor, propertyId, compute, Math.floor(REPLAY_LIMIT / anchors.length))
    if (value === 'tooMany') tooMany = true
    out.push(value === 'tooMany' ? null : value)
  }
  return { replays: out, tooMany }
}

// Liefert die abgeschlossene (eingefrorene) Abrechnung, falls vorhanden - sonst live berechnet.
// Eine Funktion für die Route der Oberfläche und die Schnittstelle (#1244): Beide zeigen dieselben Zahlen.
async function settlementAnswer(property: string, period: BillingPeriod): Promise<Record<string, unknown>> {
  const { closed, stock } = await readData(async (db) => {
    // Der Abschluss aus dem gemerkten Bestand (#651, #700): `findClosedSettlement` läse je Anfrage jede eingefrorene
    // Abrechnung der Installation samt JSON.
    const stock = await readStock(db)
    const allClosed: readonly StoredClosedSettlement[] = stock.closedSettlements
    return { closed: allClosed.find((c) => c.propertyId === property && c.period === period.key), stock }
  })
  // Zeitraum und Frist (#208) stehen in jeder Antwort, auch bei einer vorher abgeschlossenen
  // Abrechnung, die sie noch nicht kennt: Die Oberfläche rechnet die Frist nicht mehr selbst.
  // #1050: dazu das Ende des folgenden Zeitraums, für den Hinweis zum Monat der neuen Vorauszahlung.
  const frame = { period: settlementPeriod(period), deadline: settlementDeadline(period), nextPeriodTo: nextPeriod(rulesOf(stock.properties.find((p) => p.id === property)), period).to }
  // Vor dieser Version eingefrorene Snapshots kennen selfUsedShareCents noch nicht - mit 0
  // vorbelegen, damit die Antwort immer der Form in types.ts entspricht. Genau deshalb ist das
  // Feld in StoredSettlement (store.ts) optional.
  // Der eingefrorene Stand ist `unknown`: Er stammt womöglich aus einer früheren Version, und
  // ein Typ darüber wäre eine Behauptung über etwas, das jemand anders geschrieben hat. Zum
  // Ausbreiten genügt, dass es ein Objekt ist.
  if (closed) {
    const stand = openFrozen(closed.settlement) ?? {}
    // Daneben die heutige Berechnung, nur zum Vergleich (#56): Der eingefrorene Stand bleibt das
    // Dokument, das der Mieter hat; weicht die heutige Rechnung ab, erfährt es der Vermieter.
    // #316 (S1-7.1): Die Rechnung steht im Archiv, nicht nur im Stand; eine später ausgestellte (oder eine, die beim
    // Abschluss wartete) kommt so in die Abrechnung, ins Anschreiben und in die Abweichung (D3). Dazu, was beim
    // Ausstellen noch fehlt.
    const archive = await readData((db) => archivedInvoices(db, property, period.key))
    const frozenStatements: unknown = 'statements' in stand ? stand.statements : undefined
    const statements = withArchivedInvoices(frozenStatements, archive)
    const compared = compareWithFrozen(closed.settlement, () => settlementOf(stock, property, period), frame.deadline, today(), archivedInvoiceMaps(frozenStatements, archive).numbers, supplementBalancesOf(stock, closed.id), billedPartsOf(stock, closed.id))
    const deviation = await explainDeviation(stock, closed, 'closed_settlements', property, compared, (s) => settlementOf(s, property, period))
    const letters = withArchivedLetters(frozenLettersOf(stand), statements, archive)
    const invoicePending = Array.isArray(statements) ? pendingInvoices(stock, property, period, statements, archive, today(), { closed: true, letters: frozenLettersOf(stand) }) : []
    return { selfUsedShareCents: 0, ...stand, ...(statements === undefined ? {} : { statements }), ...frame, closed: closedInfoOf(closed), deviation, letters, invoicePending }
  }
  const day = today()
  const computed = settlementOf(stock, property, period, day)
  const takenConflicts: TakenConflict[] = []
  // Mietverhältnisse, Wohnungen und Positionen fürs Anschreiben aus demselben Bestand (#651, #700)
  const letters = await readData((db) => openLetters(db, computed, { propertyId: property, period: period.key }, stock, takenConflicts))
  // #316 (S1-7.1, S1-7.2): was beim Abschluss das Ausstellen der Rechnung oder ihre Berichtigung aufhielte, schon vorher.
  const archive = await readData((db) => archivedInvoices(db, property, period.key))
  const invoicePending = pendingInvoices(stock, property, period, computed.statements, archive, today(), { closed: false })
  // #1013, Durchsicht D-S3: wo die Aufrechnung heute möglich wäre (Guthaben, geführtes Mietkonto, offene Grundmiete)
  // #651: gemerkt am Ausschnitt des Objekts (propertyMemo.ts), mit demselben Tag wie die Abrechnung oben (Durchsicht).
  const offsetOpen = await readData(async (db) => offsetOpenOfStock(stock, property, period, day, new Set(await offsetPaymentsOf(db, letterDoc(period.key, { propertyId: property })))))
  return { ...computed, nextPeriodTo: frame.nextPeriodTo, closed: null, letters, takenConflicts, invoicePending, offsetOpen }
}
app.get('/api/settlement/:period', async (req, res) => {
  const { property, period } = await readData(async (db) => {
    const property = await propertyOf(db, req)
    return { property, period: await periodOf(db, req, property) }
  })
  res.json(await settlementAnswer(property, period))
})

// Die Schnittstelle für andere Programme (#1244): Routen und Prüfungen in api/routes.ts, der Schlüssel in api/keysServer.ts
ACCESS_KEYS.install(app)
// Schreiben (#1247): mit dem ganzen Pfad an `app`, damit Verlauf und Wächter die Routen kennen; vor dem Router, denn der
// antwortet auf alles Übrige mit 404. Der Beleg geht denselben Weg wie /api/upload, ohne Auswertung.
app.post('/api/v1/readings', apiWrite(addReading, ACCESS_KEYS.callerOf, (input, caller) =>
  writeData((db) => submitReading(db, input, caller, { today: today(), now: new Date(), newId }))))
app.post('/api/v1/receipts', keepStorageFree, upload.single('file'), refuseBankFile, checkXmlReceipt, checkSentFile, inRequest, apiWrite(addReceipt, ACCESS_KEYS.callerOf, async (input, caller, req) => {
  const file = storedUpload(req.file)
  if (!file) throw new ApiProblem(400, 'Es fehlt die Datei im Feld file (multipart/form-data).')
  const row = await uploadRowOf(file, null)
  const { kept, answer } = await writeData((db) => submitReceipt(db, input, caller, row, { now: new Date() }))
  if (!kept) dropUpload(req)
  return answer
}, dropUpload))
const API_SOURCE: Source = {
  // Der gespeicherte Stand: Ein Tag, der keiner ist, wird hier nicht still gelesen oder weggelassen, die Anfrage scheitert mit Satz
  stock: () => readData(readStoredStock),
  settlement: settlementAnswer,
  today,
  // Zähler und Ablesungen
  meters: {
    consumption: (propertyId, period) => readData(async (db) => {
      const stock = await readStock(db)
      const day = today()
      return { meters: consumptionOfStock(stock, propertyId, period, day), report: unitConsumptionOfStock(stock, propertyId, period, day) }
    }),
  },
  // Kosten und Heizkostenabrechnung
  costs: {
    receipts: async () => ({ present: listedUploads(UPLOAD_DIR), booked: await readData((db) => onDataState(db, 'bookedFiles', () => bookedFiles(db))) }),
    heatingSettlements: (propertyId) => readData((db) => separateHeatingSettlements(db, propertyId, today())),
    heatingSettlement: async (plantId, period) => {
      const plant = (await readData(readHeatingPlants)).find((p) => p.id === plantId)
      if (!plant) throw new RouteProblem(404, PLANT_GONE_TEXT)
      return heatingSettlementAnswer({ plant, period })
    },
  },
  // Mietkonto und Kautionen
  ledger: { accounts: ledgerAccounts, deposits: (property) => readData((db) => listDepositEntries(db, property)) },
  // Fristen, Hinweise und Berichte
  reports: { deadlines: deadlinesForApi, cashFlow: async (propertyId) => (await propertyReturnAnswer(propertyId)).cash },
  // Suche und Posteingang: dieselbe Auswahl wie der Eingang (`isUnassigned` in client/src/receipts.ts)
  find: {
    claims: (propertyId) => readData(async (db) => {
      const stock = await readStock(db)
      return everyClaim(onStock(stock, `tenantClaims:${propertyId}`, () => tenantClaimsView(stock, propertyId)))
    }),
    inbox: () => readData(async (db) => {
      const [rows, links, heads, loanFiles, stock] = [await uploadRows(db), await uploadLinks(db), await assessmentHeads(db), await loanFileProperties(db), await readStock(db)]
      const all = [...listedUploads(UPLOAD_DIR)]
      const open = filesInScope({ kind: 'unlinked' }, { files: all, rows, links, costItems: stock.costItems, loanFiles })
      return describeFolder(UPLOAD_DIR, rows, all.filter((f) => open.has(f))).filter((u) => u.kind !== 'meterPhoto').map((u) => {
        const read = links.get(u.file)?.assessment ?? null
        const head = heads.get(u.file)
        return {
          sha256: u.sha256, propertyId: u.propertyId, readPropertyId: read?.propertyId ?? null, year: u.year, receivedAt: u.uploadedAt, fileName: u.originalName || u.file,
          status: read === null ? 'notEvaluated' : read.open ? 'toReview' : 'dismissed', invoiceDate: u.invoiceDate ?? head?.invoiceDate ?? null, readTotalCents: head?.totalGrossCents ?? null, issuer: head?.vendor ?? null,
        }
      })
    }),
  },
}
app.use('/api/v1', apiRouter({ source: API_SOURCE, callerOf: ACCESS_KEYS.callerOf, version: APP_VERSION }))
app.use('/api/v1', apiErrors())

// Export der Abrechnung als Daten (#415, Teil 3): JSON (Cent) oder CSV der Zeilen je Mieter, mit den Zahlen, die
// auch gedruckt werden; bei abgeschlossener Abrechnung der eingefrorene Stand. Aufbau in settlementExport.ts.
app.get('/api/settlement/:period/export', async (req, res) => {
  const format: unknown = req.query.format
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const { closed, stock, property, period, propertyName } = await readData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const propertyName = (await listProperties(db)).find((p) => p.id === property)?.name ?? ''
    return { property, period, propertyName, closed: await findClosedSettlement(db, property, period.key), stock: await readStock(db) }
  })
  const frame = { period: settlementPeriod(period), deadline: settlementDeadline(period) }
  let data: ExportableSettlement
  if (closed) {
    // Nur der eingefrorene Stand und der Rahmen, wie GET /api/settlement/:period; nichts wird neu gerechnet.
    const stand = frozenExportable(closed.settlement)
    if (!stand) return res.status(409).json({ error: 'Der eingefrorene Stand dieser Abrechnung lässt sich nicht als Daten ausgeben. Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab.' })
    // D3: die geltende Rechnung aus dem Archiv, wie GET /api/settlement/:period
    const archive = await readData((db) => archivedInvoices(db, property, period.key))
    const statements = withArchivedInvoices(stand.statements, archive) as typeof stand.statements
    data = { ...stand, statements, ...frame, closed: closedInfoOf(closed) }
  } else {
    const computed = settlementOf(stock, property, period)
    data = { ...computed, closed: null, letters: await readData((db) => openLetters(db, computed, { propertyId: property, period: period.key })) }
  }
  // #1011: die Mieternummer von heute, wo das Anschreiben keine trägt (settlementExport.ts)
  const tenantNumbers = new Map((stock.tenancies as readonly Tenancy[]).flatMap((t) => (t.tenantNumber ? [[t.id, t.tenantNumber] as const] : [])))
  res.attachment(exportFilename(propertyName, frame.period.label, format))
  if (format === 'csv') return res.type('text/csv; charset=utf-8').send(settlementExportCsv(data, tenantNumbers))
  res.json(settlementExportJson(data, { id: property, name: propertyName }, tenantNumbers))
})


// Übersicht „Ergebnis je Mieter“ (#773): je Mietverhältnis das Ergebnis der Abrechnung und die Vorauszahlung, die der Brief
// ankündigt. `scope=property` mit `?property=` und `period=` (der gewählte Zeitraum des Objekts) oder `scope=all` mit
// `year=` über alle Objekte; je Objekt der Zeitraum, der im Jahr beginnt (ein Objekt mit abweichendem Zeitraum nennt ihn).
// Dazu je Mietverhältnis das Ergebnis jeder getrennten Heizkostenabrechnung, deren Heizperiode im Jahr beginnt.
// **Der Bestand wird einmal gelesen** (#651, auch die Abschlüsse), je Objekt rechnet `settlementOf` (gemerkt) bzw. liest der
// Leser den eingefrorenen Stand; nichts wird neu gerechnet, was die Seite Abrechnung schon zeigt. Was an einem Objekt nicht
// zu lesen ist, wird ein Satz in seinem Teil (wie `/api/tax/overview`); die übrigen Objekte erscheinen. Mit `format=csv` die
// Datei (tenantOverview.ts).
// #762, Nachtrag Punkt 4: je Mietverhältnis das Ende laut Stammdaten und, offen, der Monat, den das Anschreiben für die
// gewählte Anpassung nähme (dieselben Angaben wie `lettersOf`: eigene Wahl, sonst die Vorgabe; eigener Monat, sonst
// `adjustFromFor`). Abgeschlossen (`doc` null) nur das Ende; die Übersicht nennt es dann als Tatsache.
async function tenancyEndsOf(db: Executor, tenancies: readonly Pick<Tenancy, 'id' | 'end'>[], statements: readonly { tenancyId: string, suggestedMonthlyCents?: number }[], open: { doc: string, periodTo: string, day: string, propertyId: string } | null): Promise<Record<string, TenancyEnd>> {
  const own = open === null ? {} : await readTenancyLetters(db, open.doc, statements.map((st) => st.tenancyId))
  const out: Record<string, TenancyEnd> = {}
  // #1038: der Monat nach den Terminen der Vorlage, wie im Anschreiben
  const months = open === null ? undefined : effectiveLetterDates(await readInstallationLetterDates(db), await readPropertyLetterDates(db, open.propertyId)).adjustFromMonths
  // #651: einmal nachschlagbar statt je Mieter alle Mietverhältnisse der Installation; wie `find` gilt das erste
  const endOf = new Map<string, string | null | undefined>()
  for (const t of tenancies) if (!endOf.has(t.id)) endOf.set(t.id, t.end)
  for (const st of statements) {
    const end = endOf.get(st.tenancyId) ?? null
    if (end === null) continue
    if (open === null) { out[st.tenancyId] = { end, from: null }; continue }
    const mine = own[st.tenancyId]?.adjustment ?? null
    const chosen = adjustedCents(mine ?? adjustmentDefault(storedSettings), st.suggestedMonthlyCents ?? 0)
    out[st.tenancyId] = { end, from: chosen === null ? null : mine?.from ?? adjustFromFor(open.day, open.periodTo, months) }
  }
  return out
}

// Ein Teil der Übersicht „Ergebnis je Mieter“: ein Objekt und sein Zeitraum, dazu die getrennten Heizkostenabrechnungen,
// deren Heizperiode im Zeitraum endet. Offen rechnet `settlementOf`/`computeHeating` (gemerkt), abgeschlossen liest
// `frozenOverviewOf` den eingefrorenen Stand. `io` liest dazu, was nur die Übersicht selbst zeigt: Anschreiben (Anpassung),
// archivierte Rechnungen, Ende des Mietverhältnisses, offene Posten und die Abweichung von der heutigen Rechnung. Ohne `io`
// (#1109, Ergebnisse über die Jahre) entstehen dieselben Zeilen mit denselben Beträgen, ohne Datenbank, also außerhalb der
// Schlange; Kosten, Vorauszahlungen, Ergebnis und Vorbehalt (`caveat`) hängen an keinem dieser Teile.
// Der Stand einer Abrechnung und der je Mieter (#699): versendet ist sie, wenn jeder Mieter sie hat.
function overviewStatesOf(closed: { closedAt: string; sentAt: string | null; dispatches?: SettlementDispatch[] } | undefined): { state: OverviewState; stateOf: (tenancyId: string) => OverviewState } {
  if (!closed) return { state: { kind: 'draft' }, stateOf: () => ({ kind: 'draft' }) }
  const { closedAt } = closed
  const o = dispatchOf(closed)
  const state: OverviewState = o.complete && o.last !== null
    ? { kind: 'sent', closedAt, sentAt: o.last, ...(o.groups.length > 1 ? { various: true as const } : {}) }
    : { kind: 'closed', closedAt, ...(o.partly ? { notSentTo: o.missing.map((t) => t.tenantName) } : {}) }
  return {
    state,
    stateOf: (tenancyId) => {
      const sentAt = tenantSentAt(closed, tenancyId)
      return sentAt ? { kind: 'sent', closedAt, sentAt } : { kind: 'closed', closedAt }
    },
  }
}
type OverviewIo = { db: Executor; openOf: ReadonlyMap<string, { openCents: number; rentArrearsOffsetCents?: number }> }
async function overviewPartFor(stock: Stock, property: Property, period: BillingPeriod, day: string, io: OverviewIo | null): Promise<OverviewPart> {
  const closedAll: readonly StoredClosedSettlement[] = stock.closedSettlements
  const closedHeating: readonly StoredClosedHeatingSettlement[] = stock.closedHeatingSettlements
  const who = { id: property.id, name: property.name }
  const withOpen = <R extends OverviewRow>(rows: R[], owner: string, key: string): R[] => (io === null ? rows : rows.map((r) => {
    if (!r.settled) return r
    const open = io.openOf.get(`${owner}|${key}|${r.tenancyId}`)
    if (open === undefined) return r
    const offset = open.rentArrearsOffsetCents ?? 0
    return { ...r, openBalanceCents: -open.openCents, ...(offset > 0 ? { openOffsetCents: offset } : {}) }
  }))
  const ends = (statements: Parameters<typeof tenancyEndsOf>[2], open: Parameters<typeof tenancyEndsOf>[3]) =>
    (io === null ? Promise.resolve(undefined) : tenancyEndsOf(io.db, stock.tenancies, statements, open))
  // Durchsicht C3: ohne `io` wird der Stand dafür nicht geöffnet (ein Stand in neuerem Format würfe sonst hier statt als Satz)
  const invoices = async <T extends Parameters<typeof withOverviewInvoices>[0]>(stand: T, opened: () => object | null, key: string, plantId?: string): Promise<T> =>
    (io === null ? stand : withOverviewInvoices(stand, opened(), await archivedInvoices(io.db, property.id, key, plantId)))
  const label = { key: period.key, from: period.from, to: period.to, label: periodLabel(period) }
  const problems: string[] = []
  let deviation: string | null = null
  // Ein Fehler an einer Abrechnung ist ein Satz in diesem Teil, kein Fehler der Route.
  const guarded = async <T>(what: string, read: () => Promise<T> | T): Promise<T | null> => {
    try {
      return await read()
    } catch (err) {
      problems.push(`${what}: ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }
  const closed = closedAll.find((c) => c.propertyId === property.id && c.period === period.key)
  const { state, stateOf } = overviewStatesOf(closed)
  const ctx: RowContext = { kind: 'operating', plantName: null, periodLabel: label.label, state, stateOf, scope: 'all', today: day, periodEnd: period.to }
  let operating: OverviewRow[] = []
  if (closed) {
    const frozen = frozenOverviewOf(closed.settlement)
    if ('problem' in frozen) problems.push(`Abrechnung „${property.name}“ (${label.label}): ${frozen.problem}`)
    else {
      const stand = await invoices(frozen, () => openFrozen(closed.settlement), period.key)
      operating = withOpen(operatingRows(stand, { ...ctx, scope: stand.withoutHeating ? 'withoutHeating' : 'all' }, await ends(stand.statements, null)), `objekt:${property.id}`, period.key)
      // Die Abweichung braucht keine Datenbank (Integrationsdurchsicht 0.28, C1): auch ohne `io`, für die Auswertung
      // „Ergebnisse der Abrechnungen über die Jahre“ außerhalb der Schlange
      const changed = await guarded(`Abrechnung „${property.name}“ (${label.label})`, () => compareWithFrozen(closed.settlement, () => settlementOf(stock, property.id, period), settlementDeadline(period), day, undefined, supplementBalancesOf(stock, closed.id), billedPartsOf(stock, closed.id)))
      // Ein Cent aus dem Runden (#1373) ist keine Abweichung, die jemand prüfen müsste
      const differing = changed?.comparable ? changed.deviations.filter((d) => !d.rounding).length : 0
      if (differing > 0) {
        deviation = `Die heutige Rechnung ergäbe bei ${differing === 1 ? 'einem Mietverhältnis' : `${differing} Mietverhältnissen`} andere Beträge als dieser Abschluss; die Seite Abrechnung zeigt die Abweichung.`
      }
    }
  } else {
    const computed = await guarded(`Abrechnung „${property.name}“ (${label.label})`, async () => {
      const c = settlementOf(stock, property.id, period)
      return { c, letters: io === null ? undefined : await openLetters(io.db, c, { propertyId: property.id, period: period.key }, stock) }
    })
    if (computed) operating = operatingRows({ statements: computed.c.statements, letters: computed.letters, notSettled: computed.c.notSettled }, { ...ctx, scope: computed.c.suggestionWithoutHeating ?? (computed.c.separateHeating ?? []).length > 0 ? 'withoutHeating' : 'all', undistributed: (computed.c.undistributed ?? []).flatMap((u) => u.tenancyIds) },
      await ends(computed.c.statements, { doc: letterDoc(period.key, { propertyId: property.id }), periodTo: period.to, day, propertyId: property.id }))
  }
  const heating: OverviewSettledRow[] = []
  // Dieselbe Zuordnung wie die Seite Abrechnung: die Heizperiode, die im Zeitraum des Objekts endet (heatingChoices)
  const heatingList = heatingChoices(separateHeatingSettlementsOf({ properties: stock.properties, plants: stock.heatingPlants, closed: closedHeating }, property.id, day), period)
  for (const h of heatingList) {
    const what = `Heizkostenabrechnung „${h.plantName}“ (${h.period.label}) von „${property.name}“`
    const plant = stock.heatingPlants.find((p) => p.id === h.plantId)
    if (!plant) continue
    const hClosed = closedHeating.find((c) => c.plantId === h.plantId && c.period === h.period.key)
    const hStates = overviewStatesOf(hClosed)
    const hCtx: RowContext = { kind: 'heating', plantName: h.plantName, periodLabel: h.period.label, state: hStates.state, stateOf: hStates.stateOf, scope: 'heating', today: day, periodEnd: h.period.to }
    if (hClosed) {
      const frozen = frozenOverviewOf(hClosed.settlement)
      if ('problem' in frozen) problems.push(`${what}: ${frozen.problem}`)
      else {
        const stand = await invoices(frozen, () => openFrozen(hClosed.settlement), h.period.key, h.plantId)
        heating.push(...withOpen(heatingRows(stand, hCtx, await ends(stand.statements, null)), `anlage:${h.plantId}`, h.period.key))
      }
    } else {
      const computed = await guarded(what, async () => {
        const c = computeHeating(stock, plant, h.period)
        return { c, letters: io === null ? undefined : await openLetters(io.db, c, { propertyId: property.id, plantId: plant.id, period: h.period.key }, stock) }
      })
      // Eine Heizperiode, die noch läuft, hat kein Ergebnis (wie im Cockpit, das erst beendete führt); eine mit Fehlern ist vorläufig.
      const caveat = blockingErrors(computed?.c.notices ?? []).length > 0 ? 'errors' as const : null
      if (computed) heating.push(...heatingRows({ statements: computed.c.statements, letters: computed.letters }, { ...hCtx, caveat, undistributed: (computed.c.undistributed ?? []).flatMap((u) => u.tenancyIds) },
        await ends(computed.c.statements, { doc: letterDoc(h.period.key, { plantId: plant.id }), periodTo: h.period.to, day, propertyId: property.id })))
    }
  }
  // #1021: Die Beträge sind die der Abrechnung; Nachberechnungen zählen hier nicht mit (#1310).
  const extra = closed ? supplementsOfClosed(stock, closed.id).length : 0
  const supplemented = extra === 0 ? null : `Zu dieser Abrechnung gibt es ${extra === 1 ? 'eine Nachberechnung; ihr Ergebnis ist' : `${extra} Nachberechnungen; ihre Ergebnisse sind`} hier nicht enthalten und ${extra === 1 ? 'steht' : 'stehen'} auf der Seite Abrechnung.`
  return overviewPart(who, label, state, mergeRows(operating, heating), { problems, deviation: [deviation, supplemented].filter((x) => x !== null).join(' ') || null })
}

app.get('/api/settlement-overview', async (req, res) => {
  const format: unknown = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const scope: unknown = req.query.scope
  if (scope !== 'property' && scope !== 'all') return res.status(400).json({ error: 'Der Umfang ist „property“ oder „all“ (Angabe scope).' })
  // #947: nur Guthaben bzw. nur Nachzahlungen; ohne Angabe oder `all` alle Mieter
  const only: unknown = req.query.result ?? 'all'
  if (only !== 'all' && only !== 'credit' && only !== 'backPayment') return res.status(400).json({ error: 'Das Ergebnis ist „all“, „credit“ oder „backPayment“ (Angabe result).' })
  const complete = await readData(async (db) => {
    const stock = await readStock(db)
    // #651: die Abschlüsse aus dem Bestand (dieselben Leser, `overviewPartFor`), nicht je Aufruf neu aus der Datenbank
    const day = today()
    const targets: { property: Property, period: BillingPeriod | null }[] = []
    let year: number
    if (scope === 'property') {
      const id = await propertyOf(db, req)
      const property = stock.properties.find((p) => p.id === id) ?? null
      if (property === null) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
      const resolved = resolvePeriodParam(rulesOf(property), String(req.query.period ?? ''))
      if ('error' in resolved) throw new RouteProblem(resolved.status, resolved.error)
      targets.push({ property, period: resolved.period })
      year = startYearOf(resolved.period.key)
    } else {
      const raw = req.query.year
      if (typeof raw !== 'string' || !/^\d{4}$/.test(raw)) throw new RouteProblem(400, 'Ungültiges Jahr')
      year = Number(raw)
      for (const property of stock.properties) {
        const starting = periodsBetween(rulesOf(property), `${year}-01-01`, `${year}-12-31`).filter((p) => p.from.startsWith(`${year}-`))
        if (starting.length === 0) targets.push({ property, period: null })
        for (const period of starting) targets.push({ property, period })
      }
    }
    // #763: was aus einem Abschluss noch offen ist, aus der einen Stelle (settlementClaims.ts), je Schlüssel des Postens.
    // Mit dem Ausgleich gegen den Rückstand im Mietkonto wie in /api/settlement-claims (#790, abschließende Durchsicht K1).
    const openOf = new Map(withArrearsOffsets(claimsOfStock(withLaterPrepayments(stock, day)).open, ledgerFactsOfStock(stock, day).arrears).map((o) => [o.key, o]))
    const parts: OverviewPart[] = []
    for (const { property, period } of targets) {
      if (period === null) { parts.push(overviewPart({ id: property.id, name: property.name }, null, { kind: 'draft' }, [])); continue }
      parts.push(await overviewPartFor(stock, property, period, day, { db, openOf }))
    }
    return overviewOf(scope, year, parts)
  })
  const result = only === 'all' ? complete : filterOverview(complete, only)
  if (format === 'csv') {
    res.attachment(overviewFilename(result, result.parts[0]?.propertyName ?? ''))
    // #1011: die Mieternummer von heute als letzte Spalte, nur mit Nummer (tenantOverview.ts)
    const numbers = await readData(async (db) => new Map(((await readStock(db)).tenancies as readonly Tenancy[]).flatMap((t) => (t.tenantNumber ? [[t.id, t.tenantNumber] as const] : []))))
    return res.type('text/csv; charset=utf-8').send(overviewCsv(result, numbers))
  }
  res.json(result)
})

// Ergebnisse der Abrechnungen über die Jahre (#1109, Berichte, resultHistory.ts): je Abrechnungszeitraum des Objekts
// (`?property=`) der Teil der Übersicht „Ergebnis je Mieter“ (`overviewPartFor`, dieselbe Stelle wie die Route oben, ohne
// Anschreiben und offene Posten), daraus je Mietverhältnis das Ergebnis, Betriebs- und Heizkosten getrennt, und je Zeitraum
// Summe und Deckung. `format=csv` die Datei. In der Schlange wird nur gelesen; gerechnet wird danach, damit die Zeiträume
// andere Anfragen nicht aufhalten (wie #1100).
app.get('/api/result-history', async (req, res) => {
  const format = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const { stock, propertyId } = await readData(async (db) => ({ propertyId: await propertyOf(db, req), stock: await readStock(db) }))
  const property = stock.properties.find((p) => p.id === propertyId)
  if (property === undefined) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  const day = today()
  const allCosts: readonly CostItem[] = stock.costItems
  const allClosed: readonly StoredClosedSettlement[] = stock.closedSettlements
  const units = (stock.units as readonly Unit[]).filter((u) => u.propertyId === propertyId)
  const unitIds = new Set(units.map((u) => u.id))
  const report = await resultHistoryReport({
    property,
    costItems: allCosts.filter((c) => c.propertyId === propertyId),
    plants: stock.heatingPlants.filter((p) => p.propertyId === propertyId).map((p) => ({ ...wayOf(p), id: p.id })),
    closed: allClosed.filter((c) => c.propertyId === propertyId),
    tenancies: (stock.tenancies as readonly Tenancy[]).filter((t) => unitIds.has(t.unitId)),
    units,
    today: day,
    partOf: (period) => overviewPartFor(stock, property, period, day, null),
  })
  if (format === 'csv') {
    res.attachment(resultHistoryFilename(report.propertyName))
    return res.type('text/csv; charset=utf-8').send(resultHistoryCsv(report))
  }
  res.json(report)
})

// ---------- Anschreiben (#415) ----------

// Das Anschreiben einer offenen Abrechnung: mit den Texten aller Ebenen und den Anpassungen je Mieter.
// Dasselbe friert der Abschluss ein (im selben Vorgang wie die Zahlen).
// Der Schlüssel der Anpassungen je Mieter entsteht hier und nur hier (`letterDoc`): Der Export las sie einmal unter dem
// nackten Zeitraum und lieferte die Vorgabe statt der Wahl des Mieters (Durchsicht zu #317).
// `stock`: wer den Bestand schon gelesen hat (die Übersicht über mehrere Objekte, #773), liest Mietverhältnisse, Wohnungen
// und Positionen nicht je Objekt noch einmal (#651); es sind dieselben Leser wie in `readStock`.
async function openLetters(db: Executor, s: Parameters<typeof lettersOf>[0], target: { propertyId: string, period: string, plantId?: string }, stock?: Stock, conflicts?: TakenConflict[], offsetDay?: string): Promise<Record<string, StatementLetter>> {
  const { propertyId } = target
  const doc = target.plantId === undefined ? letterDoc(target.period, { propertyId }) : letterDoc(target.period, { plantId: target.plantId })
  const property = (stock?.properties ?? await listProperties(db)).find((p) => p.id === propertyId) ?? null
  // #317: Der Monat der Anpassung ist ohne eigene Angabe der übernächste nach heute; der Abschluss friert ihn ein.
  // Druck (#415): Wohnfläche und Lohnanteile nach § 35a EStG für den Kopf und die Tabelle der Aufstellung, eingefroren mit dem Anschreiben.
  // Zimmer einer Wohnung (#573): die Wohnfläche des Zimmers ist seine wirksame, wie in der Abrechnung (Sicht der Rechnung).
  // #897: Die Kautionsbuchungen liest jeder Aufruf frisch (sie stehen nicht im Bestand, wie in `upcomingDeadlines`).
  // #1013: Die offene Grundmiete für die Aufrechnung kommt aus dem Mietkonto, nur im Anschreiben des Objekts (nicht in der
  // getrennten Heizkostenabrechnung) und nur für Mieter, die sie gewählt haben; gerechnet ohne die gebundenen Buchungen
  // einer früheren Aufrechnung dieses Anschreibens. Gegenprüfung N1: Schließt der Vermieter mit Versanddatum ab, gilt für
  // die Aufrechnung dieser Tag (`offsetDay`: fällig, offen), wie für die Buchung; sonst heute.
  const day = today()
  const offsetAt = offsetDay ?? day
  const openBaseRent = target.plantId !== undefined ? undefined : async (ids: string[]) => {
    const whole = stock ?? await readStock(db)
    const without = new Set(await offsetPaymentsOf(db, doc))
    const openOf = openBaseRentReader(whole, propertyId, offsetAt, without)
    return Object.fromEntries(ids.map((id) => [id, openOf(id)]))
  }
  const open = openBaseRent === undefined ? undefined : await (async () => {
    const own = await readTenancyLetters(db, doc, s.statements.map((st) => st.tenancyId))
    const ids = Object.entries(own).flatMap(([id, l]) => (l.offset === true ? [id] : []))
    return ids.length === 0 ? undefined : await openBaseRent(ids)
  })()
  // Dieselben Flächen wie die Rechnung dieses Zeitraums, auch die geschätzten für Zimmer mit 0 m² (#1627).
  const tenancies = stock?.tenancies ?? await readTenancies(db)
  const allUnits = stock?.units ?? await readUnits(db)
  const letterUnits = stock && !allUnits.some((u) => u.parentUnitId && !(u.areaM2 > 0)) ? letterUnitsOf(stock) : unitsAsBilled(allUnits, tenancies, s.period)
  return lettersFor(db, s, { settings: storedSettings, property, tenancies, units: letterUnits, costItems: stock?.costItems ?? await readCostItems(db), deposits: await readDepositEntries(db), doc, asOf: day, ...(open ? { openBaseRent: () => open } : {}) }, conflicts)
}
// #651: die Wohnungen in der Sicht der Rechnung einmal je Bestand und eingefroren, damit `lettersOf` seinen Index über die
// Objekte der Übersicht hinweg wiederverwendet (shared/letter.ts).
const letterUnitsOf = (stock: Stock) => onStock(stock, 'letterUnits', () => Object.freeze(roomView(stock.units).units))

// Das Anschreiben einer abgeschlossenen Abrechnung ist das eingefrorene. Wurde sie vor #415
// abgeschlossen, hat sie keines, und es entsteht auch keines (Durchsicht S1): Was zugestellt wurde,
// ändert eine Programmänderung nicht rückwirkend. Die Seite druckt sie dann im bisherigen Aufbau.
// D3: die Übersicht liest verkürzte Zeilen; die geltende Rechnung kommt aus dem Archiv, geprüft am vollen Stand.
function withOverviewInvoices<T extends { statements: readonly { tenancyId: string; invoice?: { number: string; eInvoiceFile: string | null } }[] }>(stand: T, opened: object | null, archive: ReadonlyMap<string, ArchivedInvoice>): T {
  if (archive.size === 0) return stand
  const full: unknown = Reflect.get(opened ?? {}, 'statements')
  const { invoices } = archivedInvoiceMaps(full, archive)
  return { ...stand, statements: stand.statements.map((st) => {
    if (!invoices.has(st.tenancyId)) return st
    const { invoice: _old, ...rest } = st
    const now = invoices.get(st.tenancyId)
    return now ? { ...rest, invoice: { number: now.number, eInvoiceFile: now.eInvoiceFile } } : rest
  }) }
}

// #1021: der Satz zum Vorbehalt in jedem Anschreiben des Abschlusses; ohne Vorbehalt dieselben Anschreiben.
function withReservation(letters: Record<string, StatementLetter>, categories: readonly string[]): Record<string, StatementLetter> {
  if (categories.length === 0) return letters
  const reservation = reservationParagraph(categories)
  return Object.fromEntries(Object.entries(letters).map(([id, l]) => [id, { ...l, reservation }]))
}

const lettersBody = (req: Request) => {
  const body = bodyObject(req)
  const texts = parseLetterTexts(body.texts ?? {})
  if ('error' in texts) throw new RouteProblem(400, texts.error)
  // #947: Vorgaben der Anpassung, nur wenn der Rumpf sie nennt; geprüft wird vor jedem Schreiben.
  const rules = body.adjustRules === undefined ? undefined : parseAdjustRules(body.adjustRules)
  if (rules && 'error' in rules) throw new RouteProblem(400, rules.error)
  // #1038: Termine der Vorlage, ebenso nur wenn genannt
  const dates = body.letterDates === undefined ? undefined : parseLetterDates(body.letterDates)
  if (dates && 'error' in dates) throw new RouteProblem(400, dates.error)
  return { body, texts: texts.texts, adjustRules: rules?.rules, letterDates: dates?.dates }
}

app.get('/api/letter-texts', async (req, res) => {
  const result: LetterTemplates = await readData(async (db) => {
    const wanted: unknown = req.query.property
    const property = typeof wanted === 'string' && wanted !== '' ? await propertyOf(db, req) : null
    return {
      defaults: DEFAULT_LETTER_TEXTS,
      installation: await readInstallationLetterTexts(db),
      property: property === null ? null : await readPropertyLetterTexts(db, property),
      adjustDefault: storedSettings.printAdjustSuggestion === false ? 'none' : 'suggestion',
      // Teil 2: „Anschreiben mitdrucken“ der Installation (ohne Angabe ja) und am Objekt (`null`: wie die Vorgabe).
      printLetter: storedSettings.printLetter ?? true,
      propertyPrintLetter: property === null ? null : (await listProperties(db)).find((p) => p.id === property)?.printLetter ?? null,
      // #947: Vorgaben der Anpassung je Ebene und was für die gefragte gilt
      adjustRules: await (async () => {
        const installation = await readInstallationAdjustRules(db)
        const own = property === null ? null : await readPropertyAdjustRules(db, property)
        return { installation, property: own, effective: effectiveAdjustRules(installation, own) }
      })(),
      // #1038: Termine je Ebene und was für die gefragte gilt
      letterDates: await (async () => {
        const installation = await readInstallationLetterDates(db)
        const own = property === null ? null : await readPropertyLetterDates(db, property)
        return { installation, property: own, effective: effectiveLetterDates(installation, own) }
      })(),
    }
  })
  res.json(result)
})

// Die Vorlage der Installation, dazu die Vorgabe für die Anpassung der Vorauszahlung (früher der
// Schalter „Neue Vorauszahlung vorschlagen“, `printAdjustSuggestion`). Erst wird alles geprüft.
app.put('/api/letter-texts', async (req, res) => {
  const { body, texts, adjustRules, letterDates } = lettersBody(req)
  const adjust: unknown = body.adjustDefault
  if (adjust !== undefined && adjust !== 'none' && adjust !== 'suggestion') return res.status(400).json({ error: 'Die Vorgabe für die Anpassung der Vorauszahlung ist „keine“ oder „Vorschlag“.' })
  // Teil 2: „Anschreiben mitdrucken“ als Vorgabe der Installation; hier gibt es kein „wie die Vorgabe“.
  const printLetter: unknown = body.printLetter
  if (printLetter !== undefined && typeof printLetter !== 'boolean') return res.status(400).json({ error: '„Anschreiben mitdrucken“ ist ja oder nein.' })
  // Texte und Vorgabe in einer Transaktion: Scheitert eines, bleibt beides beim Alten (Durchsicht K7).
  const changesSettings = adjust !== undefined || printLetter !== undefined
  // Die Einstellungen auf dem Stand der Datenbank in derselben Transaktion (Nachprüfung zu #692, wie PUT /api/settings).
  await writeData((db) => db.transaction(async (tx) => {
    await saveInstallationLetterTexts(tx, texts)
    if (adjustRules) await saveInstallationAdjustRules(tx, adjustRules)
    if (letterDates) await saveInstallationLetterDates(tx, letterDates)
    if (!changesSettings) return
    const next = {
      ...await readSettings(tx),
      ...(adjust === undefined ? {} : { printAdjustSuggestion: adjust === 'suggestion' }),
      ...(printLetter === undefined ? {} : { printLetter }),
    }
    await writeSettingsIn(tx, next)
  }))
  if (changesSettings) await refreshSettings()
  res.json({ ok: true })
})

app.put('/api/properties/:id/letter-texts', async (req, res) => {
  const { body, texts, adjustRules, letterDates } = lettersBody(req)
  // Teil 2: „Anschreiben mitdrucken“ am Objekt, `null` heißt „wie die Vorgabe“; mit den Texten in einer Transaktion.
  const printLetter = Object.hasOwn(body, 'printLetter') ? nullableBoolean(body.printLetter, '„Anschreiben mitdrucken“') : undefined
  await writeData((db) => db.transaction(async (tx) => {
    if (!(await listProperties(tx)).some((p) => p.id === req.params.id)) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    await savePropertyLetterTexts(tx, req.params.id, texts)
    if (printLetter !== undefined) await savePropertyPrintLetter(tx, req.params.id, printLetter)
    if (adjustRules) await savePropertyAdjustRules(tx, req.params.id, adjustRules)
    if (letterDates) await savePropertyLetterDates(tx, req.params.id, letterDates)
  }))
  res.json({ ok: true })
})

// ---------- Texte des Schreibens zur Mieterhöhung (#793) ----------
// Die Vorlagen der freien Texte (Betreff, Anrede, Einleitung, Schluss, Gruß) für alle Objekte und je Objekt; die Texte
// eines einzelnen Schreibens kommen mit dem Entwurf und frieren mit ihm ein (`basis.texts`).
const rentTextsBody = (req: Request) => {
  const texts = parseRentLetterTexts(bodyObject(req).texts ?? {})
  if ('error' in texts) throw new RouteProblem(400, texts.error)
  return texts.texts
}
// Je Art eigene Vorlagen (Durchsicht S1): `comparison` (§ 558 BGB) oder `index` (§ 557b BGB) im Pfad.
const rentTextsKind = (req: Request): RentIncreaseKind => {
  const kind = req.params.kind
  if (kind === 'comparison' || kind === 'index') return kind
  throw new RouteProblem(404, 'Diese Art der Mieterhöhung gibt es nicht.')
}
app.get('/api/rent-letter-texts/:kind', async (req, res) => {
  const kind = rentTextsKind(req)
  const result: RentLetterTemplates = await readData(async (db) => {
    const wanted: unknown = req.query.property
    const property = typeof wanted === 'string' && wanted !== '' ? await propertyOf(db, req) : null
    return {
      defaults: DEFAULT_RENT_LETTER_TEXTS,
      installation: await readInstallationRentLetterTexts(db, kind),
      property: property === null ? null : await readPropertyRentLetterTexts(db, property, kind),
    }
  })
  res.json(result)
})
app.put('/api/rent-letter-texts/:kind', async (req, res) => {
  const kind = rentTextsKind(req)
  const texts = rentTextsBody(req)
  await writeData((db) => db.transaction(async (tx) => saveInstallationRentLetterTexts(tx, kind, texts)))
  res.json({ ok: true })
})
app.put('/api/properties/:id/rent-letter-texts/:kind', async (req, res) => {
  const kind = rentTextsKind(req)
  const texts = rentTextsBody(req)
  await writeData((db) => db.transaction(async (tx) => {
    if (!(await listProperties(tx)).some((p) => p.id === req.params.id)) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    await savePropertyRentLetterTexts(tx, req.params.id, kind, texts)
  }))
  res.json({ ok: true })
})

// ---------- Texte der Zahlungserinnerungen und des Schreibens zur Forderung (#1225) ----------
const demandKind = (req: Request): DemandLetterKind => {
  const kind = req.params.kind
  if (isDemandLetterKind(kind)) return kind
  throw new RouteProblem(404, 'Diese Art von Schreiben gibt es nicht.')
}
const demandTextsBody = (req: Request, kind: DemandLetterKind) => {
  const texts = parseDemandLetterTexts(kind, bodyObject(req).texts ?? {})
  if ('error' in texts) throw new RouteProblem(400, texts.error)
  return texts.texts
}
app.get('/api/demand-letter-texts/:kind', async (req, res) => {
  const kind = demandKind(req)
  const result: DemandLetterTemplates = await readData(async (db) => {
    const wanted: unknown = req.query.property
    const property = typeof wanted === 'string' && wanted !== '' ? await propertyOf(db, req) : null
    return {
      defaults: DEMAND_LETTER_SETS[kind].defaults,
      installation: await readInstallationDemandLetterTexts(db, kind),
      property: property === null ? null : await readPropertyDemandLetterTexts(db, property, kind),
    }
  })
  res.json(result)
})
app.put('/api/demand-letter-texts/:kind', async (req, res) => {
  const kind = demandKind(req)
  const texts = demandTextsBody(req, kind)
  await writeData((db) => db.transaction(async (tx) => saveInstallationDemandLetterTexts(tx, kind, texts)))
  res.json({ ok: true })
})
app.put('/api/properties/:id/demand-letter-texts/:kind', async (req, res) => {
  const kind = demandKind(req)
  const texts = demandTextsBody(req, kind)
  await writeData((db) => db.transaction(async (tx) => {
    if (!(await listProperties(tx)).some((p) => p.id === req.params.id)) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    await savePropertyDemandLetterTexts(tx, req.params.id, kind, texts)
  }))
  res.json({ ok: true })
})

// ---------- Logo und Briefpapier (#415, Teil 2b) ----------
// Die Gestaltung des Drucks: Vorgabe der Installation, je Objekt eine eigene. Die Dateien liegen in `briefpapier/` im
// Datenordner unter Namen, die der Server vergibt (letterDesign.ts); ausgeliefert wird nur, was eine Gestaltung nennt.
app.get('/api/letter-design', async (req, res) => {
  const result: LetterDesigns = await readData(async (db) => {
    const wanted: unknown = req.query.property
    const property = typeof wanted === 'string' && wanted !== '' ? await propertyOf(db, req) : null
    const own = property === null ? null : await readPropertyDesign(db, property)
    // Gemeldet wird nur, was in der geltenden Gestaltung fehlt (Durchsicht zu #1075): Mit eigener Gestaltung des Objekts
    // gilt die Vorgabe dort nicht, und eine Warnung zu ihren Dateien stimmte nicht.
    const ofInstallation = new Set<string>()
    const ofProperty = new Set<string>()
    const installation = presentDesign(DATA_DIR, await readInstallationDesign(db), ofInstallation)
    const missing = own === null ? ofInstallation : ofProperty
    return {
      installation,
      property: own === null ? null : presentDesign(DATA_DIR, own, ofProperty),
      ...(missing.size > 0 ? { missing: [...missing] } : {}),
    }
  })
  res.json(result)
})

app.get('/api/letter-design/files/:name', async (req, res) => {
  const full = designFilePath(DATA_DIR, req.params.name, await readData((db) => referencedDesignFiles(db)))
  const type = full ? designFileType(path.basename(full)) : null
  // Gelesen wird vor dem Antworten; verschwindet die Datei dazwischen, ist das ein 404 und kein Serverfehler (Durchsicht K4).
  let data: Buffer | null = null
  try {
    data = full && type ? fs.readFileSync(full) : null
  } catch {
    data = null
  }
  if (!data || !type) return res.status(404).json({ error: 'Diese Datei gibt es nicht (mehr).' })
  res.set({
    'Content-Type': MIME_TYPES[type],
    'X-Content-Type-Options': 'nosniff',
    // Gespeichert sind nur PNG, JPG und PDF (kein SVG); die Sperre für Skripte gilt trotzdem, falls jemand die Datei öffnet.
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    // Der Name ändert sich mit jeder neuen Datei.
    'Cache-Control': 'private, max-age=31536000, immutable',
  })
  res.send(data)
})

const designUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LETTER_DESIGN_LIMITS.paper, files: 3 } })
const designFields = designUpload.fields([{ name: 'logo', maxCount: 1 }, { name: 'paper', maxCount: 1 }, { name: 'paperNextFile', maxCount: 1 }])

// Schreibt die neuen Dateien, dann die Zeile in einer Transaktion; danach geht weg, was niemand mehr nennt. Scheitert
// die Transaktion, gehen die eben geschriebenen Dateien wieder weg.
async function saveLetterDesign(req: Request, propertyId: string | null): Promise<void> {
  const body = bodyObject(req)
  const request = parseDesignRequest(body.design, propertyId !== null)
  const files = filesOf(req)
  const prepared = prepareDesignFiles(request, { logo: files.logo?.[0], paper: files.paper?.[0], paperNextFile: files.paperNextFile?.[0] }, newId)
  await writeData(async (db) => {
    const written = prepared.map((p) => p.file.file)
    const candidates: string[] = [...written]
    writeDesignFiles(DATA_DIR, prepared)
    try {
      await db.transaction(async (tx) => {
        if (propertyId !== null && !(await listProperties(tx)).some((p) => p.id === propertyId)) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
        const installation = await readInstallationDesign(tx)
        const current = propertyId === null ? installation : await readPropertyDesign(tx, propertyId)
        if (current) candidates.push(...letterDesignFiles(current))
        if (propertyId !== null && request.own === false) return savePropertyDesign(tx, propertyId, null)
        const next = nextDesign(current ?? installation, request, prepared)
        if (propertyId === null) await saveInstallationDesign(tx, next)
        else await savePropertyDesign(tx, propertyId, next)
      })
    } catch (err) {
      await removeUnreferenced(DATA_DIR, written, new Set(), false)
      throw err
    }
    await removeUnreferenced(DATA_DIR, candidates, await referencedDesignFiles(db))
  })
}

app.put('/api/letter-design', designFields, inRequest, async (req, res) => {
  await saveLetterDesign(req, null)
  res.json({ ok: true })
})
app.put('/api/properties/:id/letter-design', designFields, inRequest, async (req, res) => {
  await saveLetterDesign(req, String(req.params.id))
  res.json({ ok: true })
})

// Die einmalige Anpassung je Mieter beim Drucken (#415). Sie gilt für diese Abrechnung und wird
// gespeichert, solange sie offen ist: Druckt der Vermieter, ändert dann den Text und schließt ab,
// fröre sonst ein anderer Text ein als der, der beim Mieter liegt. Mit dem Abschluss friert der
// gedruckte Text ein; danach ist hier nichts mehr zu ändern (409).
async function letterTarget(db: Database, req: Request): Promise<{ doc: string, closed: boolean, tenancyIds: string[], periodTo: string }> {
  const plantId: unknown = req.params.plant
  const unitProperty = new Map((await readUnits(db)).map((u) => [u.id, u.propertyId]))
  const tenancies = await readTenancies(db)
  const tenanciesOf = (propertyId: string) => tenancies.filter((t) => unitProperty.get(t.unitId) === propertyId).map((t) => t.id)
  if (typeof plantId === 'string') {
    const target = await heatingTargetOf(db, req)
    const closed = !!(await findClosedHeatingSettlement(db, target.plant.id, target.period.key))
    return { doc: letterDoc(target.period.key, { plantId: target.plant.id }), closed, tenancyIds: tenanciesOf(target.plant.propertyId), periodTo: target.period.to }
  }
  const propertyId = await propertyOf(db, req)
  const period = await periodOf(db, req, propertyId)
  const closed = !!(await findClosedSettlement(db, propertyId, period.key))
  return { doc: letterDoc(period.key, { propertyId }), closed, tenancyIds: tenanciesOf(propertyId), periodTo: period.to }
}

// #712: Deckt die zweite Vorauszahlung dieses Mietverhältnisses laut der Heizanlage seiner Wohnung auch Wasser/Abwasser?
// Nur für den Wortlaut einer Meldung beim Speichern; die Abrechnung entscheidet selbst (`coversWater` in calc.ts).
async function secondPrepaymentCoversWaterOf(db: Database, tenancyId: string): Promise<boolean> {
  const tenancy = (await readTenancies(db)).find((t) => t.id === tenancyId)
  const unit = tenancy === undefined ? undefined : (await readUnits(db)).find((u) => u.id === tenancy.unitId)
  if (unit === undefined) return false
  const serving = (await readHeatingPlants(db)).filter((p) => p.propertyId === unit.propertyId && servesUnit(p, unit))
  const plant = serving.find((p) => p.endsOn === null) ?? serving[0]
  // Mit eigener Heizperiode wirkt eine stehengebliebene Angabe nicht.
  return plant !== undefined && plant.secondPrepaymentCoversWater === true && plant.periodStartMonth === null
}

const tenancyLettersRoute = async (req: Request, res: Response) => {
  res.json(await readData(async (db) => {
    const t = await letterTarget(db, req)
    return readTenancyLetters(db, t.doc, t.tenancyIds)
  }))
}
const saveTenancyLetterRoute = async (req: Request, res: Response) => {
  const { body, texts } = lettersBody(req)
  // #1013: die Aufrechnung, nur ja oder nein und nur im Anschreiben des Objekts
  const offset: unknown = body.offset
  if (offset !== undefined && typeof offset !== 'boolean') return res.status(400).json({ error: 'Die Wahl der Aufrechnung ist ja oder nein.' })
  if (offset === true && req.params.plant !== undefined) return res.status(400).json({ error: 'Eine Aufrechnung mit dem Guthaben gibt es nur im Anschreiben zur Abrechnung des Objekts, nicht in der getrennten Heizkostenabrechnung.' })
  // Durchsicht S4a: Gewählt wird nur mit der Bestätigung zu Bürgergeld und Sozialhilfe (§ 394 BGB); sie steht mit der Wahl.
  if (offset === true && body.offsetBenefitsConfirmed !== true) return res.status(400).json({ error: `${OFFSET_BENEFITS_CONFIRMATION} ${OFFSET_BENEFITS_EXCLUDED}` })
  const adjustment = parseLetterAdjustment(body.adjustment)
  if (adjustment !== null && 'error' in adjustment) {
    // #712: Die Meldung nennt den zweiten Teil so, wie die Heizanlage der Wohnung ihn führt.
    const coversWater = await readData((db) => secondPrepaymentCoversWaterOf(db, String(req.params.tenancyId ?? '')))
    const named = coversWater ? parseLetterAdjustment(body.adjustment, true) : adjustment
    return res.status(400).json({ error: named !== null && 'error' in named ? named.error : adjustment.error })
  }
  await writeData(async (db) => {
    const t = await letterTarget(db, req)
    const tenancyId = String(req.params.tenancyId ?? '')
    if (!t.tenancyIds.includes(tenancyId)) throw new RouteProblem(404, 'Dieses Mietverhältnis gehört nicht zu diesem Objekt oder gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (t.closed) throw new RouteProblem(409, 'Die Abrechnung ist abgeschlossen; ihr Anschreiben ist eingefroren. Öffnen Sie sie wieder, um es zu ändern.')
    // Durchsicht zu PR #435, M1: Der Monat der Anpassung liegt nach dem abgerechneten Zeitraum (#317).
    const from = adjustment !== null && 'mode' in adjustment ? adjustment.from ?? null : null
    const problem = from === null ? null : stepMonthProblem(from, t.periodTo)
    if (problem) throw new RouteProblem(400, problem)
    await saveTenancyLetter(db, tenancyId, t.doc, texts, Object.hasOwn(body, 'adjustment') ? adjustment : undefined, typeof offset === 'boolean' ? offset : undefined, today())
  })
  res.json({ ok: true })
}
app.get('/api/settlement/:period/letters', tenancyLettersRoute)
app.put('/api/settlement/:period/letters/:tenancyId', saveTenancyLetterRoute)
app.get('/api/heating-settlement/:plant/:period/letters', tenancyLettersRoute)
app.put('/api/heating-settlement/:plant/:period/letters/:tenancyId', saveTenancyLetterRoute)

// ---------- Anpassung in die Staffel übernehmen (#317) ----------

function frozenErrors(stand: object): string[] {
  const notices: unknown = Reflect.get(stand, 'notices')
  return Array.isArray(notices) ? blockingErrors(notices.filter((n): n is Notice => n !== null && typeof n === 'object' && typeof Reflect.get(n, 'level') === 'string')).map((n) => n.title) : []
}

// Die geänderten Monate aus dem Rumpf, geprüft: JJJJ-MM und nach dem abgerechneten Zeitraum.
function stepMonthsOf(req: Request, periodTo: string): Record<string, string> {
  const raw: unknown = bodyObject(req).months ?? {}
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new RouteProblem(400, 'Die Monate der Übernahme sind keine gültige Angabe.')
  const out: Record<string, string> = {}
  for (const [id, month] of Object.entries(raw)) {
    const problem = stepMonthProblem(month, periodTo)
    if (problem) throw new RouteProblem(400, problem)
    if (typeof month === 'string') out[id] = month
  }
  return out
}

// Ob im Monat eine Heizanlage des Objekts getrennt abrechnet (`heatingSeparateAtFor`, dort die Regel).
async function heatingSeparateAtOf(db: Executor, property: string): Promise<NonNullable<StepInput['heatingSeparateAt']>> {
  return heatingSeparateAtFor({
    rules: rulesOf((await listProperties(db)).find((p) => p.id === property)),
    plants: (await readHeatingPlants(db)).filter((p) => p.propertyId === property),
    units: await readUnits(db),
    tenancies: await readTenancies(db),
  })
}

// `doc`: der Schlüssel der Anpassungen je Mieter dieser Abrechnung (#762, Punkt 3).
async function stepInputOf(db: Database, req: Request): Promise<StepInput & { doc: string }> {
  const plantId: unknown = req.params.plant
  let closed: { closedAt: string, sentAt: string | null, dispatches?: SettlementDispatch[], settlement: unknown } | null
  let periodTo: string
  let nextPeriodTo: string
  let scope: StepInput['scope']
  let heatingSeparateAt: StepInput['heatingSeparateAt']
  let doc: string
  let history: { sentAt: string | null, dispatches?: SettlementDispatch[], settlement: unknown }[]
  if (typeof plantId === 'string') {
    const target = await heatingTargetOf(db, req)
    closed = (await findClosedHeatingSettlement(db, target.plant.id, target.period.key)) ?? null
    history = await heatingSettlementHistory(db, target.plant.id, target.period.key)
    periodTo = target.period.to
    nextPeriodTo = await nextPeriodToOf(db, target)
    scope = 'heating'
    doc = letterDoc(target.period.key, { plantId: target.plant.id })
  } else {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    closed = (await findClosedSettlement(db, property, period.key)) ?? null
    history = await settlementHistory(db, property, period.key)
    periodTo = period.to
    scope = 'all'
    doc = letterDoc(period.key, { propertyId: property })
    // Integrationsdurchsicht 0.13.0 (#435): ob die Heizung im Monat der neuen Stufe noch getrennt abgerechnet wird.
    nextPeriodTo = nextPeriod(rulesOf((await listProperties(db)).find((p) => p.id === property)), period).to
    heatingSeparateAt = await heatingSeparateAtOf(db, property)
  }
  if (!closed) throw new RouteProblem(409, 'Die Abrechnung ist nicht abgeschlossen. Übernommen wird die Anpassung, die das abgeschlossene Anschreiben ankündigt.')
  // #762, M3: was frühere, versendete Abschlüsse dieses Zeitraums angekündigt haben (Historie, gelesen über `openFrozen` in
  // `frozenStepLetters`)
  const announced: Record<string, AnnouncedBefore[]> = {}
  for (const h of history) {
    for (const l of frozenStepLetters(h.settlement)) {
      const sentAt = tenantSentAt(h, l.tenancyId)
      if (l.from === null || sentAt === null) continue
      ;(announced[l.tenancyId] ??= []).push({ from: l.from, cents: l.cents, heatingCents: l.heatingCents ?? null, sentAt })
    }
  }
  const stepClosed = closed
  const stand = openFrozen(closed.settlement) ?? {}
  const allTenancies = await readTenancies(db)
  return {
    scope,
    // Integrationsdurchsicht 0.13.0 (#435): Endet in P eine getrennt abgerechnete Heizperiode, ist der Vorschlag ohne ihre
    // Heizung, auch wenn ein vorher eingefrorener Stand `suggestionWithoutHeating: false` trägt (Weg d endete nach P).
    separate: scope === 'all' && frozenWithoutHeating(closed.settlement),
    heatingSeparateAt,
    periodTo,
    nextPeriodTo,
    closedAt: closed.closedAt,
    sentAt: closed.sentAt,
    ...(closed.dispatches ? { sentAtOf: (tenancyId: string) => tenantSentAt(stepClosed, tenancyId) } : {}),
    today: today(),
    errors: frozenErrors(stand),
    letters: frozenStepLetters(stand),
    tenancies: allTenancies,
    months: stepMonthsOf(req, periodTo),
    vatAt: await vatAtOf(db, allTenancies),
    announced,
    doc,
  }
}

// Die Behandlung der Umsatzsteuer je Mietverhältnis und Monat, wie der Schnappschuss sie auflöst (Art der Einheit am Ersten,
// Status des Objekts mit eigenem Status, sonst der Einstellungen; `conversionContext`). Für die Übernahme in die Staffel
// (Geldprüfung S1-6a, K1): dieselbe Regel wie der Vorschlag der Abrechnung (`chargedBasis`). Ohne Steuerstaffel `null`.
async function vatAtOf(db: Database, tenancies: readonly Tenancy[]): Promise<StepInput['vatAt']> {
  if (!tenancies.some((t) => (t.vat?.length ?? 0) > 0)) return () => null
  const units = await readUnits(db)
  const properties = await readProperties(db)
  const settingsSteps = await readLandlordVatStatus(db)
  const contexts = new Map(tenancies.filter((t) => (t.vat?.length ?? 0) > 0).map((t) => {
    const unit = units.find((u) => u.id === t.unitId)
    const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
    const property = unit === undefined ? undefined : properties.find((p) => p.id === unit.propertyId)
    return [t.id, conversionContext(t, unit, parent, property?.ownVatEntity === true ? property.vatStatus : settingsSteps)] as const
  }))
  return (tenancyId, month) => contexts.get(tenancyId)?.treatmentAt(month) ?? null
}

// Der Plan: je Mieter Staffel, Monat, Stand und was vorher zu fragen ist, mit Marke.
const stepPlanRoute = async (req: Request, res: Response) => {
  const plan = planPrepaymentSteps(await readData((db) => stepInputOf(db, req)))
  res.json({ ...plan, token: stepToken(plan) } satisfies PrepaymentStepPlan)
}
// Übernehmen: nur mit der Marke des Plans, den der Vermieter gesehen hat (Rückfragen zu Fehlern, vorhandenen Stufen und
// zum Monat stehen darin); sonst 409 mit dem neuen Plan. Alle gewählten Mieter in einer Transaktion.
const stepSaveRoute = async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const chosen: unknown = body.tenancyIds
  if (!Array.isArray(chosen) || !chosen.every((x) => typeof x === 'string')) return res.status(400).json({ error: 'Bitte wählen Sie die Mieter, deren Anpassung übernommen wird.' })
  // Gelesen wird in derselben Schreibschlange wie geschrieben; dazwischen ändert niemand den Bestand.
  const result = await writeData(async (db) => {
    const input = await stepInputOf(db, req)
    const plan = planPrepaymentSteps(input)
    const token = stepToken(plan)
    if (body.token !== token) return { stale: { ...plan, token } }
    const writes = stepWrites(plan, input.tenancies, chosen)
    const all = await readStoredTenancies(db)
    // Je Mietverhältnis ein Schreibvorgang (#704): Zwei Staffeln desselben Mietverhältnisses nacheinander schrieben die
    // zweite gegen den Stand von vorher, und die erste ginge dabei verloren.
    const patches = new Map<string, Partial<Record<PrepaymentStepSchedule, PrepaymentEntry[]>>>()
    for (const w of writes) patches.set(w.tenancyId, { ...(patches.get(w.tenancyId) ?? {}), [w.schedule]: w.entries })
    await db.transaction(async (tx) => {
      for (const [tenancyId, patch] of patches) {
        const current = all.find((t) => t.id === tenancyId)
        if (current) await patchTenancyIn(tx, current, patch)
        // #762: festhalten, was übernommen wurde (Monat und Betrag, getrennt von der Wahl des Nutzers); das Anschreiben nennt den
        // Monat nach dem Wiederöffnen, solange es genau das ankündigt und die Staffel die Stufe trägt (`lettersOf`).
        const it = plan.items.find((x) => x.tenancyId === tenancyId)
        if (it) await saveTakenStep(tx, tenancyId, input.doc, { from: it.from, cents: it.cents + (it.heating?.cents ?? 0), heatingCents: it.heating?.cents ?? null })
      }
    })
    return { written: [...patches.keys()] }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Übernahme noch einmal.', plan: result.stale })
  res.json({ ok: true, written: result.written })
}
// Mieterhöhung (#191, PR 2): rechnen, nur lesend. Die Eingaben stehen im Rumpf; gerechnet wird über den gemerkten Bestand
// (readStock) mit dem Tag des Servers. Geschrieben wird nichts, deshalb kein Satz im Verlauf (readData, nicht writeData).
// PR 3: Die Antwort trägt die Marke (`planToken`), die das Anlegen eines Entwurfs mitschickt.
async function rentIncreaseContextOf(db: Executor, tenancyId: string): Promise<{ tenancy: Tenancy; unit: Unit; parent?: Unit; property: Property | null } | null> {
  const stock = await readStock(db)
  // Die Listen des Bestands mit vollem Typ (`Stock` schneidet sie mit denen des Schnappschusses).
  const tenancies: readonly Tenancy[] = stock.tenancies
  const units: readonly Unit[] = stock.units
  const properties: readonly Property[] = stock.properties
  const tenancy = tenancies.find((t) => t.id === tenancyId)
  const unit = tenancy ? units.find((u) => u.id === tenancy.unitId) : undefined
  if (!tenancy || !unit) return null
  // #316: Ein Zimmer hat die Art seiner Wohnung (`kindAt`).
  const parent = unit.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
  return { tenancy, unit, ...(parent ? { parent } : {}), property: properties.find((p) => p.id === unit.propertyId) ?? null }
}
const NO_TENANCY = 'Dieses Mietverhältnis gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const NO_RENT_INCREASE = 'Diese Mieterhöhung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
const STALE_RENT_INCREASE = 'Der Stand hat sich geändert. Bitte prüfen Sie die Mieterhöhung noch einmal.'
// Schreiben zur Freigabe der Kaution (#899) als versendet vermerken: nur bei verpfändetem Sparbuch oder Bürgschaft und ab
// dem Mietende. Der Brief selbst ist fester Text der Oberfläche (client/src/depositRelease.ts) und wird nicht
// eingefroren; der Vermerk legt wie bei der Mieterhöhung einen Eintrag „von Mietfuchs“ beim Mietverhältnis an (Art
// `schreiben`, Ziel `#kaution`: „Öffnen“ zeigt das Fenster der Kaution). Jeder Vermerk ist eine neue Fassung.
app.post('/api/tenancies/:id/deposit-release', async (req: Request, res: Response) => {
  const doc = await writeData(async (db) => {
    const ctx = await rentIncreaseContextOf(db, String(req.params.id))
    if (!ctx) throw new RouteProblem(404, NO_TENANCY)
    const day = today()
    const form = depositReleaseForm(ctx.tenancy, day)
    if (form === null) {
      const kind = ctx.tenancy.depositForm === 'pledged' || ctx.tenancy.depositForm === 'guarantee'
      throw new RouteProblem(409, kind
        ? 'Ein Schreiben zur Freigabe gibt es erst ab dem Ende des Mietverhältnisses.'
        : 'Ein Schreiben zur Freigabe gibt es nur bei verpfändetem Sparbuch oder Bürgschaft. Eine Kaution in Geld rechnen Sie mit der Aufstellung zum Auszug ab.')
    }
    const at = new Date().toISOString()
    return db.transaction(async (tx) => fileGenerated(tx, {
      kind: 'schreiben', refId: newId(), at, tenancyId: ctx.tenancy.id, date: day, title: depositReleaseTitle(form, ctx.tenancy), target: 'kaution',
    }))
  })
  res.status(201).json(doc)
})
app.post('/api/tenancies/:id/rent-increase/plan', async (req: Request, res: Response) => {
  const request = rentIncreaseRequestOf(bodyObject(req))
  if ('error' in request) return res.status(400).json({ error: request.error })
  const plan = await readData(async (db) => {
    const ctx = await rentIncreaseContextOf(db, String(req.params.id))
    if (!ctx) return null
    const plan = planRentIncrease({ today: today(), ...ctx, request })
    return { ...plan, token: planToken(plan, await readRentIncreases(db, ctx.tenancy.id)) } satisfies RentIncreasePlanView
  })
  if (!plan) return res.status(404).json({ error: NO_TENANCY })
  res.json(plan)
})

// Übersicht der Mieterhöhungen (#1067, rentIncreaseOverview.ts): je laufendem Mietverhältnis der Plan zum frühesten Zugang,
// mit derselben Rechnung wie das Fenster. `scope` dieses Objekt oder alle nicht archivierten, `comparison` eine
// Vergleichsmiete je m² in Cent für die Übersicht (freiwillig). Nur lesend; die Zeilen je Objekt gemerkt (propertyMemo.ts).
app.get('/api/rent-increase-overview', async (req, res) => {
  const scope: unknown = req.query.scope ?? 'property'
  if (scope !== 'property' && scope !== 'all') return res.status(400).json({ error: 'Der Umfang ist „property“ oder „all“ (Angabe scope).' })
  const rawComparison: unknown = req.query.comparison
  let comparison: number | null = null
  if (rawComparison !== undefined && rawComparison !== '') {
    comparison = typeof rawComparison === 'string' && /^\d{1,9}$/.test(rawComparison) ? Number(rawComparison) : NaN
    if (!Number.isSafeInteger(comparison) || comparison <= 0 || comparison > AMOUNT_MAX_CENTS) return res.status(400).json({ error: 'Die Vergleichsmiete je m² ist ein Betrag in Cent über 0 (Angabe comparison).' })
  }
  const overview = await readData(async (db) => {
    const stock = await readStock(db)
    const day = today()
    const properties: readonly Property[] = stock.properties
    let targets: readonly Property[]
    if (scope === 'property') {
      const id = await propertyOf(db, req)
      const property = properties.find((p) => p.id === id)
      if (!property) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
      targets = [property]
    } else {
      targets = properties.filter((p) => !isArchived(p))
    }
    const parts = targets.map((p) => rentIncreaseOverviewOfStock(stock, p.id, day, comparison))
    const rows = parts.flatMap((x) => x.rows)
    const increases = await readRentIncreasesOf(db, (stock.tenancies as readonly Tenancy[]).map((t) => t.id))
    const { rounds, roundOf } = await readRentIncreaseRounds(db)
    const members = roundMembers(rounds, roundOf, increases)
    return {
      today: day, comparisonCentsPerM2: comparison, rows: withIncreases(rows, increases),
      notResidential: parts.reduce((a, x) => a + x.notResidential, 0),
      // Aus älteren und einzelnen Schreiben lässt sich die erste Runde bilden; ein Schreiben allein ist keine
      ...(members ? { rounds: members } : increases.length >= 2 ? { canFormRound: true as const } : {}),
    } satisfies RentIncreaseOverview
  })
  res.json(overview)
})

// Runden der Mieterhöhung (#1154, db/rentIncreaseRounds.ts) über alle Objekte, ohne `?property=`: Eine Runde fasst Schreiben
// mehrerer Objekte zusammen. Sie entsteht mit der Gruppe; hier Ansicht, Name und Zuordnung. Kein Schreiben ändert sich dabei.
app.get('/api/rent-increase-rounds', async (_req, res) => {
  res.json(await readData(async (db) => {
    const stock = await readStock(db)
    const increases = await readRentIncreasesOf(db, (stock.tenancies as readonly Tenancy[]).map((t) => t.id))
    const { rounds, roundOf } = await readRentIncreaseRounds(db)
    return { today: today(), rounds, letters: roundLetters(stock as { properties: readonly Property[]; units: readonly Unit[]; tenancies: readonly Tenancy[] }, increases, roundOf) } satisfies RentIncreaseRounds
  }))
})
app.post('/api/rent-increase-rounds', async (req, res) => {
  res.status(201).json(await writeData((db) => db.transaction((tx) => createRound(tx, today(), bodyObject(req)))))
})
app.put('/api/rent-increase-rounds/:id', async (req, res) => {
  res.json(await writeData((db) => db.transaction((tx) => renameRound(tx, String(req.params.id), bodyObject(req)))))
})
app.post('/api/rent-increase-rounds/:id/letters', async (req, res) => {
  res.json(await writeData((db) => db.transaction((tx) => changeRoundLetters(tx, String(req.params.id), bodyObject(req)))))
})
app.delete('/api/rent-increase-rounds/:id', async (req, res) => {
  res.json(await writeData((db) => db.transaction((tx) => dissolveRound(tx, String(req.params.id)))))
})

// Vergleichswohnungen aus dem eigenen Bestand (#793): die übrigen vermieteten Wohnungen aller Objekte mit der Kaltmiete des
// laufenden Monats (rentComparables.ts), zur Auswahl im Fenster. Nur lesend, über den gemerkten Bestand.
app.get('/api/tenancies/:id/rent-increase/comparables', async (req, res) => {
  const offer = await readData(async (db) => {
    const stock = await readStock(db)
    const units: readonly Unit[] = stock.units
    const tenancies: readonly Tenancy[] = stock.tenancies
    const properties: readonly Property[] = stock.properties
    // #1041: die Ausstattung als Vorschlag und, an welchen Wohnungen selbst ein Verlangen offen ist
    const equipment = (await Promise.all(properties.map((p) => listEquipment(db, p.id)))).flat()
    const open = (await readRentIncreasesOf(db, tenancies.map((t) => t.id))).filter(isOpenRentIncrease)
    return rentComparablesOf({ today: today(), tenancyId: String(req.params.id), units, tenancies, properties, equipment, openIncreaseTenancyIds: new Set(open.map((x) => x.tenancyId)) })
  })
  if (!offer) return res.status(404).json({ error: NO_TENANCY })
  res.json(offer)
})
// #1041: In welchen offenen Verlangen anderer Mietverhältnisse dient die Wohnung als Vergleichswohnung (rentComparables.ts,
// `comparableUses`)? Das Fenster „Mieterhöhung“ nennt es als Hinweis. Nur lesend, über alle Objekte.
app.get('/api/tenancies/:id/rent-increase/comparable-uses', async (req, res) => {
  const uses = await readData(async (db) => {
    const stock = await readStock(db)
    const tenancies: readonly Tenancy[] = stock.tenancies
    const tenancyId = String(req.params.id)
    if (!tenancies.some((t) => t.id === tenancyId)) return null
    const increases = await readRentIncreasesOf(db, tenancies.filter((t) => t.id !== tenancyId).map((t) => t.id))
    return comparableUses({ tenancyId, units: stock.units, properties: stock.properties, tenancies, increases })
  })
  if (!uses) return res.status(404).json({ error: NO_TENANCY })
  res.json(uses)
})

// Mieterhöhung (#191, PR 3): Entwurf, Versand, Antwort, Löschen; Regeln in rentIncreaseSave.ts, Zeilen in
// db/rentIncreases.ts. Jede Route liest und schreibt in einem Schreibvorgang (gelesen wird in derselben Schlange wie
// geschrieben), prüft die Marke des gesehenen Stands (sonst 409 mit dem neuen) und schreibt in einer Transaktion; die
// Stufe der Kaltmiete-Staffel mit `patchTenancyIn` (derselbe Wächter wie PUT /api/tenancies/:id).
// Alle Mieterhöhungen des Objekts (#1168): Die Akten von Wohnung und Objekt nennen daraus, was noch läuft
app.get('/api/rent-increases', async (req, res) => {
  res.json(await readData(async (db) => {
    const { tenancies } = propertySliceOf(await readStock(db), await propertyOf(db, req))
    return readRentIncreasesOf(db, tenancies.map((t) => t.id))
  }))
})
app.get('/api/tenancies/:id/rent-increases', async (req, res) => {
  const out = await readData(async (db) => {
    const ctx = await rentIncreaseContextOf(db, String(req.params.id))
    return ctx ? (await readRentIncreases(db, ctx.tenancy.id)).map((x) => rentIncreaseViewOf(x, ctx.tenancy)) : null
  })
  if (!out) return res.status(404).json({ error: NO_TENANCY })
  res.json(out)
})
// Was das Anlegen eines Entwurfs liest, einmal je Anfrage (#1044, Gegenprüfung S8): Einstellungen, Abschlüsse,
// Heizkostenabrechnungen und Heizanlagen; Briefpapier, Vorlagen und getrennte Heizung je Objekt gemerkt. Eine Gruppe
// liest so nicht je Mitglied alle Abschlüsse der Installation.
type RentDraftSources = {
  day: string
  settings: Awaited<ReturnType<typeof readSettings>>
  closed: Awaited<ReturnType<typeof readClosedSettlements>>
  closedHeating: Awaited<ReturnType<typeof readClosedHeatingSettlements>>
  plants: Awaited<ReturnType<typeof readHeatingPlants>>
  perProperty: Map<string, Promise<{ paper: boolean; separateAt: Awaited<ReturnType<typeof heatingSeparateAtOf>> | undefined; texts: Awaited<ReturnType<typeof readPropertyRentLetterTexts>> | null }>>
  installationTexts: Awaited<ReturnType<typeof readInstallationRentLetterTexts>>
}
async function rentDraftSourcesOf(db: Executor, day: string): Promise<RentDraftSources> {
  return {
    day, settings: await readSettings(db), closed: await readClosedSettlements(db), closedHeating: await readClosedHeatingSettlements(db),
    plants: await readHeatingPlants(db), perProperty: new Map(), installationTexts: await readInstallationRentLetterTexts(db, 'comparison'),
  }
}
// Die Angaben je Objekt, beim ersten Mitglied des Objekts gelesen. Das Briefpapier wie in GET /api/letter-design: die
// eigene Gestaltung des Objekts geht vor, eine fehlende Datei zählt nicht.
function rentDraftPropertyOf(db: Executor, src: Pick<RentDraftSources, 'perProperty'>, property: Property | null) {
  const key = property?.id ?? ''
  let entry = src.perProperty.get(key)
  if (!entry) {
    entry = (async () => {
      const ownDesign = property ? await readPropertyDesign(db, property.id) : null
      const paper = presentDesign(DATA_DIR, ownDesign ?? await readInstallationDesign(db), new Set()).paper !== null
      return { paper, separateAt: property ? await heatingSeparateAtOf(db, property.id) : undefined, texts: property ? await readPropertyRentLetterTexts(db, property.id, 'comparison') : null }
    })()
    src.perProperty.set(key, entry)
  }
  return entry
}
// Der Entwurf eines Verlangens aus geprüftem Rumpf, Schreiben (roh) und Plan, mit allen Prüfungen des Fensters außer
// Marke und offenem Verlangen (die prüft der Aufrufer): strenge Prüfung des Schreibens, `draftProblem`, die gewählte
// Ausstattung der Wohnung (#1052), Vorlagen, Ankündigungen der Vorauszahlung, `buildBasis`. Wirft `RentIncreaseError`; geschrieben wird nichts.
async function rentIncreaseDraftOf(db: Executor, src: RentDraftSources, ctx: NonNullable<Awaited<ReturnType<typeof rentIncreaseContextOf>>>, request: RentIncreaseRequest, rawLetter: unknown, plan: RentIncreasePlan, equipmentIds: readonly string[] = []): Promise<RentIncrease> {
  const day = src.day
  const letter = rentIncreaseLetterOf(rawLetter, request.kind, { senderMissing: true })
  if ('problems' in letter) throw new RentIncreaseError(400, letter.problems[0]?.text ?? 'Die Angaben für das Schreiben sind unvollständig.')
  const property = ctx.property
  const own = await rentDraftPropertyOf(db, src, property)
  // Ohne Namen des Vermieters entsteht der Entwurf trotzdem (Warnung der Oberfläche, keine Sperre: Der Name kann von
  // Hand auf den Ausdruck kommen, shared/rentIncreaseLetter.ts). Nur die Bestätigung zum Briefkopf ist dann nicht
  // verlangt; mit Namen oder mit Briefpapier (das den Absender trägt) bleibt sie Pflicht.
  const senderMissing = rentSenderWarning(effectiveLandlord(property, src.settings).landlordName, own.paper) !== null
  const strict = rentIncreaseLetterOf(rawLetter, request.kind, { senderMissing })
  if ('problems' in strict) throw new RentIncreaseError(400, strict.problems[0]?.text ?? 'Die Angaben für das Schreiben sind unvollständig.')
  const problem = draftProblem(plan)
  if (problem) throw new RentIncreaseError(400, problem)
  // #1052: Ausstattung am ersten Tag des Wirksamwerdens; nie ein Zuschlag für den Einbau des Mieters oder ein Gerät.
  // Fenster und Gruppe (#1044) gehen beide hier durch.
  let equipment: RentLetterEquipment[] = []
  if (plan.kind === 'comparison') {
    const all = await listEquipment(db, ctx.unit.propertyId)
    const place = { propertyId: ctx.unit.propertyId, unitId: ctx.unit.id, parentUnitId: ctx.unit.parentUnitId, tenancyId: ctx.tenancy.id, day: `${plan.effectiveFrom ?? day.slice(0, 7)}-01` }
    const chosen = rentLetterEquipmentOf(equipmentIds, all, place)
    if ('problem' in chosen) throw new RentIncreaseError(400, chosen.problem)
    const featureProblem = rentEquipmentFeatureProblem(request.features ?? [], all, place, equipmentIds)
    if (featureProblem) throw new RentIncreaseError(400, featureProblem)
    equipment = chosen.items
  }
  // #793: Vorgabe, Vorlage für alle Objekte, Vorlage des Objekts und die eigenen Texte, eingefroren mit dem Entwurf.
  const installationTexts = plan.kind === 'comparison' ? src.installationTexts : await readInstallationRentLetterTexts(db, plan.kind)
  const propertyTexts = plan.kind === 'comparison' ? own.texts : property ? await readPropertyRentLetterTexts(db, property.id, plan.kind) : null
  const texts = mergeRentLetterTexts(installationTexts, propertyTexts, letter.letter.texts)
  // Praxistest 0.22, Durchsicht S2: eine angekündigte, noch nicht übernommene Anpassung der Vorauszahlung aus dem
  // Anschreiben der jüngsten versendeten Abrechnung des Objekts; das Schreiben nennt sie statt „bleiben unverändert“.
  // Durchsicht 3 zu #1041: mit Ende des Zeitraums und den Anlagen der Wohnung, damit „ohne Heizung“ nur gilt, wo ihre
  // eigene Anlage getrennt abrechnet; dazu die Ankündigung der getrennten Heizkostenabrechnung (Weg d).
  // Durchsicht 5 und 6 zu #1041: alle versandten Abrechnungen des Objekts und die Heizkostenabrechnungen der Anlagen der
  // Wohnung, nur für den Satz zu den Ankündigungen (`prepaymentAnnouncements`); die Beträge kommen aus den Staffeln.
  const rules = rulesOf(property ?? undefined)
  const operating = src.closed.filter((c) => c.propertyId === property?.id).flatMap((c) => {
    const span = periodOfKey(rules, c.period)
    return span ? [{ scope: 'all' as const, sentAt: tenantSentAt(c, ctx.tenancy.id), closedAt: c.closedAt, periodTo: span.to, letters: frozenStepLetters(c.settlement), withoutHeating: frozenWithoutHeating(c.settlement) }] : []
  })
  const plants = src.plants.filter((p) => p.propertyId === ctx.unit.propertyId && servesUnit(p, ctx.unit))
  const heating = src.closedHeating.flatMap((c) => {
    const plantOf = plants.find((p) => p.id === c.plantId)
    const span = plantOf ? periodOfKey(plantRules(plantOf, rules), c.period) : null
    return span ? [{ scope: 'heating' as const, sentAt: tenantSentAt(c, ctx.tenancy.id), closedAt: c.closedAt, periodTo: span.to, letters: frozenStepLetters(c.settlement) }] : []
  })
  const { announced, announcedHeating } = prepaymentAnnouncements({
    operating, heating, tenancy: ctx.tenancy, month: plan.effectiveFrom ?? day.slice(0, 7), today: day,
    ...(own.separateAt ? { separateAt: own.separateAt } : {}),
  })
  const basis = buildBasis({ today: day, request, plan, letter: { ...letter.letter, ...(equipment.length > 0 ? { equipment } : {}) }, ...ctx, settings: src.settings, texts, announced, announcedHeating })
  return draftOfRentIncrease({ id: newId(), tenancyId: ctx.tenancy.id, today: day, basis })
}
const OPEN_RENT_INCREASE = 'Für dieses Mietverhältnis gibt es schon ein offenes Verlangen (Entwurf oder versandt ohne Antwort). Löschen Sie den Entwurf oder tragen Sie die Antwort ein, bevor Sie ein neues anlegen.'
app.post('/api/tenancies/:id/rent-increases', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const request = rentIncreaseRequestOf(isObject(body.request) ? body.request : {})
  if ('error' in request) return res.status(400).json({ error: request.error })
  // Die Miete am Stichtag friert nur mit ihrem Tag ein (Durchsicht PR 2, K1): Ohne ihn wüsste ein Nachdruck nicht, zu
  // welchem Stichtag sie gehört.
  if (request.rentAtCapDateCents != null && request.rentAtCapDateOn == null) return res.status(400).json({ error: 'Zur Miete am Stichtag fehlt der Tag, zu dem sie gehört. Bitte rechnen Sie neu und speichern Sie dann.' })
  // Die Bestätigung zum Briefkopf prüft erst der Vorgang unten: Ob sie verlangt ist, hängt am Absender.
  const letter = rentIncreaseLetterOf(body.letter, request.kind, { senderMissing: true })
  if ('problems' in letter) return res.status(400).json({ error: letter.problems[0]?.text ?? 'Die Angaben für das Schreiben sind unvollständig.' })
  // #1052: die gewählte Ausstattung der Wohnung, nur bei der Vergleichsmiete; der Server friert ihren Text ein.
  const equipmentIds = rentEquipmentIdsOf(body.equipmentIds)
  if ('problem' in equipmentIds) return res.status(400).json({ error: equipmentIds.problem })
  const result = await writeData(async (db) => {
    const ctx = await rentIncreaseContextOf(db, String(req.params.id))
    if (!ctx) throw new RentIncreaseError(404, NO_TENANCY)
    const day = today()
    const increases = await readRentIncreases(db, ctx.tenancy.id)
    const plan = planRentIncrease({ today: day, ...ctx, request })
    const token = planToken(plan, increases)
    if (body.token !== token) return { stale: { ...plan, token } satisfies RentIncreasePlanView }
    if (increases.some(isOpenRentIncrease)) throw new RentIncreaseError(409, OPEN_RENT_INCREASE)
    // #1044: Die eigene Wohnung dient nicht als Vergleichswohnung (die Auswahl bietet sie nicht an; hier auch nicht von
    // Hand über eine alte Fassung des Fensters).
    const stock = await readStock(db)
    const self = ownComparableProblem(letter.letter.comparables, ctx.unit, stock.units, stock.properties, 'single')
    if (self) throw new RentIncreaseError(400, self)
    const draft = await rentIncreaseDraftOf(db, await rentDraftSourcesOf(db, day), ctx, request, body.letter, plan, equipmentIds)
    await db.transaction(async (tx) => insertRentIncrease(tx, draft))
    return { created: rentIncreaseViewOf(draft, ctx.tenancy) }
  })
  if ('stale' in result) return res.status(409).json({ error: STALE_RENT_INCREASE, plan: result.stale })
  res.status(201).json(result.created)
})
// Mieterhöhung für eine Gruppe von Wohnungen (#1044, rentIncreaseGroup.ts, Entwurf
// docs/superpowers/specs/2026-12-21-mieterhoehung-gruppe-design.md): dieselben drei Vergleichswohnungen für mehrere
// Mietverhältnisse, je Mitglied ein eigenes Verlangen mit eigener Grundlage. Die Gruppe steht nirgends gespeichert. Die
// Routen spannen Objekte (jedes Mitglied nennt sein Mietverhältnis) und prüfen deshalb kein `?property=`.
type GroupContext = { member: RentIncreaseGroupBody['members'][number]; ctx: NonNullable<Awaited<ReturnType<typeof rentIncreaseContextOf>>> }
async function groupContextsOf(db: Executor, body: RentIncreaseGroupBody): Promise<GroupContext[]> {
  const out: GroupContext[] = []
  for (const member of body.members) {
    const ctx = await rentIncreaseContextOf(db, member.tenancyId)
    if (!ctx) throw new RentIncreaseError(404, NO_TENANCY)
    out.push({ member, ctx })
  }
  const shape = groupShapeProblem(out.map((g) => g.ctx), body.shared.receivedOn ?? today())
  if (shape) throw new RentIncreaseError(400, shape)
  return out
}
// Nur die Kennungen der Vergleichswohnungen zählen für die Sperre je Mitglied; die übrigen Angaben prüft das Anlegen streng.
const groupComparablesOf = (letter: unknown): RentComparable[] => {
  const list = isObject(letter) && Array.isArray(letter.comparables) ? letter.comparables : []
  return list.map((c: unknown) => ({ address: '', location: '', areaM2: 0, centsPerM2: 0, ...(isObject(c) && typeof c.unitId === 'string' && c.unitId !== '' ? { unitId: c.unitId } : {}) }))
}
// Je Mitglied der Plan, ob ein Verlangen offen ist, und die Sperre, wenn seine eigene Wohnung unter den Vergleichswohnungen
// steht (`ownComparableProblem`); die übrigen Mitglieder gehen.
async function groupPlansOf(db: Executor, day: string, groups: readonly GroupContext[], shared: RentIncreaseGroupShared, letter: unknown) {
  const increases = await readRentIncreasesOf(db, groups.map((g) => g.ctx.tenancy.id))
  const stock = await readStock(db)
  const comparables = groupComparablesOf(letter)
  return groups.map(({ member, ctx }) => {
    const plan = planGroupMember(day, ctx, shared, member)
    return {
      member, ctx, plan, token: planToken(plan, increases.filter((x) => x.tenancyId === ctx.tenancy.id)), open: increases.some((x) => x.tenancyId === ctx.tenancy.id && isOpenRentIncrease(x)),
      comparableProblem: ownComparableProblem(comparables, ctx.unit, stock.units, stock.properties),
    }
  })
}
const groupPlanMembersOf = (plans: Awaited<ReturnType<typeof groupPlansOf>>): RentIncreaseGroupPlan['members'] =>
  plans.map((p) => ({ tenancyId: p.ctx.tenancy.id, plan: { ...p.plan, token: p.token }, open: p.open, comparableProblem: p.comparableProblem }))
// Je Objekt der Gruppe der Satz zum fehlenden Absender (wie im Fenster: Name des Vermieters oder Briefpapier)
async function groupSendersOf(db: Executor, groups: readonly GroupContext[]): Promise<Record<string, string | null>> {
  const settings = await readSettings(db)
  const src: Pick<RentDraftSources, 'perProperty'> = { perProperty: new Map() }
  const out: Record<string, string | null> = {}
  for (const { ctx } of groups) {
    const property = ctx.property
    if (!property || property.id in out) continue
    const own = await rentDraftPropertyOf(db, src, property)
    out[property.id] = rentSenderWarning(effectiveLandlord(property, settings).landlordName, own.paper)
  }
  return out
}
// Die Auswahl „Aus Ihrem Bestand“ für die Gruppe: wie im Fenster des ersten Mitglieds, die Wohnungen der Mitglieder
// (`?tenancies=`, durch Komma getrennt) mit `groupMember`.
app.get('/api/rent-increase-group/comparables', async (req, res) => {
  const ids = String(req.query.tenancies ?? '').split(',').filter((x) => x !== '').slice(0, GROUP_MAX_MEMBERS)
  const offer = await readData(async (db) => {
    const stock = await readStock(db)
    const units: readonly Unit[] = stock.units
    const tenancies: readonly Tenancy[] = stock.tenancies
    const properties: readonly Property[] = stock.properties
    const members = ids.map((id) => tenancies.find((t) => t.id === id)).flatMap((t) => (t ? units.filter((u) => u.id === t.unitId) : []))
    const first = ids[0]
    if (first === undefined || members.length !== ids.length) return null
    const equipment = (await Promise.all(properties.map((p) => listEquipment(db, p.id)))).flat()
    const open = (await readRentIncreasesOf(db, tenancies.map((t) => t.id))).filter(isOpenRentIncrease)
    return rentComparablesOf({ today: today(), tenancyId: first, units, tenancies, properties, equipment, openIncreaseTenancyIds: new Set(open.map((x) => x.tenancyId)), groupUnitIds: new Set(members.map((u) => u.id)) })
  })
  if (!offer) return res.status(404).json({ error: NO_TENANCY })
  res.json(offer)
})
// Je Mitglied der Plan mit Marke, in einem Durchgang; `comparableProblem` sperrt ein Mitglied (die eigene Wohnung als Vergleich).
app.post('/api/rent-increase-group/plan', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const group = rentIncreaseGroupBodyOf(body)
  if ('error' in group) return res.status(400).json({ error: group.error })
  const out = await readData(async (db) => {
    const groups = await groupContextsOf(db, group)
    const plans = await groupPlansOf(db, today(), groups, group.shared, body.letter)
    return { members: groupPlanMembersOf(plans), senders: await groupSendersOf(db, groups) } satisfies RentIncreaseGroupPlan
  })
  res.json(out)
})
// Alle angehakten Entwürfe samt ihrer Runde (#1154) in einem Schreibvorgang und einer Transaktion: alle oder keiner, ein
// Eintrag im Verlauf. Eine
// geänderte Rechnung (Marke) gibt 409 mit den neuen Plänen; jeder andere Grund nennt das Mietverhältnis.
app.post('/api/rent-increase-group', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const group = rentIncreaseGroupBodyOf(body)
  if ('error' in group) return res.status(400).json({ error: group.error })
  const letter = isObject(body.letter) ? body.letter : null
  if (!letter) return res.status(400).json({ error: 'Die Angaben für die Schreiben fehlen.' })
  const byProperty = isObject(body.letterByProperty) ? body.letterByProperty : {}
  if (!group.members.some((m) => m.include)) return res.status(400).json({ error: 'Kein Mietverhältnis ist zum Anlegen gewählt.' })
  const missingDay = group.members.find((m) => m.include && m.rentAtCapDateCents !== null && m.rentAtCapDateOn === null)
  if (missingDay) return res.status(400).json({ error: 'Zur Miete am Stichtag fehlt der Tag, zu dem sie gehört. Bitte rechnen Sie neu und speichern Sie dann.' })
  const result = await writeData(async (db) => {
    const day = today()
    const groups = await groupContextsOf(db, group)
    const plans = await groupPlansOf(db, day, groups, group.shared, letter)
    const chosen = plans.filter((p) => p.member.include)
    const self = chosen.find((p) => p.comparableProblem !== null)
    if (self) throw new RentIncreaseError(400, `${self.ctx.tenancy.tenantName}: ${self.comparableProblem}`)
    const stale = chosen.filter((p) => p.member.token !== p.token)
    if (stale.length > 0) {
      const fresh: RentIncreaseGroupPlan = { members: groupPlanMembersOf(plans), senders: await groupSendersOf(db, groups) }
      return { stale: { names: stale.map((p) => p.ctx.tenancy.tenantName), plan: fresh } }
    }
    const open = chosen.find((p) => p.open)
    if (open) throw new RentIncreaseError(409, `${open.ctx.tenancy.tenantName}: ${OPEN_RENT_INCREASE}`)
    const src = await rentDraftSourcesOf(db, day)
    const drafts: { draft: RentIncrease; tenancy: Tenancy }[] = []
    for (const p of chosen) {
      const request = frozenGroupRequest(groupMemberRequest(group.shared, p.member, p.ctx.property?.id ?? null), p.plan)
      const own = p.ctx.property ? byProperty[p.ctx.property.id] : undefined
      if (isObject(own) && own.qualifiedSurvey === 'yes') throw new RentIncreaseError(400, `${p.ctx.tenancy.tenantName}: ${GROUP_QUALIFIED_SURVEY}`)
      const raw = groupMemberLetter(letter as RentIncreaseGroupLetter, isObject(own) ? own as Partial<RentIncreaseGroupPropertyLetter> : undefined, p.member.recipientName ?? p.ctx.tenancy.tenantName)
      try {
        drafts.push({ draft: await rentIncreaseDraftOf(db, src, p.ctx, request, raw, p.plan, p.member.equipmentIds), tenancy: p.ctx.tenancy })
      } catch (e) {
        if (e instanceof RentIncreaseError) throw new RentIncreaseError(e.status, `${p.ctx.tenancy.tenantName}: ${e.message}`)
        throw e
      }
    }
    const round = await db.transaction(async (tx) => {
      for (const d of drafts) await insertRentIncrease(tx, d.draft)
      return createGroupRound(tx, day, drafts.map((d) => d.draft.id))
    })
    return { created: drafts.map((d) => rentIncreaseViewOf(d.draft, d.tenancy)), round }
  })
  if (result.stale) return res.status(409).json({ error: `${STALE_RENT_INCREASE} Geändert hat sich die Rechnung für ${result.stale.names.join(', ')}.`, plan: result.stale.plan })
  res.status(201).json({ created: result.created, round: result.round })
})

// Gemeinsam für Versand, Antwort und Löschen: das Verlangen, sein Mietverhältnis und die Prüfung der Marke.
async function rentIncreaseOf(db: Executor, id: string, token: unknown) {
  const increase = await readRentIncrease(db, id)
  if (!increase) throw new RentIncreaseError(404, NO_RENT_INCREASE)
  const ctx = await rentIncreaseContextOf(db, increase.tenancyId)
  if (!ctx) throw new RentIncreaseError(404, NO_TENANCY)
  const stale = token !== rentIncreaseToken(increase, ctx.tenancy) ? rentIncreaseViewOf(increase, ctx.tenancy) : null
  return { increase, ctx, stale }
}
// Versand und Antwort lesen die eingefrorene Grundlage; aus einer anderen Fassung lehnen sie mit Satz ab (Durchsicht K1).
function readableBasis(x: RentIncrease): void {
  const problem = rentIncreaseBasisProblem(x.basis)
  if (problem) throw new RentIncreaseError(409, problem)
}
app.post('/api/rent-increases/:id/send', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const receivedOn = body.receivedOn
  if (!isCalendarDay(receivedOn)) return res.status(400).json({ error: 'Bitte geben Sie den Tag an, an dem das Schreiben beim Mieter angekommen ist.' })
  const result = await writeData(async (db) => {
    const { increase, ctx, stale } = await rentIncreaseOf(db, String(req.params.id), body.token)
    if (stale) return { stale }
    readableBasis(increase)
    const day = today()
    const plan = planRentIncrease({ today: day, ...ctx, request: sendRequest(increase, receivedOn) })
    const problem = sendProblem(increase, plan, receivedOn, day)
    if (problem) throw problem
    const next = sentRentIncrease(increase, plan, receivedOn)
    await db.transaction(async (tx) => {
      await replaceRentIncrease(tx, next)
      // Ein Eintrag „von Mietfuchs“ beim Mietverhältnis (#802, Entwurf 14.2): Vermerken als versendet ist der Schritt.
      const [y, m] = next.effectiveFrom.split('-')
      await fileGenerated(tx, {
        kind: 'schreiben', refId: next.id, at: new Date().toISOString(), tenancyId: ctx.tenancy.id, date: day,
        title: `${next.kind === 'index' ? 'Mieterhöhung (Indexmiete)' : 'Mieterhöhungsverlangen'} ab ${m}/${y}`,
      })
      // Indexmiete: Die Erklärung wirkt mit dem Zugang (§ 557b Abs. 3 BGB), die Stufe gehört gleich in die Staffel.
      if (writesStep(increase.status, next.status, next.kind)) await patchTenancyIn(tx, ctx.tenancy, { baseRents: withStep(ctx.tenancy.baseRents, rentIncreaseStepOf(next)) })
    })
    return { done: rentIncreaseViewOf(next, { baseRents: writesStep(increase.status, next.status, next.kind) ? withStep(ctx.tenancy.baseRents, rentIncreaseStepOf(next)) : ctx.tenancy.baseRents }) }
  })
  if ('stale' in result) return res.status(409).json({ error: STALE_RENT_INCREASE, increase: result.stale })
  res.json(result.done)
})
app.post('/api/rent-increases/:id/status', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const decision = body.status
  if (!isRentIncreaseDecision(decision)) return res.status(400).json({ error: 'Die Antwort ist unbekannt (zugestimmt, teilweise zugestimmt, abgelehnt oder zurückgezogen).' })
  const decidedOn = body.decidedOn
  if (!isCalendarDay(decidedOn)) return res.status(400).json({ error: 'Bitte geben Sie den Tag der Antwort an.' })
  const agreed = body.agreedCents
  if (agreed !== undefined && agreed !== null && !(typeof agreed === 'number' && Number.isSafeInteger(agreed) && agreed >= 0)) return res.status(400).json({ error: 'Die zugestimmte Miete ist ein Betrag in Cent, nicht negativ.' })
  const agreedCents = typeof agreed === 'number' ? agreed : null
  const result = await writeData(async (db) => {
    const { increase, ctx, stale } = await rentIncreaseOf(db, String(req.params.id), body.token)
    if (stale) return { stale }
    readableBasis(increase)
    const problem = decisionProblem(increase, decision, agreedCents, decidedOn, today(), ctx.tenancy.end)
    if (problem) throw new RentIncreaseError(400, problem)
    const next = decidedRentIncrease(increase, decision, agreedCents, decidedOn)
    let rents: readonly RentEntry[] = ctx.tenancy.baseRents
    if (decision === 'withdrawn' && rentStepWritten(increase)) rents = withoutStep(rents, rentIncreaseStepOf(increase)) ?? rents
    else if (writesStep(increase.status, next.status, next.kind)) rents = withStep(rents, rentIncreaseStepOf(next))
    await db.transaction(async (tx) => {
      await replaceRentIncrease(tx, next)
      if (rents !== ctx.tenancy.baseRents) await patchTenancyIn(tx, ctx.tenancy, { baseRents: [...rents] })
      await retitleCurrentGroup(tx, RENT_INCREASE_DECISION_TITLES[decision])
    })
    return { done: rentIncreaseViewOf(next, { baseRents: rents }) }
  })
  if ('stale' in result) return res.status(409).json({ error: STALE_RENT_INCREASE, increase: result.stale })
  res.json(result.done)
})
// Einen Schritt zurück (#764): versendet zurück auf Entwurf, Antwort zurück auf versendet; nimmt die Stufe der Staffel mit
// heraus, die der Schritt geschrieben hat, sofern sie unverändert ist (rentIncreaseSave.ts, `undoOf`).
app.post('/api/rent-increases/:id/undo', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const result = await writeData(async (db) => {
    const { increase, ctx, stale } = await rentIncreaseOf(db, String(req.params.id), body.token)
    if (stale) return { stale }
    const { next, title } = undoRentIncrease(increase, await readRentIncreases(db, ctx.tenancy.id))
    let rents: readonly RentEntry[] = ctx.tenancy.baseRents
    if (rentStepWritten(increase)) rents = withoutStep(rents, rentIncreaseStepOf(increase)) ?? rents
    await db.transaction(async (tx) => {
      await replaceRentIncrease(tx, next)
      if (rents !== ctx.tenancy.baseRents) await patchTenancyIn(tx, ctx.tenancy, { baseRents: [...rents] })
      await retitleCurrentGroup(tx, title)
    })
    return { done: rentIncreaseViewOf(next, { baseRents: rents }) }
  })
  if ('stale' in result) return res.status(409).json({ error: STALE_RENT_INCREASE, increase: result.stale })
  res.json(result.done)
})
app.delete('/api/rent-increases/:id', async (req: Request, res: Response) => {
  const body = bodyObject(req)
  const result = await writeData(async (db) => {
    const { increase, stale } = await rentIncreaseOf(db, String(req.params.id), body.token)
    if (stale) return { stale }
    if (increase.status !== 'draft') throw new RentIncreaseError(409, 'Nur ein Entwurf lässt sich löschen. Ein versandtes Verlangen nehmen Sie zurück; so bleibt im Verlauf, was der Mieter bekommen hat.')
    await db.transaction(async (tx) => {
      const roundId = await roundIdOfLetter(tx, increase.id)
      await deleteRentIncrease(tx, increase.id)
      if (roundId !== null) await dropRoundIfEmpty(tx, roundId)
    })
    return { done: true }
  })
  if ('stale' in result) return res.status(409).json({ error: STALE_RENT_INCREASE, increase: result.stale })
  res.json({ ok: true })
})
app.post('/api/settlement/:period/prepayment-steps/plan', stepPlanRoute)
app.post('/api/settlement/:period/prepayment-steps', stepSaveRoute)
app.post('/api/heating-settlement/:plant/:period/prepayment-steps/plan', stepPlanRoute)
app.post('/api/heating-settlement/:plant/:period/prepayment-steps', stepSaveRoute)

// Das Versanddatum aus dem Rumpf, geprüft: `null` heißt „noch nicht versendet“ (so schickt es
// die Oberfläche für ein leeres Feld), `false` heißt „keine gültige Angabe“ und führt zu 400.
// An diesem Datum hängt die Frist aus §556 BGB, und die Oberfläche vergleicht es als
// Zeichenkette mit dem 31.12. des Folgejahrs - ein beliebiger Wert aus `req.body` (`any`, siehe
// bodyObject) dürfte hier also nie durchgereicht werden.
const SENT_AT_INVALID = 'Das Versanddatum muss ein Datum als JJJJ-MM-TT sein oder fehlen.'
const sentAtOf = (req: Request): string | null | false => {
  const value: unknown = bodyObject(req).sentAt
  if (value === undefined || value === null || value === '') return null
  return isCalendarDay(value) ? value : false
}
// Der Tag nach heute in UTC; nicht über shared/holidays.ts: ein Tag, keine Frist.
const tomorrow = (): string => new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
// Plausibel (#337, shared/sentAt.ts): nicht nach heute und nicht vor dem Ende des Zeitraums `periodTo`. Geprüft wird nur
// ein neues Datum: Ein gespeichertes (`stored`) von vor dieser Prüfung bleibt lesbar, lässt sich unverändert wieder
// schicken und leeren. „Heute“ mit einem Tag Spielraum: Die Oberfläche rechnet in der Zeitzone des Browsers, der Server
// in UTC, und kurz nach Mitternacht in Deutschland ist es dort noch gestern. Wirft 400 mit dem Satz für den Nutzer.
const checkSentAt = (sentAt: string | null, stored: string | null, periodTo: string): void => {
  if (sentAt === null || sentAt === stored) return
  const problem = sentAtProblem(sentAt, periodTo, tomorrow())
  if (problem) throw new RouteProblem(400, sentAtProblemText(problem, periodTo))
}

// Die Antwort auf die Rückfrage zur Schätzung (Heizung PR 7, Entwurf 8.2, N1, A5): `estimate` legt je
// Lücke eine geschätzte Lieferung mit Vorbehalt an, `none` schließt ohne ab. `null`: keine Antwort,
// `false`: ein anderer Wert (400).
const FUEL_ANSWER_INVALID = 'Die Antwort auf die Rückfrage zur Schätzung ist „estimate“ oder „none“.'
const FUEL_GAPS_TEXT =
  'Für einen Teil der Heizperiode fehlt eine Rechnung. Sie können abwarten, bis sie da ist, die Kosten mit Vorbehalt schätzen lassen oder ohne Schätzung abschließen; ohne Schätzung steht dieser Teil zunächst bei Ihnen.'
// Die Bestätigung, trotz Fehlern abzuschließen (#319): die Prüfmarke aus der Rückfrage (closeQuestion.ts).
// Fehlt sie, wie bei einem Tab von vor dem Update, fragt der Server nach; eine Marke, die nicht zum Stand
// passt, ebenso. Etwas anderes als eine Zeichenkette ist 400, auch `true`: Eine Bestätigung ohne Stand gibt es nicht.
const DESPITE_ERRORS_INVALID = 'Die Bestätigung „Trotzdem abschließen“ ist die Prüfmarke aus der Rückfrage oder fehlt.'
const despiteErrorsOf = (req: Request): string | null | false => {
  const value: unknown = bodyObject(req).despiteErrors
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : false
}
// #1021: Kostenarten, deren Rechnung noch aussteht (shared/reservation.ts); fehlt die Angabe, gibt es keinen Vorbehalt.
const RESERVATIONS_INVALID = 'Der Vorbehalt nennt eine Kostenart, die es nicht gibt oder die nicht umlagefähig ist. Bitte laden Sie die Seite neu.'
const reservationsOf = (req: Request): string[] | null => {
  const value: unknown = bodyObject(req).reservations
  return value === undefined || value === null ? [] : parseReservations(value)
}
// #790: die Wahl bei Rückstand der Vorauszahlungen, `{ token, choices: { <Mietverhältnis>: 'paid' | 'agreed' } }`.
// Fehlt sie, fragt der Server nach; eine falsche Gestalt oder eine unbekannte Wahl ist 400.
const PREPAYMENT_CHOICE_INVALID = 'Die Wahl zu den Vorauszahlungen nennt die Prüfmarke aus der Rückfrage und je Mieter „paid“ oder „agreed“.'
const prepaymentAnswerOf = (req: Request): PrepaymentAnswer | null | false => {
  const value: unknown = bodyObject(req).prepaymentChoice
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return false
  const token: unknown = Reflect.get(value, 'token')
  const choices: unknown = Reflect.get(value, 'choices')
  if (typeof token !== 'string' || typeof choices !== 'object' || choices === null || Array.isArray(choices)) return false
  const result: PrepaymentAnswer = { token, choices: {} }
  for (const [id, choice] of Object.entries(choices)) {
    if (choice !== 'paid' && choice !== 'agreed') return false
    result.choices[id] = choice
  }
  return result
}
const fuelAnswerOf = (req: Request): FuelAnswer | null | false => {
  const value: unknown = bodyObject(req).fuelEstimates
  if (value === undefined || value === null) return null
  return value === 'estimate' || value === 'none' ? value : false
}

// Abschließen samt Lieferungen (Heizung PR 7) und mit Rückfrage bei Fehlern (#319); der Ablauf und
// die Prüfmarke stehen in closeQuestion.ts. Die Berechnung liest den Bestand auf der Transaktion
// (`readStock` nimmt ein `Executor`), neu angelegte Schätzungen sind darin also schon sichtbar.
function closeWithFuel(
  db: Database,
  // Durchsicht B1: was die Rechnungen im Vorgang schreiben; weg nur, wenn die Transaktion zurückrollt.
  written: string[],
  answer: FuelAnswer | null,
  despiteErrors: string | null,
  compute: (tx: Executor) => Promise<ComputedSettlement>,
  close: (tx: Executor, settlement: ComputedSettlement) => Promise<void>,
  // #790: nur beim Abschluss der Abrechnung des Objekts; die Heizkostenabrechnung (Weg d) kennt den Hinweis nicht.
  prepayment?: { answer: PrepaymentAnswer | null; period: PeriodKey },
): Promise<CloseQuestion | null> {
  return closeWithQuestions((fn) => transactionRemovingOnRollback(db, written, fn), answer, despiteErrors, {
    ...(prepayment ? {
      // Integrationsdurchsicht Geld S1-10, M2: Wer eine Rechnung mit Umsatzsteuer bekommt, trägt `vatInvoice`; für ihn gilt
      // nur „Gezahlte ansetzen“.
      arrearsOf: (s: ComputedSettlement) => (s.prepaymentArrears ?? []).map((a) => {
        const st = s.statements.find((x) => x.tenancyId === a.tenancyId)
        return st && isVatInvoice(st) ? { ...a, vatInvoice: true as const } : a
      }),
      setPaid: (tx: Executor, paid: readonly PrepaymentArrear[]) => setPaidPrepayments(tx, prepayment.period, paid.map((a) => ({ tenancyId: a.tenancyId, amountCents: a.paidCents }))),
      refuseAgreed: (refused: readonly PrepaymentArrear[]) => new RouteProblem(400, agreedRefusedText(refused)),
    } : {}),
    compute,
    gapsOf: fuelGapQuestions,
    noticesOf: (s) => s.notices,
    estimate: async (tx, s) => { await createEstimates(tx, s, newId) },
    close: async (tx, s) => {
      await close(tx, s)
      await freezeFuelCarries(tx, s)
    },
  }, prepayment?.answer ?? null)
}

// Die Rückfrage beim Abschließen als Antwort (409): `fuelGaps` nur bei einer Lücke ohne Antwort, sonst
// fragte ein Tab von vor #319 nach einer Schätzung, die es nicht gibt; `errorNotices` nur bei Fehlern.
// Ein solcher Tab kennt `errorNotices` nicht und zeigt den Text; der muss für sich verständlich sein.
function closeQuestionBody(q: CloseQuestion): { error: string } & CloseQuestion {
  const errors = q.errorNotices ?? []
  const titles = [...new Set(errors.map((n) => n.title || n.text))].join('; ')
  const errorText = errors.length === 0 ? '' :
    `Die Abrechnung enthält ${errors.length === 1 ? 'einen Fehler' : `${errors.length} Fehler`}: ${titles}. ` +
    'Beheben Sie die Angaben über „Hier beheben →“ auf der Seite Abrechnung, oder schließen Sie mit „Trotzdem abschließen“ ab. ' +
    'Erscheint diese Wahl nicht, laden Sie die Seite neu.'
  // #316 (S1-6a.3): Die Sperre der Umsatzsteuer kennt keine Bestätigung; der Text nennt je Hinweis Position bzw. Mieter.
  if (q.vatBlocked) {
    return { error: `Die Abrechnung lässt sich noch nicht abschließen, denn für einen Mieter mit Umsatzsteuer fehlt eine Angabe: ${q.vatBlocked.map((n) => n.text).join(' ')}`, ...q }
  }
  const text = [q.fuelGaps ? FUEL_GAPS_TEXT : '', errorText, prepaymentQuestionText(q.prepaymentArrears ?? [])].filter((t) => t !== '').join(' ')
  return { error: text, ...q }
}

// #790: Der Satz der Rückfrage für einen Tab, der `prepaymentArrears` nicht kennt; die Oberfläche zeigt die Wahl selbst
// (client/src/prepaymentChoice.ts) mit denselben Fundstellen.
function prepaymentQuestionText(list: readonly PrepaymentArrear[]): string {
  if (list.length === 0) return ''
  // #1119 (Gegenprüfung M4): Aus Monaten, die ein anderes Programm führt, ist nichts erfasst; der Satz nennt sie angenommen.
  const paidText = (a: PrepaymentArrear): string => (a.assumedCents === undefined || a.assumedFrom === undefined || a.recordedCents === undefined
    ? `gezahlt ${euro(a.paidCents)}`
    : `erfasst ${euro(a.recordedCents)}, ab ${monthSpanText([a.assumedFrom])} ${a.assumedBy === 'acquirer' ? 'beim Erwerber' : 'im anderen Programm'} angenommen ${euro(a.assumedCents)}`)
  const who = list.map((a) => `${a.tenantName} (${a.unitName}): vereinbart ${euro(a.agreedCents)}, ${paidText(a)}`).join('; ')
  const invoiced = list.filter((a) => a.vatInvoice === true)
  return `Vorauszahlungen dieses Zeitraums sind laut Mietkonto nicht ganz gezahlt: ${who}. ` +
    'In der Abrechnung sind die tatsächlich geleisteten Vorauszahlungen anzusetzen (BGH VIII ZR 240/10, Rn. 16). ' +
    'Wählen Sie je Mieter beim Abschließen, ob die gezahlten oder die vereinbarten Vorauszahlungen angesetzt werden. ' +
    (invoiced.length === 0 ? '' : `${VAT_INVOICE_PAID_ONLY(invoiced)} `) +
    'Erscheint diese Wahl nicht, laden Sie die Seite neu.'
}
// Integrationsdurchsicht Geld S1-10, M2: Die Rechnung setzt die vereinnahmten Vorauszahlungen ab (BT-113, § 14 Abs. 5
// Satz 2 UStG); bliebe die Abrechnung bei den vereinbarten, wiese sie Ungezahltes als gezahlt aus.
const VAT_INVOICE_PAID_ONLY = (list: readonly PrepaymentArrear[]): string =>
  `Für ${list.map((a) => `${a.tenantName} (${a.unitName})`).join(', ')} setzt Mietfuchs nur die gezahlten Vorauszahlungen an, ` +
  'denn die Abrechnung ist eine Rechnung mit Umsatzsteuer, und eine Rechnung darf nur tatsächlich gezahlte Vorauszahlungen als gezahlt ausweisen (§ 14 Abs. 5 Satz 2 UStG).'
function agreedRefusedText(list: readonly PrepaymentArrear[]): string {
  return `${VAT_INVOICE_PAID_ONLY(list)} Abgeschlossen wurde nichts. Wählen Sie „Gezahlte ansetzen“, oder tragen Sie eine fehlende Zahlung im Mietkonto nach.`
}

// Abrechnung abschließen: aktuellen Berechnungsstand einfrieren. Spätere Änderungen an
// Kosten/Stammdaten verändern eine bereits verschickte Abrechnung dann nicht mehr still.
// Mit Lieferungen fragt Mietfuchs bei einer Lücke nach (Heizung PR 7) und friert die Überträge mit ein.
app.post('/api/settlement/:period/close', async (req, res) => {
  const sentAt = sentAtOf(req)
  if (sentAt === false) return res.status(400).json({ error: SENT_AT_INVALID })
  const answer = fuelAnswerOf(req)
  if (answer === false) return res.status(400).json({ error: FUEL_ANSWER_INVALID })
  const despiteErrors = despiteErrorsOf(req)
  if (despiteErrors === false) return res.status(400).json({ error: DESPITE_ERRORS_INVALID })
  const prepaymentAnswer = prepaymentAnswerOf(req)
  if (prepaymentAnswer === false) return res.status(400).json({ error: PREPAYMENT_CHOICE_INVALID })
  const reservations = reservationsOf(req)
  if (reservations === null) return res.status(400).json({ error: RESERVATIONS_INVALID })
  const confirmOffset = bodyObject(req).confirmOffset === true
  // Rechnen und Einfrieren im selben Vorgang: Käme dazwischen eine Änderung an einer
  // Kostenposition durch, fröre Mietfuchs einen Stand ein, den es so nie gegeben hat.
  const invoiceRun: { outcome: IssueOutcome | null } = { outcome: null }
  const invoiceCharges = new Map<string, StatementCharge>()
  // Durchsicht B1: Die XML der Rechnung geht nur weg, wenn die Transaktion des Abschlusses zurückrollt (closeWithFuel).
  const written: string[] = []
  const ergebnis = await writeData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const label = periodLabel(period)
    if (await findClosedSettlement(db, property, period.key)) return { schonDa: true, label, question: null, offsetChanged: null }
    checkSentAt(sentAt, null, period.to)
    const question = await closeWithFuel(
      db,
      written,
      answer,
      despiteErrors,
      async (tx) => {
        // R3: Die Berichtigung zählt die Vorauszahlungen zum Tag der Rechnung, die sie berichtigt.
        const until = invoiceDatesOf(await archivedInvoices(tx, property, period.key))
        return computeSettlement(snapshotFor(await readStock(tx), property, period), { asOf: today(), invoiceReceiptsUntil: until, onInvoiceCharge: (id, c) => invoiceCharges.set(id, c) })
      },
      // Mit den Zahlen friert das Anschreiben ein (#415), wie die Seite es gerade zeigt.
      async (tx, computed) => {
        // #316 (S1-7.1, Spezifikation 6.3 Nr. 3): Rechnungen im selben Vorgang wie der Abschluss; was fehlt, hält nur die
        // Rechnung auf (6.3 Nr. 2). Die Nummer steht dann im eingefrorenen Stand und im Anschreiben.
        const closedId = newId()
        const closedAt = new Date().toISOString()
        // #1049: BT-20 folgt dem Text der Nachzahlung, wie das Anschreiben gleich einfriert (`{Zahlungstag}`).
        const pending = await openLetters(tx, computed, { propertyId: property, period: period.key }, undefined, undefined, sentAt ?? undefined)
        const invoiceOutcome = await issueForSettlement(tx, { stock: await readStock(tx), propertyId: property, period, statements: computed.statements, ...issueMoment(), dataDir: DATA_DIR, newId, written, invoiceCharges, openLetters: pending })
        invoiceRun.outcome = invoiceOutcome
        const settlement = { ...computed, statements: invoiceOutcome.statements }
        const letters = withReservation(await openLetters(tx, settlement, { propertyId: property, period: period.key }, undefined, undefined, sentAt ?? undefined), reservations)
        const frozenStand = stampFrozen<StoredSettlement>({ ...settlement, letters, ...(reservations.length > 0 ? { reservations, statements: withHeatingPlants(settlement.statements, (await readStock(tx)).costItems) } : {}) }, APP_VERSION)
        await closeSettlement(tx, {
          id: closedId, propertyId: property, period: period.key, closedAt, sentAt,
          // Mit Format und Programmversion (#759, frozenStand.ts); `stampFrozen` verlangt die Felder, die spätere Jahre lesen.
          settlement: frozenStand,
        })
        // Je Mieter ein Eintrag „von Mietfuchs“ (#802, Entwurf 14.2), im selben Vorgang wie der Abschluss. Mit den
        // Mieterzeilen des Stands (Rechnungsnummer, #316).
        // #1081: Der Titel steht im Eintrag und ändert sich nur für künftige Abschlüsse.
        await fileGeneratedSettlements(tx, SETTLEMENT_WORD, label, `nk=${period.key}`, closedId, closedAt, sentAt, settlement.statements)
        // #1013: Mit dem Versanddatum entstehen die Buchungen der Aufrechnung. Das Anschreiben ist am Versanddatum gerechnet
        // (Gegenprüfung N1); bleibt dennoch ein Unterschied (Guthaben an diesem Tag schon kleiner), fragt der Abschluss wie
        // das spätere Versanddatum und schreibt nichts, nie still.
        if (sentAt !== null) {
          const changes = await syncLetterOffsets(tx, property, period.key, frozenOffsets(frozenStand), () => null, () => sentAt, confirmOffset)
          if (changes) throw new OffsetQuestion(changes)
        }
      },
      // #790: Wahl A setzt die Jahreskorrektur im selben Vorgang wie der Abschluss; nie eine ohne den anderen.
      { answer: prepaymentAnswer, period: period.key },
    ).catch((e: unknown) => {
      if (e instanceof OffsetQuestion) return e
      throw e
    })
    if (question instanceof OffsetQuestion) return { schonDa: false, label, question: null, offsetChanged: question.changes }
    return { schonDa: false, label, question, offsetChanged: null }
  })
  if (ergebnis.schonDa) return res.status(409).json({ error: `Abrechnung ${ergebnis.label} ist bereits abgeschlossen.` })
  if (ergebnis.offsetChanged) return res.status(409).json({ error: offsetChangedText(ergebnis.offsetChanged), offsetChanged: ergebnis.offsetChanged })
  if (ergebnis.question) return res.status(409).json(closeQuestionBody(ergebnis.question))
  const outcome = invoiceRun.outcome
  res.status(201).json({ ok: true, invoices: { issued: outcome?.issued ?? [], pending: outcome?.pending ?? [] } })
})

// Gegenprüfung N1: Die Rückfrage zur Aufrechnung beim Abschluss mit Versanddatum; geworfen, damit der ganze Abschluss
// zurückrollt (Stand, Rechnungen, Einträge).
class OffsetQuestion extends Error {
  changes: OffsetChange[]
  constructor(changes: OffsetChange[]) {
    super('offsetChanged')
    this.changes = changes
  }
}

// #1013: Die gebundenen Buchungen der Aufrechnung im Anschreiben zum Versanddatum: ohne Datum keine, mit Datum je Mieter
// neu aus dem eingefrorenen Anschreiben, höchstens was heute noch offen ist. Ist ein Monat inzwischen weniger offen und
// fehlt `confirm`, wird nichts geschrieben und die Rückfrage zurückgegeben. `before` und `after` (#699): das Versanddatum
// je Mieter; wessen Datum gleich bleibt, dessen Buchungen bleiben, wie sie sind.
async function syncLetterOffsets(db: Executor, propertyId: string, periodKey: PeriodKey, frozen: ReturnType<typeof frozenOffsets>, before: (tenancyId: string) => string | null, after: (tenancyId: string) => string | null, confirm: boolean): Promise<OffsetChange[] | null> {
  const doc = letterDoc(periodKey, { propertyId })
  const affected = Object.keys(frozen).filter((id) => before(id) !== after(id))
  if (affected.length === 0) return null
  const previous = new Set(await offsetPaymentsOf(db, doc, affected))
  const days = [...new Set(affected.flatMap((id) => after(id) ?? []))].sort(compareText)
  // Durchsicht M1, S1, S3: gemessen am Versanddatum, mit den Zahlungen bis dahin und ohne die eigenen Buchungen; ebenso das
  // Guthaben, das an diesem Tag noch offen war (ein schon ausgezahltes lässt sich nicht mehr aufrechnen).
  const owner = `objekt:${propertyId}`
  const stock = days.length > 0 ? await readStock(db) : null
  const planned = days.flatMap((day) => {
    if (stock === null) return []
    const letters = Object.fromEntries(affected.filter((id) => after(id) === day).flatMap((id) => { const l = frozen[id]; return l ? [[id, l] as const] : [] }))
    const asOf = stockAsOf(stock, day, previous)
    const credits = new Map(claimsOfStock(withLaterPrepayments(asOf, day)).open
      .filter((o) => o.key === `${owner}|${periodKey}|${o.tenancyId}`).map((o) => [o.tenancyId, -o.openCents]))
    return [{ day, plans: planOffsets(letters, new Map(stock.tenancies.map((t) => [t.id, t.tenantName])), openBaseRentReader(stock, propertyId, day, previous), (id) => credits.get(id) ?? 0) }]
  })
  const changes = planned.flatMap((p) => offsetChangesOf(p.plans))
  if (changes.length > 0 && !confirm) return changes
  if (previous.size > 0) await dropOffsetPayments(db, doc, affected)
  for (const p of planned) await bookOffsets(db, p.plans, { doc, designation: `${owner}|${periodKey}`, sentAt: p.day }, newId)
  return null
}

// Versanddatum nachtragen (für die §556-Frist)
app.put('/api/settlement/:period/close', async (req, res) => {
  const sentAt = sentAtOf(req)
  if (sentAt === false) return res.status(400).json({ error: SENT_AT_INVALID })
  const confirmOffset = bodyObject(req).confirmOffset === true
  const result = await writeData(async (db): Promise<false | true | OffsetChange[]> => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const closed = await findClosedSettlement(db, property, period.key)
    if (!closed) return false
    checkSentAt(sentAt, closed.sentAt, period.to)
    // Unverändertes Datum: auch die Buchungen bleiben, wie sie sind; ebenso die eines Mieters mit eigenem Datum (#699).
    const changes = await syncLetterOffsets(db, property, period.key, frozenOffsets(closed.settlement), (id) => tenantSentAt(closed, id), (id) => tenantSentAt({ ...closed, sentAt }, id), confirmOffset)
    if (changes) return changes
    return setSentAt(db, property, period.key, sentAt)
  })
  if (result === false) return res.status(404).json({ error: 'Abrechnung ist nicht abgeschlossen.' })
  if (Array.isArray(result)) return res.status(409).json({ error: offsetChangedText(result), offsetChanged: result })
  res.json({ ok: true })
})

// Versand je Mieter (#699): `ownDate` mit `sentAt` (leer: noch nicht versendet) weicht vom gemeinsamen Datum ab, ohne
// `ownDate` gilt es wieder. `delivery`: „Wie zugestellt“. Der eingefrorene Stand bleibt unberührt.
const DELIVERY_MAX = 200
function dispatchOfBody(req: Request, closed: { sentAt: string | null; dispatches?: SettlementDispatch[]; settlement: unknown }, periodTo: string): SettlementDispatch {
  const tenancyId = String(req.params.tenancyId)
  if (!settledTenantsIn(closed.settlement).some((t) => t.tenancyId === tenancyId)) throw new RouteProblem(404, 'Dieser Mieter steht nicht in dieser Abrechnung. Bitte laden Sie die Seite neu.')
  const body = bodyObject(req)
  if (typeof body.ownDate !== 'boolean') throw new RouteProblem(400, 'Es fehlt die Angabe, ob für den Mieter ein eigenes Versanddatum gilt. Bitte laden Sie die Seite neu.')
  // Was der Rumpf nicht nennt, behält seinen Wert.
  const stored = closed.dispatches?.find((d) => d.tenancyId === tenancyId)
  const current = { ownDate: stored?.ownDate ?? false, sentAt: stored?.sentAt ?? null, delivery: stored?.delivery ?? null }
  // Ohne gespeichertes eigenes Datum hieße die fehlende Angabe still „noch nicht versendet“.
  if (body.ownDate && body.sentAt === undefined && !current.ownDate) throw new RouteProblem(400, 'Es fehlt das eigene Versanddatum für diesen Mieter. Geben Sie es an oder wählen Sie „Noch nicht versendet“.')
  const sentAt = !body.ownDate ? null : body.sentAt === undefined ? current.sentAt : sentAtOf(req)
  if (sentAt === false) throw new RouteProblem(400, SENT_AT_INVALID)
  checkSentAt(sentAt, tenantSentAt(closed, tenancyId), periodTo)
  const delivery: unknown = body.delivery === undefined ? current.delivery : body.delivery
  if (delivery !== null && typeof delivery !== 'string') throw new RouteProblem(400, '„Wie zugestellt“ ist ein Text.')
  const text = (delivery ?? '').trim()
  if (text.length > DELIVERY_MAX) throw new RouteProblem(400, `„Wie zugestellt“ ist zu lang (höchstens ${DELIVERY_MAX} Zeichen).`)
  // Noch nicht versendet heißt auch: nicht zugestellt.
  const next = { ownDate: body.ownDate, sentAt, delivery: text === '' || (body.ownDate && sentAt === null) ? null : text }
  requireUnchanged('Der Versand', current, next, body)
  return { tenancyId, ...next }
}

app.put('/api/settlement/:period/dispatch/:tenancyId', async (req, res) => {
  const confirmOffset = bodyObject(req).confirmOffset === true
  const changes = await writeData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const closed = await findClosedSettlement(db, property, period.key)
    if (!closed) throw new RouteProblem(404, 'Abrechnung ist nicht abgeschlossen.')
    const dispatch = dispatchOfBody(req, closed, period.to)
    const next = { ...closed, dispatches: [...(closed.dispatches ?? []).filter((d) => d.tenancyId !== dispatch.tenancyId), dispatch] }
    return db.transaction(async (tx) => {
      const asked = await syncLetterOffsets(tx, property, period.key, frozenOffsets(closed.settlement), (id) => tenantSentAt(closed, id), (id) => tenantSentAt(next, id), confirmOffset)
      if (asked) return asked
      await setDispatch(tx, { kind: 'closed', id: closed.id }, dispatch, newId)
      return null
    })
  })
  if (changes) return res.status(409).json({ error: offsetChangedText(changes), offsetChanged: changes })
  res.json({ ok: true })
})

app.put('/api/heating-settlement/:plant/:period/dispatch/:tenancyId', async (req, res) => {
  await writeData(async (db) => {
    const target = await heatingTargetOf(db, req)
    const closed = await findClosedHeatingSettlement(db, target.plant.id, target.period.key)
    if (!closed) throw new RouteProblem(404, 'Die Heizkostenabrechnung ist nicht abgeschlossen.')
    const dispatch = dispatchOfBody(req, closed, target.period.to)
    await db.transaction((tx) => setDispatch(tx, { kind: 'heatingClosed', id: closed.id }, dispatch, newId))
  })
  res.json({ ok: true })
})

// ---------- Einwendungen des Mieters (#1016) ----------
// Regeln in objections.ts und db/settlementObjections.ts. Je Abrechnung über alle ihre Fassungen: Wer sie wieder öffnet,
// behält die Einwendungen gegen die frühere im Blick.
type ObjectionScope = { versions: Version[]; law: ObjectionLaw }
// Gewerbe, Stellplatz oder Lager: ohne die Frist des § 556 Abs. 3 BGB (§ 578 BGB); ein gelöschtes Mietverhältnis zählt als Wohnraum.
const objectionLaw = (units: readonly Unit[], tenancies: readonly Tenancy[], to: string, state: FederalState | null): ObjectionLaw => ({
  nonResidential: (id) => {
    const t = tenancies.find((x) => x.id === id)
    return t !== undefined && allNonResidential(units, [t], to)
  },
  state,
})
async function objectionLawIn(db: Database, propertyId: string, to: string): Promise<ObjectionLaw> {
  const stock = await readStock(db)
  return objectionLaw(stock.units as readonly Unit[], stock.tenancies as readonly Tenancy[], to, (await readProperties(db)).find((p) => p.id === propertyId)?.state ?? null)
}
async function objectionScope(db: Database, req: Request): Promise<ObjectionScope> {
  const property = await propertyOf(db, req)
  const period = await periodOf(db, req, property)
  const closed = await findClosedSettlement(db, property, period.key)
  const history = await settlementHistory(db, property, period.key)
  return {
    versions: [...(closed ? [{ ...closed, closing: { kind: 'closed' as const, id: closed.id } }] : []), ...history.map((h) => ({ ...h, closing: { kind: 'history' as const, id: h.id } }))],
    law: await objectionLawIn(db, property, period.to),
  }
}
async function heatingObjectionScope(db: Database, req: Request): Promise<ObjectionScope> {
  const { plant, period } = await heatingTargetOf(db, req)
  const closed = await findClosedHeatingSettlement(db, plant.id, period.key)
  const history = await heatingSettlementHistory(db, plant.id, period.key)
  return {
    versions: [...(closed ? [{ ...closed, closing: { kind: 'heatingClosed' as const, id: closed.id } }] : []), ...history.map((h) => ({ ...h, closing: { kind: 'heatingHistory' as const, id: h.id } }))],
    law: await objectionLawIn(db, plant.propertyId, period.to),
  }
}
// Offene Einwendungen eines Objekts für „Demnächst fällig“, samt denen gegen getrennte Heizkostenabrechnungen
const openObjectionsOf = async (db: Database, propertyId: string, units: readonly Unit[], tenancies: readonly Tenancy[], state: FederalState | null): Promise<UpcomingInput['openObjections']> =>
  (await objectionRowsOf(db, await openObjections(db), propertyId, units, tenancies, state)).map(({ status: _status, ...o }) => o)
async function objectionRowsOf(db: Database, found: readonly ObjectionClosing[], propertyId: string, units: readonly Unit[], tenancies: readonly Tenancy[], state: FederalState | null): Promise<TenancyObjection[]> {
  if (found.length === 0) return []
  const rules = await rulesForProperty(db, propertyId)
  const plants = (await readHeatingPlants(db)).filter((p) => p.propertyId === propertyId)
  return found.flatMap((o) => {
    const heating = o.objection.closing.kind === 'heatingClosed' || o.objection.closing.kind === 'heatingHistory'
    const plant = heating ? plants.find((p) => p.id === o.owner) : undefined
    if (heating ? plant === undefined : o.owner !== propertyId) return []
    // Ein anderer Rhythmus nimmt den Zeitraum nicht weg: Der Wechsel ist gesperrt, solange es frühere Abschlüsse gibt.
    const own = periodOfKey(plant ? plantRules(plant, rules) : rules, o.period)
    if (own === null) return []
    const v = objectionView(o.objection, { ...o, closing: o.objection.closing, settlement: null }, objectionLaw(units, tenancies, own.to, state))
    return [{
      id: `openObjection:${v.id}`, date: v.receivedOn, period: plant ? periodContaining(rules, own.to).key : own.key, label: periodLabel(own), tenancyId: v.tenancyId, tenantName: v.tenantName, status: v.status,
      late: objectionLate(v.receivedOn, v.lastDay), ...(plant ? { heating: `${plant.id}|${own.key}` } : {}),
    }]
  })
}
const NO_OBJECTION = 'Diese Einwendung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'
function objectionBody(req: Request, stored: ObjectionValues | null, sentAt: string | null): ObjectionValues {
  const values = objectionValues(bodyObject(req), stored, sentAt, tomorrow(), isCalendarDay)
  if (typeof values === 'string') throw new RouteProblem(400, values)
  return values
}
type ObjectionScopeOf = (db: Database, req: Request) => Promise<ObjectionScope>
async function objectionList(db: Database, req: Request, scopeOf: ObjectionScopeOf): Promise<SettlementObjections> {
  const { versions, law } = await scopeOf(db, req)
  return objectionsView(await readObjections(db), versions, law)
}
// Nur eine Einwendung dieser Abrechnung; eine fremde Kennung ist hier unbekannt.
async function findObjection(db: Database, req: Request, scopeOf: ObjectionScopeOf): Promise<ObjectionScope & { stored: StoredObjection; sentAt: string | null }> {
  const { versions, law } = await scopeOf(db, req)
  const stored = (await readObjections(db)).find((o) => o.id === req.params.id)
  const version = stored && versions.find((v) => v.closing.kind === stored.closing.kind && v.closing.id === stored.closing.id)
  if (!stored || !version) throw new RouteProblem(404, NO_OBJECTION)
  return { stored, sentAt: tenantSentAt(version, stored.tenancyId), versions, law }
}
// Jede Route antwortet mit der ganzen Liste.
const listObjections = (scopeOf: ObjectionScopeOf) => async (req: Request, res: Response): Promise<void> => {
  res.json(await readData((db) => objectionList(db, req, scopeOf)))
}
const addObjection = (scopeOf: ObjectionScopeOf) => async (req: Request, res: Response): Promise<void> => {
  res.status(201).json(await writeData(async (db) => {
    const { versions, law } = await scopeOf(db, req)
    const { tenancyId, receivedOn } = bodyObject(req)
    const to = recipientsOf(versions, law).find((r) => r.tenancyId === tenancyId)
    const version = to && versionFor(to.versions, typeof receivedOn === 'string' ? receivedOn : '')
    if (!version) throw new RouteProblem(409, 'Für diesen Mieter ist kein Versand dieser Abrechnung eingetragen. Tragen Sie erst ein, wann er sie bekommen hat.')
    await insertObjection(db, { id: newId(), tenancyId: to.tenancyId, tenantName: to.tenantName, ...objectionBody(req, null, version.sentAt), closing: version.closing })
    return objectionList(db, req, scopeOf)
  }))
}
const changeObjection = (scopeOf: ObjectionScopeOf) => async (req: Request, res: Response): Promise<void> => {
  res.json(await writeData(async (db) => {
    const { stored, sentAt, versions, law } = await findObjection(db, req, scopeOf)
    const { receivedOn } = bodyObject(req)
    // Ein geänderter Tag kann zu einer anderen Fassung führen. Ist kein Versand mehr eingetragen, bleibt sie an ihrer.
    const moved = typeof receivedOn === 'string' && receivedOn !== stored.receivedOn
      ? versionFor(recipientsOf(versions, law).find((r) => r.tenancyId === stored.tenancyId)?.versions ?? [], receivedOn) : null
    await updateObjection(db, stored, objectionBody(req, stored, moved ? moved.sentAt : sentAt), bodyObject(req), moved?.closing ?? stored.closing)
    return objectionList(db, req, scopeOf)
  }))
}
const deleteObjection = (scopeOf: ObjectionScopeOf) => async (req: Request, res: Response): Promise<void> => {
  res.json(await writeData(async (db) => {
    await removeObjection(db, (await findObjection(db, req, scopeOf)).stored.id)
    return objectionList(db, req, scopeOf)
  }))
}
// Alle Einwendungen eines Mieters, offene und erledigte, für den Verlauf seiner Akte (#1168)
app.get('/api/tenancies/:id/objections', async (req, res) => {
  const out = await readData(async (db) => {
    const stock = await readStock(db)
    const units = stock.units as readonly Unit[], tenancies = stock.tenancies as readonly Tenancy[]
    const tenancy = tenancies.find((t) => t.id === req.params.id)
    const propertyId = tenancy && units.find((u) => u.id === tenancy.unitId)?.propertyId
    if (!tenancy || !propertyId) return null
    const own = await objectionClosings(db, (await readObjections(db)).filter((o) => o.tenancyId === tenancy.id))
    return objectionRowsOf(db, own, propertyId, units, tenancies, (await readProperties(db)).find((p) => p.id === propertyId)?.state ?? null)
  })
  if (!out) return res.status(404).json({ error: NO_TENANCY })
  res.json(out)
})
app.get('/api/settlement/:period/objections', listObjections(objectionScope))
app.post('/api/settlement/:period/objections', addObjection(objectionScope))
app.put('/api/settlement/:period/objections/:id', changeObjection(objectionScope))
app.delete('/api/settlement/:period/objections/:id', deleteObjection(objectionScope))
app.get('/api/heating-settlement/:plant/:period/objections', listObjections(heatingObjectionScope))
app.post('/api/heating-settlement/:plant/:period/objections', addObjection(heatingObjectionScope))
app.put('/api/heating-settlement/:plant/:period/objections/:id', changeObjection(heatingObjectionScope))
app.delete('/api/heating-settlement/:plant/:period/objections/:id', deleteObjection(heatingObjectionScope))

// ---------- Rechnungen (#316, S1-7.1) ----------
// „Rechnung ausstellen“ nach dem Abschluss (Spezifikation 6.3 Nr. 3): für jeden Mieter mit Rechnung, der im Archiv für
// diesen Zeitraum noch keine hat; Ausstellungsdatum ist der Tag. Der eingefrorene Stand bleibt; GET liest die Rechnung
// aus dem Archiv dazu. Was weiter fehlt, steht in `pending`.
app.post('/api/settlement/:period/invoices', async (req, res) => {
  // Durchsicht B1: in einer Transaktion; scheitert ein Mieter, rollt der ganze Vorgang zurück, und nur dann gehen die Dateien weg.
  const written: string[] = []
  const outcome = await writeData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const closed = await findClosedSettlement(db, property, period.key)
    if (!closed) throw new RouteProblem(409, 'Eine Rechnung entsteht erst mit dem Abschluss der Abrechnung. Schließen Sie sie zuerst ab.')
    const stand = openFrozen(closed.settlement) ?? {}
    const frozenStatements: unknown = 'statements' in stand ? stand.statements : undefined
    if (!Array.isArray(frozenStatements)) throw new RouteProblem(409, 'Der eingefrorene Stand dieser Abrechnung nennt keine Mieter. Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab.')
    return transactionRemovingOnRollback(db, written, async (tx) => issueForSettlement(tx, { stock: await readStock(tx), propertyId: property, period, statements: frozenStatements as Statement[], ...issueMoment(), dataDir: DATA_DIR, newId, written, letters: frozenLettersOf(stand) }))
  })
  res.status(outcome.issued.length > 0 ? 201 : 200).json({ issued: outcome.issued, pending: outcome.pending })
})

// Die geltenden Rechnungen eines Mietverhältnisses (R1): Die Stammdaten fragen danach den Grund des Endes der Umsatzsteuer
// (Frage 11), wenn eine Rechnung mit Steuer Monate nach dem Ende umfasst.
app.get('/api/tenancies/:id/invoices', async (req, res) => {
  res.json(await readData((db) => tenancyInvoices(db, String(req.params.id))))
})

const INVOICE_NUMBER = /^[A-Z2-9]{4}-[BHDK]-[0-9]{4}(-[0-9]{2})?-[A-Z2-9]{4}-[0-9]{14}$/
const NO_INVOICE = 'Diese Rechnung gibt es nicht. Bitte laden Sie die Seite neu.'
async function invoiceRow(db: Executor, number: string): Promise<IssuedInvoiceRow | null> {
  if (!INVOICE_NUMBER.test(number)) return null
  return (await readIssuedInvoices(db)).find((r) => r.number === number) ?? null
}

// Das Modell einer ausgestellten Rechnung, wie es im Archiv steht (Plan E8); daraus setzt die Oberfläche die PDF, wenn
// es keine E-Rechnung gibt. `intact` sagt, ob der Fingerabdruck noch passt.
app.get('/api/invoices/:number/model', async (req, res) => {
  const found = await readData(async (db) => {
    const row = await invoiceRow(db, String(req.params.number))
    return row ? { row, docs: await invoiceDocuments(db, row.number) } : null
  })
  if (!found) return res.status(404).json({ error: NO_INVOICE })
  const { row, docs } = found
  const model = JSON.parse(row.model) as InvoiceModel
  // E-Rechnung: die abgelegte XML zurückgelesen; fehlt sie, gibt es keine lesbare Fassung (409), nie eine aus dem Modell
  const xmlFile = docs.find((d) => d.kind === 'e-rechnung')?.file ?? null
  const xmlPath = xmlFile === null ? null : documentPath(DATA_DIR, xmlFile)
  if (row.eInvoice && (!xmlPath || !fs.existsSync(xmlPath))) return res.status(409).json({ error: 'Die E-Rechnung dieser Rechnung fehlt im Ordner der Dokumente.' })
  const view = invoiceView(model, row.eInvoice && xmlPath ? fs.readFileSync(xmlPath) : null)
  res.json({ number: row.number, eInvoice: row.eInvoice, intact: modelFingerprint(row.model) === row.fingerprint, hasPdf: docs.some((d) => d.kind === 'rechnung'), view, model })
})

// Die lesbare Fassung als PDF (Plan E8): Die Oberfläche setzt sie aus der zurückgelesenen XML bzw. dem Modell und legt
// sie hier ab, einmal je Rechnung, gesperrt wie die Rechnung. Nur eine PDF wird angenommen.
app.post('/api/invoices/:number/pdf', express.raw({ type: 'application/pdf', limit: DOCUMENT_MAX_BYTES }), async (req, res) => {
  const body: unknown = req.body
  if (!Buffer.isBuffer(body) || body.length < 5 || body.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return res.status(400).json({ error: 'Erwartet wird die lesbare Fassung der Rechnung als PDF.' })
  }
  const number = String(req.params.number)
  const result = await writeData(async (db) => {
    const row = await invoiceRow(db, number)
    if (!row) return 'missing' as const
    if ((await invoiceDocuments(db, number)).some((d) => d.kind === 'rechnung')) return 'exists' as const
    const model = JSON.parse(row.model) as InvoiceModel
    const id = newId()
    const file = documentFileName(id, `Rechnung ${number}.pdf`)
    const tenancy = (await readStock(db)).tenancies.find((t) => t.id === row.tenancyId)
    fs.mkdirSync(documentsDir(DATA_DIR), { recursive: true })
    const target = path.join(documentsDir(DATA_DIR), file)
    fs.writeFileSync(target, body)
    // Scheitert die Zeile, geht die Datei wieder weg (D1): eine Datei ohne Zeile nennt kein Backup und keine Ansicht.
    try {
      await insertInvoiceDocument(db, {
        id, kind: 'rechnung', file, content: body, mimeType: 'application/pdf', number, propertyId: row.propertyId,
        st: { tenancyId: row.tenancyId, unitId: tenancy?.unitId ?? null, tenantName: model.tenantName, unitName: model.premises },
        issuedOn: model.issuedOn, at: new Date().toISOString(), title: `Rechnung ${number}`,
      })
    } catch (e) {
      fs.rmSync(target, { force: true })
      throw e
    }
    return 'ok' as const
  })
  if (result === 'missing') return res.status(404).json({ error: NO_INVOICE })
  if (result === 'exists') return res.status(409).json({ error: 'Die lesbare Fassung dieser Rechnung ist schon abgelegt.' })
  res.status(201).json({ ok: true })
})

// Rechnung als ZIP: die E-Rechnung (XML, maßgeblich) und die lesbare PDF, soweit abgelegt.
app.get('/api/invoices/:number/zip', async (req, res) => {
  const number = String(req.params.number)
  const files = await readData(async (db) => {
    if (!(await invoiceRow(db, number))) return null
    return invoiceDocuments(db, number)
  })
  if (!files) return res.status(404).json({ error: NO_INVOICE })
  const present = files.flatMap((f) => {
    const full = f.file === null ? null : documentPath(DATA_DIR, f.file)
    return full && fs.existsSync(full) ? [{ full, name: f.kind === 'e-rechnung' ? `E-Rechnung ${number}.xml` : `Rechnung ${number}.pdf` }] : []
  })
  // D2: Eine Rechnung bis 250,00 € ohne E-Rechnung ist erst mit der lesbaren Fassung eine Datei; vorher kein leeres ZIP.
  if (present.length === 0) return res.status(409).json({ error: `Die lesbare Fassung der Rechnung Nr. ${number} ist noch nicht abgelegt. Öffnen Sie die Seite Abrechnung dieses Zeitraums, dann legt Mietfuchs sie ab, und laden Sie die Rechnung danach erneut herunter.` })
  const out = createZip()
  for (const f of present) out.addBufferFile(f.full, f.name)
  res.set('Content-Disposition', `attachment; filename="Rechnung-${number}.zip"`)
  await sendZip(res, out)
})

// Frühere Abschlüsse eines Zeitraums (#56, Teil 2): was beim Wiederöffnen beiseitegelegt wurde,
// der zuletzt wiedergeöffnete zuerst. Der gültige Stand steht nicht darin, den liefert
// GET /api/settlement/:period.
app.get('/api/settlement/:period/history', async (req, res) => {
  res.json(await readData(async (db) => {
    const property = await propertyOf(db, req)
    // K5 der Durchsicht von #759: auch frühere Stände durch `openFrozen`, sonst läse die Seite einen neueren still falsch.
    return (await settlementHistory(db, property, (await periodOf(db, req, property)).key)).map((h) => ({ ...h, settlement: openFrozen(h.settlement) }))
  }))
})

// ---------- Nachberechnung zu einer Abrechnung unter Vorbehalt (#1021) ----------

async function supplementScope(db: Database, req: Request) {
  const property = await propertyOf(db, req)
  const period = await periodOf(db, req, property)
  const stock = await readStock(db)
  const allClosed: readonly StoredClosedSettlement[] = stock.closedSettlements
  const closed = allClosed.find((c) => c.propertyId === property && c.period === period.key)
  if (!closed) throw new RouteProblem(404, 'Abrechnung ist nicht abgeschlossen.')
  return { property, period, stock, closed, supplements: supplementsOfClosed(stock, closed.id) }
}
type SupplementScope = Awaited<ReturnType<typeof supplementScope>>
function supplementsAnswer(scope: SupplementScope): SupplementsAnswer {
  const { period, closed, supplements } = scope
  const reservations = reservationsIn(closed.settlement)
  const deadline = settlementDeadline(period)
  return {
    reservations, open: openReservations(reservations, supplements.map((x) => x.stand)), deadline, deadlinePassed: today() > deadline,
    supplements: supplements.map((x, k) => { const keep = supplementKeep(scope, k + 1); return { id: x.id, createdAt: x.createdAt, sentAt: x.sentAt, stand: x.stand, ...(keep === null ? {} : { keep }) } }),
  }
}
// Zahlungen und Raten nennen die Nachberechnung über ihre Nummer; die nächste bekäme dieselbe und erbte sie.
function supplementKeep({ property, period, stock }: SupplementScope, n: number): string | null {
  const key = supplementDesignation(property, period.key, n)
  const paid = (stock.payments as readonly Payment[]).filter((p) => p.designatedSettlement === key).length
  const plans = (stock.installmentPlans ?? []).filter((p) => p.designation === key).length
  if (paid + plans === 0) return null
  const what = [...(paid > 0 ? [paid === 1 ? '1 Zahlung' : `${paid} Zahlungen`] : []), ...(plans > 0 ? [plans === 1 ? 'eine Ratenvereinbarung' : `${plans} Ratenvereinbarungen`] : [])]
  return `Dieser Nachberechnung ${paid + plans === 1 ? 'ist' : 'sind'} ${andList(what)} zugeordnet, deshalb lässt sie sich nicht löschen. Ordnen Sie die Zahlung zuerst anders zu bzw. löschen Sie die Ratenvereinbarung.`
}
function replacesOf(value: unknown): Record<string, string> {
  if (value === undefined || value === null) return {}
  const entries: [string, unknown][] = typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [['', null]]
  return Object.fromEntries(entries.map(([id, old]): [string, string] => {
    if (typeof old !== 'string') throw new RouteProblem(400, 'Die Zuordnung der neuen zu den entfallenen Kosten ist unlesbar. Bitte laden Sie die Seite neu.')
    return [id, old]
  }))
}
// Rechnet die Nachberechnung aus dem Rumpf: `categories`, `receivedOn` (Eingang der Unterlagen, darf fehlen), `claimLate`,
// `replaces` (bestätigte Zuordnung neuer zu entfallenen Positionen, zählt nur nach der Frist).
async function computeSupplement(db: Database, req: Request, scope: SupplementScope): Promise<SupplementPreview> {
  const { property, period, stock, closed, supplements } = scope
  const body = bodyObject(req)
  const reservations = reservationsIn(closed.settlement)
  const categories = parseReservations(body.categories)
  if (categories === null || categories.length === 0) throw new RouteProblem(400, 'Wählen Sie mindestens eine Kostenart für die Nachberechnung.')
  const foreign = categories.filter((c) => !reservations.includes(c))
  if (foreign.length > 0) throw new RouteProblem(400, `Diese Abrechnung wurde nicht mit Vorbehalt für ${quotedCategories(foreign)} abgeschlossen. Ohne Vorbehalt gibt es dazu keine Nachberechnung.`)
  const received: unknown = body.receivedOn
  if (received !== undefined && received !== null && received !== '' && (typeof received !== 'string' || !isCalendarDay(received))) throw new RouteProblem(400, 'Bitte geben Sie an, wann die Unterlagen eingegangen sind.')
  const receivedOn = typeof received === 'string' && received !== '' ? received : null
  if (receivedOn !== null && receivedOn > tomorrow()) throw new RouteProblem(400, 'Der Eingang der Unterlagen liegt nach heute.')
  const replaces = replacesOf(body.replaces)
  const day = today()
  const current = settlementOf(stock, property, period, day)
  const letters = await openLetters(db, current, { propertyId: property, period: period.key }, stock)
  const result = supplementOf({
    frozen: closed.settlement, earlier: supplements.map((x) => x.stand), current, letters, categories,
    title: `Betriebskostenabrechnung ${periodLabel(period)}`, period: periodLabel(period), deadline: settlementDeadline(period), today: day,
    heatingItems: stock.costItems,
    receivedOn, claimLate: body.claimLate === true, replaces, sentAtOf: (id) => tenantSentAt(closed, id),
  })
  if (typeof result === 'string') throw new RouteProblem(409, result)
  return result
}
async function supplementById(db: Database, req: Request) {
  const scope = await supplementScope(db, req)
  const stored = scope.supplements.find((x) => x.id === req.params.id)
  if (!stored) throw new RouteProblem(404, 'Diese Nachberechnung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  return { ...scope, stored }
}
const supplementsNow = async (db: Database, req: Request) => supplementsAnswer(await supplementScope(db, req))

app.get('/api/settlement/:period/supplements', async (req, res) => {
  res.json(await readData((db) => supplementsNow(db, req)))
})
app.post('/api/settlement/:period/supplements/preview', async (req, res) => {
  res.json(await readData(async (db) => {
    const scope = await supplementScope(db, req)
    const preview = await computeSupplement(db, req, scope)
    if (preview.stand.statements.every((s) => s.rows.every((r) => r.differenceCents === 0))) return preview
    // #1373: woher der Unterschied kommt. Nur in der Vorschau; Beträge und Marke hängen nicht daran.
    const then = await replaysOf(db, { table: 'closed_settlements', id: scope.closed.id }, scope.supplements, scope.property, (s) => settlementOf(s, scope.property, scope.period))
    const cause = supplementCause(preview.stand, then.replays, scope.supplements.map((x) => x.stand))
    return cause === undefined ? preview : { ...preview, cause: { ...cause, ...(cause.kind === 'unknown' && then.tooMany ? { unknownReason: 'tooManyChanges' as const } : {}) } }
  }))
})
app.post('/api/settlement/:period/supplements', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    const scope = await supplementScope(db, req)
    const { stand, token } = await computeSupplement(db, req, scope)
    // Eingefroren wird nur, was das Fenster gezeigt hat.
    if (bodyObject(req).token !== token) throw new RouteProblem(409, 'Die Zahlen haben sich inzwischen geändert. Angelegt wurde nichts. Bitte prüfen Sie die Nachberechnung noch einmal.')
    await insertSupplement(db, { id: newId(), closedId: scope.closed.id, createdAt: serverNow().toISOString(), stand }, APP_VERSION)
    return supplementsNow(db, req)
  }))
})
app.put('/api/settlement/:period/supplements/:id', async (req, res) => {
  const sentAt = sentAtOf(req)
  if (sentAt === false) return res.status(400).json({ error: SENT_AT_INVALID })
  res.json(await writeData(async (db) => {
    const { stored, period } = await supplementById(db, req)
    checkSentAt(sentAt, stored.sentAt, period.to)
    await setSupplementSentAt(db, stored.id, sentAt)
    return supplementsNow(db, req)
  }))
})
app.delete('/api/settlement/:period/supplements/:id', async (req, res) => {
  res.json(await writeData(async (db) => {
    const { stored, ...scope } = await supplementById(db, req)
    const { supplements } = scope
    if (stored.sentAt !== null) throw new RouteProblem(409, 'Diese Nachberechnung ist als versendet eingetragen und bleibt deshalb erhalten. Stimmt das Datum nicht, leeren Sie es zuerst.')
    // Eine spätere rechnet auf dieser weiter.
    if (supplements.at(-1)?.id !== stored.id) throw new RouteProblem(409, 'Löschen lässt sich nur die letzte Nachberechnung, denn die späteren rechnen auf ihr weiter.')
    const keep = supplementKeep(scope, supplements.length)
    if (keep !== null) throw new RouteProblem(409, keep)
    await removeSupplement(db, stored.id)
    return supplementsNow(db, req)
  }))
})

// Wieder öffnen: Der Stand wandert in den Verlauf, es gilt wieder die laufende Berechnung (#56).
app.delete('/api/settlement/:period/close', async (req, res) => {
  const gefunden = await writeData(async (db) => {
    const property = await propertyOf(db, req)
    const periodKey = (await periodOf(db, req, property)).key
    // #1021: Die Nachberechnung bezieht sich auf genau diesen Stand.
    const closed = await findClosedSettlement(db, property, periodKey)
    if (closed && (await readSupplements(db)).some((x) => x.closedId === closed.id)) {
      throw new RouteProblem(409, REOPEN_WITH_SUPPLEMENT)
    }
    // #1013: Mit dem Wiederöffnen fallen die Buchungen der Aufrechnung im selben Vorgang weg.
    return reopenSettlement(db, property, periodKey, newId(), async (tx, stand) => {
      await unfreezeFuelCarries(tx, stand)
      await dropOffsetPayments(tx, letterDoc(periodKey, { propertyId: property }))
    })
  })
  if (!gefunden) return res.status(404).json({ error: 'Abrechnung ist nicht abgeschlossen.' })
  res.json({ ok: true })
})

// Verbrauch über den Zeitraum der Abrechnung (#208): Die Zähler-Seite zeigt denselben Zeitraum.
app.get('/api/consumption/:period', async (req, res) => {
  res.json(await readData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    const stock = await readStock(db)
    // Der Tag gehört in den Schlüssel: Der Hinweis auf eine Ablesung in der Zukunft hängt an heute.
    const day = today()
    return consumptionOfStock(stock, property, period, day)
  }))
})

// Bericht „Verbrauch je Wohnung“ (#1147): derselbe Verbrauch je Wohnung und Zählerart, daneben der Zeitraum davor.
app.get('/api/unit-consumption/:period', async (req, res) => {
  res.json(await readData(async (db) => {
    const property = await propertyOf(db, req)
    const period = await periodOf(db, req, property)
    return unitConsumptionOfStock(await readStock(db), property, period, today())
  }))
})

// Mietkonto: Soll/Ist je Monat und Mietverhältnis im **Kalenderjahr** (#208, Entwurf 3.11), auch bei
// einem Objekt mit anderem Rhythmus. Es liest keine Kostenposition, der Zeitraum dient nur dem Jahr. Die
// Abrechnungen des Objekts (Grenzen, Frist, Versand, eingefrorene Anrechnung) kommen für die Abrechnungsreife mit
// (#281 E5, ledgerStatements.ts); calc.ts liest den Speicher nicht selbst.
// Schnappschuss und Optionen des Mietkontos eines Kalenderjahrs, eine Stelle für die Ansicht und „als bezahlt erfassen“.
async function ledgerInputOf(db: Database, req: Request, year: number, asOf: string = today()): Promise<{ snapshot: Snapshot, options: LedgerOptions & { asOf: string }, stock: Stock, property: string }> {
  return ledgerInputFor(await readStock(db), await propertyOf(db, req), year, asOf)
}
// Dasselbe ohne Anfrage, für „Demnächst fällig“ und die Kalenderdatei je Objekt (#1036).
function ledgerInputFor(stock: Stock, property: string, year: number, asOf: string): { snapshot: Snapshot, options: LedgerOptions & { asOf: string }, stock: Stock, property: string } {
  const span = calendarYearPeriod(year)
  // #651: aus dem Ausschnitt des Objekts (propertyMemo.ts), derselbe Schnappschuss wie aus dem ganzen Bestand, ohne je
  // Anfrage alle Ablesungen und Zahlungen der Installation zu durchsuchen.
  const snapshot = snapshotFor(propertySliceOf(stock, property), property, span)
  // Ausdrücklich als Abschlüsse der Datenbank gelesen (der Bestand führt sie zugleich als Quelle des Schnappschusses),
  // dieselbe Stelle wie Rückstand und Ausgleich (`ledgerStatementsOfYear`).
  const statements = ledgerStatementsOfYear(stock, snapshot, property, span)
  return { snapshot, options: { asOf, statements }, stock, property }
}
const ledgerYearOf = (req: Request): number => {
  const year = Number(req.params.year)
  if (!Number.isInteger(year)) throw new RouteProblem(400, 'Ungültiges Jahr')
  return year
}

app.get('/api/rentledger/:year', async (req, res) => {
  const year = ledgerYearOf(req)
  res.json(await readData(async (db) => {
    // #651: gemerkt am Ausschnitt des Objekts (propertyMemo.ts), rechnet wie `ledgerInputOf`; ein Schreiben an einem
    // anderen Objekt lässt das Mietkonto stehen. Ein `readStock` für Schnappschuss und Abschlüsse zugleich.
    const stock = await readStock(db)
    return rentLedgerOfStock(stock, await propertyOf(db, req), year, today())
  }))
})

// Leerstand und Mietausfall je Objekt und Jahr (#1108, vacancy.ts): Leerstand je Einheit nach der Regel der Belegung,
// entgangene Kaltmiete als Schätzung, Rückstand aus demselben Mietkonto wie die Route darüber. Nur lesend;
// `format=csv` die Datei. Ohne lesbaren Einzug lehnt der Bericht mit dem Satz ab (`vacancyReport`, #1374): Die Wohnung
// stünde sonst als leer da.
app.get('/api/vacancy/:year', async (req, res) => {
  const year = ledgerYearOf(req)
  const day = today()
  if (year < 1950 || year > Number(day.slice(0, 4))) throw new RouteProblem(400, 'Das Jahr liegt in der Zukunft oder ist ungültig.')
  const format: unknown = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  // In der Schlange nur lesen; gerechnet wird danach, damit Leerstand und Mietkonto andere Anfragen nicht aufhalten (wie #1100)
  const { stock, propertyId } = await readData(async (db) => ({ propertyId: await propertyOf(db, req), stock: await readStock(db) }))
  const property = stock.properties.find((p) => p.id === propertyId)
  if (!property) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  let ledger: RentLedger | { error: string }
  try {
    ledger = rentLedgerOfStock(stock, propertyId, year, day)
  } catch (e) {
    if (!(e instanceof TenancyStartMissing)) throw e
    ledger = { error: e.message }
  }
  const report = vacancyReport({ property, units: stock.units, tenancies: stock.tenancies, year, today: day, ledger })
  if (format === 'csv') {
    res.attachment(vacancyFilename(report))
    return res.type('text/csv; charset=utf-8').send(vacancyCsv(report))
  }
  res.json(report)
})

// Auszug des Mietkontos und Zahlungserinnerung für ein Mietverhältnis (#696): nur lesend, aus demselben Schnappschuss und
// denselben Optionen wie die Ansicht. Die Erinnerung nimmt die offenen Monate immer aus der Ansicht des laufenden Jahres:
// Nur sie zählt jede Zahlung bis heute (ein vergangenes Jahr steht zum 31.12.). Gespeichert wird nichts.
// `now`: dieselbe Ansicht im laufenden Jahr, bei diesem selbst dieselbe.
const statementSourcesOf = async (db: Database, req: Request, year: number) => statementSourcesFor(db, await propertyOf(db, req), year)
// Dasselbe ohne Anfrage, für die Schnittstelle (#1244)
async function statementSourcesFor(db: Database, property: string, year: number) {
  const stock = await readStock(db)
  const view = ledgerInputFor(stock, property, year, today())
  const currentYear = Number(view.options.asOf.slice(0, 4))
  const now = currentYear === year ? view : ledgerInputFor(stock, property, currentYear, view.options.asOf)
  // Zahlungen aus einer Verrechnung der Kaution tragen `fromDeposit` wie in der Liste der Zahlungen (gelesen aus dem
  // Verweis der Buchung; Berechnung und Schnappschuss sehen es nicht), damit der Auszug „aus der Kaution“ sagt.
  const bound = new Set((await readDepositEntries(db)).flatMap((e) => (e.paymentId ? [e.paymentId] : [])))
  // #1013, Durchsicht D-S1: Buchungen aus der Aufrechnung im Anschreiben tragen den Zeitraum der Abrechnung.
  return { year, view, now, bound, offsetDocs: await offsetPaymentDocs(db) }
}
// Je Mietverhältnis der Auszug oder `null`, wenn es ihn in diesem Objekt nicht gibt; was alle gemeinsam haben, nur einmal.
function statementViews({ year, view, now, bound, offsetDocs }: Awaited<ReturnType<typeof statementSourcesOf>>): (tenancyId: string) => RentStatementView | null {
  const shared = statementShared(view.snapshot, view.options)
  const nowShared = now === view ? shared : statementShared(now.snapshot, now.options)
  const rules = rulesOf(view.stock.properties.find((p) => p.id === view.property))
  const offsetLabel = (paymentId: string): string | null => {
    const doc = offsetDocs.get(paymentId)
    const key = doc === undefined ? null : parsePeriodKey(doc.slice(doc.lastIndexOf(':') + 1))
    const period = key === null ? null : periodOfKey(rules, key)
    return period === null ? null : periodLabel(period)
  }
  const returns = new Set(view.snapshot.payments.filter((p) => p.amountCents < 0).map((p) => p.id))
  const mark = <P extends { paymentId: string; cents: number }>(p: P): P & { fromDeposit?: true, fromOffset?: string, rebooked?: true } => {
    if (p.cents > 0 && returns.has(p.paymentId)) return { ...p, rebooked: true as const }
    const label = offsetLabel(p.paymentId)
    return bound.has(p.paymentId) ? { ...p, fromDeposit: true as const } : label !== null ? { ...p, fromOffset: label } : p
  }
  // Integrationsdurchsicht 0.21 S1: Was sich mit nachgezahlten Vorauszahlungen aus Abrechnungen ausgleicht (#790,
  // `rentArrearsOffsetCents`), verrechnet die Erinnerung und fordert es nicht (Durchsicht S-c). Aus denselben
  // offenen Posten wie `GET /api/settlement-claims` (derselbe Schlüssel im Gedächtnis des Bestands).
  const claims = claimsViewOf(now.stock, now.property, now.options.asOf)
  const deposited = view.snapshot.payments.filter((p) => bound.has(p.id) && isRentPayment(p) && p.date.startsWith(`${year}-`))
  return (tenancyId) => {
    const statement = rentStatement(view.snapshot, tenancyId, view.options, shared)
    if (statement === null) return null
    const current = now === view ? statement : rentStatement(now.snapshot, tenancyId, now.options, nowShared)
    const marked = { ...statement, months: statement.months.map((mo) => ({ ...mo, payments: mo.payments.map(mark), laterPayments: mo.laterPayments.map(mark) })) }
    const depositRentCents = deposited.filter((p) => p.tenancyId === tenancyId).reduce((a, p) => a + p.amountCents, 0)
    const totalCents = current?.openTotalCents ?? 0
    const offsets = claims.claims.filter((c) => c.tenancyId === tenancyId && (c.rentArrearsOffsetCents ?? 0) > 0)
    const offsetCents = Math.min(totalCents, offsets.reduce((a, c) => a + (c.rentArrearsOffsetCents ?? 0), 0))
    const creditCents = offsets.reduce((a, c) => a + Math.max(0, -c.openCents), 0)
    const arrearsOffset = offsetCents > 0 ? { cents: offsetCents, labels: offsets.map((c) => c.label), remainingCents: totalCents - offsetCents, creditCents: Math.max(creditCents, offsetCents) } : null
    return { statement: marked, depositRentCents, reminder: { asOf: view.options.asOf, open: current?.open ?? [], totalCents, ...(current?.rentGap ? { rentGap: current.rentGap } : {}), ...(arrearsOffset ? { arrearsOffset } : {}) } }
  }
}
app.get('/api/rentledger/:year/statement/:tenancyId', async (req, res) => {
  const year = ledgerYearOf(req)
  const view = await readData(async (db) => statementViews(await statementSourcesOf(db, req, year))(String(req.params.tenancyId)))
  if (view === null) throw new RouteProblem(404, 'Dieses Mietverhältnis gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  res.json(view)
})
// Dieselben Auszüge für alle Mietverhältnisse des Objekts in einer Antwort, für die Akten von Wohnung und Objekt (#1168);
// `?unit=` nur die einer Einheit und ihrer Zimmer. In der Schlange nur lesen, gerechnet wird danach.
app.get('/api/rentledger/:year/statements', async (req, res) => {
  const year = ledgerYearOf(req)
  const unit: unknown = req.query.unit
  const sources = await readData((db) => statementSourcesOf(db, req, year))
  const viewOf = statementViews(sources)
  const { tenancies, units } = sources.view.snapshot
  const wanted = typeof unit === 'string' && unit !== '' ? new Set(units.filter((u) => u.id === unit || u.parentUnitId === unit).map((u) => u.id)) : null
  res.json(tenancies.filter((t) => wanted === null || wanted.has(t.unitId)).flatMap((t) => viewOf(t.id) ?? []))
})

// Für die Schnittstelle (#1244): was Mietkonto, offene Posten, Forderungen und Raten eines Objekts zeigen, aus einem Bestand
// und mit einem Stichtag. In der Schlange nur lesen, gerechnet wird danach.
async function ledgerAccounts(property: string, year: number): Promise<LedgerAccounts> {
  const sources = await readData((db) => statementSourcesFor(db, property, year))
  const { stock, options: { asOf } } = sources.now
  return {
    asOf,
    ledger: rentLedgerOfStock(stock, property, Number(asOf.slice(0, 4)), asOf),
    statementOf: statementViews(sources),
    settlements: claimsViewOf(stock, property, asOf),
    claims: tenantClaimsOf(stock, property, asOf),
    plans: installmentViewsFor({ ...installmentContextFor(stock, property, asOf), plans: plansAt(stock, property, asOf) }),
  }
}
// Zog ein Mietverhältnis in ein anderes Objekt um, bleibt die Vereinbarung über eine Nachzahlung bei der Abrechnung, wie die
// Nachzahlung selbst (`settlementClaimsView`); alles andere geht mit dem Mietverhältnis.
function plansAt(stock: Stock, property: string, asOf: string): InstallmentPlan[] {
  const homeOf = new Map((stock.units as readonly Unit[]).map((u) => [u.id, u.propertyId]))
  const own = new Set(stock.tenancies.filter((t) => homeOf.get(t.unitId) === property).map((t) => t.id))
  return plansToShow(stock, asOf).filter((p) => (settledAt(p, stock) ?? (own.has(p.tenancyId) ? property : null)) === property)
}
const settledAt = (p: InstallmentPlan, stock: Stock): string | null => (p.subject !== 'settlement' || p.designation === undefined ? null
  : stock.properties.find((x) => p.designation?.startsWith(`objekt:${x.id}|`))?.id ?? stock.heatingPlants.find((x) => p.designation?.startsWith(`anlage:${x.id}|`))?.propertyId ?? null)

// Die offenen Posten eines Objekts am Tag `asOf`, eine Stelle für die Route und die Zahlungserinnerung zur Miete.
// Der Tag gehört in den Schlüssel: Die nicht angerechneten gezahlten Vorauszahlungen zählen bis heute (#790).
// #988: Posten mit einer Ratenvereinbarung tragen sie samt dem überfälligen Teil (`withInstallments`).
const claimsViewOf = (stock: Stock, property: string, asOf: string): SettlementClaims =>
  onStock(stock, `claims:${property}:${asOf}`, (): SettlementClaims => {
    const view = settlementClaimsView({ ...withLaterPrepayments(stock, asOf), rentArrears: ledgerFactsOfStock(stock, asOf).arrears }, property, claimsLedgerOf(stock, asOf))
    return { ...view, claims: withInstallments(view.claims, plansToShow(stock, asOf), asOf) }
  })

// ---------- Ratenvereinbarung (#988) ----------
// Je Mietverhältnis eine Stundung über eine Nachzahlung oder einen Mietrückstand (db/installments.ts prüft, installments.ts
// rechnet den Stand). Gelistet je Objekt, Stand heute.
type InstallmentContext = { stock: Stock; property: string; asOf: string; snapshot: Snapshot; claims: SettlementClaims; tenantClaims: readonly TenantClaimView[]; plans: InstallmentPlan[] }
async function installmentContextOf(db: Database, req: Request, asOf: string = today()): Promise<InstallmentContext> {
  return installmentContextFor(await readStock(db), await propertyOf(db, req), asOf)
}
function installmentContextFor(stock: Stock, property: string, asOf: string): InstallmentContext {
  const snapshot = snapshotFor(stock, property, calendarYearPeriod(Number(asOf.slice(0, 4))))
  const ids = new Set(snapshot.tenancies.map((t) => t.id))
  // #1036: die sonstigen Forderungen, dieselbe gemerkte Ansicht wie GET /api/tenant-claims.
  // Auch die mit unlesbarem Tag (#1395), damit ihre Raten nicht als erledigt gelten; vereinbaren lässt sich darüber nichts Neues.
  const tenantClaims = everyClaim(onStock(stock, `tenantClaims:${property}`, () => tenantClaimsView(stock, property)))
  return { stock, property, asOf, snapshot, claims: claimsViewOf(stock, property, asOf), tenantClaims, plans: plansToShow(stock, asOf).filter((p) => ids.has(p.tenancyId)) }
}
function installmentViewsFor(ctx: InstallmentContext): InstallmentPlanView[] {
  const ledger = ledgerInputFor(ctx.stock, ctx.property, Number(ctx.asOf.slice(0, 4)), ctx.asOf)
  const openCache = new Map<string, Map<string, number>>()
  return withStoredDays(ctx.stock, planViews(ctx.plans, {
    today: ctx.asOf,
    claims: ctx.claims.claims,
    tenantClaims: ctx.tenantClaims,
    slicesOf: (id) => rentSlicesOf(ctx.snapshot, id),
    trackedOf: (id) => trackedTenancyOf(ctx.snapshot, id),
    openOf: (id) => {
      let m = openCache.get(id)
      if (!m) { m = rentOpenByMonth(ledger.snapshot, id, ledger.options); openCache.set(id, m) }
      return m
    },
    viaStatementOf: (id) => rentViaStatementByMonth(ledger.snapshot, id, ledger.options),
    assignedOf: (id) => [...ctx.stock.payments, ...ctx.stock.claimPayments].flatMap((p) => {
      const designation = p.designatedSettlement ?? p.designatedClaim
      return p.tenancyId === id && designation ? [{ date: p.date, cents: p.amountCents, designation }] : []
    }),
    names: (id) => {
      const t = ctx.snapshot.tenancies.find((x) => x.id === id)
      return { tenantName: t?.tenantName ?? '-', unitName: ctx.snapshot.units.find((u) => u.id === t?.unitId)?.name ?? '-' }
    },
  }))
}
// Was sich für ein Mietverhältnis vereinbaren lässt: offene Nachzahlungen ohne Vereinbarung, Monate mit mahnfähigem
// Rückstand heute, die in keiner Vereinbarung stehen (dieselbe Zahl wie die Zahlungserinnerung, `rentStatement`), und
// seit #1036 offene sonstige Forderungen ohne Vereinbarung (nicht abgelöst). Ein Mietrückstand aus einem anderen Programm
// (`arrears`) nur, wenn er Zahlungen annimmt (#1119): sonst bucht Mietfuchs nichts darauf, und das erste Mietkonto löst ihn ab.
async function installmentOptionsOf(db: Database, req: Request, tenancyId: string, exceptId: string | null): Promise<InstallmentOptions> {
  const ctx = await installmentContextOf(db, req)
  if (!ctx.snapshot.tenancies.some((t) => t.id === tenancyId)) throw new RouteProblem(404, 'Dieses Mietverhältnis gibt es in diesem Objekt nicht (mehr). Bitte laden Sie die Seite neu.')
  const own = ctx.plans.filter((p) => p.tenancyId === tenancyId && p.id !== exceptId)
  const ledger = await ledgerInputOf(db, req, Number(ctx.asOf.slice(0, 4)))
  const statement = rentStatement(ledger.snapshot, tenancyId, ledger.options)
  const taken = new Set(own.flatMap((p) => (p.months ?? []).map((m) => m.month)))
  return {
    settlements: ctx.claims.claims
      .filter((c) => c.tenancyId === tenancyId && c.openCents > 0 && !own.some((p) => p.subject === 'settlement' && p.designation === c.designation))
      .map((c) => ({ designation: c.designation, label: c.label, openCents: c.openCents })),
    months: (statement?.open ?? []).filter((m) => m.openCents > 0 && !taken.has(m.month)).map((m) => ({ month: m.month, cents: m.openCents })),
    claims: ctx.tenantClaims
      .filter((c) => c.tenancyId === tenancyId && c.openCents > 0 && !c.superseded && !c.dateUnreadable && takesPayment(c) && !own.some((p) => p.subject === 'claim' && p.designation === c.designation))
      .map((c) => ({ designation: c.designation, label: c.label, openCents: c.openCents, ...(c.kind === 'arrears' ? { arrears: true as const } : {}) })),
  }
}
app.get('/api/installment-plans', async (req, res) => {
  res.json(await readData(async (db) => installmentViewsFor(await installmentContextOf(db, req))))
})
// #1094 (Durchsicht Leistung, Datum): Vorschlag für „Zahlung erfassen“ einer fälligen Rate, auf Anfrage. Der Tag kommt
// vom Browser (`localToday`), denn dort entscheidet die Oberfläche „fällig“ und belegt das Datum der Zahlung vor; der
// Server nimmt ihn nur bis einen Tag neben seinem eigenen (der Browser kann in einer anderen Zeitzone stehen), sonst rechnete er mit einem beliebigen Stichtag.
const DAY_MS = 86_400_000
function proposalDayOf(value: unknown): string {
  const day = isCalendarDay(value) ? value : null
  if (day === null || Math.abs(Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) > DAY_MS) {
    throw new RouteProblem(400, 'Das Datum dieses Rechners weicht vom Datum des Servers ab. Bitte prüfen Sie die Uhrzeit und laden Sie die Seite neu.')
  }
  return day
}
app.get('/api/installment-plans/:id/rates/:index/proposal', async (req, res) => {
  const day = proposalDayOf(req.query.today)
  res.json(await readData(async (db) => {
    const ctx = await installmentContextOf(db, req, day)
    const plan = ctx.plans.find((p) => p.id === req.params.id)
    const rate = Number(req.params.index)
    if (!plan || !Number.isInteger(rate) || rate < 0 || rate >= plan.rates.length) throw new RouteProblem(404, 'Diese Rate gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    const ledger = await ledgerInputOf(db, req, Number(day.slice(0, 4)), day)
    // Mit dem ganzen Objekt rechnen (Integrationsdurchsicht M1): Der Beginn der Erfassung hängt an den Zahlungen aller
    // Mieter (`recordingStart`, `objectStartsLater` in rentAllocation.ts); auf ein Mietverhältnis eingegrenzt fielen ältere
    // Monate der Vereinbarung heraus. Die Route rechnet auf Anfrage nur diese eine Vereinbarung.
    const own = ledger.snapshot
    const proposal = rateProposalOf(plan, {
      today: day,
      claims: ctx.claims.claims,
      slicesOf: (id) => rentSlicesOf(ctx.snapshot, id),
      trackedOf: (id) => trackedTenancyOf(ctx.snapshot, id),
      openOf: (id) => rentOpenByMonth(own, id, ledger.options),
    }, rate, (extra) => {
      const trial: Snapshot = {
        ...own,
        // Die Tilgung ordnet nach Datum, dann Gutschriften zuerst, Verrechnungen zuletzt, dann Kennung. Alle Vorschläge
        // tragen denselben Tag, sind positiv und keine Verrechnung; untereinander entscheidet also die Kennung, und die
        // Nummer mit führenden Nullen hält ihre Folge auch ab zehn Zahlungen (`vorschlag-0010` nach `vorschlag-0009`).
        // Gegenüber echten Zahlungen desselben Tages stehen sie wie eine neue Zahlung mit zufälliger Kennung: Der
        // Vorschlag wird danach ohnehin nachgerechnet (`fits`), eine Abweichung ergäbe keinen falschen, nur keinen.
        payments: [...own.payments, ...extra.map((p, i) => ({ id: `vorschlag-${String(i).padStart(4, '0')}`, tenancyId: plan.tenancyId, kind: 'rent' as const, date: p.date, amountCents: p.amountCents, ...(p.designatedMonth ? { designatedMonth: p.designatedMonth } : {}) }))],
      }
      return { open: rentOpenByMonth(trial, plan.tenancyId, ledger.options), slices: rentSlicesOf(trial, plan.tenancyId) }
    })
    if (!proposal) throw new RouteProblem(409, 'Für diese Rate ist heute nichts zu zahlen.')
    return proposal
  }))
})
app.get('/api/installment-plans/options', async (req, res) => {
  const tenancyId = typeof req.query.tenancyId === 'string' ? req.query.tenancyId : ''
  res.json(await readData((db) => installmentOptionsOf(db, req, tenancyId, null)))
})
app.post('/api/installment-plans', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    const body = bodyObject(req)
    await requireReferenceInProperty(db, req, 'tenancies', body.tenancyId)
    const tenancyId = typeof body.tenancyId === 'string' ? body.tenancyId : ''
    const options = await installmentOptionsOf(db, req, tenancyId, null)
    const limits = {
      settlements: new Map(options.settlements.map((x) => [x.designation, x.openCents])),
      months: new Map(options.months.map((x) => [x.month, x.cents])),
      claims: new Map(options.claims.map((x) => [x.designation, x.openCents])),
    }
    const plan = mergeInstallmentPlan(null, newId(), body, await readInstallmentPlans(db), limits, today())
    await writeInstallmentPlan(db, plan, true)
    return plan
  }))
})
app.put('/api/installment-plans/:id', async (req, res) => {
  res.json(await writeData(async (db) => {
    const all = await readInstallmentPlans(db)
    const current = all.find((p) => p.id === req.params.id)
    if (!current) throw new InstallmentError(404, NO_INSTALLMENT_PLAN)
    await requireReferenceInProperty(db, req, 'tenancies', current.tenancyId)
    const plan = mergeInstallmentPlan(current, current.id, bodyObject(req), all, { settlements: new Map(), months: new Map() }, today())
    await writeInstallmentPlan(db, plan, false)
    return plan
  }))
})
app.delete('/api/installment-plans/:id', async (req, res) => {
  const removed = await writeData(async (db) => {
    const current = (await readInstallmentPlans(db)).find((p) => p.id === req.params.id)
    if (!current) return false
    await requireReferenceInProperty(db, req, 'tenancies', current.tenancyId)
    return removeInstallmentPlan(db, current.id)
  })
  if (!removed) return res.status(404).json({ error: NO_INSTALLMENT_PLAN })
  res.json({ ok: true })
})

// Ergebnis der abgeschlossenen Abrechnungen als offener Posten (#763): je Mietverhältnis des Objekts Nachzahlung oder
// Guthaben, angerechnete Zahlungen und offener Rest, aus der einen Stelle (settlementClaims.ts). Auch ausgezogene
// Mieter, denn ihr Posten wird oft erst im Folgejahr fällig. Mietkonto und Cockpit lesen das.
app.get('/api/settlement-claims', async (req, res) => {
  res.json(await readData(async (db) => {
    const stock = await readStock(db)
    return claimsViewOf(stock, await propertyOf(db, req), today())
  }))
})

// „Offene Monate als bezahlt erfassen“ (#608, markPaid.ts): Vorschau mit Marke, dann Anlegen in einer Transaktion, nur
// mit der Marke der Vorschau, die der Vermieter gesehen hat; sonst 409 mit der neuen Vorschau.
async function markPaidPlanOf(db: Database, req: Request, year: number): Promise<{ request: MarkPaidRequest, plan: MarkPaidPlan }> {
  const { snapshot, options } = await ledgerInputOf(db, req, year)
  const checked = markPaidRequestOf(year, bodyObject(req), options.asOf, new Set(snapshot.tenancies.map((t) => t.id)))
  if ('error' in checked) throw new RouteProblem(400, checked.error)
  // Die Jahre danach bis heute (Durchsicht M1), je mit Schnappschuss und Abrechnungen des Jahres wie in der Ansicht.
  const laterViews = new Map<number, LedgerView>()
  for (let y = year + 1; y <= Number(options.asOf.slice(0, 4)); y++) laterViews.set(y, await ledgerInputOf(db, req, y))
  const body = planMarkPaid(snapshot, options, checked.request, (y) => {
    const view = laterViews.get(y)
    if (!view) throw new Error(`Mietkonto ${y} fehlt für die Nachprüfung.`)
    return view
  })
  return { request: checked.request, plan: { ...body, token: markPaidToken(checked.request, body) } }
}
app.post('/api/rentledger/:year/mark-paid/plan', async (req, res) => {
  const year = ledgerYearOf(req)
  res.json((await readData((db) => markPaidPlanOf(db, req, year))).plan)
})
app.post('/api/rentledger/:year/mark-paid', async (req, res) => {
  const year = ledgerYearOf(req)
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') throw new RouteProblem(400, 'Angelegt wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  // Geplant und geschrieben im selben Vorgang der Schreibschlange; dazwischen ändert niemand den Bestand.
  const result = await writeData(async (db) => {
    const { plan } = await markPaidPlanOf(db, req, year)
    if (plan.token !== token) return { stale: plan }
    const { ids, groupId } = await insertPayments(db, markPaidWrites(plan.payments), newId, markPaidTitle(plan.payments.length))
    return { created: plan.payments.map((p, i) => ({ ...p, id: ids[i] ?? '' })), groupId }
  })
  if ('stale' in result) return res.status(409).json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', plan: result.stale })
  res.json({ ok: true, count: result.created.length, groupId: result.groupId, payments: result.created })
})

// Abrechnung und Steuer je Bestand gemerkt (#651, stockMemo.ts): dieselbe Frage an denselben, eingefrorenen Bestand
// rechnet einmal. Der Schlüssel nennt alles außer dem Bestand, woran das Ergebnis hängt, auch den Tag.
// Der Zeitraum steht mit Beginn und Ende im Schlüssel: `periodOf` liest die Regeln vor dem Bestand, und `key` allein
// ist nur der Monat des Beginns. Der Tag wird einmal gelesen, für Schlüssel und Rechnung zugleich.
// #651: gemerkt am Ausschnitt des Objekts (propertyMemo.ts), damit ein Schreiben an einem anderen Objekt es stehen lässt.
const settlementOf = (stock: Stock, property: string, period: BillingPeriod, day = today()) => settlementOfStock(stock, property, period, day)
const taxReportOf = (stock: Stock, property: string, year: number) => {
  // #830, Durchsicht M1: Verrechnungen der Hauswartvergütung nach dem heutigen Tag zählen nicht als Einnahme.
  const day = today()
  return taxReportOfStock(stockForTaxes(stock), property, year, day, settlementVatOf(stock, year, day))
}
// Umsatzsteuer (#316, S1-6c, Durchsicht M2): die Steuer der Zahlungen aus der Abrechnung im Jahr, aus denselben Posten wie
// `GET /api/settlement-claims` (nur mit einem Mietverhältnis mit Steuerstaffel; sonst nichts gerechnet). Installationsweit,
// je Bestand, Jahr und Tag gemerkt (#651); die Steuer eines Objekts nimmt daraus nur ihre Mietverhältnisse.
function settlementVatOf(stock: Stock, year: number, day: string): ReadonlyMap<string, number> | undefined {
  if (!stock.tenancies.some((t) => t.vat !== undefined && t.vat.length > 0)) return undefined
  const vat = onStock(stock, `settlementVat:${year}:${day}`, () => settlementVatInYear(claimsLedgerOf(stock, day).open, year))
  return vat.size > 0 ? vat : undefined
}

// Steuer-Übersicht (Hilfe für die Anlage V) im Kalenderjahr: Einnahmen, Werbungskosten, Überschuss.
// Aus den Abrechnungen, die das Jahr berühren, nach dem Jahr der Zahlung (#208, #255);
// Begründung in calc.ts (`taxPartsFor`).
app.get('/api/taxreport/:year', async (req, res) => {
  const year = Number(req.params.year)
  if (!Number.isInteger(year)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  res.json(await readData(async (db) => {
    const stock = await readStock(db)
    const propertyId = await propertyOf(db, req)
    const computed = await withoutBoundDeposits(db, taxReportOf(stock, propertyId, year))
    const { received } = computed.income
    const undated = received ? undatedNotTaxed(stock, propertyId, year) : []
    const report = received && undated.length > 0 ? { ...computed, income: { ...computed.income, received: { ...received, claimsNotTaxedUndated: undated } } } : computed
    // Die Summe zur 15-%-Grenze (#801, PR 7) nur mit Anschaffungskosten des Gebäudes; sonst bleibt der Bericht, wie er war.
    const property = (await listProperties(db)).find((p) => p.id === propertyId)
    if (!property || property.buildingAcquisitionCostCents == null) return report
    const allCosts: readonly CostItem[] = stock.costItems
    const sum = acquisitionRelatedSum({
      year,
      property,
      costItems: allCosts.filter((c) => c.propertyId === propertyId),
      works: await listWorks(db, propertyId),
      damages: await listDamages(db, propertyId),
    })
    return sum ? { ...report, acquisitionSum: sum } : report
  }))
})

// Gesamtsicht über alle Objekte (#96 PR 3): installationsweit wie Belege und Backup, ohne `?property=`. Je Objekt
// derselbe Bericht wie oben, summiert in taxOverview.ts; die Route liest nur.
app.get('/api/tax/overview', async (req, res) => {
  const raw = req.query.year
  const year = typeof raw === 'string' && /^\d{4}$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(year)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  res.json(await readData(async (db) => taxOverview(await readStock(db), await listProperties(db), year, taxReportOf)))
})

// Überschuss je Objekt über die Jahre (#1100, surplusYears.ts): je Kalenderjahr bis zum laufenden dieselbe Gesamtsicht
// wie oben, daraus Einnahmen, Werbungskosten und Überschuss je Objekt und gesamt. Installationsweit wie die Gesamtsicht;
// `format=csv` die Datei mit `scope=property` (und `?property=`) oder `scope=all`. Die Route rechnet nichts Eigenes.
app.get('/api/tax/overview/years', async (req, res) => {
  const format: unknown = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  // Der Umfang gilt nur der Datei; JSON ist installationsweit, das Fenster wählt selbst aus (Durchsicht C1)
  const rawScope: unknown = req.query.scope ?? 'all'
  if (format === 'csv' && rawScope !== 'property' && rawScope !== 'all') return res.status(400).json({ error: 'Der Umfang ist „property“ oder „all“ (Angabe scope).' })
  // In der Schlange nur lesen (Objekt zuerst, eine Ablehnung kostet so keine Rechnung); gerechnet wird danach, damit die
  // Jahre andere Anfragen nicht aufhalten (Durchsicht S1)
  const { stock, properties, scope } = await readData(async (db) => {
    const scope: SurplusScope = format === 'csv' && rawScope === 'property' ? { kind: 'property', propertyId: await propertyOf(db, req) } : { kind: 'all' }
    return { scope, stock: await readStock(db), properties: await listProperties(db) }
  })
  const data = surplusYears(stock, properties, Number(today().slice(0, 4)), taxReportOf)
  if (format === 'csv') {
    res.attachment(surplusCsvFilename(data, scope))
    return res.type('text/csv; charset=utf-8').send(surplusYearsCsv(data, scope))
  }
  res.json(data)
})

// Kosten je Wohnung (#801, PR 5, Entwurf 6.5): je Steuerjahr die Positionen des Steuerberichts, zugeordnet zu genau einer
// Wohnung oder zum ganzen Haus (costsByUnit.ts); `format=csv` die Datei. Nichts wird neu gerechnet.
app.get('/api/costs-by-unit', async (req, res) => {
  const raw = req.query.year
  const year = typeof raw === 'string' && /^\d{4}$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(year)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  const result = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const stock = await readStock(db)
    const report = taxReportOf(stock, propertyId, year)
    const allUnits: readonly Unit[] = stock.units
    const allCosts: readonly CostItem[] = stock.costItems
    return costsByUnit({
      year,
      items: report.expenses.items,
      costItems: allCosts.filter((c) => c.propertyId === propertyId),
      units: allUnits.filter((u) => u.propertyId === propertyId),
      works: await listWorks(db, propertyId),
    })
  })
  if (req.query.format === 'csv') {
    res.attachment(`Kosten je Wohnung ${year}.csv`)
    return res.type('text/csv; charset=utf-8').send(costsByUnitCsv([{ property: '', report: result }]))
  }
  res.json(result)
})

// Betriebskosten je m² im Verlauf (#1101, Berichte): je Abrechnungszeitraum des Objekts die Kosten der Abrechnung je
// Kostenart und die Fläche der Verteilbasis nach Wohnfläche (costPerArea.ts); `format=csv` die Datei. Nur lesend; ein
// offener Zeitraum rechnet wie die Seite Abrechnung (`settlementOf`, gemerkt), ein abgeschlossener liest seinen Stand.
app.get('/api/cost-per-area', async (req, res) => {
  const format = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const { stock, propertyId } = await readData(async (db) => ({ propertyId: await propertyOf(db, req), stock: await readStock(db) }))
  const property = stock.properties.find((p) => p.id === propertyId)
  if (property === undefined) return res.status(404).json({ error: 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.' })
  const allCosts: readonly CostItem[] = stock.costItems
  const allClosed: readonly StoredClosedSettlement[] = stock.closedSettlements
  const report = costPerAreaReport({
    property,
    costItems: allCosts.filter((c) => c.propertyId === propertyId),
    plants: stock.heatingPlants.filter((p) => p.propertyId === propertyId).map((p) => ({ ...wayOf(p), id: p.id, replacesPlantId: p.replacesPlantId, endsOn: p.endsOn })),
    closed: allClosed.filter((c) => c.propertyId === propertyId),
    today: today(),
    compute: (period) => settlementOf(stock, propertyId, period),
  })
  if (format === 'csv') {
    res.attachment(costPerAreaFilename(report.propertyName))
    return res.type('text/csv; charset=utf-8').send(costPerAreaCsv(report))
  }
  res.json(report)
})

// Instandhaltung je Objekt über die Jahre (#1110, maintenanceHistory.ts): je Kalenderjahr bis zum laufenden die Erhaltung
// aus „Kosten je Wohnung“ (derselbe Bericht der Steuer, dieselbe Zuordnung), nach Arbeiten aufgeschlüsselt, mit Abgleich
// zu den Werbungskosten und dem Mittel je m²; `format=csv` die Datei. Ein Objekt je Anfrage. In der Schlange nur lesen,
// gerechnet wird danach, damit die Jahre andere Anfragen nicht aufhalten (wie #1100).
app.get('/api/maintenance-history', async (req, res) => {
  const format: unknown = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const read = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const property = (await readProperties(db)).find((p) => p.id === propertyId)
    if (property === undefined) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    return { property, stock: await readStock(db), works: await listWorks(db, propertyId) }
  })
  const { property, stock, works } = read
  const allUnits: readonly Unit[] = stock.units
  const allCosts: readonly CostItem[] = stock.costItems
  const report = maintenanceHistory({
    source: stock, property, works, toYear: Number(today().slice(0, 4)), reportOf: taxReportOf,
    units: allUnits.filter((u) => u.propertyId === property.id),
    costItems: allCosts.filter((c) => c.propertyId === property.id),
  })
  if (format === 'csv') {
    res.attachment(maintenanceFilename(report.propertyName))
    return res.type('text/csv; charset=utf-8').send(maintenanceHistoryCsv(report))
  }
  res.json(report)
})

// Sonstige Forderungen gegen den Mieter (#1035, #900): je Forderung Betrag, Zahlungen und offener Rest, dazu Zahlungen,
// deren Forderung es nicht mehr gibt (server/src/tenantClaims.ts). Für die Karte im Mietkonto, die Auswahl „Für
// Forderung“ und den Kontoauszug. Je Bestand und Objekt gemerkt.
app.get('/api/tenant-claims', async (req, res) => {
  res.json(await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    return tenantClaimsOf(await readStock(db), propertyId, today())
  }))
})
function tenantClaimsOf(stock: Stock, propertyId: string, asOf: string): TenantClaims {
  const view = onStock(stock, `tenantClaims:${propertyId}`, () => tenantClaimsView(stock, propertyId))
  // #1036: Forderungen in Raten tragen ihre Vereinbarung und den überfälligen Teil (Stand heute, nicht gemerkt).
  const plans = plansToShow(stock, asOf)
  const { unreadable } = view
  return { ...view, claims: withClaimInstallments(view.claims, plans, asOf), ...(unreadable ? { unreadable: withClaimInstallments(unreadable, plans, asOf) } : {}) }
}
// Gespeicherte Forderungen (#900): Schaden, Schlüssel, Mietrückstand aus einem anderen Programm, Sonstiges. Prüfungen in
// db/tenantClaims.ts; das Mietverhältnis liegt im Objekt der Anfrage.
app.post('/api/tenant-claims', async (req, res) => {
  res.status(201).json(await writeData(async (db) => {
    const body = bodyObject(req)
    await requireReferenceInProperty(db, req, 'tenancies', body.tenancyId)
    const claim = await mergeTenantClaim(db, null, newId(), body)
    await db.transaction(async (tx) => {
      await writeTenantClaim(tx, claim, true)
      await saveClaimNumber(tx, claim.tenancyId, storedClaimDesignation(claim.id), body)
    })
    return claim
  }))
})
app.put('/api/tenant-claims/:id', async (req, res) => {
  res.json(await writeData(async (db) => {
    const current = (await readStoredTenantClaims(db)).find((c) => c.id === req.params.id)
    if (!current) throw new TenantClaimError(404, NO_TENANT_CLAIM)
    await requireReferenceInProperty(db, req, 'tenancies', current.tenancyId)
    const body = bodyObject(req)
    const claim = await mergeTenantClaim(db, current, current.id, body)
    await db.transaction(async (tx) => {
      await writeTenantClaim(tx, claim, false)
      await saveClaimNumber(tx, claim.tenancyId, storedClaimDesignation(claim.id), body)
    })
    return claim
  }))
})
// Nummern der Forderungen (#1250): alle vergebenen über alle Objekte, für den Vorschlag und den Hinweis auf eine doppelte;
// gespeichert wird aus dem Druckfenster beim Drucken, auch zur Kleinreparatur.
app.get('/api/claim-numbers', async (_req, res) => {
  res.json(await readData(async (db) => {
    const stock = await readStock(db)
    return onStock(stock, 'claimNumbers', () => takenClaimNumbers(stock))
  }))
})
app.put('/api/claim-numbers', async (req, res) => {
  await writeData(async (db) => {
    const body = bodyObject(req)
    await requireReferenceInProperty(db, req, 'tenancies', body.tenancyId)
    const tenancyId = typeof body.tenancyId === 'string' ? body.tenancyId : ''
    const claims = everyClaim(tenantClaimsView(await readStock(db), await propertyOf(db, req)))
    const known = new Set(claims.filter((c) => c.tenancyId === tenancyId).map((c) => c.designation))
    await db.transaction((tx) => saveClaimNumbers(tx, tenancyId, body.numbers, known))
  })
  res.json({ ok: true })
})
app.delete('/api/tenant-claims/:id', async (req, res) => {
  const removed = await writeData(async (db) => {
    const current = (await readStoredTenantClaims(db)).find((c) => c.id === req.params.id)
    if (!current) return false
    await requireReferenceInProperty(db, req, 'tenancies', current.tenancyId)
    return removeTenantClaim(db, current.id)
  })
  if (!removed) return res.status(404).json({ error: NO_TENANT_CLAIM })
  res.json({ ok: true })
})
// Kleinreparaturen (#982): je Mietverhältnis des Objekts mit Klausel oder zugeordneter Reparatur im Kalenderjahr, was
// angerechnet ist und was bis zur Jahresgrenze bleibt (shared/smallRepair.ts), mit den Warnungen zur Klausel.
app.get('/api/small-repairs', async (req, res) => {
  const raw = req.query.year
  const year = typeof raw === 'string' && /^\d{4}$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(year)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  const rows = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const stock = await readStock(db)
    const allUnits: readonly Unit[] = stock.units
    const allCosts: readonly CostItem[] = stock.costItems
    const units = new Map(allUnits.filter((u) => u.propertyId === propertyId).map((u) => [u.id, u]))
    const items = allCosts.filter((c) => c.propertyId === propertyId)
    // #1035: bezahlt ist, was im Mietkonto als Zahlung der Art „Forderung“ für die Reparatur steht.
    const paid = smallRepairPaid(items, stock.claimPayments)
    return stock.tenancies
      .filter((t) => units.has(t.unitId))
      .filter((t) => t.smallRepair !== undefined || items.some((c) => c.smallRepair?.tenancyId === t.id && yearOfRepair(c.smallRepair.repairedOn) === year))
      .map((t): SmallRepairOverviewRow => {
        const unit = units.get(t.unitId)
        const parent = unit?.parentUnitId ? allUnits.find((u) => u.id === unit.parentUnitId) : undefined
        // Durchsicht S1/S2: Gewerbe rechnet nach dem Vertrag (am Tag der Reparatur), Option zur Umsatzsteuer bekommt ihren
        // Hinweis; `commercial` (irgendwann im Mietverhältnis) wählt nur die Hinweise zur Klausel.
        const commercial = unit !== undefined && smallRepairCommercial(t, unit, parent)
        const y = smallRepairYear(t, items, year, { commercialOn: (day) => unit !== undefined && smallRepairCommercialOn(t, unit, parent, day), paid })
        return {
          ...y,
          commercial,
          tenantName: t.tenantName, unitName: unit?.name ?? '',
          clause: t.smallRepair ?? null,
          notes: [...(t.smallRepair ? smallRepairClauseNotes(t.smallRepair, { commercial, opted: smallRepairOpted(t) }) : []), ...smallRepairOutsideNotes(t, y)],
          // Durchsicht M2: Mietzahlung in Höhe einer Erstattung kurz vor oder nach ihr.
          doubleCount: smallRepairDoubleCount(y, stock.payments, t, stock.claimPayments),
        }
      })
      .sort((a, b) => compareName(a.unitName, b.unitName) || compareName(a.tenantName, b.tenantName) || compareText(a.tenancyId, b.tenancyId))
  })
  res.json({ year, rows })
})

// Müllmeldung (#964): Personen je Einheit und Monat eines Objekts im Kalenderjahr, Summe je Eingang und gesamt
// (server/src/wasteReport.ts). `day` ist der Zähltag im Monat (1 bis 31, Vorgabe 1), `self=0` lässt die Selbstnutzung weg.
app.get('/api/waste-report', async (req, res) => {
  const rawYear = req.query.year
  if (typeof rawYear !== 'string' || !/^\d{4}$/.test(rawYear)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  const rawDay = req.query.day ?? String(WASTE_COUNT_DAY_DEFAULT)
  const countDay = typeof rawDay === 'string' && /^\d{1,2}$/.test(rawDay) ? Number(rawDay) : NaN
  if (!(countDay >= 1 && countDay <= 31)) return res.status(400).json({ error: 'Der Zähltag ist ein Tag im Monat von 1 bis 31 (Angabe day).' })
  const self = req.query.self ?? '1'
  if (self !== '0' && self !== '1') return res.status(400).json({ error: 'Selbst genutzte Wohnungen zählen mit „1“ oder ohne „0“ (Angabe self).' })
  const format = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const report = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const property = (await readProperties(db)).find((p) => p.id === propertyId)
    if (property === undefined) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    const units = (await readUnits(db)).filter((u) => u.propertyId === propertyId)
    const ids = new Set(units.map((u) => u.id))
    const tenancies = (await readTenancies(db)).filter((t) => ids.has(t.unitId))
    return wasteReport({ property, units, tenancies, year: Number(rawYear), countDay, includeSelf: self === '1' })
  })
  if (format === 'csv') {
    res.attachment(wasteReportFilename(report.propertyName, report.year))
    return res.type('text/csv; charset=utf-8').send(wasteReportCsv(report))
  }
  res.json(report)
})

// Miete im Verlauf (#1107, Berichte): je Wohnung des Objekts die Kaltmiete am 1. Januar jedes Jahres und heute, je m²,
// letzte Änderung und Abstand (rentHistory.ts); `format=csv` die Datei. Nur lesend; die Miete ist die Stufe der Staffel,
// aus der das Mietkonto sein Soll nimmt.
app.get('/api/rent-history', async (req, res) => {
  const format = req.query.format ?? 'json'
  if (format !== 'json' && format !== 'csv') return res.status(400).json({ error: 'Das Format ist „json“ oder „csv“ (Angabe format).' })
  const report = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const property = (await readProperties(db)).find((p) => p.id === propertyId)
    if (property === undefined) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    const units = (await readUnits(db)).filter((u) => u.propertyId === propertyId)
    const ids = new Set(units.map((u) => u.id))
    const tenancies = (await readTenancies(db)).filter((t) => ids.has(t.unitId))
    return rentHistoryReport({ property, units, tenancies, today: today() })
  })
  if (format === 'csv') {
    res.attachment(rentHistoryFilename(report.propertyName))
    return res.type('text/csv; charset=utf-8').send(rentHistoryCsv(report))
  }
  res.json(report)
})

// Rendite und Geldfluss (#1148, Berichte): je Kalenderjahr die vereinbarte Kaltmiete und der Kaufpreis, auf den sie sich bezieht
// (propertyReturn.ts), dazu der Geldfluss aus dem Bericht der Steuer (cashFlow.ts) mit den Raten der Darlehen (loanFlow.ts). Nur lesend; geteilt und über Objekte addiert wird in shared/propertyReturn.ts, die Datei schreibt die Seite.
// Eine Funktion für die Route und die Schnittstelle (#1244).
async function propertyReturnAnswer(propertyId: string): Promise<PropertyReturn> {
  const { property, stock, loans, decisions } = await readData(async (db) => {
    const property = (await readProperties(db)).find((p) => p.id === propertyId)
    if (property === undefined) throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    // Alle Darlehen: Eine Ablösung nennt das neue auch, wenn es zu einem anderen Objekt gehört
    return { property, stock: await readStock(db), loans: await allLoans(db), decisions: await listItemFinancing(db, property.id) }
  })
  const day = today()
  const flow = cashFlowOf({ source: stock, propertyId: property.id, today: day, loans, decisions, reportOf: (year) => taxReportOf(stock, property.id, year) })
  const data = propertyReturnOf({ property, snapshot: snapshotFor(stock, property.id, calendarYearPeriod(Number(day.slice(0, 4)))), today: day, ownCosts: flow.ownCosts })
  const loanEnds = loanFixedEndsOf(loans, property.id, day)
  return { ...data, cash: flow.years, ...(loanEnds.length > 0 ? { loanEnds } : {}) }
}
app.get('/api/property-return', async (req, res) => {
  res.json(await propertyReturnAnswer(await readData((db) => propertyOf(db, req))))
})

// ---------- Belege & KI-Auswertung ----------
// Ohne Skript und mit eigenem Ursprung (#517, Begründung in uploads.ts). Die beiden Header setzt die erste Funktion für
// jede Antwort unter /uploads, auch für ein 404; den Typ legt `setHeaders` vor `send` fest, das einen gesetzten nicht
// überschreibt. Express vergleicht den Pfad ohne Rücksicht auf Groß und Klein, /UPLOADS/… läuft also hier durch.
app.use('/uploads', (req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox' })
  next()
}, express.static(UPLOAD_DIR, {
  setHeaders: (res, file) => {
    const type = servedTypeOf(file)
    res.setHeader('Content-Type', type ?? 'application/octet-stream')
    if (!type) res.setHeader('Content-Disposition', 'attachment')
  },
}))

// ---------- Angaben zu Belegen (#170) ----------
//
// Jeder neu hochgeladene Beleg bekommt eine Zeile in `uploads` (db/uploads.ts): Originalname,
// Art, Prüfsumme, genaue Hochladezeit und, solange er an keiner Position hängt, Objekt und Jahr
// für den Posteingang. Woher Objekt und Jahr kommen, sagen die Felder `propertyId` und `year` des
// Formulars; ohne sie liegt der Beleg im Posteingang ohne Zuordnung.

// Ein Jahr aus einem Formular oder Rumpf: eine ganze Zahl über null. Leer heißt „kein Jahr“
// (`null`), `false` heißt „keine gültige Angabe“.
const yearOf = (value: unknown): number | null | false => {
  if (value === undefined || value === null || value === '') return null
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,4}$/.test(value.trim()) ? Number(value) : Number.NaN
  return Number.isInteger(n) && n > 0 && n < 10000 ? n : false
}
const YEAR_INVALID = 'Das Jahr muss eine ganze Zahl sein, etwa 2025, oder fehlen.'

// Das Objekt einer Angabe, geprüft: `null` heißt „ohne Objekt“.
async function placementProperty(db: Database, value: unknown): Promise<string | null> {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !(await listProperties(db)).some((p) => p.id === value)) {
    throw new RouteProblem(404, 'Dieses Objekt gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
  }
  return value
}

// Der Zeitraum eines Belegs im Posteingang (#1029): nur ein Schlüssel, der nach den Regeln des Objekts ein Zeitraum ist
// und im Jahr des Belegs beginnt (das Jahr der Seite ist `startYearOf` ihres Zeitraums). Ohne Objekt gilt das einzige,
// wenn es nur eines gibt. `null`: keine Angabe, `false`: keine gültige. Beim Kalenderobjekt ist der Zeitraum das Jahr; dort
// wird keiner gespeichert, auch wenn einer kommt (Durchsicht K1).
async function placementPeriod(db: Database, propertyId: string | null, year: number | null, value: unknown): Promise<PeriodKey | null | false> {
  if (value === undefined || value === null || value === '') return null
  const properties = await listProperties(db)
  const property = propertyId !== null ? properties.find((p) => p.id === propertyId) : properties.length === 1 ? properties[0] : undefined
  if (property && isCalendarRules(rulesOf(property))) return null
  const key = parsePeriodKey(value)
  if (key === null || year === null || startYearOf(key) !== year) return false
  return property && periodOfKey(rulesOf(property), key) !== null ? key : false
}
const PERIOD_INVALID = 'Diesen Abrechnungszeitraum gibt es für das Objekt nicht, oder er beginnt nicht im gewählten Jahr. Bitte laden Sie die Seite neu.'
// Hängt eine Auswertung am Beleg, folgt sein Zeitraum ihr (`UploadLinks.assessment.period`); ein anderer am Beleg wäre
// still übergangen worden (Durchsicht S1).
const PERIOD_FOLLOWS_ASSESSMENT = 'Der Zeitraum folgt der Auswertung dieses Belegs, und in diesen Zeitraum kann sie nicht wechseln. Geändert wurde nichts. Bitte laden Sie die Seite neu.'

// Was ein eben hochgeladener Beleg über sich selbst sagt, noch ohne Objekt
async function uploadRowOf(file: StoredUpload, year: number | null): Promise<UploadRow> {
  return {
    file: file.filename,
    originalName: file.originalname.normalize('NFC'),
    mimeType: storedTypeOf(file.filename, file.mimetype),
    size: file.size,
    sha256: await hashFile(file.path),
    uploadedAt: uploadedAtOf(file.filename, new Date()),
    propertyId: null,
    year,
    period: null,
    invoiceDate: null,
    kind: 'receipt',
    folderId: null,
    serial: null,
  }
}

// Die Zeile zu einem eben hochgeladenen Beleg. **Ein Fehler der Datenbank verhindert das
// Hochladen nicht**: Eine fehlende Zeile ist erlaubt (der Beleg wird dann aus der Datei
// beschrieben), ein verlorener Beleg nicht. Abgelehnt wird nur eine ungültige Angabe; dann
// verschwindet auch die Datei wieder, damit kein Rest im Ordner liegt.
async function recordNewUpload(req: Request, file: StoredUpload): Promise<void> {
  const body = bodyObject(req)
  const year = yearOf(body.year)
  if (year === false) throw new RouteProblem(400, YEAR_INVALID)
  const row = await uploadRowOf(file, year)
  try {
    await writeData(async (db) => {
      const propertyId = await placementProperty(db, body.propertyId)
      // Ein ungültiger Zeitraum verhindert das Hochladen nicht (der Beleg zählt mehr); dann gilt das Jahr (#1029).
      const period = await placementPeriod(db, propertyId, year, body.period)
      await recordUpload(db, { ...row, propertyId, period: period === false ? null : period })
    })
  } catch (err) {
    if (err instanceof RouteProblem) throw err
    console.warn(`Die Angaben zum Beleg ${file.filename} ließen sich nicht speichern: ${messageOf(err)}`)
  }
}

// Dasselbe für die KI-Routen, die ihre Antwort selbst schreiben: Statt zu werfen, antwortet die
// Route und gibt `false` zurück.
async function recordOrRefuse(req: Request, res: Response, file: StoredUpload): Promise<boolean> {
  try {
    await recordNewUpload(req, file)
    return true
  } catch (err) {
    fs.rmSync(file.path, { force: true })
    res.status(statusOf(err)).json({ error: messageOf(err) })
    return false
  }
}

app.post('/api/upload', upload.single('file'), refuseBankFile, checkXmlReceipt, inRequest, async (req, res) => {
  const file = storedUpload(req.file)
  if (!file) return res.status(400).json({ error: 'Keine Datei' })
  if (!(await recordOrRefuse(req, res, file))) return
  res.json({ file: file.filename })
})

// Antwort der KI-Routen. Eine Auswertung kann auf dem Prozessor minutenlang laufen, und Firefox
// wartet höchstens 300 Sekunden auf Antwort-Header (network.http.response.timeout). Fordert der
// Browser mit Accept: application/x-ndjson an, gehen die Header deshalb sofort hinaus. Danach
// folgt je Zeile ein JSON-Objekt: { type: 'progress', step, phase, chars? } beim Fortschritt,
// { type: 'heartbeat' } alle zehn Sekunden, zuletzt { type: 'result', data } oder
// { type: 'error', error, file }. Ohne diesen Accept-Wert bleibt es bei einer JSON-Antwort,
// etwa für Tabs von vor einem Update.
//
// Bricht der Browser ab (Knopf „Abbrechen“, Seite verlassen), soll das Modell nicht umsonst
// weiterrechnen: Das Signal bricht dann die Anfrage an den Anbieter ab, und ein Beleg, der mit dieser
// Anfrage hochgeladen wurde (Feld `file`), verschwindet wieder aus dem Archiv. Eingang und Kosten schicken die
// Datei nicht mehr mit: Sie speichern jeden Beleg vorher über /api/upload und nennen ihn hier nur (`existingFile`),
// er bleibt also liegen; seit #690 ebenso die Karten der Seite Heizkosten. Mit der Datei kommen noch Tabs aus älteren Fassungen. Den
// Abbruch erfährt der Server auf zwei Wegen: Express meldet das Schließen der Verbindung, und
// der Browser schickt jeder Auswertung eine Kennung (`requestId`) mit, mit der er beim Abbrechen
// POST /api/ai/cancel/<id> aufruft. Die Kennung wirkt unabhängig von der Laufzeit (unter Bun 1.3
// kam das Schließen nicht an) und von Proxys, die die Verbindung zum Server offen halten.
const HEARTBEAT_MS = 10000
const PROGRESS_EVERY_MS = 500
const REQUEST_ID = /^[a-f0-9-]{16,64}$/i
const runningAiRequests = new Map<string, () => void>() // requestId → cancel()

// Fortschritt, wie ihn die Routen als Zeile { type: 'progress', … } hinausschicken: entweder aus
// der Belegauswertung (extract.ts) oder aus dem Laden eines Modells (POST /api/ai/pull).
type PullProgressLine = { step: 'pull', phase: string, completed: number | null, total: number | null }
type ProgressLine = AskProgressEvent | PullProgressLine

// Was eine KI-Route zum Antworten braucht: Abbruchsignal, Sammelstelle für die Kennzahlen der
// Schritte und die drei Wege hinaus (Fortschritt, Ergebnis, Fehler).
type AiAnswer = {
  signal: AbortSignal
  stats: AskStats[]
  onProgress: (event: ProgressLine) => void
  done: (data: Record<string, unknown>) => void
  fail: (data: Record<string, unknown>) => void
}

function aiResponse(req: Request, res: Response): AiAnswer {
  const controller = new AbortController()
  const streaming = (req.get('accept') ?? '').includes('application/x-ndjson')
  const writeLine = (obj: Record<string, unknown>): void => {
    res.write(`${JSON.stringify(obj)}\n`)
  }
  const sentId: unknown = req.body?.requestId
  const requestId = typeof sentId === 'string' && REQUEST_ID.test(sentId) ? sentId : null
  let heartbeat: NodeJS.Timeout | undefined
  let settled = false
  const settle = (): void => {
    settled = true
    clearInterval(heartbeat)
    if (requestId) runningAiRequests.delete(requestId)
  }
  const cancel = (): void => {
    if (settled) return
    settle()
    controller.abort()
    const upload = uploadedFile(req)
    if (upload) {
      // In den Papierkorb (#318): Die Zeile stand schon im Verlauf, ein Rücksprung soll die Datei finden.
      void moveToTrash(DATA_DIR, 'uploads', upload.filename).catch((err: unknown) => console.error(`Der abgebrochene Beleg ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`))
      // Seine Angaben gehen mit (#170), ebenso eine Auswertung, die beim Abbruch gerade
      // gespeichert wurde; ein Beleg aus dem Posteingang ist nie `upload`. Im Kontext der ausgewerteten Anfrage, ob der
      // Abbruch über POST /api/ai/cancel/:id oder das Schließen der Verbindung kommt: Im Verlauf ist es ein Eintrag.
      void requestScope.run(req, () => writeData(async (db) => {
        await forgetAssessment(db, upload.filename)
        await forgetUpload(db, upload.filename)
      })).catch(() => undefined)
    }
    // Die Verbindung beenden; hat der Browser sie schon geschlossen, schadet das nicht
    if (!res.writableEnded) res.end()
  }
  if (requestId) runningAiRequests.set(requestId, cancel)
  if (streaming) {
    res.writeHead(200, {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no', // Reverse-Proxys sollen den Strom nicht puffern
    })
    heartbeat = setInterval(() => writeLine({ type: 'heartbeat' }), HEARTBEAT_MS)
  }
  res.on('close', () => {
    if (!res.writableFinished) cancel()
    else settle()
  })
  let lastKey = ''
  let lastAt = 0
  return {
    signal: controller.signal,
    stats: [],
    // Neue Phasen sofort melden, das Mitzählen beim Schreiben höchstens zweimal pro Sekunde
    onProgress(event) {
      if (!streaming) return
      const key = `${event.step}:${event.phase}`
      const now = Date.now()
      if (key === lastKey && now - lastAt < PROGRESS_EVERY_MS) return
      lastKey = key
      lastAt = now
      writeLine({ type: 'progress', ...event })
    },
    done(data) {
      if (settled) return // abgebrochen, der Browser wartet nicht mehr
      settle()
      if (!streaming) return res.json(data)
      writeLine({ type: 'result', data })
      res.end()
    },
    fail(data) {
      if (settled) return
      settle()
      if (!streaming) return res.status(502).json(data)
      writeLine({ type: 'error', ...data })
      res.end()
    },
  }
}

// Fehler mit Ausweg: Scheitert die KI, liegt der Beleg schon im Belegordner (neu hochgeladen mit Zeile in
// `uploads`, oder aus dem Posteingang); nur ein Abbruch nimmt ihn wieder weg, und der kommt hier nie an. Die
// Antwort sagt deshalb neben dem Satz den Grund (`reason`, aus ai/errors.ts) und dass er gespeichert ist; mit
// seinem Namen fragt ein neuer Versuch als `existingFile`, ohne eine Kopie anzulegen.
// `meterPhoto`: Der Schuhkarton hatte ein Zählerfoto erkannt und ist am Ablesen gescheitert; „Von Hand erfassen“
// führt dann zur Ablesung statt in den Belegordner.
function failureOf(file: DocumentSource, err: unknown, stats: AskStats[], { meterPhoto = false, eInvoiceRefusal }: { meterPhoto?: boolean, eInvoiceRefusal?: string } = {}): AiFailure & { stats: AskStats[] } {
  const service = isProviderError(err) ? err.service : undefined
  const provider = isProviderError(err) ? err.provider : undefined
  return { file: file.filename, error: messageOf(err), reason: reasonOf(err), kept: true, ...(service ? { service } : {}), ...(provider ? { provider } : {}), ...(meterPhoto ? { meterPhoto: true as const } : {}), ...(eInvoiceRefusal ? { eInvoiceRefusal } : {}), stats }
}

app.post('/api/ai/cancel/:id', (req, res) => {
  const cancel = runningAiRequests.get(req.params.id)
  if (!cancel) return res.status(404).json({ error: 'Keine laufende Auswertung mit dieser Kennung.' })
  cancel()
  res.json({ ok: true })
})

// PDFs liest der Browser vor dem Hochladen (client/src/pdfIntake.ts): Er schickt die Textebene
// mit und bei Scans die gerenderten Seiten. Der Server öffnet selbst keine PDFs. `stats`
// enthält die Kennzahlen des Modells je Schritt (Token, Sekunden), die Oberfläche braucht sie
// nicht, der KI-Prüflauf wertet sie aus.
// Der Beleg einer KI-Route: neu hochgeladen (dann mit Zeile in `uploads`) oder aus dem
// Posteingang. Antwortet selbst und gibt `null` zurück, wenn es keinen gibt.
async function documentOf(req: Request, res: Response): Promise<DocumentSource | null> {
  const fresh = uploadedFile(req)
  if (fresh) {
    if (!(await recordOrRefuse(req, res, fresh))) return null
    // Hat der Browser während des Speicherns schon aufgegeben, hört niemand mehr zu, und der
    // Abbruch in aiResponse käme nie an (Durchsicht): dann gleich aufräumen statt auszuwerten.
    if (res.destroyed || req.socket.destroyed) {
      await moveToTrash(DATA_DIR, 'uploads', fresh.filename).catch(() => undefined)
      await writeData((db) => forgetUpload(db, fresh.filename)).catch(() => undefined)
      return null
    }
    return fresh
  }
  const existing = existingDocument(req)
  if (existing === undefined) res.status(400).json({ error: 'Keine Datei' })
  else if (existing === null) res.status(400).json({ error: NO_EXISTING })
  if (!existing) return null
  // Sagt die Endung nichts (ein Bild als .bmp oder .avif), gilt der Typ, mit dem der Beleg hochgeladen wurde: Der
  // Eingang speichert jeden Beleg vor der Auswertung, die KI-Route sieht den Typ des Browsers also nicht mehr selbst.
  if (existing.mimetype !== 'application/octet-stream') return existing
  const stored = await readData(uploadRows).then((rows) => rows.get(existing.filename)?.mimeType, () => undefined)
  return stored ? { ...existing, mimetype: stored } : existing
}

// Das Rechnungsdatum, das die KI gelesen hat, kommt zum Beleg (#170): Der Belegordner nennt es
// auf der Karte. Nur ein echtes Datum; misslingt das Speichern, fehlt es eben.
async function rememberInvoiceDate(file: string, value: unknown): Promise<void> {
  if (!isCalendarDay(value)) return
  try {
    const sha256 = await hashFile(path.join(UPLOAD_DIR, file))
    await writeData((db) => placeUpload(db, file, { invoiceDate: value }, () => describeFile(UPLOAD_DIR, file, undefined, sha256)))
  } catch (err) {
    console.warn(`Das Rechnungsdatum zu ${file} ließ sich nicht speichern: ${messageOf(err)}`)
  }
}

// Erkennt ein neuer Versuch (Fehler mit Ausweg, #487) eine Rechnung, wo der erste ein Zählerfoto sah und dann am
// Ablesen scheiterte, gehört der Beleg wieder in den Posteingang: Art „receipt“, Objekt und Jahr des Formulars.
// Nur bei einem als Zählerfoto gekennzeichneten Beleg; sonst bleibt seine Platzierung, wie sie ist.
async function unmarkMeterPhoto(req: Request, file: string): Promise<void> {
  const body = bodyObject(req)
  const year = yearOf(body.year)
  try {
    await writeData(async (db) => {
      const row = (await uploadRows(db)).get(file)
      if (row?.kind !== 'meterPhoto') return
      const propertyId = await placementProperty(db, body.propertyId).catch(() => null)
      const placedYear = year === false ? null : year
      const period = await placementPeriod(db, propertyId, placedYear, body.period)
      await placeUpload(db, file, { kind: 'receipt', propertyId, year: placedYear, period: period === false ? null : period }, () => null)
    })
  } catch (err) {
    console.warn(`Der Beleg ${file} ließ sich nicht wieder als Beleg kennzeichnen: ${messageOf(err)}`)
  }
}

async function markMeterPhoto(file: string): Promise<void> {
  try {
    const sha256 = await hashFile(path.join(UPLOAD_DIR, file))
    await writeData((db) => placeUpload(db, file, { kind: 'meterPhoto', propertyId: null, year: null }, () => describeFile(UPLOAD_DIR, file, undefined, sha256)))
  } catch (err) {
    console.warn(`Das Zählerfoto ${file} ließ sich nicht kennzeichnen: ${messageOf(err)}`)
  }
}

// Testgriff (#170): eine Pause vor dem Speichern der Auswertung, damit ein Test einen Abbruch genau
// in das Fenster zwischen der Antwort der KI und dem Speichern legen kann. Von außen lässt sich
// dieser Zeitpunkt sonst nicht treffen. Ohne die Variable gibt es keine Pause.
const ASSESSMENT_DELAY_MS = Math.max(0, Number(process.env.NKA_TEST_ASSESSMENT_DELAY_MS) || 0)

// Die Auswertung speichern (Belegbuchung, #170), erst nach Erfolg der KI; ein Abbruch speichert
// nichts. Objekt: das des Belegs im Posteingang, sonst das mitgeschickte, sonst bei einem einzigen
// Objekt dieses. Jahr: aus dem Beleg, sonst das gewählte (siehe `chosen` unten: das der früheren
// Auswertung, sonst das am Beleg im Posteingang, sonst das mitgeschickte), sonst das laufende.
// Misslingt das Speichern, kommt das Ergebnis trotzdem an, nur ohne Auswertung; die
// Oberfläche sagt dann, dass sich nichts buchen lässt.
//
// **Ein Abbruch speichert nichts**, auch wenn er erst nach der Antwort der KI ankommt. Geprüft
// wird im Schreibvorgang selbst, unmittelbar vor dem Speichern: Der Abbruch setzt `signal`
// synchron, und die Schlange lässt zwischen Prüfung und Speichern keine andere Anfrage herein.
// Bei einem Beleg aus dem Posteingang blieben sonst seine offenen Zeilen still ersetzt.
//
// **Jahr und Objekt der Auswertung werden zu denen des Belegs**, solange keine Zeile gebucht ist
// (das Objekt nur, wenn der Beleg noch keines hat; sonst kam es ohnehin von dort): Der Posteingang
// zeigt den Beleg sonst im Jahr des Formulars, obwohl die Auswertung ihn einem anderen zuordnet
// (eine Rechnung von 2026, hochgeladen auf der Seite des Jahres 2024). Ist etwas gebucht, ergibt
// sich beides aus der Position und die Angabe am Beleg sagt nichts mehr.
// `origin` (#189): Herkunft E-Rechnung mit Rechnungsnummer, Notizen und je Zeile, ob der Lohnanteil nur vorgeschlagen ist.
// Eine abgelehnte E-Rechnung, die danach die KI ausgewertet hat, trägt den Grund als Notiz (`source: 'ki'`): Die Zeilen sind
// rot, und eine Abschlagsrechnung lässt sich nicht ungesehen neben der Schlussrechnung buchen.
type AssessmentOrigin = { source: 'e-rechnung' | 'ki', invoiceNumber: string | null, eInvoiceNotes: string[], laborGuessed: boolean[], inputVat?: PositionInputVat[], service?: PositionService[] }
const refusedOrigin = (e: EInvoiceResult | null): AssessmentOrigin | undefined =>
  (e?.kind === 'refused' ? { source: 'ki', invoiceNumber: null, eInvoiceNotes: [e.reason], laborGuessed: [] } : undefined)

async function rememberAssessment(req: Request, file: DocumentSource, extraction: Extraction, signal: AbortSignal, origin?: AssessmentOrigin): Promise<AssessmentView | null> {
  const body = bodyObject(req)
  const sent = yearOf(body.year)
  try {
    if (ASSESSMENT_DELAY_MS > 0) await new Promise((resolve) => setTimeout(resolve, ASSESSMENT_DELAY_MS))
    // Die Prüfsumme braucht nur der Rückfall einer fehlenden Zeile; lässt sie sich nicht rechnen,
    // entsteht die Zeile ohne, und der Belegordner trägt sie später nach.
    const sha256 = await hashFile(file.path).catch(() => '')
    return await writeData(async (db) => {
      if (signal.aborted) return null
      const row = (await uploadRows(db)).get(file.filename)
      const properties = await listProperties(db)
      const asked = typeof body.propertyId === 'string' && properties.some((p) => p.id === body.propertyId) ? body.propertyId : null
      const [only, ...more] = properties
      const detected = detectedYear(extraction)
      // Das gewählte Jahr, in dieser Reihenfolge:
      // 1. Hat der Beleg schon eine Auswertung, deren gewähltes Jahr (L1 der Durchsicht von #201).
      //    Nach der ersten Auswertung liegt der Beleg im Jahr **aus dem Beleg**; nähme eine zweite
      //    Auswertung dieses als gewähltes, würde eine gelbe Zeile grün und „Alle grünen übernehmen“
      //    buchte ungesehen in ein anderes Jahr. Stellt der Nutzer das Jahr am Beleg um, zieht die
      //    Auswertung mit (`placeAssessment` setzt `requestedYear`), sein Wille gilt also auch hier.
      // 2. Sonst das Jahr am Beleg im Posteingang: Ohne Auswertung hat es der Nutzer oder der Ordner
      //    gesetzt, nie eine Platzierung nach einer Auswertung (Abnahme B3). Das Jahr der
      //    Seitenleiste, das der Browser mitschickt, überschreibt es nicht.
      // 3. Sonst das mitgeschickte.
      const previous = await readAssessmentOfFile(db, file.filename)
      const chosen = previous
        ? previous.assessment.requestedYear ?? (sent || null)
        : row?.year ?? (sent || null)
      const propertyId = row?.propertyId ?? asked ?? (only && more.length === 0 ? only.id : null)
      if (signal.aborted) return null
      const record = await saveAssessment(db, {
        file: file.filename,
        propertyId,
        year: detected ?? chosen ?? new Date().getFullYear(),
        detectedYear: detected,
        // Das gewählte Jahr bleibt gespeichert, auch ohne Objekt (#208): Weicht das Jahr aus dem
        // Beleg davon ab, ist die Ampel gelb, und „Alle grünen übernehmen“ bucht die Zeile nicht
        // ungesehen in ein anderes Jahr. Den Zeitraum bildet saveAssessment.
        requestedYear: chosen,
        // Der gewählte Zeitraum (#208): der einer früheren Auswertung, sonst der mitgeschickte (die
        // Seite, von der aus ausgewertet wurde). Er gilt nur, wenn es ihn für das Objekt gibt und er im
        // gewählten Jahr beginnt; sonst bildet saveAssessment ihn aus dem Jahr (#985: vorher fiel er
        // weg, sobald der Beleg ein Jahr trug, und der Eingang legt jeden Beleg vorher mit Jahr ab).
        requestedPeriod: previous ? previous.assessment.requestedPeriod : parsePeriodKey(body.period),
        ...serviceOfExtraction(extraction),
        vendor: extraction.vendor ?? null,
        invoiceDate: isCalendarDay(extraction.invoiceDate) ? extraction.invoiceDate : null,
        totalGrossCents: typeof extraction.totalGrossEur === 'number' ? Math.round(extraction.totalGrossEur * 100) : null,
        amountsAdjusted: extraction.amountsAdjusted ?? null,
        laborFromTotal: extraction.laborFromTotal === true,
        ...(origin ? { source: origin.source, invoiceNumber: origin.invoiceNumber, eInvoiceNotes: origin.eInvoiceNotes } : {}),
        // Die enthaltene Umsatzsteuer je Zeile aus der E-Rechnung (#316), nur wenn der Betrag der Zeile der gelesene ist.
        lines: linesFromExtraction(extraction).map((l, i) => {
          const vat = origin?.inputVat?.[i] ?? null
          const service = origin?.service?.[i]
          return { ...l, laborGuessed: origin?.laborGuessed[i] ?? false, ...(vat !== null && l.amountCents !== null ? { inputVatCents: vat.inputVatCents, inputVatByRate: vat.inputVatByRate } : {}), serviceFrom: service?.from ?? null, serviceTo: service?.to ?? null }
        }),
      }, { id: newId(), now: new Date().toISOString() })
      if (origin?.source === 'e-rechnung') await retitleCurrentGroup(db, 'Beleg aus der E-Rechnung übernommen')
      if (!record.lines.some((l) => l.costItemId !== null)) {
        const placement: Placement = row?.propertyId ? { year: record.assessment.year } : { year: record.assessment.year, propertyId: record.assessment.propertyId }
        await placeUpload(db, file.filename, placement, () => describeFile(UPLOAD_DIR, file.filename, undefined, sha256))
      }
      return viewRecord(db, record, UPLOAD_DIR)
    })
  } catch (err) {
    console.warn(`Die Auswertung zu ${file.filename} ließ sich nicht speichern: ${messageOf(err)}`)
    return null
  }
}

// Die Rechnungsansicht einer E-Rechnung als XML-Datei (#189, PR 3): das gelesene Modell als JSON, die Oberfläche zeigt es
// lesbar. Die Datei selbst geht unter /uploads nur als Download hinaus (uploads.ts). Gelesen wird nur ein reiner
// Dateiname im Belegordner.
app.get('/api/e-invoice/:file', async (req, res) => {
  // Wie PUT und DELETE /api/uploads/:file: der Pfad nur aus dem reinen Dateinamen (CodeQL js/path-injection)
  const name = path.basename(req.params.file)
  const full = path.join(UPLOAD_DIR, name)
  if (name !== req.params.file || name === '.' || name === '..' || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return res.status(404).json({ error: 'Diesen Beleg gibt es nicht (mehr).' })
  }
  const view = path.extname(name).toLowerCase() === '.xml' ? viewEInvoice(await fs.promises.readFile(full)) : null
  if (!view) return res.status(415).json({ error: 'Dieser Beleg ist keine E-Rechnung als XML-Datei.' })
  res.json(view)
})

// Nur Rechnungen. Die Oberfläche nutzt die Route seit #490 nicht mehr (Schnellerfassung und Kosten werten über
// /api/intake aus); sie bleibt für Tabs aus älteren Fassungen und wird später entfernt.
app.post('/api/extract', fileWithPages, async (req: Request, res: Response) => {
  const file = await documentOf(req, res)
  if (!file) return
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  let eInvoice: EInvoiceResult | null = null
  try {
    eInvoice = await eInvoiceOf(req, file)
    if (eInvoice?.kind === 'read') {
      const { extraction, assessment } = await takeEInvoice(req, file, eInvoice, signal)
      return answer.done({ file: file.filename, extraction, assessment, stats })
    }
    if (isXmlDocument(file)) return answer.fail(notTaken(file, eInvoice, stats))
    const result = await extractFromFile(file.path, file.mimetype, effectiveSettings(), { ...aiInput(req), signal, stats, onProgress })
    await rememberInvoiceDate(file.filename, result.invoiceDate)
    const assessment = await rememberAssessment(req, file, result, signal, refusedOrigin(eInvoice))
    answer.done({ file: file.filename, extraction: result, assessment, stats, ...refusalOf(eInvoice) })
  } catch (err) {
    answer.fail(failureOf(file, err, stats, refusalOf(eInvoice)))
  }
})

// Eine E-Rechnung aus dem PDF (#189): Die Angaben stehen im XML, gefragt wird kein Modell. Danach derselbe Weg wie
// eine KI-Antwort (normalizeAmounts → toExtraction → Belegbuchung), mit Herkunft, Rechnungsnummer und Notizen.
async function takeEInvoice(req: Request, file: DocumentSource, read: Extract<EInvoiceResult, { kind: 'read' }>, signal: AbortSignal): Promise<{ extraction: Extraction, assessment: AssessmentView | null }> {
  const extraction = toExtraction(normalizeAmounts(read.raw))
  await rememberInvoiceDate(file.filename, extraction.invoiceDate)
  const assessment = await rememberAssessment(req, file, extraction, signal, {
    source: 'e-rechnung', invoiceNumber: read.invoiceNumber, eInvoiceNotes: read.notes, laborGuessed: read.laborGuessed, inputVat: read.inputVat, service: read.service,
  })
  return { extraction, assessment }
}

// Universeller Eingang (Schuhkarton): erkennt automatisch, ob die Datei eine Rechnung oder
// ein Zählerfoto ist, und liefert die passende KI-Auswertung. Antwort ist eine diskriminierte
// Union über `kind`. Schnellerfassung und Kosten werten beide hierüber aus (#490); für eine Rechnung antwortet die
// Route wie `/api/extract` (api-ki-beleg.test.ts). Ein Bild fragt vorher nach der Belegart, außer der Browser schickt
// `docType=rechnung` (Seite Kosten, „Als Rechnung auswerten“ an einem erkannten Zählerfoto).
app.post('/api/intake', fileWithPages, async (req: Request, res: Response) => {
  const file = await documentOf(req, res)
  if (!file) return
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  let meterPhoto = false
  let eInvoice: EInvoiceResult | null = null
  try {
    eInvoice = await eInvoiceOf(req, file)
    if (eInvoice?.kind === 'read') {
      await unmarkMeterPhoto(req, file.filename)
      const { extraction, assessment } = await takeEInvoice(req, file, eInvoice, signal)
      return answer.done({ file: file.filename, kind: 'rechnung', extraction, assessment, stats })
    }
    if (isXmlDocument(file)) return answer.fail(notTaken(file, eInvoice, stats))
    const settings = effectiveSettings()
    const material = { ...aiInput(req), signal, stats, onProgress }
    // Sagt der Browser, dass es eine Rechnung ist (Seite Kosten, „Als Rechnung auswerten“; #490), fragt der Server das
    // Modell nicht nach der Belegart: kein zusätzlicher Aufruf und keine Verwechslung mit einem Zählerfoto.
    const docType = bodyObject(req).docType === 'rechnung' ? 'rechnung' : await classifyDocType(file.path, file.mimetype, settings, { signal, stats, onProgress })
    if (docType === 'zaehlerstand') {
      // Ein Zählerfoto belegt keine Kosten: als solches kennzeichnen und ohne Objekt, damit es in
      // keinem Posteingang als Beleg wartet und beim Nachreichen nicht angeboten wird (Durchsicht).
      meterPhoto = true
      await markMeterPhoto(file.filename)
      const reading = await extractMeterReading(file.path, file.mimetype, settings, material)
      answer.done({ file: file.filename, kind: 'zaehler', reading, stats, ...refusalOf(eInvoice) })
    } else {
      await unmarkMeterPhoto(req, file.filename)
      const extraction = await extractFromFile(file.path, file.mimetype, settings, material)
      await rememberInvoiceDate(file.filename, extraction.invoiceDate)
      const assessment = await rememberAssessment(req, file, extraction, signal, refusedOrigin(eInvoice))
      answer.done({ file: file.filename, kind: 'rechnung', extraction, assessment, stats, ...refusalOf(eInvoice) })
    }
  } catch (err) {
    answer.fail(failureOf(file, err, stats, { meterPhoto, ...refusalOf(eInvoice) }))
  }
})

// ---------- KI: Messdienstabrechnung und Lieferantenrechnung (Heizung PR 20, #103) ----------
//
// Beide Routen antworten wie /api/extract (Strom mit Fortschritt, Abbruch über die Kennung) und speichern
// nichts außer dem Beleg im Belegarchiv: Was die KI liest, ist ein Vorschlag, den die Seite Heizkosten zeigt;
// übernommen wird über die bestehenden Routen, wenn der Vermieter es will. Der Beleg liegt mit Objekt und
// Jahr aus dem Formular im Posteingang, bis er an eine Position kommt (die Messdienstabrechnung mit
// „Positionen anlegen“); eine Lieferung hat keinen Beleg. Eine Auswertung für die Belegbuchung (#170)
// entsteht hier nicht: Ihre Zeilen sind Rechnungspositionen, keine Nutzerzeilen oder Lieferungen.
//
// Lehnt die Route ab, bevor ausgewertet wird, verschwindet der Beleg wieder, den multer schon abgelegt hat.
const discardUpload = (req: Request): void => {
  const f = uploadedFile(req)
  if (f) fs.rmSync(f.path, { force: true })
}
async function plantForAi(req: Request, res: Response): Promise<HeatingPlant | null> {
  const id = req.params.id
  const plant = await readData(async (db) => (await readHeatingPlants(db)).find((p) => p.id === id) ?? null)
  if (!plant) {
    discardUpload(req)
    res.status(404).json({ error: NO_PLANT })
  }
  return plant
}
const SERVICE_ONLY = 'Eine Messdienstabrechnung lässt sich nur bei einer Heizanlage, die ein Messdienst oder die Gemeinschaft abrechnet, übernehmen. Stellen Sie das unter Stammdaten bei der Heizung ein.'

app.post('/api/heating-plants/:id/service-statement', fileWithPages, async (req: Request, res: Response) => {
  const plant = await plantForAi(req, res)
  if (!plant) return
  if (plant.method !== 'service') {
    discardUpload(req)
    return res.status(400).json({ error: SERVICE_ONLY })
  }
  const file = await documentOf(req, res)
  if (!file) return
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  try {
    const extraction = await extractServiceStatement(file.path, file.mimetype, effectiveSettings(), { ...aiInput(req), signal, stats, onProgress })
    answer.done({ file: file.filename, extraction, stats })
  } catch (err) {
    answer.fail(failureOf(file, err, stats))
  }
})

app.post('/api/heating-plants/:id/fuel-invoice', fileWithPages, async (req: Request, res: Response) => {
  const plant = await plantForAi(req, res)
  if (!plant) return
  const file = await documentOf(req, res)
  if (!file) return
  const answer = aiResponse(req, res)
  const { signal, stats, onProgress } = answer
  try {
    const extraction = await extractFuelInvoice(file.path, file.mimetype, effectiveSettings(), { ...aiInput(req), signal, stats, onProgress })
    await rememberInvoiceDate(file.filename, extraction.invoiceDate)
    answer.done({ file: file.filename, extraction, stats })
  } catch (err) {
    answer.fail(failureOf(file, err, stats))
  }
})

// ---------- Belegbuchung (#170) ----------
//
// Vorschau und Buchung einer gespeicherten Auswertung. Gebucht wird **immer im Objekt der
// Auswertung**, nie im Objekt, das die Oberfläche gerade zeigt: Ein Tab, der noch auf einem
// anderen Objekt steht, bucht sonst ins falsche Haus. `?property=` gilt deshalb nur für die Liste.
const decisionsFrom = (req: Request) => {
  const parsed = parseDecisions(bodyObject(req).decisions)
  if ('error' in parsed) throw new RouteProblem(400, parsed.error)
  return parsed.decisions
}

app.get('/api/assessments', async (req, res) => {
  res.json(await readData(async (db) => viewAssessments(db, await propertyOf(db, req), req.query.open === '1', UPLOAD_DIR)))
})

app.get('/api/assessments/:id', async (req, res) => {
  res.json(await readData((db) => viewAssessment(db, req.params.id, UPLOAD_DIR)))
})

app.put('/api/assessments/:id', async (req, res) => {
  const body = bodyObject(req)
  res.json(await writeData(async (db) => {
    // Erst fragen, dann schreiben: Fehlt die Auswertung oder ihr Beleg, antwortet die Route mit 404,
    // und zwar bevor Jahr oder Objekt geändert sind. Sonst stünde die Änderung, obwohl der Aufrufer
    // einen Fehler sieht (Schlussdurchsicht, M4).
    const current = await viewAssessment(db, req.params.id, UPLOAD_DIR)
    const change: { year?: number, propertyId?: string | null, byPayment?: boolean, paidOn?: string | null } = {}
    if (Object.hasOwn(body, 'byPayment')) {
      if (typeof body.byPayment !== 'boolean' || Object.hasOwn(body, 'year') || Object.hasOwn(body, 'propertyId')) throw new RouteProblem(400, 'Nach Zahlung oder nach Leistungszeitraum: Schicken Sie dafür nur `byPayment` mit true oder false.')
      change.byPayment = body.byPayment
    }
    if (Object.hasOwn(body, 'paidOn')) {
      if (change.byPayment !== true) throw new RouteProblem(400, 'Ein Zahlungsdatum gibt es nur, wenn der Beleg nach Zahlung gebucht wird.')
      if (body.paidOn !== null && !isCalendarDay(body.paidOn)) throw new RouteProblem(400, 'Bitte geben Sie das Zahlungsdatum als Tag an.')
      if (isCalendarDay(body.paidOn) && !plausiblePaidOn(current, body.paidOn)) throw new RouteProblem(400, 'Bitte prüfen Sie das Jahr des Zahlungsdatums: Es liegt mehr als zehn Jahre neben dem Rechnungsdatum.')
      change.paidOn = isCalendarDay(body.paidOn) ? body.paidOn : null
    }
    if (Object.hasOwn(body, 'year')) {
      const stored = (await readAssessment(db, req.params.id))?.assessment
      if (stored?.byPayment === true && stored.propertyId !== null && !isCalendarRules(await rulesForProperty(db, stored.propertyId))) {
        throw new RouteProblem(400, 'Dieser Beleg wird nach Zahlung gebucht. Bei einem abweichenden Abrechnungsjahr entscheidet darüber das Zahlungsdatum, nicht das Jahr der Buchung.')
      }
      const year = yearOf(body.year)
      if (year === false || year === null) throw new RouteProblem(400, 'Das Jahr muss eine ganze Zahl sein, etwa 2025.')
      change.year = year
    }
    if (Object.hasOwn(body, 'propertyId')) change.propertyId = await placementProperty(db, body.propertyId)
    const placed = await placeAssessment(db, req.params.id, change)
    if (placed === 'missing') throw new RouteProblem(404, 'Diese Auswertung gibt es nicht (mehr). Bitte laden Sie die Seite neu.')
    if (placed === 'booked') throw new RouteProblem(409, `Zeilen dieses Belegs sind schon gebucht. ${change.byPayment === undefined ? 'Objekt und Jahr lassen' : 'Ob er nach Zahlung oder nach Leistungszeitraum bucht, lässt'} sich deshalb nicht mehr ändern. Lösen Sie zuerst die Buchung dieser Zeilen oder löschen Sie die Position, an der sie hängen.`)
    // Der Beleg zieht mit, solange nichts gebucht ist, sonst stünde er im Posteingang woanders als
    // seine Auswertung. Ohne Zeile (Datenbankfehler beim Hochladen) entsteht sie hier; die
    // Prüfsumme trägt der Belegordner nach.
    const record = await readAssessment(db, req.params.id)
    if (record && !record.lines.some((l) => l.costItemId !== null)) {
      const { file, year, propertyId } = record.assessment
      await placeUpload(db, file, { year, propertyId }, () => describeFile(UPLOAD_DIR, file))
    }
    return viewAssessment(db, req.params.id, UPLOAD_DIR)
  }))
})

app.post('/api/assessments/:id/plan', async (req, res) => {
  const decisions = decisionsFrom(req)
  res.json(await readData((db) => previewBooking(db, req.params.id, decisions, UPLOAD_DIR)))
})

app.post('/api/assessments/:id/book', async (req, res) => {
  const decisions = decisionsFrom(req)
  const token: unknown = bodyObject(req).token
  if (typeof token !== 'string' || token === '') {
    throw new RouteProblem(400, 'Gebucht wird nur, was die Vorschau gezeigt hat. Bitte zeigen Sie zuerst die Vorschau an.')
  }
  // Jede 409 bringt den Stand mit, mit dem die Oberfläche weitermacht. Die eine Ausnahme ist ein
  // `BookingRefusal(409)` aus der Transaktion von bookAssessment (eine Position ist verschwunden):
  // Er geht über die Fehlerbehandlung ohne Stand hinaus. Erreichbar ist er nicht, solange Planen
  // und Schreiben im selben Vorgang der Schreibschlange geschehen; wer das trennt, ergänzt hier
  // den Stand.
  const { outcome, assessment } = await writeData(async (db) => {
    const result = await bookAssessment(db, req.params.id, decisions, token, { uploadDir: UPLOAD_DIR, newId })
    // Der Verlauf nennt, was die Buchung getan hat (`bookingTitle`), damit zwei Schritte derselben Rechnung unterscheidbar sind.
    if (result.kind === 'done' && result.changed) await retitleCurrentGroup(db, bookingTitle(decisions))
    return { outcome: result, assessment: await viewAssessment(db, req.params.id, UPLOAD_DIR) }
  })
  const reply = bookingResponse(outcome, assessment)
  res.status(reply.status).json(reply.body)
})

// Belegordner (#170): alle hochgeladenen Dateien mit Originalname, Hochladezeit und Prüfsumme.
//
// Die Angaben aus der Datenbank gelten, wo es sie gibt; sonst wird der Beleg aus der Datei
// beschrieben. **Ohne Datenbank bleibt die Liste trotzdem vollständig**, nur ohne Posteingang:
// Belege sind Dateien, und sie zu sehen soll nicht davon abhängen, ob gerade die Datenbank trägt.
//
// **Prüfsummen fehlender Zeilen werden nachgetragen, einmal und im Hintergrund** (`backfillUploads`):
// Bis dahin ist `sha256` leer, und die Liste antwortet sofort. Vorher rechnete jeder Start sie
// synchron und im Speicher neu, und eine große Altablage hielt dabei den ganzen Server an.
const NO_LINKS: UploadLinks = { bookedItemIds: [], bookedCents: {}, assessment: null }

// Zeilen und Buchungen der Belege, gemerkt bis zum nächsten Schreiben (#1079): Die Übersicht aller Objekte fragt je Objekt
// nach seinen Belegen, und bei 26.000 Belegen kostete jedes Lesen beider Tabellen über 100 ms. Gilt, solange die Marke der
// Verbindung (stockCache.ts) dieselbe ist; jedes Schreiben, auch über eine fremde Verbindung, ergibt eine neue. Ohne Marke
// (im Schreibvorgang) wird gelesen. Das Ergebnis teilen die Anfragen; niemand ändert es.
const dataStateMemo = new WeakMap<object, { key: string; values: Map<string, unknown> }>()
async function onDataState<T>(db: object, name: string, compute: () => Promise<T>): Promise<T> {
  const key = stockStateOf(db)?.key
  if (key === undefined) return compute()
  let kept = dataStateMemo.get(db)
  if (kept?.key !== key) dataStateMemo.set(db, (kept = { key, values: new Map() }))
  if (kept.values.has(name)) return kept.values.get(name) as T
  const value = await compute()
  kept.values.set(name, value)
  return value
}

//
// **Nur, was die Seite braucht** (#1079, uploadScope.ts): `?property=` die Belege eines Objekts, `?unlinked=1` die Belege
// ohne Position. Ohne Datenbank gibt es dafür keine Positionen; dann kommt die ganze Liste wie bisher.
app.get('/api/uploads', async (req, res) => {
  const rows = await readData((db) => onDataState(db, 'uploadRows', () => uploadRows(db))).catch(() => null)
  // Ohne Datenbank bleibt die Liste vollständig, nur ohne Posteingang und ohne Buchungen.
  const links = await readData((db) => onDataState(db, 'uploadLinks', () => uploadLinks(db))).catch(() => new Map<string, UploadLinks>())
  const loanLinks = await readData((db) => onDataState(db, 'loanLinks', () => loanLinksByFile(db))).catch(() => new Map<string, UploadLoanLink[]>())
  const loanFiles = new Map([...loanLinks].map(([file, list]) => [file, new Set(list.flatMap((l) => l.propertyIds))]))
  const archiveUrl = archiveConnection()?.url ?? null
  const source = archiveUrl === null ? null : archiveSource(archiveUrl)
  const origins = await readData((db) => onDataState(db, `fetchedByUpload ${source}`, () => fetchedByUpload(db, source))).catch(() => new Map<string, FetchedDocument & { linked: boolean }>())
  const originOf = (file: string): Pick<UploadEntry, 'archive'> => {
    const d = origins.get(file)
    return d ? { archive: { title: d.title, url: d.linked ? `${archiveUrl}/documents/${d.documentId}` : null, matched: d.outcome === 'matched' } } : {}
  }
  const property = typeof req.query.property === 'string' && req.query.property !== '' ? req.query.property : null
  const scope: UploadScope | null = req.query.unlinked === '1' ? { kind: 'unlinked', ...(property !== null ? { propertyId: property } : {}) }
    : property !== null ? { kind: 'property', propertyId: property } : null
  const costItems = scope === null || rows === null ? null : (await readData(readStock).catch(() => null))?.costItems ?? null
  let names: string[] | undefined
  if (scope !== null && rows !== null && costItems !== null) {
    const all = fs.readdirSync(UPLOAD_DIR)
    const only = filesInScope(scope, { files: all, rows, links, costItems, loanFiles })
    names = all.filter((name) => only.has(name))
  }
  const list: UploadEntry[] = describeFolder(UPLOAD_DIR, rows ?? new Map<string, UploadRow>(), names)
    .map((u) => ({ ...u, ...(links.get(u.file) ?? NO_LINKS), ...originOf(u.file), ...(loanLinks.has(u.file) ? { atLoan: true, loanLinks: loanLinks.get(u.file) ?? [] } : {}) }))
  // Ohne den Kontext der Anfrage: Das Nachtragen ist Systemarbeit und kein Schritt im Verlauf.
  if (rows && list.some((u) => !u.sha256)) requestScope.exit(() => void backfillUploads())
  // `?fields=coverage` (#1079): nur Datei und gebuchte Positionen, für „Belege vollständig“ der Übersicht aller Objekte
  if (req.query.fields === 'coverage') {
    const coverage: UploadCoverage[] = list.map((u) => ({ file: u.file, bookedItemIds: u.bookedItemIds }))
    res.json(coverage)
    return
  }
  res.json(list)
})

// Trägt zu jedem Beleg ohne Zeile (oder ohne Prüfsumme) die Zeile nach. Je Beleg ein eigener
// Lese- und Schreibvorgang, dazwischen kommt jede andere Anfrage dran. Läuft höchstens einmal
// zugleich; ein zweiter Aufruf während des Laufs wartet auf denselben.
let backfillRunning: Promise<void> | null = null
function backfillUploads(): Promise<void> {
  backfillRunning ??= (async () => {
    try {
      const rows = await readData(uploadRows)
      for (const info of describeFolder(UPLOAD_DIR, rows)) {
        if (info.sha256) continue
        try {
          const sha256 = await hashFile(path.join(UPLOAD_DIR, info.file))
          const row = { ...rowOf(info), sha256 }
          await writeData(async (db) => {
            const current = (await uploadRows(db)).get(info.file)
            if (current) await recordUpload(db, { ...current, sha256 })
            else await recordIfMissing(db, row)
          })
        } catch (err) {
          // Verschwunden oder unlesbar: beim nächsten Mal wieder, die Liste übergeht ihn ohnehin.
          console.warn(`Prüfsumme zu ${info.file} nicht nachgetragen: ${messageOf(err)}`)
        }
      }
    } catch (err) {
      console.warn(`Prüfsummen nicht nachgetragen: ${messageOf(err)}`)
    } finally {
      backfillRunning = null
    }
  })()
  return backfillRunning
}

// ---------- Belege aus Paperless-ngx (#1246) ----------
// Die Regeln stehen in documentArchive.ts. Der Lauf schreibt neben der Anfrage und nennt dem Verlauf deshalb selbst, was
// er tut; `requestScope.exit` nimmt ihm die Anfrage, sonst zählte das Nachtragen der Prüfsummen zu ihr.
const ARCHIVE = documentArchive({
  uploadDir: UPLOAD_DIR,
  read: (work) => readData(work),
  write: (work, meta) => onDatabase((opened) => opened.write(work, meta)),
  completeHashes: () => backfillUploads(),
  blocked: () => (shuttingDown ? SHUTTING_DOWN : restoreRunning ? 'Gerade wird ein Stand eingespielt. Bitte holen Sie die Belege danach.' : movedNow() ? 'Diese Daten sind ins Programmfenster umgezogen.' : null),
})
app.get('/api/document-archive', async (_req, res) => res.json(await ARCHIVE.view()))
app.put('/api/document-archive/connection', async (req, res) => {
  const { url, token } = bodyObject(req)
  await ARCHIVE.connect(url, token)
  res.json(await ARCHIVE.view())
})
app.delete('/api/document-archive/connection', async (_req, res) => {
  ARCHIVE.disconnect()
  res.json(await ARCHIVE.view())
})
app.get('/api/document-archive/tags', async (_req, res) => res.json(await ARCHIVE.tags()))
app.put('/api/document-archive', async (req, res) => {
  await ARCHIVE.choose(bodyObject(req))
  res.json(await ARCHIVE.view())
})
app.get('/api/document-archive/waiting', async (req, res) => res.json({ count: await ARCHIVE.waiting(req.query.again === '1') }))
app.post('/api/document-archive/fetch', async (req, res) => {
  requestScope.exit(() => ARCHIVE.start({ again: bodyObject(req).again === true }))
  res.status(202).json(await ARCHIVE.view())
})
app.delete('/api/document-archive/fetch', async (_req, res) => {
  ARCHIVE.cancel()
  res.json(await ARCHIVE.view())
})

// Objekt, Jahr und Rechnungsdatum eines Belegs ändern (#170, Posteingang). Zugeordnet wird einer
// Position weiterhin über die Position (`PUT /api/costItems/:id` mit `invoiceFile`).
app.put('/api/uploads/:file', async (req, res) => {
  const name = path.basename(req.params.file)
  const full = path.join(UPLOAD_DIR, name)
  if (name !== req.params.file || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).json({ error: 'Datei nicht gefunden' })
  const body = bodyObject(req)
  const changes: Placement = {}
  if (Object.hasOwn(body, 'year')) {
    const year = yearOf(body.year)
    if (year === false) return res.status(400).json({ error: YEAR_INVALID })
    changes.year = year
  }
  if (Object.hasOwn(body, 'invoiceDate')) {
    const value: unknown = body.invoiceDate
    if (value !== null && value !== '' && !isCalendarDay(value)) return res.status(400).json({ error: 'Das Rechnungsdatum muss ein Datum als JJJJ-MM-TT sein oder fehlen.' })
    changes.invoiceDate = isCalendarDay(value) ? value : null
  }
  // Hat der Beleg noch keine Zeile, entsteht sie hier, und zwar gleich mit Prüfsumme
  const sha256 = await hashFile(full)
  const row = await writeData(async (db) => {
    if (Object.hasOwn(body, 'propertyId')) changes.propertyId = await placementProperty(db, body.propertyId)
    // Der Zeitraum (#1029) gilt für Objekt und Jahr nach dieser Änderung. Ohne ihn leert ein geändertes Jahr oder Objekt
    // den bisherigen (`placeUpload`), ebenso ein geändertes Rechnungsdatum: Dann gilt wieder, was aus beiden folgt.
    if (Object.hasOwn(body, 'period')) {
      const current = (await uploadRows(db)).get(name)
      const propertyId = changes.propertyId !== undefined ? changes.propertyId : current?.propertyId ?? null
      const period = await placementPeriod(db, propertyId, changes.year !== undefined ? changes.year : current?.year ?? null, body.period)
      if (period === false) throw new RouteProblem(400, PERIOD_INVALID)
      // Durchsicht S1 mit Nachprüfung: Bucht eine Auswertung am Beleg, folgt der Zeitraum ihr. Ob ein gewählter Zeitraum
      // geht, sagt allein, wohin sie nach dem Umziehen bucht (`periodAfterPlacing`, auch beim Wechsel des Objekts; dieselbe
      // Regel sperrt in der Oberfläche). Weicht das ab (das Rechnungsdatum bindet sie), stünden Beleg und Auswertung in zwei
      // Zeiträumen: 409, bevor etwas geschrieben ist.
      const assessed = (await uploadLinks(db)).get(name)?.assessment
      const assessedProperty = changes.propertyId !== undefined ? changes.propertyId : assessed?.propertyId
      if (period !== null && assessed && assessedProperty === propertyId) {
        const landing = await periodAfterPlacing(db, name, {
          year: typeof changes.year === 'number' ? changes.year : undefined, propertyId: changes.propertyId, period, invoiceDate: changes.invoiceDate,
        })
        if (landing !== null && landing !== period) throw new RouteProblem(409, PERIOD_FOLLOWS_ASSESSMENT)
      }
      changes.period = period
    } else if (changes.invoiceDate !== undefined) changes.period = null
    const placed = await placeUpload(db, name, changes, () => describeFile(UPLOAD_DIR, name, undefined, sha256))
    // Die Auswertung desselben Belegs zieht mit (Belegbuchung), solange keine Zeile gebucht ist;
    // ist etwas gebucht, lehnt placeAssessment ab und sie bleibt, wie sie ist. Ein geleertes Jahr
    // lässt ihr Jahr stehen, denn eine Auswertung hat immer eines.
    const assessment = await readAssessmentOfFile(db, name)
    if (assessment) {
      const follow: { year?: number, propertyId?: string | null, period?: PeriodKey } = {}
      if (typeof changes.year === 'number') follow.year = changes.year
      if (changes.propertyId !== undefined) follow.propertyId = changes.propertyId
      if (changes.period != null) follow.period = changes.period
      await placeAssessment(db, assessment.assessment.id, follow)
      if (changes.invoiceDate !== undefined) await followInvoiceDate(db, assessment.assessment.id, changes.invoiceDate)
    }
    return placed
  })
  const info = row ? describeFile(UPLOAD_DIR, name, row) : null
  if (!info) return res.status(404).json({ error: 'Datei nicht gefunden' })
  res.json(info)
})

// Beleg löschen - nur wenn keine Kostenposition mehr darauf verweist.
//
// **Gefragt wird die Datenbank und nicht die db.json.** Die Frage nach der Verknüpfung ist die
// einzige Sicherung, die zwischen einem Klick im Belegordner und einer gelöschten Rechnung
// steht. Fragte sie weiter die Datei, sähe sie nach dem Umstieg einen leeren Bestand, jeder
// Beleg gälte als unbenutzt, und der Klick löschte die Rechnung unter einer Kostenposition weg.
app.delete('/api/uploads/:file', async (req, res) => {
  const name = path.basename(req.params.file) // verhindert Pfad-Ausbrüche
  // Nur eine Datei im Belegordner, wie bei PUT: „..“ besteht `basename` und `existsSync`, und
  // `unlinkSync` auf einen Ordner endete mit 500 (#180); `listedUploads` nimmt nur Dateien.
  // Und nur genau dieser Name (`listedUploads`): Groß/Klein oder eine andere Unicode-Form träfe sonst unter Windows und
  // macOS die Datei, aber nicht ihre Zeile (#974, Durchsicht).
  if (name !== req.params.file || !listedUploads(UPLOAD_DIR).has(name)) return res.status(404).json({ error: 'Datei nicht gefunden' })
  // Prüfung und Vergessen in einem Schreibvorgang: Eine Buchung, die dazwischen ankäme, würde
  // sonst mit der Auswertung gelöscht (Kaskade). Die Datei geht erst danach.
  // Ein älterer Beleg hat womöglich keine Zeile („eine fehlende Zeile ist kein Fehler“); sie entsteht hier als
  // Systemarbeit, damit das Löschen im Verlauf steht und ein Rücksprung den Beleg zurückholen kann (#318).
  const described = describeFile(UPLOAD_DIR, name)
  const inUse = await writeData(async (db) => {
    if ((await invoiceFilesInUse(db, [name])).has(name)) return 'Beleg ist noch mit Kostenpositionen verknüpft.'
    if ((await filesAtLoans(db, [name])).has(name)) return RECEIPT_AT_LOAN
    if (described) await unjournaled(db, () => recordIfMissing(db, rowOf(described)))
    await forgetUpload(db, name)
    await forgetAssessment(db, name)
    return null
  })
  if (inUse !== null) return res.status(409).json({ error: inUse })
  // In den Papierkorb statt gelöscht (#318, Schritt 5, trash.ts). Scheitert das Verschieben, gleicht der nächste Start ab
  // (`reconcileFiles`): Die Zeile ist schon weg, die Datei kommt dann in den Papierkorb.
  try {
    await moveToTrash(DATA_DIR, 'uploads', name)
  } catch (err) {
    console.error(`Der Beleg ${name} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
  }
  res.json({ ok: true })
})

// Mehrere Belege auf einmal löschen (#974, Eingang „Ohne Position“): dieselben Regeln wie DELETE oben, aber in einem
// Schreibvorgang, also **ein Eintrag im Verlauf** („30 Belege gelöscht“) und ein „Rückgängig“ für alle; 30 einzelne
// DELETE ergäben 30 Einträge. Was an einer Position hängt (`inUse`) oder fehlt (`missing`), bleibt und wird genannt; der
// Rest wird gelöscht. 400 nur für einen unbrauchbaren Rumpf.
const MAX_BATCH_DELETE = 1000
app.post('/api/uploads/delete', async (req, res) => {
  const raw = bodyObject(req).files
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every((f): f is string => typeof f === 'string' && f !== '')) {
    throw new RouteProblem(400, 'Bitte nennen Sie die Belege, die gelöscht werden sollen.')
  }
  if (raw.length > MAX_BATCH_DELETE) {
    throw new RouteProblem(400, `Auf einmal lassen sich höchstens ${MAX_BATCH_DELETE} Belege löschen. Bitte wählen Sie weniger aus.`)
  }
  if (raw.some((f) => path.basename(f) !== f || f === '.' || f === '..')) throw new RouteProblem(400, 'Ein Name nennt keinen Beleg im Belegordner.')
  const names = [...new Set(raw)]
  const listed = listedUploads(UPLOAD_DIR)
  const missing = names.filter((name) => !listed.has(name))
  const present = names.filter((name) => !missing.includes(name))
  const described = new Map(present.map((name) => [name, describeFile(UPLOAD_DIR, name)]))
  const { deleted, inUse } = await writeData(async (db) => {
    const used = new Set([...await invoiceFilesInUse(db, present), ...await filesAtLoans(db, present)])
    const deleted = present.filter((name) => !used.has(name))
    // Der Satz im Verlauf: einer mit seinem Namen wie bei DELETE, mehrere mit ihrer Zahl
    const only = deleted.length === 1 && deleted[0] !== undefined ? deleted[0] : null
    const onlyName = only === null ? null : (await uploadRows(db)).get(only)?.originalName || described.get(only)?.originalName || only
    for (const name of deleted) {
      const d = described.get(name)
      if (d) await unjournaled(db, () => recordIfMissing(db, rowOf(d)))
      await forgetUpload(db, name)
      await forgetAssessment(db, name)
    }
    await retitleCurrentGroup(db, onlyName === null ? `${deleted.length} Belege gelöscht` : `Beleg gelöscht: ${onlyName}`)
    return { deleted, inUse: present.filter((name) => used.has(name)) }
  })
  for (const name of deleted) {
    try {
      await moveToTrash(DATA_DIR, 'uploads', name)
    } catch (err) {
      console.error(`Der Beleg ${name} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
    }
  }
  res.json({ deleted, inUse, missing })
})

// ---------- Belege für die Steuer (#170) ----------
// Ein ZIP aller Belege eines Objekts und Jahres nach den Gruppen der Anlage V, samt Übersicht.
// Aufbau und Begründung in taxReceipts.ts.
app.get('/api/receipts/tax/:year', async (req, res) => {
  const year = Number(req.params.year)
  if (!Number.isInteger(year)) return res.status(400).json({ error: 'Ungültiges Jahr' })
  // „Verträge und Dokumente mitnehmen“ (#802, Entwurf 11.5): an, außer mit `documents=0`.
  const withDocuments = req.query.documents !== '0'
  const { propertyId, items, property, rows, links, split, derived, sourceParts, income, documents, documentContext, loanStatements } = await readData(async (db) => {
    const propertyId = await propertyOf(db, req)
    const whole = await readStock(db)
    const stock = narrowToProperty(whole, propertyId)
    const property = (await listProperties(db)).find((p) => p.id === propertyId)
    // Privat und abziehbar je Position aus derselben Rechnung wie die Steuerübersicht (#163), und
    // dieselbe Auswahl der Positionen: das Jahr der Zahlung (#208, seit #255 für jedes Objekt über die Teile).
    // Die Teile einmal, für Übersicht und Auswahl (Durchsicht von #255 PR 1, K5).
    const parts = taxPartsFor(whole, propertyId, year)
    const report = taxReportFor(stockForTaxes(whole), propertyId, year, parts, { asOf: today() })
    const split = new Map(report.expenses.items.map((i) => [i.costItemId, i]))
    const items = taxArchiveItems(stock.costItems, parts)
    // #268 und Heizung PR 19 (N-4): Zeilen der Übersicht ohne Position (Ausgleich beim Betriebsstrom, ausgezahlte
    // CO₂-Erstattung).
    const derived = derivedTaxLines(report)
    // #469: die Teile je Quelle über alle Zeiträume des Objekts, für den Beleg eines Teils, der selbst keinen trägt.
    const sourceParts = partsBySource(stock.costItems)
    // #312 PR 3: das Zugeflossene je Mietverhältnis aus derselben Steuerübersicht, für `Einnahmen.csv`.
    const income = { year: report.year, income: report.income }
    const documents = withDocuments ? await allDocuments(db) : null
    const documentContext = { tenancies: whole.tenancies, units: whole.units, community: property?.kind === 'etw', unassigned: takesUnassignedDocuments(property, whole.settings) }
    // Jahresauszüge der Darlehen, an denen das Objekt im Jahr beteiligt ist (#1148)
    const loanStatements = (withDocuments ? await allLoans(db) : []).filter((l) => loanPropertiesOfYear(l, year).has(propertyId))
      .flatMap((l) => l.files.filter((f) => f.year === year).map((f) => ({ file: f.file, title: loanFileTitle(l.label, f.year, f.originalName), date: `${year}-12-31`, originalName: f.originalName })))
    return { propertyId, items, property, rows: await uploadRows(db), links: await uploadLinks(db), split, derived, sourceParts, income, documents, documentContext, loanStatements }
  })
  const booked = new Map<string, string[]>()
  for (const [file, l] of links) for (const id of l.bookedItemIds) booked.set(id, [...(booked.get(id) ?? []), file])
  const names = new Map<string, string>()
  for (const u of describeFolder(UPLOAD_DIR, rows)) names.set(u.file, u.originalName)
  const plan = planTaxArchive(items, names, booked, split, derived, sourceParts)
  // Ein Auszug an einer Kostenposition des Jahres steht schon unter den Belegen, einer an zwei Darlehen nur einmal.
  const placed = new Set(plan.files.map((f) => f.file))
  const statements = loanStatements.flatMap((f) => {
    if (placed.has(f.file) || !names.has(f.file)) return []
    placed.add(f.file)
    return [{ ...f, serial: rows.get(f.file)?.serial ?? null }]
  })
  const documentPlan = documents === null ? { files: [], csv: null } : planTaxDocuments(documents, documentContext, propertyId, year, statements)
  const out = createZip()
  for (const { zipPath, file } of plan.files) out.addBufferFile(path.join(UPLOAD_DIR, file), zipPath)
  out.zip.addBuffer(Buffer.from(plan.overviewCsv, 'utf8'), 'Übersicht.csv')
  out.zip.addBuffer(Buffer.from(incomeCsv(income), 'utf8'), 'Einnahmen.csv')
  // Dokumente (#802, taxDocuments.ts); eine fehlende Datei kommt nicht mit, die Liste nennt das Dokument trotzdem.
  for (const { zipPath, file, source } of documentPlan.files) {
    const full = source === 'upload' ? path.join(UPLOAD_DIR, file) : documentPath(DATA_DIR, file)
    if (full && fs.existsSync(full)) out.addBufferFile(full, zipPath)
  }
  if (documentPlan.csv !== null) out.zip.addBuffer(Buffer.from(documentPlan.csv, 'utf8'), 'Dokumente.csv')
  const label = (property?.name || 'objekt').normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '') || 'objekt'
  res.set('Content-Disposition', `attachment; filename="belege-steuer-${year}-${label.replace(/[^\x20-\x7e]/g, '_')}.zip"; filename*=UTF-8''${encodeURIComponent(`belege-steuer-${year}-${label}.zip`)}`)
  await sendZip(res, out)
})

// Ein ZIP, das als Strom an den Browser geht (`createZip`, `sendZip`), ohne es vorher im Speicher
// zusammenzusetzen: Ein Backup mit Jahren an Belegen ist schnell Gigabytes groß, und vorher hielt
// der Server es zweimal im Speicher (gemessen: 400 MB Belege, 1,45 GB Arbeitsspeicher). yazl
// schreibt jeden Namen als UTF-8 mit dem Kennzeichen dafür, wie adm-zip vorher, sodass auch
// ältere Versionen das Archiv lesen.
//
// **Der Fehler-Horcher hängt vom ersten Augenblick an.** yazl fragt jede Datei schon in
// `addFile` ab und meldet einen Fehler als Ereignis, auch während das Backup noch auf den
// Schnappschuss der Datenbank wartet; ohne Horcher beendete das den ganzen Server. Kommt der
// Fehler vor dem Senden, gibt es eine Meldung; kommt er mittendrin, sind die Kopfzeilen schon
// gesendet, die Verbindung bricht ab, und der Browser meldet den Download als gescheitert, statt
// eine halbe Datei als fertig abzulegen.
//
// **Datendeskriptor (Bit 3) und Packen.** yazl schreibt eine Datei von der Platte (`addFile`)
// immer mit Datendeskriptor: Größe und Prüfsumme stehen erst hinter den Daten. Leser, die das
// Archiv als Strom lesen, finden das Ende eines **gespeicherten** Eintrags dann nicht (funzip, Java
// ZipInputStream; nachgemessen mit funzip), das eines gepackten schon, denn der Strom endet von
// selbst. Einige (busybox unzip aus einer Pipe) kennen gar keinen Datendeskriptor. Ohne ihn
// schreibt yazl nur aus dem Speicher (`addBuffer`). Daraus:
// - **Backup**: gepackt von der Platte (`addFile`), der Speicher bleibt flach, gleich wie groß der
//   Belegordner ist. Gelesen wird es von Mietfuchs und von Programmen, die das Verzeichnis am Ende
//   lesen (unzip, Python, Explorer, Archivprogramm). Schon Gepacktes (PDF, Fotos, ZIP) mit Stufe 1:
//   Es schrumpft ohnehin kaum. Nur speichern wäre achtmal schneller (gemessen 0,5 s gegen 4 s je
//   100 MB Zufallsdaten), ginge aber nur mit Datendeskriptor.
// - **Steuer-ZIP** (`addBufferFile`): aus dem Speicher und damit ohne Datendeskriptor, schon
//   Gepacktes nur gespeichert. Ein Steuerberater öffnet es mit beliebigen Werkzeugen, und es
//   umfasst nur die Belege eines Objekts und Jahres, also selten mehr als einige zehn MB; so war es
//   mit adm-zip auch.
const ALREADY_PACKED = /\.(pdf|jpe?g|png|webp|heic|heif|zip)$/i
type OutgoingZip = { zip: yazl.ZipFile, addFile: (realPath: string, name: string, options?: { elsewhere?: string, label?: string }) => void, addBufferFile: (realPath: string, name: string) => void, failure: () => Error | null, brokenAt: () => string | null, startSending: () => void }

function createZip(): OutgoingZip {
  const zip = new yazl.ZipFile()
  let failure: Error | null = null
  let sending = false
  // Bei welcher Datei das Lesen abbrach
  let brokenAt: string | null = null
  zip.on('error', (err: Error) => {
    failure ??= err
    if (sending) zip.outputStream.emit('error', err)
  })
  return {
    zip,
    // Erst selbst abfragen: Was sich schon jetzt nicht lesen lässt, ergibt so verlässlich eine
    // Meldung vor dem Senden statt eines abgebrochenen Downloads.
    // **Als Strom ohne angekündigte Größe**: Mit ihr bricht yazl ab, sobald die Datei beim Packen anders lang ist (sie wächst
    // noch, oder ein Platzhalter von OneDrive lädt erst). `elsewhere`: liegt sie beim Lesen schon dort.
    addFile: (realPath, name, { elsewhere, label = name } = {}) => {
      let st: fs.Stats
      try {
        st = fs.statSync(realPath)
      } catch (err) {
        failure ??= err instanceof Error ? err : new Error(String(err))
        return
      }
      zip.addReadStreamLazy(name, { mtime: st.mtime, mode: st.mode, ...(ALREADY_PACKED.test(name) ? { compressionLevel: 1 } : {}) }, (send) => {
        const stream = fs.createReadStream(elsewhere !== undefined && !fs.existsSync(realPath) ? elsewhere : realPath)
        // Ohne diesen Horcher beendete ein Lesefehler den ganzen Server
        stream.on('error', (err) => {
          brokenAt ??= label
          zip.emit('error', err)
        })
        send(null, stream)
      })
    },
    addBufferFile: (realPath, name) => {
      let data: Buffer
      let mtime: Date
      try {
        data = fs.readFileSync(realPath)
        mtime = fs.statSync(realPath).mtime
      } catch (err) {
        failure ??= err instanceof Error ? err : new Error(String(err))
        return
      }
      zip.addBuffer(data, name, { mtime, compress: !ALREADY_PACKED.test(name) })
    },
    failure: () => failure,
    brokenAt: () => brokenAt,
    startSending: () => { sending = true },
  }
}

// `true`, wenn das Archiv vollständig gesendet wurde (das Backup merkt sich nur dann seinen Zeitpunkt).
async function sendZip(res: Response, out: OutgoingZip): Promise<boolean> {
  const early = out.failure()
  if (early) {
    res.status(500).json({ error: `Das Archiv ließ sich nicht erstellen, weil ein Beleg nicht lesbar ist: ${messageOf(early)}` })
    return false
  }
  res.set('Content-Type', 'application/zip')
  out.startSending()
  out.zip.end()
  let sent = true
  await pipeline(out.zip.outputStream, res).catch((err: unknown) => {
    sent = false
    console.error(`Ein ZIP ließ sich nicht vollständig senden: ${messageOf(err)}`)
    res.destroy()
  })
  return sent
}

// ---------- Backup & Wiederherstellen ----------
// Wann zuletzt ein Backup heruntergeladen wurde (backupMark.ts): eine Datei im Datenordner, nicht in der Datenbank.
const BACKUP_MARK = createBackupMark(DATA_DIR)

// **Der Knopf „Backup herunterladen“ ist ein Link**, kein Abruf der Oberfläche (ein Archiv mit allen Belegen gehört
// nicht in den Arbeitsspeicher des Browsers). Scheitert das Backup, zeigte der Browser deshalb das rohe JSON der
// Fehlermeldung, oder er speicherte es mit dem Attribut `download` als „backup.json“ (nachgemessen in Chromium). Wer als
// Browser einem Link folgt (er verlangt `text/html`), bekommt stattdessen eine lesbare Seite mit dem Weg zurück; Skripte
// und `api()` bekommen weiter JSON. Die Oberfläche lädt den Link in einen unsichtbaren Rahmen und zeigt den Satz aus
// `#meldung` in der Karte (client/src/backupView.ts, `frameMessage`). Ohne Stil und Skript, die CSP ließe beides nicht zu.
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
function backupFailure(req: Request, res: Response, status: number, error: string): void {
  if (req.accepts(['json', 'html']) !== 'html') {
    res.status(status).json({ error })
    return
  }
  res.status(status).type('html').send(
    `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Backup nicht erstellt - Mietfuchs</title></head>` +
    `<body><h1>Das Backup wurde nicht erstellt</h1><p id="meldung">${escapeHtml(error)}</p><p>Ihre Daten sind unverändert.</p><p><a href="/">Zurück zu Mietfuchs</a></p></body></html>`,
  )
}

// Was dem Vermieter hilft, wenn der Schnappschuss scheitert: bei Schreibschutz und voller Platte der Satz von
// db/errors.ts, sonst der Weg, der immer geht. Der technische Befund steht auf der Konsole.
const snapshotProblemText = (err: unknown): string => {
  const known = databaseProblem(err)
  if (known && known.status === 503) return known.message
  return `Versuchen Sie es bitte noch einmal. Gelingt es wieder nicht, beenden Sie Mietfuchs und kopieren Sie den ganzen Datenordner (${DATA_DIR}); darin ist alles enthalten.`
}

// Der jüngste Abschluss einer Abrechnung oder Heizkostenabrechnung, für die Erinnerung ans Backup
const latestClosedAt = (stock: Stock): string | null =>
  [...stock.closedSettlements, ...stock.closedHeatingSettlements].reduce<string | null>((latest, c) => (latest === null || c.closedAt > latest ? c.closedAt : latest), null)

// Was ein Backup an Dateien mitnimmt, und was darin fehlt (#1294): was der Bestand nennt und im Ordner nicht da oder nicht
// zu lesen ist (gelöscht, Datenträger nicht angeschlossen), dazu Verweise ins Leere (folderFiles.ts). Jeder Beleg im Ordner
// kommt mit, auch ohne Zeile; Logo und Briefpapier (#415, Teil 2b) nur, worauf eine Gestaltung des Bestands verweist
// (Integrationsdurchsicht 0.13.0): Eine liegengebliebene Datei, etwa nach einem abgebrochenen Ersetzen, gehört zu keinem
// Stand; Dokumente (#802, Entwurf 11.4) ebenso nur, was eine Zeile nennt. Ohne Datenbank (`null`) gilt eine db.json, und
// die kennt beides nicht. **Gefragt wird beim Backup der Schnappschuss**, nicht der Bestand von jetzt.
type BackupFile = { entry: string, file: string, label: string, elsewhere?: string }
// `folders`: Ablagen, in denen so viel fehlt, dass eher der Datenträger fehlt (`driveDoubtful`).
async function backupFiles(db: Database | null): Promise<{ files: BackupFile[], missing: MissingRow[], folders: FileStore[] }> {
  const files: BackupFile[] = []
  const missing: MissingRow[] = []
  const folders: FileStore[] = []
  // Geholte Belege, die noch auf ihren Platz warten (#1246), zuerst gelesen: Kommt einer dazwischen an, liegt er in `uploads`.
  const waiting = new Set(folderFiles(waitingDirOf(UPLOAD_DIR)).names)
  const collect = (store: FileStore, dir: string, found: FolderFiles, known: ReadonlyMap<string, string>, all: boolean): void => {
    const here = new Set(found.names)
    for (const name of found.names) if (all || known.has(name)) files.push({ entry: `${store}/${name}`, file: path.join(dir, name), label: known.get(name) ?? name })
    // macOS nennt denselben Namen mitunter in anderer Unicode-Form
    const same = new Set(found.names.map((n) => n.normalize('NFC')))
    const stateOf = (name: string, lost: 'gone' | 'stray') => (isLost(path.join(dir, name)) ? lost : 'unreadable')
    let gone = 0
    for (const [name, label] of known) {
      if (here.has(name) || same.has(name.normalize('NFC'))) continue
      if (store === 'uploads' && waiting.has(name)) files.push({ entry: `${store}/${name}`, file: path.join(waitingDirOf(dir), name), label, elsewhere: path.join(dir, name) })
      else {
        const state = stateOf(name, 'gone')
        if (state === 'gone') gone++
        missing.push({ store, name, label, state })
      }
    }
    // Punktdateien legt das Betriebssystem auch an einem leeren Einhängepunkt an
    const empty = [...found.names, ...found.broken, ...found.unreadable].every((n) => n.startsWith('.'))
    if (driveDoubtful(empty, gone, known.size)) folders.push(store)
    if (all) for (const name of [...found.broken, ...found.unreadable]) if (!known.has(name)) missing.push({ store, name, label: name, state: stateOf(name, 'stray') })
  }
  const uploads = db ? new Map([...(await uploadRows(db)).values()].map((u) => [u.file, u.originalName || u.file])) : new Map<string, string>()
  const designs = new Map(db ? [...(await referencedDesignFiles(db))].map((n) => [n, n.startsWith('logo-') ? 'Logo' : 'Briefpapier'] as const) : [])
  const documents = new Map(db ? (await allDocuments(db)).flatMap((d) => (d.file ? [[d.file, d.title || d.originalName || d.file] as const] : [])) : [])
  collect('uploads', UPLOAD_DIR, folderFiles(UPLOAD_DIR), uploads, true)
  collect('briefpapier', designDir(DATA_DIR), designFilesOnDisk(DATA_DIR), designs, false)
  collect('dokumente', documentsDir(DATA_DIR), documentFilesOnDisk(DATA_DIR), documents, false)
  missing.sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true }))
  return { files, missing, folders }
}

// `?files=1`: samt fehlender Dateien, für die Karte in den Einstellungen. Das Cockpit fragt ohne: Jeder Blick in die Ordner
// kostet bei zehntausenden Belegen spürbar Zeit, und es zeigt davon nichts.
app.get('/api/backup/status', async (req, res) => {
  const lastAt = BACKUP_MARK.read()
  const now = new Date()
  // Ohne lesbaren Bestand und im umgezogenen Ordner wird nicht erinnert: Dort sagt der Hinweis oben, was los ist.
  if (movedNow() || database === null || databaseUnavailable(databaseState()) !== null) {
    res.json(backupStatus({ hasStock: false, lastAt, latestClosedAt: null, now }))
    return
  }
  res.json(await readData(async (db) => {
    // Lässt sich ein ganzer Ordner nicht lesen, sagt es das Backup selbst; hier bleibt der übrige Stand
    const none = { missing: [], folders: [] }
    const { missing, folders } = req.query.files === '1' ? await backupFiles(db).catch(() => none) : none
    // Was sich austragen lässt, zuerst: Hinter fünf anderen stünde es sonst nie da
    const removable: MissingFile[] = []
    const kept: MissingFile[] = []
    for (const m of missing) {
      if (removable.length === NAMED_FILES) break
      const file = await describeMissing(db, m, folders, today())
      ;(file.removable ? removable : kept).push(file)
    }
    const shown = [...removable, ...kept].slice(0, NAMED_FILES)
    const failure = BACKUP_MARK.failure()
    const days = req.query.files === '1' ? await impossibleDays(db) : []
    return {
      ...backupStatus({ hasStock: await carriesStock(db), lastAt, latestClosedAt: latestClosedAt(await readStock(db)), now }),
      ...(missing.length > 0 ? { missing: { count: missing.length, files: shown, ...(folders.length > 0 ? { folders } : {}) } } : {}), ...(failure ? { failure } : {}),
      ...(days.length > 0 ? { days: { count: days.length, items: days.slice(0, NAMED_FILES) } } : {}),
    }
  }))
})

// Den Eintrag einer fehlenden Datei entfernen (#1294, Karte „Daten & Sicherung“). Ob sie wirklich fehlt, wird im selben
// Vorgang neu nachgesehen: Zwischen Karte und Klick kann der Datenträger wieder da sein. `lost=1`: Der Nutzer hat bestätigt,
// dass die Datei endgültig verloren ist (nötig bei `doubtful`).
app.delete('/api/missing-files/:store/:file', async (req, res) => {
  const store = FILE_STORES.find((s) => s === req.params.store)
  const name = req.params.file
  await writeData(async (db) => {
    const { missing, folders } = await backupFiles(db).catch((err: unknown) => {
      throw err instanceof FolderUnreadable ? new RouteProblem(409, `${err.message} Entfernt wurde nichts.`) : err
    })
    const row = missing.find((m) => m.store === store && m.name === name)
    if (!row) throw new RouteProblem(409, 'Diese Datei fehlt nicht (mehr). Entfernt wurde nichts.')
    const { removable, doubtful, note } = await describeMissing(db, row, folders, today())
    if (!removable) throw new RouteProblem(409, `${note ?? 'Dieser Eintrag lässt sich nicht entfernen.'} Entfernt wurde nichts.`)
    if (doubtful && req.query.lost !== '1') throw new RouteProblem(409, `Im Ordner „${row.store}“ fehlt alles oder ein großer Teil, vermutlich ist ein Datenträger nicht angeschlossen. Entfernt wurde nichts. Ist die Datei endgültig verloren, bestätigen Sie das in der Karte „Daten & Sicherung“.`)
    await removeMissing(db, row.store, name, today(), req.query.confirm === '1')
    await retitleCurrentGroup(db, `Eintrag ohne Datei entfernt: ${row.label}`)
  })
  try {
    if (store) await danglingLinkToTrash(DATA_DIR, store, name)
  } catch (err) {
    console.error(`Der Verweis ${name} ließ sich nicht in den Papierkorb legen: ${messageOf(err)}`)
  }
  res.json({ ok: true })
})

app.get('/api/backup', async (req, res) => {
  // Wie beim Wiederherstellen: Der Belegordner muss dastehen, bevor jemand ihn liest. Dass er
  // es heute tut, liegt nur daran, dass multer ihn beim Laden des Moduls anlegt und `load()`
  // ihn ebenfalls anlegt. Beides sind Nebenwirkungen an anderer Stelle, und ein Backup ist der
  // schlechteste Zeitpunkt für einen Fehler.
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  const out = createZip()
  // **Genau eine der beiden Ablagen kommt ins Archiv, nämlich die, die den Bestand trägt.**
  //
  // Solange die Datenbank ihn trägt, ist sie es, und eine danebenliegende db.json bleibt
  // draußen: Sie ist der Stand vom Tag des Umstiegs, und beim Wiederherstellen gilt eine db.json
  // im Archiv vor der Datenbank (siehe die Restore-Route). Legte man sie mit hinein, holte ein
  // Wiederherstellen also den alten Stand zurück und verwürfe alles seither Erfasste.
  //
  // Trägt die Datenbank ihn **nicht** (nicht geöffnet oder Umstieg gescheitert), ist die db.json
  // der ganze Bestand, und die Datenbank gehört umgekehrt nicht ins Archiv: Sie ist dann leer
  // oder unvollständig, und ein Wiederherstellen würde sie zum maßgeblichen Bestand machen.
  // Genau daran führte das Backup bisher an der Sperre aus health.ts vorbei.
  const traegtDenBestand = database !== null && databaseUnavailable(databaseState()) === null
  const jsonFile = path.join(DATA_DIR, 'db.json')

  // **Trägt gerade keine von beiden, entsteht kein Archiv.** Das ist der Fall, in dem der
  // Umstieg gelaufen ist (die db.json heißt dann `db.json.abgeloest`) und danach die Datenbank
  // kaputtgeht. Übrig bliebe ein Archiv aus Belegen, und genau so eines lehnt das
  // Wiederherstellen ab, weil ihm der Bestand fehlt. Ein Backup, das sich nicht einspielen
  // lässt, ist schlimmer als keines: Der Vermieter hält sich danach für gesichert. Deshalb sagt
  // Mietfuchs, was los ist, und nennt den Weg, der immer funktioniert.
  if (!traegtDenBestand && !fs.existsSync(jsonFile)) {
    return backupFailure(req, res, 503,
      'Mietfuchs kann gerade kein Backup erstellen, weil es an seine Daten nicht herankommt: ' +
        'Die Datenbank lässt sich nicht lesen, und eine Datei db.json gibt es nicht mehr. Ein ' +
        'Archiv ohne Bestand ließe sich später nicht einspielen, und deshalb entsteht keines. ' +
        `Sichern Sie bitte stattdessen den ganzen Datenordner (${DATA_DIR}), indem Sie ihn ` +
        'kopieren; darin ist alles enthalten. Woran es liegt, steht im Cockpit.',
    )
  }

  if (!traegtDenBestand) out.addFile(jsonFile, 'db.json')
  // Die Datenbank kommt als **Schnappschuss** mit und nicht als Kopie der laufenden Datei
  // (db/backup.ts).
  let snapshotFile: string | null = null
  // Der Ausweichordner für den Schnappschuss, wenn sich im Datenordner nicht schreiben lässt (unten)
  let snapshotDir: string | null = null
  if (traegtDenBestand && database) {
    // **Ein eigener Name je Anfrage.** Zwei gleichzeitige Backups teilten sich sonst die
    // Zwischendatei, und die zweite löschte, was die erste gerade packen will; heraus käme ein
    // Archiv ohne Datenbank oder ein Serverfehler, und zwei Klicks auf denselben Knopf sind
    // nichts Ausgefallenes. Dass es heute auch mit festem Namen gutginge, hängt allein daran,
    // in welcher Reihenfolge Node die Fortsetzungen abarbeitet - das sagt weder unsere Schlange
    // zu noch der Treiber darunter.
    //
    // Aufgeräumt wird im `finally`. Stirbt der Prozess mitten im Schnappschuss, bleibt eine
    // Datei liegen; weggeräumt wird sie dann bewusst **nicht** von der nächsten Anfrage, denn
    // eine Suche nach fremden Resten träfe genau die Zwischendatei eines gleichzeitig laufenden
    // Backups und brächte die Verdrängung zurück, die dieser Name gerade verhindert. Das tut der
    // nächste Start (`cleanRestoreLeftovers`), denn dann läuft kein Backup.
    //
    // Der Schnappschuss entsteht, **bevor** die erste Zeile des Archivs gesendet wird: Scheitert
    // er, gibt es noch eine Fehlermeldung statt eines abgebrochenen Downloads. Weggeräumt wird
    // die Zwischendatei erst, wenn das Archiv gesendet ist, denn yazl liest sie erst dann.
    // Im umgezogenen Ordner neben der geöffneten Kopie, nicht im alten Ordner (Durchsicht Daten K7).
    // **Lässt sich im Datenordner nicht schreiben** (Rechte während des Betriebs geändert, Datenträger nur noch lesbar),
    // weicht der Schnappschuss in den Ordner für Zwischendateien aus: `VACUUM INTO` liest die Datenbank nur, und gerade
    // dann braucht der Vermieter sein Backup. Vorher kam hier „Failed query: VACUUM INTO ?“. Dort in einem eigenen
    // Ordner (`mkdtemp`, nur für das eigene Benutzerkonto lesbar): Der Schnappschuss ist der ganze Bestand.
    let temp = path.join(OPEN_DIR, `${ARCHIVE_DB_NAME}.${newId()}.backup`)
    try {
      if (!writable(OPEN_DIR)) {
        snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), backupTempPrefix()))
        temp = path.join(snapshotDir, ARCHIVE_DB_NAME)
      }
      await writeDatabaseSnapshot(database, temp)
      // Der Verlauf nur auf ausdrücklichen Wunsch (db/backup.ts, `stripJournal`).
      if (req.query.journal !== '1') await stripJournal(temp)
    } catch (err) {
      fs.rmSync(temp, { force: true })
      if (snapshotDir) fs.rmSync(snapshotDir, { recursive: true, force: true })
      // Hier wird abgebrochen und nicht stillschweigend ohne Datenbank gepackt: Ein Archiv, das
      // sich vollständig anfühlt und es nicht ist, fällt erst im Ernstfall auf.
      // Die Meldung des Treibers nennt die Abfrage samt Werten; übersetzt wie jeder Fehler der Datenbank (db/errors.ts).
      console.error(`Backup: Die Datenbank ließ sich nicht sichern: ${messageOf(err)}`)
      return backupFailure(req, res, 500, `Die Datenbank ließ sich nicht sichern. ${snapshotProblemText(err)}`)
    }
    out.addFile(temp, ARCHIVE_DB_NAME)
    snapshotFile = temp
  }
  try {
    // Nur Dateien: Einen Unterordner liest der Belegordner nicht (uploads.ts) und das
    // Wiederherstellen lehnt ihn ab; adm-zip brach hier an ihm mit einem Serverfehler ab.
    const connection = snapshotFile === null ? null : await connect(snapshotFile)
    let sources: Awaited<ReturnType<typeof backupFiles>>
    try {
      sources = await backupFiles(connection?.db ?? null)
    } catch (err) {
      if (!(err instanceof FolderUnreadable)) throw err
      console.error(`Backup: ${err.message} ${messageOf(err.cause)}`)
      return backupFailure(req, res, 500, `${err.message} Das Backup wäre unvollständig, deshalb entsteht keines. Prüfen Sie, ob Mietfuchs den Ordner lesen darf und der Datenträger angeschlossen ist, und versuchen Sie es dann noch einmal.`)
    } finally {
      connection?.close()
    }
    for (const { entry, file, label, elsewhere } of sources.files) out.addFile(file, entry, { label, ...(elsewhere !== undefined ? { elsewhere } : {}) })
    out.zip.addBuffer(Buffer.from(archiveInfoText(new Date(), sources.missing.map((m) => m.label)), 'utf8'), ARCHIVE_INFO_NAME)

    const stamp = localDay(new Date())
    res.set('Content-Disposition', `attachment; filename="mietfuchs-backup-${stamp}.zip"`)
    // Gemerkt wird nur ein vollständig gesendetes Archiv, und nie im umgezogenen Ordner. `record` wirft nicht; der
    // Download ist an dieser Stelle ohnehin durch. **Nur bei GET**: Express beantwortet HEAD mit derselben Route und
    // 200, sendet aber keinen Rumpf (`curl -I` hätte sonst als heruntergeladenes Backup gezählt und die Erinnerung
    // 30 Tage verstummen lassen).
    const sent = await sendZip(res, out)
    if (sent && req.method === 'GET') BACKUP_MARK.record(new Date(), { persist: !movedNow() })
    const brokenAt = out.brokenAt()
    if (!sent && brokenAt !== null) BACKUP_MARK.failed(new Date(), brokenAt)
  } finally {
    if (snapshotFile) fs.rmSync(snapshotFile, { force: true })
    if (snapshotDir) fs.rmSync(snapshotDir, { recursive: true, force: true })
  }
})

// **Grenzen beim Wiederherstellen** (geprüft in zipRead.ts, bevor ein Eintrag ausgepackt wird).
// Bemessen am größten Bestand, der bei einem privaten Vermieter vorkommt, mit reichlich Luft:
// fünf Objekte, zwanzig Jahre, je Objekt und Jahr 200 Belege sind 20.000 Dateien; ein Beleg ist
// höchstens 25 MB groß (UPLOAD_MAX_BYTES), im Mittel eher 0,5 bis 2 MB.
// - 50.000 Einträge: das Zweieinhalbfache davon. Ein Archiv mit 65.535 leeren Einträgen kostete
//   adm-zip 4,9 s und 880 MB, bevor überhaupt geprüft war; gezählt wird jetzt am Ende des
//   Archivs, bevor ein Eintrag gelesen ist.
// - 2 GB je Eintrag: Das ist die Datenbank, ein Beleg kommt nie in die Nähe.
// - 20 GB ausgepackt und hochgeladen: 20.000 Belege zu 1 MB passen gerade hinein (rund 19,5 GB),
//   beim Mittel von 2 MB nicht mehr; ein so großer Bestand ist aber selten, und darüber hinaus
//   bleibt das Kopieren des Datenordners. Zusätzlich muss so viel auf dem Datenträger frei sein,
//   samt Reserve für die Sicherungen danach (restoreFiles.ts); das hochgeladene Archiv liegt
//   dort schon.
// - Packdichte höchstens hundertfach, sobald ein Eintrag oder alle zusammen über 64 MB hätten:
//   Belege (PDF, JPEG) sind schon gepackt und schrumpfen kaum, die Datenbank und eine db.json etwa
//   auf ein Fünftel bis ein Zehntel. Nullbytes schrumpfen auf ein Tausendstel; 896 kB davon,
//   ehrlich als 900 MB angegeben, kamen vorher unter der Grenze von 1 GB durch und brauchten 2 GB
//   Arbeitsspeicher.
// - Die db.json wird im Speicher gelesen und geprüft, deshalb höchstens 512 MB; eine echte hat
//   wenige MB.
// NKA_RESTORE_MAX_BYTES setzt die Grenze für das Ausgepackte für Tests herab.
const RESTORE_MAX_BYTES = 20 * 1024 ** 3
const RESTORE_UNPACKED_MAX_BYTES = Number(process.env.NKA_RESTORE_MAX_BYTES) || 20 * 1024 ** 3
const RESTORE_LIMITS: ZipLimits = {
  maxEntries: 50_000,
  maxEntryBytes: 2 * 1024 ** 3,
  maxTotalBytes: RESTORE_UNPACKED_MAX_BYTES,
  maxRatio: 100,
  ratioAbove: 64 * 1024 ** 2,
  maxNameBytes: 1024,
}
const RESTORE_JSON_MAX_BYTES = 512 * 1024 ** 2
const RESTORE_INFO_MAX_BYTES = 1024 * 1024
// **Das Archiv kommt auf die Platte und nicht in den Speicher**, in den Datenordner, damit es auf
// demselben Datenträger liegt wie das, was daraus wird. Der Name beginnt wie die Zwischenablage
// mit `restore-`; die Route räumt beides in jedem Fall weg. Den vergebenen Namen merkt sich der
// Speicher je Anfrage, und die Route nimmt ihn von dort statt aus `req.file`.
const restoreUploadNames = new WeakMap<Request, string>()
const restoreUpload = multer({
  storage: multer.diskStorage({
    destination: DATA_DIR,
    filename: (req, _file, cb) => {
      const name = `restore-upload-${newId()}.zip`
      restoreUploadNames.set(req, name)
      cb(null, name)
    },
  }),
  limits: { fileSize: RESTORE_MAX_BYTES },
})

const NOTHING_CHANGED = 'Es wurde nichts davon übernommen; Ihre bisherigen Daten sind unverändert.'
// Derselbe Abschluss beim Einspielen eines Backups im Umzug, wenn im neuen Ordner noch nichts liegt
const RELOCATION_NOTHING_TAKEN = 'Es wurde nichts übernommen; die Datei selbst ist unverändert.'
// Zufallsbytes, eine Textdatei und ein abgebrochener Download sehen für den Leser gleich aus: Das Verzeichnis am Ende
// des Archivs fehlt. Der häufigste Grund bei einem echten Backup ist der unvollständige Download oder die halbe Kopie.
const NOT_A_ZIP = 'Die Datei ist kein gültiges ZIP-Archiv. Vielleicht wurde sie nicht vollständig heruntergeladen oder kopiert; laden oder kopieren Sie das Backup noch einmal.'

// Liest ein Backup vollständig und prüft es, bevor irgendetwas ersetzt wird. Wirft einen Fehler
// mit einer Meldung für die Oberfläche; dann bleibt der bisherige Datenstand unangetastet.
type ReadBackup = {
  // `null`, wenn das Archiv keine db.json führt: Auf einem Rechner, der nie eine hatte,
  // entsteht sie seit dem Umstieg der Routen gar nicht mehr.
  dbText: string | null
  // Die Belege, schon ausgepackt in der Zwischenablage und mit ihrer Zeit aus dem Archiv (#142):
  // Ohne sie trüge jeder Beleg danach das Datum der Wiederherstellung, und im Belegordner sähe
  // eine alte Rechnung aus wie eben hochgeladen.
  files: { fileName: string, staged: string }[]
  // Logo und Briefpapier (#415, Teil 2b), ebenso ausgepackt; Archive von vor 0.13 haben keine.
  designFiles: { fileName: string, staged: string }[]
  // Dokumente der Ablage (#802), ebenso ausgepackt; Archive von vor 0.22 haben keine. Fehlt der Eintrag (Umzug), keine.
  documentFiles?: { fileName: string, staged: string }[]
  // Die Datenbank aus dem Archiv, ausgepackt in der Zwischenablage, oder `null` bei einem Archiv
  // aus einer Version vor ihr. Das ist kein Randfall: Genau solche Archive liegen bei den
  // heutigen Nutzern.
  database: string | null
  // Woher das Archiv stammt, in Worten für eine Meldung.
  origin: string
  // Was schon beim Erstellen fehlte (#1294)
  missing?: ArchiveMissing | null
}

// `archive` ist das hochgeladene Archiv auf der Platte, `staging` ein leerer Ordner im
// Datenordner, in den ausgepackt wird. Weggeräumt wird beides vom Aufrufer.
async function readBackup(archive: string, staging: string): Promise<ReadBackup> {
  let zip: ZipReader
  try {
    zip = await openZip(archive, RESTORE_LIMITS)
  } catch (err) {
    if (err instanceof ZipRefusal) throw new Error(`${err.kind === 'not-zip' ? NOT_A_ZIP : err.message} ${NOTHING_CHANGED}`)
    throw err
  }
  try {
    return await readBackupEntries(zip, staging)
  } catch (err) {
    if (err instanceof ZipRefusal) throw new Error(`${err.message} ${NOTHING_CHANGED}`)
    const full = diskFullMessage(err)
    if (full) throw new Error(full)
    throw err
  } finally {
    zip.close()
  }
}

// Integrationsdurchsicht Daten S1-10, 1: die Dateien, die eine mitgebrachte Datenbank als E-Rechnung nennt (Dokument der
// Art „e-rechnung“). Nur lesend; eine Datenbank ohne diese Tabelle oder Spalte nennt keine.
async function eInvoiceFilesIn(file: string): Promise<Set<string>> {
  let connection: Awaited<ReturnType<typeof connect>> | null = null
  try {
    connection = await connect(file, { readOnly: true })
    return new Set(connection.rows("SELECT file FROM documents WHERE kind = 'e-rechnung' AND file IS NOT NULL").map((r) => String(r[0])))
  } catch {
    return new Set()
  } finally {
    connection?.close()
  }
}

async function readBackupEntries(zip: ZipReader, staging: string): Promise<ReadBackup> {
  const entries = zip.items
  const dbEntry = entries.find((e) => e.name === 'db.json')

  // Die Datenbank und die Herkunftsangabe. Beide fehlen in jedem Archiv, das vor Aufgabe 7a
  // entstanden ist, und beides ist in Ordnung: Die db.json ist dann der ganze Bestand.
  const databaseEntry = entries.find((e) => e.name === ARCHIVE_DB_NAME)
  const infoEntry = entries.find((e) => e.name === ARCHIVE_INFO_NAME)
  // **Eines von beiden muss da sein.** Ein Archiv von vor dem Umstieg führt nur die db.json,
  // eines von einem frischen Rechner nur die Datenbank, und eines dazwischen beide. Fehlt
  // jedoch beides, ist es kein Mietfuchs-Backup.
  if (!dbEntry && !databaseEntry) {
    throw new Error('Im Archiv fehlen sowohl die Datenbank als auch die db.json. Ist das wirklich ein Mietfuchs-Backup?')
  }

  const files: { fileName: string, e: ZipItem }[] = []
  const designs: { fileName: string, e: ZipItem }[] = []
  const documentEntries: { fileName: string, e: ZipItem }[] = []
  const eInvoiceEntries = new Set<string>()
  for (const e of entries) {
    const name = e.name
    // Logo und Briefpapier (#415, Teil 2b): nur Namen der eigenen Gestalt, direkt im Ordner, höchstens so groß wie ein
    // Briefpapier sein darf.
    if (name.startsWith('briefpapier/')) {
      if (e.isDirectory && name === 'briefpapier/') continue
      const fileName = name.slice('briefpapier/'.length)
      if (e.isDirectory || !isDesignFileName(fileName)) throw new Error(`Das Archiv enthält einen ungültigen Eintrag („${name}“) und wird nicht übernommen.`)
      if (e.size > LETTER_DESIGN_LIMITS.paper) throw new Error(`Das Briefpapier „${fileName}“ im Archiv ist größer als ${LIMIT_TEXT.paper} und wird nicht übernommen. ${NOTHING_CHANGED}`)
      designs.push({ fileName, e })
      continue
    }
    // Dokumente (#802): nur Namen der Ablage (`<16 Hex>-…`), direkt im Ordner, kein Typ mit Skript, höchstens 25 MB.
    if (name.startsWith('dokumente/')) {
      if (e.isDirectory && name === 'dokumente/') continue
      const fileName = name.slice('dokumente/'.length)
      if (e.isDirectory || !isDocumentFileName(fileName)) throw new Error(`Das Archiv enthält einen ungültigen Eintrag („${name}“) und wird nicht übernommen.`)
      // Die E-Rechnung (#316) liegt als XML hier; erlaubt nur, wenn der eingespielte Stand sie als Dokument „e-rechnung“
      // nennt (geprüft unten, nach dem Auspacken der Datenbank). Jede andere Datei mit Skript bleibt abgelehnt.
      if (refusesDocumentType(fileName, '')) {
        if (path.extname(fileName).toLowerCase() !== '.xml') throw new Error(`Das Archiv enthält einen ungültigen Eintrag („${name}“) und wird nicht übernommen.`)
        eInvoiceEntries.add(fileName)
      }
      if (e.size > DOCUMENT_MAX_BYTES) throw new Error(`Das Dokument „${fileName}“ im Archiv ist größer als 25 MB und wird nicht übernommen. ${NOTHING_CHANGED}`)
      documentEntries.push({ fileName, e })
      continue
    }
    if (name === 'db.json' || !name.startsWith('uploads/')) continue // anderes bleibt unbeachtet
    if (e.isDirectory && name === 'uploads/') continue
    // Ein Backup enthält Belege nur direkt in uploads/. Alles andere ist verdächtig.
    const fileName = name.slice('uploads/'.length)
    if (e.isDirectory || !fileName || fileName === '.' || fileName === '..' || /[\\/]/.test(fileName)) {
      throw new Error(`Das Archiv enthält einen ungültigen Eintrag („${name}“) und wird nicht übernommen.`)
    }
    files.push({ fileName, e })
  }
  // **Führt das Archiv eine db.json, wird die mitgebrachte Datenbank gar nicht erst ausgepackt**:
  // Sie würde ohnehin verworfen (die Regel und ihre Begründung stehen in runRestore).
  const unpackDatabase = databaseEntry && !dbEntry ? databaseEntry : null
  // Die Gesamtgröße hat zipRead.ts schon begrenzt; hier zählt, ob sie auf diesen Datenträger
  // passt, samt dem, was nach den Belegen noch entsteht (restoreFiles.ts).
  let currentDatabase = 0
  try {
    currentDatabase = fs.statSync(databaseFile(DATA_DIR)).size
  } catch { /* keine Datenbank, etwa auf einem frischen Rechner */ }
  const needed = restoreSpaceNeeded({
    files: [...files, ...designs, ...documentEntries].reduce((sum, f) => sum + f.e.size, 0),
    database: unpackDatabase?.size ?? 0,
    currentDatabase,
    dbJson: dbEntry?.size ?? 0,
  })
  const free = freeBytes(staging)
  if (free !== null && needed > free) {
    throw new Error(
      `Auf dem Datenträger ist nicht genug Platz: Das Backup braucht ausgepackt samt Sicherungen ${Math.ceil(needed / 1024 ** 2)} MB, ` +
        `frei sind ${Math.floor(free / 1024 ** 2)} MB. ${NOTHING_CHANGED}`,
    )
  }

  // Die db.json nur, wenn das Archiv eine führt. Ist sie da, wird sie geprüft wie bisher: Was
  // ihr fehlt, fiele sonst erst beim Einlesen auf, und dann ist schon etwas ersetzt.
  let dbText: string | null = null
  let parsed: unknown = null
  if (dbEntry) {
    const data = await zip.read(dbEntry, RESTORE_JSON_MAX_BYTES)
    try {
      dbText = data.toString('utf8')
      parsed = JSON.parse(dbText)
    } catch {
      throw new Error('Die db.json im Archiv ist beschädigt (kein gültiges JSON).')
    }
  }
  // Gültiges JSON heißt noch nicht, dass es ein Mietfuchs-Datenbestand ist (#59). Käme hier
  // etwas durch, das dem Datenmodell nicht entspricht, ginge der laufende Server danach nicht
  // mehr: Das Einlesen wirft, und **jede** weitere Anfrage scheitert erneut, bis jemand die
  // Datei von Hand zurückkopiert. Deshalb wird geprüft, bevor irgendetwas überschrieben wird.
  // Was krumm, aber gültig ist, kommt weiterhin durch; die Begründung steht in legacy/validate.ts.
  const { problems } = dbEntry ? validateDb(parsed) : { problems: [] }
  if (problems.length > 0) {
    throw new Error(
      'Die Daten in diesem Archiv passen nicht zu Mietfuchs, deshalb wurde nichts davon übernommen. ' +
        `Ihre bisherigen Daten sind unverändert. Beanstandet wurde:\n${findingsText(problems)}`,
    )
  }
  // Die Herkunftsangabe ist eine Auskunft und keine Prüfung: Ein unlesbares Feld darf das
  // Wiederherstellen nicht verhindern, sondern führt nur zu „unbekannter Herkunft“.
  let info: unknown = null
  if (infoEntry) {
    try {
      info = JSON.parse((await zip.read(infoEntry, RESTORE_INFO_MAX_BYTES)).toString('utf8'))
    } catch {
      info = null
    }
  }

  // Alles auspacken, bevor geschrieben wird: Scheitert ein Eintrag, ist noch nichts ersetzt.
  // Ausgepackt wird als Strom in die Zwischenablage, nicht in den Speicher; die Zeit des
  // Eintrags setzt zipRead.ts dabei gleich mit.
  const staged: { fileName: string, staged: string }[] = []
  for (const [i, { fileName, e }] of files.entries()) {
    // Durchnummeriert statt unter dem Namen: Zwei Einträge gleichen Namens überschrieben sich
    // sonst schon hier, und der Name ist erst beim Verschieben in den Belegordner wieder gefragt.
    const target = path.join(staging, `beleg-${i}`)
    await zip.extract(e, target)
    staged.push({ fileName, staged: target })
  }
  const designStaged: { fileName: string, staged: string }[] = []
  for (const [i, { fileName, e }] of designs.entries()) {
    const target = path.join(staging, `briefpapier-${i}`)
    await zip.extract(e, target)
    // Geprüft wie beim Hochladen (Durchsicht K1): ein PNG muss ein PNG sein, eine PDF eine PDF.
    const fd = fs.openSync(target, 'r')
    const head = Buffer.alloc(16)
    try {
      fs.readSync(fd, head, 0, 16, 0)
    } finally {
      fs.closeSync(fd)
    }
    const problem = archivedDesignProblem(fileName, head)
    if (problem) throw new Error(`${problem} ${NOTHING_CHANGED}`)
    designStaged.push({ fileName, staged: target })
  }
  const documentStaged: { fileName: string, staged: string }[] = []
  for (const [i, { fileName, e }] of documentEntries.entries()) {
    const target = path.join(staging, `dokument-${i}`)
    await zip.extract(e, target)
    documentStaged.push({ fileName, staged: target })
  }
  let database: string | null = null
  if (unpackDatabase) {
    database = path.join(staging, ARCHIVE_DB_NAME)
    await zip.extract(unpackDatabase, database)
  }
  if (eInvoiceEntries.size > 0) {
    const named = database ? await eInvoiceFilesIn(database) : new Set<string>()
    const stray = [...eInvoiceEntries].find((f) => !named.has(f))
    if (stray !== undefined) throw new Error(`Das Archiv enthält einen ungültigen Eintrag („dokumente/${stray}“) und wird nicht übernommen.`)
  }
  return { dbText, files: staged, designFiles: designStaged, documentFiles: documentStaged, database, origin: originText(info), missing: missingFilesOf(info) }
}


// Die Datenbank nach dem Wiederherstellen (#55, Aufgabe 7a). Gibt zurück, was der Nutzer
// darüber hinaus wissen muss; die Liste ist im Regelfall leer.
//
// **Der Server hält die Datei die ganze Laufzeit offen**, und unter Windows lässt sie sich dann
// nicht ersetzen. Der Weg ist deshalb schließen, ersetzen, neu öffnen, migrieren - dieselbe
// Reihenfolge wie beim Umstieg und aus demselben Grund.
//
// Zwei Fälle, und der zweite ist der, dessentwegen diese Aufgabe vorgezogen wurde:
//
//   1. **Das Archiv bringt eine Datenbank mit.** Sie wird die neue. Geprüft ist sie zu diesem
//      Zeitpunkt schon.
//   2. **Es bringt keine mit**, weil es aus einer Version vor dieser stammt. Dann wird die
//      Datenbank aus der wiederhergestellten db.json **neu aufgebaut**, mit demselben Weg und
//      derselben centgenauen Regression wie beim Umstieg. Die db.json zu ersetzen und die alte
//      Datenbank stehen zu lassen wäre der schlimmste Ausgang: Der Nutzer sähe eine
//      Bestätigung und arbeitete danach mit den Daten von vorher weiter.
// Wessen Zustimmungen nach dem Einspielen gelten: `now` die von jetzt (Backup und Sicherung, Regel aus #439), `archive`
// die mitgebrachten. Nur der Umzug ins Programmfenster (#517) nimmt `archive`: Er bringt keinen früheren Stand zurück,
// sondern den von jetzt aus dem alten Ordner, und der neue hat noch keine.
type ConsentRule = 'now' | 'archive'

async function restoreDatabase(prepared: string | null, barrier: 'restore' | 'priorVersion', consentRule: ConsentRule = 'now', barrierText?: string): Promise<string[]> {
  const target = databaseFile(DATA_DIR)
  // Ab hier heißt die geprüfte Kopie `restore-<id>`: Scheitert der Austausch, kann sie die einzige Kopie der neuen Daten
  // sein, und das Aufräumen beim Start lässt sie liegen (restoreFiles.ts, Durchsicht Daten K2)
  const staged = prepared ? await exchangeName(prepared) : null
  // Testgriff für den gescheiterten Austausch (Durchsicht vor dem PR, Daten M3): nichts ist getauscht
  if (process.env.NKA_TEST_FAIL_EXCHANGE === '1') throw new Error('Austausch für den Test gescheitert')

  // **Erst aus der Nahtstelle nehmen, dann leerlaufen lassen, dann schließen.** Die Reihenfolge
  // ist die ganze Zusage. Ab dem `null` bekommt jede neue Anfrage ihre 503 statt einer
  // geschlossenen Verbindung, und das Leerlaufen wartet ab, was schon läuft. Ein `close()` ohne
  // beides schnitte eine gerade offene Transaktion mitten im Schreiben ab; SQLite rollt sie beim
  // nächsten Öffnen zwar zurück, aber die Anfrage, die sie angestoßen hat, stirbt ohne Antwort.
  // Die Zustimmungen von jetzt (Durchsicht von PR #442, M3): Ein eingespielter Stand bringt keine mit, weder ein
  // Backup noch eine Sicherung. Gelesen, solange die Datenbank noch offen ist; danach angeglichen (`keepConsent`).
  const consent = await consentNow()
  // Gesperrte Dokumente (#802, retention.ts) des bisherigen Stands; danach übernommen, was der eingespielte nicht hat.
  const locked = await lockedNow()
  // Die nächste freie Belegnummer von jetzt (#802, Durchsicht Daten D1); danach gilt das Größere.
  const serials = await serialNow()
  // Eine Vorversion tauscht nur die Datenbank: Was seither aus Paperless-ngx kam, bleibt bekannt (`keepFetched`)
  const fetched = barrier === 'priorVersion' ? await fetchedNow() : []
  const offen = database
  database = null
  if (offen) {
    await offen.write(async () => undefined)
    offen.close()
  }

  // Die bisherige Datenbank beiseite, wie `db.json.vor-restore` daneben - und nur, wenn es
  // eine gab. Sie wandert und bleibt nicht liegen: Der Umstieg unten muss sie leer vorfinden,
  // sonst greift seine Regel „steht schon etwas darin, passiert nichts“, und genau die soll
  // hier nicht weich werden. Danach die neue an ihren Platz, alles in restoreExchange.ts, damit der
  // nächste Start nach einem harten Ende dort weitermacht (#1533).
  // Vorher geht der Vermerk über die Vorbereitung (#1562): Ab jetzt führt der nächste Start das Einspielen zu Ende.
  await clearPreparation(DATA_DIR)
  const at = new Date()
  const note = beginExchange(DATA_DIR, staged, {
    at: at.toISOString(), barrier, barrierText: barrierText ?? null,
    // Ein Aufbau aus der db.json bringt nie Zustimmungen mit, auch nicht beim Umzug
    consent: staged && consentRule === 'archive' ? null : [...consent].map(([table, rows]) => [table, [...rows]]),
    serials, fetched,
  })
  try {
    await exchangeDatabase(DATA_DIR, note)
  } catch (err) {
    // Ab hier ist keine Datenbank mehr offen; was zu tun ist, sagen auch die Datenrouten und die Oberfläche, ohne Pfad
    openProblem = 'Beim Einspielen ließ sich die Datenbank nicht austauschen. Starten Sie Mietfuchs neu, dann versucht es das noch einmal.'
    restoreUnfinished = true
    throw err
  }
  migrationNotice = null

  try {
    // Testgriff (Gegenprüfung S-A): Der eingespielte Stand lässt sich jetzt nicht öffnen, erst beim nächsten Start
    if (process.env.NKA_TEST_FAIL_REOPEN_AFTER_RESTORE === '1') throw new Error('Öffnen für den Test gescheitert')
    database = await openDatabase({ dataDir: DATA_DIR, fromStore: RELOCATION_FROM_STORE })
    const freshAfterRestore = freshBackupOf(database)
    if (freshAfterRestore) noteBackup(freshAfterRestore)
    openProblem = null
    unfinishedUpdate = null
    restoreUnfinished = false
  } catch (err) {
    openProblem = messageOf(err)
    unfinishedUpdate = err instanceof UnfinishedUpdateError ? err : null
    restoreUnfinished = false
    return [`Die Datenbank ließ sich nach dem Einspielen des Backups nicht öffnen: ${openProblem}`]
  }

  if (staged) {
    // Fall 1: Das Archiv hat seine Datenbank mitgebracht, und sie ist jetzt der Bestand. Ein
    // Umstieg, der beim Start gescheitert war, ist damit gegenstandslos: Die db.json von damals
    // ist mit ersetzt worden. Bliebe sein Stand stehen, sperrte er die Datenrouten weiter, und
    // zwar ausgerechnet nach der Wiederherstellung, die das Problem behoben hat.
    changeover = {
      state: 'none',
      message: 'Das eingespielte Backup hat seine Datenbank mitgebracht; es war nichts zu übernehmen.',
      notes: [], protocol: null, database,
    }
    return [...await finishRestore(note), ...await keepLockedAfter(locked), ...await reconcileAfterRestore()]
  }

  // Fall 2: neu aufbauen. Scheitert er, ist nichts verloren - die wiederhergestellte db.json
  // liegt da, und beim nächsten Start wird es erneut versucht. Die Datenrouten bleiben bis
  // dahin gesperrt, weil eine leere Datenbank auszugeben schlimmer wäre (siehe health.ts).
  const rebuilt = await runChangeover({
    dataDir: DATA_DIR,
    opened: database,
    reopen: () => openDatabase({ dataDir: DATA_DIR }),
  })
  changeover = rebuilt
  database = rebuilt.database
  if (!database) openProblem = 'nach dem Einspielen des Backups nicht wieder geöffnet'
  // Gescheitert: Der Vermerk bleibt, der nächste Start baut auf und gleicht dann an
  if (rebuilt.state === 'failed') return [rebuilt.message]
  return [...rebuilt.notes, ...await finishRestore(note), ...await keepLockedAfter(locked), ...await reconcileAfterRestore()]
}

// Was nach dem Austausch zum neuen Stand gehört: die Schranke im Verlauf, Zustimmungen, Belegnummern und geholte Dokumente.
// Gleich nach dem Einspielen oder, war es unterbrochen, beim nächsten Start (#1533). Erst danach ist es zu Ende.
async function finishRestore(note: RestoreNote): Promise<string[]> {
  const opened = database
  if (!opened) return []
  // **Die Schranke zuletzt**, denn an ihr ist ein erledigter Vermerk zu erkennen, der sich nicht löschen ließ: Angeglichen wird
  // nur einmal, sonst käme bei jedem Start eine Zustimmung von damals zurück, auch eine seither widerrufene.
  const done = await opened.read((db) => db.get<unknown[]>(sql`SELECT 1 FROM change_groups WHERE barrier = ${note.barrier} AND at = ${note.at}`)).catch(() => undefined)
  const notes = done ? [] : [
    ...note.consent ? await keepConsent(new Map(note.consent.map(([table, rows]) => [table, new Map(rows)]))) : [],
    ...await keepSerials(note.serials), ...await keepFetchedAfter(note.fetched),
  ]
  if (!done) await markBarrier(note.barrier, new Date(note.at), note.barrierText ?? undefined)
  await clearRestoreNote(DATA_DIR)
  return notes
}

// Gesperrte Dokumente beim Einspielen (#802, Entwurf 11.3, `keepLocked` in retention.ts). Lässt sich die bisherige
// Datenbank nicht lesen (der Rettungsfall), gibt es nichts zu übernehmen. Beides wirft nie; Systemarbeit ohne Gruppe.
// Gelesen und zugleich als Datei abgelegt (`keepLockedPending`, Gegenprüfung S-A): Lässt sich der eingespielte Stand
// nicht gleich öffnen, übernimmt der nächste Start sie (`keepLockedAtStart`). Lässt sich die Datei nicht schreiben,
// wird nicht eingespielt.
async function lockedNow(): Promise<LockedRows> {
  let now: LockedRows = NO_LOCKED_ROWS
  try {
    const current = stockDatabase()
    now = current ? await current.read((db) => lockedRows(db, today())) : NO_LOCKED_ROWS
  } catch (err) {
    console.error(`Gesperrte Dokumente ließen sich vor dem Einspielen nicht lesen: ${messageOf(err)}`)
  }
  return keepLockedPending(DATA_DIR, now)
}
async function keepLockedAfter(locked: LockedRows): Promise<string[]> {
  if (lockedCount(locked) === 0) return []
  try {
    const restored = database
    if (!restored) return []
    const kept = await restored.write((db) => keepLockedRows(db, locked))
    clearLockedPending(DATA_DIR)
    return keptNotes(kept)
  } catch (err) {
    return [`Dokumente in der Aufbewahrungsfrist ließen sich nach dem Einspielen nicht übernehmen: ${messageOf(err)}`]
  }
}

// Belegnummern beim Einspielen (#802, Durchsicht Daten D1, Muster `consentNow`/`keepConsent`): Der Zähler steht in der
// Datenbank und käme mit dem eingespielten Stand zurück; ohne Angleich vergäbe Mietfuchs seither vergebene Nummern noch
// einmal. Lässt sich der bisherige Stand nicht lesen (Rettungsfall), gilt der eingespielte. Beides wirft nie.
async function serialNow(): Promise<number> {
  try {
    const current = stockDatabase()
    return current ? await current.read((db) => serialFloor(db)) : 1
  } catch (err) {
    console.error(`Die Belegnummern ließen sich vor dem Einspielen nicht lesen: ${messageOf(err)}`)
    return 1
  }
}
async function keepSerials(floor: number): Promise<string[]> {
  try {
    const restored = database
    if (restored) await restored.write((db) => raiseSerialCounter(db, floor))
    return []
  } catch (err) {
    return [`Die Belegnummern ließen sich nach dem Einspielen nicht angleichen: ${messageOf(err)}`]
  }
}

// Die Dokumente aus Paperless-ngx beim Einspielen einer Vorversion (#1246, Muster wie die Belegnummern). Wirft nie.
async function fetchedNow(): Promise<FetchedDocument[]> {
  try {
    return await stockDatabase()?.read(fetchedRows) ?? []
  } catch (err) {
    console.error(`Die Liste der Dokumente aus Paperless-ngx ließ sich vor dem Einspielen nicht lesen: ${messageOf(err)}`)
    return []
  }
}
async function keepFetchedAfter(rows: FetchedDocument[]): Promise<string[]> {
  try {
    if (rows.length > 0) await database?.write((db) => keepFetched(db, rows))
    return []
  } catch (err) {
    return [`Welche Dokumente aus Paperless-ngx schon geholt sind, ließ sich nicht übernehmen: ${messageOf(err)}`]
  }
}

// Zustimmungen beim Einspielen (Regel aus #439, `restoreConsent` in db/revert.ts): Jede Zeile trägt danach die
// Zustimmung von vorher, eine neu entstandene keine. Lässt sich die bisherige Datenbank nicht lesen (der Rettungsfall,
// ein neuer Rechner), gilt danach keine; erteilt wird sie in den Einstellungen neu. Das ist gewollt: Ein Widerruf kommt
// nie still zurück. Beides wirft nie.
async function consentNow(): Promise<ConsentSnapshot> {
  try {
    const current = stockDatabase()
    return current ? await current.read((db) => consentSnapshot(db)) : new Map()
  } catch (err) {
    console.error(`Die Zustimmungen ließen sich vor dem Einspielen nicht lesen; danach gilt keine: ${messageOf(err)}`)
    return new Map()
  }
}
// Systemarbeit ohne Gruppe: Die Zustimmungen gehören nicht zum Stand, den der Verlauf zeigt.
// Ein Konto „nur für die Vermietung“, das dabei wieder Mischkonto wird, nennt ein Satz (Praxistest vor 0.22): Die
// Rückfrage vor dem Einspielen spricht von Zustimmungen, an die Kontoart denkt dabei niemand, und sonst stünde das Konto
// still anders da als im Backup. KI-Dienst und Updates nennt die Rückfrage selbst.
async function keepConsent(consent: ConsentSnapshot): Promise<string[]> {
  try {
    const restored = database
    if (!restored) return []
    return await restored.write(async (db) => {
      // Zeilen als Listen wie in `consentSnapshot`: Kennung, Name, IBAN
      const accountsOf = async (kind: string) => (await db.all<[string, string | null, string | null]>(sql`SELECT id, label, iban FROM bank_accounts WHERE kind = ${kind} ORDER BY id`))
        .map(([id, label, iban]) => ({ id, name: label ?? iban ?? 'ohne Namen' }))
      const rental = await accountsOf('rental')
      await restoreConsent(db, consent)
      const mixed = new Set((await accountsOf('mixed')).map((a) => a.id))
      return rental.filter((a) => mixed.has(a.id)).map((a) => `Das Konto „${a.name}“ gilt nach dem Einspielen als Mischkonto: Die Bestätigung „nur für die Vermietung“ bringt ein Backup nicht mit. Führen Sie es nur für die Vermietung, stellen Sie es im Mietkonto im Reiter „Kontoauszug“ in der Karte „Konten“ wieder um.`)
    })
  } catch (err) {
    return [`Die Zustimmungen ließen sich nach dem Einspielen nicht angleichen: ${messageOf(err)}`]
  }
}

// Nach dem Einspielen (Durchsicht von PR #439, M1): Dateien, die der eingespielte Stand nennt und die nur im
// Papierkorb liegen, kommen zurück. Wirft nie; die Sätze gehen in die Antwort.
async function reconcileAfterRestore(): Promise<string[]> {
  try {
    const opened = database
    return opened ? await opened.read((db) => reconcileFiles(db, DATA_DIR)) : []
  } catch (err) {
    console.error(`Belege und Papierkorb ließen sich nicht abgleichen: ${messageOf(err)}`)
    return []
  }
}

// Die Schranke im Verlauf (#318, Schritt 4): Über ein Einspielen und den Umstieg hinweg führt kein Rücksprung.
// Systemarbeit ohne Gruppe; ein Fehler steht nur auf der Konsole und hält das Einspielen nicht auf.
async function markBarrier(barrier: JournalBarrier, at = new Date(), description?: string): Promise<void> {
  try {
    await writeBarrier(barrier, at, description)
  } catch (err) {
    console.error(`Die Schranke im Verlauf ließ sich nicht setzen: ${messageOf(err)}`)
  }
}

// **Nur eine Wiederherstellung auf einmal.** Der eigene Name je Zwischendatei schützt die
// geprüfte Datei, nicht aber den Austausch selbst: `restoreDatabase` nimmt die Datenbank aus der
// Nahtstelle, schließt sie, schiebt die bisherige beiseite und die neue an ihren Platz. Liefe
// ein zweiter Aufruf dazwischen, schöbe er die eben aktivierte Datei beiseite und ließe die
// Verbindung des ersten offen; was am Ende an seinem Platz liegt, hinge an der Reihenfolge der
// Fortsetzungen. Die Oberfläche sperrt das Dateifeld während des Vorgangs nicht, zwei Klicks
// sind also nichts Ausgefallenes.
//
// Eine Schlange wäre hier falsch: Wer zweimal klickt, will nicht zwei Wiederherstellungen
// nacheinander, sondern eine. Die zweite Anfrage bekommt deshalb eine Absage und keine Warteschlange.
let restoreRunning = false
// Beim Beenden beginnt kein neues Wiederherstellen und keine Übernahme mehr (Durchsicht Daten K2)
const SHUTTING_DOWN = 'Mietfuchs wird gerade beendet. Bitte starten Sie es neu und versuchen Sie es dann noch einmal.'

// **Vor dem Hochladen**: Läuft schon eine Wiederherstellung, oder ist die Anfrage größer als der
// freie Platz, wird abgelehnt, bevor multer bis zu 20 GB auf die Platte schreibt. Der Rumpf wird
// dabei verworfen, nicht gelesen.
function restoreGate(req: Request, res: Response, next: NextFunction): void {
  const refuse = (status: number, error: string) => {
    req.resume()
    res.set('Connection', 'close')
    res.status(status).json({ error })
  }
  if (shuttingDown) return refuse(503, SHUTTING_DOWN)
  if (restoreRunning) return refuse(409, 'Es wird gerade ein Backup eingespielt. Bitte warten Sie, bis es fertig ist.')
  const length = Number(req.headers['content-length'])
  const free = freeBytes(DATA_DIR)
  if (free !== null && Number.isFinite(length) && length > free) {
    return refuse(400, `Auf dem Datenträger ist nicht genug Platz für dieses Backup: Es ist ${Math.ceil(length / 1024 ** 2)} MB groß, ` +
      `frei sind ${Math.floor(free / 1024 ** 2)} MB. ${NOTHING_CHANGED}`)
  }
  next()
}

app.post('/api/restore', restoreGate, restoreUpload.single('file'), inRequest, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Keine Datei' })
  // Der Pfad entsteht aus dem Datenordner und dem Namen, den restoreUpload vergeben hat, nicht
  // aus `req.file.path`; die Datei wird unten in jedem Fall gelöscht.
  const archive = restoreUploadPath(DATA_DIR, restoreUploadNames.get(req))
  if (!archive) return res.status(500).json({ error: 'Das hochgeladene Backup hat einen unerwarteten Namen. Bitte versuchen Sie es erneut.' })
  // Das hochgeladene Archiv und die Zwischenablage gehen in jedem Fall wieder weg, auch nach
  // einer Ablehnung: Liegen bliebe sonst ein Archiv, das niemand mehr braucht, oder ein halb
  // ausgepacktes Backup.
  const staging = path.join(DATA_DIR, `restore-${newId()}`)
  try {
    if (shuttingDown) return res.status(503).json({ error: SHUTTING_DOWN })
    if (restoreRunning) {
      return res.status(409).json({
        error: 'Es wird gerade ein Backup eingespielt. Bitte warten Sie, bis es fertig ist.',
      })
    }
    // Die Marke steht schon vor dem Lesen, denn das Lesen ist jetzt ein Vorgang mit Pausen
    // (ausgepackt wird als Strom), und eine zweite Anfrage dazwischen packte sonst in dieselbe
    // Zeit ein zweites Archiv aus.
    const reply = await inPreparation(async () => {
      let backup: ReadBackup
      try {
        fs.mkdirSync(staging)
        backup = await readBackup(archive, staging)
      } catch (err) {
        return { status: 400, body: { error: messageOf(err) } }
      }
      return runRestore(backup)
    })
    res.status(reply.status).json(reply.body)
  } finally {
    fs.rmSync(archive, { force: true })
    fs.rmSync(staging, { recursive: true, force: true })
  }
})

// **Geantwortet wird erst, wenn der Vermerk über die Vorbereitung weg ist** (#1562): Mit der Antwort kennt der Nutzer das
// Ergebnis, und endete Mietfuchs zwischen ihr und dem Löschen, behauptete der nächste Start, es sei nichts eingespielt worden.
// Deshalb gibt der Vorgang seine Antwort zurück, statt sie selbst zu senden. Ein Fehler geht nach dem Löschen weiter.
type Reply = { status: number, body: unknown }
async function inPreparation(work: () => Promise<Reply>): Promise<Reply> {
  restoreRunning = true
  try {
    markPreparation(DATA_DIR)
    return await work()
  } finally {
    await clearPreparation(DATA_DIR)
    restoreRunning = false
  }
}

// Der eigentliche Vorgang, ab dem Augenblick, in dem das Archiv gelesen und für brauchbar
// befunden ist.
async function runRestore(backup: ReadBackup): Promise<Reply> {
  const prepared = await stageArchiveDatabase(backup)
  if ('error' in prepared) return { status: prepared.status, body: { error: prepared.error } }
  const notes = await applyBackup(backup, prepared.staged, 'now')
  const days = await readData(impossibleDays).then(impossibleDaysNote).catch(() => null)
  if (days) notes.push(days)
  const missing = backup.missing
  if (missing) notes.push(`${namedFiles(missing.names, missing.count)} ${missing.count === 1 ? 'fehlte' : 'fehlten'} schon, als dieses Backup entstand: Im Datenordner ${missing.count === 1 ? 'war die Datei' : 'waren die Dateien'} nicht da oder nicht zu lesen.`)
  return { status: 200, body: { ok: true, notes } }
}

// Erster Teil des Wiederherstellens: die Datenbank des Archivs ablegen und prüfen, bevor irgendetwas ersetzt ist. Der
// Umzug ins Programmfenster (#517) vergleicht dazwischen die Kopie mit dem Original, deshalb zwei Teile.
async function stageArchiveDatabase(backup: ReadBackup): Promise<{ staged: string | null } | { status: number, error: string }> {
  // Der Datenordner und der Belegordner müssen dastehen, bevor hier etwas hineingeschrieben
  // wird. Heute tun sie das auch auf einem frischen Rechner, aber nur beiläufig: multer legt
  // den Belegordner beim Laden des Moduls an, weil `destination` ein fester Pfad ist. Diese
  // Route soll sich auf die Eigenheit einer Bibliothek nicht verlassen, zumal `recursive`
  // einen vorhandenen Ordner ohnehin in Ruhe lässt.
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })

  // **Führt das Archiv eine db.json, gilt sie, und die mitgebrachte Datenbank wird verworfen.**
  // Ohne diese Regel verliert der Aktualisierungsweg Daten: Wer eine Version vor dem Umstellen
  // der Routen fährt, hat eine lebende db.json und eine Datenbank, die auf dem Stand des
  // Umstiegstags stehengeblieben ist, und sein Archiv führt beides. Ebenso, wer ein Backup zieht,
  // während der Umstieg gescheitert ist: Dann ist die Datenbank im Archiv leer. Würde sie
  // aktiviert, sähe der Vermieter nach der Bestätigung „ok“ ein veraltetes oder leeres Haus,
  // schriebe hinein, und ab dem Augenblick fände der Umstieg eine gefüllte Datenbank vor und
  // liefe nie wieder; die db.json wäre dauerhaft abgehängt. Genau der Ausgang, den die Sperre in
  // health.ts verhindern soll, und das Backup führte daran vorbei.
  //
  // Geraten wird dabei nicht. Jede bisher veröffentlichte Version hat die db.json als lebenden
  // Bestand geschrieben; ein Archiv, das eine führt, stammt also von dort, und sie ist das
  // Neuere. Umgekehrt legt diese Version keine db.json mehr ins Archiv, sobald die Datenbank den
  // Bestand trägt (siehe die Backup-Route), ein mehrdeutiges Archiv kann ab jetzt also gar nicht
  // mehr entstehen.
  //
  // **Die Entscheidung fällt hier und nicht erst weiter unten**, und das ist nicht nur
  // Aufräumen: Die Prüfung der mitgebrachten Datenbank lehnt ein Archiv mit 400 ab, wenn sie
  // beschädigt ist oder aus einer neueren Version stammt. Stünde sie vor dieser Entscheidung,
  // scheiterte ausgerechnet das Archiv des Aktualisierungswegs an einer Datei, die ohnehin
  // gelöscht worden wäre, obwohl sein lebender Bestand einwandfrei ist.
  const ausDerDatei = backup.dbText !== null

  // Die Datenbank aus dem Archiv wird geprüft, **bevor** irgendetwas ersetzt ist - dieselbe
  // Bauart wie bei der db.json darüber (#59) und aus demselben Grund. Über den Umweg Backup
  // käme ein neueres Schema sonst herein, und die Prüfung beim Start käme zu spät, weil die
  // Datei dann schon an ihrem Platz läge.
  // **Ein eigener Name je Anfrage**, aus demselben Grund wie beim Backup: Zwei gleichzeitige
  // Wiederherstellungen teilten sich sonst die Zwischendatei, und die zweite überschriebe, was
  // die erste gerade geprüft hat. Zwei Klicks sind nichts Ausgefallenes, die Oberfläche sperrt
  // das Dateifeld während des Vorgangs nicht.
  const archiveDatabase = ausDerDatei ? null : backup.database
  const staged = archiveDatabase ? stagedCopyName(databaseFile(DATA_DIR), newId()) : null
  if (staged && archiveDatabase) {
    try {
      fs.rmSync(staged, { force: true })
      fs.renameSync(archiveDatabase, staged)
    } catch (err) {
      return { status: 500, error: `Die Datenbank aus dem Archiv ließ sich nicht ablegen: ${messageOf(err)}` }
    }
    // Ein Archiv von vor 0.22 bekommt seine Belegnummern nach den bisher vergebenen (Integrationsdurchsicht 0.22).
    const problem = await archiveDatabaseProblem(staged, 'archive', await serialNow())
    if (problem) {
      fs.rmSync(staged, { force: true })
      return { status: 400, error: `${problem}\n\nDas Archiv stammt aus: ${backup.origin}.` }
    }
  }
  return { staged }
}

// Zweiter Teil: Belege, Briefpapier und db.json an ihren Platz, dann die Datenbank austauschen. Ergibt die Hinweise für
// den Nutzer. `consent` sagt, wessen Zustimmungen danach gelten (siehe restoreDatabase).
async function applyBackup(backup: ReadBackup, stagedDatabase: string | null, consent: ConsentRule, barrierText?: string): Promise<string[]> {
  // Sicherheitskopie des aktuellen Stands, dann ersetzen. **Nur wenn es einen gibt**: Auf einem
  // frischen Rechner entsteht die db.json erst beim ersten Speichern, und genau dann wird am
  // häufigsten wiederhergestellt, nämlich beim Umzug auf einen neuen Rechner oder nach einem
  // Schaden. Ohne diese Frage brach das Kopieren mit ENOENT ab, und der Nutzer bekam einen
  // Serverfehler zu sehen, wo ihm gerade geholfen werden sollte. Eine leere Sicherheitskopie
  // anzulegen wäre die falsche Abhilfe: Die Oberfläche verspricht dort den vorherigen Stand,
  // und den gab es nicht.
  //
  // **Die Belege zuerst.** Ausgepackt und mit Datum versehen sind sie schon (readBackup), hier
  // wandern sie nur an ihren Platz. Stünden sie hinter der db.json, hinterließe ein Fehler beim
  // Verschieben eine schon ersetzte db.json neben halb verschobenen Belegen.
  for (const { fileName, staged } of backup.files) await moveIntoPlace(staged, path.join(UPLOAD_DIR, fileName))
  // Logo und Briefpapier ebenso; ihre Namen sind eindeutig, ein vorhandenes gleichen Namens ist dieselbe Datei.
  if (backup.designFiles.length > 0) fs.mkdirSync(designDir(DATA_DIR), { recursive: true })
  for (const { fileName, staged } of backup.designFiles) await moveIntoPlace(staged, path.join(designDir(DATA_DIR), fileName))
  // Dokumente (#802) ebenso; ihre Namen tragen die Kennung, ein vorhandenes gleichen Namens ist dieselbe Datei. Eine Datei
  // ohne Zeile bleibt liegen wie beim Briefpapier: Die Sicherung vor dem Einspielen kann noch auf sie verweisen.
  const documentFiles = backup.documentFiles ?? []
  if (documentFiles.length > 0) fs.mkdirSync(documentsDir(DATA_DIR), { recursive: true })
  for (const { fileName, staged } of documentFiles) await moveIntoPlace(staged, path.join(documentsDir(DATA_DIR), fileName))
  const current = path.join(DATA_DIR, 'db.json')
  // Eine Sicherheitskopie eines früheren Einspielens wird nicht überschrieben, sondern mit Datum beiseitegelegt wie die
  // der Datenbank (`setAsideName`, Integrationsdurchsicht 0.13.0): Sonst wäre nach zweimaligem Einspielen der Stand von
  // vor dem ersten verloren.
  const before = path.join(DATA_DIR, 'db.json.vor-restore')
  if (fs.existsSync(current)) {
    if (fs.existsSync(before)) fs.renameSync(before, setAsideName(before))
    fs.copyFileSync(current, before)
  }
  // Führt das Archiv keine db.json, wird auch keine angelegt. Eine leere wäre schlimmer als
  // keine: Der Umstieg beim nächsten Start hielte sie für einen zu übernehmenden Bestand.
  if (backup.dbText !== null) {
    // Ab hier kann der nächste Start aus ihr aufbauen; „nichts eingespielt“ wäre dann falsch (#1562)
    await clearPreparation(DATA_DIR)
    fs.writeFileSync(current, backup.dbText, 'utf8')
  }
  // Bringt es eine Datenbank mit, geht die bisherige erst, wenn jene liegt (`dropLegacyJson` in restoreExchange.ts): Nach einem
  // gescheiterten Umstieg ist sie der ganze Bestand, und ein hartes Ende dazwischen ließe eine leere Datenbank zurück.
  else if (!stagedDatabase) fs.rmSync(current, { force: true })

  let notes: string[]
  try {
    notes = await restoreDatabase(stagedDatabase, 'restore', consent, barrierText)
  } catch (err) {
    // **Hier wird nicht versprochen, dass beim nächsten Start alles gut wird.** Das stand einmal
    // so da und hielt nicht: Der nächste Start führt den Austausch zwar zu Ende (#1533), aber nur, wenn der Vermerk
    // geschrieben war und die Dateien sich dann bewegen lassen. Von hier aus ist beides nicht zu wissen.
    //
    // Gesagt wird deshalb, was sicher stimmt: Nichts ist gelöscht, der Datenordner hat den
    // Stand, und dort liegt alles beieinander. Weggeräumt wird nichts, auch die Zwischendatei
    // nicht: Sie kann die einzige Kopie der wiederhergestellten Daten sein.
    notes = [restoreFailedNote(err, 'Ihre Daten sind aus dem Archiv geschrieben worden', ', falls das Archiv eine mitgebracht hat,')]
  }

  // **Die Einstellungen neu einlesen.** Sie liegen als Kopie im Arbeitsspeicher (siehe die
  // Begründung am Zwischenspeicher), und das Wiederherstellen ist eine der Stellen, die ihn
  // ungültig machen. Ohne diese Zeile zeigte die Oberfläche bis zum nächsten Start den Stand von
  // vorher, und die gedruckte Abrechnung nähme Vermietername und IBAN von dort. Schlimmer noch:
  // `PUT /api/settings` geht vom Zwischenspeicher aus, die nächste beliebige Änderung schriebe
  // also den veralteten Stand vollständig über den wiederhergestellten zurück.
  //
  // Scheitert es, bleibt es bei den Vorgabewerten und die Datenrouten melden sich ohnehin; ein
  // Fehler hier darf das gelungene Wiederherstellen nicht in einen Fehlschlag verwandeln.
  try {
    await refreshSettings()
  } catch (err) {
    notes = [...notes, `Die Einstellungen ließen sich nach dem Einspielen des Backups nicht lesen: ${messageOf(err)}`]
  }
  // Logo und Briefpapier, auf die der eingespielte Stand nicht verweist, bleiben liegen (Durchsicht zu PR #436, S3): Die
  // Sicherung `mietfuchs.sqlite.vor-restore` verweist noch auf sie. Ins nächste Backup kommen sie nicht.
  return notes
}

// Die Meldung, wenn der Austausch der Datenbank mittendrin scheitert. Dieselbe für ein Backup und
// eine Vorversion: Gesagt wird, was sicher stimmt (siehe die Begründung in runRestore).
function restoreFailedNote(err: unknown, what: string, ifStaged: string): string {
  return (
    `${what}, die Datenbank ließ sich dabei aber ` +
    `nicht erneuern: ${messageOf(err)}. Gelöscht ist nichts; im Datenordner ` +
    `(${DATA_DIR}) liegen der vorherige Stand als „mietfuchs.sqlite.vor-restore“ und${ifStaged} ` +
    'die neue Datenbank noch unter einem Namen, der mit ' +
    '„mietfuchs.sqlite.restore-“ beginnt. Starten Sie Mietfuchs neu: Ist der Austausch angefangen, schließt der Start ihn ab. ' +
    'Hilft das nicht, melden Sie bitte diesen Fehler, bevor Sie etwas von Hand verschieben.'
  )
}

// ---------- Umzug ins Programmfenster (#517) ----------
//
// Im Fenster liegen die Daten im Benutzerordner, bei der bisherigen Programmdatei meist in `data/` neben ihr. Beim
// ersten Start ohne Bestand zeigt die Oberfläche statt des Cockpits „Ihre bisherigen Daten übernehmen“ (Umzug.tsx).
// **Übernehmen heißt kopieren, nie verschieben**: Der alte Ordner wird gelesen wie ein schon ausgepacktes Backup und
// über dasselbe Wiederherstellen eingespielt (stageArchiveDatabase, applyBackup). Vorher wird die Kopie mit dem
// Original verglichen; erst danach wird umgeschaltet, und erst nach dem Umschalten entsteht der Vermerk im alten Ordner.
// Die Regeln ohne Server stehen in relocation.ts.

// Testgriffe (server/src/CLAUDE.md): Heimatordner, Ortsdatei und Port der alten Fassung. Die Programmdatei lauschte
// auf 3001 (NKA_PORT nur, wer es selbst gesetzt hat).
const OLD_PORT = Number(process.env.NKA_TEST_OLD_PORT) || 3001
const relocationHomeDir = (): string | null => relocationHome(process.env, () => os.homedir())
function relocationLocationsFile(): string | null {
  if (process.env.NKA_TEST_LOCATIONS_FILE) return process.env.NKA_TEST_LOCATIONS_FILE
  const home = relocationHomeDir()
  if (!home) return null
  // Mit hineingereichtem Heimatordner auch nicht LOCALAPPDATA der Umgebung, sonst läge die Datei doch beim Entwickler
  return locationsFile({ platform: process.platform, env: process.env.NKA_TEST_HOME ? {} : process.env, home: () => home })
}

// Nur im Fenster, auch aus dem Store (wer von der Programmdatei in den Store wechselt, stünde sonst ohne Daten da), nur
// unter Windows und macOS (unter Linux gibt es das Fenster nur beim Entwickeln; nachgestellt mit NKA_RUNTIME=desktop
// bzw. store für die Tests), nur ohne Bestand und solange keine Entscheidung gespeichert ist.
const RELOCATION_RUNTIME = RUNTIME === 'desktop' || RUNTIME === 'store'
// Aus dem Store: die Ortsdatei nur lesen. Nachgestellt mit NKA_TEST_STORE=1 neben NKA_RUNTIME=desktop, denn eine
// Store-Angabe allein zählt bewusst nicht (version.ts).
const RELOCATION_FROM_STORE = RUNTIME === 'store' || (process.env.NKA_RUNTIME === 'desktop' && process.env.NKA_TEST_STORE === '1')
// Darf der Umzug hier überhaupt laufen? Nur im Fenster, unter Windows und macOS, nicht in einem umgezogenen Ordner.
// Von Hand (Link „Daten übernehmen …“ im Leerzustand und in den Einstellungen) geht er auch mit Bestand, dann nur mit
// ausdrücklichem `replace` nach Rückfrage in der Oberfläche.
function relocationAvailable(): boolean {
  if (!RELOCATION_RUNTIME || MOVED_AWAY) return false
  return process.platform === 'win32' || process.platform === 'darwin' || process.env.NKA_RUNTIME === 'desktop'
}

async function hasOwnStock(): Promise<boolean> {
  if (fs.existsSync(path.join(DATA_DIR, 'db.json'))) return true
  const opened = stockDatabase()
  return opened ? await opened.read(carriesStock) : true
}

// Kommt der Bildschirm von selbst? Genau einmal: ohne Bestand und solange nichts entschieden ist (`umzug.json`).
async function relocationOffered(): Promise<boolean> {
  if (!relocationAvailable() || readDecision(DATA_DIR)) return false
  return !(await hasOwnStock())
}

// Die Funde, einmal gesucht und eine Minute lang gemerkt: Der Start fragt `/api/relocation`, der Bildschirm gleich
// danach `/candidates`, und die Suche dauert bis zu vier Sekunden.
let foundCache: { at: number, value: { candidates: RelocationCandidate[], searched: boolean, complete: boolean } } | null = null
async function findCandidates(fresh = false): Promise<{ candidates: RelocationCandidate[], searched: boolean, complete: boolean }> {
  if (!fresh && foundCache && Date.now() - foundCache.at < 60_000) {
    // Ob das alte Mietfuchs läuft, ändert sich; das wird jedes Mal neu gefragt
    const live = await oldInstance()
    return { ...foundCache.value, candidates: foundCache.value.candidates.map((c) => ({ ...c, running: runningFor(c.dataDir, live, process.platform) })) }
  }
  const value = await searchCandidates()
  foundCache = { at: Date.now(), value }
  return value
}

// Die Anfrage kommt von diesem Rechner (Loopback ohne Proxy-Kopfzeilen, access.ts). Die Umzugsrouten nehmen Pfade an,
// suchen im Benutzerordner und kopieren. Mit „Zugriff aus dem Heimnetz“ (NKA_HOST=0.0.0.0) erreichten Handy und andere
// Rechner sie sonst und könnten beliebige Pfade auf diesem Rechner lesen lassen (CodeQL js/path-injection). Deshalb
// antwortet jede dieser Routen nur auf Loopback, sonst 403 (`localOnly`); ein Proxy auf demselben Rechner zählt nicht
// (#528). Die Oberfläche bietet den Umzug ohnehin nur im Fenster an (`inWindow`), nie auf dem Handy.
const fromThisComputer = (req: Request): boolean => fromThisComputerAt(req.socket.remoteAddress, req.headers)
const NOT_HERE = 'Daten übernehmen geht nur am Rechner, auf dem Mietfuchs läuft.'
// Vor jeder Umzugsroute außer der schnellen Frage `GET /api/relocation` (sie antwortet von außen nur `offered: false`)
// und dem Fortschritt (ohne Pfade)
app.use('/api/relocation', (req, res, next) => {
  if (req.method === 'GET' && (req.path === '/' || req.path === '' || req.path === '/progress')) return next()
  if (!fromThisComputer(req)) return void res.status(403).json({ error: NOT_HERE })
  next()
})

// Antwortet auf Port 3001 ein Mietfuchs, und mit welchem Datenordner? Kurz gefragt: Ohne Antwort läuft keins.
async function oldInstance(): Promise<{ running: boolean, dataDir: string | null }> {
  const own = server.address()
  if (typeof own === 'object' && own && own.port === OLD_PORT) return { running: false, dataDir: null }
  try {
    const res = await fetch(`http://127.0.0.1:${OLD_PORT}/healthz`, { signal: AbortSignal.timeout(1500) })
    const live = liveDataDir(await res.json().catch(() => null), process.platform)
    if (live.running) return live
    // Bis 0.3 ohne /healthz: dann an den Einstellungen erkannt, der Ordner bleibt unbekannt
    const settings = await fetch(`http://127.0.0.1:${OLD_PORT}/api/settings`, { signal: AbortSignal.timeout(1500) })
    return { running: earlyMietfuchs(await settings.json().catch(() => null)), dataDir: null }
  } catch {
    return { running: false, dataDir: null }
  }
}

type RelocationCandidate = CandidateInfo & { id: string, running: boolean, source: 'remembered' | 'fixed' | 'search' | 'chosen', appVersion: string | null }

// Bekannte Fundorte (Durchsicht vor 0.15.0, K11): Übernehmen und Einspielen nehmen keinen Pfad, nur die Kennung eines
// Ortes, den der Server selbst kennt, aus der Suche, der Ortsdatei oder dem festen Ausweichort (`/candidates`) oder aus
// dem Ordner-Dialog des Fensters, dessen Wahl `/inspect` prüft. Derselbe Ort behält seine Kennung, solange der Server
// läuft; ein Ordner gilt nicht als Backup und umgekehrt. Vergessen wird nichts, es sind eine Handvoll Einträge.
type KnownPlace = { path: string, kind: 'folder' | 'backup' }
const knownPlaces = new Map<string, KnownPlace>()
function placeId(place: string, kind: KnownPlace['kind']): string {
  for (const [id, known] of knownPlaces) {
    if (known.kind === kind && samePath(known.path, place, process.platform)) return id
  }
  const id = crypto.randomUUID()
  knownPlaces.set(id, { path: place, kind })
  return id
}
const knownPlace = (id: unknown, kind: KnownPlace['kind']): string | null => {
  const known = typeof id === 'string' ? knownPlaces.get(id) : undefined
  return known?.kind === kind ? known.path : null
}
const UNKNOWN_PLACE = 'Diesen Ort kennt Mietfuchs nicht (mehr). Bitte suchen Sie erneut oder wählen Sie ihn noch einmal.'

async function candidateOf(dataDir: string, source: RelocationCandidate['source'], appVersion: string | null, live: { running: boolean, dataDir: string | null }): Promise<RelocationCandidate> {
  return { ...await describeCandidate(dataDir), id: placeId(dataDir, 'folder'), running: runningFor(dataDir, live, process.platform), source, appVersion }
}

const usableFolder = (dir: string): boolean => hasStock(dir) && !readMovedMarker(dir) && !samePath(dir, DATA_DIR, process.platform)

// Ob der Bildschirm erscheint, schnell gefragt; die Funde (mit Suche, bis zu vier Sekunden) holt er danach selbst.
app.get('/api/relocation', async (req, res) => {
  if (!fromThisComputer(req)) return res.json({ offered: false })
  // Einmal beim ersten Start ohne Bestand: gefunden („Wir haben Ihre bisherigen Mietfuchs-Daten gefunden“) oder nicht
  // („Willkommen bei Mietfuchs. Haben Sie Mietfuchs schon einmal benutzt?“); die Antwort wird gespeichert
  const offered = await relocationOffered()
  // Nach dem Umzug: im alten Mietfuchs noch etwas geändert? (Ergänzung 2)
  const newer = offered ? null : await newerInOldFolder()
  // Mit Ort in Worten und ob das alte Mietfuchs noch läuft (Praxistest M: dann „Altes Mietfuchs beenden“ im Hinweis)
  res.json(newer ? {
    offered,
    newer: { from: newer.from, modifiedAt: newer.modifiedAt, place: placeOf(newer.from, process.platform), running: runningFor(newer.from, await oldInstance(), process.platform) },
  } : { offered })
})

app.get('/api/relocation/candidates', async (req, res) => {
  if (!relocationAvailable()) return res.json({ offered: false })
  // `fresh`: „Erneut suchen“ sucht wirklich neu statt der eine Minute gemerkten Funde (Praxistest G); `store` für den Weg
  // zur neuesten Version, wenn ein Fund aus einer neueren stammt (Praxistest I)
  res.json({ offered: await relocationOffered(), ownStock: await hasOwnStock(), store: RELOCATION_FROM_STORE, ...await findCandidates(req.query.fresh === '1') })
})

async function searchCandidates(): Promise<{ candidates: RelocationCandidate[], searched: boolean, complete: boolean }> {
  const home = relocationHomeDir()
  const platform = process.platform
  let locations: unknown = null
  const file = relocationLocationsFile()
  if (file) {
    try {
      locations = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch { /* keine oder eine kaputte Ortsdatei: dann wird gesucht */ }
  }
  // Zuerst die gemerkten Orte und der feste Ausweichort, sonst die Suche
  const found: { dataDir: string, source: RelocationCandidate['source'], appVersion: string | null }[] = [
    ...rememberedFolders(locations, { ownDir: DATA_DIR, platform }).map((l) => ({ dataDir: l.dataDir, source: 'remembered' as const, appVersion: l.appVersion || null })),
    ...fixedPlaces({ platform, home, env: process.env.NKA_TEST_HOME ? {} : process.env }).filter(usableFolder).map((dataDir) => ({ dataDir, source: 'fixed' as const, appVersion: null })),
  ]
  let searched = false
  let complete = true
  if (found.length === 0) {
    const result = await searchProgramFolders(searchRoots({ platform, home, given: searchDirsFromEnv(process.env) }), { platform })
    searched = true
    complete = result.complete
    for (const dataDir of result.folders.filter(usableFolder)) {
      if (!found.some((f) => samePath(f.dataDir, dataDir, platform))) found.push({ dataDir, source: 'search', appVersion: null })
    }
  }
  const live = await oldInstance()
  const candidates = await Promise.all(found.map((f) => candidateOf(f.dataDir, f.source, f.appVersion, live)))
  // Der zuletzt geänderte Bestand zuerst
  candidates.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''))
  return { candidates, searched, complete }
}

// Mit eigenem Bestand ersetzt eine Übernahme ihn: nur mit `replace` (Rückfrage in der Oberfläche), der Stand von jetzt
// wird dabei gesichert (`mietfuchs.sqlite.vor-restore`, wie beim Wiederherstellen).
async function replaceRefusal(req: Request): Promise<string | null> {
  if (!relocationAvailable()) return 'Die Übernahme gibt es nur im Programmfenster.'
  if (req.body?.replace === true || !(await hasOwnStock())) return null
  return 'Hier liegen schon Daten. Eine Übernahme ersetzt sie; bitte bestätigen Sie das zuerst.'
}

// „Ordner der alten Programmdatei wählen …“: Den Ordner wählt der Dialog des Fensters (preload.cjs), hier wird er
// geprüft, beschrieben und mit Kennung bekannt gemacht (K11, `knownPlaces`); weiter geht es nur mit der Kennung. Mit
// `{ id }` statt `{ folder }` wird ein bekannter Ort neu beschrieben (läuft das alte Mietfuchs inzwischen?).
// Einen beliebigen Pfad nimmt diese Route weiter an, denn der Dialog läuft im Hauptprozess des Fensters und reicht den
// Pfad über die Oberfläche herein. Das ist hingenommen: nur von diesem Rechner (`fromThisComputer`, die Prüfung von
// Host und Origin hält fremde Seiten im Browser ab), nur lesend (die Datenbank `readOnly`, keine Dateizeit ändert
// sich), und die Antwort nennt nur Ort, Datum und zwei Zahlen. Wer auf diesem Rechner Anfragen an 127.0.0.1 schicken
// kann, liest dieselben Dateien auch selbst. Ergänzend ginge eine Schranke im Hauptprozess: Er meldet die Wahl des
// Dialogs selbst an den Server und gibt der Oberfläche nur die Kennung (desktop/src/main.js, `mietfuchs:choose-folder`).
app.post('/api/relocation/inspect', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  if (!relocationAvailable()) return res.status(409).json({ error: 'Die Übernahme gibt es nur im Programmfenster.' })
  if (req.body?.id !== undefined) {
    const known = knownPlace(req.body.id, 'folder')
    if (!known) return res.status(400).json({ error: UNKNOWN_PLACE })
    return res.json({ candidate: await candidateOf(known, 'chosen', null, await oldInstance()) })
  }
  const folder = typeof req.body?.folder === 'string' ? req.body.folder : ''
  if (!folder || !path.isAbsolute(folder)) return res.status(400).json({ error: 'Es fehlt, welcher Ordner gewählt wurde.' })
  const choice = classifyChoice(path.resolve(folder), process.platform)
  // Ein Backup statt eines Ordners: die Oberfläche spielt es ein (/api/relocation/restore-backup, mit der Kennung)
  if (choice && 'backup' in choice) return res.json({ backup: { id: placeId(choice.backup, 'backup'), name: path.basename(choice.backup) } })
  const dataDir = choice?.dataDir ?? null
  if (!dataDir || samePath(dataDir, DATA_DIR, process.platform)) {
    // Passend zum Knopf „Ordner der alten Programmdatei wählen …“ (Praxistest G)
    return res.status(404).json({ error: 'In diesem Ordner liegen keine Mietfuchs-Daten. Wählen Sie den Ordner, in dem Ihre alte Mietfuchs-Programmdatei liegt.' })
  }
  const marker = readMovedMarker(dataDir)
  if (marker) return res.status(409).json({ error: `Die Daten in diesem Ordner sind schon umgezogen (am ${movedDate(marker.at)} nach ${marker.movedTo}).` })
  res.json({ candidate: await candidateOf(dataDir, 'chosen', null, await oldInstance()) })
})

// „Altes Mietfuchs beenden“: über /api/quit der alten Fassung (seit 0.7; davor schließt der Nutzer ihr Fenster), dann warten, bis sie nicht mehr antwortet.
app.post('/api/relocation/quit-old', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  if (!(await oldInstance()).running) return res.json({ stopped: true })
  try {
    await fetch(`http://127.0.0.1:${OLD_PORT}/api/quit`, { method: 'POST', signal: AbortSignal.timeout(3000) })
  } catch { /* beendet sich vielleicht schon */ }
  for (let i = 0; i < 20; i++) {
    if (!(await oldInstance()).running) return res.json({ stopped: true })
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  res.json({ stopped: false })
})

// Ein Backup, das jemand bei „Ordner wählen …“ gewählt hat, einspielen wie über /api/restore, nur von der Platte statt
// hochgeladen. Das Backup selbst wird nur gelesen.
app.post('/api/relocation/restore-backup', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  const refusal = await replaceRefusal(req)
  if (refusal) return res.status(409).json({ error: refusal, replace: true })
  // Nur ein Backup, das `/inspect` geprüft hat, über seine Kennung (K11); geprüft wird es hier noch einmal
  const file = knownPlace(req.body?.id, 'backup')
  if (!file) return res.status(400).json({ error: UNKNOWN_PLACE })
  const choice = classifyChoice(file, process.platform)
  if (!choice || !('backup' in choice)) return res.status(400).json({ error: 'Das ist kein Backup.' })
  if (shuttingDown) return res.status(503).json({ error: SHUTTING_DOWN })
  if (restoreRunning) return res.status(409).json({ error: 'Es läuft gerade eine Übernahme, oder ein Backup wird eingespielt. Bitte warten Sie, bis das fertig ist.' })
  const staging = path.join(DATA_DIR, `restore-${newId()}`)
  try {
    const reply = await inPreparation(async () => {
      let backup: ReadBackup
      try {
        fs.mkdirSync(staging)
        backup = await readBackup(choice.backup, staging)
      } catch (err) {
        // Ohne eigenen Bestand (der Regelfall beim Umzug) gibt es hier keine „bisherigen Daten“; gesagt wird, was stimmt.
        const text = messageOf(err)
        return { status: 400, body: { error: (await hasOwnStock()) ? text : text.replace(NOTHING_CHANGED, RELOCATION_NOTHING_TAKEN) } }
      }
      return runRestore(backup)
    })
    res.status(reply.status).json(reply.body)
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
})

app.post('/api/relocation/decline', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  if (!(await relocationOffered())) return res.status(409).json({ error: 'Hier liegen schon Daten; es gibt nichts zu übernehmen.' })
  writeDecision(DATA_DIR, { version: 1, decision: 'fresh', at: new Date().toISOString() })
  res.json({ ok: true })
})

// Ein Abbruch vor dem Umschalten: Der neue Ordner ist unverändert, der alte ohnehin.
class AdoptRefusal extends Error {}

app.post('/api/relocation/adopt', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  const refusal = await replaceRefusal(req)
  if (refusal) return res.status(409).json({ error: refusal, replace: true })
  // Nur ein Ort, den der Server kennt, über seine Kennung (K11, `knownPlaces`); geprüft wird er trotzdem wie bisher
  const folder = knownPlace(req.body?.id, 'folder')
  if (!folder) return res.status(400).json({ error: UNKNOWN_PLACE })
  // Nur der Ordner selbst; `data` darunter ist der einer Programmdatei im Ordner „Mietfuchs“ (Durchsicht D6)
  if (samePath(folder, DATA_DIR, process.platform)) {
    return res.status(400).json({ error: 'Das ist der Datenordner dieses Mietfuchs selbst.' })
  }
  if (!hasStock(folder)) return res.status(404).json({ error: 'In diesem Ordner liegen keine Mietfuchs-Daten.' })
  const marker = readMovedMarker(folder)
  if (marker) return res.status(409).json({ error: `Die Daten in diesem Ordner sind schon umgezogen (am ${movedDate(marker.at)} nach ${marker.movedTo}).` })
  if (runningFor(folder, await oldInstance(), process.platform)) {
    return res.status(409).json({ error: 'Das alte Mietfuchs ist noch geöffnet. Bitte beenden Sie es zuerst, damit sich die Daten beim Kopieren nicht ändern.', running: true })
  }
  // Mit eigenem Bestand gelten danach dessen Zustimmungen, ohne die mitgebrachten
  await runAdopt(res, folder, (await hasOwnStock()) ? 'replace' : 'first')
})

// Den neueren Stand noch einmal übernehmen (#517): Im alten Mietfuchs wurde nach dem Umzug noch etwas geändert. Nie von
// selbst, nur auf Klick; derselbe Weg, der Stand von jetzt wird vorher als `mietfuchs.sqlite.vor-restore` gesichert.
app.post('/api/relocation/readopt', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  const newer = await newerInOldFolder()
  if (!newer) return res.status(409).json({ error: 'Im bisherigen Mietfuchs hat sich seit dem Umzug nichts geändert.' })
  if (runningFor(newer.from, await oldInstance(), process.platform)) {
    return res.status(409).json({ error: 'Das alte Mietfuchs ist noch geöffnet. Bitte beenden Sie es zuerst, damit sich die Daten beim Kopieren nicht ändern.', running: true })
  }
  await runAdopt(res, newer.from, 'again')
})

// „Nicht übernehmen“: Der Hinweis gilt für diesen Stand nicht mehr; ändert sich dort wieder etwas, kommt er wieder.
app.post('/api/relocation/newer/dismiss', async (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  const newer = await newerInOldFolder()
  const decided = readDecision(DATA_DIR)
  if (newer && decided?.source) writeDecision(DATA_DIR, { ...decided, source: newer.mark })
  res.json({ ok: true })
})

// Fortschritt der Übernahme für die Oberfläche (Ergänzung 4) und Abbrechen, solange noch nicht umgeschaltet ist.
type AdoptProgress = { phase: 'idle' | 'copy' | 'check' | 'switch', files: number, totalFiles: number, bytes: number, totalBytes: number }
let adoptProgress: AdoptProgress = { phase: 'idle', files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 }
let adoptCancel = false
const COPY_DELAY_MS = Number(process.env.NKA_TEST_COPY_DELAY_MS) || 0
// Testgriffe für den Abbruch beim Umschalten (Durchsicht Daten K2, K3): eine Pause gleich nach dem Umschalten, und
// NKA_TEST_EXIT_BEFORE_SWITCH bzw. NKA_TEST_EXIT_AFTER_SWITCH beenden den Prozess davor bzw. danach
const SWITCH_DELAY_MS = Number(process.env.NKA_TEST_SWITCH_DELAY_MS) || 0

app.get('/api/relocation/progress', (req, res) => {
  res.json(adoptProgress)
})

app.post('/api/relocation/cancel', (req, res) => {
  if (!fromThisComputer(req)) return res.status(403).json({ error: NOT_HERE })
  if (adoptProgress.phase !== 'copy' && adoptProgress.phase !== 'check') {
    return res.status(409).json({ error: adoptProgress.phase === 'switch' ? 'Die Daten werden gerade umgeschaltet; das lässt sich nicht mehr abbrechen.' : 'Es läuft keine Übernahme.' })
  }
  adoptCancel = true
  res.json({ ok: true })
})

const ADOPT_CANCELLED = `Die Übernahme wurde abgebrochen. ${ADOPT_UNCHANGED}`
function checkCancel(): void {
  if (adoptCancel) throw new AdoptRefusal(ADOPT_CANCELLED)
}

// `first`: in einen leeren Ordner; `replace`: über einen eigenen Bestand (von Hand, nach Rückfrage); `again`: den
// neueren Stand nach dem Umzug noch einmal
type AdoptMode = 'first' | 'replace' | 'again'
async function runAdopt(res: Response, folder: string, mode: AdoptMode): Promise<void> {
  if (shuttingDown) return void res.status(503).json({ error: SHUTTING_DOWN })
  if (restoreRunning) return void res.status(409).json({ error: 'Es läuft gerade eine Übernahme, oder ein Backup wird eingespielt. Bitte warten Sie, bis das fertig ist.' })
  restoreRunning = true
  markPreparation(DATA_DIR)
  adoptCancel = false
  const staging = path.join(DATA_DIR, `restore-${newId()}`)
  const stagedDatabase = stagedCopyName(databaseFile(DATA_DIR), newId())
  let switched = false
  // Geantwortet wird erst nach dem Aufräumen unten: Sonst sah der Aufrufer die Antwort, während die Zwischenablage noch
  // dalag (das Löschen wiederholt bei ENOTEMPTY bis zu fünfmal), und ein sofortiger Blick in den Ordner fand sie noch
  // (api-umzug.test.ts, „scheitert etwas …“, in der CI an #553 gesehen)
  let reply: Reply
  try {
    const result = await adoptFolder(folder, staging, stagedDatabase, () => { switched = true }, mode)
    reply = { status: result.ok ? 200 : 500, body: result }
  } catch (err) {
    const full = diskFullMessage(err)
    // Ein Abbruch ist kein Fehler; die Oberfläche zeigt ihn neutral (Praxistest K-05)
    reply = err instanceof AdoptRefusal
      ? { status: 400, body: { error: err.message, ...(err.message === ADOPT_CANCELLED ? { cancelled: true } : {}) } }
      : { status: 500, body: { error: switched
          ? `Beim Übernehmen ist ein Fehler aufgetreten: ${full ?? messageOf(err)}. Ihre bisherigen Daten im alten Ordner sind unverändert. Arbeiten Sie bitte vorerst dort weiter und melden Sie den Fehler.`
          : copyErrorText(err) } }
  } finally {
    await clearPreparation(DATA_DIR)
    restoreRunning = false
    adoptCancel = false
    adoptProgress = { phase: 'idle', files: 0, totalFiles: 0, bytes: 0, totalBytes: 0 }
    // Mit Wiederholungen: Schreibt SQLite in der Kopie der db.json noch eine Beidatei, während der Ordner geleert wird,
    // scheiterte das mit ENOTEMPTY, und der Ordner blieb bis zum nächsten Start liegen (in der CI an #548 gesehen)
    try {
      fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch (err) {
      console.error(`Die Zwischenablage der Übernahme ließ sich nicht entfernen; der nächste Start räumt sie weg: ${messageOf(err)}`)
    }
    // Vor dem Umschalten bleibt die Kopie nicht liegen; danach hat applyBackup sie an ihren Platz bewegt
    // Abgefangen, weil die Antwort erst danach geht: Ein Fehler hier ließe die Anfrage sonst ohne Antwort
    try {
      if (!switched) for (const suffix of ['', '-journal']) fs.rmSync(`${stagedDatabase}${suffix}`, { force: true })
    } catch (err) {
      console.error(`Die Kopie der Datenbank aus der Übernahme ließ sich nicht entfernen; der nächste Start räumt sie weg: ${messageOf(err)}`)
    }
  }
  res.status(reply.status).json(reply.body)
}

// Wurde im alten Ordner nach dem Umzug noch etwas geändert? Verglichen wird der Fingerabdruck des Inhalts
// (stockFingerprint), nicht die Dateizeit; ein Start der alten Fassung allein ändert ihn nicht.
// Nur neu gerechnet, wenn sich Dateizeit oder Größe im alten Ordner geändert haben (memoByStamp, Durchsicht Daten K6)
const changedSince = memoByStamp((dir, mark) => stockChanged(dir, mark))
async function newerInOldFolder(): Promise<{ from: string, modifiedAt: string | null, mark: StockMark } | null> {
  if (!RELOCATION_RUNTIME || MOVED_AWAY) return null
  const decided = readDecision(DATA_DIR)
  if (decided?.decision !== 'moved' || !decided.from || !decided.source || !hasStock(decided.from)) return null
  // Liegt dort inzwischen eine andere Art Bestand (die alte Fassung ist aus der db.json umgestiegen), ist es neuer
  const kind = await stockKind(decided.from)
  if (!kind) return null
  const mark = kind === decided.source.kind ? await changedSince(decided.from, decided.source) : await markStock(decided.from, kind)
  if (!mark) return null
  return { from: decided.from, modifiedAt: (await describeCandidate(decided.from)).modifiedAt, mark }
}

// Die Belege (oder das Briefpapier) eines Ordners: nur Dateien direkt darin, wie im Backup. Ein Verweis zählt mit der Größe
// seines Ziels, denn kopiert wird der Inhalt (Durchsicht D3).
const sized = (dir: string, names: readonly string[]): FileSize[] => names.flatMap((name) => {
  const st = fs.statSync(path.join(dir, name), { throwIfNoEntry: false })
  return st ? [{ name, size: st.size }] : []
})
const filesIn = (dir: string): FileSize[] => sized(dir, folderFiles(dir).names)

// Kopie mit derselben Dateizeit (#142: ein alter Beleg soll im Belegordner nicht aussehen wie eben hochgeladen).
// **Asynchron** (Praxistest vor 0.15.0, K): Mit copyFileSync gab die Schleife den Server bis zum Ende nicht frei,
// Fortschritt und „Abbrechen“ kamen erst nach der letzten Datei an. copyFile läuft im Thread-Pool von Node, und
// zwischen zwei Dateien beantwortet der Server wieder Anfragen.
async function copyWithTime(from: string, to: string): Promise<number> {
  await fs.promises.copyFile(from, to)
  const st = await fs.promises.stat(from)
  await fs.promises.utimes(to, st.atime, st.mtime)
  return (await fs.promises.stat(to)).size
}

const sha256Of = async (file: string): Promise<string> => {
  const hash = crypto.createHash('sha256')
  await pipeline(fs.createReadStream(file), hash)
  return hash.digest('hex')
}

async function countsOfDatabase(file: string): Promise<{ tenancies: number, costItems: number }> {
  const connection = await connect(file)
  try {
    const count = (table: string) => Number(connection.rows(`SELECT count(*) FROM ${table}`)[0]?.[0] ?? -1)
    return { tenancies: count('tenancies'), costItems: count('cost_items') }
  } finally {
    connection.close()
  }
}

async function adoptFolder(folder: string, staging: string, stagedDatabase: string, onSwitch: () => void, mode: AdoptMode): Promise<{ ok: boolean, notes: string[], counts?: Record<string, number>, error?: string }> {
  const kind = await stockKind(folder)
  if (!kind) throw new AdoptRefusal(`In diesem Ordner liegen keine Daten, die sich übernehmen lassen. ${ADOPT_UNCHANGED}`)
  const counts = await originalCounts(folder, kind)
  if (!counts) {
    // Praxistest J: Das alte Mietfuchs öffnet eine beschädigte Datei ebenso wenig; ein Backup von dort gibt es dann nicht
    throw new AdoptRefusal(damagedStockText(kind, (await describeCandidate(folder)).priorVersions))
  }
  const readOld = (read: () => FolderFiles): FolderFiles => {
    try {
      return read()
    } catch (err) {
      if (!(err instanceof FolderUnreadable)) throw err
      throw new AdoptRefusal(`${err.message.replace('im Datenordner', 'im alten Datenordner')} Prüfen Sie die Zugriffsrechte und versuchen Sie es dann noch einmal. ${ADOPT_UNCHANGED}`)
    }
  }
  const [oldReceipts, oldDesigns, oldDocuments] = [readOld(() => folderFiles(path.join(folder, 'uploads'))), readOld(() => designFilesOnDisk(folder)), readOld(() => documentFilesOnDisk(folder))]
  // Verweise ohne lesbares Ziel (#1294): kommen nicht mit und werden genannt
  const broken = [...oldReceipts.broken, ...oldDesigns.broken, ...oldDocuments.broken]
  const unreadable = [...oldReceipts.unreadable, ...oldDesigns.unreadable, ...oldDocuments.unreadable]
  if (unreadable.length > 0) throw new AdoptRefusal(`${namedFiles(unreadable)} im alten Datenordner ${unreadable.length === 1 ? 'lässt' : 'lassen'} sich nicht lesen. Prüfen Sie die Zugriffsrechte und versuchen Sie es dann noch einmal. ${ADOPT_UNCHANGED}`)
  const receipts = sized(path.join(folder, 'uploads'), oldReceipts.names)
  const designs = sized(designDir(folder), oldDesigns.names)
  // Dokumente (#802, Entwurf 11.4) ziehen mit um, verglichen wie die Belege.
  const documentsOnDisk = sized(documentsDir(folder), oldDocuments.names)
  const sourceDb = path.join(folder, kind === 'json' ? 'db.json' : 'mietfuchs.sqlite')
  // Platz für die Kopie samt der Sicherungen, die danach entstehen (wie beim Wiederherstellen)
  const needed = restoreSpaceNeeded({
    files: [...receipts, ...filesIn(waitingDirOf(path.join(folder, 'uploads'))), ...designs, ...documentsOnDisk].reduce((sum, f) => sum + f.size, 0),
    database: kind === 'database' ? fs.statSync(sourceDb).size : 0,
    currentDatabase: fs.statSync(databaseFile(DATA_DIR)).size,
    dbJson: kind === 'json' ? fs.statSync(sourceDb).size : 0,
  })
  const free = freeBytes(DATA_DIR)
  if (free !== null && needed > free) {
    throw new AdoptRefusal(`Auf dem Datenträger ist nicht genug Platz: Die Daten brauchen samt Sicherungen ${Math.ceil(needed / 1024 ** 2)} MB, frei sind ${Math.floor(free / 1024 ** 2)} MB. ${ADOPT_UNCHANGED}`)
  }

  // Der Stand des Originals, um später Änderungen im alten Mietfuchs zu erkennen (Ergänzung 2, Durchsicht Daten K5)
  const mark = await markStock(folder, kind)
  // Der Papierkorb zieht mit (Durchsicht Daten K9): Das Journal kommt mit der Datenbank, und ein Rücksprung im neuen
  // Mietfuchs holt einen gelöschten Beleg aus dem Papierkorb zurück. Vorversionen und Sicherungen vor Updates bleiben im
  // alten Ordner (eine Rückkehr auf sie gehört zu ihm); die Antwort sagt es.
  const trashed = FILE_STORES.flatMap((store) => filesIn(trashDir(folder, store)).map((f) => ({ store, ...f })))

  // Kopieren, das Original nur lesen. Fortschritt je Datei, Abbrechen zwischen zwei Dateien (Ergänzung 4).
  const sourceSize = fs.statSync(sourceDb).size
  adoptProgress = {
    phase: 'copy', files: 0, totalFiles: receipts.length + designs.length + documentsOnDisk.length + trashed.length + 1, bytes: 0,
    totalBytes: [...receipts, ...designs, ...documentsOnDisk, ...trashed].reduce((sum, f) => sum + f.size, 0) + sourceSize,
  }
  const copied = async (bytes: number) => {
    adoptProgress = { ...adoptProgress, files: adoptProgress.files + 1, bytes: adoptProgress.bytes + bytes }
    if (COPY_DELAY_MS > 0) await new Promise((resolve) => setTimeout(resolve, COPY_DELAY_MS))
    checkCancel()
  }
  fs.mkdirSync(staging)
  const files = receipts.map(({ name }, i) => ({ fileName: name, staged: path.join(staging, `beleg-${i}`) }))
  const copiedSizes: FileSize[] = []
  for (const { fileName, staged } of files) {
    const size = await copyWithTime(path.join(folder, 'uploads', fileName), staged)
    copiedSizes.push({ name: fileName, size })
    await copied(size)
  }
  const designFiles: { fileName: string, staged: string }[] = []
  const skippedDesigns: string[] = []
  for (const [i, { name }] of designs.entries()) {
    const staged = path.join(staging, `briefpapier-${i}`)
    await copied(await copyWithTime(path.join(designDir(folder), name), staged))
    const head = Buffer.alloc(16)
    const fd = fs.openSync(staged, 'r')
    try {
      fs.readSync(fd, head, 0, 16, 0)
    } finally {
      fs.closeSync(fd)
    }
    // Ein Logo, das sich nicht als solches lesen lässt, bleibt im alten Ordner; der Bestand kommt trotzdem
    if (archivedDesignProblem(name, head)) {
      skippedDesigns.push(name)
      continue
    }
    designFiles.push({ fileName: name, staged })
  }
  const documentFiles: { fileName: string, staged: string }[] = []
  for (const [i, { name }] of documentsOnDisk.entries()) {
    const staged = path.join(staging, `dokument-${i}`)
    const size = await copyWithTime(path.join(documentsDir(folder), name), staged)
    copiedSizes.push({ name: `dokumente/${name}`, size })
    await copied(size)
    documentFiles.push({ fileName: name, staged })
  }
  const trashFiles: { store: (typeof FILE_STORES)[number], fileName: string, staged: string }[] = []
  for (const [i, { store, name }] of trashed.entries()) {
    const staged = path.join(staging, `papierkorb-${i}`)
    await copied(await copyWithTime(path.join(trashDir(folder, store), name), staged))
    trashFiles.push({ store, fileName: name, staged })
  }
  let sourceHash: string | null = null
  if (kind === 'database') {
    fs.copyFileSync(sourceDb, stagedDatabase)
    // Eine unterbrochene Transaktion rollt SQLite in der Kopie zurück, nicht im Original
    if (fs.existsSync(`${sourceDb}-journal`)) fs.copyFileSync(`${sourceDb}-journal`, `${stagedDatabase}-journal`)
    sourceHash = await sha256Of(sourceDb)
    if (sourceHash !== (await sha256Of(stagedDatabase))) {
      throw new AdoptRefusal(`Die Datenbank hat sich beim Kopieren geändert. Läuft das alte Mietfuchs noch? Bitte beenden Sie es und versuchen Sie es dann noch einmal. ${ADOPT_UNCHANGED}`)
    }
  } else {
    // Die alte db.json in der Kopie umsteigen, mit derselben Regression wie beim Start (db/changeover.ts)
    const jsonDir = path.join(staging, 'umstieg')
    fs.mkdirSync(jsonDir)
    // Der Hash der Kopie, nicht des Originals nach dem Kopieren (Durchsicht Daten K4)
    sourceHash = await copyAndHash(sourceDb, path.join(jsonDir, 'db.json'), (a, b) => copyWithTime(a, b))
    const opened = await openDatabase({ dataDir: jsonDir })
    const result = await runChangeover({ dataDir: jsonDir, opened, reopen: () => openDatabase({ dataDir: jsonDir }) })
    result.database?.close()
    if (result.database !== opened) {
      try {
        opened.close()
      } catch { /* schon geschlossen */ }
    }
    // Der Grund steht nach dem ersten Absatz; der erste spricht vom nächsten Start, und den gibt es hier nicht
    const reason = result.message.split('\n\n').slice(1).join(' ').trim()
    if (result.state !== 'done') throw new AdoptRefusal(`Die Datei db.json im alten Ordner ließ sich nicht übernehmen.${reason ? ` ${reason}` : ''} ${ADOPT_UNCHANGED}`)
    fs.renameSync(databaseFile(jsonDir), stagedDatabase)
  }
  // Geholte Belege, die im alten Ordner noch auf ihren Platz warteten (#1246); welche dazugehören, sagt erst die Kopie
  const oldUploads = path.join(folder, 'uploads')
  for (const [i, { name, file }] of (await unlistedUploads(stagedDatabase, oldUploads, new Set(receipts.map((r) => r.name)))).entries()) {
    const staged = path.join(staging, `wartend-${i}`)
    const size = await copyWithTime(file, staged)
    files.push({ fileName: name, staged })
    receipts.push({ name, size })
    copiedSizes.push({ name, size })
  }
  await copied(sourceSize)
  adoptProgress = { ...adoptProgress, phase: 'check' }
  // Auch ein Umzug mit eigenem Bestand (replace, „Neueren Stand übernehmen“) bringt einen Stand von vor 0.22 über den
  // Schritt 0124; seine Belegnummern rücken hinter die hier schon vergebenen (in einem leeren Ordner ist das 1).
  const problem = await archiveDatabaseProblem(stagedDatabase, 'move', await serialNow())
  if (problem) throw new AdoptRefusal(problem)

  // Mit dem Original vergleichen, erst dann umschalten
  const originals = [...receipts, ...documentsOnDisk.map((f) => ({ ...f, name: `dokumente/${f.name}` }))]
  const mismatch = copyMismatch({ counts, files: originals }, { counts: await countsOfDatabase(stagedDatabase), files: copiedSizes })
  if (mismatch) throw new AdoptRefusal(`Die Kopie stimmt nicht mit dem Original überein. ${mismatch} ${ADOPT_UNCHANGED}`)

  // Kurz vor dem Umschalten noch einmal: Hat jemand das alte Mietfuchs inzwischen gestartet, oder hat sich das Original
  // geändert? (Durchsicht D5)
  if (runningFor(folder, await oldInstance(), process.platform)) {
    throw new AdoptRefusal(`Das alte Mietfuchs wurde während des Kopierens geöffnet. Bitte beenden Sie es und versuchen Sie es dann noch einmal. ${ADOPT_UNCHANGED}`)
  }
  if (sourceHash !== null && (await sha256Of(sourceDb)) !== sourceHash) {
    throw new AdoptRefusal(`Die Daten im alten Ordner haben sich beim Kopieren geändert. Bitte beenden Sie das alte Mietfuchs und versuchen Sie es dann noch einmal. ${ADOPT_UNCHANGED}`)
  }
  checkCancel()
  const at = new Date().toISOString()
  // Vor dem Umschalten festhalten, was übernommen wird; endet das Fenster danach, holt der nächste Start Entscheidung und
  // Vermerk nach (Durchsicht Daten K3)
  const pending = { version: 1 as const, at, from: folder, staged: path.basename(stagedDatabase), ...(mark ? { source: mark } : {}) }
  writePending(DATA_DIR, pending)
  if (process.env.NKA_TEST_EXIT_BEFORE_SWITCH === '1') process.exit(9)
  adoptProgress = { ...adoptProgress, phase: 'switch' }
  onSwitch()
  // Der Papierkorb vor dem Einspielen: Danach gleicht reconcileAfterRestore Belege und Papierkorb mit dem Bestand ab
  for (const store of new Set(trashFiles.map((f) => f.store))) fs.mkdirSync(trashDir(DATA_DIR, store), { recursive: true })
  for (const { store, fileName, staged } of trashFiles) {
    const target = path.join(trashDir(DATA_DIR, store), fileName)
    if (!fs.existsSync(target)) await moveIntoPlace(staged, target)
  }
  if (SWITCH_DELAY_MS > 0) await new Promise((resolve) => setTimeout(resolve, SWITCH_DELAY_MS))
  // Über einen eigenen Bestand gelten die Zustimmungen von jetzt: Hier sind die neueren
  const notes = await applyBackup({ dbText: null, files, designFiles, documentFiles, database: null, origin: folder }, stagedDatabase, mode === 'first' ? 'archive' : 'now',
    mode === 'again' ? 'Neueren Stand aus dem bisherigen Mietfuchs übernommen' : 'Daten aus dem bisherigen Mietfuchs übernommen')
  if (process.env.NKA_TEST_EXIT_AFTER_SWITCH === '1') process.exit(9)
  // Gleich nach dem Umschalten: Endet das Fenster vor dem Vermerk, holt der nächste Start ihn nach (Durchsicht D1)
  // Nur wenn wirklich umgeschaltet ist (Durchsicht vor dem PR, Daten M3): applyBackup fängt einen gescheiterten Austausch ab
  // und wirft nicht. Ohne Umschalten keine Entscheidung, sonst setzte der nächste Start den Vermerk in den alten Ordner,
  // in dem weitergearbeitet werden soll.
  try {
    if (switchedOver(DATA_DIR, pending)) writeDecision(DATA_DIR, { version: 1, decision: 'moved', at, from: folder, ...(mark ? { source: mark } : {}) })
    // Ist der Austausch noch offen, beendet ihn der nächste Start (#1533) und braucht dann diese Angaben
    if (switchedOver(DATA_DIR, pending) || !readRestoreNote(DATA_DIR)) clearPending(DATA_DIR)
  } catch (err) {
    console.error(`Die Entscheidung zum Umzug ließ sich nicht festhalten: ${messageOf(err)}`)
  }
  // Nach dem Umschalten: Trägt die Datenbank den Bestand, und sind die Belege da?
  const opened = stockDatabase()
  const now = opened ? await opened.read(async (db) => {
    const [t] = await db.select({ n: count() }).from(tenanciesTable)
    const [c] = await db.select({ n: count() }).from(costItemsTable)
    const [p] = await db.select({ n: count() }).from(propertiesTable)
    return { tenancies: t?.n ?? 0, costItems: c?.n ?? 0, properties: p?.n ?? 0 }
  }) : null
  // Nur die übernommenen Belege; was schon vorher im neuen Ordner lag, gehört dazu und stört nicht (Durchsicht D1)
  const names = new Set(receipts.map((r) => r.name))
  // Dokumente (#802) ebenso, unter `dokumente/` wie beim Vergleich der Kopie
  const documentNames = new Set(documentsOnDisk.map((d) => d.name))
  const arrived = [
    ...filesIn(UPLOAD_DIR).filter((f) => names.has(f.name)),
    ...filesIn(documentsDir(DATA_DIR)).filter((f) => documentNames.has(f.name)).map((f) => ({ ...f, name: `dokumente/${f.name}` })),
  ]
  const after = copyMismatch({ counts, files: originals }, { counts: now ?? { tenancies: -1, costItems: -1 }, files: arrived })
  if (!now || after) {
    return { ok: false, notes, error: `Die Daten wurden kopiert, aber im neuen Mietfuchs ist nicht alles angekommen. ${after ?? notes.join(' ')} Ihre bisherigen Daten im alten Ordner sind unverändert. Arbeiten Sie bitte vorerst dort weiter und melden Sie den Fehler.` }
  }
  if (fs.existsSync(path.join(folder, PRIOR_DIR)) || fs.readdirSync(folder).some((n) => n.startsWith('mietfuchs.sqlite.vor-'))) {
    // Ohne Pfad und ohne Fachwort (Praxistest B-03): Der Ort steht schon im Vermerk im alten Ordner
    notes.push('Ältere Sicherungen bleiben im alten Ordner. Behalten Sie diesen Ordner deshalb noch eine Weile; löschen können Sie die alte Programmdatei und ihre Verknüpfung.')
  }
  // Was der übernommene Bestand nennt und hier nicht liegt, dazu Verweise ohne Zeile; ein unlesbares Logo nennt der Satz darunter
  const absent = opened ? (await opened.read((db) => backupFiles(db)).catch(() => ({ missing: [] }))).missing.filter((m) => !skippedDesigns.includes(m.name)) : []
  const left = [...absent.map((m) => m.label), ...broken.filter((n) => !absent.some((m) => m.name === n))]
  if (left.length > 0) {
    notes.push(`${namedFiles(left)} ${left.length === 1 ? 'kam' : 'kamen'} nicht mit: Im alten Ordner ${left.length === 1 ? 'ist die Datei' : 'sind die Dateien'} nicht da oder nicht zu lesen.`)
  }
  if (skippedDesigns.length > 0) {
    notes.push(`${skippedDesigns.map((n) => `„${n}“`).join(', ')} ließ sich nicht als Logo oder Briefpapier lesen und blieb im alten Ordner; wählen Sie es in den Einstellungen bitte neu.`)
  }
  // Schlüssel externer KI-Dienste gehören nicht ins Backup, wohl aber zum Umzug
  const secrets = path.join(folder, 'secrets.json')
  if (mode === 'first' && fs.existsSync(secrets) && !fs.existsSync(path.join(DATA_DIR, 'secrets.json'))) {
    try {
      fs.copyFileSync(secrets, path.join(DATA_DIR, 'secrets.json'))
      forgetSecretsCache()
      // `applyBackup` hat die Einstellungen aus demselben Ordner schon übernommen
      bindOldKeys(aiAddresses())
    } catch (err) {
      notes.push(`Die gespeicherten Schlüssel für KI-Dienste ließen sich nicht mitnehmen (${messageOf(err)}); tragen Sie sie bitte in den Einstellungen neu ein.`)
    }
  }
  // Zugänge für andere Programme (#1244) ziehen nicht mit: Der alte Ordner antwortet ihnen mit 423, die Adresse ist ohnehin neu
  const accessKeys = readKeysFile(folder)
  if (accessKeys.keys.length > 0 || accessKeys.state !== 'ok') {
    notes.push('Zugänge für andere Programme ziehen nicht mit um. Legen Sie sie in den Einstellungen unter „Zugang & Geräte“ neu an und tragen Sie Schlüssel und Adresse im anderen Programm ein.')
  }
  try {
    writeMovedMarker(folder, { version: 1, movedTo: DATA_DIR, at, appVersion: APP_VERSION })
  } catch (err) {
    notes.push(`Im alten Ordner ließ sich kein Vermerk ablegen (${messageOf(err)}). Arbeiten Sie bitte nicht mehr mit dem alten Mietfuchs, sonst fehlen Änderungen hier.`)
  }
  // Aus dem Store nicht: Windows lenkte das Schreiben unter AppData in den Paketordner um, die Programmdatei sähe es nie
  const locations = RELOCATION_FROM_STORE ? null : relocationLocationsFile()
  if (locations) recordDataLocation(locations, { dataDir: DATA_DIR, exe: process.execPath, appVersion: APP_VERSION, lastSeen: at })
  return { ok: true, notes, counts: { properties: now.properties, tenancies: now.tenancies, costItems: now.costItems, receipts: receipts.length } }
}

// ---------- Automatische Vorversionen (#318) ----------
//
// Angelegt werden sie in db/priorVersions.ts; hier stehen der Zeitpunkt und das Einspielen.

// Beim Start und danach einmal am Tag. **Wirft nie**: Eine fehlende Vorversion darf den Betrieb
// nicht stören, deshalb steht ein Fehler auf der Konsole und nirgends sonst. Während eines
// Wiederherstellens und ohne Datenbank, die den Bestand trägt, wird nichts angelegt: Eine
// Vorversion einer leeren Datenbank eines gescheiterten Umstiegs wäre keine.
async function checkPriorVersion(pruneToo = false): Promise<void> {
  // Ist der Ordner inzwischen umgezogen (Vermerk zur Laufzeit, Durchsicht Daten K8), ruht alles, was im alten Ordner
  // schreibt: Journal, Papierkorb, Sicherungen, Vorversion
  if (movedNow()) return
  // Das Journal räumt im selben Takt auf (12 Monate, #318); beim Start nicht, das hat open.ts eben getan.
  // Systemarbeit, also ohne Gruppe, und ein Fehler steht nur auf der Konsole.
  // Testgriff NKA_TEST_PRUNE_DELAY_MS: ein langsames Aufräumen des Journals, in dessen Warten der Vermerk entsteht
  const pruneDelay = Number(process.env.NKA_TEST_PRUNE_DELAY_MS) || 0
  if (pruneToo && pruneDelay > 0) await new Promise((resolve) => setTimeout(resolve, pruneDelay))
  try {
    if (pruneToo && !movedNow() && database && databaseUnavailable(databaseState()) === null) await database.write((db) => pruneJournal(db, new Date()))
  } catch (err) {
    console.error(`Das Änderungsjournal ließ sich nicht aufräumen: ${messageOf(err)}`)
  }
  // Nach jedem Warten erneut: Der Vermerk kann entstehen, während das Journal aufgeräumt wird
  if (movedNow()) return
  await emptyTrash()
  if (movedNow()) return
  // Sicherungen vor einem Update und vor dem Einspielen (#318, snapshots.ts): die drei jüngsten je Art und alles aus
  // zwölf Monaten bleiben, die des offenen Hinweises nach dem Update immer. Nicht während eines Wiederherstellens.
  try {
    if (!restoreRunning) {
      const tags = await tagsOfMigrations()
      if (movedNow()) return
      const removed = cleanSnapshots(DATA_DIR, tags, new Date(), snapshotNotice())
      if (removed.length > 0) console.log(`Alte Sicherungen entfernt: ${removed.join(', ')}`)
    }
  } catch (err) {
    console.error(`Die alten Sicherungen ließen sich nicht aufräumen: ${messageOf(err)}`)
  }
  try {
    if (!database || !mayCreatePriorVersion(databaseState(), restoreRunning) || movedNow()) return
    const name = await createPriorVersion(database, DATA_DIR, new Date(), { skip: () => restoreRunning || movedNow() })
    if (name) console.log(`Vorversion der Datenbank angelegt: ${path.join(DATA_DIR, PRIOR_DIR, name)}`)
  } catch (err) {
    console.error(`Die Vorversion der Datenbank ließ sich nicht anlegen: ${messageOf(err)}`)
  }
}

// Der Papierkorb (#318, Schritt 5, trash.ts) mit der Aufbewahrung des Journals: Was keine Zeile im Journal mehr nennt,
// braucht kein Rücksprung. Nur mit einer Datenbank, die den Bestand trägt (sonst wüsste niemand, was noch genannt
// ist). Wirft nie.
async function emptyTrash(): Promise<void> {
  // Nicht während eines Wiederherstellens oder einer Übernahme: Der übernommene Papierkorb liegt dann schon da, die
  // Datenbank, die ihn nennt, noch nicht (Durchsicht vor dem PR, Daten K1)
  if (restoreRunning) return
  try {
    if (!database || databaseUnavailable(databaseState()) !== null) return
    const keep = await database.read((db) => trashKeep(db))
    // Umgezogen, während der Verlauf gelesen wurde: im alten Ordner nichts mehr löschen (Durchsicht Daten K8)
    if (movedNow()) return
    const removed = cleanTrash(DATA_DIR, keep)
    if (removed > 0) console.log(`Papierkorb: ${removed === 1 ? 'eine Datei' : `${removed} Dateien`} entfernt, die der Verlauf nicht mehr nennt.`)
  } catch (err) {
    console.error(`Der Papierkorb ließ sich nicht aufräumen: ${messageOf(err)}`)
  }
}

// Gesperrt nur, wo die Daten noch in der db.json stehen (`priorVersionsBlocked`); ohne offene
// Datenbank gehen Liste und Einspielen, denn das ist der Fall, für den es sie gibt.
const priorVersionsRefusal = (res: Response): boolean => {
  const reason = priorVersionsBlocked(databaseState())
  if (reason) res.status(503).json({ error: reason })
  return reason !== null
}

// ---------- Verlauf (#318, Schritt 3) ----------

// Die Einträge des Änderungsjournals, neueste zuerst: mit `property` die des Objekts und die
// installationsweiten, ohne alle. `before` ist die Kennung, ab der weitergeblättert wird. Filter (#318, Schritt 4):
// `from`/`to` als ISO-Zeitpunkte (die Oberfläche rechnet Tage in ihrer Zeitzone um, `to` ausschließlich), `kind`
// (Bereich, abgeleitet aus den Tabellen), `q` (Text in Satz und Inhalt).
const JOURNAL_PAGE = 50
const isoQuery = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null
app.get('/api/journal', async (req, res) => {
  const property = typeof req.query.property === 'string' && req.query.property ? req.query.property : null
  const before = typeof req.query.before === 'string' && /^\d+$/.test(req.query.before) ? Number(req.query.before) : null
  const asked = typeof req.query.limit === 'string' && /^\d+$/.test(req.query.limit) ? Number(req.query.limit) : JOURNAL_PAGE
  const limit = Math.min(Math.max(asked, 1), 200)
  const from = isoQuery(req.query.from)
  const to = isoQuery(req.query.to)
  if ((req.query.from !== undefined && req.query.from !== '' && from === null) || (req.query.to !== undefined && req.query.to !== '' && to === null)) {
    return res.status(400).json({ error: 'Der Zeitraum des Filters ist kein gültiges Datum.' })
  }
  const kind = req.query.kind === undefined || req.query.kind === '' ? null : req.query.kind
  if (kind !== null && !isJournalKind(kind)) return res.status(400).json({ error: 'Diesen Bereich kennt der Verlauf nicht.' })
  const q = typeof req.query.q === 'string' && req.query.q.trim() !== '' ? req.query.q.trim().slice(0, 200) : null
  // Sicherungspunkte (#318) mit `snapshots=1`: zeitlich einsortiert, mit dem Zeitraumfilter. Bereich und Suche blenden
  // sie aus (eine Sicherung gehört zu keinem Bereich und hat keinen Text); das Objekt nicht, denn sie betrifft alle
  // Objekte wie die Einstellungen. Lässt sich die Datenbank nicht lesen, kommen nur sie: Das ist der Rettungsfall.
  const withSnapshots = req.query.snapshots === '1' && kind === null && q === null
  if (withSnapshots && !stockDatabase()) {
    if (priorVersionsRefusal(res)) return
    return res.json(before === null ? interleaveSnapshots([], await currentSnapshots(), { beforeAt: null, last: true, from, to }) : [])
  }
  const groups = await onDatabase((opened) => opened.read((db) =>
    listJournal(db, opened.journalSchema, { propertyId: property, before, limit, from, to, kind, q, schemaSteps: opened.schemaSteps })))
  if (!withSnapshots) return res.json(groups)
  // Geblättert wird ab einer Gruppe: Sicherungspunkte gehören auf diese Seite, wenn sie älter sind als sie.
  const beforeAt = before === null ? null : await onDatabase((opened) => opened.read(async (db) =>
    (await db.select({ at: changeGroups.at }).from(changeGroups).where(sql`${changeGroups.id} = ${before}`).get())?.at ?? new Date(0).toISOString()))
  res.json(interleaveSnapshots(groups, await currentSnapshots(), { beforeAt, last: groups.length < limit, from, to }))
})

const journalId = (req: Request): number | null => (/^\d+$/.test(String(req.params.id)) ? Number(req.params.id) : null)
const JOURNAL_GONE = 'Diesen Eintrag gibt es im Verlauf nicht (mehr).'

app.get('/api/journal/:id', async (req, res) => {
  const id = journalId(req)
  const group = id === null ? null : await onDatabase((opened) => opened.read((db) => journalGroup(db, opened.journalSchema, id, opened.schemaSteps)))
  if (!group) return res.status(404).json({ error: JOURNAL_GONE })
  res.json(group)
})

// Rücksprung (#318, Schritt 4, db/revert.ts): `mode` `including` = Stand vor dem Eintrag (er und alles danach wird
// zurückgenommen), `after` = Stand nach dem Eintrag (nur alles danach). Erst die Vorschau (ein Probelauf, der
// zurückrollt), dann der Rücksprung mit ihrer Marke; stimmt sie nicht mehr oder steht eine Grenze im Weg, 409 mit
// neuer Vorschau. Ohne Zustimmung wird nichts geschrieben.
// Solange eine KI-Auswertung läuft, kein Rücksprung (Durchsicht von PR #439, K2): Sie schriebe danach Auswertung und
// Rechnungsdatum zu einem Beleg, den der Rücksprung womöglich entfernt hat.
const revertBlocked = (): string[] => (runningAiRequests.size > 0
  ? ['Gerade wertet die KI einen Beleg aus. Warten Sie, bis sie fertig ist, oder brechen Sie die Auswertung ab; danach geht der Rücksprung.']
  : [])
const revertModeOf = (req: Request) => {
  const mode = bodyObject(req).mode ?? 'including'
  return isRevertMode(mode) ? mode : null
}
app.post('/api/journal/:id/revert/preview', async (req, res) => {
  const id = journalId(req)
  const mode = revertModeOf(req)
  if (mode === null) return res.status(400).json({ error: 'Unbekannte Art des Rücksprungs.' })
  const preview = id === null ? null : await writeData((db) => onDatabase((opened) => previewRevert(db, opened.journalSchema, id, mode, opened.schemaSteps, DATA_DIR, revertBlocked())))
  if (!preview) return res.status(404).json({ error: JOURNAL_GONE })
  res.json(await snapshotFallback(preview) ?? preview)
})

// Geht der Rücksprung Schritt für Schritt nicht (Schranke, anderes Update), aber trägt eine Sicherung genau den
// gewünschten Stand, nimmt die Vorschau sie (#318): `kind: 'snapshot'`. Genau heißt: Ihre jüngste Gruppe im Verlauf ist
// dieselbe (Kennung und Zeitpunkt) wie die letzte Gruppe des gewünschten Stands. Eine Sicherung aus einem anderen Zweig
// der Geschichte (vor dem Einspielen eines Backups) hat dort eine andere. Nicht bei einer laufenden KI-Auswertung, nicht,
// wenn es nichts zurückzunehmen gibt, und **nicht über einen Abschluss, ein Wiederöffnen oder ein Versanddatum**
// (Durchsicht von PR #442, M2): Sonst umginge der Weg über die Sicherung die Sperre, die einen zugestellten Stand
// schützt. Dafür bleibt „Wieder öffnen“; die Zeile der Sicherung ist der ausdrückliche Weg und nennt die Abrechnungen.
async function snapshotFallback(preview: RevertPreview): Promise<SnapshotPreview | null> {
  if (preview.refusals.length === 0 || preview.entries.length === 0 || preview.frozen.length > 0 || revertBlocked().length > 0) return null
  const opened = stockDatabase()
  if (!opened) return null
  const target = await opened.read((db) => {
    const where = preview.mode === 'after' ? sql`${changeGroups.id} = ${preview.entry.id}` : sql`${changeGroups.id} < ${preview.entry.firstId}`
    return db.select({ id: changeGroups.id, at: changeGroups.at }).from(changeGroups).where(where).orderBy(sql`${changeGroups.id} DESC`).limit(1).get()
  })
  if (!target) return null
  for (const point of await currentSnapshots()) {
    const last = await snapshotLastGroup(snapshotFile(DATA_DIR, point))
    if (last && last.id === target.id && last.at === target.at) {
      return previewSnapshot(DATA_DIR, point, opened, [], { entry: preview.entry, mode: preview.mode, reasons: preview.refusals })
    }
  }
  return null
}
app.post('/api/journal/:id/revert', async (req, res) => {
  const id = journalId(req)
  const mode = revertModeOf(req)
  if (mode === null) return res.status(400).json({ error: 'Unbekannte Art des Rücksprungs.' })
  try {
    const done = id === null ? null : await writeData((db) => onDatabase((opened) => applyRevert(db, opened.journalSchema, id, mode, bodyObject(req).token, opened.schemaSteps, DATA_DIR, revertBlocked())))
    if (!done) return res.status(404).json({ error: JOURNAL_GONE })
    // Die Einstellungen liegen als Kopie im Arbeitsspeicher; ohne Neulesen schriebe das nächste PUT /api/settings den
    // Stand von vor dem Rücksprung zurück (wie nach dem Wiederherstellen).
    await refreshSettings()
    res.json({ ok: true, ...done })
  } catch (err) {
    if (err instanceof RevertRefused) return res.status(409).json({ error: err.message, preview: err.preview })
    throw err
  }
})

// **Sicherungspunkte** (#318): die wöchentlichen Vorversionen, die Sicherungen vor einem Update und vor dem Einspielen.
// Ein Name gilt nur nach dem Muster seiner Art (`parseSnapshotName`, prüft auch `path.basename`), sonst 400; der Pfad
// entsteht aus der eigenen Liste des Ordners, nie aus der Eingabe.
// Die Schritte dieser Version, einmal gelesen (sie ändern sich zur Laufzeit nicht).
let migrationTags: string[] | null = null
async function tagsOfMigrations(): Promise<string[]> {
  migrationTags ??= (await loadMigrations()).map((m) => m.tag)
  return migrationTags
}
function snapshotNotice(): SnapshotNotice {
  return migrationNotice ?? readNotice(DATA_DIR)
}
async function currentSnapshots(): Promise<SnapshotPoint[]> {
  return listSnapshots(DATA_DIR, await tagsOfMigrations(), snapshotNotice())
}
// Die offene Datenbank, wenn sie den Bestand trägt; sonst null (der Rettungsfall).
function stockDatabase(): OpenedDatabase | null {
  return database && databaseUnavailable(databaseState()) === null ? database : null
}
const SNAPSHOT_GONE = 'Diese Sicherung gibt es nicht (mehr). Bitte laden Sie die Seite neu.'

// Sucht den Sicherungspunkt zum Namen der Anfrage; antwortet selbst mit 400, 404 oder 503 und liefert dann null.
async function snapshotOf(req: Request, res: Response): Promise<SnapshotPoint | null> {
  const name = String(req.params.name)
  if (parseSnapshotName(name, new Set(await tagsOfMigrations())) === null) {
    res.status(400).json({ error: 'Diese Sicherung gibt es nicht.' })
    return null
  }
  if (priorVersionsRefusal(res)) return null
  const found = (await currentSnapshots()).find((entry) => entry.name === name)
  if (!found) {
    res.status(404).json({ error: SNAPSHOT_GONE })
    return null
  }
  return found
}

// Die Vorschau (db/snapshotPreview.ts): geprüft an einer Kopie, mit allem, was der Vermieter vorher wissen muss, und
// einer Marke. Sie schreibt nicht (DRY_RUN_ROUTES).
app.post('/api/prior-versions/:name/restore/preview', async (req, res) => {
  const point = await snapshotOf(req, res)
  if (!point) return
  res.json(await previewSnapshot(DATA_DIR, point, stockDatabase(), revertBlocked()))
})

// **Eingespielt wird über denselben Weg wie die Datenbank aus einem Backup**: prüfen
// (`archiveDatabaseProblem`: Integrität, neuerer Aufbau, Migrationskette nachholen, Verweise über
// Objekte, Zeiträume und Heizanlagen), dann `restoreDatabase` (bisherige als
// mietfuchs.sqlite.vor-restore, Hinweis nach einem Update weg, eine Schranke im Verlauf), dann die Einstellungen neu
// einlesen. Geprüft und eingespielt wird eine Kopie; die Sicherung selbst bleibt, wie sie ist, und lässt sich ein
// zweites Mal einspielen (ist sie selbst `mietfuchs.sqlite.vor-restore`, wird sie dabei mit Datum beiseitegelegt). Die
// Belege bleiben, wie sie sind: Was seither dazukam, bleibt im Belegordner, was seither gelöscht wurde, fehlt, und die
// Antwort nennt es. **Nur mit der Marke der Vorschau** (#318); stimmt sie nicht, 409 mit neuer Vorschau.
// **Zustimmungen** bringt die Sicherung nicht mit (Regel aus #439, `restoreConsent`): Jede Zeile trägt danach die
// Zustimmung von vorher, eine neu entstandene keine; ohne lesbare Datenbank gilt keine.
app.post('/api/prior-versions/:name/restore', async (req, res) => {
  const found = await snapshotOf(req, res)
  if (!found) return
  const source = snapshotFile(DATA_DIR, found)
  if (shuttingDown) return res.status(503).json({ error: SHUTTING_DOWN })
  if (restoreRunning) return res.status(409).json({ error: 'Es wird gerade ein Backup eingespielt. Bitte warten Sie, bis es fertig ist.' })
  const blocked = revertBlocked()
  if (bodyObject(req).token !== await snapshotToken(DATA_DIR, found, stockDatabase()) || blocked.length > 0) {
    return res.status(409).json({
      error: blocked.length > 0 ? blocked.join(' ') : 'Die Sicherung oder der Verlauf hat sich inzwischen geändert. Bitte prüfen Sie das Einspielen noch einmal.',
      preview: await previewSnapshot(DATA_DIR, found, stockDatabase(), blocked),
    })
  }
  const reply = await inPreparation(async () => {
    const staged = stagedCopyName(databaseFile(DATA_DIR), newId())
    try {
      copyDatabase(source, staged)
    } catch (err) {
      fs.rmSync(staged, { force: true })
      return { status: 500, body: { error: `Die Sicherung ließ sich nicht kopieren: ${messageOf(err)} ${NOTHING_CHANGED}` } }
    }
    const problem = await archiveDatabaseProblem(staged, 'priorVersion', await serialNow())
    if (problem) {
      fs.rmSync(staged, { force: true })
      return { status: 400, body: { error: problem } }
    }
    let notes: string[]
    try {
      notes = await restoreDatabase(staged, 'priorVersion')
    } catch (err) {
      notes = [restoreFailedNote(err, 'Die Sicherung wurde geprüft', '')]
    }
    try {
      await refreshSettings()
    } catch (err) {
      notes = [...notes, `Die Einstellungen ließen sich nach dem Einspielen nicht lesen: ${messageOf(err)}`]
    }
    // Belege, auf die der eingespielte Stand verweist und die es nicht mehr gibt.
    try {
      const files = database
        ? await database.read((db) => db.selectDistinct({ file: costItemsTable.invoiceFile }).from(costItemsTable))
        : []
      const missing = files.map((f) => f.file).filter((f): f is string => !!f && !fs.existsSync(path.join(UPLOAD_DIR, path.basename(f))))
      if (missing.length > 0) {
        notes = [...notes, `${missing.length === 1 ? 'Ein Beleg, auf den dieser Stand verweist, fehlt' : `${missing.length} Belege, auf die dieser Stand verweist, fehlen`}, weil ${missing.length === 1 ? 'er' : 'sie'} seither gelöscht ${missing.length === 1 ? 'wurde' : 'wurden'}: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''}.`]
      }
    } catch {
      // Nur eine Auskunft; das Einspielen ist gelungen.
    }
    // Ebenso Logo und Briefpapier (#415, Teil 2b): Eine Vorversion enthält nur die Datenbank, und ein seither ersetztes
    // Logo oder Briefpapier ist weggeräumt. Gedruckt wird dann ohne; die Gestaltung lässt sich neu wählen.
    try {
      const names = database ? [...await database.read((db) => referencedDesignFiles(db))] : []
      const missing = names.filter((n) => !fs.existsSync(path.join(designDir(DATA_DIR), n)))
      if (missing.length > 0) {
        notes = [...notes, 'Logo oder Briefpapier dieses Stands sind seither ersetzt oder entfernt worden und fehlen; gedruckt wird ohne sie. Wählen Sie sie bei Bedarf in den Einstellungen unter „Logo und Briefpapier“ neu.']
      }
    } catch {
      // Nur eine Auskunft.
    }
    return { status: 200, body: { ok: true, notes } }
  })
  res.status(reply.status).json(reply.body)
})

// Adressen für die Suche, falls die eingestellte nicht erreichbar ist (siehe defaultCandidates).
// Die Tests setzen NKA_OLLAMA_CANDIDATES, um die Suche gegen einen eigenen Server zu prüfen.
const OLLAMA_CANDIDATES =
  process.env.NKA_OLLAMA_CANDIDATES?.split(',').map((u) => u.trim()).filter(Boolean) ?? defaultCandidates(RUNTIME)

// Modelle des Anbieters eines Platzes für die Auswahl in den Einstellungen. Ist ein lokales
// Ollama gar nicht erreichbar, sucht der Server es unter den üblichen Adressen, außer der
// Betreiber hat die Adresse festgelegt. Die Liste abzufragen schickt keine Belege, deshalb
// braucht sie auch bei externen Diensten keine Bestätigung.
async function aiStatus(slot: AiSlotName): Promise<AiStatus> {
  const ai = effectiveSettings().ai
  if (slot === 'images' && !ai.images) return { ok: false, error: 'Kein eigener Anbieter für Fotos und Scans eingerichtet.' }
  const config = providerConfig(ai, { images: slot === 'images' })
  try {
    const models = config.provider === 'openai' ? await listOpenAiModels(config) : await listOllamaModels(config)
    return { ok: true, models }
  } catch (err) {
    // Der Grund wie bei einem gescheiterten Beleg (#487): Der Eingang speichert nur bei „nicht erreichbar“ (#490).
    const status: AiStatus = { ok: false, error: messageOf(err), reason: reasonOf(err) }
    const addressFixed = slot === 'text' && fixedByEnv().includes('ai.text.url')
    if (config.provider === 'ollama' && isProviderError(err) && err.unreachable && !addressFixed && !isExternalUrl(config.url)) {
      const configured = config.url.replace(/\/+$/, '')
      const found = await findOllama(OLLAMA_CANDIDATES.filter((u) => u !== configured))
      if (found) status.found = found
    }
    return status
  }
}

app.get('/api/ai/presets', (req, res) => res.json(PRESETS.map((p) => presetById(p.id))))
app.get('/api/ai/status', async (req, res) => res.json(await aiStatus(req.query.slot === 'images' ? 'images' : 'text')))

// Empfehlungen, welches Modell taugt (#33). Nachgeladen wird nur mit derselben Zustimmung wie
// beim Update-Hinweis, sonst gilt die mitgelieferte Liste (siehe ai/recommendations.ts).
const recommendations = createRecommendations()
app.get('/api/ai/recommendations', async (req, res) => {
  res.json(await recommendations.get({ consented: mayAskGitHub(RUNTIME, storedSettings.updateCheck) }))
})

// Ein Modell über Ollama laden. Nur für ein Ollama auf diesem Rechner oder im Heimnetz: Dienste
// im Internet bringen ihre Modelle mit. Die Antwort ist derselbe Strom wie bei der Auswertung,
// mit Fortschritt, Lebenszeichen und Abbruch über POST /api/ai/cancel/<requestId>.
const MODEL_NAME = /^[\w.:/-]{1,100}$/

app.post('/api/ai/pull', async (req, res) => {
  const slot: AiSlotName = req.body?.slot === 'images' ? 'images' : 'text'
  const ai = effectiveSettings().ai
  if (slot === 'images' && !ai.images) return res.status(400).json({ error: NO_SLOT })
  const config = providerConfig(ai, { images: slot === 'images' })
  if (config.provider !== 'ollama' || config.preset === 'ollama-cloud' || isExternalUrl(config.url)) {
    return res.status(400).json({ error: 'Modelle lädt nur ein Ollama auf diesem Rechner oder im Heimnetz. Ein Dienst im Internet bringt seine Modelle mit.' })
  }
  const sentModel: unknown = req.body?.model
  const model = typeof sentModel === 'string' ? sentModel.trim() : ''
  if (!MODEL_NAME.test(model)) return res.status(400).json({ error: 'Der Modellname enthält unerlaubte Zeichen.' })
  const answer = aiResponse(req, res)
  try {
    await pullOllamaModel(config, model, {
      signal: answer.signal,
      onProgress: (event) => answer.onProgress({ step: 'pull', phase: event.status, completed: event.completed, total: event.total }),
    })
    answer.done({ model })
  } catch (err) {
    answer.fail({ model, error: messageOf(err) })
  }
})

// Für Tabs von vor dem Update: `models` als Liste von Namen, sonst bliebe die Seite weiß. Die
// Einzelheiten stehen in `modelDetails`.
app.get('/api/ollama/status', async (req, res) => {
  if (effectiveSettings().ai.text.provider !== 'ollama') return res.json({ ok: false, error: 'Als KI-Anbieter ist nicht Ollama eingestellt.' })
  const { models, ...status } = await aiStatus('text')
  res.json(models ? { ...status, models: models.map((m) => m.name), modelDetails: models } : status)
})

// ---------- Update-Hinweis ----------
// Fragt GitHub nur, wenn der Nutzer zugestimmt hat (settings.updateCheck === 'on'), und
// höchstens einmal am Tag; „Jetzt prüfen“ fragt sofort, außer GitHub hat um eine Pause
// gebeten (Rate-Limit). NKA_UPDATE_URL ersetzt die Adresse, damit Tests gegen einen
// nachgebauten Server laufen statt gegen das echte GitHub.
const updateChecker = createUpdateChecker({
  url: process.env.NKA_UPDATE_URL || UPDATE_URL,
  currentVersion: APP_VERSION,
  mode: RUNTIME,
  movedAway: () => (MOVED_AWAY ?? readMovedMarker(DATA_DIR)) !== null,
})

// Von einem anderen Gerät (Heimnetz) ohne Download und Umstiegshinweis: Sie gelten für den Rechner mit Mietfuchs
// (forOtherDevice in update.ts). Erkannt wie bei den Umzugsrouten an der Adresse der Verbindung (`fromThisComputer`).
const updateFor = (req: Request, status: UpdateStatus): UpdateStatus => fromThisComputer(req) ? status : forOtherDevice(status)

app.get('/api/update', async (req, res) => {
  res.json(updateFor(req, await updateChecker.check({ consent: storedSettings.updateCheck })))
})

app.post('/api/update/check', async (req, res) => {
  res.json(updateFor(req, await updateChecker.check({ consent: storedSettings.updateCheck, force: true })))
})

// ---------- Betriebszustand ----------
// Für Healthchecks von Docker & Co.: 200 nur, wenn der Datenbestand lesbar und der
// Belegordner beschreibbar ist, sonst 503. Muss VOR dem Frontend-Catch-All stehen, der jeden
// Pfad außer /api und /uploads mit der index.html beantwortet - sonst meldete auch ein
// kaputter Container HTTP 200. Bewusst nicht unter /api: Das ist eine Schnittstelle für den
// Betrieb, nicht für die Oberfläche.
app.get('/healthz', (req, res) => {
  // `dataDir`: Daran erkennt ein Mietfuchs auf einem anderen Port, ob es denselben Ordner nimmt (instanceGuard.ts)
  // `tls`: Antwortet derselbe Port auch über HTTPS (#528, Schritt 2)? Für die Prüfungen, das Fenster braucht es nicht
  // Ein umgezogener Ordner wird nur gelesen, auch keine Schreibprobe (Durchsicht Daten K7)
  // `openWith` (#735): Ein zweiter Start öffnet diese Oberfläche mit dem hier gewählten Browser (nur die Kennung)
  const report = { ...healthReport({ dataDir: DATA_DIR, version: APP_VERSION, database: databaseState(), readOnly: movedNow() }), dataDir: DATA_DIR, tls: TLS_PAIR !== null, ...(OPENS_BROWSER && storedSettings.openWith ? { openWith: storedSettings.openWith } : {}) }
  // Mit Anmeldung von außen ohne Sitzung nur Name und Zustand (#528): Version und Datenordner gehen niemanden im Netz an
  if (res.locals.shortHealth === true) return void res.status(report.status === 'ok' ? 200 : 503).json({ app: report.app, status: report.status })
  // Umgezogen (#517): Die Oberfläche sagt es oben auf jeder Seite (Database.tsx)
  res.status(report.status === 'ok' ? 200 : 503).json(MOVED_AWAY ? { ...report, moved: { movedTo: MOVED_AWAY.movedTo, at: MOVED_AWAY.at, message: movedAwayMessage(MOVED_AWAY) } } : report)
})

// Die Oberfläche hat den Hinweis auf die Sicherung vor dem Update weggeklickt (#180). Danach
// nennt ihn /healthz nicht mehr, auch nicht nach einem Neustart und in keinem anderen Browser.
// Der Schlüssel muss zu dem passen, was dasteht (siehe acknowledgeNotice); ein unpassender ist
// kein Fehler, sondern ein Tab von vorher, und ändert nichts.
app.post('/api/database/migrated/seen', (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key : ''
  if (!key) return res.status(400).json({ error: 'Es fehlt, welcher Hinweis gelesen wurde.' })
  const outcome = acknowledgeNotice(DATA_DIR, key)
  const matches = outcome !== 'unchanged' || (migrationNotice !== null && noticeKey(migrationNotice) === key)
  if (matches) migrationNotice = null
  if (outcome === 'failed') {
    // In diesem Lauf ist er weg; beim nächsten Start kommt er wieder. Das ist hinnehmbar.
    console.error(`Der Hinweis auf die Sicherung ließ sich nicht entfernen (${NOTICE_NAME} im Datenordner).`)
    return res.status(204).end()
  }
  res.json({ ok: true, cleared: matches })
})

// Beenden aus der Oberfläche (#45). Nur in der Programmdatei: Aus einem Linux-Paket startet
// Mietfuchs ohne Konsolenfenster, es fehlt also der gewohnte Weg zum Schließen. Im Container
// und im npm-Betrieb beendet die Umgebung den Dienst, und ein Neustart käme dort von selbst.
// Wie lange das Beenden auf einen laufenden Schreibvorgang wartet. Fünf Sekunden sind großzügig
// für eine gewöhnliche Anfrage und kurz genug, dass niemand denkt, der Knopf habe nicht gewirkt.
const QUIT_DRAIN_MS = 5000

app.post('/api/quit', (req, res) => {
  if (!STANDALONE) return res.status(404).json({ error: 'Beenden geht nur bei der Programmdatei. Hier beendet die Umgebung den Dienst.' })
  // `busy`: Es läuft ein Wiederherstellen oder eine Übernahme, auf die das Beenden wartet; das Fenster wartet dann länger
  res.json(restoreRunning ? { ok: true, busy: true } : { ok: true })
  // Erst antworten, dann beenden: Sonst sähe der Browser einen Verbindungsabbruch statt der
  // Bestätigung.
  res.on('finish', shutDown)
})

// Beenden nach leergelaufener Schlange, aus der Oberfläche und, im Programmfenster, auf Zuruf des Fensters.
let shuttingDown = false
function shutDown(): void {
  if (shuttingDown) return
  shuttingDown = true
  // Im Protokoll des Fensters sichtbar, ob und wann das Beenden ankam (Installer bei laufendem Mietfuchs, #549)
  console.log('Mietfuchs wird beendet.')
  // Mitten im Start (Migration, Sicherung, Umstieg) erst zu Ende starten: Schließt jemand das Fenster in dieser Zeit,
  // bräche der Server sonst den Umstieg ab, und der nächste Start begänne von vorn (Durchsicht M2). Anfragen gibt es
  // vorher keine, nur die Nachricht „quit“ des Fensters kommt so früh.
  if (!startupDone) {
    void startup.then(drainAndExit)
    return
  }
  ARCHIVE.cancel()
  drainAndExit()
}

// Wie lange das Beenden auf ein laufendes Wiederherstellen oder eine Übernahme wartet (Durchsicht Daten K2). Bricht man
// beide mittendrin ab, liegen die Belege schon im neuen Ordner und die Datenbank noch nicht, oder Entscheidung und
// Vermerk fehlen; das holt der nächste Start zwar nach, aber ein fertiger Vorgang ist besser. Zwei Minuten reichen für
// einen großen Bestand beim Umschalten (das Kopieren davor lässt sich ohnehin abbrechen). Das Fenster wartet so lange,
// weil /api/quit `busy` meldet (desktop/src/main.js).
const QUIT_RESTORE_WAIT_MS = 120_000

async function waitForRestore(): Promise<void> {
  if (!restoreRunning) return
  console.log('Mietfuchs beendet sich, sobald das Einspielen des Backups oder die Übernahme fertig ist.')
  // Eine Übernahme, die noch kopiert, bricht ab; das Kopieren ist ohne Folgen und der Ordner bleibt leer
  adoptCancel = true
  const deadline = Date.now() + QUIT_RESTORE_WAIT_MS
  while (restoreRunning && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 100))
  if (restoreRunning) console.error(`Das Einspielen des Backups lief nach ${QUIT_RESTORE_WAIT_MS / 1000} Sekunden noch. Mietfuchs schließt trotzdem.`)
}

function drainAndExit(): void {
  void waitForRestore().then(drainQueueAndExit)
}

function drainQueueAndExit(): void {
  // **Vorher läuft die Schlange leer.** Die frühere Begründung („offene Schreibvorgänge gibt es
  // nicht, store.ts schreibt jede Änderung sofort") trägt nicht mehr, seit über die Datenbank
  // geschrieben wird: Ein Schreibvorgang kann eingereiht sein oder gerade laufen, und
  // `process.exit` schnitte ihn mitten in seiner Transaktion ab. Bestätigte Daten gingen dabei
  // nicht verloren, denn die Antwort kommt erst nach dem Festschreiben, aber die betroffene
  // Anfrage stürbe ohne Antwort. Das Leerlaufen kostet im Regelfall nichts, weil beim Klick auf
  // „Beenden“ nichts in der Schlange steht.
  {
    let schonBeendet = false
    const beenden = () => {
      if (schonBeendet) return
      schonBeendet = true
      console.log('Mietfuchs ist beendet.')
      setTimeout(() => process.exit(0), 100)
    }
    if (!database) return beenden()
    // **Mit Frist, und die ist der Kern.** Die Schlange lehnt nie ab, das Risiko ist also nicht
    // ein gescheitertes, sondern ein **hängendes** Leerlaufen. Genau davor warnt open.ts beim
    // langsamen Schreibvorgang („Liegen die Daten auf einem Netzlaufwerk, ist das die häufigste
    // Ursache") und bricht dort bewusst nichts ab. Hier ist die Abwägung umgekehrt: Der Vermieter
    // hat auf einen Knopf gedrückt, der das Programm schließt, und aus dem Startmenü gestartet
    // gibt es kein Konsolenfenster, dieser Knopf ist also der einzige Weg. Ein Programm, das sich
    // nicht mehr schließen lässt, ist schlimmer als eine abgeschnittene Transaktion: Bestätigte
    // Daten gehen dabei nicht verloren, denn die Antwort auf eine Speicheranfrage kommt erst nach
    // dem Festschreiben, und SQLite rollt eine halbe Transaktion beim nächsten Öffnen zurück.
    const frist = setTimeout(() => {
      console.error(`Beim Beenden lief ein Schreibvorgang noch nach ${QUIT_DRAIN_MS / 1000} Sekunden. Mietfuchs schließt trotzdem.`)
      beenden()
    }, QUIT_DRAIN_MS)
    frist.unref()
    database.write(async () => undefined).then(beenden, beenden)
  }
}


// Fehler an der API immer als lesbare JSON-Meldung, nie als HTML-Fehlerseite von Express
app.use('/api', (err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err)
  // Volle Platte beim Hochladen oder Schreiben: ein Satz statt der Meldung von Node.
  const full = diskFullMessage(err)
  if (full) return res.status(507).json({ error: full })
  if (isObject(err) && err.type === 'entity.too.large') {
    return res.status(413).json({ error: routePath(req.path) === '/letters' ? 'Die Briefe sind zusammen zu groß zum Ablegen. Bitte drucken Sie in mehreren Durchgängen, etwa je Objekt.' : 'Das sind zu viele Angaben auf einmal. Bitte teilen Sie sie auf.' })
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE' && req.path.startsWith('/bank/')) return res.status(413).json({ error: BANK_TOO_BIG })
    if (err.code === 'LIMIT_FILE_SIZE' && routePath(req.path) === '/import/readings/read') return res.status(413).json({ error: LIST_TOO_BIG })
    if (err.code === 'LIMIT_FILE_SIZE' && req.path.startsWith('/import/')) return res.status(413).json({ error: routePath(req.path).startsWith('/import/contractors') ? tableTooBig(CONTRACTOR_SPLIT) : tableTooBig() })
    if ((err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') && routePath(req.path) === '/import/readings/read') return res.status(400).json({ error: `Höchstens ${READING_LIST_MAX_PAGES} Seiten liest Mietfuchs auf einmal. Bitte teilen Sie die Datei auf.` })
    const limit = req.path === '/restore' ? RESTORE_MAX_BYTES : req.path.includes('letter-design') ? LETTER_DESIGN_LIMITS.paper : UPLOAD_MAX_BYTES
    const message =
      err.code === 'LIMIT_FILE_SIZE' ? `Die Datei ist größer als ${limit >= 1024 ** 3 ? `${limit / 1024 ** 3} GB` : `${limit / 1024 / 1024} MB`}.`
        : err.code === 'LIMIT_UNEXPECTED_FILE' && err.field === 'pages' ? `Höchstens ${MAX_PAGES} Seitenbilder je Beleg.`
          : err.code === 'LIMIT_FIELD_VALUE' ? 'Ein Textfeld ist zu lang.'
            : `Hochladen fehlgeschlagen: ${err.message}`
    return res.status(400).json({ error: message })
  }
  // Eigene Heizkostenabrechnung (Heizung PR 10): die Liste der Positionen, die umzustellen sind.
  if (err instanceof SelfItemsError) return res.status(409).json({ error: err.message, items: err.items })
  // Wechsel der Erfassung, nach dem Erfasstes nicht mehr zählt (#690): dieselbe Gestalt wie die Rückfragen darunter.
  if (err instanceof CaptureQuestion) return res.status(409).json({ error: err.message, question: 'capture' })
  // Das Zahlungsdatum (#255 PR 3): die Rückfrage mit eigenem Kennzeichen, wie beim Betriebsstrom.
  if (err instanceof PaidOnQuestion) return res.status(409).json({ error: err.message, question: 'paidOn' })
  // Das Jahr der Zahlung außerhalb der üblichen Spanne (#478, E2): dieselbe Gestalt, eigenes Kennzeichen.
  if (err instanceof TaxYearQuestion) return res.status(409).json({ error: err.message, question: 'taxYear' })
  // Die Verteilung nach § 82b EStDV (#262, E-9): dieselbe Gestalt, bestätigt mit `confirmSpread`.
  if (err instanceof RentElsewhereQuestion) return res.status(409).json({ error: err.message, question: 'rentElsewhere' })
  if (err instanceof SameLetterQuestion) return res.status(409).json({ error: err.message, question: 'sameLetter' })
  if (err instanceof SpreadQuestion) return res.status(409).json({ error: err.message, question: 'spread' })
  if (err instanceof ServicePeriodQuestion) return res.status(409).json({ error: err.message, question: 'servicePeriod', servicePeriod: err.servicePeriod })
  // Das Formular kennt einen älteren Stand (repository.ts, `requireUnchanged`): mit dem Stand von jetzt, damit die
  // Oberfläche sagen kann, was sich geändert hat.
  if (err instanceof StaleRecordError) return res.status(409).json({ error: err.message, stale: true, current: err.current })
  // Dokumentenablage (#802): Löschen in der weichen Aufbewahrung fragt nach (`retained`).
  if (err instanceof ArchiveError) return res.status(err.status).json({ error: err.message })
  if (err instanceof DocumentError) return res.status(err.status).json({ error: err.message, ...(err.retained ? { retained: true } : {}) })
  if (err instanceof FolderError) return res.status(err.status).json({ error: err.message, ...(err.subjectChange ? { subjectChange: err.subjectChange } : {}) })
  // Umsatzsteuer (#316): bei einer Rückfrage mit Liste (E6).
  if (err instanceof VatDataError) return res.status(err.status).json({ error: err.message, ...(err.details ?? {}) })
  if (err instanceof RentRoundError) return res.status(err.status).json({ error: err.message })
  if (err instanceof UnitFeatureError) return res.status(err.status).json({ error: err.message, ...(err.question ? { question: err.question } : {}) })
  if (err instanceof CostBulkError) return res.status(err.status).json({ error: err.message })
  if (err instanceof EquipmentError || err instanceof DutySettingError || err instanceof ReminderError || err instanceof ReportViewError || err instanceof WorkError || err instanceof DamageError || err instanceof LoanError) return res.status(err.status).json({ error: err.message })
  // Ablehnungen, deren Meldung schon für den Nutzer geschrieben ist (#92).
  if (err instanceof RouteProblem || err instanceof RentElsewhereError || err instanceof CrossPropertyError || err instanceof PeriodError || err instanceof PeriodConflict || err instanceof TenantChangeError || err instanceof BookingRefusal || err instanceof HeatingError || err instanceof DepositError || err instanceof InstallmentError || err instanceof TenantClaimError || err instanceof BankError || err instanceof DepositHoldError || err instanceof LetterInputError || err instanceof LetterDesignError || err instanceof StaleTenancyError || err instanceof LawOverrideError || err instanceof IbanRefusal || err instanceof PaymentError || err instanceof ContractError || err instanceof MeterRestError || err instanceof LocalRentError || err instanceof RentDataError || err instanceof RentIncreaseError || err instanceof TenancyStartMissing || err instanceof ClosedAtUnreadable || err instanceof NewerFrozenFormat) {
    return res.status(err.status).json({ error: err.message })
  }
  // **Fehler der Datenbank bekommen ihre eigene Meldung** (db/errors.ts). Ohne diese Zeile käme
  // Drizzles oberste Meldung heraus, und die trägt das SQL **samt der eingesetzten Werte des
  // Nutzers**. Der Status kommt von dort mit, denn er gehört zur Einordnung: Eine verletzte
  // Zusicherung kommt aus der Anfrage, ein Schreibschutz vom Rechner.
  const ausDerDatenbank = databaseProblem(err)
  if (ausDerDatenbank) {
    return res.status(ausDerDatenbank.status).json({ error: ausDerDatenbank.message })
  }
  // Zum Beispiel ein abgebrochener Upload („Unexpected end of form“), den busboy selbst meldet
  const status = (isObject(err) ? Number(err.status ?? err.statusCode) : NaN) || 500
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: `Die Anfrage ist fehlgeschlagen: ${messageOf(err)}` })
})

// ---------- Frontend (Produktions-Build) ----------
// Gepackte Binary (Bun --compile): das Frontend ist ins Binary eingebettet und wird
// aus dem generierten Modul embedded-client.js ausgeliefert (siehe scripts/embed-client.mjs).
// Im npm-/Dev-Betrieb kommt es wie gehabt von der Platte aus client/dist.
// Auf jedem der drei Wege zuerst `gzipAssets` (#1163): Programmteile vorkomprimiert, wenn der Browser es annimmt.
const PACKAGED = !!globalThis.Bun
if (PACKAGED) {
  const { embeddedFiles, mimeFor } = await import('./embedded-client.js')
  const sendEmbedded = (res: Response, urlPath: string): boolean => {
    const embedded = embeddedFiles[urlPath]
    if (!embedded) return false
    res.type(mimeFor(urlPath)).send(fs.readFileSync(embedded))
    return true
  }
  app.use(gzipAssets(packedAssets((urlPath) => {
    const embedded = embeddedFiles[urlPath]
    return embedded ? fs.readFileSync(embedded) : null
  })))
  const fallback = spaFallback((res) => { sendEmbedded(res, '/index.html') || res.status(404).send('Nicht gefunden') })
  app.get(SPA_PATHS, (req, res) => {
    // exakter Treffer, sonst SPA-Fallback auf index.html
    if (sendEmbedded(res, req.path === '/' ? '/index.html' : req.path)) return
    fallback(req, res)
  })
} else if (IN_BUNDLE) {
  // Bündel des Programmfensters (#517): das Frontend als eine Datei neben dem Bündel (server/src/clientPack.ts).
  // Dieselben Regeln wie oben, der Inhaltstyp wie bei express.static nach der Endung.
  const pack = openClientPack(path.join(__dirname, '..', '..', 'client', 'dist.pack'))
  app.use(gzipAssets(packedAssets((urlPath) => pack.read(urlPath))))
  const fallback = spaFallback((res) => {
    const index = pack.read('/index.html')
    if (index) return void res.type('html').send(index)
    res.status(404).send('Nicht gefunden')
  })
  app.get(SPA_PATHS, (req, res) => {
    let urlPath = req.path === '/' ? '/index.html' : req.path
    try {
      urlPath = decodeURIComponent(urlPath)
    } catch {
      /* bleibt, wie sie kam, und trifft dann nichts */
    }
    const hit = pack.read(urlPath)
    if (hit) return void res.type(path.extname(urlPath) || 'application/octet-stream').send(hit)
    fallback(req, res)
  })
} else {
  const clientDist = path.join(__dirname, '..', '..', 'client', 'dist')
  if (fs.existsSync(clientDist)) {
    app.use(gzipAssets(diskAssets(clientDist)))
    app.use(express.static(clientDist))
    // Mit `root` statt absolutem Pfad: Express 5 lehnt sonst Pfade ab, in denen irgendein Ordner
    // mit einem Punkt beginnt (etwa eine Installation unter ~/.apps/mietfuchs).
    app.get(SPA_PATHS, spaFallback((res) => res.sendFile('index.html', { root: clientDist })))
  }
}

// child_process erst beim Aufruf laden, nie oben: Ein Bündel, das gleich zu Beginn child_process importiert und dann
// losgelöste Prozesse startet (`detached`, `stdio: 'ignore'`, `windowsHide`), hält die Heuristik mehrerer Virenscanner
// für einen Loader (v0.15.1: GT:JS.PolinRider bei Bitdefender und sieben Scannern mit dessen Engine, HP Wolf Security
// legte server.mjs aus der app.asar in Quarantäne). Ohne den Import oben ist das Bündel bei VirusTotal sauber.
// Gebraucht wird es nur für Browser und Desktop-Meldung der Programmdatei; im Bündel des Fensters fällt es ganz weg.
const loadModule = createRequire(import.meta.url)
function spawnDetached(cmd: string, args: string[], options: import('node:child_process').SpawnOptions) {
  const { spawn } = loadModule('node:child_process') as typeof import('node:child_process')
  return spawn(cmd, args, options)
}

// Die App im Browser öffnen (nur in der gepackten Binary - im Dev stört das). Womit (#735): die Wahl aus den
// Einstellungen (`choice`), sonst die Umgebungsvariable BROWSER, sonst der Standardbrowser (browserPlan in browser.ts).
// Gewählter Browser und BROWSER ohne Shell. Scheitert ihr Start, versucht Mietfuchs den Standardbrowser.
function openBrowser(url: string, choice: BrowserId | null): void {
  // Im Bündel des Programmfensters nie gebraucht (das Fenster öffnet sich selbst, „Im Browser öffnen“ im Menü geht über
  // Electrons shell.openExternal). Mit IN_BUNDLE = true entfernt der Bündler den Rest samt child_process.
  if (IN_BUNDLE) return
  const plan = browserPlan({ choice, url, probe: systemProbe() })
  for (const note of plan.notes) console.log(note)
  launchBrowser(plan, {
    url,
    platform: process.platform,
    fallBack: plan.source !== 'default',
    // windowsHide (#500): Die Store-Fassung hat kein Konsolenfenster, ein Kindprozess cmd.exe bekäme sonst bei jedem
    // Start ein eigenes, das kurz aufblitzt.
    spawn: (cmd, args) => spawnDetached(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }),
    log: (line) => console.log(line),
  })
}


// Bewusst NKA_PORT statt PORT: generische PORT-Variablen (z. B. von Preview-Tools)
// sind für das Frontend gedacht und würden hier mit Vite kollidieren.
const PORT = Number(process.env.NKA_PORT || 3001)

// Auf welcher Adresse der Server lauscht. Ohne Angabe auf allen (Zugriff aus dem Heimnetz, Docker). Das
// Programmfenster (#517) setzt 127.0.0.1, außer der Zugriff aus dem Heimnetz ist eingeschaltet; dann fragt unter
// Windows auch keine Firewall.
const HOST = process.env.NKA_HOST?.trim() || undefined
const hostProblem = HOST === undefined || net.isIP(HOST) !== 0
  ? null
  : `NKA_HOST „${HOST}“ ist keine IP-Adresse. Erlaubt sind etwa 127.0.0.1 (nur dieser Rechner) oder 0.0.0.0 (alle Netzwerkkarten).`

// Ein Wert, der keine Portnummer ist, war für node:net der Pfad eines Unix-Sockets (unter
// Windows einer Named Pipe): Der Server lief dann scheinbar, war aber über HTTP unter keiner
// Adresse erreichbar, und `address()` lieferte den Pfad statt eines Objekts mit Port. Die
// Startmeldung nannte „http://127.0.0.1:undefined“.
const portProblem = Number.isInteger(PORT) && PORT >= 0 && PORT <= 65535
  ? null
  : `NKA_PORT „${process.env.NKA_PORT}“ ist keine Portnummer. Erlaubt sind 0 bis 65535; mit 0 vergibt das System einen freien Port.`

// Eine falsch gesetzte Variable für den KI-Anbieter oder den Schlüssel (siehe ai/settings.ts und
// secrets.ts) fiele sonst erst bei der ersten Auswertung auf
const startProblem = AI_ENV.error ?? checkKeyEnvironment() ?? portProblem ?? hostProblem ?? (typeof AUTH_SETTING === 'object' ? AUTH_SETTING.problem : null) ?? TEST_TODAY.error
if (startProblem) {
  console.error(startProblem)
  process.exit(1)
}

// ---------- Die Datenbank (#55) ----------
//
// Geöffnet wird sie beim Start, obwohl noch keine fachlichen Daten darin liegen, und das ist
// der eigentliche Gewinn dieses Schrittes: Solange kein Einstiegspunkt db/open.ts erreicht,
// bündelt Bun weder Drizzle noch das eingebaute SQLite in die Programmdatei, und die Prüfläufe
// beweisen über diesen Weg gar nichts. So scheitert der Bau, wenn sich etwas nicht bündeln
// lässt, und die Artefakt-Tests starten jede Programmdatei auf einem Rechner ihres Systems.
//
// **Scheitert das Öffnen, läuft der Server trotzdem**, aber ohne Daten: Die Datenrouten melden
// sich mit 503 und sagen, woran es liegt. Der Server selbst muss dennoch hochkommen, denn sonst
// gäbe es auch keine Oberfläche, in der die Meldung stünde, und keine Route zum Wiederherstellen
// eines Backups. Aus dem Startmenü gestartet sähe der Vermieter dann gar nichts.
let database: OpenedDatabase | null = null
let openProblem: string | null = null
// Blieb das Öffnen in einem angefangenen Update stecken (#1523)? Dann sagt keine Stelle „nichts verändert“.
let unfinishedUpdate: UnfinishedUpdateError | null = null
// Ein unterbrochenes Einspielen, das Mietfuchs nicht selbst beenden kann (#1533): Es gibt keine Datenbank, `openProblem` sagt, was zu tun ist
let restoreUnfinished = false

// Der Hinweis auf die Sicherung vor einem Update (#154), für /healthz. Er übersteht einen
// Neustart (#180, siehe db/migrationNotice.ts): Ohne frische Sicherung gilt, was die Merkdatei
// sagt, bis die Oberfläche ihn wegklickt oder ein Backup eingespielt wird.
let migrationNotice: MigrationNotice | null = null

type FreshBackup = { file: string, steps: number }
const freshBackupOf = (opened: OpenedDatabase | null): FreshBackup | null =>
  opened?.backup ? { file: opened.backup, steps: opened.migrations } : null

// Ohne frische Sicherung gilt die Merkdatei, mit einer frischen wird sie neu geschrieben.
function noteBackup(fresh: FreshBackup | null): void {
  // Ein umgezogener Ordner (#517) wird nur angesehen; die Sicherung läge in der Kopie, und im Ordner entsteht nichts
  if (MOVED_AWAY) {
    migrationNotice = null
    return
  }
  if (!fresh) {
    migrationNotice = readNotice(DATA_DIR)
    return
  }
  // Nur der Name: Die Sicherung liegt immer im Datenordner, und die Oberfläche sagt es so.
  migrationNotice = { steps: fresh.steps, backup: path.basename(fresh.file), at: backupTime(fresh.file) }
  // Die Version, auf die das Update ging (#318, für den Titel der Sicherung im Verlauf), nur wenn dieser Server eine
  // veröffentlichte Version ist: genau dann enthält sie so viele Schritte, wie er kennt.
  if (database && releaseStepsOf(APP_VERSION) === database.schemaSteps) migrationNotice.version = APP_VERSION
  try {
    recordNotice(DATA_DIR, migrationNotice)
  } catch (err) {
    // Dann gilt der Hinweis nur bis zum nächsten Start, wie vorher; ein Grund zum Abbruch ist es nicht.
    console.error(`Der Hinweis auf die Sicherung ließ sich nicht festhalten: ${messageOf(err)}`)
  }
}

// Kein Hinweis, auch nicht nach dem nächsten Start.
function forgetNotice(): void {
  migrationNotice = null
  if (MOVED_AWAY) return
  try {
    clearNotice(DATA_DIR)
  } catch (err) {
    console.error(`Der Hinweis auf die Sicherung ließ sich nicht entfernen: ${messageOf(err)}`)
  }
}

// Welcher Hinweis nach dem Umstieg gilt (Durchsicht zu #180). Ist der Umstieg aus der db.json
// gelungen, war die Datenbank davor leer (ein früher gescheiterter Umstieg hatte sie angelegt), und
// ihre Sicherung vor dem Update ist ein leerer Stand. Sie als Rückweg zu nennen hieße: Wer der
// Anleitung folgt, setzt eine leere Datenbank ein, während die db.json schon „abgelöst“ heißt. Der
// Rückweg ist dort db.json.abgeloest. Ist er gescheitert, trägt die Datenbank den Bestand nicht,
// und ihre Sicherung ebenso wenig; dann gibt es in diesem Lauf keinen Hinweis.
function noteAfterChangeover(state: ChangeoverResult['state'], fresh: FreshBackup | null): FreshBackup | null {
  if (state === 'done') {
    forgetNotice()
    return null
  }
  if (state === 'failed') {
    migrationNotice = null
    return null
  }
  noteBackup(fresh)
  return fresh
}

const MOVED_VIEW_PREFIX = 'mietfuchs-umgezogen-'
// Die Kopie eines umgezogenen Ordners zum Ansehen (#517), in einem eigenen Ordner unter dem Ordner für Zwischendateien
// des Systems, beim Beenden wieder weg. Datenbank samt einer liegengebliebenen Transaktion und db.json, damit der Start
// darin dasselbe entscheidet wie im alten Ordner (Umstieg oder nicht).
function movedView(dataDir: string): string {
  // Kopien früherer Starts, die ein Absturz liegen ließ (nur dieser Name, älter als zwei Tage)
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      const old = path.join(os.tmpdir(), name)
      if (name.startsWith(MOVED_VIEW_PREFIX) && Date.now() - fs.statSync(old).mtimeMs > 2 * 24 * 3600_000) fs.rmSync(old, { recursive: true, force: true })
    }
  } catch { /* dann bleiben sie liegen */ }
  const view = fs.mkdtempSync(path.join(os.tmpdir(), MOVED_VIEW_PREFIX))
  const remove = () => fs.rmSync(view, { recursive: true, force: true })
  process.on('exit', remove)
  // Auch beim Beenden von außen; ohne diese Zeilen beendete das Signal den Prozess, ohne dass `exit` liefe
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => process.exit(signal === 'SIGINT' ? 130 : 143))
  for (const name of ['mietfuchs.sqlite', 'mietfuchs.sqlite-journal', 'db.json']) {
    const from = path.join(dataDir, name)
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(view, name))
  }
  return view
}

// ---------- Erst der Port, dann die Daten (#244) ----------
//
// Der Port wird gebunden, **bevor** die Datenbank geöffnet, migriert oder umgestiegen wird.
// Vorher war es umgekehrt, und ein zweiter Start (Klick im Startmenü, während Mietfuchs schon
// unsichtbar läuft) migrierte die Datei unter der laufenden Version, legte eine Sicherung samt
// Merkdatei an, hinter der die alte weiterschrieb, und bemerkte erst danach den belegten Port.
// Beim Update auf eine Version mit neuen Schritten ist genau das der wahrscheinlichste Weg.
//
// Gebunden statt nur nachgefragt: Eine Frage nach /healthz vor dem Öffnen ließe ein Fenster
// zwischen Frage und `listen`, in dem zwei gleichzeitige Starts beide „frei“ hören und beide
// migrieren. Das Binden entscheidet das Betriebssystem für genau einen. Eine Sperrdatei im
// Datenordner leistete dasselbe, bliebe aber nach einem Absturz liegen und bräuchte eine Regel,
// wann sie verwaist ist; der Port gibt sich mit dem Prozess von selbst frei.
//
// Bis Datenbank und Umstieg fertig sind, wartet jede Anfrage und wird danach ganz gewöhnlich
// beantwortet, so sieht niemand einen halben Stand. Nur /healthz antwortet sofort, mit 503 und
// `status: 'starting'`: Ein zweiter Start erkennt daran Mietfuchs (`app: 'mietfuchs'`), auch wenn
// der erste gerade einen langen Umstieg rechnet, und ein Container gilt so lange als nicht bereit.
let startupDone = false
// Wann dieser Start seinen Port gebunden hat, für den Vergleich zweier gleichzeitiger Starts (instanceGuard.ts)
let boundAt = 0
let finishStartup: () => void = () => {}
const startup = new Promise<void>((resolve) => { finishStartup = resolve })

// Im Programmfenster (#517) läuft der Server als utilityProcess von Electron. Dessen Standardeingabe ist immer leer und
// endet sofort, an ihr hängt deshalb nichts mehr. Ist das Fenster weg, auch nach einem Absturz oder beim Abmelden
// unter Windows, beendet Electron den utilityProcess mit dem Hauptprozess; es bleibt keine Waise, die Port und
// Datenbank hält (geprüft in scripts/desktop-check.mjs, Schritt 5). Beendet das Fenster den Server, bevor es seine
// Adresse kennt (Fenster während des Starts geschlossen), schickt es „quit“; shutDown wartet dann den Start ab. Erst
// hier, nach `startup`.
if (IN_WINDOW && PARENT_PORT) {
  PARENT_PORT.on('message', (event) => {
    if (event.data === 'quit') shutDown()
  })
}

// HTTPS auf demselben Port (#528, Schritt 2): Ein vorhandenes Zertifikat wird vor dem Binden nur gelesen (tls.ts); ein
// neues entsteht erst nach dem Binden, weiter unten, denn ein zweiter Start auf belegtem Port rührt den Datenordner
// nicht an (#244).
let TLS_PAIR = readCertificate(DATA_DIR)
ACCESS.useTls(TLS_PAIR)

// Der äußere Server nimmt beide Protokolle auf einem Port an (dualPort.ts); listen, close und address gehen an ihn
const dual = createDualServer((req, res) => {
  if (startupDone) return app(req, res)
  if ((req.url ?? '').split('?')[0] === '/healthz') {
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'retry-after': '1', 'cache-control': 'no-store' })
    // Von außen nur Name und Zustand (#528): Der Zustand des Zugangs steht erst nach dem Start fest
    if (!fromThisComputerAt(req.socket.remoteAddress, req.headers)) return void res.end(JSON.stringify({ app: 'mietfuchs', status: 'starting' }))
    // Datenordner, Prozess und Zeitpunkt des Bindens: Daran erkennt ein zweiter Start auf einem anderen Port, ob er
    // demselben Ordner weichen muss (instanceGuard.ts, Durchsicht M2)
    res.end(JSON.stringify({ app: 'mietfuchs', status: 'starting', version: APP_VERSION, dataDir: DATA_DIR, pid: process.pid, boundAt, ...(MOVED_AWAY ? { moved: true } : {}) }))
    return
  }
  void startup.then(() => app(req, res))
}, TLS_PAIR)
const { server } = dual

// Antwortet auf dem Port bereits Mietfuchs? /healthz nennt sich mit Namen (health.ts), auch
// während des Startens (oben). Dann ist ein zweiter Start kein Fehler, sondern ein zweiter Klick
// im Startmenü (#45).
//
// **Schweigt der Port, wird nachgefragt** (Durchsicht zu #244). Rechnet der erste Start gerade
// einen Abschnitt, der die Ereignisschleife blockiert (die Regression des Umstiegs über viele
// Jahre, ein großer Migrationsschritt), antwortet auch sein /healthz erst danach. Nach dem ersten
// Zeitlimit „anderes Programm“ zu melden wäre dann falsch. Nur eine **ausbleibende** Antwort führt
// zur nächsten Frage; eine Antwort, die nicht Mietfuchs ist, entscheidet sofort.
const PROBE_ATTEMPT_MS = 2000
const PROBE_TOTAL_MS = 30000

// Ergibt die Antwort des laufenden Mietfuchs, sonst null. Seine Wahl des Browsers (#735) nimmt der zweite Start mit.
async function mietfuchsAlreadyOn(url: string): Promise<{ openWith: BrowserId | null } | null> {
  const deadline = Date.now() + PROBE_TOTAL_MS
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(PROBE_ATTEMPT_MS) })
      const report: unknown = await res.json()
      return isObject(report) && report.app === 'mietfuchs' ? { openWith: asBrowserId(report.openWith) } : null
    } catch (err) {
      const silent = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
      if (!silent || Date.now() + PROBE_ATTEMPT_MS > deadline) return null
      if (attempt === 1) console.log(`Auf ${url} antwortet noch nichts. Mietfuchs fragt bis zu ${PROBE_TOTAL_MS / 1000} Sekunden lang erneut nach.`)
    }
  }
}

// Ohne Konsolenfenster (Startmenü unter Linux) läuft eine Fehlermeldung ins Leere. Dann
// wenigstens eine Meldung des Systems, sofern es notify-send gibt.
function notifyDesktop(message: string): void {
  if (IN_BUNDLE) return // nur für die Programmdatei unter Linux, siehe openBrowser
  if (!STANDALONE || process.platform !== 'linux' || ciSet(process.env)) return
  try {
    const child = spawnDetached('notify-send', ['--app-name=Mietfuchs', 'Mietfuchs', message], { detached: true, stdio: 'ignore' })
    child.on('error', () => {}) // ohne notify-send bleibt es bei der Ausgabe auf der Konsole
    child.unref()
  } catch {
    /* egal, die Meldung steht auf der Konsole */
  }
}

// Der Start endet hier, ohne dass die Datenbank berührt wurde. Fehler von node:net tragen
// `code`, das Error selbst nicht.
async function refuseStart(err: NodeJS.ErrnoException): Promise<never> {
  if (err.code === 'EADDRINUSE') {
    const running = `http://127.0.0.1:${PORT}`
    // Ein zweiter Klick im Startmenü ist kein Fehler: Läuft dort schon Mietfuchs, gehört die
    // Oberfläche nach vorn (#45).
    const other = STANDALONE ? await mietfuchsAlreadyOn(running) : null
    if (other) {
      console.log(`Mietfuchs läuft bereits auf ${running}. Die Oberfläche wird geöffnet.`)
      if (!ciSet(process.env) && !IN_WINDOW) openBrowser(running, other.openWith)
      process.exit(0)
    }
    const message = `Port ${PORT} ist bereits belegt. Dort antwortet ein anderes Programm. Mit NKA_PORT lässt sich ein anderer Port setzen.`
    console.error(message)
    notifyDesktop(message)
  } else {
    console.error(err)
    notifyDesktop(`Start fehlgeschlagen: ${err.message}`)
  }
  // Fenster kurz offen lassen, damit man die Meldung liest
  if (STANDALONE && !IN_WINDOW) await new Promise((resolve) => setTimeout(resolve, 10000))
  process.exit(1)
}

const listenProblem = await new Promise<NodeJS.ErrnoException | null>((resolve) => {
  server.once('error', resolve)
  server.listen(PORT, HOST, () => {
    boundAt = performance.timeOrigin + performance.now()
    server.off('error', resolve)
    resolve(null)
  })
})
if (listenProblem) await refuseStart(listenProblem)
// Ein späterer Fehler des Servers endet wie bisher.
server.on('error', (err: NodeJS.ErrnoException) => void refuseStart(err))

// ---------- Zwei Mietfuchs auf demselben Datenordner (#517, Durchsicht M2) ----------
//
// Der Port sperrt nur gegen einen zweiten Start auf demselben Port. Das Fenster (17517) und die Programmdatei oder der
// Store bis 0.14 (3001) können denselben Ordner nehmen; die Gründe und die Regeln stehen in instanceGuard.ts. Gefragt wird
// nach dem Binden (sonst ließen sich zwei gleichzeitige Starts nicht ordnen) und vor dem Öffnen der Datenbank.
//
// **Nur bei der Programmdatei, aus einem Paket, im Fenster und im Store** (STANDALONE): Dort startet ein Mensch per
// Klick, und zwei Fassungen auf einem Rechner sind der Fall, um den es geht. Im Container sieht die Frage über 127.0.0.1
// nur den eigenen Container, ein zweiter Container auf demselben Volume bliebe ohnehin unerkannt; im npm-Betrieb
// (Entwicklung, eigener Dienst) startet eine Dienstverwaltung genau einen Server. Beide nennen ihren Ordner aber in
// /healthz, so erkennt ein Fenster beim Entwickeln einen npm-Server auf server/data. Ein umgezogener Ordner liest nur und
// wird nicht gefragt (instanceGuard.ts zählt ihn auch bei anderen nicht).
//
// Testgriff NKA_TEST_TWIN_PORTS: die Standardports als JSON-Liste, damit kein Test ein Mietfuchs des Entwicklers fragt.
function twinPorts(): readonly number[] {
  const given = process.env.NKA_TEST_TWIN_PORTS
  if (!given) return DEFAULT_PORTS
  try {
    const parsed: unknown = JSON.parse(given)
    return Array.isArray(parsed) ? parsed.filter((p): p is number => Number.isInteger(p)) : DEFAULT_PORTS
  } catch {
    return DEFAULT_PORTS
  }
}
if (STANDALONE && !MOVED_AWAY) {
  const address = server.address()
  const self: Self = { dataDir: DATA_DIR, port: typeof address === 'object' && address ? address.port : PORT, pid: process.pid, boundAt }
  let twin = null
  const gaveUp: number[] = []
  try {
    twin = await findTwin(self, {
      platform: process.platform,
      ports: twinPorts(),
      // Vermutlich steckt dort ein anderes Mietfuchs in seinem Start (#694); ohne Zeile sähe dieser Start bis zu
      // 30 Sekunden nach nichts aus. Aus dem Startmenü unter Linux gibt es keine Konsole, deshalb auch als Mitteilung
      onSilent: (port) => {
        const message = `Die Lauf-Datei im Datenordner nennt Port ${port}; dort antwortet noch nichts. Mietfuchs wartet bis zu ${SILENT_WAIT_MS / 1000} Sekunden auf eine Antwort.`
        console.log(message)
        if (!IN_WINDOW) notifyDesktop(message)
      },
      onGaveUp: (port) => gaveUp.push(port),
    })
    // Erst hier, denn ein anderer Port könnte den Zwilling noch ergeben haben
    if (!twin) for (const port of gaveUp) console.log(`Auf Port ${port} antwortet weiterhin nichts. Mietfuchs startet selbst.`)
  } catch (err) {
    // Nie den Start eines einzelnen Mietfuchs verhindern: Ein Fehler der Frage zählt als frei
    console.error(`Ob schon ein Mietfuchs auf diesem Datenordner läuft, ließ sich nicht prüfen: ${messageOf(err)}`)
  }
  if (twin) {
    const message = twinMessage(twin, DATA_DIR)
    if (IN_WINDOW) {
      // Das Fenster zeigt die Meldung (desktop/src/server.js, `twinIn`); die Datenbank ist nicht angefasst
      console.error(message)
      process.exit(1)
    }
    // Die Programmdatei öffnet die laufende Oberfläche, wie beim belegten Port (#45)
    console.log(`${message} Die Oberfläche wird geöffnet.`)
    notifyDesktop(message)
    if (!ciSet(process.env)) openBrowser(twin.url, twin.openWith)
    process.exit(0)
  }
  if (writeRunFile(DATA_DIR, { version: 1, port: self.port, pid: process.pid, startedAt: new Date().toISOString(), appVersion: APP_VERSION })) {
    process.on('exit', () => {
      removeRunFile(DATA_DIR, process.pid)
      // Synchron, damit die Zeile auch beim Ende noch im Protokoll des Fensters ankommt (#549)
      try {
        fs.writeSync(1, `Lauf-Datei entfernt: ${!fs.existsSync(path.join(DATA_DIR, RUN_FILE))}\n`)
      } catch { /* nur Auskunft */ }
    })
    // Ohne Handler beendete ein Signal den Prozess, ohne dass `exit` liefe
    // Geordnet über shutDown wie /api/quit (Durchsicht vor dem PR, K4): Schlange leerlaufen, laufendes Wiederherstellen
    // abwarten, dann `exit`
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
      if (process.listenerCount(signal) === 0) process.once(signal, shutDown)
    }
  }
}

// Reste eines Wiederherstellens, das ein Absturz unterbrochen hat. Erst hier, nach dem Binden:
// Läuft schon ein Mietfuchs auf diesem Port, ist dieser Start oben ausgestiegen und räumt nichts
// weg, was jener gerade auspackt.
// Ein umgezogener Ordner (#517) wird nur gelesen: kein Aufräumen, kein Umstieg, keine Sicherung, kein Ort vermerkt.
// Zuerst ein unterbrochenes Einspielen zu Ende führen (#1533, restoreExchange.ts): Der Umzug darunter, der Zugang und das
// Öffnen fragen alle, ob es eine Datenbank gibt.
const resumed = MOVED_AWAY ? { finish: null, blocked: null } : await resumeRestore(DATA_DIR)
// Ein Umzug, der beim Umschalten endete (Durchsicht Daten K3), vor dem Aufräumen: Ob umgeschaltet wurde, zeigt die
// geprüfte Kopie, die das Aufräumen wegnähme. Umgeschaltet: Entscheidung jetzt, den Vermerk holt der Block weiter unten
// nach. Nicht umgeschaltet: Es gilt, was vorher galt.
if ((RUNTIME === 'desktop' || RUNTIME === 'store') && !MOVED_AWAY) {
  const pending = readPending(DATA_DIR)
  // Eine unlesbare Datei bliebe sonst für immer liegen (Durchsicht vor dem PR, K7); entschieden wird dann nichts
  if (!pending) clearPending(DATA_DIR)
  if (pending) {
    try {
      if (switchedOver(DATA_DIR, pending)) {
        writeDecision(DATA_DIR, { version: 1, decision: 'moved', at: pending.at, from: pending.from, ...(pending.source ? { source: pending.source } : {}) })
        console.log(`Der Umzug aus ${pending.from} wurde beim letzten Mal beim Umschalten unterbrochen; er ist jetzt vermerkt.`)
      }
      clearPending(DATA_DIR)
    } catch (err) {
      console.error(`Der unterbrochene Umzug ließ sich nicht vermerken: ${messageOf(err)}`)
    }
  }
}
if (!MOVED_AWAY) {
  cleanRestoreLeftovers(DATA_DIR)
  // Endete ein Einspielen sicher vor dem Austausch (#1562), gilt der bisherige Bestand weiter, und das sagt der Start.
  if (await takeUnfinishedPreparation(DATA_DIR) && resumed.finish === null && resumed.blocked === null) {
    const message = 'Das Einspielen eines Backups, einer Sicherung oder Ihrer bisherigen Daten wurde beim letzten Mal unterbrochen, ' +
      'bevor Mietfuchs den Bestand ausgetauscht hatte. Es hat nicht stattgefunden: Es gilt weiter der bisherige Bestand, verloren ' +
      'ist nichts. Bitte spielen Sie es noch einmal ein, wenn Sie es weiterhin wollen.'
    console.log(message)
    if (!IN_WINDOW) notifyDesktop(message)
  }
}
// Liegengebliebene Ausweichordner eines abgebrochenen Backups im Ordner für Zwischendateien (restoreFiles.ts)
cleanBackupTempDirs(os.tmpdir())

// HTTPS (#528, Schritt 2): Fehlt das Zertifikat, entsteht es jetzt, nach dem Binden und vor dem Öffnen der Datenbank. Ein
// Problem dabei verhindert nie den Start, Mietfuchs antwortet dann nur über HTTP und sagt es einmal. Ein umgezogener
// Ordner wird nur gelesen (#517): Dort gibt es HTTPS nur mit einem Zertifikat von vorher.
if (!TLS_PAIR && !MOVED_AWAY) {
  const created = await ensureCertificate(DATA_DIR)
  if ('problem' in created) console.error(`HTTPS ist nicht verfügbar: ${created.problem} Mietfuchs antwortet nur über HTTP.`)
  else {
    TLS_PAIR = created
    dual.useCertificate(created)
    ACCESS.useTls(created)
  }
}

// Testgriff: hält den Start nach dem Binden und vor dem Öffnen der Datenbank fest, damit ein
// Test das Rennen zweier gleichzeitiger Starts nachstellen kann. Ein Nutzer setzt ihn nie.
const startDelayMs = Number(process.env.NKA_TEST_START_DELAY_MS || 0)
if (startDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, startDelayMs))

// Der Zugang (#528), bevor die Datenbank geöffnet wird: Danach läge in jedem Ordner ein Bestand (`hasStock`), und ein
// neuer Datenordner im Netz soll in der Einrichtung starten (Stufe A)
ACCESS.start({ hasStock: hasStock(DATA_DIR) || resumed.blocked !== null })
await ACCESS.applyEnvPassword()

// Ein umgezogener Ordner (#517) wird nur gelesen: Geöffnet wird eine Kopie außerhalb, sonst migrierte dieser Start die
// Datenbank im alten Ordner oder stiege aus einer alten db.json um. Was die Kopie zeigt, ist der Stand beim Umzug, denn
// geändert wird hier ohnehin nichts (423).
const OPEN_DIR = MOVED_AWAY ? movedView(DATA_DIR) : DATA_DIR
// #1084: Aus frisch gelesenen Abschlüssen in Pausen vorab ziehen, was Steuer und offene Posten aus ihnen brauchen.
onFreshClosed(warmExtracts)
try {
  if (resumed.blocked !== null) throw new Error(resumed.blocked)
  database = await openDatabase({ dataDir: OPEN_DIR, fromStore: RELOCATION_FROM_STORE, keepUpdateStart: true })
} catch (err) {
  openProblem = messageOf(err)
  restoreUnfinished = resumed.blocked !== null
  if (err instanceof UnfinishedUpdateError) {
    // Umgezogen wird nur eine Kopie geöffnet: Im Ordner ist wirklich nichts verändert, und dort liegt auch keine Sicherung
    if (MOVED_AWAY) openProblem = `Die Daten lassen sich hier nicht mehr anzeigen. Technischer Befund: ${err.technical}`
    else unfinishedUpdate = err
  }
}
// Die Sicherung, die dieser Start vor dem Nachholen angelegt hat, festgehalten **vor** dem
// Umstieg: Öffnet der die Datenbank neu, ist sie an der neuen Verbindung nicht mehr vermerkt.
const backupBeforeChangeover = freshBackupOf(database)

// Der Umstieg der vorhandenen Daten, beim ersten Start der neuen Version (siehe
// db/changeover.ts). Er läuft hier und nicht auf Zuruf, weil niemand einen Befehl eingeben soll,
// um an seine eigenen Daten zu kommen, und er läuft, **bevor** der Server Anfragen beantwortet:
// Der Port ist zwar schon gebunden (#244), aber jede Anfrage außer /healthz wartet, bis der
// Start fertig ist. So kann ihm auch niemand dazwischenschreiben.
//
// Scheitert er, geht der Start trotzdem weiter, die Datenrouten bleiben aber gesperrt: Die Daten
// stehen dann noch in der db.json, und eine leere Datenbank auszugeben wäre schlimmer als eine
// Meldung (siehe health.ts). Beim nächsten Start wird es erneut versucht.
//
// **Veränderlich, weil das Wiederherstellen eines Backups den Stand ändert** (siehe
// `restoreDatabase`). Bliebe hier der Stand vom Start stehen, sperrte ein einmal gescheiterter
// Umstieg die Datenrouten auch dann noch, wenn der Nutzer das Problem gerade mit genau dem
// Mittel behoben hat, das ihm dafür angeboten wird.
let changeover: ChangeoverResult = database
  ? await runChangeover({ dataDir: OPEN_DIR, opened: database, reopen: () => openDatabase({ dataDir: OPEN_DIR }) })
  : changeoverWithoutDatabase(OPEN_DIR, openProblem ?? 'unbekannter Grund', unfinishedUpdate !== null || restoreUnfinished)
database = changeover.database
if (!database) openProblem = openProblem ?? 'nach dem Umstieg nicht wieder geöffnet'
if (changeover.state === 'done' && !resumed.finish) await markBarrier('changeover')
// Was nach einem unterbrochenen Einspielen noch fehlt; ohne Datenbank bleibt der Vermerk für den nächsten Start
if (resumed.finish && changeover.state !== 'failed') for (const line of await finishRestore(resumed.finish)) console.log(line)
// Gesperrte Dokumente aus einem Einspielen, dessen Stand sich damals nicht öffnen ließ (Gegenprüfung S-A, retention.ts).
if (database && !MOVED_AWAY) {
  try {
    const pending = readLockedPending(DATA_DIR)
    for (const line of await keepLockedAfter(pending)) console.log(line)
  } catch (err) {
    console.error(`Gesperrte Dokumente aus dem letzten Einspielen ließen sich nicht lesen: ${messageOf(err)}`)
  }
}
// Erst jetzt, denn ob die Sicherung ein Rückweg ist, hängt am Ausgang des Umstiegs.
const backupOfThisStart = noteAfterChangeover(changeover.state, backupBeforeChangeover)?.file ?? null
// Und erst danach ist das Update zu Ende (#1523): Endet Mietfuchs vorher, kennt der nächste Start die Sicherung noch.
if (database && !MOVED_AWAY) {
  try {
    clearUpdateStart(DATA_DIR)
  } catch (err) {
    console.error(`Der Vermerk über das Update ließ sich nicht entfernen: ${messageOf(err)}`)
  }
}

// Wo die Daten liegen, für den späteren Umzug ins Programm mit eigenem Fenster (#517); nur wenn dort ein Bestand liegt,
// auch einer, der sich nicht öffnen ließ (siehe hasStock). Nie in Tests (siehe shouldRecord).
if (!MOVED_AWAY && hasStock(DATA_DIR) && shouldRecord({ packaged: !!globalThis.Bun, runtime: RUNTIME, platform: process.platform, env: process.env })) {
  const file = locationsFile({ platform: process.platform, env: process.env, home: () => { try { return os.homedir() } catch { return '' } } })
  if (file) recordDataLocation(file, { dataDir: DATA_DIR, exe: process.execPath, appVersion: APP_VERSION, lastSeen: new Date().toISOString() })
}

// Vermerk nachholen (#517, Durchsicht D1): Steht im Datenordner ein Umzug, dessen alter Ordner noch keinen Vermerk hat
// (das Fenster endete zwischen Umschalten und Vermerk), wird er jetzt geschrieben.
if ((RUNTIME === 'desktop' || RUNTIME === 'store') && !MOVED_AWAY) {
  const decided = readDecision(DATA_DIR)
  if (decided?.decision === 'moved' && decided.from && hasStock(decided.from) && !readMovedMarker(decided.from)) {
    try {
      writeMovedMarker(decided.from, { version: 1, movedTo: DATA_DIR, at: decided.at, appVersion: APP_VERSION })
    } catch (err) {
      console.error(`Der Vermerk im alten Ordner ließ sich nicht nachholen: ${messageOf(err)}`)
    }
  }
}
// Die Einstellungen in den Arbeitsspeicher holen, siehe die Begründung am Zwischenspeicher.
// **Nach** dem Umstieg: Vorher stünde dort die leere Zeile einer frischen Datenbank, und der
// Nutzer sähe seinen Hausnamen erst nach einem Neustart wieder. Scheitert es, arbeitet
// Mietfuchs mit den Vorgabewerten weiter; die Datenrouten melden sich ohnehin mit 503, und die
// Meldung darüber steht im Zustandsbericht.
try {
  await refreshSettings()
  bindOldKeys(aiAddresses())
} catch (err) {
  console.error(`Die Einstellungen ließen sich nicht lesen: ${messageOf(err)}`)
}

// Für /healthz: Der Bericht nennt den Stand, damit der Smoke-Test ihn von außen sieht (er läuft
// auf jeder Programmdatei und in den Containern von 22 Distributionen; ob das eingebaute SQLite
// überall trägt, zeigt sich erst dort) und damit die Oberfläche dem Nutzer einmal sagen kann,
// was mit seinen Daten geschehen ist. Beim Start aus einem Linux-Paket gibt es keine Konsole,
// auf der die Meldung sonst stünde.
// Wann die Sicherung entstand. Fehlt die Datei inzwischen, ist der Zeitpunkt unbekannt; der
// Hinweis bleibt trotzdem richtig, er lässt sich dann nur nicht von einem früheren unterscheiden.
function backupTime(file: string): string {
  try {
    return fs.statSync(file).mtime.toISOString()
  } catch {
    return ''
  }
}

function databaseState(): DatabaseState {
  const wie = { state: changeover.state, message: changeover.message, notes: changeover.notes, ...(changeover.pending ? { pending: true } : {}) }
  if (database) {
    return { open: true, file: database.file, migrations: database.migrations, detail: 'geöffnet', changeover: wie, migrated: migrationNotice }
  }
  return { open: false, file: databaseFile(DATA_DIR), migrations: 0, detail: openProblem ?? 'nicht geöffnet', ...(unfinishedUpdate ? { updateUnfinished: true as const } : {}), ...(restoreUnfinished ? { restoreUnfinished: true as const } : {}), changeover: wie, migrated: null }
}

// Vorversion beim Start, bevor wartende Anfragen bedient werden (eine Kopie der Datenbank dauert
// bei einem privaten Bestand Bruchteile einer Sekunde), danach einmal am Tag. **Vor der Startzeile
// und nicht danach**: Wer auf „läuft auf …“ wartet (Tests, Skripte), hält den Server danach für
// fertig. Kam die Vorversion erst nach der Zeile, las der Server noch die Datei, während ein Test
// schon von außen hineinschrieb, und der scheiterte unter Last mit „database is locked“.
// Belegordner, Briefpapier und Papierkorb gegen den Bestand abgleichen (M1, K1), vor dem Aufräumen des Papierkorbs.
if (!MOVED_AWAY) {
  if (database && databaseUnavailable(databaseState()) === null) {
    await ARCHIVE.recover().catch((err) => console.warn(`Belege aus Paperless-ngx nicht abgeglichen: ${messageOf(err)}`))
    for (const note of await reconcileAfterRestore()) console.log(note)
  }
  await checkPriorVersion()
  // Testgriff NKA_TEST_PRIOR_INTERVAL_MS: ein kurzer Takt für den Test der Hintergrundarbeit
  setInterval(() => void checkPriorVersion(true), Number(process.env.NKA_TEST_PRIOR_INTERVAL_MS) || PRIOR_CHECK_INTERVAL_MS).unref()
  // Paperless-ngx (#1246): kurz nach dem Start, denn viele lassen Mietfuchs nur eine halbe Stunde laufen, dann stündlich.
  // Testgriff NKA_TEST_ARCHIVE_INTERVAL_MS: beides in diesem Takt
  const archiveEvery = Number(process.env.NKA_TEST_ARCHIVE_INTERVAL_MS) || null
  setTimeout(() => ARCHIVE.tick(), archiveEvery ?? 20_000).unref()
  setInterval(() => ARCHIVE.tick(), archiveEvery ?? 3_600_000).unref()
}

// Jetzt erst gilt der Start als gelungen: Meldung, Browser und die Anfragen, die gewartet haben.
{
  // Bewusst 127.0.0.1 statt localhost: Unter Windows löst "localhost" zuerst auf IPv6
  // (::1) auf. Der Server lauscht auf IPv4 (0.0.0.0), und auf ::1 kann ein anderer
  // Dienst sitzen (z. B. WSLs wslrelay), der dann 404 liefert. 127.0.0.1 erzwingt IPv4.
  // Der Port kommt vom Server selbst: Mit NKA_PORT=0 vergibt das System einen freien, und die
  // Tests lesen ihn aus dieser Meldung. `address()` liefert einen String nur bei einem
  // Unix-Socket und null vor dem Lauschen; beides kann hier nicht sein.
  const address = server.address()
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : PORT}`
  console.log(`Mietfuchs-Server läuft auf ${url}`)
  if (TEST_TODAY.value !== null) console.log(`Testgriff NKA_TEST_TODAY aktiv: Der Server rechnet mit dem ${TEST_TODAY.value} als heute.`)
  if (process.env.NKA_TEST_IDS === 'seq') console.log('Testgriff NKA_TEST_IDS aktiv: Kennungen werden fortlaufend ab 1 vergeben, nur für einen leeren Datenordner.')
  // Wo die Daten liegen, hängt an der Betriebsart (siehe chooseDataDir in store.ts): neben der
  // Programmdatei oder, aus einem Paket installiert, im Benutzerordner. Wer den Ordner sichern
  // oder umziehen will, soll ihn nicht suchen müssen.
  console.log(`Daten: ${DATA_DIR}`)
  if (MOVED_AWAY) console.log(`Hinweis: ${movedAwayMessage(MOVED_AWAY)}`)
  // Anmeldung (#528): Einrichtungscode bzw. Hinweis, im Netz ohne Passwort erreichbar
  for (const line of ACCESS.startLines()) console.log(line)
  // Die Datenbank in derselben Aufzählung: Wer seinen Bestand sichern oder umziehen will, soll
  // auch diese Datei nicht suchen müssen.
  if (database) console.log(`Datenbank: ${database.file}`)
  // Auf die Fehlerausgabe, nicht in die gewöhnliche: Der Start gelingt, aber etwas ist nicht in
  // Ordnung, und wer Ausgaben einsammelt, soll genau das auseinanderhalten können.
  // Der zweite Satz nur, wenn es die db.json gibt (bis 0.7 der ganze Bestand): Ohne sie startet Mietfuchs ohne Daten,
  // und „arbeitet weiter mit db.json“ schickte den Vermieter zu einer Datei, die es nicht gibt.
  else {
    const jsonFile = path.join(DATA_DIR, 'db.json')
    const then = unfinishedUpdate
      ? `Mietfuchs startet ohne Daten und zeigt in der Oberfläche, was zu tun ist.${unfinishedUpdate.backup ? ` Die Sicherung von vor dem Update: ${path.join(DATA_DIR, unfinishedUpdate.backup)}` : ` Ihr Datenordner: ${DATA_DIR}`}`
      : fs.existsSync(jsonFile) && !restoreUnfinished
      ? `Mietfuchs arbeitet weiter mit ${jsonFile}; es geht nichts verloren.`
      : `Mietfuchs startet ohne Daten und zeigt in der Oberfläche, was zu tun ist. An den Dateien in ${DATA_DIR} wurde nichts geändert.`
    console.error(`Datenbank: nicht geöffnet. ${openProblem ?? ''}\n${then}`)
  }
  for (const warning of database?.warnings ?? []) console.error(`Hinweis: ${warning}`)
  // Die Sicherung vor dem Update (#154) auch hier, mit vollem Pfad (#180): Im Container oder im
  // npm-Betrieb liest das Protokoll, wer die Oberfläche vielleicht nie öffnet. Nur beim Start,
  // der sie angelegt hat; danach steht sie nur noch in /healthz.
  if (backupOfThisStart) console.log(`Vor dem Update wurde eine Sicherung Ihrer Daten angelegt: ${backupOfThisStart}`)
  // Der Umstieg der Daten (#55). Gelungen ist er einen Satz wert, gescheitert eine Erklärung auf
  // der Fehlerausgabe. Ohne Konsolenfenster (Linux-Paket) steht beides in der Oberfläche, die es
  // aus /healthz liest.
  if (changeover.state === 'done') {
    console.log(changeover.message)
    for (const note of changeover.notes) console.log(note)
    if (changeover.protocol) console.log(`Protokoll des Umstiegs: ${changeover.protocol}`)
  } else if (changeover.state === 'failed') {
    console.error(changeover.message)
  } else if (changeover.state === 'stale') {
    console.log(`Hinweis: ${changeover.message}`)
  }
  if (STANDALONE && !IN_WINDOW) {
    // Aus einem Linux-Paket startet Mietfuchs ohne Konsolenfenster (Terminal=false), beendet
    // wird dann über die Oberfläche. Beim Doppelklick auf die Programmdatei gibt es das Fenster
    // weiterhin, und dort ist sein Schließen der gewohnte Weg.
    console.log(RUNTIME === 'package' || RUNTIME === 'store'
      ? 'Zum Beenden in der Seitenleiste auf „Mietfuchs beenden“ klicken.'
      : 'Fenster offen lassen, solange Mietfuchs läuft. Zum Beenden dieses Fenster schließen.')
    // In der CI (GitHub setzt CI=true) prüft ein Skript die Programmdatei; ein Browserfenster
    // auf dem Runner nützt dort niemandem.
    if (!ciSet(process.env)) openBrowser(ACCESS.browserUrl(url), storedSettings.openWith ?? null)
  }
}
startupDone = true
finishStartup()
