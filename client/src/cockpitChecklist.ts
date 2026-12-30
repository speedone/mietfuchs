// Die Bereitschafts-Checkliste des Cockpits als reine Funktion über die Daten eines Objekts (#700): Das Cockpit des
// gewählten Objekts und die Übersicht „Alle Objekte“ lesen dieselben Zeilen, eine zweite Regel daneben gibt es nicht.
// Ohne DOM, ohne Uhr und ohne Abruf; „heute“ kommt herein. Die einzelnen Prüfungen stehen in cockpitChecks.ts,
// meterCheck.ts, receipts.ts, landlord.ts und unitForm.ts.
import { daysBetween } from '../../shared/today.ts'
import type { CostItem, HeatingPlant, HeatingSettlementInfo, Meter, PeriodKey, PrepaymentStepPlan, Property, Settings, Settlement, SettlementClaims, Tenancy, Unit, UpcomingDeadlines } from './types'
import type { NavTarget } from './nav'
import type { JumpTarget } from './focus'
import type { PeriodView } from './periodForm'
import { mismatchReason } from './costComparison'
import { heatingMismatchText, type HeatingMismatch } from '../../shared/heatingPeriod.ts'
import { cockpitHeatingRows } from './heatingSettlementView'
import { heatingMismatches, heatingRowTarget, itemsOfSettlement } from './costPeriods'
import { sentAtRefusal } from './sentAtStep'
import { allCommercial, groupsText, namesOf, settlementDispatch } from './dispatchView'
import { lateTenants } from './settlementHistory'
import { COMMERCIAL_SETTLEMENT_RULE } from './upcomingView'
import { tenantSentAt } from '../../shared/sentAt.ts'
import { isNotAllocable, usageOf } from './types'
import { afterCloseChecks, openClaimsOf, participatingUnits, itemsDetail, landlordCheck, LANDLORD_CHECK, noCostsDetail, meterTypesInUse, tenanciesDetail, usesUnitBasis, countsByUnits, missingSincePrevious, condoWithoutHousingMoney, selfWithoutPersonsId, selfUnitsWithoutPersons, selfPersonsCheck, nextStep, nothingToSettle, SENT_CHECK, vatOptionUnconfirmed, VAT_UNCONFIRMED_CHECK } from './cockpitChecks'
import { staffelConvertCheck, STAFFEL_CONVERT_CHECK } from './vatConvert'
import { coverageCheck, partsBySource } from './receipts'
import { fmtDate } from './api'
import { andList } from '../../shared/wording.ts'
import { hkvCutNotByConsumption } from '../../shared/law/heizkostenv.ts'
import { LAW_AS_OF, valueAt } from '../../shared/law/register.ts'
import { INFORMATIONAL } from '../../shared/notices.ts'
import { inheritedForOther } from '../../shared/landlord.ts'
import { calibrationDetail, heatingWithoutConsumption, incompleteDetail, lateSwapDetail, lateSwapMeters, overdueMeters, reportedMeters, selfHeatingReadings, slackDetail, type MeterConsumption } from './meterCheck'
import { attentionDetail, attentionLevel, attentionLines, noticesOf } from './notices'
import { missingAreaCheck, zeroAreaUnits } from './unitForm'
import { addressCheckDetail, addressFindings, effectiveLandlord } from './landlord'
import { CHECKS_TARGET, DISPATCH_TARGET, OBJECTIONS_TARGET, HINTS_TARGET, SENT_AT_TARGET, SUPPLEMENT_TARGET, TENANCIES_TARGET, senderFix, soleSubject, unitsTarget } from './jumpTargets'
import { quotedCategories } from '../../shared/supplement.ts'
import { daysText } from './monthText'

// Versendet ist nicht zugegangen: Ob die Frist gewahrt ist, kann Mietfuchs nicht sagen (BGH VIII ZR 107/08).
const ARRIVAL_COUNTS = 'für die Frist nach § 556 BGB zählt der Zugang.'

// Verbrauchsangaben des Servers (gleiche Form wie auf der Zähler-Seite)
export type Consumption = MeterConsumption & { consumption: number }

export type Level = 'gruen' | 'gelb' | 'rot' | 'leer'

// Eine Zeile der Bereitschafts-Checkliste. `leer` = für dieses Haus nicht nötig (zählt nicht zum
// Fortschritt). `tab` verlinkt zur Seite, `focus` zur Stelle darauf, an der man das Offene erledigt (#554).
export type Check = {
  title: string
  detail: string
  // Sichtprüfung S12/E54: mehrere Einträge als Liste statt als ein Absatz
  lines?: string[]
  level: Level
  tab?: NavTarget
  focus?: JumpTarget
  cta?: string
  // Erst in diesen Zeitraum wechseln, dann springen (E45: die Heizkostenabrechnung gehört in den Zeitraum, in dem ihre
  // Heizperiode endet). Eine Angabe an der Zeile, keine Funktion, damit die Übersicht dieselben Zeilen lesen kann.
  period?: PeriodKey
  // Eine Hilfe, kein offener Punkt (#409): gelb gezeigt, aber nicht im Fortschritt, in der Unterzeile und
  // im nächsten Schritt, weil der Vermieter sie nicht erledigen kann, wenn sie zu Recht besteht.
  hint?: true
  // Der offene Punkt ändert eine Zahl der Abrechnung (#755); der „Nächste Schritt“ nennt ihn vor den übrigen gelben.
  changesNumbers?: true
  // #762: ein Schritt, den der Abschluss nach sich zieht (Versand, Übernahme, Zahlungen); `nextStep` nennt ihn vor den übrigen gelben.
  followUp?: true
}

// Welche Hinweise eine eigene Zeile des Cockpits schon sagen kann, und woran sie hängen.
const SAID_ELSEWHERE: Partial<Record<string, string>> = {
  'vat.staffel-convert': 'tenancy', 'meter.replaced-late': 'meter', 'meter.replaced-assumed': 'meter', 'meter.unit-not-read': 'meter', 'meter.former': 'meter', 'meter.negative': 'meter', 'meter.unit-partial': 'unit',
}

