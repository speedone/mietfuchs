import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CostItem, HeatingPlant, Settings, Tenancy, Unit } from './types'
import { focusPageTitle, type JumpTarget } from './focus'
import type { GeneratedTarget } from './documentForm'
import { ACCESS_TARGET, AI_SETTINGS_TARGET, NEW_UNIT_TARGET, TENANT_CLAIMS_TARGET, UPDATE_GUIDE_TARGET } from './jumpTargets'
import { api, errorText } from './api'
import { AccessContext, announceDemand, announceSignedIn, broadcastAccess, loadAccess, onAccessBroadcast, onAccessDemand, onOffline, onSignedInAgain, useAccess, type AccessInfo } from './access'
import { accessView, failedAttemptsText, showsSignOut, showsTransitionHint, takeSetupCode } from './accessView'
import AccessHint from './components/AccessHint'
import { EInvoicePage } from './components/EInvoicePage'
import LoginDialog, { SessionWarning, type LoginResult } from './components/LoginDialog'
import { watchSession, type SessionWatch } from './sessionWatch'
import Anmeldung from './pages/Anmeldung'
import Einrichtung from './pages/Einrichtung'
import { SheetLandlordProvider } from './sheetLandlord'
import { PeriodProvider, usePeriod, useSetCalendarYear, useSwitchTo } from './period'
import { PeriodSelect } from './components/PeriodSelect'
import { PropertyProvider, PropertySwitcher, useProperty, useSwitchProperty, withProperty } from './property'
import { UIProvider, useConfirm, useToast } from './components/feedback'
import { NewPropertyProvider, useOpenNewProperty } from './components/NewPropertyDrawer'
import FoxLogo from './components/Logo'
import { UpdateHint, useUpdateStatus } from './components/Update'
import { UpdaterReadyHint } from './components/DesktopUpdater'
import NetworkHint from './components/NetworkHint'
import RemoteHint from './components/RemoteHint'
import { remoteBridge } from './desktopRemote'
import { networkBridge } from './desktopNetwork'
import { serverHintAllowed } from './desktopUpdater'
import DatabaseNotice from './components/Database'
import PropertyNotice from './components/PropertyNotice'
import { emptyPropertyNotice, propertyName } from './propertyView'
import { canQuit, hintVisible } from './update'
import Cockpit from './pages/Cockpit'
import { useCockpitView } from './cockpitView'
import Umzug from './pages/Umzug'
import { arrivalFrom, inWindow, withoutArrival, type Arrival as ArrivalKind, type NewerStockInfo } from './relocation'
import NewerStock from './components/NewerStock'
import Arrival from './components/Arrival'
import Stammdaten from './pages/Stammdaten'
import KostenReiter from './pages/KostenReiter'
import MietkontoReiter from './pages/MietkontoReiter'
import LoadGate from './components/LoadGate'
import { applyTheme, ensureTheme, storedTheme, storeTheme, type ThemeChoice } from './theme'
import { AppErrorBoundary, PageErrorBoundary, WindowErrorBoundary } from './components/ErrorBoundary'
import { isFresh, useLoad } from './useLoad'
import { watchReconnect } from './reconnect'
import Zaehler from './pages/Zaehler'
import Belege from './pages/Belege'
import Eingang from './pages/Eingang'
import Abrechnung from './pages/Abrechnung'
import Hilfe from './pages/Hilfe'
import { keepIfEqual, type HelpStock } from './helpSuggestions'
import Unterlagen from './pages/Unterlagen'
import Wartung from './pages/Wartung'
import Steuer from './pages/Steuer'
import Berichte from './pages/Berichte'
import { MobileContextSetter } from './pageContext'
import Einstellungen from './pages/Einstellungen'
import { guideStepTarget, navFor, splitTarget, tabLabel, type NavTarget, type Tab } from './nav'
import { nextViewJump, ViewJumpProvider, type ViewJump } from './viewJump'
import { placeOf, receiptPeriodKey } from './belegeView'
import { localToday } from './periodForm'
import { invoicePeriod, invoicePeriodNote, invoiceTargetDay, type WorkInvoiceStart } from './workInvoice'
import { INBOX_DROP_REFUSED } from './inboxReferral'
import { calendarPeriod, isCalendarRules, parsePeriodKey, periodLabel, periodOfKey, rulesOf } from '../../shared/period.ts'
import type { ReceiptStart } from './receiptForm'
import MobileNav, { MOBILE_QUERY, useMediaQuery } from './components/MobileNav'
import Heizkosten from './pages/Heizkosten'
import { TermHelp } from './components/Term'
import GuideThread from './components/GuideThread'
import { findByFocusKey, focusKeyOf, pressedControl, type FocusKey } from './backTrail'
import type { TermId } from '../../shared/glossary.ts'
import { GUIDES, type GuideId } from '../../shared/guides.ts'
import Muster from './pages/Muster'
import { TenancyFileHost, type FileTarget } from './tenancyFileContext'
import type { FileJump } from './tenancyFile'
import { EvaluationQueueProvider, useEvaluationQueueStore } from './evaluationQueue'
import { InboxCountsContext, useSharedInboxCounts } from './useInboxCounts'
import NavIcon from './components/NavIcon'
import SearchDialog from './components/SearchDialog'
import { jumpOf, opensSearch, shortcutLabel, type SearchItem, type SearchJump } from './globalSearch'

// Der Faden einer Anleitung: welcher Schritt welcher Anleitung gerade befolgt wird (#488, PR 2).
type GuideThreadState = { guide: GuideId; step: number }


// Verloren ist der Fokus auch in einem geschlossenen Fenster (#1060, globale Suche): Schließt es, ohne ihn zurückzugeben
// (kein Element davor, oder es ist weg), bleibt er bis zum Abbau im Feld, `blur()` wirkt dort nicht, und danach stünde
// er auf <body>.
const focusLost = (active: Element | null): boolean =>
  !active || active === document.body || !active.isConnected || active.closest('dialog:not([open])') !== null

// Nach einem Seitenwechsel aus dem Inhalt (#1004): Der Knopf, der sprang, ist mit der alten Seite weg, und der Fokus
// stünde auf <body>. Er geht dann an den Titel der neuen Seite, aber nur, wenn ihn nichts anderes hat (ein Sprungziel,
// ein Seitenfenster). Zeichnet die Seite ihren Titel erst nach dem Laden, wird bis zu einer Sekunde je Bild nachgesehen.
function focusPageTitleIfLost(tries = 60) {
  if (!focusLost(document.activeElement)) return
  if (document.querySelector('main h1')) focusPageTitle()
  else if (tries > 0) requestAnimationFrame(() => focusPageTitleIfLost(tries - 1))
}

// ---------- Dark Mode ----------
const THEME_LABELS: Record<ThemeChoice, string> = { system: 'System', light: 'Hell', dark: 'Dunkel' }

function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(storedTheme)
  useEffect(() => {
    storeTheme(choice)
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => applyTheme(choice, mq.matches)
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [choice])
  const cycle = () =>
    setChoice((c) => (c === 'system' ? 'light' : c === 'light' ? 'dark' : 'system'))
  return { choice, cycle }
}

// Beenden aus der Oberfläche (#45). Nur sichtbar, wenn Mietfuchs als Programmdatei läuft: Aus
// einem Linux-Paket gibt es kein Konsolenfenster, dessen Schließen sonst der Weg dorthin ist.
function QuitButton({ onQuit, className = 'theme-toggle' }: { onQuit: () => void, className?: string }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [stopping, setStopping] = useState(false)

  async function stop() {
    const ok = await confirm({
      title: 'Mietfuchs beenden?',
      message: 'Die Oberfläche lässt sich danach nicht mehr bedienen, bis Sie Mietfuchs neu starten. Ihre Daten bleiben gespeichert.',
      confirmLabel: 'Beenden',
    })
    if (!ok) return
    setStopping(true)
    try {
      await api('/api/quit', { method: 'POST' })
      onQuit()
    } catch (e) {
      // Bricht die Verbindung ab, während der Server sich beendet, ist das kein Fehler
      onQuit()
      void e
    }
  }

  return (
    <button type="button" className={className} onClick={stop} disabled={stopping}>
      ⏻ {stopping ? 'Wird beendet …' : 'Mietfuchs beenden'}
    </button>
  )
}

// Nach dem Beenden bleibt die Seite im Browser stehen. Ohne Erklärung sähe sie aus wie eine
// kaputte Anwendung.
function Stopped() {
  return (
    <main className="stopped">
      <div className="card">
        <h1>Mietfuchs ist beendet</h1>
        <p>Dieses Fenster kann geschlossen werden. Ihre Daten sind gespeichert.</p>
        <p className="muted">Zum Weiterarbeiten Mietfuchs neu starten, etwa über den Eintrag im Startmenü.</p>
      </div>
    </main>
  )
}

// Geschlossene Hinweise „noch keine Wohnungen“ (#157), gemerkt je Browser wie das gewählte
// Objekt. Ohne Speicher (privates Fenster) erscheint ein geschlossener Hinweis beim nächsten
// Öffnen wieder, was nichts kaputt macht.
const DISMISSED_KEY = 'mietfuchs.property.dismissedNotices'
function readDismissedNotices(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function writeDismissedNotices(ids: string[]): void {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(ids))
  } catch {
    // Ohne Speicher gilt das Schließen nur bis zum Neuladen.
  }
}

