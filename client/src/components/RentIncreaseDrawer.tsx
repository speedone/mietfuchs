// Seitenfenster „Mieterhöhung“ (#191), geöffnet aus dem Mietverhältnis in den Stammdaten. PR 2: Der Server sagt zu den
// Eingaben, ob, wann und um wie viel die Miete steigen darf (server/src/rentIncrease.ts), mit Gründen, Herleitung und
// Warnungen. PR 3: Eingaben für das Schreiben, „Schreiben als Entwurf anlegen“, und die Liste der Verlangen des
// Mietverhältnisses mit „Schreiben ansehen“, „Drucken“, „Als versendet markieren“ und der Antwort des Mieters, jeweils mit
// Rückfrage (server/src/rentIncreaseSave.ts schreibt). Die Formularlogik steht in rentIncreaseForm.ts und
// rentIncreaseLetterForm.ts, der Text des Schreibens in rentIncreaseLetter.ts; hier wird nur gerendert.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Property, RentComparableOffer, RentComparableUse, RentIncreaseDecision, RentIncreaseKind, RentIncreasePlan, RentIncreasePlanView as PlanWithToken, RentIncreaseView, Settings, Tenancy, Unit } from '../types'
import { api, errorText, fmtDate, fmtEuro, parseEuro } from '../api'
import { localToday } from '../periodForm'
import { consentNote, FULL_CONSENT_LATER, BREAKDOWN_HINT, breakdownLabel, editComparable, COMPARABLES_EQUIPMENT_HINT, comparableUseNote, draftFrozenNote, COMPARABLES_RENT_HINT, earliestReceivedText, COMPARABLES_STOCK_HINT, comparableUnitOptions, takeComparable, DECISION_LABELS, extraParagraphHint, PAPER_BROWSER_NOTE, PARTIES_HINT, RENT_INCREASE_STATUS_LABELS, SEVERAL_LANDLORDS_LABEL, comparablesSourceLine, comparisonFromComparables, decisionQuestion, draftUnavailable, followComparables, followPlanRange, justificationOptions, letterInputsShown, notYetNote, qualifiedSurveyOptions, rentIncreaseDecisions, rentLetterInput, rentLetterStart, rentLetterWarnings, sendQuestion, senderNote, undoStep, UNDO_INTRO, type RentLetterValue, type RentSurveyValue } from '../rentIncreaseLetterForm'
import { SENDER_MISSING_DRAFT, SENDER_ON_PAPER_ONLY, rentIncreaseBasisProblem, rentSenderWarning } from '../../../shared/rentIncreaseLetter.ts'
import { asLetterDesigns, browserLinesNote, canPagePaper, logoPrintNote, pageEdges, printDesign, type LogoSpace } from '../letterDesignView'
import { withProperty } from '../property'
import { sameDraft } from '../draft'
import { effectiveLandlord } from '../landlord'
import type { EffectiveLandlord } from '../../../shared/landlord.ts'
import { entranceOf, unitAddress } from '../../../shared/landlord.ts'
import { RentIncreaseLetterSheet, RentIncreasePrint } from './RentIncreaseLetter'
import PrintButtons from './PrintButtons'
import { letterPdfName } from '../pdfExport'
import type { PrintOutput } from '../printJob'
import { rentIncreasePrintWords } from '../rentIncreaseGroupForm'
import DisclosureButton from './DisclosureButton'
import { useConfirm, useToast } from './feedback'
import { useSaving } from '../useSaving'
import { monthLabel } from '../monthText'
import { FEATURES_HINT, emptyFeature, featureDirectionOptions, featureKindOptions, type RentFeatureValue, RENT_CAP_HINT, RENT_INCREASE_STATE_BADGES, RENT_INCREASE_STATE_LABELS, rentCapOptions, rentIncreaseKindOptions, rentIncreaseRequest, rentIncreaseStart, keptValue, tenancyGap, type RentIncreaseValue, type RentTenancyField } from '../rentIncreaseForm'
import { CURRENT_INDEX_BASE, RENT_KIND_LABELS } from '../rentKindForm'
import Drawer from './Drawer'
import RentEquipmentSection from './RentEquipmentSection'
import { equipmentDay } from '../rentEquipmentForm'
import Field from './Field'
import MonthField from './MonthField'
import Term from './Term'
import { NoticeBox } from './Notice'
import { useFormError } from './ErrorSummary'
import { todayIso } from '../readingSheet'
import { consentMissing } from '../../../shared/rentConsent.ts'
import type { RentLetterBlock, RentLetterTemplates } from '../types'
import { mergeRentLetterTexts, RENT_LETTER_BLOCK_IDS, RENT_LETTER_REQUIRED, rentBlockLabel } from '../../../shared/rentLetterTexts.ts'
import { asRentTemplates, fixedPartsNote, freeTextHint, emptyRentTexts, ownRentTextsBody, rentTextLevel, rentTextPreviewValues, type RentOwnTexts } from '../rentLetterTextsForm'
import RentLetterTextFields from './RentLetterTextFields'

// Wartezeit nach der letzten Eingabe, bevor neu gerechnet wird.
const PLAN_DELAY_MS = 250
// Der Grund am gesperrten Knopf, solange die geänderten Eingaben neu gerechnet werden.
const RECALCULATING = 'Mietfuchs rechnet die geänderten Angaben neu …'
// Keine Rechnung zu den Eingaben und keine unterwegs: eine Eingabe ist unlesbar oder die Anfrage scheiterte (Durchsicht S1).
const NOT_CALCULATED = 'Mit den geänderten Angaben gibt es noch keine Rechnung; den Grund nennt der Satz unter „Rechnung“.'

// Die Eingaben des Fensters, mitgenommen beim Sprung „Hier beheben → Mietverhältnis“ (#793): Die Seite hält sie im
// Speicher und öffnet das Fenster danach damit wieder; gespeichert wird nichts.
// `startKind`: die Vorgabe der Art beim Öffnen; beim Wiederöffnen folgt eine unveränderte Art der neuen Art der Miete (`keptValue`).
export type RentIncreaseKept = { value: RentIncreaseValue; letter: RentLetterValue; startKind: RentIncreaseKind }