// Die Hinweise der Berechnung ohne `vat.staffel-convert` der Mietverhältnisse in `covered` (K3) und ohne die Fragen zu
// Zählern und Wohnungen darin, die schon eine Zeile nennt („Zählerstände“, „Ausgetauschter Zähler“; #1496, #1510). Ausgeblendet wird nach
// Mietverhältnis, Zähler oder Wohnung, nie nach Text (Geldprüfung S1-6a, K3): Ein beendetes und ein laufendes mit gleichem Namen und Betrag haben
// denselben Text. Aus `warnings` fällt deshalb je ausgeblendetem Hinweis genau ein Eintrag mit seinem Text.
function withoutCovered(settlement: Pick<Settlement, 'notices' | 'warnings'>, covered: ReadonlySet<string>): Pick<Settlement, 'notices' | 'warnings'> {
  const notices = settlement.notices
  if (!notices || covered.size === 0) return settlement
  const hidden = notices.filter((n) => n.subject !== undefined && SAID_ELSEWHERE[n.code] === n.subject.kind && covered.has(n.subject.id))
  if (hidden.length === 0) return settlement
  const drop = new Map<string, number>()
  for (const n of hidden) drop.set(n.text, (drop.get(n.text) ?? 0) + 1)
  const warnings = settlement.warnings.filter((t) => {
    const left = drop.get(t) ?? 0
    if (left === 0) return true
    drop.set(t, left - 1)
    return false
  })
  return { notices: notices.filter((n) => !hidden.includes(n)), warnings }
}

// Ab dieser Abweichung zum Vorjahr gilt eine Kostenart als auffällig (wie in der Übersicht).
const NOTABLE_CHANGE_PCT = 25

export type ChecklistInput = {
  // Ohne geladene Einstellungen entfällt nur die Zeile „Vermieter und Bankverbindung“
  settings: Settings | null
  property: Property | null
  // Der Zeitraum des Objekts, zu dem `settlement` und `consumption` gehören
  view: Pick<PeriodView, 'key' | 'label' | 'calendar' | 'period' | 'rules' | 'at'>
  settlement: Settlement
  units: Unit[]
  tenancies: Tenancy[]
  // Alle Kostenpositionen des Objekts (auch das Vorjahr, für den Vergleich)
  costItems: CostItem[]
  meters: Meter[]
  consumption: Consumption[]
  heatingList: HeatingSettlementInfo[]
  plants: HeatingPlant[]
  // Die Dateien im Belegordner (#170); `null`, wenn der Abruf scheiterte
  uploadFiles: Set<string> | null
  bookedFiles: Map<string, string[]>
  // #762: der Plan von „In die Staffel übernehmen“ (nur nach dem Versand mit Anschreiben geladen), `null` nicht geladen
  steps: PrepaymentStepPlan['items'] | null
  // #763: die offenen Posten der abgeschlossenen Abrechnungen (`GET /api/settlement-claims`), `null` bei einem Fehler
  claims: SettlementClaims | null
  // „Demnächst fällig“ (`GET /api/upcoming`): daraus die offenen Einwendungen dieses Zeitraums (#1016), `null` bei einem Fehler
  upcoming: UpcomingDeadlines | null
  // Der heutige Tag am Rechner des Nutzers (JJJJ-MM-TT)
  today: string
}

export const OBJECTIONS_CHECK = 'Einwendungen der Mieter'
export const SUPPLEMENT_CHECK = 'Nachberechnung'

// Die Plakette zur Abrechnungsfrist oben im Cockpit
export const deadlineBadge = (daysLeft: number): string =>
  daysLeft < 0 ? 'Frist abgelaufen' : daysLeft === 0 ? 'Frist endet heute' : daysLeft === 1 ? 'Frist in 1 Tag' : `Frist in ${daysLeft} Tagen`
// § 556 Abs. 3 BGB: Tage bis zur Frist, negativ nach ihrem Ablauf; ohne Frist 0. Die Frist kommt vom Server (#208).
export function daysUntil(deadline: string | null, today: string): number {
  return deadline === null ? 0 : daysBetween(today, deadline)
}

// Mit den Heizpositionen, deren Heizperiode in diesem Zeitraum endet, wie Kosten und Abrechnung.
export function yearItemsOf(input: Pick<ChecklistInput, 'costItems' | 'plants'> & { view: Pick<PeriodView, 'key' | 'rules'> }): CostItem[] {
  return itemsOfSettlement(input.costItems, input.view.key, input.view.rules, input.plants)
}

