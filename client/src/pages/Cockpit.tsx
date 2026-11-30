import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CostItem, HeatingPlant, HeatingSettlementInfo, Meter, Notice, PeriodKey, PrepaymentStepPlan, Settings, Settlement, SettlementClaims, Tenancy, Unit, UpcomingDeadlines, UpdateStatus, UploadEntry } from '../types'
import type { NavTarget } from '../nav'
import { cockpitClaimText } from '../settlementClaimsView'
import { cockpitHeatingRows } from '../heatingSettlementView'
import { heatingRowTarget, itemsOfSettlement } from '../costPeriods'
import { localToday } from '../periodForm'
import { sentAtRefusal } from '../sentAtStep'
import { isNotAllocable, usageOf } from '../types'
import { rentedWithin, usageAt } from '../../../shared/unitUsage.ts'
import { afterCloseChecks, openClaimsOf, bankOpenText, participatingUnits, cockpitSubtitle, itemsDetail, landlordCheck, LANDLORD_CHECK, noCostsDetail, meterTypesInUse, tenanciesDetail, usesUnitBasis, countsByUnits, missingSincePrevious, condoWithoutHousingMoney, selfWithoutPersonsId, selfUnitsWithoutPersons, selfPersonsCheck, nextStep, nothingToSettle } from '../cockpitChecks'
import { coverageCheck, filesByItem, partsBySource } from '../receipts'
import { api, fmtEuro, fmtDate, loadErrorText } from '../api'
import { isFresh, useLoad } from '../useLoad'
import { onActivateKey } from '../activateKey'
import LoadGate from '../components/LoadGate'
import { andList } from '../../../shared/wording.ts'
import { hkvCutNotByConsumption } from '../../../shared/law/heizkostenv.ts'
import { LAW_AS_OF, valueAt } from '../../../shared/law/register.ts'
import { usePeriod, useSwitchPeriod } from '../period'
import { periodContaining, periodLabel, startYearOf } from '../../../shared/period.ts'
import { addDays } from '../../../shared/holidays.ts'
import { ClosedStandNote } from '../components/ClosedStandNote'
import { useProperty, withProperty } from '../property'
import { consentPending, desktopHintVisible } from '../update'
import { calibrationDetail, heatingWithoutConsumption, incompleteDetail, overdueMeters, reportedMeters, selfHeatingReadings, slackDetail, type MeterConsumption } from '../meterCheck'
import { INFORMATIONAL } from '../../../shared/notices.ts'
import { attentionDetail, attentionLevel, attentionLines, noticesOf } from '../notices'
import { missingAreaCheck, zeroAreaUnits } from '../unitForm'
import { DesktopHint, UpdateConsent } from '../components/Update'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import { startStep } from '../emptyStock'
import { ibanHintTitle, invalidIbans } from '../ibanCheck'
import { addressCheckDetail, addressFindings, effectiveLandlord } from '../landlord'
import { inheritedForOther } from '../../../shared/landlord.ts'
import { GUIDES, type GuideId } from '../../../shared/guides.ts'
import { settlementTotals } from '../../../shared/settlementTotals.ts'
import CarryNote from '../components/CarryNote'
import { tenantResult } from '../settlementOverview'
import { undistributedOf } from '../undistributed'
import { NoticeBox } from '../components/Notice'
import Card from '../components/Card'
import UpcomingCard from '../components/UpcomingCard'
import BackupReminder from '../components/BackupReminder'
import type { UpcomingAction } from '../upcomingView'
import { isSubject, type JumpTarget } from '../focus'
import { BACKUP_TARGET, CHECKS_TARGET, HINTS_TARGET, NEW_COST_ITEM_TARGET, SENT_AT_TARGET, TENANCIES_TARGET, senderFix, soleSubject, unitsTarget } from '../jumpTargets'

type Props = {
  units: Unit[]
  // Hält App je Objekt aktuell (beim Wechsel und nach jedem reload), wie für Stammdaten und Kosten.
  tenancies: Tenancy[]
  settings: Settings | null
  // Für die Frage nach Update-Hinweisen: Aus dem Microsoft Store entfällt sie (#500).
  updateStatus: UpdateStatus | null
  // Die Frage zu Updates wartet, solange nach einem Umzug „Ihre Daten sind da“ steht (Praxistest, Punkt 13)
  consentHeld?: boolean
  // Im Fenster unter Windows lädt Mietfuchs neue Versionen auch herunter (K8); das sagt die Frage dann
  updateDownloads?: boolean
  reload: () => Promise<void>
  // `focus` öffnet auf der Zielseite den betroffenen Eintrag (#142), etwa ein Mietverhältnis, seit #554 auch ein
  // Formular oder eine Karte (jumpTargets.ts).
  onNavigate: (tab: NavTarget, focus?: JumpTarget) => void
  // Öffnet eine Anleitung in „Hilfe & Begriffe“ (#447); ohne den Weg (Seitentest) steht der Verweis nicht da.
  onOpenGuide?: (id: GuideId) => void
}