function Shell() {
  const [tab, setTabState] = useState<Tab>('cockpit')
  // Der Eintrag, den „Hier beheben →“ auf der Zielseite öffnen soll (#142), seit #554 auch das Formular eines
  // „Anlegen“ oder die Karte eines „Prüfen“ (focus.ts). Jeder andere Seitenwechsel löscht ihn, und die Seite meldet,
  // wenn sie ihn geöffnet hat.
  const [focus, setFocus] = useState<JumpTarget | null>(null)
  // Der Faden einer Anleitung (#488, PR 2): Anleitung und Schritt, denen man gerade folgt. Gesetzt vom Sprung aus der
  // Anleitung und von „Nächster Schritt“, in einem Zug mit der Seite, damit die Leiste zwischen zwei Schritten nicht
  // kurz verschwindet und den Fokus verliert. Beendet nur von der Navigation (Seitenleiste, Menüblatt, untere Leiste),
  // von „Zurück zur Anleitung“ und „Leiste schließen“. Sprünge aus dem Seiteninhalt („Hier beheben →“, „Mehr in ‚Hilfe &
  // Begriffe‘ →“) behalten ihn, ebenso der Wechsel von Objekt und Zeitraum: Die Anleitung gilt fürs Vorgehen, nicht für
  // ein Objekt oder Jahr (Durchsicht von PR 2, K1 und K2). `undefined` heißt beim Seitenwechsel: Faden behalten.
  const [thread, setThread] = useState<GuideThreadState | null>(null)
  const setTab = useCallback((t: Tab, f: JumpTarget | null = null, th?: GuideThreadState | null) => {
    setFocus(f)
    setTabState(t)
    if (th !== undefined) setThread(th)
  }, [])
  const clearFocus = useCallback(() => setFocus(null), [])
  const [stopped, setStopped] = useState(false)
  // Umzug der Daten ins Programmfenster (#517): Im Fenster fragt die Oberfläche einmal, ob statt des Cockpits „Ihre
  // bisherigen Daten übernehmen“ erscheint. Bis die Antwort da ist, bleibt der Platz des Cockpits leer, damit es nicht
  // kurz aufblitzt; im Browser wird gar nicht gefragt.
  const [relocation, setRelocation] = useState<'checking' | 'offered' | 'none'>(() => (inWindow() ? 'checking' : 'none'))
  // Die Brücke des Fensters für den Zugriff aus dem Heimnetz (#517); im Browser und auf dem Handy fehlt sie
  const [network] = useState(() => networkBridge())
  const [remote] = useState(() => remoteBridge())
  // Nach dem Umzug im bisherigen Mietfuchs noch etwas geändert (Ergänzung 2)
  const [newerStock, setNewerStock] = useState<NewerStockInfo | null>(null)
  // Nach Umzug, Backup oder neuerem Stand einmal „Ihre Daten sind da“ (Praxistest B-04): Der Anlass kommt in der Adresse
  // und wird gleich aus ihr entfernt, damit ein späteres Neuladen ihn nicht wieder zeigt. Solange er steht, wartet die
  // Frage zu Updates (Praxistest, Punkt 13).
  const [arrival, setArrival] = useState<ArrivalKind | null>(() => arrivalFrom(window.location.search))
  useEffect(() => {
    if (arrivalFrom(window.location.search)) window.history.replaceState(window.history.state, '', withoutArrival(window.location.href))
  }, [])
  // Ohne geöffnete Datenbank steht der Grund oben (Database.tsx); die Seite zeigte ihn sonst ein zweites Mal als roten
  // Kasten und bliebe bei „Lade …“ stehen (Praxistest O)
  const [databaseClosed, setDatabaseClosed] = useState(false)
  // Von Hand aus den Einstellungen geöffnet („Daten aus bisherigem Mietfuchs übernehmen …“)
  const [relocationManual, setRelocationManual] = useState(false)
  // Ein Seitenwechsel schließt ihn
  useEffect(() => { setRelocationManual(false) }, [tab])
  useEffect(() => {
    if (relocation !== 'checking') return
    api<{ offered: boolean, newer?: NewerStockInfo }>('/api/relocation')
      .then((r) => {
        setRelocation(r.offered ? 'offered' : 'none')
        setNewerStock(r.newer ?? null)
      })
      .catch(() => setRelocation('none'))
  }, [relocation])
  // Der Beleg, zu dem der Eingang oder der Ordner der Belege springen soll (Fehler mit Ausweg, #487)
  const [receiptFocus, setReceiptFocus] = useState<string | null>(null)
  // Die Auswertung eines Belegs im Eingang zeigen („Auswertung zeigen“ im Ordner): überlebt wie `receiptFocus` den
  // Wechsel des Objekts, bei dem die Seite neu aufgestellt wird.
  const [assessmentFocus, setAssessmentFocus] = useState<string | null>(null)
  // Ein Sprung in die Ansicht „Nach Kostenart“ der Unterlagen (#802, früher Ordner der Seite Belege); steht an, bis die
  // Seite ihn verbraucht hat, wie `focus`. Dazu die Belegmappe für Mieter, die dort aufklappen soll (Entwurf 5.5).
  const [categoryJump, setCategoryJump] = useState(false)
  const categoryJumpDone = useCallback(() => setCategoryJump(false), [])
  // Sprung in einen Reiter (`wartung:geraete`, #991): die Seite wählt ihn über useStoredTab und meldet ihn erledigt.
  const [viewJump, setViewJump] = useState<ViewJump | null>(null)
  const viewJumpDone = useCallback(() => setViewJump(null), [])
  const [packJump, setPackJump] = useState(false)
  const packJumpDone = useCallback(() => setPackJump(false), [])
  const [units, setUnits] = useState<Unit[]>([])
  // Zu welchem Objekt `units` gehört (#157): Bis die Wohnungen eines eben gewählten Objekts da
  // sind, stehen noch die des vorigen hier.
  const [unitsFor, setUnitsFor] = useState<string | null>(null)
  // Wohnungen je Objekt beim letzten Laden (#157): Der Hinweis im leeren Objekt sagt nur dann
  // „Ihre Daten … sind unverändert“, wenn das vorige Objekt beim Wechsel Wohnungen hatte.
  const [unitCounts, setUnitCounts] = useState<Record<string, number>>({})
  // Objekte, deren Hinweis „noch keine Wohnungen“ geschlossen wurde, gemerkt je Browser
  const [dismissedNotices, setDismissedNotices] = useState<string[]>(readDismissedNotices)
  const [tenancies, setTenancies] = useState<Tenancy[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const { choice, cycle } = useTheme()
  // Der gewählte Abrechnungszeitraum (#208); die Seiten werden bei seinem Wechsel neu aufgestellt.
  const { key: periodKeyNow, label: periodLabelNow, year: periodYear, period: periodNow, calendar: periodCalendar } = usePeriod()
  // Unter 900 px Kopf, Menüblatt und untere Leiste statt der Seitenleiste (#346, Schritt 9)
  const mobile = useMediaQuery(MOBILE_QUERY)
  const { properties, property, previousId, focusNoticeFor, setFocusNoticeFor, reload: reloadProperties, hasOpenForm, leaveQuestion } = useProperty()
  // Wechselt die Breite über die Grenze, wird die eine Navigation ausgehängt und die andere gezeichnet;
  // lag der Fokus in der ausgehängten (etwa im offenen Menüblatt), stünde er danach auf <body>. Er geht
  // dann an die aktuelle Seite in der Seitenleiste bzw. an ☰.
  const wasMobile = useRef(mobile)
  useEffect(() => {
    if (wasMobile.current === mobile) return
    wasMobile.current = mobile
    if (!focusLost(document.activeElement)) return
    document.querySelector<HTMLElement>(mobile ? 'button.menu-toggle' : 'nav.sidebar [aria-current="page"]')?.focus()
  }, [mobile])
  const switchProperty = useSwitchProperty()
  const openNewProperty = useOpenNewProperty()
  const confirmLeave = useConfirm()
  // Jeder Seitenwechsel fragt wie der Wechsel von Objekt und Zeitraum, wenn ein Formular offen oder eine
  // Änderung ungespeichert ist (#346, Schritt 7a): App.tsx stellt die Seite neu auf, und die Eingabe wäre
  // still weg. Das gilt für die Navigation (Seitenleiste, Menüblatt, untere Leiste) wie für Sprünge aus
  // einer Seite („Hier beheben →“, „Position öffnen“, „Weiter prüfen“, die Anleitung zum Update).
  // Startfokus auf „Abbrechen“. Ergibt, ob gewechselt wurde.
  // Ein Ziel kann einen Reiter der Seite nennen (`wartung:geraete`) oder die Ansicht „Nach Kostenart“ der Unterlagen
  // (`unterlagen:ordner`, nav.ts).
  const [lostFocus, setLostFocus] = useState(0)
  // Rückweg nach einem Sprung (#1004, backTrail.ts): die Seite, von der ein Sprung aus dem Inhalt kam, ihre Höhe und
  // der Knopf des Sprungs. Die Navigation beendet ihn, ebenso ein Sprung mit dem Faden einer Anleitung (die hat ihren
  // eigenen Rückweg); ein weiterer Sprung ersetzt ihn.
  // Er gilt nur in Objekt und Zeitraum, in denen gesprungen wurde (`place`, Durchsicht S3): Danach ist die Seite eine
  // andere, und ein gleich beschrifteter Knopf dort wäre der falsche.
  const [trail, setTrail] = useState<{ tab: Tab; place: string; key: FocusKey | null; scrollY: number } | null>(null)
  // Objekt, Zeitraum und Neuaufbau der Seite, gesetzt weiter unten, wo alle drei bekannt sind.
  const placeRef = useRef('')
  // Der zuletzt gedrückte Knopf in `main` (Durchsicht S2), Ersatz für den Fokus, den Safari beim Klick nicht setzt.
  const pressedRef = useRef<Element | null>(null)
  useEffect(() => {
    const remember = (e: PointerEvent) => { pressedRef.current = pressedControl(e.target) }
    document.addEventListener('pointerdown', remember, true)
    return () => document.removeEventListener('pointerdown', remember, true)
  }, [])
  // Die gezeigte Seite und die Nummer des letzten „Zurück“ (Durchsicht K4): Ein Wiederherstellen, das noch sucht, hört auf,
  // sobald jemand weitergeht oder erneut zurückgeht.
  const tabRef = useRef(tab)
  tabRef.current = tab
  const backSeq = useRef(0)
  const navigateWith = useCallback(async (fromNav: boolean, target: NavTarget, f: JumpTarget | null = null, th?: GuideThreadState | null): Promise<boolean> => {
    const { tab: t, view } = splitTarget(target)
    if (t !== tab && hasOpenForm()) {
      const ok = await confirmLeave(leaveQuestion() ?? {
        title: 'Ungespeicherte Änderungen verwerfen?',
        message: `Auf dieser Seite ist ein Formular offen oder eine Änderung noch nicht gespeichert. Beim Wechsel zu „${tabLabel(t)}“ geht sie verloren.`,
        confirmLabel: 'Verwerfen',
        cancelLabel: 'Abbrechen',
        danger: true,
      })
      if (!ok) return false
    }
    // Der Ordner der Belege ist die Ansicht „Nach Kostenart“ der Unterlagen (#802)
    if (t === 'unterlagen' && view === 'ordner') setCategoryJump(true)
    setViewJump((j) => nextViewJump(j, t, view))
    if (fromNav || th !== undefined) setTrail(null)
    else if (t !== tab) {
      const main = document.querySelector('main')
      const active = document.activeElement
      const from = active && active !== document.body ? active : pressedRef.current
      setTrail({ tab, place: placeRef.current, key: focusKeyOf(from, main), scrollY: window.scrollY })
    }
    setTab(t, f, th)
    // Die Navigation behält ihren Fokus (der Knopf in der Seitenleiste bleibt stehen)
    if (!fromNav && t !== tab) setLostFocus((n) => n + 1)
    return true
  }, [tab, hasOpenForm, leaveQuestion, confirmLeave, setTab])
  const navigate = useCallback((target: NavTarget, f: JumpTarget | null = null, th?: GuideThreadState | null) => navigateWith(false, target, f, th), [navigateWith])
  // Die Navigation selbst (Seitenleiste, Menüblatt, untere Leiste) beendet den Faden.
  const navigateFromNav = useCallback((t: NavTarget) => navigateWith(true, t, null, null), [navigateWith])
  // „← Zurück zu …“: wie die Navigation (kein neuer Rückweg, der Faden bleibt), danach Höhe und Fokus von vorher. Die
  // Seite lädt erst; gesucht wird bis zu fünf Sekunden, dann steht der Fokus auf ihrem Titel.
  const backFromTrail = useCallback(async () => {
    if (!trail) return
    if (!(await navigateWith(true, trail.tab, null, undefined))) return
    const { tab: target, key, scrollY } = trail
    const seq = ++backSeq.current
    const started = Date.now()
    // Ohne Knopf (Sprung von außerhalb von `main`) zählt die Höhe, sobald die Seite ihren Titel zeigt (Durchsicht S2).
    const restore = () => {
      if (seq !== backSeq.current || tabRef.current !== target) return
      const main = document.querySelector('main')
      const el = key ? findByFocusKey(main, key) : null
      if (el) {
        window.scrollTo(0, scrollY)
        el.focus({ preventScroll: true })
      } else if (!key && document.querySelector('main h1')) {
        window.scrollTo(0, scrollY)
        focusPageTitle()
      } else if (Date.now() - started < 5000) window.setTimeout(restore, 50)
      else focusPageTitleIfLost()
    }
    window.setTimeout(restore, 0)
  }, [trail, navigateWith])
  // Nach dem Sprung aus der Anleitung steht der Fokus auf dem Titel der Zielseite (Durchsicht von PR 2, S1); `seq`
  // zählt die Sprünge, der Effekt läuft, wenn die neue Seite gezeichnet ist.
  const [titleFocus, setTitleFocus] = useState(0)
  useEffect(() => { if (titleFocus > 0) focusPageTitle() }, [titleFocus])
  // „Zu {Seite} →“ in einer Anleitung und „Nächster Schritt“ im Faden: auf die Seite des Schritts, mit dem Faden. Eine
  // neue Seite beginnt oben, nicht auf der Höhe, auf der die Anleitung stand. Aus der Leiste bleibt der Fokus dort.
  const followStep = useCallback(async (guide: GuideId, step: number, focusTitle = false): Promise<boolean> => {
    const s = GUIDES[guide].steps[step]
    const target = s ? guideStepTarget(s) : null
    if (!s?.page || !target) return false
    const page = s.page
    const done = await navigate(target, null, { guide, step })
    if (done && page !== tab) window.scrollTo(0, 0)
    if (done && focusTitle) setTitleFocus((n) => n + 1)
    return done
  }, [navigate, tab])
  // „Zurück zur Anleitung“: in die Hilfe, die die Anleitung öffnet und den Fokus auf den Schritt setzt.
  const [helpGuide, setHelpGuide] = useState<{ id: GuideId; step: number; seq: number } | null>(null)
  // Auch der Verweis im leeren Cockpit öffnet so eine Anleitung, ohne Schritt an ihrem Anfang (#447).
  const openGuide = useCallback((guide: GuideId, step = -1) => {
    void navigate('hilfe', null, null).then((done) => { if (done) setHelpGuide((h) => ({ id: guide, step, seq: (h?.seq ?? 0) + 1 })) })
  }, [navigate])
  const backToGuide = useCallback(() => {
    if (thread) openGuide(thread.guide, thread.step)
  }, [openGuide, thread])
  // „Leiste schließen“: Die Leiste verschwindet mit dem Knopf, der den Fokus hatte; ohne Ziel stünde er danach auf
  // <body>, und die Tabulatortaste begänne wieder oben in der Seitenleiste. Er geht deshalb an den Titel der Seite, der
  // dafür `tabIndex = -1` bekommt (Durchsicht von PR 2, K4).
  const closeThread = useCallback(() => {
    setThread(null)
    focusPageTitle()
  }, [])
  // „Mehr in ‚Hilfe & Begriffe‘ →“ aus einer Begriffserklärung (#346, Schritt 6): über `navigate`, also mit der
  // Rückfrage bei offenem Formular; die Hilfe rollt dann zum Begriff.
  const [helpTerm, setHelpTerm] = useState<{ id: TermId; seq: number } | null>(null)
  const openHelp = useCallback((id: TermId) => {
    void navigate('hilfe').then((done) => { if (done) setHelpTerm((h) => ({ id, seq: (h?.seq ?? 0) + 1 })) })
  }, [navigate])
  // Schließen oder Neuladen des Tabs mit offenem Formular: Der Browser fragt mit seinem eigenen Satz nach. Ebenso,
  // solange eine KI-Auswertung läuft oder wartet oder ein erkannter Zählerstand nicht übernommen ist (#490): Wartende
  // Belege sind noch nicht hochgeladen, die laufende bricht ab, und der Zählerstand steht nur im Browser.
  const evaluations = useEvaluationQueueStore()
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!hasOpenForm() && !evaluations?.unsaved()) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [hasOpenForm, evaluations])
  // Ausgewertet wird im Objekt, dem der Beleg zugedacht ist; ohne Zuordnung im gewählten.
  // Wechselt dabei das Objekt, hat dessen Rückfrage schon gefragt (die Seite wird ohnehin neu aufgestellt);
  // sonst fragt der Seitenwechsel.
  const goViaProperty = async (target: string | null | undefined, t: Tab, f: JumpTarget | null = null): Promise<boolean> => {
    if (target && target !== property?.id) {
      if (!(await switchProperty(target))) return false
      setTab(t, f)
      return true
    }
    return navigate(t, f)
  }
  // Fehler mit Ausweg (#487): ein gespeicherter Beleg im Eingang (ohne Position im Eingang, sonst im
  // Ordner), bzw. die Karte „KI-Belegauswertung“ der Einstellungen (#554)
  // Ein Beleg, der auf die andere Seite gehört (#802: ohne Position in den Eingang, sonst in den Ordner der Unterlagen)
  const toReceiptElsewhere = (target: NavTarget, file: string) => {
    void navigate(target).then((done) => { setReceiptFocus(done ? file : null) })
  }
  // „Mappe für die Abrechnung“ im Ordner eines Mietverhältnisses: im Objekt des Mietverhältnisses (Umschalten fragt wie
  // sonst nach), dann die Ansicht „Nach Kostenart“ mit aufgeklappter Belegmappe für Mieter
  const openTenantPack = async (propertyId: string) => {
    if (!(await goViaProperty(propertyId, 'unterlagen'))) return
    setCategoryJump(true)
    setPackJump(true)
  }
  // „Im Mietkonto öffnen“ an den Forderungen im Ordner des Mieters (#1083): im Objekt des Mietverhältnisses die Ansicht
  // „Zahlungen“ im Jahr der Forderungen (Durchsicht S1), wo die Karte „Sonstige Forderungen“ steht. Wie ein Treffer der
  // Suche: beim Kalenderobjekt ist das Jahr der Zeitraum, sonst das Kalenderjahr des Mietkontos.
  const openLedger = (propertyId: string, year: number, target: JumpTarget | null = null) => {
    const dest = properties.find((p) => p.id === propertyId)
    const calendar = dest !== undefined && isCalendarRules(rulesOf(dest))
    return jumpToPage({ via: 'page', propertyId, ...(calendar ? { period: calendarPeriod(year) } : {}), calendarYear: year, target: 'mietkonto:zahlungen', focus: target })
  }
  const openReceipt = (file: string) => {
    void navigate('eingang').then((done) => { if (done) setReceiptFocus(file) })
  }
  const openAiSettings = () => { void navigate('einstellungen', AI_SETTINGS_TARGET) }
  // Ein Zählerfoto, dessen Ablesen gescheitert ist: die Ablesung von Hand auf der Seite Zähler
  const openMeters = () => { void navigate('zaehler') }
  // „Position öffnen“ aus Eingang oder Ordner der Belege: Die zeigen alle Objekte, die Seite Kosten nur das
  // gewählte. Gehört die Position zu einem anderen, wird erst umgeschaltet, wie oben.
  // Ebenso der Zeitraum: Die Kostenliste zeigt nur den gewählten, das Formular gehörte sonst zu einer Position, die
  // darunter nicht steht (Ordner mit „Belege aller Jahre zeigen“).
  const openCostItem = async (item: CostItem) => {
    const target: JumpTarget = { kind: 'costItem', id: item.id }
    if (item.period !== periodKeyNow && properties.some((p) => p.id === item.propertyId)) {
      if (await switchTo(item.propertyId, item.period)) setTab('kosten', target)
      return
    }
    await goViaProperty(item.propertyId, 'kosten', target)
  }
  // „Druckansicht“ eines Eintrags „von Mietfuchs“ (#802): in Objekt und Zeitraum des Eintrags (Durchsicht), ohne Zeitraum
  // wie bisher der gewählte; der Wechsel fragt wie sonst nach.
  const openGenerated = async (g: GeneratedTarget) => {
    if (g.period !== null && (g.period !== periodKeyNow || (g.propertyId !== null && g.propertyId !== property?.id))) {
      if (await switchTo(g.propertyId ?? undefined, g.period)) setTab(g.tab, g.focus)
      return
    }
    await goViaProperty(g.propertyId, g.tab, g.focus)
  }
  // „Von Hand erfassen“ an einem gespeicherten Beleg (#490 PR 3, #487 Teil 2): auf die Seite Kosten, in Objekt und Zeitraum
  // des Belegs (ein Beleg ohne Zuordnung bleibt im gewählten), und dort das Formular „Kostenposition anlegen“ mit dem Beleg.
  // Wechselt dabei das Objekt oder der Zeitraum, hat dessen Rückfrage schon gefragt; sonst fragt der Seitenwechsel.
  const switchTo = useSwitchTo()
  const toastShell = useToast()
  const [receiptStart, setReceiptStart] = useState<ReceiptStart | null>(null)
  const openNewCostItem = async (u: ReceiptStart) => {
    const there = placeOf(u, { propertyId: properties.length > 1 ? property?.id ?? null : null, year: periodYear, period: property ? { key: periodKeyNow, rules: rulesOf(property) } : null })
    const otherProperty = there?.propertyId ?? null
    const dest = properties.find((p) => p.id === (otherProperty ?? property?.id))
    // Gehört der Beleg einem Objekt, das es nicht mehr gibt, nicht still ins gewählte (Durchsicht K1)
    if (there && !dest) {
      toastShell(`„${u.originalName || u.file}“ gehört zu einem Objekt, das es nicht mehr gibt. Ordnen Sie ihn im Eingang einem Objekt zu.`, 'error')
      return
    }
    // In den Zeitraum mit dem Rechnungsdatum, sonst in den der Seite (#985, Durchsicht S2, `receiptPeriodKey`)
    const key = dest ? receiptPeriodKey(rulesOf(dest), u, otherProperty === null ? periodNow : null) : null
    if (dest && key !== null && (otherProperty !== null || key !== periodKeyNow)) {
      if (!(await switchTo(otherProperty ?? undefined, key))) return
      setTab('kosten')
      setReceiptStart(u)
      return
    }
    if (await navigate('kosten')) setReceiptStart(u)
  }
  // „Kostenposition anlegen“ aus einer Arbeit (Praxisrunde B zu #801): auf die Seite Kosten, in den Zeitraum, in dem der Tag
  // der Arbeit liegt (ein Satz im Formular sagt den Wechsel), dort das Formular vorbelegt; zurück ins Fenster der Arbeit
  // bzw. des Schadens über ein Sprungziel.
  const [workStart, setWorkStart] = useState<WorkInvoiceStart | null>(null)
  const openWorkInvoice = async (start: WorkInvoiceStart) => {
    // Die Erstattung zählt im Jahr des Eingangs, nicht im Jahr der Arbeit (Durchsicht S4)
    const target = property ? invoicePeriod(rulesOf(property), invoiceTargetDay(start, localToday())) : null
    if (target && target.key !== periodKeyNow) {
      if (!(await switchTo(undefined, target.key))) return
      setTab('kosten')
      setWorkStart({ ...start, periodNote: invoicePeriodNote(periodLabelNow, target.label, start.refund) })
      return
    }
    if (await navigate('kosten')) setWorkStart(start)
  }
  // Die Akte eines Mietverhältnisses (#1168), von jeder Seite und aus der Suche; ihre Zeilen führen in das Objekt und Jahr
  // des Eintrags. Das Fenster ist beim Sprung schon zu, der Fokus geht wie bei der Suche an das Ziel.
  const [tenancyFile, setTenancyFile] = useState<FileTarget | null>(null)
  const jumpFromFile = async (propertyId: string | null, j: FileJump) => {
    const dest = properties.find((p) => p.id === propertyId)
    const calendar = dest !== undefined && isCalendarRules(rulesOf(dest))
    const done = await jumpToPage({ via: 'page', propertyId, ...(j.year !== undefined ? { ...(calendar ? { period: calendarPeriod(j.year) } : {}), calendarYear: j.year } : {}), ...(j.period !== undefined ? { period: j.period } : {}), target: j.target, focus: j.focus })
    if (done) focusPageTitleIfLost()
  }
  // Ein Treffer der globalen Suche (#1060): dieselben Wege wie „Hier beheben →“ und „Position öffnen“. Liegt er in einem
  // anderen Objekt (oder Zeitraum), wird erst gewechselt (mit Rückfrage bei offenem Formular) und der Wechsel gesagt.
  // Der Fokus geht nicht an den Knopf „Suchen …“ zurück, sondern an das Ziel bzw. den Titel der Seite.
  const openSearchHit = async (item: SearchItem) => {
    // Die Akte ist ein Fenster über der Seite: kein Wechsel, und der Fokus kehrt beim Schließen zum Auslöser zurück
    const file = jumpOf(item)
    if ((file.via === 'tenancyFile' || file.via === 'unitFile' || file.via === 'propertyFile') && hasProperty(file.propertyId)) { setTenancyFile(file); return }
    // Der Knopf hat den Fokus vom Fenster zurückbekommen; ohne ihn findet `focusPageTitleIfLost` den Titel. Bricht der
    // Wechsel ab (Rückfrage bei offenem Formular), geht er an den Knopf zurück (Durchsicht des Zweigs).
    const trigger = document.activeElement instanceof HTMLElement && !focusLost(document.activeElement) ? document.activeElement : null
    trigger?.blur()
    const done = await jumpToSearchHit(item)
    // Stand der Fokus noch im geschlossenen Fenster, gibt es keinen Auslöser: dann der Knopf „Suchen …“ (Durchsicht)
    if (!done) (trigger ?? document.querySelector<HTMLElement>('button[aria-keyshortcuts~="Control+K"], button[aria-haspopup="dialog"][aria-label="Suchen"]'))?.focus()
    // Auch auf der schon offenen Seite (dort zählt `navigate` keinen verlorenen Fokus)
    else focusPageTitleIfLost()
  }
  const hasProperty = (propertyId: string | null | undefined): boolean => !propertyId || properties.some((p) => p.id === propertyId)
  const propertyGone = (propertyId: string | null | undefined): boolean => {
    if (hasProperty(propertyId)) return false
    toastShell('Das Objekt dieses Treffers gibt es nicht mehr.', 'error')
    return true
  }
  const jumpToSearchHit = async (item: SearchItem): Promise<boolean> => {
    const j = jumpOf(item)
    if (j.via === 'tenancyFile' || j.via === 'unitFile' || j.via === 'propertyFile') {
      if (propertyGone(j.propertyId)) return false
      setTenancyFile(j)
      return true
    }
    if (j.via === 'receipt') { openReceipt(j.file); return true }
    if (j.via === 'document') {
      if (!(await navigate('unterlagen'))) return false
      setDocumentJump(j.id)
      return true
    }
    if (j.via === 'guide') { openGuide(j.id); return true }
    if (j.via === 'term') { openHelp(j.id); return true }
    return jumpToPage(j)
  }
  // In Objekt, Zeitraum und Kalenderjahr eines Ziels, dann auf die Seite: für Treffer der Suche und „Im Mietkonto öffnen“
  // an den Forderungen im Ordner des Mieters (#1083).
  const jumpToPage = async (j: Extract<SearchJump, { via: 'page' }>): Promise<boolean> => {
    if (propertyGone(j.propertyId)) return false
    const dest = j.propertyId ? properties.find((p) => p.id === j.propertyId) : undefined
    const other = dest && dest.id !== property?.id ? dest : null
    const period = j.period !== undefined && (other || j.period !== periodKeyNow) ? j.period : undefined
    if (other || period !== undefined) {
      if (!(await switchTo(other?.id, period))) return false
      if (other) toastShell(`Objekt gewechselt: „${propertyName(other)}“`, 'info')
    }
    if (j.calendarYear !== undefined) setCalendarYear(j.calendarYear)
    return navigate(j.target, j.focus)
  }
  const backToWork = (start: WorkInvoiceStart) => {
    void navigate('wartung', start.damageId ? { kind: 'damage', id: start.damageId } : { kind: 'work', id: start.workId })
  }
  // Ein Eingang für die Belege (#765, Punkt 5): Dateien, die man auf die Seite Kosten zieht, gehen in den Eingang der Seite
  // Belege und werden dort abgelegt wie über dessen Ablage. Lehnt der Wechsel ab (offenes Formular), sagt es ein Satz.
  const [incomingFiles, setIncomingFiles] = useState<{ files: File[]; seq: number } | null>(null)
  const dropToInbox = async (files: File[]) => {
    if (await navigate('eingang')) setIncomingFiles((x) => ({ files, seq: (x?.seq ?? 0) + 1 }))
    else toastShell(INBOX_DROP_REFUSED, 'error')
  }
  const update = useUpdateStatus(settings)
  // Die Anmeldung (#528): „Abmelden“ nur mit Sitzung, der Hinweis im Übergang
  const access = useAccess()
  const signOut = async () => {
    if (hasOpenForm()) {
      const ok = await confirmLeave(leaveQuestion() ?? {
        title: 'Ungespeicherte Änderungen verwerfen?',
        message: 'Auf dieser Seite ist ein Formular offen oder eine Änderung noch nicht gespeichert. Beim Abmelden geht sie verloren.',
        confirmLabel: 'Verwerfen',
        cancelLabel: 'Abbrechen',
        danger: true,
      })
      if (!ok) return
    }
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } catch (e) {
      toastShell(errorText(e), 'error')
      return
    }
    broadcastAccess('signedOut')
    await access?.reload()
  }
  const propertyId = property?.id
  // Die Zahl am Eintrag „Eingang“ (#991, Schritt 5): was dort für Objekt und Zeitraum ansteht, dieselbe Zahl wie auf der
  // Seite. Hier, außerhalb des je Objekt neu aufgestellten Fragments; neu gefragt bei jedem Seitenwechsel, denn Belege
  // ändern sich auf den Seiten. Die Seiten Kosten und Eingang bekommen sie über `InboxCountsContext`.
  const inbox = useSharedInboxCounts(propertyId, periodYear, periodKeyNow, tab)
  const inboxCount = inbox.fresh ? inbox.counts.total : 0
  // Ab dem zweiten Objekt wählt das Cockpit zwischen diesem Objekt und allen (#700); ein Objektwechsel zeigt das Objekt.
  const cockpitView = useCockpitView(propertyId)
  // Das zuletzt gewählte Objekt, für den Reihenfolge-Schutz in reload (#145)
  const currentProperty = useRef(propertyId)
  currentProperty.current = propertyId

  // Die Seite Heizkosten erscheint erst mit einer Heizanlage (Heizung PR 6, Entwurf 11.4). Neu
  // gefragt wird bei jedem Seitenwechsel, so erscheint sie, sobald die Anlage in den Stammdaten
  // angelegt ist; `reload` lädt sie mit, damit sie schon in den Stammdaten erscheint.
  // Die Liste selbst braucht „Passend zu Ihrem Bestand“ in der Hilfe (#488, Teil 4).
  const [heatingPlants, setHeatingPlants] = useState<HeatingPlant[]>([])
  // Für welches Objekt die Liste geladen ist, wie `unitsFor`: Nach einem Objektwechsel stünden die Vorschläge der Hilfe
  // sonst kurz ohne Heizung da und sprängen, sobald die Anlagen kommen (Integrationsdurchsicht von #488).
  const [plantsFor, setPlantsFor] = useState<string | null>(null)
  const hasHeatingPlant = heatingPlants.length > 0

  // Wohnungen und Mietverhältnisse des gewählten Objekts (#92). Solange die Objekte noch nicht
  // geladen sind, wird gewartet: Ohne Angabe gälte auf dem Server bei mehreren Objekten keins.
  const loadStock = useCallback(async (signal: AbortSignal) => {
    // Die Heizanlagen gehören zum Bestand (Systemprüfung): Nach dem Einrichten der Heizung in den Stammdaten und nach
    // einem Rücksprung im Verlauf stimmt sonst die Navigation nicht, bis man die Seite wechselt. Scheitert nur ihre
    // Abfrage, bleibt die Liste, wie sie ist.
    const [u, t, s, , h] = await Promise.all([
      propertyId ? api<Unit[]>(withProperty('/api/units', propertyId), { signal }) : Promise.resolve([]),
      propertyId ? api<Tenancy[]>(withProperty('/api/tenancies', propertyId), { signal }) : Promise.resolve([]),
      api<Settings>('/api/settings', { signal }),
      reloadProperties(),
      propertyId ? api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId), { signal }).catch((e: unknown) => { if (signal.aborted) throw e; return null }) : Promise.resolve([]),
    ])
    // Wechselt das Objekt schnell hin und her (A → B → A), kann die Antwort für B nach der für A
    // ankommen. Sie gilt dann nicht mehr, sonst stünden Wohnungen von B unter A.
    if (signal.aborted || currentProperty.current !== propertyId) return
    setUnits(u)
    setUnitsFor(propertyId ?? null)
    if (propertyId) setUnitCounts((c) => ({ ...c, [propertyId]: u.length }))
    setTenancies(t)
    setSettings(s)
    if (h) {
      setHeatingPlants((prev) => keepIfEqual(prev, h))
      setPlantsFor(propertyId ?? null)
    }
  }, [propertyId, reloadProperties])

  // Der Bestand der Schale (#758, useLoad): bis er da ist, steht „Lade …“ statt einer Seite, die Wohnungen vermisst, und
  // nach einem Fehler der Satz mit „Erneut versuchen“ statt einer leeren oder falsch leeren Seite.
  const { state: stockState, retry: retryStock, reload } = useLoad(loadStock)

  // Nach der Anmeldung im Dialog (#528): Was beim Laden am 401 scheiterte, steht sonst leer da. Ohne offenes Formular wird
  // die Seite neu eingehängt und der Bestand neu geladen; mit offenem Formular bleibt alles stehen, wie der Dialog sagt.
  const [remount, setRemount] = useState(0)
  const place = `${propertyId ?? ''}:${periodKeyNow}:${remount}`
  placeRef.current = place
  // Nach einem Sprung den Fokus auf den Titel. Wechselt er zugleich Objekt oder Zeitraum („Bearbeiten“ in einem Bericht, #1145), ist
  // die neue Seite bis zum geladenen Bestand `inert` und nimmt keinen Fokus an: deshalb noch einmal danach. Steht er irgendwo, geschieht
  // nichts.
  const canFocus = tab === 'hilfe' || isFresh(stockState)
  useEffect(() => { if (lostFocus > 0 && canFocus) focusPageTitleIfLost() }, [lostFocus, canFocus])
  useEffect(() => onSignedInAgain(() => {
    if (hasOpenForm()) return
    setRemount((n) => n + 1)
    retryStock()
  }), [hasOpenForm, retryStock])

  useEffect(() => {
    if (!propertyId) {
      setHeatingPlants((prev) => keepIfEqual(prev, []))
      setPlantsFor(null)
      return
    }
    let current = true
    const loaded = (list: HeatingPlant[]) => {
      if (!current) return
      setHeatingPlants((prev) => keepIfEqual(prev, list))
      setPlantsFor(propertyId)
    }
    api<HeatingPlant[]>(withProperty('/api/heating-plants', propertyId))
      .then(loaded)
      .catch(() => loaded([]))
    return () => { current = false }
  }, [propertyId, tab])

  // Der Bestand für „Passend zu Ihrem Bestand“: das gewählte Objekt mit seinen Wohnungen, Mietverhältnissen und
  // Heizanlagen im gewählten Zeitraum. Solange Wohnungen oder Anlagen eines anderen Objekts geladen sind, keiner; und
  // nur auf der Hilfe, sonst braucht ihn niemand.
  const helpStock = useMemo<HelpStock | null>(() => (tab === 'hilfe' && property && unitsFor === property.id && plantsFor === property.id ? {
    properties, property, units, tenancies, plants: heatingPlants,
    period: { from: periodNow.from, to: periodNow.to, label: periodLabelNow, calendar: periodCalendar },
  } : null), [tab, properties, property, unitsFor, plantsFor, units, tenancies, heatingPlants, periodNow, periodLabelNow, periodCalendar])

  // Die globale Suche (#1060, components/SearchDialog.tsx, globalSearch.ts): Strg+K bzw. ⌘K und „/“ öffnen das Fenster,
  // solange kein Dialog offen ist; nicht, solange der Umzug angeboten ist (dann gibt es nichts zu finden).
  const [searchOpen, setSearchOpen] = useState(false)
  // Hatte vor dem Öffnen mit der Taste nichts den Fokus, stünde er danach auf <body>
  const closeSearch = () => { setSearchOpen(false); requestAnimationFrame(() => focusPageTitleIfLost()) }
  const [documentJump, setDocumentJump] = useState<string | null>(null)
  const documentJumpDone = useCallback(() => setDocumentJump(null), [])
  const setCalendarYear = useSetCalendarYear()
  const searchable = relocation === 'none'
  // Im Layout-Effekt, also im selben Schritt, in dem die Seitenleiste erscheint: Ein passiver Effekt liefe erst danach, und
  // ein Strg+K, sobald der Knopf zu sehen ist, ginge verloren (auf langsamen Rechnern spürbar; Befund aus der CI).
  useLayoutEffect(() => {
    if (!searchable) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      const inField = t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select') !== null)
      const dialogOpen = document.querySelector('dialog[open]') !== null || (t instanceof HTMLElement && t.closest('[role$="dialog"]') !== null)
      if (!opensSearch(e, { inField, dialogOpen })) return
      e.preventDefault()
      setSearchOpen(true)
    }
    // Am Fenster, nicht am Dokument: Der Lauscher der Hilfe am Dokument läuft so vorher und nimmt „/“ für ihr Feld.
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [searchable])
  const periodLabelOf = useCallback((pid: string | null, key: string): string => {
    const p = properties.find((x) => x.id === pid) ?? property
    const k = parsePeriodKey(key)
    const per = p && k ? periodOfKey(rulesOf(p), k) : null
    return per ? periodLabel(per) : key
  }, [properties, property])

  // Ein Bericht nennt im Kopf am Handy, was er zeigt (pageContext.tsx)
  const [viewContext, setViewContext] = useState<string | null>(null)
  const contextLine = [property ? propertyName(property) : null, periodLabelNow].filter(Boolean).join(' · ')

  const clearNoticeFocus = useCallback(() => setFocusNoticeFor(null), [setFocusNoticeFor])

  if (stopped) return <Stopped />

  const emptyNotice = emptyPropertyNotice({
    properties, property, previousId, unitsFor, unitCount: units.length,
    previousUnitCount: previousId ? unitCounts[previousId] ?? null : null, dismissed: dismissedNotices,
  })
  const dismissNotice = (id: string) => setDismissedNotices((d) => {
    const next = [...d, id]
    writeDismissedNotices(next)
    return next
  })

  // Der Name steht am Knopf selbst (#142). Er beginnt mit dem sichtbaren Text, damit Sprachsteuerung den Knopf am Rechner
  // findet.
  const themeButton = (
    <button className="theme-toggle" onClick={cycle} title="Design wechseln (System / Hell / Dunkel)" aria-label={`Design: ${THEME_LABELS[choice]} – wechseln (System / Hell / Dunkel)`}>
      🌗 <span>Design: {THEME_LABELS[choice]}</span>
    </button>
  )

  // Der Inhalt der Seitenleiste, am Rechner als Leiste, am Handy im Menüblatt (#346, Schritt 9):
  // dieselbe Navigation aus nav.ts, dieselbe Auswahl von Objekt und Zeitraum. Im Blatt (`close`
  // gesetzt) schließt die Wahl einer Seite es; der Hinweis auf ein Update fehlt dort, aktualisiert wird
  // am Rechner.
  const sidebar = (close: (() => void) | null) => {
    // Objekt und Zeitraum wechseln im Blatt, ohne es zu schließen, wie in der Seitenleiste: Mit den
    // Pfeiltasten sendet ein Auswahlfeld bei jedem Schritt `change`, und ein Blatt, das sich dabei
    // schlösse, ließe nur den nächsten Eintrag erreichen. Eine Rückfrage (offenes Formular) liegt seit
    // #346 Schritt 1 im Top-Layer über dem Blatt; es bleibt dafür offen, und nach Abbrechen steht man,
    // wo man war. Eine Seite im Blatt schließt es, sobald der Wechsel feststeht.
    return (
    <>
      <div className="logo">
        <FoxLogo size={30} />
        <div className="logo-text">
          Mietfuchs
          <small>{property?.name || 'Nebenkosten im Griff'}</small>
        </div>
        {close && <button type="button" className="sheet-close" aria-label="Menü schließen" onClick={close}>✕</button>}
      </div>

      {/* Die globale Suche (#1060) unter dem Logo, über der Wahl des Objekts; im Menüblatt schließt erst das Blatt */}
      <button type="button" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
        className="mx-0.5 mb-3 border border-line bg-card text-s text-muted hover:text-text"
        onClick={() => { close?.(); setSearchOpen(true) }}>
        <NavIcon name="search" />
        <span className="flex-1">Suchen …</span>
        <kbd aria-hidden="true" className="rounded-s border border-line px-1 text-xs font-normal">{shortcutLabel(typeof navigator === 'undefined' ? '' : navigator.platform)}</kbd>
      </button>

      {/* Oben statt im Fuß: Der Fuß liegt auf kleinen Bildschirmen und langen Seiten
          außer Sicht. */}
      {/* Im Programmfenster unter Windows der Hinweis des Fensters (#517), sonst der des Servers; nie beide */}
      {!close && update.updater?.owner === 'window' && <UpdaterReadyHint updates={update.updater} />}
      {!close && serverHintAllowed(update.updater?.owner ?? 'server', update.updater?.state ?? null) && update.status && hintVisible(update.status, settings) && (
        <UpdateHint status={update.status} onDismissed={reload} onShowGuide={() => void navigate('einstellungen', UPDATE_GUIDE_TARGET)} />
      )}

      {/* Das „+“ öffnet dasselbe Fenster wie die Karte „Weitere Objekte“; am Handy schließt erst das Menüblatt. */}
      <PropertySwitcher properties={properties} value={propertyId} onChange={(id) => void switchProperty(id)}
        onCreate={openNewProperty ? () => { close?.(); openNewProperty() } : undefined} className="px-2.5 pb-3" />

      <PeriodSelect className="px-2.5 pb-3" />

      {navFor(hasHeatingPlant).map((group, gi) => (
        <div key={gi} className={group.foot ? 'nav-group nav-foot' : group.divider ? 'nav-group nav-divider' : 'nav-group'}>
          {group.section && <div className="nav-section">{group.section}</div>}
          {group.items.map((it) => (
            <button key={it.id} className={tab === it.id ? 'active' : ''} aria-current={tab === it.id ? 'page' : undefined}
              onClick={() => { void navigateFromNav(it.id).then((done) => { if (done) close?.() }) }}>
              <NavIcon name={it.icon} /> {it.label}
              {it.id === 'eingang' && inboxCount > 0 && (
                <span className="nav-count"><span aria-hidden="true">{inboxCount}</span><span className="sr-only">, {inboxCount} offen</span></span>
              )}
            </button>
          ))}
        </div>
      ))}

      <div className="foot nav-foot-follow">
        {/* Im Programmfenster, solange der Zugriff aus dem Heimnetz an ist (#517, K5); führt zur Karte in den Einstellungen */}
        {/* Im Programmfenster, solange es mit einem Mietfuchs im Heimnetz verbunden ist (#528); führt zur Karte in den Einstellungen */}
        {remote && <RemoteHint bridge={remote} onOpen={() => { void navigateFromNav('einstellungen:zugang').then((done) => { if (done) close?.() }) }} />}
        {network && <NetworkHint bridge={network} onOpen={() => { void navigateFromNav('einstellungen:zugang').then((done) => { if (done) close?.() }) }} />}
        {/* Im Übergang (#528, Stufe A): ohne Passwort im Netz erreichbar; führt zur Karte „Anmeldung“ */}
        {showsTransitionHint(access?.info ?? null) && <AccessHint onOpen={() => { void navigate('einstellungen', ACCESS_TARGET, null).then((done) => { if (done) close?.() }) }} />}
        {themeButton}
        {showsSignOut(access?.info ?? null) && <button type="button" className="theme-toggle" onClick={() => void signOut()}><span aria-hidden="true">⎋</span> Abmelden</button>}
        {canQuit(update.status) && <QuitButton onQuit={() => setStopped(true)} />}
      </div>
    </>
    )
  }

  // Beim ersten Start im Fenster, solange der Umzug angeboten ist (Praxistest A): keine Navigation, die nichts bewirkt,
  // und kein „Cockpit · Ohne Namen“; nur das Logo mit „Mietfuchs einrichten“, Design und Beenden
  const setup = relocation === 'offered'
  const quit = canQuit(update.status) ? <QuitButton onQuit={() => setStopped(true)} /> : null

  return (
    <InboxCountsContext.Provider value={inbox}>
    <TermHelp.Provider value={openHelp}>
    <TenancyFileHost target={tenancyFile} onTarget={setTenancyFile} onJump={(propertyId, j) => void jumpFromFile(propertyId, j)}>
      {setup ? (mobile ? (
        <header className="mobile-head no-print pl-4 sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-sidebar">
          <FoxLogo size={26} />
          <div className="text-base font-strong text-text">Mietfuchs einrichten</div>
        </header>
      ) : (
        <aside className="sidebar">
          <div className="logo">
            <FoxLogo size={30} />
            <div className="logo-text">
              Mietfuchs
              <small>Mietfuchs einrichten</small>
            </div>
          </div>
          {/* Ein bereitliegendes Update auch vor der Willkommensfrage (Update-Probe an #563): Das Fenster aktualisiert
              sich, ehe Daten da sind. Der Hinweis des Servers führt in die Einstellungen und fehlt hier deshalb. */}
          {update.updater?.owner === 'window' && <UpdaterReadyHint updates={update.updater} />}
          <div className="foot">
            {themeButton}
            {quit}
          </div>
        </aside>
      )) : mobile ? (
        <MobileNav tab={tab} context={contextLine} shown={viewContext ?? contextLine} onNavigate={(t) => void navigateFromNav(t)} onSearch={() => setSearchOpen(true)} sheet={(close) => <nav className="sidebar" aria-label="Hauptnavigation">{sidebar(close)}</nav>} />
      ) : (
        <nav className="sidebar" aria-label="Hauptnavigation">{sidebar(null)}</nav>
      )}
      {/* Eingehängt nur, solange offen: Jedes Öffnen beginnt mit leerem Feld, und zu ist kein Dialog im Dokument */}
      {searchable && searchOpen && (
        <WindowErrorBoundary open onClose={() => setSearchOpen(false)}>
        <SearchDialog open property={property ? { id: property.id, name: propertyName(property) } : null}
          multiProperty={properties.length > 1} hasHeatingPlant={hasHeatingPlant} periodLabelOf={periodLabelOf}
          onClose={closeSearch} onOpen={(item) => void openSearchHit(item)} />
        </WindowErrorBoundary>
      )}
      <main>
        {/* Was beim Start mit den Daten geschehen ist (#55). Auf jeder Seite, damit die Meldung
            nicht davon abhängt, wo der Nutzer gerade ist. */}
        <DatabaseNotice onClosed={setDatabaseClosed} quit={canQuit(update.status) ? <QuitButton className="btn secondary" onQuit={() => setStopped(true)} /> : null} />
        {newerStock && <NewerStock newer={newerStock} onDismissed={() => setNewerStock(null)} />}
        {arrival && relocation === 'none' && !databaseClosed && <Arrival arrival={arrival} onClose={() => setArrival(null)} />}
        {/* Nach dem Wechsel in ein leeres Objekt (#157), ebenfalls auf jeder Seite: Leere Seiten
            sähen sonst aus, als wären die Daten weg. */}
        {emptyNotice && (
          <PropertyNotice
            current={emptyNotice.current}
            previous={emptyNotice.previous}
            previousHadUnits={emptyNotice.previousHadUnits}
            focus={focusNoticeFor === propertyId}
            onFocused={clearNoticeFocus}
            onBack={() => void switchProperty(emptyNotice.previous.id)}
            onSetUp={tab === 'stammdaten' ? undefined : () => void navigate('stammdaten', NEW_UNIT_TARGET)}
            onDismiss={() => propertyId && dismissNotice(propertyId)}
          />
        )}
        {/* Je Objekt und Jahr neu aufgestellt (#145, Durchsicht zu #141): Formulare und
            Zwischenstände einer Seite gehören zu dem Objekt und Jahr, in dem sie entstanden sind. Die
            Warteschlange der KI-Auswertung liegt darüber (App), sie überlebt den Wechsel (#490). */}
        {trail && trail.place === place && (
          <nav aria-label="Rückweg" className="no-print mb-3 flex items-center gap-1">
            <button type="button" className="btn ghost small" onClick={() => void backFromTrail()}><span aria-hidden="true">← </span>Zurück zu „{tabLabel(trail.tab)}“</button>
            <button type="button" className="btn ghost small" aria-label="Rückweg ausblenden" onClick={() => { setTrail(null); focusPageTitle() }}>✕</button>
          </nav>
        )}
        <Fragment key={`${propertyId ?? ''}:${periodKeyNow}:${remount}`}>
        <SheetLandlordProvider settings={settings}>
        {/* Wirft die Seite beim Zeichnen (#1134), bleiben Seitenleiste und Kopf; Wechsel von Seite, Objekt und Zeitraum setzt zurück */}
        <PageErrorBoundary resetKey={tab} place={tabLabel(tab)} onRetry={() => setLostFocus((n) => n + 1)}>
        <ViewJumpProvider value={viewJump} onDone={viewJumpDone}>
        {/* Solange der Umzug angeboten ist, auf jeder Seite (Durchsicht D4): Eine Eingabe dazwischen machte ihn unmöglich */}
        {relocation === 'offered' && <Umzug onFresh={() => setRelocation('none')} />}
        {relocation === 'none' && relocationManual && <Umzug manual onClose={() => setRelocationManual(false)} />}
        {relocation === 'none' && !relocationManual && (!databaseClosed || tab === 'hilfe') && <>
        {tab !== 'hilfe' && <LoadGate state={stockState} retry={retryStock} what="Ihre Wohnungen und Einstellungen">
        {tab === 'cockpit' && (
          <Cockpit units={units} tenancies={tenancies} settings={settings} updateStatus={update.status} updateDownloads={update.updater?.owner === 'window'} consentHeld={arrival !== null} reload={reload} onNavigate={(t, f) => void navigate(t, f ?? null)} onOpenGuide={(id) => openGuide(id)} overview={cockpitView} />
        )}
        {tab === 'stammdaten' && (
          <Stammdaten units={units} tenancies={tenancies} settings={settings} reload={reload} focus={focus} onFocusDone={clearFocus} onNavigate={(t, f) => void navigate(t, f ?? null)} />
        )}
        {tab === 'kosten' && <KostenReiter onNavigate={(t) => void navigate(t)} units={units} settings={settings} tenancies={tenancies} focus={focus} onFocusDone={clearFocus} onOpenSettlement={() => void navigate('abrechnung')}
          receiptStart={receiptStart} onReceiptStartDone={() => setReceiptStart(null)}
          workStart={workStart} onWorkStartDone={() => setWorkStart(null)} onBackToWork={backToWork} onOpenInbox={() => void navigate('eingang')} onDropToInbox={(files) => void dropToInbox(files)} />}
        {tab === 'mietkonto' && <MietkontoReiter focus={focus} onFocusDone={clearFocus} onNavigate={(t, f) => void navigate(t, f ?? null)} settings={settings} onStockChanged={() => void reload().catch(() => {})} />}
        {tab === 'zaehler' && <Zaehler units={units} focus={focus} onFocusDone={clearFocus} onOpenSettlement={() => void navigate('abrechnung')} onOpenAiSettings={openAiSettings} />}
        {tab === 'eingang' && <Eingang units={units} settings={settings} onNavigate={(t, f) => void navigate(t, f ?? null)}
          onOpenItem={(item) => void openCostItem(item)} onOpenAiSettings={openAiSettings} onOpenMeters={openMeters} onNewCostItem={(u) => void openNewCostItem(u)}
          onElsewhere={(_, file) => toReceiptElsewhere('unterlagen:ordner', file)} focusFile={receiptFocus} onOpenReceipt={openReceipt}
          focusAssessment={assessmentFocus} onOpenAssessment={setAssessmentFocus} onFocusDone={() => { setReceiptFocus(null); setAssessmentFocus(null) }}
          incoming={incomingFiles} onIncomingDone={() => setIncomingFiles(null)} />}
        {tab === 'abrechnung' && (
          <Abrechnung settings={settings} units={units} tenancies={tenancies} reload={reload} onNavigate={(t, f) => void navigate(t, f ?? null)} focus={focus} onFocusDone={clearFocus} />
        )}
        {tab === 'heizkosten' && <Heizkosten units={units} tenancies={tenancies} onTenanciesChanged={reload} onOpenReceipt={openReceipt} onOpenAiSettings={openAiSettings}
          focus={focus} onFocusDone={clearFocus} onNavigate={(t, f) => void navigate(t, f ?? null)} />}
        {tab === 'steuer' && <Steuer settings={settings} units={units} tenancies={tenancies} onNavigate={(t, f) => void navigate(t, f ?? null)} focus={focus} onFocusDone={clearFocus} />}
        {tab === 'berichte' && <MobileContextSetter value={setViewContext}><Berichte units={units} tenancies={tenancies} settings={settings} onNavigate={(t, f) => void navigate(t, f ?? null)} /></MobileContextSetter>}
        {tab === 'wartung' && <Wartung units={units} tenancies={tenancies} settings={settings} plants={heatingPlants} focus={focus} onFocusDone={clearFocus} onNavigate={(t, f) => void navigate(t, f ?? null)}
          onInvoice={(start) => void openWorkInvoice(start)} onOpenClaim={(propertyId, year) => void openLedger(propertyId, year, TENANT_CLAIMS_TARGET)} onOpenAiSettings={openAiSettings} />}
        {tab === 'unterlagen' && <Unterlagen onOpenInbox={() => void navigate('eingang')} onOpenItem={(item) => void openCostItem(item)}
          categoryJump={categoryJump} onCategoryJumpDone={categoryJumpDone} onOpenPack={(id) => void openTenantPack(id)}
          onOpenGenerated={(g) => void openGenerated(g)}
          onOpenRecord={(propertyId, f) => void goViaProperty(propertyId, 'wartung', f)}
          onOpenLedger={(propertyId, year) => void openLedger(propertyId, year)}
          documentJump={documentJump} onDocumentJumpDone={documentJumpDone}
          categoryView={(
            <Belege view="ordner" units={units} settings={settings} onNavigate={(t, f) => void navigate(t, f ?? null)} onOpenItem={(item) => void openCostItem(item)}
              focusFile={receiptFocus} onOpenReceipt={openReceipt} onElsewhere={(_, file) => toReceiptElsewhere('eingang', file)}
              onOpenAssessment={(file) => void navigate('eingang').then((ok) => { if (ok) setAssessmentFocus(file) })}
              onFocusDone={() => { setReceiptFocus(null); setAssessmentFocus(null) }} openPack={packJump} onPackOpened={packJumpDone} />
          )} />}
        {tab === 'einstellungen' && settings && (
          <Einstellungen settings={settings} reload={reload} update={update} focus={focus} onFocusDone={clearFocus} onReverted={reload} onOpenRelocation={() => { setRelocationManual(true); window.scrollTo(0, 0) }} />
        )}
        </LoadGate>}
        {tab === 'hilfe' && <Hilfe onFollow={(g, step) => void followStep(g, step, true)} focusTerm={helpTerm} onFocusTermDone={() => setHelpTerm(null)}
          openGuide={helpGuide} onOpenGuideDone={() => setHelpGuide(null)} stock={helpStock} />}
        </>}
        </ViewJumpProvider>
        </PageErrorBoundary>
        </SheetLandlordProvider>
        </Fragment>
        {/* Außerhalb der je Objekt und Jahr neu aufgestellten Seite: Die Leiste bleibt zwischen zwei Schritten dieselbe
            und behält den Fokus auf „Nächster Schritt“. */}
        {thread && <GuideThread guide={thread.guide} step={thread.step} onNext={(step) => followStep(thread.guide, step)} onBack={backToGuide} onClose={closeThread} />}
      </main>
    </TenancyFileHost>
    </TermHelp.Provider>
    </InboxCountsContext.Provider>
  )
}

