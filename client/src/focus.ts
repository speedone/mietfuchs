// Ein Eintrag, den eine andere Seite geöffnet haben will (#142): „Hier beheben →“ in der
// Abrechnung führt nicht nur zur Seite, sondern zum betroffenen Eintrag. Die App hält das Ziel,
// die Seite liest es, sobald ihre Daten da sind, öffnet den Eintrag und meldet das zurück. So
// klappt ein späterer Besuch der Seite nichts mehr von selbst auf.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { ClaimStart } from './claimStart'
import type { NoticeSubject } from './types'
import type { PaymentForm } from './paymentForm'

// Sprungziele (#554): Neben einem Eintrag des Servers (`NoticeSubject`, das der Server an Hinweisen setzt und deshalb in
// shared/types.ts steht) kennt nur die Oberfläche drei weitere Ziele. „Anlegen“ öffnet auf der Zielseite dasselbe
// Formular wie deren eigener Knopf (`new`); „Prüfen“ und „Beheben“ führen zur Karte, in der man das Offene erledigt
// (`section`); die Angaben des Objekts öffnen das Fenster „Objekt bearbeiten“ mit dem betroffenen Teil (`property`).
// Welcher Knopf welches Ziel hat, steht in jumpTargets.ts.
export type NewForm = 'unit' | 'tenancy' | 'costItem'
// Die Karten, zu denen gesprungen wird, je Seite: Stammdaten (`units`, `tenancies`), Abrechnung (`checks` = „Zu
// prüfen“, `sentAt` = Kopfzeile mit „Als versendet markieren“ bzw. „versendet am“, `dispatch` = „Abrechnungen je Mieter“ mit dem Versand je Mieter, #699), Einstellungen (`landlord`, `ai`, `about`).
export type SectionId = 'units' | 'tenancies' | 'checks' | 'hints' | 'sentAt' | 'dispatch' | 'supplement' | 'objections' | 'prepaymentSteps' | 'landlord' | 'vat' | 'ai' | 'about' | 'access' | 'backup' | 'documentArchive'
  // „Nachzahlungen und Guthaben aus Abrechnungen“ im Mietkonto, aus Cockpit und Abrechnung (Bedienwege #991)
  | 'settlementClaims'
  // Die Karte „Alle Objekte {Jahr}“ der Seite Steuer, aus „Überschuss je Objekt über die Jahre“ (#1100)
  | 'taxOverview'
  // Die Karte „Sonstige Forderungen“ im Mietkonto, aus der Verjährung in „Demnächst fällig“ (#1071)
  | 'tenantClaims'
  // Die Karte „Vorlagen für Schreiben“ der Einstellungen (#1309)
  | 'letterTemplates'
