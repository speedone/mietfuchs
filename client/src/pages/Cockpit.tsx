import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CostItem, HeatingPlant, HeatingSettlementInfo, Meter, PrepaymentStepPlan, Settings, Settlement, SettlementClaims, Tenancy, Unit, UpcomingDeadlines, UpdateStatus, UploadEntry } from '../types'
import type { NavTarget } from '../nav'
import { cockpitClaimText } from '../settlementClaimsView'
import { localToday } from '../periodForm'
import { sentAtRefusal } from '../sentAtStep'
import { rentedWithin, usageAt } from '../../../shared/unitUsage.ts'
import { bankOpenText, cockpitSubtitle, nothingToSettle } from '../cockpitChecks'
import { checklistSummary, cockpitChecklist, daysUntil, isFreshPeriod, yearItemsOf, type Check, type Consumption } from '../cockpitChecklist'
import { filesByItem } from '../receipts'
import { api, fmtEuro, loadErrorText } from '../api'
import { isFresh, useLoad } from '../useLoad'
import { onActivateKey } from '../activateKey'
import LoadGate from '../components/LoadGate'
import { usePeriod, useSwitchPeriod } from '../period'
import { periodContaining, periodLabel, startYearOf } from '../../../shared/period.ts'
import { addDays } from '../../../shared/holidays.ts'
import { ClosedStandNote } from '../components/ClosedStandNote'
import { useProperty, withProperty } from '../property'
import { consentPending, desktopHintVisible } from '../update'
import { DesktopHint, UpdateConsent } from '../components/Update'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import { startStep } from '../emptyStock'
import { ibanHintTitle, invalidIbans } from '../ibanCheck'
import { GUIDES, type GuideId } from '../../../shared/guides.ts'
import { settlementTotals } from '../../../shared/settlementTotals.ts'
import CarryNote from '../components/CarryNote'
import { tenantResult } from '../settlementOverview'
import { undistributedOf } from '../undistributed'
import { CalcNotice, NoticeBox } from '../components/Notice'
import Card from '../components/Card'
import UpcomingCard from '../components/UpcomingCard'
import BackupReminder from '../components/BackupReminder'
import type { UpcomingAction } from '../upcomingView'
import { isSubject, type JumpTarget } from '../focus'
import { BACKUP_TARGET, SETTLEMENT_CLAIMS_TARGET } from '../jumpTargets'
import type { CockpitViewChoice } from '../cockpitView'
import CockpitTabs, { cockpitOwnLabel } from '../components/CockpitTabs'
import CockpitOverview from './CockpitOverview'

// Hinweise zur ausgestellten Rechnung, die auch ins Cockpit gehören (#316, S1-7.2, Spezifikation 6.6).
const VAT_OPTION_INVOICE_CODES = new Set(['vat.option-withdrawn', 'vat.option-refused', 'vat.option-end-reason', 'vat.option-partial-correction'])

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
  // Ab dem zweiten Objekt (#700): die Wahl zwischen dem Cockpit des gewählten Objekts und der Übersicht über alle.
  // Hält App.tsx, weil die Seiten je Objekt neu aufgestellt werden; ohne die Angabe (Seitentest) gibt es keine Wahl.
  overview?: CockpitViewChoice
  // Ein Sprung zur Karte „Mietrückstände“ der Übersicht (#1099, aus der Seite „Auswertungen“)
  focus?: JumpTarget | null
  onFocusDone?: () => void
}

// Die Frage zu Updates und der Hinweis aufs Programmfenster stehen auf jeder Ansicht des Cockpits.
function UpdateNotices({ settings, updateStatus, updateDownloads = false, consentHeld = false, reload }: Pick<Props, 'settings' | 'updateStatus' | 'updateDownloads' | 'consentHeld' | 'reload'>) {
  return (
    <>
      {!consentHeld && consentPending(settings, updateStatus) && <UpdateConsent onAnswered={reload} downloads={updateDownloads} />}
      {updateStatus && desktopHintVisible(updateStatus, settings) && <DesktopHint status={updateStatus} onDismissed={reload} />}
    </>
  )
}