// Die Musterseite (#346 Schritt 12) unter `?muster`, im dunklen Design mit `?muster=dunkel`: alle Bausteine ohne
// Server, für Bildschirmfotos und Browserlauf; nicht in der Navigation.
function musterTheme(): 'light' | 'dark' | null {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('muster')) return null
  return params.get('muster') === 'dunkel' ? 'dark' : 'light'
}

// Die Rechnungsansicht einer E-Rechnung als XML-Datei (#189) unter `?e-rechnung=<Datei>`: Dorthin führen die Links auf
// solche Belege (`receiptHref`). Eigene Seite ohne Schale, aber hinter der Anmeldung, denn sie fragt den Server.
function eInvoiceParam(): string | null {
  return new URLSearchParams(window.location.search).get('e-rechnung')
}

// Die Anmeldung vor der Schale (#528): Erst `GET /api/auth`, dann die Anmeldeseite, die Einrichtung oder die App. Die
// Schale hängt erst danach ein, denn sie fragt gleich den Server; ohne Anmeldung bekäme jede Frage ein 401. Läuft
// während der Arbeit die Sitzung ab, meldet ein Abruf das Ereignis (access.ts), und die Anmeldung erscheint als Dialog
// über der Seite; ihre Eingaben bleiben stehen. Verlangt der Server die Einrichtung, wird neu gefragt.