// Die Fenster zum Ansehen, die ein Sprung öffnet (#1099, aus der Seite „Berichte“): „Mieterhöhungen im Überblick“ im
// Reiter „Mietverhältnisse“. „Ergebnis je Mieter“, „Belegung“ und „Müllmeldung“ sind seit #1128 Berichte der Seite
// „Berichte“ (`berichte:<Kennung>`), keine Fenster mehr.
export type DrawerId = 'rentIncreaseOverview'
// `name`: das Formular von oben, Fokus in „Bezeichnung“ (erster Start, #1001)
export type PropertyPart = 'name' | 'tax' | 'spreadRest' | 'landlord' | 'vat' | 'rentElsewhere' | 'purchase' | 'purchaseRented' | 'purchaseCosts'
export type JumpTarget =
  | NoticeSubject
  // Die Karte „Einwendungen“ einer getrennten Heizkostenabrechnung (#1016): `Anlage|Heizperiode` wie `heatingSettlement`,
  // danach zur Karte
  | { kind: 'heatingObjections'; id: string }
  // Ebenso zum Versand einer getrennten Heizkostenabrechnung, aus „Demnächst fällig“ (#1233)
  | { kind: 'heatingDispatch'; id: string; section: 'sentAt' | 'dispatch' }
  | { kind: 'new'; what: NewForm }
  | { kind: 'section'; section: SectionId }
  | { kind: 'property'; part: PropertyPart }
  // Das Seitenfenster der Kaution eines Mietverhältnisses (#228), aus „Kaution abrechnen“ in „Demnächst fällig“ (#190).
  | { kind: 'deposit'; tenancyId: string }
  // Das Formular des Mietverhältnisses mit dem Fokus auf der Notiz, aus der Akte (#1168).
  | { kind: 'tenancyNote'; tenancyId: string }
  // Das Seitenfenster „Mieterhöhung“ eines Mietverhältnisses (#191, PR 4), aus den Einträgen der Mieterhöhung in
  // „Demnächst fällig“.
  // `back` (#1067): aus der Übersicht der Mieterhöhungen eines anderen Objekts; beim Schließen des Fensters kommt sie
  // mit ihrer Vergleichsmiete zurück (die Seite hängt beim Objektwechsel neu ein und vergäße es sonst).
  // `increaseId` (#1154): das Schreiben, um das es geht; `roundId`: aus dieser Runde, dorthin zurück.
  | { kind: 'rentIncrease'; tenancyId: string; increaseId?: string; back?: { comparison: string; roundId?: string } }
  // Das Seitenfenster „Ratenvereinbarung“ eines Mietverhältnisses (#1036), aus einer Rate in „Demnächst fällig“.
  | { kind: 'installments'; tenancyId: string }
  // Das Seitenfenster „Brief schreiben“ eines Mietverhältnisses (#1226), aus der Akte.
  | { kind: 'letter'; tenancyId: string }
  // Eine Prüfung (Kennung `Gerät:Pflicht`) oder ein eigener Termin auf „Ausstattung & Wartung“ (#801, PR 4), aus
  // „Demnächst fällig“; die Seite wechselt in den Reiter „Anstehend“.
  | { kind: 'duty'; id: string }
  | { kind: 'reminder'; id: string }
  // Das Fenster einer Arbeit bzw. eines Schadens, zurück aus „Kostenposition anlegen“ auf der Seite Kosten (Praxisrunde B)
  | { kind: 'work'; id: string }
  | { kind: 'damage'; id: string }
  // Praxisrunde A: der Reiter „Anstehend“ ohne einen Eintrag (zusammengefasste Zeile), und „Erledigt eintragen“ für eine
  // oder mehrere Prüfungen (Kennungen `Gerät:Pflicht`), das die Arbeit vorbelegt öffnet.
  // `group`: zur Gruppe „Datum der letzten Prüfung fehlt“ (Sammelzeile des Cockpits, Durchsicht S1).
  // `id`: zur zusammengefassten Zeile, in der diese Prüfung steht (Akte, #1168).
  | { kind: 'duties'; group?: 'missingDate'; id?: string }
  | { kind: 'dutyDone'; ids: string[] }
  // Die offenen Meldungen im Reiter „Anstehend“ (#893, Sammelzeile des Cockpits)
  | { kind: 'requests' }
  // „Aus {Vorjahr} übernehmen …“ der Seite Kosten mit dem Fokus auf dem Betrag einer Kostenart, die nur im Vorjahr steht
  // (#1004, aus dem Vergleich zum Vorjahr und der Zeile „Plausibilität zum Vorjahr“ des Cockpits)
  | { kind: 'carryOver'; category: string }
  // Aus der globalen Suche (#1060): eine Zahlung in „Zahlungseingänge“ des Mietkontos (Suche und Filter der Tabelle zurück,
  // hervorgehoben wie vom bezahlten Monat) und ein Gerät auf „Ausstattung & Wartung“ (Reiter „Geräte“, sein Fenster)
  | { kind: 'payment'; id: string }
  // Eine sonstige Forderung (#1250): ihre Zeile im Mietkonto; `id` ist `claimKey` (ledgerTable.ts), wie im Suchindex
  | { kind: 'claim'; id: string }
  | { kind: 'equipment'; id: string }
  // Ein Darlehen aus der globalen Suche (#1148): sein Fenster „Jahreswerte und Dokumente“ in den Stammdaten
  // `year` (#1148): öffnet gleich die Eingabe dieses Jahres, etwa aus dem Bericht für fehlende Jahreswerte
  | { kind: 'loan'; id: string; year?: number }
  // Ein Dienstleister (#901) mit seinem Fenster, Reiter „Dienstleister“
  | { kind: 'contractor'; id: string }
  // Ein Fenster zum Ansehen auf der Zielseite (#1099), wie es ihr eigener Knopf öffnet
  | { kind: 'drawer'; drawer: DrawerId }
  // „Zahlung erfassen“ an einer fälligen Rate der Ratenvereinbarung (#1094): das Formular „Zahlung anlegen“ des Mietkontos,
  // vorbelegt (installmentPayment.ts); gebucht wird erst beim Speichern. `rate` nennt die Rate eines Mietrückstands, damit
  // das Mietkonto danach die nächste Zahlung dieser Rate anbietet.
  | { kind: 'newPayment'; form: PaymentForm; notice?: string; rate?: { planId: string; index: number } }
  // „Forderung anlegen“ aus Meldung, Schaden oder Arbeit (#1125, claimStart.ts): das Formular des Mietkontos vorbelegt, danach
  // der Weg zurück dorthin
  | { kind: 'newClaim'; start: ClaimStart }