// **Wer ein Objekt hat, merkt nichts** (#700): Umschalter und Übersicht gibt es wie den Objekt-Umschalter der
// Seitenleiste erst ab dem zweiten Objekt; mit einem Objekt wird für die Übersicht auch nichts geladen.
export default function Cockpit(props: Props) {
  const { properties } = useProperty()
  const overview = properties.length > 1 ? props.overview : undefined
  // #1099: Der Sprung zu den Mietrückständen zeigt die Übersicht, ohne die gemerkte Wahl zu ändern; die Karte nimmt ihn
  // dort. Mit einem Objekt gibt es sie nicht, der Sprung ist dann erledigt.
  const { focus, onFocusDone } = props
  const toArrears = focus?.kind === 'section' && focus.section === 'rentArrears'
  const showAll = overview?.showAll
  useEffect(() => {
    if (!toArrears) return
    if (showAll) showAll()
    else onFocusDone?.()
  }, [toArrears, showAll, onFocusDone])
  if (overview?.view === 'all') {
    return (
      <CockpitOverview settings={props.settings} onView={overview.choose} onShowOwn={overview.showOwn} onNavigate={props.onNavigate} focus={focus} onFocusDone={onFocusDone}>
        <UpdateNotices {...props} />
      </CockpitOverview>
    )
  }
  return <PropertyCockpit {...props} overview={overview} />
}