const ACCESS_WAIT_MS = 10_000
const ACCESS_WAIT_TEXT = 'Mietfuchs antwortet seit zehn Sekunden nicht. Prüfen Sie, ob Mietfuchs noch läuft und ob dieses Gerät mit dem Netz verbunden ist, und versuchen Sie es dann noch einmal.'

function AccessGate({ children }: { children: ReactNode }) {
  // Der Code aus `#einrichtung=…` wird einmal gelesen und gleich aus der Adresse genommen
  const [setupCode, setSetupCode] = useState(() => takeSetupCode())
  const clearSetupCode = useCallback(() => setSetupCode(''), [])
  const [info, setInfo] = useState<AccessInfo | null | 'loading'>('loading')
  const reload = useCallback(async () => { setInfo(await loadAccess()) }, [])
  // Hängt die erste Frage (Verbindung ohne Antwort), blieb die Seite leer (#1134): nach zehn Sekunden sagen, was ist. Die
  // Frage läuft weiter; „Erneut versuchen“ bricht sie ab und stellt sie neu.
  const [firstTry, setFirstTry] = useState({ count: 0, slow: false })
  useEffect(() => {
    const stop = new AbortController()
    const timer = setTimeout(() => setFirstTry((f) => ({ ...f, slow: true })), ACCESS_WAIT_MS)
    void loadAccess(stop.signal).then((now) => {
      if (stop.signal.aborted) return
      clearTimeout(timer)
      setInfo(now)
    })
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [firstTry.count])
  useLayoutEffect(() => { if (firstTry.slow) ensureTheme() }, [firstTry.slow])
  // Der Dialog merkt sich, wo der Fokus stand, als der Abruf scheiterte; dorthin geht er danach zurück
  const [dialog, setDialog] = useState<{ opener: HTMLElement | null } | null>(null)
  useEffect(() => onAccessDemand((demand) => {
    if (demand === 'setup') {
      void reload()
      return
    }
    setDialog((d) => d ?? { opener: document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null })
  }), [reload])
  // Das Ende der Sitzung im Blick (#774, sessionWatch.ts): nur mit Sitzung im Browser. Das Programmfenster und ein
  // gekoppeltes Fenster werden nie automatisch abgemeldet, ohne Anmeldung läuft nichts davon.
  const session = info !== 'loading' && info !== null && info.required && info.signedIn && !info.window && !info.device ? info.session ?? null : null
  const [warning, setWarning] = useState<number | null>(null)
  const watch = useRef<SessionWatch | null>(null)
  useEffect(() => {
    if (!session) return
    const w = watchSession(session, {
      onExpired: (now) => {
        setWarning(null)
        if (accessView(now) === 'setup') announceDemand('setup')
        else announceDemand('login')
        broadcastAccess('signedOut')
      },
      onWarn: (ms) => setWarning(ms),
      onUnwarn: () => setWarning(null),
    })
    watch.current = w
    return () => {
      w.stop()
      watch.current = null
    }
  }, [session])
  // Abgemeldet: die Klasse für Druck und Mitteilungen (tw.css), solange die Anmeldung die Seite verdeckt
  useEffect(() => {
    document.documentElement.classList.toggle('access-covered', dialog !== null)
    return () => document.documentElement.classList.remove('access-covered')
  }, [dialog])
  // Kurzer Netzaussetzer (#774 Durchsicht): fragen, bis Mietfuchs wieder antwortet, dann wie nach der Anmeldung
  // nachladen (ohne offene Formulare zu verwerfen); ohne Sitzung erscheint stattdessen die Anmeldung
  const reconnecting = useRef(false)
  useEffect(() => {
    let stopWatching: (() => void) | undefined
    const stop = onOffline(() => {
      if (reconnecting.current) return
      reconnecting.current = true
      // Wachsender Abstand, im verborgenen Tab Ruhe (reconnect.ts, #758)
      stopWatching = watchReconnect(loadAccess, (now) => {
        reconnecting.current = false
        const view = accessView(now)
        if (view === 'login') announceDemand('login')
        else if (view === 'setup') announceDemand('setup')
        else announceSignedIn()
      })
    })
    return () => {
      stop()
      stopWatching?.()
      reconnecting.current = false
    }
  }, [])
  // Mehrere Tabs: An- und Abmeldung in einem gelten sofort in allen; gefragt wird der Server, nicht die Nachricht
  const dialogOpen = useRef(false)
  dialogOpen.current = dialog !== null
  useEffect(() => onAccessBroadcast((what) => {
    void loadAccess().then((now) => {
      if (now === null) return
      const view = accessView(now)
      if (what === 'signedOut') {
        if (view === 'login') announceDemand('login')
        else if (view === 'setup') announceDemand('setup')
        return
      }
      if (view !== 'app') return
      const again = dialogOpen.current
      setDialog(null)
      setWarning(null)
      setInfo(now)
      if (again) announceSignedIn()
    })
  }), [])
  const toast = useToast()
  const signedIn = useCallback(async ({ failedAttempts }: LoginResult) => {
    const again = dialog !== null
    setDialog(null)
    const note = failedAttemptsText(failedAttempts)
    if (note) toast(note, 'info')
    await reload()
    broadcastAccess('signedIn')
    // Aus dem Dialog: Die Seite darunter lädt neu, was beim Laden am 401 gescheitert ist
    if (again) announceSignedIn()
  }, [dialog, reload, toast])
  // Der Zustand hat sich anderswo geändert (409: inzwischen festgelegt oder ausgeschaltet): neu lesen, Satz als Mitteilung
  const stale = useCallback(async (message: string) => {
    setDialog(null)
    toast(message, 'info')
    await reload()
  }, [reload, toast])
  const setupDone = useCallback(async () => {
    clearSetupCode()
    await reload()
    broadcastAccess('signedIn')
  }, [clearSetupCode, reload])
  const state = useMemo(() => ({ info: info === 'loading' ? null : info, reload, setupCode, clearSetupCode }), [info, reload, setupCode, clearSetupCode])
  // Bis zur Antwort bleibt die Seite leer, damit weder die App noch die Anmeldung kurz aufblitzt
  if (info === 'loading') {
    if (!firstTry.slow && firstTry.count === 0) return null
    return (
      <main>
        <LoadGate what="Mietfuchs" retry={() => setFirstTry((f) => ({ count: f.count + 1, slow: false }))}
          state={firstTry.slow ? { phase: 'failed', message: ACCESS_WAIT_TEXT } : { phase: 'loading' }}>{null}</LoadGate>
      </main>
    )
  }
  const view = accessView(info)
  if (info && view === 'setup') return <Einrichtung info={info} code={setupCode} onDone={() => void setupDone()} />
  if (info && view === 'login') return <Anmeldung info={info} onSignedIn={(r) => void signedIn(r)} onStale={(m) => void stale(m)} />
  return (
    <AccessContext.Provider value={state}>
      {/* Abgemeldet verdeckt die Anmeldung die Seite: für Tastatur und Vorleser `inert`, fürs Auge der Hintergrund (#774) */}
      <div className="contents" inert={dialog !== null}>{children}</div>
      {dialog && <LoginDialog info={info} opener={dialog.opener} onSignedIn={(r) => void signedIn(r)} onStale={(m) => void stale(m)} />}
      {!dialog && warning !== null && (
        <SessionWarning remainingMs={warning} onClose={() => setWarning(null)}
          onStay={() => { setWarning(null); void watch.current?.stayIn() }} />
      )}
    </AccessContext.Provider>
  )
}

export default function App() {
  return <AppErrorBoundary><AppRoot /></AppErrorBoundary>
}

function AppRoot() {
  const muster = musterTheme()
  useEffect(() => { if (muster) document.documentElement.dataset.theme = muster }, [muster])
  // Ohne Objekt- und Zeitraum-Provider: die fragen den Server, die Musterseite kommt ohne aus (Durchsicht)
  if (muster) return <UIProvider><main><Muster /></main></UIProvider>
  const eInvoiceFile = eInvoiceParam()
  if (eInvoiceFile) return <UIProvider><AccessGate><EInvoicePage file={eInvoiceFile} /></AccessGate></UIProvider>
  // Rückfragen und Mitteilungen ganz außen, damit auch Anmeldung und Einrichtung sie haben und eine Mitteilung nach dem
  // Anmelden den Wechsel zur App überlebt
  return (
    <UIProvider>
      <AccessGate>
        <PeriodProvider>
          <PropertyProvider>
            <NewPropertyProvider>
              {/* Eine Warteschlange der KI-Auswertung für die ganze App (#490), außerhalb der Seiten */}
              <EvaluationQueueProvider>
                <Shell />
              </EvaluationQueueProvider>
            </NewPropertyProvider>
          </PropertyProvider>
        </PeriodProvider>
      </AccessGate>
    </UIProvider>
  )
}