// Ein Eintrag des Servers, kein Ziel der Oberfläche
export const isSubject = (t: JumpTarget): t is NoticeSubject =>
  'id' in t && t.kind !== 'payment' && t.kind !== 'claim' && t.kind !== 'equipment' && t.kind !== 'contractor' && t.kind !== 'heatingObjections' && t.kind !== 'heatingDispatch' && t.kind !== 'loan'

export type FocusProps = { focus?: JumpTarget | null; onFocusDone?: () => void }

export function useFocusTarget<T>(
  focus: JumpTarget | null | undefined,
  // Ein Eintrag mit Kennung: vom Server (`NoticeSubject`) oder ein Ziel der Oberfläche wie `payment`
  kind: Extract<JumpTarget, { id: string }>['kind'],
  items: readonly T[] | null,
  idOf: (item: T) => string,
  open: (item: T) => void,
  done: (() => void) | undefined,
): void {
  // Die Rückrufe ändern sich bei jedem Rendern; maßgeblich sind Ziel und Daten.
  const openRef = useRef(open)
  const doneRef = useRef(done)
  const idRef = useRef(idOf)
  openRef.current = open
  doneRef.current = done
  idRef.current = idOf
  useEffect(() => {
    if (!focus || !('id' in focus) || focus.kind !== kind || !items) return
    const item = items.find((i) => idRef.current(i) === focus.id)
    if (item === undefined) return
    openRef.current(item)
    doneRef.current?.()
  }, [focus, kind, items])
}

// Den hervorgehobenen Eintrag ins Bild holen, sobald die Seite ihn gezeichnet hat. jsdom kennt
// scrollIntoView nicht. Laufende Zeitgeber werden beim Abbauen der Seite aufgeräumt, wie beim
// Toast in components/feedback.tsx: Ein Zeitgeber, der danach feuert, trifft auf ein abgebautes
// Dokument, in Komponententests auf eine abgebaute Umgebung („document is not defined“).
export function useScrollToFocus(): () => void {
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const t of pending) clearTimeout(t)
      pending.clear()
    }
  }, [])
  return useCallback(() => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      const el = document.querySelector('.focus-target')
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
    timers.current.add(timer)
  }, [])
}

// Den Fokus in einem Bereich halten, dessen Knöpfe nach dem Klick verschwinden oder gesperrt sind (Browserprüfung
// 0.16.0, S1): „Speichern“ und „Verwerfen“ eines Entwurfs am Feld gibt es danach nicht mehr, und während des Speicherns
// sind sie gesperrt, sodass auch die Rückfrage den Fokus nicht an „Speichern“ zurückgeben kann. Er fiele auf body.
// `refocus()` nach dem Klick setzt ihn nach dem nächsten Zeichnen auf das Element mit `data-jump-focus` im Bereich
// (`ref`), aber nur, wenn er verloren ist: Wer inzwischen anderswo steht, bleibt dort.
export function useRefocus<T extends HTMLElement>(): { ref: RefObject<T | null>; refocus: () => void } {
  const ref = useRef<T>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (tick === 0) return
    const active = document.activeElement
    const lost = !active || active === document.body || !active.isConnected || (active as HTMLButtonElement).disabled === true
    if (lost) ref.current?.querySelector<HTMLElement>('[data-jump-focus]:not(:disabled)')?.focus()
  }, [tick])
  const refocus = useCallback(() => setTick((t) => t + 1), [])
  return { ref, refocus }
}