function PropertyCockpit({ units, tenancies, settings, updateStatus, updateDownloads = false, consentHeld = false, reload, onNavigate, onOpenGuide, overview }: Props) {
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
    // Nur die Belege des Objekts (#1079): Belegabdeckung und gebuchte Belege fragen nach seinen Positionen.
    api<UploadEntry[]>(withProperty('/api/uploads', propertyId)).then((list) => { setUploadFiles(new Set(list.map((u) => u.file))); setBookedFiles(filesByItem(list)) }, () => setUploadFiles(null))
  }, [param, propertyId])

  // Mit den Heizpositionen, deren Heizperiode in diesem Zeitraum endet, wie Kosten und Abrechnung.
  const yearItems = useMemo(() => yearItemsOf({ costItems, view: { key, rules }, plants }), [costItems, key, rules, plants])

  // §556 Abs. 3 BGB: Zugang beim Mieter binnen 12 Monaten nach Ende des Abrechnungszeitraums. Die
  // Frist kommt vom Server (#208); vor dem Laden gibt es keine.
  const deadline = settlement?.deadline ?? null
  const daysLeft = daysUntil(deadline, Date.now())

  // ---------- Bereitschafts-Checkliste ----------
  // Die Zeilen rechnet cockpitChecklist.ts, dieselbe Funktion wie für die Übersicht „Alle Objekte“ (#700).
  const checks = useMemo<Check[]>(() => {
    if (!settlement) return []
    return cockpitChecklist({
      settings, property: property ?? null, view: { key, label, calendar, period, rules, at }, settlement, units, tenancies, costItems, meters, consumption,
      heatingList, plants, uploadFiles, bookedFiles, steps, claims, today: localToday(), nowMs: Date.now(),
    })
    // `daysLeft` steht für den Augenblick: Mit ihm ändert sich, was die Zeile zur Frist sagt.
  }, [settings, property, key, label, calendar, period, rules, at, settlement, units, tenancies, costItems, meters, consumption, heatingList, plants, uploadFiles, bookedFiles, steps, claims, daysLeft])
  // Eine Zeile mit Zeitraum wechselt erst dorthin (E45), wie ein Eintrag aus „Demnächst fällig“.
  const followCheck = useCallback((c: Check) => {
    const tab = c.tab
    if (!tab) return
    if (c.period === undefined) return onNavigate(tab, c.focus)
    void switchPeriod(c.period).then((ok) => { if (ok) onNavigate(tab, c.focus) })
  }, [switchPeriod, onNavigate])

  const { relevant, greenCount, pct, next, openTitles } = checklistSummary(checks)

  // #762: der Zeitraum danach, für „Weiter mit …“ nach dem Versand (Wert der Auswahl wie `options` der Seitenleiste)
  const following = useMemo(() => {
    const p = periodContaining(rules, addDays(period.to, 1))
    return { value: calendar ? String(startYearOf(p.key)) : p.key, label: periodLabel(p) }
  }, [rules, period.to, calendar])
  const sentAt = settlement?.closed?.sentAt ?? null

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
  const fresh = settlement && isFreshPeriod(settlement, yearItems.length)
  // Im leeren Bestand der erste Schritt, der fehlt (#346, Schritt 10, N12): Text und Knopf führen dorthin.
  const start = startStep(units, tenancies, label, calendar, property)

  const inTabs = (content: ReactNode) => (overview ? <CockpitTabs view="own" own={cockpitOwnLabel(property?.name, label)} onChange={overview.choose}>{content}</CockpitTabs> : content)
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

      {/* Ab dem zweiten Objekt steht der Inhalt im Reiter des Objekts (#991, Schritt 6) */}
      {inTabs(<>

      {/* #765: Im leeren Cockpit steht der erste Schritt über der Frage zu neuen Versionen. */}
      {!fresh && <UpdateNotices settings={settings} updateStatus={updateStatus} updateDownloads={updateDownloads} consentHeld={consentHeld} reload={reload} />}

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
        <UpdateNotices settings={settings} updateStatus={updateStatus} updateDownloads={updateDownloads} consentHeld={consentHeld} reload={reload} />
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
                    onClick={clickable ? () => followCheck(c) : undefined}
                    role={clickable ? 'button' : undefined}
                    tabIndex={clickable ? 0 : undefined}
                    onKeyDown={clickable ? onActivateKey(() => followCheck(c)) : undefined}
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
                <button className="btn" onClick={() => followCheck(next)}>→ Nächster Schritt: {next.cta}</button>
              ) : settlement.closed?.sentAt && following ? (
                // #762: versendet und nichts mehr zu tun: weiter mit dem nächsten Zeitraum
                <button className="btn" onClick={() => void switchPeriod(following.value)}>→ Weiter mit {following.label}</button>
              ) : settlement.closed ? (
                <button className="btn" onClick={() => onNavigate('abrechnung')}>Zur Abrechnung</button>
              ) : (
                <button className="btn" onClick={() => onNavigate('abrechnung')}>✓ Zur Abrechnung - abschließen & versenden</button>
              )}
              <button className="btn ghost" onClick={() => onNavigate('kosten:vergleich')}>Überblick & Vorjahr</button>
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
                  // Bedienwege (#991): Nach dem Abschluss mit einem Posten ist die Zahlung dran, also zur Karte im Mietkonto
                  const claimText = settlement.closed ? cockpitClaimText(claims, key, st.tenancyId) : null
                  return (
                    <button key={st.tenancyId} className="tenant-card" onClick={() => (claimText ? onNavigate('mietkonto', SETTLEMENT_CLAIMS_TARGET) : onNavigate('abrechnung'))}>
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
                      {claimText && <div className="muted">{claimText}</div>}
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
        <Card title="Kontoauszug"
          aside={<button type="button" className="btn small secondary" onClick={() => onNavigate('mietkonto:kontoauszug')}>Zum Kontoauszug</button>}>
          <p>{bankLine}</p>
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
      {/* #316 (S1-7.2): Rücknahme ohne Zustimmung des Finanzamts und Wegfall beim Mieter zur ausgestellten Rechnung. */}
      {(settlement?.invoicePending ?? []).flatMap((p) => p.notices.filter((n) => VAT_OPTION_INVOICE_CODES.has(n.code)).map((n, i) => (
        <CalcNotice key={`${p.tenancyId}:${i}`} notice={n} fix={{ label: 'Zur Abrechnung', onClick: () => onNavigate('abrechnung') }} />
      )))}
      <BackupReminder onOpen={() => onNavigate('einstellungen', BACKUP_TARGET)} />
      </>)}
    </>
  )
}