export default function RentIncreaseDrawer({ tenancy, unit, units = [], property, settings = null, onClose, onChanged, onEditTenancy, initial, jumpTo = null }: {
  tenancy: Tenancy
  unit: Unit | undefined
  // Durchsicht M1: die Einheiten des Objekts, damit ein Zimmer die Anschrift seiner Wohnung bekommt
  units?: readonly Unit[]
  property: Property | null | undefined
  // Für den Hinweis, wenn der heutige Absender vom eingefrorenen abweicht (Durchsicht K2); ohne Einstellungen keiner.
  settings?: Pick<Settings, 'landlordName' | 'iban' | 'paymentDeadlineDays' | 'landlordAddress' | 'landlordContact'> | null
  onClose: () => void
  // Nach Versand, Antwort und Rücknahme: Sie können die Kaltmiete-Staffel ändern, die Seite lädt die Mietverhältnisse neu.
  // Sonst zeigte das Formular des Mietverhältnisses die alte Staffel, und Speichern scheiterte an der Marke (409). Das
  // Fenster wartet das Neuladen ab, bevor es die Aktion als erledigt zeigt.
  onChanged?: () => void | Promise<void>
  // Fehlt die „Art der Miete“ oder die Antwort zum Ausschluss: das Mietverhältnis an diesem Feld öffnen (die Seite schließt
  // dazu dieses Fenster, ohne zu fragen, und hält die Eingaben; #793).
  onEditTenancy?: (kept: RentIncreaseKept, field: RentTenancyField) => void
  // Die beim Sprung mitgenommenen Eingaben, zurück aus dem Mietverhältnis (#793). Sie gelten als ungespeichert.
  initial?: RentIncreaseKept | null
  // #1154: das Schreiben, um das es geht („Öffnen“ in der Runde, „Antwort eintragen“ im Cockpit). Es liegt weit unter dem
  // leeren Formular; sobald die Liste da ist, springt das Fenster einmal dorthin.
  jumpTo?: string | null
}) {
  // Der Stand eines frischen Fensters; mit mitgenommenen Eingaben weicht der gezeigte davon ab, und „Schließen“ fragt.
  const [opened] = useState<RentIncreaseKept>(() => {
    const start = rentIncreaseStart(tenancy, unit, property)
    return { value: start, letter: rentLetterStart(tenancy, { low: start.rangeLow, high: start.rangeHigh }), startKind: start.kind }
  })
  const [value, setValue] = useState<RentIncreaseValue>(() => (initial ? keptValue(initial, tenancy) : opened.value))
  const [letter, setLetter] = useState<RentLetterValue>(() => initial?.letter ?? opened.letter)
  const landlord = settings ? effectiveLandlord(property ?? null, settings) : null
  // Der Stand beim Öffnen (`opened`) und der zuletzt als Entwurf gespeicherte: Eingaben, aus denen ein Schreiben angelegt
  // ist, sind gespeichert, und „Schließen“ fragt dann nicht „Änderungen verwerfen?“. Erst eine Eingabe danach gilt wieder
  // als ungespeichert (client/CLAUDE.md, „Seitenfenster“).
  const [saved, setSaved] = useState<RentIncreaseKept | null>(null)
  const edited: RentIncreaseKept = { value, letter, startKind: opened.startKind }
  const shown = saved !== null && sameDraft(edited, saved) ? opened : edited
  // Ohne Namen des Vermieters warnt das Fenster, außer ein Briefpapier trägt den Absender (shared/rentIncreaseLetter.ts;
  // keine Sperre, der Name kann von Hand auf den Ausdruck kommen). Bis zur Antwort gilt das Briefpapier als vorhanden,
  // damit die Warnung nicht kurz aufblinkt. Es zählt, was dieser Browser druckt: Ohne Ränder je Druckseite (`canPagePaper`,
  // etwa Safari) druckt das Schreiben wie ohne Briefpapier, und das Fenster sagt es (`paperSkipped`, wie die Abrechnung).
  const nameless = landlord !== null && landlord.landlordName.trim() === ''
  const propertyId = property?.id ?? unit?.propertyId
  const [paper, setPaper] = useState<boolean | null>(null)
  const [paperSkipped, setPaperSkipped] = useState(false)
  const linesNote = browserLinesNote(pageEdges())
  // #691: Logo auf Briefpapier ohne oder mit wenig Platz, gesagt beim Drucken (`logoPrintNote`)
  const [logoSpace, setLogoSpace] = useState<LogoSpace>(null)
  const logoNote = logoPrintNote(logoSpace)
  useEffect(() => {
    let alive = true
    api<unknown>(withProperty('/api/letter-design', propertyId))
      .then((d) => {
        if (!alive) return
        const planned = printDesign(asLetterDesigns(d), { legacy: false, pagedPaper: canPagePaper() })
        setPaper(planned.paper !== null)
        setPaperSkipped(planned.paperSkipped)
        setLogoSpace(planned.logoSpace)
      })
      .catch(() => { if (alive) setPaper(false) })
    return () => { alive = false }
  }, [propertyId])
  // #793: die Vorlagen der freien Texte (alle Objekte, dieses Objekt) der gewählten Art (Durchsicht S1); nachgeladen,
  // nicht Teil von `value`. Angelegt wird erst mit geladenen Vorlagen (Durchsicht K1): Vorher zeigten die Felder Texte,
  // die nicht ins Schreiben kommen. Eine spätere Antwort gilt nur, wenn sie die letzte Anfrage beantwortet.
  const [rentTemplates, setRentTemplates] = useState<{ kind: RentIncreaseKind, templates: RentLetterTemplates } | null>(null)
  const [rentTemplatesError, setRentTemplatesError] = useState<string | null>(null)
  const rentTemplatesAsked = useRef(0)
  const textsKind = value.kind
  const loadRentTemplates = useCallback(() => {
    const ticket = ++rentTemplatesAsked.current
    setRentTemplatesError(null)
    return api<unknown>(withProperty(`/api/rent-letter-texts/${textsKind}`, propertyId))
      .then((t) => {
        if (ticket !== rentTemplatesAsked.current) return
        const templates = asRentTemplates(t)
        if (templates) setRentTemplates({ kind: textsKind, templates })
        else setRentTemplatesError('Die Antwort des Servers war unvollständig.')
      })
      .catch((e) => { if (ticket === rentTemplatesAsked.current) setRentTemplatesError(errorText(e)) })
  }, [propertyId, textsKind])
  useEffect(() => { void loadRentTemplates() }, [loadRentTemplates])
  const textsTemplates = rentTemplates?.kind === value.kind ? rentTemplates.templates : null
  const noSender = nameless ? rentSenderWarning(landlord.landlordName, paper ?? true) : null
  const senderMissing = noSender !== null
  const [plan, setPlan] = useState<PlanWithToken | null>(null)
  // Die zuletzt erhaltene Rechnung, auch während neu gerechnet wird: Nach ihr stehen die Eingaben des Schreibens da (#793).
  const [lastPlan, setLastPlan] = useState<PlanWithToken | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // Ob eine Rechnung unterwegs ist (Durchsicht S1): Nur dann sagt der gesperrte Knopf „rechnet neu“.
  const [pending, setPending] = useState(true)
  // Was der letzte Plan sagte und über das Neurechnen hinweg gilt: der Tag des Servers (Durchsicht S4) und der Tag der
  // Miete am Stichtag (Durchsicht K1).
  const [serverToday, setServerToday] = useState<string | null>(null)
  const [capDay, setCapDay] = useState<string | null>(null)
  const [increases, setIncreases] = useState<RentIncreaseView[] | null>(null)
  const [printing, setPrinting] = useState<{ increase: RentIncreaseView; output: PrintOutput } | null>(null)
  // Feldnamen der Rechnung und Pfade der Eingaben des Schreibens („survey.name“), beide als Text.
  const errors = useFormError<string>()
  const seq = useRef(0)
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const set = <K extends keyof RentIncreaseValue>(key: K, v: RentIncreaseValue[K]) => setValue((old) => ({ ...old, [key]: v }))
  const setL = <K extends keyof RentLetterValue>(key: K, v: RentLetterValue[K]) => setLetter((old) => ({ ...old, [key]: v }))
  // Die Spanne der Rechnung zieht die des Schreibens mit (Durchsicht S2).
  const setRange = (key: 'rangeLow' | 'rangeHigh', text: string) => {
    const before = { low: value.rangeLow, high: value.rangeHigh }
    setLetter((old) => followPlanRange(old, before, key === 'rangeLow' ? { ...before, low: text } : { ...before, high: text }))
    set(key, text)
  }
  // Drei Vergleichswohnungen setzen die Vergleichsmiete der Rechnung, solange sie nicht von Hand geändert ist (#793,
  // `followComparables`); ohne Änderung bleibt der Zustand derselbe und die Rechnung läuft nicht neu.
  // Gezählt wird nur eine Änderung der Wohnungen oder des Begründungsmittels (Durchsicht K1, `before`).
  const letterBefore = useRef(letter)
  useEffect(() => {
    const before = letterBefore.current
    letterBefore.current = letter
    setValue((v) => followComparables(v, letter, before))
  }, [letter])

  // Vergleichswohnungen aus dem eigenen Bestand (#793): geladen, sobald das Begründungsmittel sie verlangt, einmal je Fenster.
  // Scheitert es, bleibt die Eingabe von Hand, und ein Satz sagt es.
  const wantsComparables = letter.justification === 'comparables'
  const [stockOffer, setStockOffer] = useState<RentComparableOffer | null>(null)
  const [stockError, setStockError] = useState<string | null>(null)
  const stockAsked = useRef(false)
  useEffect(() => {
    if (!wantsComparables || stockAsked.current) return
    stockAsked.current = true
    api<RentComparableOffer>(withProperty(`/api/tenancies/${tenancy.id}/rent-increase/comparables`, propertyId))
      .then(setStockOffer)
      .catch((e: unknown) => setStockError(errorText(e)))
  }, [wantsComparables, tenancy.id, propertyId])

  // #1041: Dient die Wohnung in offenen Verlangen anderer Mietverhältnisse als Vergleichswohnung? Nur ein Hinweis; scheitert
  // das Laden, fehlt er.
  const [comparableUses, setComparableUses] = useState<RentComparableUse[]>([])
  useEffect(() => {
    api<RentComparableUse[]>(withProperty(`/api/tenancies/${tenancy.id}/rent-increase/comparable-uses`, propertyId)).then(setComparableUses).catch(() => setComparableUses([]))
  }, [tenancy.id, propertyId])
  const useNote = comparableUseNote(comparableUses)
  const frozenNote = draftFrozenNote(increases ?? [])

  const loadIncreases = useCallback(() => {
    api<RentIncreaseView[]>(withProperty(`/api/tenancies/${tenancy.id}/rent-increases`, propertyId)).then(setIncreases).catch((e: unknown) => toast(errorText(e), 'error'))
  }, [tenancy.id, propertyId])
  useEffect(loadIncreases, [loadIncreases])
  const list = useRef<HTMLElement>(null)
  // Rechnung und Formular darüber laden nach und schöben das Schreiben wieder aus dem Bild: Es bleibt oben stehen, bis der
  // Nutzer selbst etwas tut. Gerollt wird nur der Körper, `scrollIntoView` schob auch den Dialog weg (leeres Fenster).
  const jumpDone = useRef(jumpTo === null)
  useEffect(() => {
    if (jumpDone.current || increases === null) return
    const target = [...(list.current?.querySelectorAll<HTMLElement>('[data-increase]') ?? [])].find((e) => e.dataset.increase === jumpTo)
    const box = target?.closest('.drawer-body')
    if (!target || !box) return
    target.focus({ preventScroll: true })
    const align = () => { if (!jumpDone.current) box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - 16 }
    align()
    const stop = () => { jumpDone.current = true }
    const events = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const
    for (const e of events) window.addEventListener(e, stop, { capture: true, passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(align)
    for (const child of box.children) observer?.observe(child)
    return () => {
      observer?.disconnect()
      for (const e of events) window.removeEventListener(e, stop, { capture: true })
    }
  }, [increases, jumpTo])

  // Die heute geltende Stufe, nach dem Tag des Servers, solange keiner bekannt ist nach dem des Rechners (Durchsicht S4).
  const todayMonth = (serverToday ?? todayIso()).slice(0, 7)
  const current = [...tenancy.baseRents].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).filter((r) => r.from <= todayMonth).at(-1)
  const stepBase = current?.index?.base ?? null

  // Die Rechnung folgt dem Zustand des Fensters; jede Änderung verwirft die alte (Folgenummer gegen späte Antworten).
  useEffect(() => {
    const n = ++seq.current
    setPlan(null)
    errors.clear()
    const built = rentIncreaseRequest(value, { stepBase })
    if ('problems' in built) {
      setNote(built.problems.map((p) => p.text).join(' '))
      setPending(false)
      return
    }
    setNote(null)
    setPending(true)
    const timer = setTimeout(() => {
      api<PlanWithToken>(withProperty(`/api/tenancies/${tenancy.id}/rent-increase/plan`, propertyId), { method: 'POST', body: JSON.stringify(built.body) })
        .then((p) => {
          if (n !== seq.current) return
          setPending(false)
          setPlan(p)
          setLastPlan(p)
          setServerToday(p.today)
          if (p.capBaseDay) setCapDay(p.capBaseDay)
        })
        .catch((e: unknown) => {
          if (n !== seq.current) return
          setPending(false)
          errors.set(errorText(e), { focus: false })
        })
    }, PLAN_DELAY_MS)
    return () => clearTimeout(timer)
    // `errors` ändert sich mit jeder Meldung; neu gerechnet wird nur bei geänderten Eingaben.
  }, [value, tenancy.id, stepBase, increases])

  // #793: die eigenen Texte dieses Schreibens als Vorlage des Objekts; danach gelten sie aus der Vorlage.
  async function saveTextsForProperty() {
    const problems = rentLetterInput(letter, value.kind, senderMissing)
    const own = ownRentTextsBody(letter.texts)
    if ('problems' in problems && problems.problems.some((p) => p.field?.startsWith('texts.') === true)) {
      errors.report(problems.problems.filter((p) => p.field?.startsWith('texts.') === true))
      return
    }
    if (!propertyId || Object.keys(own).length === 0) return
    try {
      await api(`/api/properties/${propertyId}/rent-letter-texts/${value.kind}`, { method: 'PUT', body: JSON.stringify({ texts: own }) })
      await loadRentTemplates()
      setLetter((old) => ({ ...old, texts: emptyRentTexts() }))
      toast('Texte als Vorlage für dieses Objekt gespeichert.')
    } catch (e) {
      errors.set(errorText(e))
    }
  }

  // Durchsicht S4: die Vorlage des Objekts für einen Baustein entfernen; danach gilt die Vorlage aller Objekte oder die Vorgabe.
  async function removePropertyText(block: RentLetterBlock) {
    if (!propertyId) return
    try {
      await api(`/api/properties/${propertyId}/rent-letter-texts/${value.kind}`, { method: 'PUT', body: JSON.stringify({ texts: { [block]: null } }) })
      await loadRentTemplates()
      toast(`${rentBlockLabel(block)}: Vorlage des Objekts entfernt.`)
    } catch (e) {
      errors.set(errorText(e))
    }
  }

  // Ein Schreiben als Entwurf: Rechnung mit der Marke des gezeigten Plans, Eingaben des Schreibens geprüft wie auf dem Server.
  async function createDraft() {
    // Derselbe Rumpf wie in der Rechnung, auch mit dem Basisjahr der Stufe (Durchsicht K2).
    const built = rentIncreaseRequest(value, { stepBase })
    const checked = rentLetterInput(letter, value.kind, senderMissing)
    if ('problems' in built || 'problems' in checked) {
      errors.report([...('problems' in built ? built.problems : []), ...('problems' in checked ? checked.problems : [])])
      return
    }
    if (!plan || draftUnavailable(plan) !== null) return
    const creating: RentIncreaseKept = { value, letter, startKind: opened.startKind }
    try {
      await api<RentIncreaseView>(withProperty(`/api/tenancies/${tenancy.id}/rent-increases`, propertyId), { method: 'POST', body: JSON.stringify({ request: built.body, letter: checked.body, ...(value.kind === 'comparison' && letter.equipmentIds.length > 0 ? { equipmentIds: letter.equipmentIds } : {}), token: plan.token }) })
      toast('Schreiben als Entwurf angelegt.')
      setSaved(creating)
      loadIncreases()
    } catch (e) {
      errors.set(errorText(e))
      loadIncreases()
    }
  }
  // `steps`: Die Aktion kann die Kaltmiete-Staffel ändern. Auch nach einer Ablehnung wird neu geladen: Eine 409 heißt
  // gerade, dass sich der Stand geändert hat.
  // Ob die Aktion gelungen ist.
  async function act(url: string, init: RequestInit, done: string, steps = false): Promise<boolean> {
    let failed: string | null = null
    try {
      await api<unknown>(url, init)
    } catch (e) {
      failed = errorText(e)
    }
    loadIncreases()
    // Erst neu laden, dann melden: Wer nach der Meldung schließt und das Mietverhältnis öffnet, sieht den neuen Stand.
    if (steps) await Promise.resolve(onChanged?.()).catch(() => {})
    if (failed === null) toast(done)
    else toast(failed, 'error')
    return failed === null
  }
  async function send(x: RentIncreaseView, receivedOn: string) {
    if (!(await confirm(sendQuestion(x, receivedOn, x.basis.sender.name.trim() === '')))) return
    await act(withProperty(`/api/rent-increases/${x.id}/send`, propertyId), { method: 'POST', body: JSON.stringify({ receivedOn, token: x.token }) }, 'Als versendet markiert.', true)
  }
  async function decide(x: RentIncreaseView, decision: RentIncreaseDecision, agreedCents: number | null, decidedOn: string) {
    if (!(await confirm(decisionQuestion(x, decision, agreedCents)))) return
    await act(withProperty(`/api/rent-increases/${x.id}/status`, propertyId), { method: 'POST', body: JSON.stringify({ status: decision, agreedCents, decidedOn, token: x.token }) }, `${RENT_INCREASE_STATUS_LABELS[decision]}: gespeichert.`, true)
  }
  async function undo(x: RentIncreaseView) {
    const step = undoStep(x)
    if (!step || !(await confirm(step.question))) return
    await act(withProperty(`/api/rent-increases/${x.id}/undo`, propertyId), { method: 'POST', body: JSON.stringify({ token: x.token }) }, x.status === 'sent' ? 'Versand ungeschehen gemacht.' : 'Eingetragene Antwort gelöscht.', true)
  }
  // Vor dem Druck eines Entwurfs, der noch nicht zugehen darf, die Rückfrage mit dem frühesten Tag (Durchsicht S1); ebenso
  // vor dem Speichern als PDF (#1017).
  async function print(x: RentIncreaseView, output: PrintOutput) {
    const early = notYetNote(x)
    if (early && !(await confirm({ ...rentIncreasePrintWords(output), message: early }))) return
    setPrinting({ increase: x, output })
  }
  async function remove(x: RentIncreaseView) {
    if (!(await confirm({ title: 'Entwurf löschen?', message: 'Der Entwurf des Schreibens wird gelöscht. Ihre Eingaben in diesem Fenster bleiben stehen.', confirmLabel: 'Löschen', danger: true }))) return
    // Mit dem Entwurf ist auch weg, was die Eingaben als gespeichert gelten ließ: Sie sind wieder ungespeichert, und
    // „Schließen“ fragt.
    if (await act(withProperty(`/api/rent-increases/${x.id}`, propertyId), { method: 'DELETE', body: JSON.stringify({ token: x.token }) }, 'Entwurf gelöscht.')) setSaved(null)
  }
  // „Hier beheben“ zu den Angaben am Mietverhältnis verlässt das Fenster, ohne zu fragen: Die Eingaben gehen mit, und die
  // Seite öffnet das Fenster danach mit ihnen wieder (#793).
  const gap = tenancyGap(tenancy)

  const comparison = value.kind === 'comparison'
  // Solange als PDF gespeichert wird (#1017), bleibt das Fenster offen, sonst verschwände das Blatt (Durchsicht M1).
  const savingPdf = printing?.output === 'pdf'
  const busy = saving.busy || savingPdf
  return (
    <Drawer open title={`Mieterhöhung: ${tenancy.tenantName}`} width={640} cancelLabel="Schließen" hint="Esc schließt"
      onClose={onClose} value={shown} changedFrom={{ value: opened }} errors={errors} busy={busy}>
      <p className="m-0">
        Art der Miete: {tenancy.rentKind ? RENT_KIND_LABELS[tenancy.rentKind] : 'nicht angegeben'}
        {current && <> · bisher {fmtEuro(current.monthlyCents)} ab {monthLabel(current.from)}</>}.
        {' '}Gespeichert wird erst ein Schreiben, als Entwurf.
      </p>
      {gap && (
        <NoticeBox level="hint" title={gap.title} fix={onEditTenancy ? { label: 'Hier beheben → Mietverhältnis', disabled: busy, onClick: () => onEditTenancy({ value, letter, startKind: opened.startKind }, gap.field) } : null}>
          {gap.text}
        </NoticeBox>
      )}
      {useNote && <NoticeBox level="hint" title="Wohnung dient als Vergleichswohnung">{useNote}</NoticeBox>}
      {frozenNote && <NoticeBox level="info">{frozenNote}</NoticeBox>}
      {/* Durchsicht K7: Ein offener Entwurf unterdrückt die Erinnerung in „Demnächst fällig“ (upcomingDeadlines.ts). */}
      {increases?.filter((x) => x.status === 'draft').map((x) => (
        <NoticeBox key={x.id} level="info">
          Ein Entwurf vom {fmtDate(x.createdOn)} ist noch offen; solange erinnert das Cockpit nicht an eine mögliche Mieterhöhung. Speichern Sie ihn als versendet, sobald er zugegangen ist, oder löschen Sie ihn.
        </NoticeBox>
      ))}

      <div className="field-grid">
        <Field label="Art der Erhöhung">
          <select value={value.kind} onChange={(e) => set('kind', e.target.value === 'index' ? 'index' : 'comparison')}>
            {rentIncreaseKindOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Zugang beim Mieter" hint="Leer heißt heute. Maßgeblich ist der Tag, an dem das Schreiben ankommt, nicht der Versand." {...errors.field('receivedOn')}>
          <input type="date" value={value.receivedOn} onChange={(e) => set('receivedOn', e.target.value)} />
        </Field>
        <MonthField label="Wirksam ab" value={value.effectiveFrom} placeholder="frühestmöglich" onChange={(v) => set('effectiveFrom', v)} {...errors.field('effectiveFrom')} />
      </div>

      <fieldset className="grid gap-2">
        <legend className="field-legend">Bestätigungen</legend>
        <label className="checkline">
          <input type="checkbox" checked={value.allStepsEntered} onChange={(e) => set('allStepsEntered', e.target.checked)} />
          <span>Alle Änderungen der Kaltmiete seit Mietbeginn stehen mit ihrer Art in der Staffel, bei einer Staffelmiete auch die künftigen Stufen.</span>
        </label>
        <label className="checkline">
          <input type="checkbox" checked={value.residential} onChange={(e) => set('residential', e.target.checked)} />
          <span>Die Wohnung ist Wohnraum, nicht preisgebunden und nicht nur zum vorübergehenden Gebrauch vermietet.</span>
        </label>
        {comparison && (
          <label className="checkline">
            <input type="checkbox" checked={value.noThirdPartyFunds} onChange={(e) => set('noThirdPartyFunds', e.target.checked)} />
            <span>Für die Wohnung sind keine Fördermittel oder Zuschüsse Dritter geflossen.</span>
          </label>
        )}
      </fieldset>

      {comparison ? (
        <div className="field-grid">
          <Field label={<><Term id="comparisonRent">Vergleichsmiete</Term> je m² €</>} hint={comparisonFromComparables(value, letter) ? COMPARABLES_RENT_HINT : undefined} {...errors.field('comparison')}>
            <input value={value.comparison} inputMode="decimal" placeholder="z. B. 8,50" onChange={(e) => set('comparison', e.target.value)} />
          </Field>
          <Field label="Spanne von €/m²" {...errors.field('rangeLow')}>
            <input value={value.rangeLow} inputMode="decimal" onChange={(e) => setRange('rangeLow', e.target.value)} />
          </Field>
          <Field label="Spanne bis €/m²" {...errors.field('rangeHigh')}>
            <input value={value.rangeHigh} inputMode="decimal" onChange={(e) => setRange('rangeHigh', e.target.value)} />
          </Field>
          <Field label="Tatsächliche Wohnfläche m²" hint="Vorbelegt mit der Fläche der Wohnung; maßgeblich ist die tatsächliche." {...errors.field('area')}>
            <input value={value.area} inputMode="decimal" onChange={(e) => set('area', e.target.value)} />
          </Field>
          <Field label={<>Verordnung zur <Term id="rentCap">Kappungsgrenze</Term></>} hint={RENT_CAP_HINT}>
            <select value={value.rentCap} onChange={(e) => {
              const found = rentCapOptions().find((o) => o.value === e.target.value)
              if (found) set('rentCap', found.value)
            }}>
              {rentCapOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {(tenancy.costModel === 'inclusive' || tenancy.heatingModel === 'inclusive') && (
            <Field label="Enthaltene Betriebskosten € je Monat" hint="Der Betrag, der tatsächlich auf die Wohnung entfällt, etwa aus der letzten Abrechnung." {...errors.field('operatingCosts')}>
              <input value={value.operatingCosts} inputMode="decimal" onChange={(e) => set('operatingCosts', e.target.value)} />
            </Field>
          )}
          {plan?.needs.includes('rentAtCapDate') || value.rentAtCapDate !== '' ? (
            <Field label={capDay ? `Miete am ${fmtDate(capDay)} €` : 'Miete am Stichtag €'} hint="Die Miete, die am Stichtag der Kappungsgrenze vereinbart war (bei jüngerem Mietverhältnis die Miete bei Mietbeginn). Ändert sich der Stichtag, fragt Mietfuchs neu." {...errors.field('rentAtCapDate')}>
              <input value={value.rentAtCapDate} inputMode="decimal" onChange={(e) => {
                const text = e.target.value
                setValue((old) => ({ ...old, rentAtCapDate: text, rentAtCapDateOn: capDay ?? '' }))
              }} />
            </Field>
          ) : null}
          <Field label="Verlangte Miete €" hint="Leer heißt der Höchstbetrag." {...errors.field('requested')}>
            <input value={value.requested} inputMode="decimal" onChange={(e) => set('requested', e.target.value)} />
          </Field>
        </div>
      ) : null}
      {comparison && (
        <fieldset className="grid gap-2">
          <legend className="field-legend"><Term id="rentFeatures">Merkmale der Wohnung</Term></legend>
          <p className="m-0">{FEATURES_HINT}</p>
          {value.features.map((f, i) => {
            const setF = (patch: Partial<RentFeatureValue>) => set('features', value.features.map((x, k) => (k === i ? { ...x, ...patch } : x)))
            return (
              <div key={i} className="field-grid" data-feature={i}>
                <Field label={`Merkmal ${i + 1}`} {...errors.field(`features.${i}.label`)}>
                  <input value={f.label} required placeholder="z. B. Balkon" onChange={(e) => setF({ label: e.target.value })} />
                </Field>
                <Field label="Zu- oder Abschlag">
                  <select value={f.direction} onChange={(e) => {
                    const found = featureDirectionOptions().find((o) => o.value === e.target.value)
                    if (found) setF({ direction: found.value })
                  }}>
                    {featureDirectionOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label="Wert" {...errors.field(`features.${i}.amount`)}>
                  <input value={f.amount} required={!f.byTenant} inputMode="decimal" placeholder={f.kind === 'percent' ? 'z. B. 5' : 'z. B. 0,30'} onChange={(e) => setF({ amount: e.target.value })} />
                </Field>
                <Field label="Einheit">
                  <select value={f.kind} onChange={(e) => {
                    const found = featureKindOptions().find((o) => o.value === e.target.value)
                    if (found) setF({ kind: found.value })
                  }}>
                    {featureKindOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <label className="checkline">
                  <input type="checkbox" checked={f.byTenant} onChange={(e) => setF({ byTenant: e.target.checked })} />
                  <span>Vom Mieter auf eigene Kosten geschaffen (bleibt außer Betracht)</span>
                </label>
                <button type="button" className="icon-btn danger" aria-label={`Merkmal ${i + 1} entfernen`} onClick={() => set('features', value.features.filter((_, k) => k !== i))}>🗑</button>
              </div>
            )
          })}
          <div>
            <button type="button" className="btn small secondary field-add" onClick={() => set('features', [...value.features, emptyFeature()])}>+ weiteres Merkmal</button>
          </div>
          {unit && (
            <RentEquipmentSection propertyId={propertyId} unitId={unit.id} parentUnitId={unit.parentUnitId} tenancyId={tenancy.id} features={value.features}
              day={equipmentDay(value.effectiveFrom, (plan ?? lastPlan)?.effectiveFrom, localToday())}
              chosen={letter.equipmentIds} onChoose={(ids) => setLetter((old) => ({ ...old, equipmentIds: ids }))}
              onAdd={(added) => set('features', [...value.features.filter((f) => f.label.trim() !== '' || f.amount.trim() !== ''), ...added])} />
          )}
        </fieldset>
      )}
      {comparison ? null : (
        <div className="field-grid">
          <MonthField label={<><Term id="indexRent">Ausgangsindex</Term>, Monat</>} value={value.fromMonth} placeholder="laut Staffel" onChange={(v) => set('fromMonth', v)} {...errors.field('fromMonth')} />
          <Field label="Ausgangsindex, Wert" {...errors.field('fromValue')}>
            <input value={value.fromValue} inputMode="decimal" onChange={(e) => set('fromValue', e.target.value)} />
          </Field>
          <Field label="Ausgangsindex, Basisjahr" {...errors.field('fromBase')}>
            <input value={value.fromBase} inputMode="numeric" placeholder={CURRENT_INDEX_BASE} onChange={(e) => set('fromBase', e.target.value)} />
          </Field>
          <MonthField label="Neuer Index, Monat" value={value.toMonth} onChange={(v) => set('toMonth', v)} {...errors.field('toMonth')} />
          <Field label="Neuer Index, Wert" {...errors.field('toValue')}>
            <input value={value.toValue} inputMode="decimal" placeholder="z. B. 106,1" onChange={(e) => set('toValue', e.target.value)} />
          </Field>
          <Field label="Neuer Index, Basisjahr" {...errors.field('toBase')}>
            <input value={value.toBase} inputMode="numeric" placeholder={CURRENT_INDEX_BASE} onChange={(e) => set('toBase', e.target.value)} />
          </Field>
        </div>
      )}

      <section aria-label="Rechnung" aria-live="polite" className="grid gap-2">
        <h3>Rechnung</h3>
        {note && <p className="muted">{note}</p>}
        {!note && !plan && <p className="muted">{pending ? 'Mietfuchs rechnet …' : 'Die Rechnung ist nicht gelungen; den Grund nennt die Meldung des Fensters.'}</p>}
        {plan && <RentIncreasePlanView plan={plan} />}
      </section>

      {/* #793: bei der Vergleichsmiete schon, solange nur Angaben fehlen; angelegt wird erst aus „Möglich“ oder „Noch nicht möglich“. */}
      {/* Sichtbar nach der letzten Rechnung, damit die Eingaben beim Neurechnen stehen bleiben und den Fokus behalten (eine
          Vergleichswohnung ändert die Vergleichsmiete und damit die Rechnung); angelegt wird nur aus der aktuellen. */}
      {lastPlan && lastPlan.kind === value.kind && letterInputsShown(lastPlan, value.kind) && (
        <LetterInputs kind={value.kind} letter={letter} setL={setL} setLetter={setLetter} errors={errors}
          plan={plan ?? (pending ? lastPlan : null)} sourceLine={comparablesSourceLine(value, letter)}
          stockOffer={stockOffer} stockError={stockError}
          unavailable={(plan ? draftUnavailable(plan) : pending ? RECALCULATING : NOT_CALCULATED) ?? (textsTemplates ? null : TEXTS_NOT_LOADED)}
          noSender={noSender} paperOnly={nameless && paper === true}
          busy={busy} onCreate={() => void saving.run(createDraft)}
          texts={(
            <RentLetterTextsSection kind={value.kind} own={letter.texts} templates={textsTemplates} loadError={rentTemplatesError} errors={errors}
              onRetry={() => void loadRentTemplates()} onRemoveProperty={(b) => void saving.run(() => removePropertyText(b))}
              values={rentTextPreviewValues({
                kind: value.kind, recipientName: letter.recipientName, letterSalutation: tenancy.letterSalutation, unitName: unit?.name ?? '',
                address: unitAddress(entranceOf(unit, units), property), propertyName: property?.name ?? '', currentCents: lastPlan.currentCents, newCents: lastPlan.newCents,
                effectiveFrom: lastPlan.effectiveFrom, landlordName: landlord?.landlordName ?? '', today: localToday(),
              })}
              canSaveProperty={propertyId !== undefined} busy={busy}
              onChange={(f) => setLetter((old) => ({ ...old, texts: f(old.texts) }))}
              onSaveProperty={() => void saving.run(saveTextsForProperty)} />
          )} />
      )}

      <section ref={list} aria-label="Verlangen und Erklärungen" className="grid gap-2">
        <h3>Verlangen und Erklärungen</h3>
        {increases === null && <p className="muted">Mietfuchs lädt …</p>}
        {increases?.length === 0 && <p className="muted">Für dieses Mietverhältnis ist noch kein Schreiben angelegt.</p>}
        {/* #735: wo der Browser seine Kopf- und Fußzeilen trotzdem druckt (Safari), der Weg, sie abzuschalten */}
        {(increases?.length ?? 0) > 0 && linesNote && <p className="muted m-0">{linesNote}</p>}
        {paperSkipped && (increases?.length ?? 0) > 0 && <NoticeBox level="info" title="Briefpapier druckt dieser Browser nicht">{PAPER_BROWSER_NOTE}</NoticeBox>}
        {logoNote && (increases?.length ?? 0) > 0 && <NoticeBox level="info" title={logoNote.title} action={logoNote.text} />}
        {increases?.map((x) => (
          <IncreaseItem key={x.id} x={x} busy={busy} landlord={landlord} onPrint={(output) => void print(x, output)}
            onSend={(receivedOn) => void saving.run(() => send(x, receivedOn))}
            onDecide={(decision, agreedCents, decidedOn) => void saving.run(() => decide(x, decision, agreedCents, decidedOn))}
            onDelete={() => void saving.run(() => remove(x))}
            onUndo={() => void saving.run(() => undo(x))} />
        ))}
      </section>
      {printing && <RentIncreasePrint increase={printing.increase} output={printing.output} propertyId={property?.id ?? unit?.propertyId}
        pdfName={letterPdfName({ when: printing.increase.effectiveFrom, what: 'Mieterhöhung', unit: unit?.name, tenant: tenancy.tenantName })} onDone={() => setPrinting(null)} />}
    </Drawer>
  )
}

// Die Rechnung: Zustand als Wort, Daten, Warnungen, Herleitung und Gründe. Auch auf der Musterseite.
export function RentIncreasePlanView({ plan }: { plan: RentIncreasePlan }) {
  return (
    <>
      <p className="m-0">
        <span className={`badge ${RENT_INCREASE_STATE_BADGES[plan.state]}`} data-rent-increase-state={plan.state}>{RENT_INCREASE_STATE_LABELS[plan.state]}</span>
        {plan.newCents !== null && plan.currentCents !== null && <> {fmtEuro(plan.currentCents)} → <strong>{fmtEuro(plan.newCents)}</strong></>}
      </p>
      <dl className="grid gap-1">
        {plan.earliestReceivedOn && <div><dt className="muted">Frühester Zugang</dt><dd>{earliestReceivedText(plan.earliestReceivedOn, todayIso())}</dd></div>}
        {plan.effectiveFrom && <div><dt className="muted">Wirksam ab</dt><dd>{monthLabel(plan.effectiveFrom)}</dd></div>}
        {plan.consent && (
          <div>
            <dt className="muted"><Term id="consentPeriod">Zustimmungsfrist</Term></dt>
            <dd>
              {/* Unten steht vielleicht ein schon versandtes mit eigenen Fristen (#1178) */}
              neues Verlangen, Zugang am {fmtDate(plan.receivedOn)}: bis {fmtDate(plan.consent.consentEnd)}
              {/* Durchsicht K4: das verlängerte Ende, wenn es abweicht; ob § 193 BGB hier greift, ist offen (Gründe). */}
              {plan.consent.consentEndOnWorkday !== plan.consent.consentEnd && <>, nach § 193 BGB bis {fmtDate(plan.consent.consentEndOnWorkday)} (Ende an Wochenende oder Feiertag)</>}
              ; Klage ab {fmtDate(plan.consent.suitFrom)} bis {fmtDate(plan.consent.suitEnd)}
            </dd>
          </div>
        )}
        {plan.maxCents !== null && plan.kind === 'comparison' && <div><dt className="muted">Höchstbetrag</dt><dd>{fmtEuro(plan.maxCents)}</dd></div>}
      </dl>
      {plan.warnings.map((w, i) => <NoticeBox key={i} level="warning">{w}</NoticeBox>)}
      {plan.steps.length > 0 && (
        <details>
          <summary>Herleitung</summary>
          <ol className="calc-steps-list">
            {plan.steps.map((s, i) => <li key={i}><span className="muted">{s.label}:</span> {s.value}</li>)}
          </ol>
        </details>
      )}
      {plan.staggered && (
        <details>
          <summary>Stufen der Staffelmiete</summary>
          <ul>
            {plan.staggered.steps.map((s) => <li key={s.from}>ab {monthLabel(s.from)}: {fmtEuro(s.cents)}</li>)}
          </ul>
          {plan.staggered.notes.map((n, i) => <p key={i} className="muted">{n}</p>)}
        </details>
      )}
      <ul className="grid gap-1">
        {plan.reasons.map((r, i) => <li key={i}>{r}</li>)}
      </ul>
    </>
  )
}

// Die Eingaben für das Schreiben (PR 3): Begründungsmittel mit seinen Angaben, die Frage nach dem qualifizierten
// Mietspiegel (§ 558a Abs. 3 BGB), Empfänger mit den Bestätigungen zu Vermietern und Mietern, Zusatzabsatz.
// #793: die freien Texte des Schreibens. Je Baustein der geltende Text (Vorgabe, Vorlage aller Objekte, des Objekts)
// und darüber ein eigener nur für dieses Schreiben; warum der Rest fest steht, sagt ein Satz mit den Vorschriften.
const TEXTS_NOT_LOADED = 'Angelegt wird erst, wenn die Vorlagen der Texte geladen sind.'
function RentLetterTextsSection({ kind, own, templates, loadError, onRetry, onRemoveProperty, errors, values, canSaveProperty, busy, onChange, onSaveProperty }: {
  kind: RentIncreaseKind
  own: RentOwnTexts
  // Die Vorlagen der Art; `null`, solange sie laden oder wenn das Laden scheiterte (`loadError`).
  templates: RentLetterTemplates | null
  loadError: string | null
  onRetry: () => void
  onRemoveProperty: (b: RentLetterBlock) => void
  errors: ReturnType<typeof useFormError<string>>
  values: Parameters<typeof RentLetterTextFields>[0]['values']
  canSaveProperty: boolean
  busy: boolean
  onChange: (f: (old: RentOwnTexts) => RentOwnTexts) => void
  onSaveProperty: () => void
}) {
  const base = mergeRentLetterTexts(templates?.installation, templates?.property ?? undefined)
  const layers = { installation: templates?.installation ?? {}, property: templates?.property ?? null }
  const hasOwn = Object.keys(ownRentTextsBody(own)).length > 0
  // Durchsicht S4: '' heißt „weglassen“, nicht „die Vorlage darüber“; als Vorlage des Objekts gespeichert gilt das dort.
  const omitted = RENT_LETTER_BLOCK_IDS.filter((b) => own[b] === '' && !RENT_LETTER_REQUIRED.includes(b))
  return (
    <fieldset className="grid gap-2">
      <legend className="field-legend">Texte des Schreibens</legend>
      <p className="muted m-0">{fixedPartsNote(kind)}</p>
      <p className="muted m-0">{freeTextHint(kind)}</p>
      {loadError && (
        <NoticeBox level="error" action={`Die Vorlagen der Texte ließen sich nicht laden. ${loadError}`}>
          <div><button type="button" className="btn small secondary" onClick={onRetry}>Erneut versuchen</button></div>
        </NoticeBox>
      )}
      {!loadError && !templates && <p className="muted m-0" role="status">Die Vorlagen der Texte werden geladen …</p>}
      {templates && (
        <RentLetterTextFields own={own} base={base} levelOf={(b: RentLetterBlock) => rentTextLevel(own, layers, b)}
          baseLabel="es gilt die Vorlage" restoreLabel="Vorlage wiederherstellen"
          omittedNote="Der Absatz entfällt in diesem Schreiben. Soll die Vorlage gelten, wählen Sie „Vorlage wiederherstellen“."
          extra={(b, level) => level === 'property' && canSaveProperty && (
            <button type="button" className="btn small ghost" disabled={busy} onClick={() => onRemoveProperty(b)}>
              Vorlage des Objekts entfernen<span className="sr-only">{` (${rentBlockLabel(b)})`}</span>
            </button>
          )}
          values={values} errors={errors} onChange={onChange} />
      )}
      {templates && canSaveProperty && (
        <div className="flex gap-2 flex-wrap items-center">
          <button type="button" className="btn secondary" disabled={busy || !hasOwn} onClick={onSaveProperty}>Als Vorlage für dieses Objekt speichern</button>
          {!hasOwn && <span className="muted">Erst mit eigenem Text in einem Feld.</span>}
          {omitted.length > 0 && <span className="muted">{`Geleert entfällt ${omitted.map(rentBlockLabel).join(' und ')} dann in allen Schreiben dieses Objekts, auch wenn eine Vorlage für alle Objekte etwas vorsieht.`}</span>}
        </div>
      )}
    </fieldset>
  )
}

function LetterInputs({ kind, letter, setL, setLetter, errors, plan, sourceLine, stockOffer, stockError, unavailable, noSender, paperOnly, busy, onCreate, texts }: {
  texts: ReactNode
  kind: RentIncreasePlan['kind']
  letter: RentLetterValue
  setL: <K extends keyof RentLetterValue>(key: K, v: RentLetterValue[K]) => void
  setLetter: (f: (old: RentLetterValue) => RentLetterValue) => void
  errors: ReturnType<typeof useFormError<string>>
  // Die Rechnung, nach der die Warnungen des Schreibens gehen: während des Neurechnens die letzte, ohne Rechnung keine
  // (keine Warnung aus einem überholten Stand, Durchsicht S1).
  plan: RentIncreasePlan | null
  // Welcher Wert als Vergleichsmiete gilt, unter den Vergleichswohnungen (`comparablesSourceLine`).
  sourceLine: string | null
  // Die Wohnungen des eigenen Bestands zur Auswahl (#793); `null`, solange sie laden oder wenn das Laden scheiterte.
  stockOffer: RentComparableOffer | null
  stockError: string | null
  // Warum „Schreiben als Entwurf anlegen“ gesperrt ist (`draftUnavailable`, oder es wird neu gerechnet), sonst `null`.
  unavailable: string | null
  // Die Warnung, wenn kein Vermieter eingetragen ist und kein Briefpapier ihn tragen kann; dann lässt sich der Briefkopf
  // nicht bestätigen (das Häkchen ist gesperrt und nicht verlangt). `paperOnly`: kein Name, aber Briefpapier.
  noSender: string | null
  paperOnly: boolean
  busy: boolean
  onCreate: () => void
}) {
  const checked = rentLetterInput(letter, kind, noSender !== null)
  const warnings = 'body' in checked && plan ? rentLetterWarnings(checked.body, plan, localToday()) : []
  const reasonId = useId()
  const survey = (at: 'survey' | 'qualified', s: RentSurveyValue, title: string) => {
    const setS = (k: keyof RentSurveyValue, v: string) => setLetter((old) => ({ ...old, [at]: { ...old[at], [k]: v } }))
    return (
      <fieldset className="grid gap-2">
        <legend className="field-legend">{title}</legend>
        <div className="field-grid">
          <Field label="Name" width="l" {...errors.field(`${at}.name`)}><input value={s.name} placeholder="Mietspiegel der Stadt …" onChange={(e) => setS('name', e.target.value)} /></Field>
          <MonthField label="Stand" value={s.asOf} onChange={(v) => setS('asOf', v)} {...errors.field(`${at}.asOf`)} />
          <Field label="Feld bzw. Einordnung der Wohnung" width="full" {...errors.field(`${at}.field`)}><input value={s.field} onChange={(e) => setS('field', e.target.value)} /></Field>
          <Field label="Spanne von €/m²" {...errors.field(`${at}.range`)}><input value={s.low} inputMode="decimal" onChange={(e) => setS('low', e.target.value)} /></Field>
          <Field label="Spanne bis €/m²"><input value={s.high} inputMode="decimal" onChange={(e) => setS('high', e.target.value)} /></Field>
          <Field label="Wo allgemein zugänglich" width="l" hint="Etwa die Internetadresse. Leer heißt: Der Mietspiegel liegt dem Schreiben bei." {...errors.field(`${at}.availableAt`)}>
            <input value={s.availableAt} onChange={(e) => setS('availableAt', e.target.value)} />
          </Field>
        </div>
      </fieldset>
    )
  }
  return (
    <section aria-label="Schreiben" className="grid gap-2">
      <h3>Schreiben</h3>
      {kind === 'comparison' && (
        <>
          <div className="field-grid">
            <Field label={<Term id="rentJustification">Begründungsmittel</Term>} {...errors.field('justification')}>
              <select value={letter.justification} onChange={(e) => {
                const found = justificationOptions().find((o) => o.value === e.target.value)
                if (found) setL('justification', found.value)
              }}>
                {justificationOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label={<>Gibt es für die Gemeinde einen <Term id="qualifiedRentSurvey">qualifizierten Mietspiegel</Term>?</>} required
              hint="Seine Angaben gehören in jedes Schreiben, auch wenn Sie anders begründen (§ 558a Abs. 3 BGB)." {...errors.field('qualifiedSurvey')}>
              <select value={letter.qualifiedSurvey} onChange={(e) => {
                const found = qualifiedSurveyOptions().find((o) => o.value === e.target.value)
                if (found) setL('qualifiedSurvey', found.value)
              }}>
                {qualifiedSurveyOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
          </div>
          {letter.justification === 'survey' && survey('survey', letter.survey, letter.qualifiedSurvey === 'yes' ? 'Qualifizierter Mietspiegel' : 'Mietspiegel')}
          {letter.justification !== 'survey' && letter.qualifiedSurvey === 'yes' && survey('qualified', letter.qualified, 'Angaben des qualifizierten Mietspiegels')}
          {letter.justification === 'expert' && (
            <div className="field-grid">
              <Field label="Sachverständiger" width="l" hint="Öffentlich bestellt und vereidigt; das Gutachten liegt dem Schreiben bei." {...errors.field('expert.name')}><input value={letter.expertName} onChange={(e) => setL('expertName', e.target.value)} /></Field>
              <Field label="Datum des Gutachtens" {...errors.field('expert.date')}><input type="date" value={letter.expertDate} onChange={(e) => setL('expertDate', e.target.value)} /></Field>
            </div>
          )}
          {letter.justification === 'database' && (
            <div className="field-grid">
              <Field label="Mietdatenbank" width="l" {...errors.field('database.name')}><input value={letter.databaseName} onChange={(e) => setL('databaseName', e.target.value)} /></Field>
              <Field label="Datum der Auskunft" {...errors.field('database.date')}><input type="date" value={letter.databaseDate} onChange={(e) => setL('databaseDate', e.target.value)} /></Field>
            </div>
          )}
          {/* #793: Wohnungen des eigenen Bestands zur Auswahl, übernommen in die Felder; geändert wird danach von Hand. */}
          {letter.justification === 'comparables' && (
            <>
              {stockError && <p className="muted m-0">{`Ihre Wohnungen ließen sich nicht laden. Tragen Sie die Vergleichswohnungen von Hand ein. (${stockError})`}</p>}
              {stockOffer && stockOffer.candidates.length > 0 && <p className="muted m-0">{COMPARABLES_STOCK_HINT}</p>}
              {stockOffer && stockOffer.candidates.length === 0 && <p className="muted m-0">In Ihrem Bestand gibt es keine weitere vermietete Wohnung mit Wohnfläche und Kaltmiete für diesen Monat. Tragen Sie die Vergleichswohnungen von Hand ein.</p>}
              {stockOffer && stockOffer.skipped.length > 0 && (
                <div className="muted">
                  <p className="m-0">Nicht zur Auswahl:</p>
                  <ul className="m-0">{stockOffer.skipped.map((s) => <li key={s.unitId}>{s.label}: {s.reason}</li>)}</ul>
                </div>
              )}
            </>
          )}
          {letter.justification === 'comparables' && letter.comparables.map((c, i) => {
            // Durchsicht #1041 K4: eigene Anschrift oder Lage lösen die Wohnung des Bestands (`editComparable`).
            const setC = (k: Exclude<keyof typeof c, 'unitId'>, v: string) => setLetter((old) => ({ ...old, comparables: old.comparables.map((x, j) => (j === i ? editComparable(x, k, v) : x)) }))
            const options = comparableUnitOptions(stockOffer?.candidates ?? null, letter.comparables, i)
            const choose = (unitId: string) => {
              const found = stockOffer?.candidates.find((x) => x.unitId === unitId)
              setLetter((old) => ({ ...old, comparables: old.comparables.map((x, j) => (j !== i ? x : found ? takeComparable(found) : { ...x, unitId: '' })) }))
            }
            return (
              <fieldset key={i} className="grid gap-2" {...(i === 0 ? errors.field('comparables') : {})}>
                <legend className="field-legend">Vergleichswohnung {i + 1}</legend>
                {options.length > 1 && (
                  <div className="field-grid">
                    <Field label="Aus Ihrem Bestand" width="l">
                      <select value={c.unitId} onChange={(e) => {
                        const picked = options.find((o) => o.value === e.target.value)
                        if (picked) choose(picked.value)
                      }}>
                        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Field>
                  </div>
                )}
                <div className="field-grid">
                  <Field label="Anschrift" width="l" required {...errors.field(`comparables.${i}.address`)}><input value={c.address} onChange={(e) => setC('address', e.target.value)} /></Field>
                  <Field label="Geschoss, Lage" width="m" required {...errors.field(`comparables.${i}.location`)}><input value={c.location} placeholder="2. OG links" onChange={(e) => setC('location', e.target.value)} /></Field>
                  <Field label="Fläche m²" required {...errors.field(`comparables.${i}.areaM2`)}><input value={c.area} inputMode="decimal" onChange={(e) => setC('area', e.target.value)} /></Field>
                  <Field label="Miete je m² €" required {...errors.field(`comparables.${i}.centsPerM2`)}><input value={c.perM2} inputMode="decimal" onChange={(e) => setC('perM2', e.target.value)} /></Field>
                </div>
                {/* #1041: freiwillig; der Hinweis zur Rechtslage steht einmal, an der ersten Wohnung */}
                <Field label="Ausstattung (freiwillig)" hint={i === 0 ? COMPARABLES_EQUIPMENT_HINT : undefined} {...errors.field(`comparables.${i}.equipment`)}>
                  <textarea rows={2} value={c.equipment} placeholder="Einbauküche, Balkon" onChange={(e) => setC('equipment', e.target.value)} />
                </Field>
              </fieldset>
            )
          })}
          {/* Bedienprüfung B1: welcher Wert als Vergleichsmiete in die Rechnung geht */}
          {sourceLine && <p className="muted m-0">{sourceLine}</p>}
        </>
      )}
      <Field label="Empfänger" width="l" hint={PARTIES_HINT} {...errors.field('recipientName')}>
        <input value={letter.recipientName} onChange={(e) => setL('recipientName', e.target.value)} />
      </Field>
      <label className="checkline">
        <input type="checkbox" checked={letter.severalLandlords} onChange={(e) => setL('severalLandlords', e.target.checked)} />
        <span>{SEVERAL_LANDLORDS_LABEL}</span>
      </label>
      {noSender && <NoticeBox level="warning" title="Name des Vermieters fehlt">{noSender}</NoticeBox>}
      {paperOnly && <NoticeBox level="warning" title="Vermieter nur auf dem Briefpapier">{SENDER_ON_PAPER_ONLY}</NoticeBox>}
      <label className="checkline">
        <input type="checkbox" checked={letter.allLandlordsNamed && !noSender} disabled={noSender !== null} onChange={(e) => setL('allLandlordsNamed', e.target.checked)} />
        <span>Im Briefkopf sind alle Vermieter laut Mietvertrag genannt.</span>
      </label>
      {errors.field('allLandlordsNamed').error && <p className="muted">{errors.field('allLandlordsNamed').error}</p>}
      <label className="checkline">
        <input type="checkbox" checked={letter.allTenantsNamed} onChange={(e) => setL('allTenantsNamed', e.target.checked)} />
        <span>Als Empfänger sind alle Mieter laut Mietvertrag genannt.</span>
      </label>
      {errors.field('allTenantsNamed').error && <p className="muted">{errors.field('allTenantsNamed').error}</p>}
      {/* #1041: Aufschlüsselung des Monatsbetrags, Voreinstellung aus */}
      <label className="checkline">
        <input type="checkbox" checked={letter.breakdown} aria-describedby={`${reasonId}-breakdown`} onChange={(e) => setL('breakdown', e.target.checked)} />
        <span>{breakdownLabel(kind)}</span>
      </label>
      <p id={`${reasonId}-breakdown`} className="muted m-0">{BREAKDOWN_HINT}</p>
      <Field label="Zusatzabsatz" hint={extraParagraphHint(kind)} {...errors.field('extraParagraph')}>
        <textarea rows={3} value={letter.extraParagraph} onChange={(e) => setL('extraParagraph', e.target.value)} />
      </Field>
      {texts}
      {warnings.map((w, i) => <NoticeBox key={i} level="warning">{w}</NoticeBox>)}
      {/* Ein gesperrter Knopf nennt seinen Grund (#346, Schritt 10, M14); solange Angaben fehlen (#793). */}
      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" className="btn secondary" disabled={busy || unavailable !== null} aria-describedby={unavailable !== null ? reasonId : undefined} onClick={onCreate}>Schreiben als Entwurf anlegen</button>
        {unavailable !== null && <span id={reasonId} className="muted">{unavailable}</span>}
      </div>
    </section>
  )
}

// Ein Verlangen der Liste: Stand, Beträge, Fristen, Schreiben zum Ansehen und Drucken (aus `basis`), Versand mit Zugang,
// Antwort des Mieters mit Tag und bei teilweiser Zustimmung dem Betrag.
function IncreaseItem({ x, busy, landlord, onPrint, onSend, onDecide, onDelete, onUndo }: {
  x: RentIncreaseView
  busy: boolean
  landlord: Pick<EffectiveLandlord, 'landlordName' | 'landlordAddress'> | null
  onPrint: (output: PrintOutput) => void
  onSend: (receivedOn: string) => void
  onDecide: (decision: RentIncreaseDecision, agreedCents: number | null, decidedOn: string) => void
  onDelete: () => void
  onUndo: () => void
}) {
  const [open, setOpen] = useState(false)
  const [receivedOn, setReceivedOn] = useState(() => localToday())
  const [decidedOn, setDecidedOn] = useState(() => localToday())
  const [agreed, setAgreed] = useState('')
  const decisions = rentIncreaseDecisions(x)
  const previewId = `rent-letter-${x.id}`
  const agreedCents = agreed.trim() === '' ? null : parseEuro(agreed)
  const head = (
    <p className="m-0">
      <strong>{RENT_INCREASE_STATUS_LABELS[x.status]}</strong>
      {' · '}{x.kind === 'index' ? 'Indexmiete' : 'Vergleichsmiete'}: {fmtEuro(x.fromCents)} → {fmtEuro(x.status === 'partial' && x.agreedCents !== null ? x.agreedCents : x.toCents)} ab {monthLabel(x.effectiveFrom)}
      {x.receivedOn && <>{' · '}Zugang am {fmtDate(x.receivedOn)}</>}
    </p>
  )
  // Eine Grundlage aus einer anderen Fassung (Durchsicht K1): nur der Satz, kein Schreiben, keine Antwort; löschen geht.
  const foreign = rentIncreaseBasisProblem(x.basis)
  if (foreign) {
    return (
      <article data-increase={x.id} tabIndex={-1} className="card grid gap-2" aria-label={`Verlangen ab ${monthLabel(x.effectiveFrom)}`}>
        {head}
        <NoticeBox level="warning">{foreign}</NoticeBox>
        {x.status === 'draft' && <div className="flex gap-2"><button type="button" className="btn ghost danger-ghost ml-auto" disabled={busy} onClick={onDelete}>Entwurf löschen …</button></div>}
      </article>
    )
  }
  // Fristen nach dem tatsächlichen Zugang; das Schreiben selbst rechnet mit dem Zugang des Entwurfs (Durchsicht M1).
  const deadline = consentNote(x, (x.basis.sentPlan ?? x.basis.plan).consent, localToday())
  const plannedOn = x.basis.plan.receivedOn
  const early = notYetNote(x)
  const otherSender = x.status !== 'withdrawn' ? senderNote(x.basis.sender, landlord) : null
  return (
    <article data-increase={x.id} tabIndex={-1} className="card grid gap-2" aria-label={`${x.kind === 'index' ? 'Indexanpassung' : 'Verlangen'} ab ${monthLabel(x.effectiveFrom)}`}>
      {head}
      {deadline && <p className="m-0">{deadline}</p>}
      {x.receivedOn && x.receivedOn !== plannedOn && x.kind === 'comparison' && (
        <p className="m-0 muted">Das Schreiben rechnet mit dem Zugang am {fmtDate(plannedOn)}; Ende der Zustimmungsfrist und Monat der neuen Miete sind beim tatsächlichen Zugang dieselben.</p>
      )}
      {early && <NoticeBox level="warning">{early}</NoticeBox>}
      {x.status === 'draft' && x.basis.sender.name.trim() === '' && <NoticeBox level="warning">{SENDER_MISSING_DRAFT}</NoticeBox>}
      {otherSender && <NoticeBox level="warning">{otherSender}</NoticeBox>}
      <div className="flex gap-2 flex-wrap">
        <DisclosureButton open={open} onToggle={() => setOpen(!open)} closedLabel="Schreiben ansehen" openLabel="Schreiben schließen" controls={previewId} className="btn secondary" />
        <PrintButtons disabled={busy} onPrint={onPrint} />
        {x.status === 'draft' && <button type="button" className="btn ghost danger-ghost ml-auto" disabled={busy} onClick={onDelete}>Entwurf löschen …</button>}
      </div>
      {open && <div id={previewId}><RentIncreaseLetterSheet increase={x} /></div>}
      {x.status === 'draft' && (
        <div className="field-grid">
          <Field label="Zugang beim Mieter" hint="Der Tag, an dem das Schreiben angekommen ist.">
            <input type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
          </Field>
          <div className="flex items-end"><button type="button" className="btn secondary" disabled={busy} onClick={() => onSend(receivedOn)}>Als versendet markieren …</button></div>
        </div>
      )}
      {decisions.length > 0 && (
        <>
          <div className="field-grid">
            <Field label={x.kind === 'index' ? 'Tag' : 'Tag der Antwort'}>
              <input type="date" value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} />
            </Field>
            {decisions.includes('partial') && (
              <Field label="Zugestimmte Miete €" hint="Nur bei teilweiser Zustimmung.">
                <input value={agreed} inputMode="decimal" onChange={(e) => setAgreed(e.target.value)} />
              </Field>
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            {decisions.filter((d) => d !== 'withdrawn').map((d) => (
              <button key={d} type="button" className="btn secondary" disabled={busy} onClick={() => onDecide(d, d === 'partial' ? agreedCents : null, decidedOn)}>{DECISION_LABELS[d]}</button>
            ))}
            {decisions.includes('withdrawn') && <button type="button" className="btn ghost danger-ghost ml-auto" disabled={busy} onClick={() => onDecide('withdrawn', null, decidedOn)}>Verlangen zurückziehen …</button>}
          </div>
        </>
      )}
      {/* Ein falscher Versand oder eine falsch eingetragene Antwort (#764): eine Korrektur der Eingabe, kein Rechtsakt, deshalb
          abgesetzt von „Verlangen zurückziehen …“ (kein Gefahrknopf) und mit eigener Frage davor. */}
      {undoStep(x) && (
        <div className="flex gap-x-3 gap-y-1 flex-wrap items-center">
          <span className="muted">{UNDO_INTRO}</span>
          {x.status === 'sent'
            ? <button type="button" className="btn ghost" disabled={busy} onClick={onUndo}>Versand ungeschehen machen …</button>
            : <button type="button" className="btn ghost" disabled={busy} onClick={onUndo}>Eingetragene Antwort löschen …</button>}
        </div>
      )}
      {consentMissing(x) === 'partial' && <p className="m-0 muted">{FULL_CONSENT_LATER}</p>}
    </article>
  )
}