// Vor dem Öffnen eines Fensters aus einem Sprung den Fokus auf den Knopf setzen, der es auf der Seite selbst öffnet
// (Durchsicht zu #554): Das Seitenfenster merkt sich beim Öffnen das fokussierte Element und gibt ihm beim Schließen
// den Fokus zurück; der geklickte Knopf der anderen Seite ist dann schon ausgehängt, und der Fokus fiele auf body.
// Wie `FocusTenancyRow` in Stammdaten.tsx. Ohne Rollen, das Fenster legt sich darüber.
export function focusOpener(el: HTMLElement | null | undefined): void {
  el?.focus({ preventScroll: true })
}

// „Anlegen“ aus einer anderen Seite (#554): das Formular öffnen, sobald die Seite es öffnen kann (`ready`: was ihr
// eigener Knopf voraussetzt, ist geladen). Den Fokus ins erste Feld setzt das Seitenfenster selbst (Drawer.tsx).
export function useNewTarget(
  focus: JumpTarget | null | undefined,
  what: NewForm,
  ready: boolean,
  open: () => void,
  done: (() => void) | undefined,
): void {
  const openRef = useRef(open)
  const doneRef = useRef(done)
  openRef.current = open
  doneRef.current = done
  useEffect(() => {
    if (!ready || !focus || focus.kind !== 'new' || focus.what !== what) return
    openRef.current()
    doneRef.current?.()
  }, [focus, what, ready])
}

// Den Fokus auf den Titel der Seite setzen, ohne zu rollen; der Titel wird dafür fokussierbar (nicht per Tab). Nach
// einem Seitenwechsel (App.tsx) und vor einem Fenster aus einem Sprung, das kein Knopf öffnet (#1099): Das Fenster gibt
// ihn beim Schließen dorthin zurück, statt an `body`.
export function focusPageTitle(): void {
  const title = document.querySelector<HTMLElement>('main h1')
  if (!title) return
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}

// Ein Fenster zum Ansehen aus einer anderen Seite (#1099): öffnen, sobald die Seite es öffnen kann (`ready`), wie
// „Anlegen“. Den Fokus vorher auf den Knopf, der es auf der Seite öffnet (`focusOpener`), macht `open` selbst.
export function useDrawerTarget(
  focus: JumpTarget | null | undefined,
  drawer: DrawerId,
  ready: boolean,
  open: () => void,
  done: (() => void) | undefined,
): void {
  const openRef = useRef(open)
  const doneRef = useRef(done)
  openRef.current = open
  doneRef.current = done
  useEffect(() => {
    if (!ready || !focus || focus.kind !== 'drawer' || focus.drawer !== drawer) return
    openRef.current()
    doneRef.current?.()
  }, [focus, drawer, ready])
}

// Die Angaben einer Karte, zu der gesprungen werden kann: die Kennung für die Suche im Dokument und, solange sie das
// Ziel ist, die Hervorhebung `.focus-target` (wie ein Eintrag, index.css).
export type JumpProps = { 'data-jump': SectionId; className?: string }

// Eine Karte, zu der gesprungen wurde, ins Bild holen und den Fokus auf ihr Feld (`data-jump-focus`) oder ihre
// Überschrift setzen. jsdom kennt scrollIntoView nicht.
// `true`, wenn ein Ziel für den Fokus da war.
export function revealJump(card: HTMLElement | null | undefined): boolean {
  if (!card) return false
  if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const target = card.querySelector<HTMLElement>('[data-jump-focus]') ?? card.querySelector<HTMLElement>('h2, h3')
  if (!target) return false
  // Eine Überschrift nimmt den Fokus nur mit tabindex, in der Tabulatorfolge steht sie damit nicht.
  if (!target.hasAttribute('tabindex') && !target.matches('input, select, textarea, button')) target.tabIndex = -1
  target.focus({ preventScroll: true })
  return true
}