// Verbrauchsangaben des Servers (gleiche Form wie auf der Zähler-Seite)
type Consumption = MeterConsumption & { consumption: number }

type Level = 'gruen' | 'gelb' | 'rot' | 'leer'

// Eine Zeile der Bereitschafts-Checkliste. `leer` = für dieses Haus nicht nötig (zählt nicht zum
// Fortschritt). `tab` verlinkt zur Seite, `focus` zur Stelle darauf, an der man das Offene erledigt (#554).
type Check = {
  title: string
  detail: string
  // Sichtprüfung S12/E54: mehrere Einträge als Liste statt als ein Absatz
  lines?: string[]
  level: Level
  tab?: NavTarget
  focus?: JumpTarget
  cta?: string
  // Statt nur zur Seite zu wechseln (E45: erst in den Zeitraum der Heizkostenabrechnung)
  go?: () => void
  // Eine Hilfe, kein offener Punkt (#409): gelb gezeigt, aber nicht im Fortschritt, in der Unterzeile und
  // im nächsten Schritt, weil der Vermieter sie nicht erledigen kann, wenn sie zu Recht besteht.
  hint?: true
  // Der offene Punkt ändert eine Zahl der Abrechnung (#755); der „Nächste Schritt“ nennt ihn vor den übrigen gelben.
  changesNumbers?: true
  // #762: ein Schritt, den der Abschluss nach sich zieht (Versand, Übernahme, Zahlungen); `nextStep` nennt ihn vor den übrigen gelben.
  followUp?: true
}

// Ab dieser Abweichung zum Vorjahr gilt eine Kostenart als auffällig (wie in der Übersicht).
const NOTABLE_CHANGE_PCT = 25