export function cockpitChecklist(input: ChecklistInput): Check[] {
  const { settings, property, view, settlement, units, tenancies, costItems, meters, consumption, heatingList, plants, uploadFiles, bookedFiles, steps, claims, upcoming, today } = input
  const { label, calendar, period, rules, at } = view
  const propertyId = property?.id
  const yearItems = yearItemsOf(input)
  // Die Teile je Rechnung über alle Zeiträume (#455), für die Belegabdeckung
  const sourceParts = partsBySource(costItems)
  const itemsSum = yearItems.reduce((a, c) => a + c.amountCents, 0)
  const invoiceFileCount = new Set(yearItems.filter((c) => c.invoiceFile).map((c) => c.invoiceFile)).size
  const participating = participatingUnits(units)
  const notable = notableChanges(yearItems, itemsOfSettlement(costItems, at.previous, rules, plants), at.mismatch === null, heatingMismatches(costItems, at.key, at.previous, rules, plants))
  const daysLeft = daysUntil(settlement.deadline ?? null, today)
  const left = daysLeft === 0 ? 'heute ist der letzte Tag' : `noch ${daysText(daysLeft)}`
  const list: Check[] = []

  // 0. Vermieter und Bankverbindung (#447, Logik in cockpitChecks.ts): eine Hilfe, die nie zum Fortschritt zählt. Nur
  // bis zum Abschluss, danach ist der Absender im Anschreiben eingefroren; ohne geladene Einstellungen keine Zeile.
  if (settings && !settlement.closed) {
    const own = property?.landlordName != null
    // Eine eigene Unterschrift in jedem Anschreiben nennt den Erklärenden (wie `senderMissing`)
    const ownSignature = settlement.statements.length > 0 && settlement.statements.every((st) => (settlement.letters?.[st.tenancyId]?.texts?.signature ?? '').trim() !== '')
    const check = landlordCheck(effectiveLandlord(property ?? null, settings), own, ownSignature, inheritedForOther(property ?? null, settings))
    const fix = senderFix(own)
    list.push({ title: LANDLORD_CHECK, ...check, ...(check.level === 'gelb' ? { tab: fix.tab, focus: fix.focus } : {}) })
  }

  // Umsatzsteuer (#316): Bestätigung der Nutzung für das laufende Jahr; ohne Option keine Zeile.
  const vatUnconfirmed = vatOptionUnconfirmed(tenancies, today)
  if (vatUnconfirmed) {
    const { tenancyIds: _ids, ...vatCheck } = vatUnconfirmed
    list.push({ title: VAT_UNCONFIRMED_CHECK, ...vatCheck, tab: 'stammdaten', focus: TENANCIES_TARGET })
  }
  // Umsatzsteuer (#316, S1-4.4, `vat.staffel-convert`): „kommt hinzu“, aber die Beträge stehen noch brutto in den Staffeln.
  const staffelConvert = staffelConvertCheck(tenancies, today)
  if (staffelConvert) {
    const { tenancyIds: _convertIds, ...convertCheck } = staffelConvert
    // Geldprüfung S1-6a, K3: ein offener Punkt, keine Hilfe (#409): Der Vermieter erledigt ihn mit dem Umstieg, und bis dahin
    // trägt er die Steuer aus dem vereinbarten Betrag. Offen ändert er eine Zahl der Abrechnung; nach dem Abschluss macht er
    // den Zeitraum nicht wieder unfertig (#762), dann nur eine Hilfe.
    list.push({ title: STAFFEL_CONVERT_CHECK, ...convertCheck, tab: 'stammdaten', focus: TENANCIES_TARGET, ...(settlement.closed ? { hint: true as const } : { changesNumbers: true as const }) })
  }

  // 1. Mietverhältnisse & Flächen
  // Auch die selbstgenutzte Wohnung braucht eine Fläche - ohne sie fällt ihr Eigenanteil
  // beim Flächenschlüssel stillschweigend weg.
  // 0 m² ohne Bewohner ist seit #135 eine Angabe (Garage, Stellplatz, Lager) und wird nur
  // genannt; 0 m² bei einer bewohnten Wohnung ist eine vergessene Fläche.
  const { zero: zeroArea, missing: noArea } = zeroAreaUnits(units, settlement.garageLikeUnitIds)
  // Mietverhältnisse ohne Abrechnung (Pauschale, Inklusivmiete, #93) zählen mit: Es gibt sie,
  // sie werden nur nicht abgerechnet.
  const ohneAbrechnung = settlement.notSettled ?? []
  const mietverhaeltnisse = settlement.statements.length + ohneAbrechnung.length
  if (mietverhaeltnisse === 0) {
    list.push({ title: 'Mietverhältnisse & Flächen', level: 'rot', tab: 'stammdaten', focus: TENANCIES_TARGET, cta: 'Stammdaten prüfen',
      detail: `Keine Mietverhältnisse im ${calendar ? 'Jahr' : 'Zeitraum'} ${label} - ohne sie lässt sich nichts verteilen.` })
  } else if (noArea.length > 0) {
    // Bei einer leeren Einheit eine Frage statt eines Befehls (Endprüfung rc.4, missingAreaCheck).
    list.push({ title: 'Mietverhältnisse & Flächen', level: 'gelb', tab: 'stammdaten', focus: unitsTarget(noArea.map((u) => u.id)), ...(settlement.closed ? { hint: true as const } : { changesNumbers: true as const }), ...missingAreaCheck(noArea, tenancies, period, yearItems) })
  } else {
    list.push({ title: 'Mietverhältnisse & Flächen', level: 'gruen',
      detail: tenanciesDetail(mietverhaeltnisse, ohneAbrechnung.length, participating.length, zeroArea.map((u) => u.name), zeroArea.filter((u) => countsByUnits(yearItems, u.id)).map((u) => u.name)) })
  }

  // 2. Belege & Kosten erfasst
  if (yearItems.length === 0) {
    list.push({ title: 'Kosten erfasst', level: 'rot', tab: 'eingang', cta: 'Belege erfassen',
      detail: noCostsDetail(label) })
  } else {
    list.push({ title: 'Kosten erfasst', level: 'gruen',
      detail: itemsDetail(yearItems.length, itemsSum, invoiceFileCount) })
  }

  // 2b. Belege vollständig (#170): höchstens gelb, ein fehlender Beleg ändert keine Zahl
  const belege = coverageCheck(yearItems, uploadFiles, bookedFiles, sourceParts)
  // #762: Nach dem Abschluss ändert ein Beleg keine Zahl mehr, die Mieter dürfen sie aber einsehen: eine Hilfe mit Sprung,
  // kein Schritt (Durchsicht K1: sonst stünde sie immer als nächster Schritt da, und „Weiter mit“ erschiene nie).
  list.push({ title: 'Belege vollständig', level: belege.level, detail: settlement.closed && belege.level === 'gelb' ? `${belege.detail} Legen Sie die fehlenden Belege für die Einsicht bereit.` : belege.detail,
    ...(belege.level === 'gelb' ? { tab: 'unterlagen:ordner', cta: settlement.closed ? 'Belege ablegen' : 'Belege nachreichen' } : {}),
    ...(settlement.closed ? { hint: true as const } : {}) })

  // 2c. Hausgeldabrechnung (#409): Bei einer Eigentumswohnung mit nur der Grundsteuer fehlt sie fast sicher.
  // Höchstens gelb: Ob alle Rechnungen vorliegen, beantwortet der Vermieter beim Abschließen.
  if (condoWithoutHousingMoney(property?.kind, yearItems)) {
    list.push({ title: 'Hausgeldabrechnung', level: 'gelb', tab: 'eingang', cta: 'Belege erfassen', ...(settlement.closed ? { hint: true as const } : { changesNumbers: true as const }),
      detail: `Erfasst ist nur die Grundsteuer. Die übrigen umlagefähigen Kosten stehen in der Hausgeldabrechnung der Gemeinschaft; übernehmen Sie sie, sobald sie vorliegt. Die Frist nach § 556 Abs. 3 BGB läuft auch, solange sie fehlt.` })
  }

  // 3. Zählerstände - nur relevant, wenn verbrauchsabhängig umgelegt wird
  // Nicht umlagefähige Positionen zählen nicht mit (#142, cockpitChecks.ts).
  const meterTypes = meterTypesInUse(yearItems)
  const heatingIds = new Set(heatingWithoutConsumption(settlement))
  const heatingWithout = yearItems.filter((c) => heatingIds.has(c.id))
  const selfReadings = selfHeatingReadings(settlement)
  const saidMeters = new Set<string>()
  // Durchsicht von #721 (S7): Eine unvollständige eigene Heizkostenabrechnung (rot) geht vor der gelben Zeile #140.
  if (meterTypes.size === 0 && heatingWithout.length > 0 && selfReadings?.state !== 'incomplete') {
    // #140: Heizung ohne Verbrauchsschlüssel. Ablesungen wären nötig, nicht entbehrlich.
    list.push({ title: 'Zählerstände', level: 'gelb', tab: 'kosten', focus: soleSubject('costItem', heatingWithout.map((c) => c.id)), cta: 'Heizkosten prüfen', changesNumbers: true,
      detail: `${andList(heatingWithout.map((c) => `„${c.description}“`))} ${heatingWithout.length === 1 ? 'wird' : 'werden'} nicht nach Verbrauch verteilt. Die Heizkostenverordnung verlangt das (§ 7 Abs. 1, § 8 Abs. 1 HeizkostenV); sonst darf der Mieter seinen Anteil um ${valueAt(hkvCutNotByConsumption, LAW_AS_OF)} % kürzen. Nötig sind Ablesungen der Wärmezähler oder die Abrechnung des Messdienstes.` })
  } else if (meterTypes.size === 0 && !selfReadings) {
    list.push({ title: 'Zählerstände', level: 'leer',
      detail: 'Keine verbrauchsabhängige Umlage - Ablesungen nicht erforderlich.' })
  } else {
    // #721: Die eigene Heizkostenabrechnung verteilt nach Ablesungen der Heizperiode, auch ohne Position „nach Zähler“.
    // Fehlt dort etwas, sagt es die Zeile mit dem Sprung dorthin, wo es eingetragen wird; ein Zähler der übrigen
    // Verbrauchsumlage ohne Stand geht vor, denn sein Sprung führt zum einzelnen Zähler.
    const { relevant, incomplete } = reportedMeters(meters, consumption, yearItems)
    const selfOpen = selfReadings?.state === 'incomplete' ? selfReadings : null
    const selfJump = selfOpen
      ? (selfOpen.target === 'zaehler'
          ? { tab: 'zaehler' as const, cta: selfOpen.cta ?? 'Stände erfassen' }
          : { tab: 'heizkosten' as const, focus: { kind: 'heatingCosts' as const, id: selfOpen.plantId }, cta: selfOpen.cta ?? 'Heizkosten prüfen' })
      : null
    // #762: abgeschlossen ändert ein Stand die Abrechnung nicht mehr; die Zeile ist dann nur eine Hilfe
    const meterHint = settlement.closed ? { hint: true as const } : {}
    if (incomplete.length > 0) {
      // Ein Zähler der Wohnung steht auch für ihre Zimmer.
      for (const m of incomplete) for (const id of [m.id, m.unitId, ...units.filter((u) => u.parentUnitId && u.parentUnitId === m.unitId).map((u) => u.id)]) if (id) saidMeters.add(id)
      list.push({ title: 'Zählerstände', level: 'rot', ...meterHint, tab: 'zaehler', focus: soleSubject('meter', incomplete.map((m) => m.id)), cta: 'Stände erfassen',
        detail: `${incompleteDetail(incomplete, consumption)}${selfOpen ? `. ${selfOpen.detail}` : ''}`, ...(selfOpen && selfOpen.lines.length > 0 ? { lines: selfOpen.lines } : {}) })
    } else if (selfOpen && selfJump) {
      list.push({ title: 'Zählerstände', level: 'rot', ...meterHint, ...selfJump, detail: selfOpen.detail, ...(selfOpen.lines.length > 0 ? { lines: selfOpen.lines } : {}) })
    } else {
      const counted = relevant.length > 0 || selfReadings?.state !== 'complete' ? `${relevant.length} Zähler mit Anfangs- und Endstand erfasst.${slackDetail(relevant, consumption)}` : ''
      list.push({ title: 'Zählerstände', level: 'gruen',
        detail: [counted, selfReadings?.state === 'complete' ? selfReadings.detail : ''].filter((t) => t !== '').join(' ') })
    }
  }
  // 3b. Eichfrist (Heizung PR 21): eine eigene gelbe Zeile, denn Mietfuchs rechnet mit den Werten; die Ampel
  // „Zählerstände“ bleibt unberührt (Prüfung des Plans, M1).
  const overdue = overdueMeters(meters, consumption)
  if (overdue.length > 0) {
    list.push({ title: 'Eichfrist', level: 'gelb', tab: 'zaehler', focus: soleSubject('meter', overdue.map((m) => m.id)), cta: 'Zähler prüfen', detail: calibrationDetail(overdue) })
  }

  // 3c. Tausch mit Abstand (#1496): Der alte Zähler kann vergessen sein, die Stände gelten trotzdem als vollständig.
  const swapped = lateSwapMeters(meters.filter((m) => meterTypes.has(m.type)), consumption)
  if (swapped.length > 0) {
    list.push({ title: 'Ausgetauschter Zähler', level: 'gelb', ...(settlement.closed ? { hint: true as const } : { changesNumbers: true as const }), tab: 'zaehler', focus: soleSubject('meter', swapped.map((m) => m.id)), cta: 'Zähler prüfen', detail: lateSwapDetail(swapped) })
  }

  // 4. Verteilbasis: ausgenommene Wohnungen mit Wohnfläche sind fast immer ein Versehen.
  // Kosten für das ganze Haus dürfen nur anteilig auf die Mieter umgelegt werden - eine
  // selbstgenutzte Wohnung gehört deshalb als „Eigennutzung“ in die Basis.
  // Nur relevant, wenn im Jahr überhaupt ein Schlüssel vorkommt, dessen Basis die Wohnungen
  // bilden - bei reiner Verbrauchs- oder Direktumlage ändert die Nutzungsart nichts.
  // Auch die Gemeinschaftsabrechnung (#105): Sie verteilt über die Wohnungen der Einheit.
  const basisKeys = usesUnitBasis(yearItems)
  // Wohnungen, die an einer Position „laut Gemeinschaftsabrechnung“ nach MEA teilnehmen, und
  // denen die Anteile fehlen; wie in der Berechnung nur die Teilnehmer (Durchsicht zu #105).
  const meaIds = new Set(
    yearItems
      .filter((c) => c.key === 'external' && c.externalBasis?.measure === 'mea' && !isNotAllocable(c.category))
      .flatMap((c) => c.participantUnitIds ?? units.filter((u) => usageOf(u) !== 'ausgenommen').map((u) => u.id)),
  )
  const meaMissing = units.filter((u) => meaIds.has(u.id) && usageOf(u) !== 'ausgenommen' && !(u.mea && u.mea > 0))
  const excluded = units.filter((u) => usageOf(u) === 'ausgenommen' && u.areaM2 > 0)
  const selfSubject = selfWithoutPersonsId(settlement)
  const noSelfPersons = selfSubject === null ? [] : selfUnitsWithoutPersons(units, selfSubject, settlement.period.from, settlement.period.to)
  // Eine Eintragung ändert bei abgeschlossener Abrechnung keine Zahl: dort nur ein Hinweis, nicht im Fortschritt und nicht im
  // nächsten Schritt (`hint`), sonst führte „Nächster Schritt“ zu einer Stelle, die nichts bewirkt (#755).
  const verteilbasisFlags = settlement.closed ? { hint: true as const } : { changesNumbers: true as const }
  if (excluded.length > 0 && basisKeys) {
    list.push({ title: 'Verteilbasis', level: 'gelb', tab: 'stammdaten', focus: unitsTarget(excluded.map((u) => u.id)), cta: 'Nutzung prüfen', ...verteilbasisFlags,
      detail: `Nicht beteiligt und damit ganz außen vor: ${andList(excluded.map((u) => u.name))} - die Mieter tragen deren Anteil mit. Selbst bewohnte Wohnungen bitte auf „Eigennutzung“ stellen.` })
  } else if (meaMissing.length > 0) {
    // Ohne Miteigentumsanteile verteilt der Schlüssel der Gemeinschaft nicht (#105).
    const ohne = meaMissing
    list.push({ title: 'Verteilbasis', level: 'gelb', tab: 'stammdaten', focus: unitsTarget(ohne.map((u) => u.id)), cta: 'Anteile eintragen', ...verteilbasisFlags,
      detail: `Für ${andList(ohne.map((u) => u.name))} fehlen die Miteigentumsanteile, die die Gemeinschaftsabrechnung braucht.` })
  } else if (noSelfPersons.length > 0) {
    // #755: Ohne Personenzahl trägt der Vermieter bei Positionen nach Personenzahl nichts; die Mieter zahlen mit.
    list.push({ title: 'Verteilbasis', level: 'gelb', tab: 'stammdaten', focus: unitsTarget(noSelfPersons.map((u) => u.id)), ...verteilbasisFlags, ...selfPersonsCheck(noSelfPersons.map((u) => u.name), !!settlement.closed, noSelfPersons.every((u) => typeof u.parentUnitId === 'string')) })
  } else if (units.some((u) => usageOf(u) === 'eigen')) {
    const selfUsedUnits = units.filter((u) => usageOf(u) === 'eigen')
    list.push({ title: 'Verteilbasis', level: 'gruen',
      detail: `Eigennutzung in der Basis: ${andList(selfUsedUnits.map((u) => u.name))} - der Eigenanteil bleibt beim Vermieter.` })
  }

  // 5. Plausibilität zum Vorjahr
  if (yearItems.length === 0) {
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'leer', detail: 'Noch keine Kosten zum Vergleichen.' })
  } else if (!notable.hasPrev) {
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'leer', detail: `Kein Vorjahr (${at.previousLabel}) zum Vergleichen erfasst.` })
  } else if (notable.list.length > 0 || notable.missing.length > 0) {
    const txt = notable.list
      .map((a) => `${a.cat} (${a.pct > 0 ? '+' : ''}${Math.round(a.pct)} %)`)
      .join(', ')
    // Eine Kostenart fällt auch zu Recht weg (Kabel nach dem Nebenkostenprivileg, eine Prüfung alle paar
    // Jahre); allein ist die Frage deshalb eine Hilfe (Durchsicht zu #409, Befund 1).
    const parts = [
      ...(notable.missing.length > 0 ? [`In ${at.previousLabel} erfasst, jetzt noch nicht: ${andList(notable.missing)} - fehlt noch eine Rechnung? Fällt eine Kostenart weg, darf sie fehlen.`] : []),
      ...(notable.list.length > 0 ? [`Auffällige Abweichung: ${txt} - Beleg prüfen, Mieter ggf. erklären.`] : []),
      ...(notable.skipped !== '' ? [notable.skipped] : []),
    ]
    // #1004: in die Liste „Aus {Vorjahr} übernehmen …“ mit dem Fokus auf der ersten fehlenden Kostenart; abgeschlossen
    // nicht, wie der Knopf im Vergleich (Durchsicht, Befund 2), denn ändern lässt sich die Abrechnung nur nach „Wieder öffnen“
    const carry = settlement.closed ? undefined : notable.missing[0]
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'gelb', tab: carry !== undefined ? 'kosten' : 'kosten:vergleich',
      ...(carry !== undefined ? { focus: { kind: 'carryOver' as const, category: carry } } : {}),
      cta: carry !== undefined ? `Aus ${at.previousLabel} übernehmen` : 'Vergleich ansehen', detail: settlement.closed ? `${parts.join(' ')} Die abgeschlossene Abrechnung bleibt, wie sie ist; ändern lässt sie sich nur mit „Wieder öffnen“.` : parts.join(' '),
      // #762: abgeschlossen nur eine Hilfe, sie macht den Zeitraum nicht unfertig
      ...(notable.list.length === 0 || settlement.closed ? { hint: true as const } : {}) })
  } else if (at.mismatch !== null) {
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'leer', detail: `Kein Vergleich, weil ${at.previousLabel} und ${label} ${mismatchReason(at.mismatch)}.` })
  } else if (!notable.compared) {
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'leer', detail: notable.skipped })
  } else {
    list.push({ title: 'Plausibilität zum Vorjahr', level: 'gruen', detail: `Keine auffälligen Sprünge gegenüber ${at.previousLabel}.${notable.skipped === '' ? '' : ` ${notable.skipped}`}` })
  }

  // 6. Hinweise der Berechnung (z. B. negativer Verbrauch)
  // Geldprüfung S1-6a, K3: `vat.staffel-convert` eines Mietverhältnisses, das die Zeile zum Umstieg schon nennt, steht nicht
  // noch einmal hier. Die Zeile trägt den Weg („Beträge umstellen“ in die Stammdaten) und gilt unabhängig vom Zeitraum; die
  // Seite Abrechnung nennt den Hinweis beziffert. Ein beendetes Mietverhältnis nennt die Zeile nicht, sein Hinweis bleibt.
  const calc = withoutCovered(settlement, new Set([...(staffelConvert?.tenancyIds ?? []), ...swapped.map((m) => m.id), ...saidMeters]))
  if (calc.warnings.length > 0) {
    const lines = attentionLines(calc)
    // Bei abgeschlossener Abrechnung stehen die Hinweise des eingefrorenen Stands da: Beheben ließe sich nichts, ohne sie wieder zu
    // öffnen, also nur ein Hinweis (nicht im nächsten Schritt), solange keiner ein Fehler ist (#755).
    // #762: auch ein Fehler im eingefrorenen Stand (beim Abschließen bestätigt) macht den Zeitraum nicht wieder unfertig.
    const frozen = settlement.closed ? { hint: true as const } : {}
    // #765: nur Hinweise stehen auf der Seite Abrechnung in der Karte „Hinweise“, Fehler und Warnungen unter „Zu prüfen“.
    const onlyHints = !(calc.notices ?? []).some((n) => n.level === 'error' || n.level === 'warning')
    // #765 Punkt 8: Eine Warnung heißt, Geld landet vermutlich anders als gewollt; offen ändert ihr Beheben eine Zahl der
    // Abrechnung und geht im nächsten Schritt vor „Belege nachreichen“. Ein Hinweis (prüfen ohne sicheren Fehler) nicht.
    const numbers = !settlement.closed && attentionLevel(calc) === 'gelb' && noticesOf(calc).some((n) => n.level === 'warning' && !INFORMATIONAL.has(n.code)) ? { changesNumbers: true as const } : {}
    list.push({ title: 'Hinweise der Berechnung', level: attentionLevel(calc), tab: 'abrechnung', focus: onlyHints ? HINTS_TARGET : CHECKS_TARGET, cta: 'Abrechnung ansehen', ...frozen, ...numbers,
      detail: lines.length > 0 ? '' : attentionDetail(calc), lines })
  }

  // 6b. Anschrift vor dem Versand (#229): Ist ein Mieter ausgezogen und fehlt die neue Anschrift, ginge die Abrechnung
  // an die Wohnung; die Frist nach § 556 Abs. 3 BGB läuft auch gegenüber dem bisherigen Mieter. Ein offener Punkt
  // (gelb), denn erledigen lässt er sich mit einer Angabe am Mietverhältnis. Dieselbe Prüfung steht je Mieter auf der
  // Seite Abrechnung (addressCheck); hier steht sie nur einmal, nicht als Hinweis der Berechnung, denn die kennt keine
  // Kontaktdaten.
  const addresses = addressFindings(settlement, tenancies, property, today, units)
  if (addresses.length > 0) {
    const only = addresses.length === 1 && addresses[0]?.check === 'former' ? addresses[0] : null
    const allFormer = addresses.every((a) => a.check === 'former')
    list.push({
      title: 'Anschrift für den Versand', level: 'gelb', detail: addressCheckDetail(addresses),
      // Genau ein ausgezogener Mieter ohne neue Anschrift: Sein Mietverhältnis öffnet sich selbst.
      tab: allFormer ? 'stammdaten' : 'abrechnung', focus: only ? { kind: 'tenancy', id: only.tenancyId } : allFormer ? TENANCIES_TARGET : CHECKS_TARGET,
      cta: allFormer ? 'Anschrift eintragen' : 'Zur Abrechnung', ...(settlement.closed ? { followUp: true as const } : {}),
    })
  }

  // 7. Abschluss & Versand
  const closed = settlement.closed
  // #699: Der Versand über alle Mieter; ohne Abweichung das gemeinsame Datum.
  const dispatch = settlementDispatch(settlement)
  const sentAt = dispatch?.complete ? dispatch.last : null
  // #337: Ein gespeichertes Datum nach heute oder vor dem Ende des Zeitraums ist kein tatsächlicher Versand.
  const implausibleSent = closed?.sentAt ? sentAtRefusal(closed.sentAt, settlement.period.to, today) : null
  if (nothingToSettle(settlement)) {
    // Nur Pauschale oder Inklusivmiete (#93): Es gibt keine Abrechnung, also auch keine Frist.
    list.push({ title: SENT_CHECK, level: 'gruen',
      detail: 'Keine Abrechnung nötig: Alle Mietverhältnisse haben eine Pauschale oder Inklusivmiete.' })
  } else if (closed?.sentAt && implausibleSent) {
    list.push({ title: SENT_CHECK, level: 'gelb', tab: 'abrechnung', focus: SENT_AT_TARGET, cta: 'Versanddatum prüfen',
      detail: `Als Versanddatum ist der ${fmtDate(closed.sentAt)} eingetragen. ${implausibleSent}` })
  } else if (dispatch?.partly) {
    // Nur Gewerbe, Stellplatz oder Lager: ohne diese Frist (wie in deadlineView).
    const commercial = allCommercial(dispatch.missing)
    // Einem Mieter fehlt sie noch: Seine Frist läuft weiter (§ 556 Abs. 3 Satz 2 BGB, „dem Mieter“).
    list.push({ title: SENT_CHECK, level: daysLeft < 0 && !commercial ? 'rot' : 'gelb', tab: 'abrechnung', focus: DISPATCH_TARGET, cta: 'Versand eintragen', followUp: true,
      detail: commercial ? `Noch nicht versendet an ${namesOf(dispatch.missing)}. Anhalt: ${fmtDate(settlement.deadline)}. ${COMMERCIAL_SETTLEMENT_RULE}` : `Noch nicht versendet an ${namesOf(dispatch.missing)}; die Frist nach § 556 BGB läuft je Mieter. ${daysLeft >= 0 ? `Frist am ${fmtDate(settlement.deadline)} (${left}).` : `Frist am ${fmtDate(settlement.deadline)} abgelaufen.`}` })
  } else if (sentAt && dispatch && dispatch.groups.length > 1) {
    const late = lateTenants(dispatch, settlement.deadline)
    list.push({ title: SENT_CHECK, level: late.length === 0 ? 'gruen' : 'rot',
      detail: late.length === 0
        ? `Rechtzeitig versendet an ${groupsText(dispatch)}; ${ARRIVAL_COUNTS}`
        : `Versendet an ${groupsText(dispatch)} - Frist nach § 556 BGB überschritten bei ${namesOf(late)}.` })
  } else if (sentAt) {
    const ok = sentAt <= settlement.deadline
    list.push({ title: SENT_CHECK, level: ok ? 'gruen' : 'rot',
      detail: ok ? `Rechtzeitig versendet am ${fmtDate(sentAt)}; ${ARRIVAL_COUNTS}` : `Versendet am ${fmtDate(sentAt)} - Frist nach § 556 BGB überschritten.` })
  } else if (closed) {
    // Die Frist läuft weiter, bis die Abrechnung zugegangen ist (Durchsicht S2).
    const deadlineText = daysLeft >= 0
      ? `Frist am ${fmtDate(settlement.deadline)} (${left}).`
      : `Frist am ${fmtDate(settlement.deadline)} abgelaufen.`
    list.push({ title: SENT_CHECK, level: daysLeft < 0 ? 'rot' : 'gelb', tab: 'abrechnung', focus: SENT_AT_TARGET, cta: 'Als versendet markieren', followUp: true,
      detail: `Abgeschlossen, aber Versanddatum fehlt - für die §556-Frist nachtragen. ${deadlineText}` })
  } else {
    const deadlineText = daysLeft >= 0
      ? daysLeft === 0 ? `Heute ist der letzte Tag der Frist (${fmtDate(settlement.deadline)}).` : `Noch ${daysText(daysLeft)} bis zur Frist (${fmtDate(settlement.deadline)}).`
      : `Frist am ${fmtDate(settlement.deadline)} abgelaufen.`
    list.push({ title: SENT_CHECK, level: daysLeft < 0 ? 'rot' : 'gelb', tab: 'abrechnung', cta: 'Zur Abrechnung',
      detail: `Noch im Entwurf. Abschließen, sobald alle Rechnungen für ${label} vorliegen. ${deadlineText}` })
  }
  // #762: was der Versand nach sich zieht (Übernahme der Vorauszahlung, Zahlungen), aus cockpitChecks.ts
  // Die offenen Posten kommen aus demselben Abruf wie die Seite (`claims`, `GET /api/settlement-claims`), kein zweiter.
  // Wem die Abrechnung noch nicht versendet ist (#699), der hat nichts zu zahlen und nichts zu bekommen.
  const sentClaims = claims && { ...claims, claims: claims.claims.filter((c) => c.sentAt !== null) }
  list.push(...afterCloseChecks({ sentAt: dispatch?.last ?? null, steps: steps?.filter((x) => closed && tenantSentAt(closed, x.tenancyId) !== null) ?? null, claims: openClaimsOf(sentClaims, propertyId, period) }))
  // #1016: Solange ein Mieter auf Antwort wartet, ist nach dem Versand nicht „nichts mehr zu tun“.
  const objections = (upcoming?.items ?? []).flatMap((i) => (i.kind === 'openObjection' && i.period === period.key ? [i] : []))
  const [first] = objections
  if (first) {
    list.push({ title: OBJECTIONS_CHECK, level: 'gelb', tab: 'abrechnung', cta: 'Einwendung öffnen', followUp: true,
      focus: first.heating && objections.every((o) => o.heating) ? { kind: 'heatingObjections', id: first.heating } : OBJECTIONS_TARGET,
      detail: `Noch offen: ${andList(objections.map((o) => `${o.tenantName}, eingegangen am ${fmtDate(o.date)}${o.heating ? ' (Heizkosten)' : ''}${o.late ? ', vermutlich verspätet' : ''}`))}.` })
  }
  // #1021: Ebenso, solange eine Kostenart vorbehalten oder eine Nachberechnung noch nicht versendet ist
  const reservation = (upcoming?.items ?? []).find((i) => i.kind === 'reservation' && i.period === period.key)
  if (reservation?.kind === 'reservation') {
    list.push({ title: SUPPLEMENT_CHECK, level: 'gelb', tab: 'abrechnung', cta: 'Zur Nachberechnung', followUp: true, focus: SUPPLEMENT_TARGET,
      detail: reservation.unsent ? `Angelegt für ${quotedCategories(reservation.categories)}, aber noch ohne Versanddatum.` : `Vorbehalten ist noch ${quotedCategories(reservation.categories)}. Liegt die Rechnung vor, legen Sie die Nachberechnung an.` })
  }
  // Jede beendete Heizperiode nach Weg d mit ihrer eigenen Frist (Heizung PR 5, Entwurf 3.1, B3).
  // „Zur Abrechnung“ wechselt dabei in den Zeitraum, in dem die Heizperiode endet, und wählt dort
  // die Heizkostenabrechnung (E45); im gewählten Zeitraum ist sie oft gar nicht wählbar.
  for (const row of cockpitHeatingRows(heatingList, today)) {
    const h = heatingList.find((x) => `${x.plantId}|${x.period.key}` === row.key)
    const t = h ? heatingRowTarget(h, rules) : null
    list.push({ title: row.label, level: row.level, detail: row.text,
      ...(row.level === 'gruen' ? {} : { tab: 'abrechnung' as const, cta: row.cta ?? 'Zur Abrechnung', ...(t ? { period: t.period, focus: t.focus } : {}) }) })
  }

  return list
}