// „Prüfen“ und „Beheben“ aus einer anderen Seite (#554): die Karte des Ziels hervorheben, ins Bild holen und den Fokus
// auf ihr Feld (`data-jump-focus`) oder ihre Überschrift setzen. `sections` sind die Karten dieser Seite; `ready`,
// sobald sie gezeichnet sein können. Ergibt die Angaben je Karte, `className` sind deren eigene Klassen.
export function useSectionJump(
  focus: JumpTarget | null | undefined,
  sections: readonly SectionId[],
  ready: boolean,
  done: (() => void) | undefined,
): (section: SectionId, className?: string) => JumpProps {
  const [active, setActive] = useState<{ section: SectionId; seq: number } | null>(null)
  const doneRef = useRef(done)
  doneRef.current = done
  const own = focus?.kind === 'section' && sections.includes(focus.section) ? focus.section : null
  useEffect(() => {
    if (!ready || own === null) return
    setActive((a) => ({ section: own, seq: (a?.seq ?? 0) + 1 }))
    doneRef.current?.()
  }, [focus, own, ready])
  // Nach dem Zeichnen, mit der Hervorhebung.
  // Lädt die Karte ihren Inhalt erst nach (die Karte „In die Staffel übernehmen“, #762), steht ihre Überschrift beim ersten
  // Versuch noch nicht da: dann sobald sie erscheint, höchstens fünf Sekunden lang.
  useEffect(() => {
    if (!active) return
    const card = document.querySelector<HTMLElement>(`[data-jump="${active.section}"]`)
    if (revealJump(card) || !card || typeof MutationObserver === 'undefined') return
    const watch = new MutationObserver(() => { if (revealJump(card)) watch.disconnect() })
    watch.observe(card, { childList: true, subtree: true })
    const stop = setTimeout(() => watch.disconnect(), 5000)
    return () => { watch.disconnect(); clearTimeout(stop) }
  }, [active])
  return useCallback((section: SectionId, className?: string): JumpProps => {
    const classes = [className, active?.section === section ? 'focus-target' : null].filter(Boolean).join(' ')
    return { 'data-jump': section, ...(classes ? { className: classes } : {}) }
  }, [active])
}

// „Hier beheben →“ zu einem Eintrag, der auf seiner Seite kein Formular hat, sondern einen Bereich (eine Heizanlage auf
// der Seite Heizkosten): Der Bereich des Eintrags wird hervorgehoben und ins Bild geholt wie eine Karte. `ids` sind die
// Einträge der Seite, `null`, solange sie lädt; ein Eintrag, den es hier nicht gibt, bleibt als Ziel stehen und die
// Seite am Anfang. Die Kennung im Dokument ist „Art:Kennung“.
export function useSubjectJump(
  focus: JumpTarget | null | undefined,
  kind: NoticeSubject['kind'],
  ids: readonly string[] | null,
  done: (() => void) | undefined,
): (id: string, className?: string) => { 'data-jump': string; className?: string } {
  const [active, setActive] = useState<{ id: string; seq: number } | null>(null)
  const doneRef = useRef(done)
  doneRef.current = done
  const own = focus && isSubject(focus) && focus.kind === kind && ids?.includes(focus.id) ? focus.id : null
  useEffect(() => {
    if (own === null) return
    setActive((a) => ({ id: own, seq: (a?.seq ?? 0) + 1 }))
    doneRef.current?.()
  }, [focus, own])
  useEffect(() => {
    if (active) revealJump([...document.querySelectorAll<HTMLElement>('[data-jump]')].find((el) => el.dataset.jump === `${kind}:${active.id}`))
  }, [active, kind])
  return useCallback((id: string, className?: string) => {
    // Ein Bereich ist keine Karte: Die Hervorhebung `.card.focus-target` aus index.css greift nicht, deshalb ein Rahmen
    // aus Utilities in derselben Farbe.
    // `scroll-mt-4`: Beim Rollen bleibt über dem Bereich Platz für den Rahmen, sonst klebt er am Fensterrand (Sichtprüfung).
    const classes = [className, 'scroll-mt-4', active?.id === id ? 'focus-target rounded-l outline-2 outline-offset-4 outline-accent' : null].filter(Boolean).join(' ')
    return { 'data-jump': `${kind}:${id}`, className: classes }
  }, [active, kind])
}