export default function Cockpit({ units, tenancies, settings, updateStatus, updateDownloads = false, consentHeld = false, reload, onNavigate, onOpenGuide }: Props) {
  const { key, label, param, at, period, calendar, rules, year } = usePeriod()
  const switchPeriod = useSwitchPeriod()
  const { property } = useProperty()
  const propertyId = property?.id
  const [settlement, setSettlement] = useState<Settlement | null>(null)
  const [costItems, setCostItems] = useState<CostItem[]>([])
  const [meters, setMeters] = useState<Meter[]>([])
  const [consumption, setConsumption] = useState<Consumption[]>([])
  const [error, setError] = useState('')
  // Die Dateien im Belegordner, damit „Belege vollständig“ dasselbe sagt wie der Belegordner
  // (#170). Scheitert der Abruf, zählt der Verweis an der Position.
  const [uploadFiles, setUploadFiles] = useState<Set<string> | null>(null)
  const [bookedFiles, setBookedFiles] = useState<Map<string, string[]>>(new Map())
  // Heizung PR 5: die Heizkostenabrechnungen nach Weg d, jede mit ihrer eigenen Frist.
  const [heatingList, setHeatingList] = useState<HeatingSettlementInfo[]>([])
  // Die Anlagen sagen, in welchem Zeitraum eine Heizposition abgerechnet wird (E48, E32).
  const [plants, setPlants] = useState<HeatingPlant[]>([])

  // #763: je Mieter, ob die Nachzahlung beglichen bzw. das Guthaben erstattet ist (die eine Stelle des Servers); gezeigt nur
  // nach dem Abschluss, bei einem Fehler nichts.
  const [claims, setClaims] = useState<SettlementClaims | null>(null)

  // `fetchAll` wirft bei einem Fehler (useLoad, #758); `load` nach einer Änderung zeigt ihn als Satz über der Seite.
  const fetchAll = useCallback((signal: AbortSignal) => {
    return Promise.all([
      api<Settlement>(withProperty(`/api/settlement/${param}`, propertyId), { signal }),
      api<CostItem[]>(withProperty('/api/costItems', propertyId), { signal }),
      api<Meter[]>(withProperty('/api/meters', propertyId), { signal }),
      api<Consumption[]>(withProperty(`/api/consumption/${param}`, propertyId), { signal }),
      api<SettlementClaims>(withProperty('/api/settlement-claims', propertyId), { signal }).then((c) => (c && Array.isArray(c.claims) ? c : null), () => null),
    ])
      .then(([s, c, m, k, cl]) => { if (signal.aborted) return; setSettlement(s); setCostItems(c); setMeters(m); setConsumption(k); setClaims(cl); setError('') })
  }, [param, propertyId])
  const { state: loadState, retry, reload: refetch } = useLoad(fetchAll)
  const load = useCallback(() => refetch().catch((e: unknown) => setError(loadErrorText(e))), [refetch])

  // #762: Nach dem Versand der Plan von „In die Staffel übernehmen“ (nur mit Anschreiben), nur lesend; ein Fehler lässt die Zeile weg.
  const sentAtOfClosed = settlement?.closed?.sentAt ?? null
  const hasLetters = !!settlement?.letters
  const [steps, setSteps] = useState<PrepaymentStepPlan['items'] | null>(null)
  useEffect(() => {
    setSteps(null)
    if (!sentAtOfClosed || !hasLetters) return
    const ctrl = new AbortController()
    api<PrepaymentStepPlan>(withProperty(`/api/settlement/${param}/prepayment-steps/plan`, propertyId), { method: 'POST', body: JSON.stringify({}), signal: ctrl.signal })
      .then((p) => { if (!ctrl.signal.aborted) setSteps(Array.isArray(p?.items) ? p.items : null) }, () => {})
    return () => ctrl.abort()
  }, [sentAtOfClosed, hasLetters, param, propertyId])
  useEffect(() => {
    api<HeatingSettlementInfo[]>(withProperty('/api/heating-settlements', propertyId)).then(setHeatingList).catch(() => setHeatingList([]))
    api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId)).then(setPlants).catch(() => setPlants([]))
  }, [propertyId])
  // „Demnächst fällig“ (#190): Fristen und Erinnerungen des Objekts, vom Server gerechnet, darunter seit #190 auch die
  // Kaution ausgezogener Mieter (#228). Neu geladen mit dem Objekt und mit den Mietverhältnissen (Auszug, Kaution); ein Fehler
  // lässt die Karte weg.
  const [upcoming, setUpcoming] = useState<UpcomingDeadlines | null>(null)
  useEffect(() => {
    // Eine verspätete Antwort einer früheren Anfrage überschreibt die neuere nicht (Durchsicht B4).
    let current = true
    api<UpcomingDeadlines>(withProperty('/api/upcoming', propertyId))
      .then((u) => { if (current) setUpcoming(u && Array.isArray(u.items) ? u : null) })
      .catch(() => { if (current) setUpcoming(null) })
    return () => { current = false }
  }, [propertyId, tenancies, settlement?.closed?.sentAt])
  // Ein Eintrag mit Zeitraum wechselt erst dorthin (die Abrechnung gehört zu ihrem Zeitraum), wie bei der Heizung.
  const followUpcoming = useCallback((a: UpcomingAction) => {
    // Schon im Zeitraum: kein Wechsel, sonst fragte ein offenes Formular ohne Grund (Durchsicht B3).
    if (a.period === undefined || a.period === key) return onNavigate(a.tab, a.focus)
    void switchPeriod(a.period).then((ok) => { if (ok) onNavigate(a.tab, a.focus) })
  }, [switchPeriod, onNavigate, key])
  // Kontoauszug (#188): Umsätze, die noch nicht zugeordnet sind; ohne Konto oder bei einem Fehler keine Zeile.
  const [bankOpen, setBankOpen] = useState(0)
  useEffect(() => {
    api<{ count: number }>('/api/bank/open-count').then((r) => setBankOpen(typeof r?.count === 'number' ? r.count : 0)).catch(() => setBankOpen(0))
  }, [])
  const bankLine = bankOpenText(bankOpen)
  useEffect(() => {
    api<UploadEntry[]>('/api/uploads').then((list) => { setUploadFiles(new Set(list.map((u) => u.file))); setBookedFiles(filesByItem(list)) }, () => setUploadFiles(null))
  }, [param, propertyId])

  // ---------- Kennzahlen des Jahres ----------
  // Mit den Heizpositionen, deren Heizperiode in diesem Zeitraum endet, wie Kosten und Abrechnung.
  const yearItems = useMemo(() => itemsOfSettlement(costItems, key, rules, plants), [costItems, key, rules, plants])
  // Die Teile je Rechnung über alle Zeiträume (#455), für die Belegabdeckung
  const sourceParts = useMemo(() => partsBySource(costItems), [costItems])
  const itemsSum = useMemo(() => yearItems.reduce((a, c) => a + c.amountCents, 0), [yearItems])
  const invoiceFileCount = useMemo(() => new Set(yearItems.filter((c) => c.invoiceFile).map((c) => c.invoiceFile)).size, [yearItems])
  const participating = useMemo(() => participatingUnits(units), [units])

  // Vorjahresvergleich je Kostenart (wie in der Übersicht)
  const notable = useMemo(() => {
    const sumByCat = (key: PeriodKey) => {
      const m = new Map<string, number>()
      for (const c of itemsOfSettlement(costItems, key, rules, plants)) m.set(c.category, (m.get(c.category) ?? 0) + c.amountCents)
      return m
    }
    const cur = sumByCat(key)
    const prev = sumByCat(at.previous)
    if (prev.size === 0) return { hasPrev: false, list: [] as { cat: string; pct: number }[], missing: [] as string[] }
    const list: { cat: string; pct: number }[] = []
    for (const [cat, k] of cur) {
      const p = prev.get(cat) ?? 0
      if (p === 0 || k === 0) continue
      const pct = ((k - p) / p) * 100
      if (Math.abs(pct) >= NOTABLE_CHANGE_PCT) list.push({ cat, pct })
    }
    // Kostenarten des Vorjahres, die im Jahr fehlen (#409): Eine ausstehende Rechnung hat keinen Betrag und
    // fiele im Vergleich oben nie auf.
    const missing = missingSincePrevious(itemsOfSettlement(costItems, key, rules, plants), itemsOfSettlement(costItems, at.previous, rules, plants))
    return { hasPrev: true, list, missing }
  }, [costItems, key, at.previous, rules, plants])

  // §556 Abs. 3 BGB: Zugang beim Mieter binnen 12 Monaten nach Ende des Abrechnungszeitraums. Die
  // Frist kommt vom Server (#208); vor dem Laden gibt es keine.
  const deadline = settlement?.deadline ?? null
  const daysLeft = deadline === null ? 0 : Math.ceil((Date.parse(`${deadline}T00:00:00Z`) - Date.now()) / 86400000)

  // ---------- Bereitschafts-Checkliste ----------
  const checks = useMemo<Check[]>(() => {
    if (!settlement) return []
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
      list.push({ title: 'Kosten erfasst', level: 'rot', tab: 'belege:eingang', cta: 'Belege erfassen',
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
      ...(belege.level === 'gelb' ? { tab: 'belege:ordner', cta: settlement.closed ? 'Belege ablegen' : 'Belege nachreichen' } : {}),
      ...(settlement.closed ? { hint: true as const } : {}) })

    // 2c. Hausgeldabrechnung (#409): Bei einer Eigentumswohnung mit nur der Grundsteuer fehlt sie fast sicher.
    // Höchstens gelb: Ob alle Rechnungen vorliegen, beantwortet der Vermieter beim Abschließen.
    if (condoWithoutHousingMoney(property?.kind, yearItems)) {
      list.push({ title: 'Hausgeldabrechnung', level: 'gelb', tab: 'belege:eingang', cta: 'Belege erfassen', ...(settlement.closed ? { hint: true as const } : { changesNumbers: true as const }),
        detail: `Erfasst ist nur die Grundsteuer. Die übrigen umlagefähigen Kosten stehen in der Hausgeldabrechnung der Gemeinschaft; übernehmen Sie sie, sobald sie vorliegt. Die Frist nach § 556 Abs. 3 BGB läuft auch, solange sie fehlt.` })
    }

    // 3. Zählerstände - nur relevant, wenn verbrauchsabhängig umgelegt wird
    // Nicht umlagefähige Positionen zählen nicht mit (#142, cockpitChecks.ts).
    const meterTypes = meterTypesInUse(yearItems)
    const heatingIds = new Set(heatingWithoutConsumption(settlement))
    const heatingWithout = yearItems.filter((c) => heatingIds.has(c.id))
    const selfReadings = selfHeatingReadings(settlement)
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
      list.push({ title: 'Verteilbasis', level: 'gelb', tab: 'stammdaten', focus: unitsTarget(noSelfPersons.map((u) => u.id)), ...verteilbasisFlags, ...selfPersonsCheck(noSelfPersons.map((u) => u.name), !!settlement.closed) })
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
      ]
      list.push({ title: 'Plausibilität zum Vorjahr', level: 'gelb', tab: notable.missing.length > 0 ? 'kosten' : 'uebersicht',
        ...(notable.missing.length > 0 ? { focus: NEW_COST_ITEM_TARGET } : {}),
        cta: notable.missing.length > 0 ? 'Kosten erfassen' : 'Vergleich ansehen', detail: settlement.closed ? `${parts.join(' ')} Die abgeschlossene Abrechnung bleibt, wie sie ist; ändern lässt sie sich nur mit „Wieder öffnen“.` : parts.join(' '),
        // #762: abgeschlossen nur eine Hilfe, sie macht den Zeitraum nicht unfertig
        ...(notable.list.length === 0 || settlement.closed ? { hint: true as const } : {}) })
    } else {
      list.push({ title: 'Plausibilität zum Vorjahr', level: 'gruen', detail: `Keine auffälligen Sprünge gegenüber ${at.previousLabel}.` })
    }

    // 6. Hinweise der Berechnung (z. B. negativer Verbrauch)
    if (settlement.warnings.length > 0) {
      const lines = attentionLines(settlement)
      // Bei abgeschlossener Abrechnung stehen die Hinweise des eingefrorenen Stands da: Beheben ließe sich nichts, ohne sie wieder zu
      // öffnen, also nur ein Hinweis (nicht im nächsten Schritt), solange keiner ein Fehler ist (#755).
      // #762: auch ein Fehler im eingefrorenen Stand (beim Abschließen bestätigt) macht den Zeitraum nicht wieder unfertig.
      const frozen = settlement.closed ? { hint: true as const } : {}
      // #765: nur Hinweise stehen auf der Seite Abrechnung in der Karte „Hinweise“, Fehler und Warnungen unter „Zu prüfen“.
      const onlyHints = !(settlement.notices ?? []).some((n) => n.level === 'error' || n.level === 'warning')
      // #765 Punkt 8: Eine Warnung heißt, Geld landet vermutlich anders als gewollt; offen ändert ihr Beheben eine Zahl der
      // Abrechnung und geht im nächsten Schritt vor „Belege nachreichen“. Ein Hinweis (prüfen ohne sicheren Fehler) nicht.
      const numbers = !settlement.closed && attentionLevel(settlement) === 'gelb' && noticesOf(settlement).some((n) => n.level === 'warning' && !INFORMATIONAL.has(n.code)) ? { changesNumbers: true as const } : {}
      list.push({ title: 'Hinweise der Berechnung', level: attentionLevel(settlement), tab: 'abrechnung', focus: onlyHints ? HINTS_TARGET : CHECKS_TARGET, cta: 'Abrechnung ansehen', ...frozen, ...numbers,
        detail: lines.length > 0 ? '' : attentionDetail(settlement), lines })
    }

    // 6b. Anschrift vor dem Versand (#229): Ist ein Mieter ausgezogen und fehlt die neue Anschrift, ginge die Abrechnung
    // an die Wohnung; die Frist nach § 556 Abs. 3 BGB läuft auch gegenüber dem bisherigen Mieter. Ein offener Punkt
    // (gelb), denn erledigen lässt er sich mit einer Angabe am Mietverhältnis. Dieselbe Prüfung steht je Mieter auf der
    // Seite Abrechnung (addressCheck); hier steht sie nur einmal, nicht als Hinweis der Berechnung, denn die kennt keine
    // Kontaktdaten.
    const addresses = addressFindings(settlement, tenancies, property, localToday())
    if (addresses.length > 0) {
      const only = addresses.length === 1 && addresses[0]?.check === 'former' ? addresses[0] : null
      const allFormer = addresses.every((a) => a.check === 'former')
      list.push({
        title: 'Anschrift für den Versand', level: 'gelb', detail: addressCheckDetail(addresses),
        tab: allFormer ? 'stammdaten' : 'abrechnung', focus: allFormer ? TENANCIES_TARGET : CHECKS_TARGET, cta: allFormer ? 'Anschrift eintragen' : 'Zur Abrechnung', ...(settlement.closed ? { followUp: true as const } : {}),
        ...(only ? { go: () => onNavigate('stammdaten', { kind: 'tenancy', id: only.tenancyId }) } : {}),
      })
    }

    // 7. Abschluss & Versand
    const closed = settlement.closed
    // #337: Ein gespeichertes Datum nach heute oder vor dem Ende des Zeitraums ist kein tatsächlicher Versand.
    const implausibleSent = closed?.sentAt ? sentAtRefusal(closed.sentAt, settlement.period.to, localToday()) : null
    if (nothingToSettle(settlement)) {
      // Nur Pauschale oder Inklusivmiete (#93): Es gibt keine Abrechnung, also auch keine Frist.
      list.push({ title: 'Abgeschlossen & versendet', level: 'gruen',
        detail: 'Keine Abrechnung nötig: Alle Mietverhältnisse haben eine Pauschale oder Inklusivmiete.' })
    } else if (closed?.sentAt && implausibleSent) {
      list.push({ title: 'Abgeschlossen & versendet', level: 'gelb', tab: 'abrechnung', focus: SENT_AT_TARGET, cta: 'Versanddatum prüfen',
        detail: `Als Versanddatum ist der ${fmtDate(closed.sentAt)} eingetragen. ${implausibleSent}` })
    } else if (closed?.sentAt) {
      const ok = closed.sentAt <= settlement.deadline
      list.push({ title: 'Abgeschlossen & versendet', level: ok ? 'gruen' : 'rot',
        detail: `Versendet am ${fmtDate(closed.sentAt)} - Frist nach § 556 BGB ${ok ? 'gewahrt' : 'überschritten'}.` })
    } else if (closed) {
      // Die Frist läuft weiter, bis die Abrechnung zugegangen ist (Durchsicht S2).
      const deadlineText = daysLeft >= 0
        ? `Frist am ${fmtDate(settlement.deadline)} (noch ${daysLeft} Tage).`
        : `Frist am ${fmtDate(settlement.deadline)} abgelaufen.`
      list.push({ title: 'Abgeschlossen & versendet', level: daysLeft < 0 ? 'rot' : 'gelb', tab: 'abrechnung', focus: SENT_AT_TARGET, cta: 'Versanddatum eintragen', followUp: true,
        detail: `Abgeschlossen, aber Versanddatum fehlt - für die §556-Frist nachtragen. ${deadlineText}` })
    } else {
      const deadlineText = daysLeft >= 0
        ? `Noch ${daysLeft} Tage bis zur Frist (${fmtDate(settlement.deadline)}).`
        : `Frist am ${fmtDate(settlement.deadline)} abgelaufen.`
      list.push({ title: 'Abgeschlossen & versendet', level: daysLeft < 0 ? 'rot' : 'gelb', tab: 'abrechnung', cta: 'Zur Abrechnung',
        detail: `Noch im Entwurf. Abschließen, sobald alle Rechnungen für ${label} vorliegen. ${deadlineText}` })
    }
    // #762: was der Versand nach sich zieht (Übernahme der Vorauszahlung, Zahlungen), aus cockpitChecks.ts
    // Die offenen Posten kommen aus demselben Abruf wie die Seite (`claims`, `GET /api/settlement-claims`), kein zweiter.
    list.push(...afterCloseChecks({ sentAt: closed?.sentAt ?? null, steps, claims: openClaimsOf(claims, propertyId, period) }))
    // Jede beendete Heizperiode nach Weg d mit ihrer eigenen Frist (Heizung PR 5, Entwurf 3.1, B3).
    // „Zur Abrechnung“ wechselt dabei in den Zeitraum, in dem die Heizperiode endet, und wählt dort
    // die Heizkostenabrechnung (E45); im gewählten Zeitraum ist sie oft gar nicht wählbar.
    for (const row of cockpitHeatingRows(heatingList, localToday())) {
      const h = heatingList.find((x) => `${x.plantId}|${x.period.key}` === row.key)
      const go = h ? () => {
        const t = heatingRowTarget(h, rules)
        void switchPeriod(t.period).then((ok) => { if (ok) onNavigate('abrechnung', t.focus) })
      } : undefined
      list.push({ title: row.label, level: row.level, detail: row.text, ...(row.level === 'gruen' ? {} : { tab: 'abrechnung', cta: row.cta ?? 'Zur Abrechnung', go }) })
    }

    return list
  }, [settings, property, heatingList, rules, switchPeriod, onNavigate, settlement, participating, units, yearItems, itemsSum, invoiceFileCount, meters, consumption, tenancies, notable, daysLeft, label, calendar, period, at.previousLabel, uploadFiles, bookedFiles, sourceParts, steps, claims, propertyId])

  const relevant = checks.filter((c) => c.level !== 'leer' && !c.hint)
  const greenCount = relevant.filter((c) => c.level === 'gruen').length
  const pct = relevant.length ? Math.round((greenCount / relevant.length) * 100) : 0
  // Nächster Schritt: erst rote, dann gelbe offene Punkte
  const next = nextStep(relevant)
  // #762: der Zeitraum danach, für „Weiter mit …“ nach dem Versand (Wert der Auswahl wie `options` der Seitenleiste)
  const following = useMemo(() => {
    const p = periodContaining(rules, addDays(period.to, 1))
    return { value: calendar ? String(startYearOf(p.key)) : p.key, label: periodLabel(p) }
  }, [rules, period.to, calendar])
  // Die offenen Punkte beim Namen, für die Zeile nach dem Abschluss (M9). Die Zeile des Versands nennt
  // cockpitSubtitle nicht noch einmal, sie sagt deren Stand selbst (Durchsicht S2).
  const sentAt = settlement?.closed?.sentAt ?? null
  const openTitles = relevant.filter((c) => c.level !== 'gruen').map((c) => c.title)

  // #337: Ein Versanddatum, das zu prüfen ist, steht neutral statt grün.
  const statusBadge = settlement?.closed?.sentAt
    ? <span className={sentAtRefusal(settlement.closed.sentAt, settlement.period.to, localToday()) ? 'badge' : 'badge green'}>versendet</span>
    : settlement?.closed
      ? <span className="badge">abgeschlossen</span>
      : <span className="badge gray">Entwurf</span>

  // Vermutlich falsch eingetragene IBANs (#279): ein ruhiger Hinweis, keine Ampel (ibanCheck.ts).
  const ibanFindings = useMemo(() => invalidIbans(settings, property, tenancies, year), [settings, property, tenancies, year])

  // #760: Kosten des Zeitraums wie im Brief, Mieter und Vermieter ohne die Gegenbuchungen der Überträge.
  const kpi = settlement ? settlementTotals(settlement) : null
  // Mit Pauschal- oder Inklusivmietern ist der Zeitraum nicht leer (Durchsicht K2).
  const fresh = settlement && settlement.statements.length === 0 && (settlement.notSettled ?? []).length === 0 && yearItems.length === 0
  // Im leeren Bestand der erste Schritt, der fehlt (#346, Schritt 10, N12): Text und Knopf führen dorthin.
  const start = startStep(units, tenancies, label, calendar)

  return (
    <>
      {/* Sichtprüfung S11/E56: Titel wie in der Navigation, mit dem Objekt darüber wie auf jeder Seite */}
      <PageHeader
        title={`Cockpit · Abrechnung ${label}`}
        subtitle={loadState.phase === 'failed' ? undefined : cockpitSubtitle({ loaded: !!settlement && isFresh(loadState), fresh: !!fresh, open: openTitles, sentAt, closed: !!settlement?.closed, deadline: settlement?.deadline ?? null, start: start.text })}
        actions={
          // Ohne Daten gibt es weder einen Entwurf noch eine Frist, die zu nennen wäre (N12).
          isFresh(loadState) && !fresh && (
            <>
              {/* #761: Ohne Abrechnung gibt es weder Entwurf noch Frist; die Marke sagt dasselbe wie die Zeile unten. */}
              {settlement && nothingToSettle(settlement)
                ? <span className="badge gray">keine Abrechnung nötig</span>
                : (
                  <>
                    {statusBadge}
                    {settlement && !settlement.closed?.sentAt && (
                      <span className={`badge ${daysLeft < 0 ? 'red' : 'gray'}`}>
                        {daysLeft >= 0 ? `Frist in ${daysLeft} Tagen` : 'Frist abgelaufen'}
                      </span>
                    )}
                  </>
                )}
            </>
          )
        }
      />

      {error && loadState.phase === 'ready' && <NoticeBox level="error" action={error} />}

      {/* #765: Im leeren Cockpit steht der erste Schritt über der Frage zu neuen Versionen. */}
      {!fresh && !consentHeld && consentPending(settings, updateStatus) && <UpdateConsent onAnswered={reload} downloads={updateDownloads} />}
      {!fresh && updateStatus && desktopHintVisible(updateStatus, settings) && <DesktopHint status={updateStatus} onDismissed={reload} />}

      <UpcomingCard list={upcoming} onAction={followUpcoming} />

      <LoadGate state={loadState} retry={retry} what="den Abrechnungsstand">
      {fresh ? (
        <>
        <div className="card">
          <EmptyState
            action={{ label: start.label, onClick: () => onNavigate(start.tab, start.focus ?? undefined) }}
            secondary={start.secondary ? { label: start.secondary.label, onClick: () => onNavigate('kosten', start.secondary?.focus) } : null}
          >
            Noch nichts für {label} erfasst.
          </EmptyState>
          {/* #447: der Weg von Anfang bis Ende, für alle, die Mietfuchs zum ersten Mal öffnen */}
          {onOpenGuide && (
            <p className="muted text-center">
              Zum ersten Mal hier?{' '}
              <button type="button" className="btn ghost small" onClick={() => onOpenGuide('firstSettlement')}>Anleitung: {GUIDES.firstSettlement.title}</button>
            </p>
          )}
        </div>
        {!consentHeld && consentPending(settings, updateStatus) && <UpdateConsent onAnswered={reload} downloads={updateDownloads} />}
        {updateStatus && desktopHintVisible(updateStatus, settings) && <DesktopHint status={updateStatus} onDismissed={reload} />}
        </>
      ) : settlement && (
        <>
          {/* Fortschritt */}
          <div className="card">
            <div className="row center">
              <strong className="grow">{settlement.closed ? 'Nach dem Abschluss' : 'Fertigstellung'}</strong>
              <span className="muted">{greenCount} von {relevant.length} erledigt</span>
            </div>
            <div className="progress"><div className="progress-fill" style={{ width: `${pct}%` }} /></div>

            <div className="checklist">
              {checks.map((c, i) => {
                const clickable = c.level !== 'gruen' && c.level !== 'leer' && c.tab
                return (
                  <div
                    key={i}
                    className={`check-row ${c.level}${clickable ? ' clickable' : ''}`}
                    onClick={clickable ? () => (c.go ? c.go() : onNavigate(c.tab!, c.focus)) : undefined}
                    role={clickable ? 'button' : undefined}
                    tabIndex={clickable ? 0 : undefined}
                    onKeyDown={clickable ? onActivateKey(() => (c.go ? c.go() : onNavigate(c.tab!, c.focus))) : undefined}
                  >
                    <span className={`ampel ${c.level === 'leer' ? '' : c.level}`} style={c.level === 'leer' ? { background: 'var(--line)' } : undefined} />
                    <div className="grow">
                      <div className="check-title">{c.title}</div>
                      {c.detail && <div className="muted">{c.detail}</div>}
                      {c.lines && c.lines.length > 0 && <ul className="muted check-lines">{c.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
                    </div>
                    {clickable && <span className="check-cta">{c.cta} →</span>}
                  </div>
                )
              })}
            </div>

            <div className="row">
              {next ? (
                <button className="btn" onClick={() => (next.go ? next.go() : onNavigate(next.tab!, next.focus))}>→ Nächster Schritt: {next.cta}</button>
              ) : settlement.closed?.sentAt && following ? (
                // #762: versendet und nichts mehr zu tun: weiter mit dem nächsten Zeitraum
                <button className="btn" onClick={() => void switchPeriod(following.value)}>→ Weiter mit {following.label}</button>
              ) : settlement.closed ? (
                <button className="btn" onClick={() => onNavigate('abrechnung')}>Zur Abrechnung</button>
              ) : (
                <button className="btn" onClick={() => onNavigate('abrechnung')}>✓ Zur Abrechnung - abschließen & versenden</button>
              )}
              <button className="btn ghost" onClick={() => onNavigate('uebersicht')}>Kostenvergleich</button>
            </div>
          </div>

          {/* #762: Kacheln und Ergebnis zeigen den abgeschlossenen Stand, „Kosten erfasst“ die Erfassung von heute */}
          <ClosedStandNote page="cockpit" settlement={settlement} onNavigate={() => onNavigate('abrechnung')} />

          {/* Kennzahlen */}
          <div className="kpis">
            <div className="kpi">
              <div className="v">{fmtEuro(kpi?.totalCents ?? 0)}</div>
              <div className="l">Gesamtkosten {label}</div>
              <CarryNote totals={kpi} />
            </div>
            <div className="kpi">
              <div className="v">{fmtEuro(kpi?.tenantsCents ?? 0)}</div>
              <div className="l">auf Mieter umgelegt</div>
            </div>
            <div className="kpi">
              <div className="v">{fmtEuro(kpi?.landlordCents ?? 0)}</div>
              <div className="l">Vermieteranteil</div>
            </div>
          </div>

          {/* Ergebnis je Mieter */}
          {settlement.statements.length > 0 && (
            // Nach dem Abschluss steht das Ergebnis fest (M9).
            <Card title={settlement.closed ? 'Ergebnis je Mieter' : 'Voraussichtliches Ergebnis je Mieter'}>
              {/* Ohne Kosten im Jahr erstattete die Berechnung jedem die volle Vorauszahlung (#142);
                  das ist kein voraussichtliches Guthaben, sondern ein noch leeres Jahr. */}
              {yearItems.length === 0 ? (
                <div className="empty">Noch keine Kosten für {label} erfasst - ein voraussichtliches Ergebnis gibt es, sobald Kosten da sind.</div>
              ) : (
              <div className="tenant-cards">
                {settlement.statements.map((st) => {
                  const isCredit = st.balanceCents >= 0
                  // #760 (Durchsicht B): mit nicht verteilten Kosten „unvollständig“ wie die Seite Abrechnung (`tenantResult`)
                  const open = tenantResult(st.balanceCents, undistributedOf(settlement, st.tenancyId))
                  return (
                    <button key={st.tenancyId} className="tenant-card" onClick={() => onNavigate('abrechnung')}>
                      <div className="muted">{st.unitName} · {st.tenantName}</div>
                      {open.note ? (
                        <>
                          <div className="tenant-bal">{open.main}</div>
                          <div className="muted">{open.note}</div>
                        </>
                      ) : (
                        <>
                          <div className="tenant-bal" style={{ color: isCredit ? 'var(--green)' : 'var(--red)' }}>
                            {fmtEuro(Math.abs(st.balanceCents))}
                          </div>
                          <div className="muted">{isCredit ? 'Guthaben' : 'Nachzahlung'}</div>
                        </>
                      )}
                      {settlement.closed && cockpitClaimText(claims, key, st.tenancyId) && <div className="muted">{cockpitClaimText(claims, key, st.tenancyId)}</div>}
                    </button>
                  )
                })}
                {/* Nur Einheiten, die im Zeitraum an keinem Tag vermietet sind (#259); sonst stünden sie doppelt da. */}
                {units.filter((u) => !rentedWithin(u, period.from, period.to)).map((u) => (
                  <div key={u.id} className="tenant-card muted-card">
                    <div className="muted">{u.name}</div>
                    <div className="tenant-bal" style={{ color: 'var(--muted)' }}>-</div>
                    <div className="muted">{usageAt(u, period.to) === 'eigen' ? 'selbst bewohnt' : 'nicht beteiligt'}</div>
                  </div>
                ))}
              </div>
              )}
            </Card>
          )}
        </>
      )}
      </LoadGate>

      {bankLine && (
        <Card title="Kontoauszug">
          <p>{bankLine}{' '}
            <button type="button" className="btn small secondary" onClick={() => onNavigate('kontoauszug')}>Zum Kontoauszug</button>
          </p>
        </Card>
      )}

      {ibanFindings.length > 0 && (
        <NoticeBox level="hint" title={ibanHintTitle(ibanFindings.length)}>
          <div>Prüfziffer, Länge oder Länderkennung passen nicht. Bitte vergleichen Sie sie mit dem Kontoauszug oder dem Mietvertrag; geändert wird nichts, bis Sie es tun.</div>
          <ul className="iban-hint-list">
            {ibanFindings.map((f) => (
              <li key={isSubject(f.focus) ? f.focus.id : f.where}>
                {f.where}: {f.problem}{' '}
                <button type="button" className="btn secondary notice-action" onClick={() => onNavigate(f.tab, f.focus)}>{f.label}</button>
              </li>
            ))}
          </ul>
        </NoticeBox>
      )}

      {/* Die Erinnerung ans Backup, in einer eigenen Komponente mit eigenem Abruf */}
      <BackupReminder onOpen={() => onNavigate('einstellungen', BACKUP_TARGET)} />
    </>
  )
}