// Vorjahresvergleich je Kostenart (wie in der Übersicht). `comparable` falsch: nur, was fehlt, denn die Beträge verschieden
// langer Zeiträume weichen immer ab (#1173). `heating`: Kostenarten, deren Heizperioden nicht zusammenpassen (#1174); `skipped` nennt sie
// mit Grund, `compared` sagt, ob daneben etwas verglichen wurde.
function notableChanges(items: CostItem[], previous: CostItem[], comparable: boolean, heating: ReadonlyMap<string, HeatingMismatch>): { hasPrev: boolean; list: { cat: string; pct: number }[]; missing: string[]; skipped: string; compared: boolean } {
  const sumByCat = (list: CostItem[]) => {
    const m = new Map<string, number>()
    for (const c of list) m.set(c.category, (m.get(c.category) ?? 0) + c.amountCents)
    return m
  }
  const cur = sumByCat(items)
  const prev = sumByCat(previous)
  if (prev.size === 0) return { hasPrev: false, list: [], missing: [], skipped: '', compared: false }
  const list: { cat: string; pct: number }[] = []
  if (comparable) for (const [cat, k] of cur) {
    if (heating.has(cat)) continue
    const p = prev.get(cat) ?? 0
    if (p === 0 || k === 0) continue
    const pct = ((k - p) / p) * 100
    if (Math.abs(pct) >= NOTABLE_CHANGE_PCT) list.push({ cat, pct })
  }
  // Kostenarten des Vorjahres, die im Jahr fehlen (#409): Eine ausstehende Rechnung hat keinen Betrag und
  // fiele im Vergleich oben nie auf.
  const skipped = comparable ? [...heating].map(([cat, m]) => `Ohne Vergleich: ${cat}, weil ${heatingMismatchText(m)}.`).join(' ') : ''
  return { hasPrev: true, list, missing: missingSincePrevious(items, previous), skipped, compared: [...cur.keys()].some((cat) => !heating.has(cat)) }
}

// Was das Cockpit aus den Zeilen liest: Fortschritt, der nächste Schritt und die offenen Punkte beim Namen. Hilfen
// (`hint`) und Zeilen, die für das Haus nicht nötig sind (`leer`), zählen nicht.
export type ChecklistSummary = { relevant: Check[]; greenCount: number; pct: number; next: Check | undefined; openTitles: string[] }
export function checklistSummary(checks: readonly Check[]): ChecklistSummary {
  const relevant = checks.filter((c) => c.level !== 'leer' && !c.hint)
  const greenCount = relevant.filter((c) => c.level === 'gruen').length
  return {
    relevant,
    greenCount,
    pct: relevant.length ? Math.round((greenCount / relevant.length) * 100) : 0,
    // Nächster Schritt: erst rote, dann gelbe offene Punkte (`nextStep` in cockpitChecks.ts)
    next: nextStep(relevant),
    // Die offenen Punkte beim Namen, für die Zeile nach dem Abschluss (M9). Die Zeile des Versands nennt
    // cockpitSubtitle nicht noch einmal, sie sagt deren Stand selbst (Durchsicht S2).
    openTitles: relevant.filter((c) => c.level !== 'gruen').map((c) => c.title),
  }
}

// Mit Pauschal- oder Inklusivmietern ist der Zeitraum nicht leer (Durchsicht K2).
export function isFreshPeriod(settlement: Settlement, yearItemCount: number): boolean {
  return settlement.statements.length === 0 && (settlement.notSettled ?? []).length === 0 && yearItemCount === 0
}
