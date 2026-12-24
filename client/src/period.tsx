import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useConfirm } from './components/feedback'
import { anchorOf, localToday, periodView, type PeriodChoice, type PeriodView } from './periodForm'
import { useHasOpenForm, useLeaveQuestion, useOptionalProperty, useProperty } from './property'
import { calendarPeriod, isCalendarRules, rulesOf } from '../../shared/period.ts'

// Der Abrechnungszeitraum ist der rote Faden der App (#208): die ganze Oberfläche ist immer „in“
// einem Zeitraum des gewählten Objekts. Statt auf jeder Seite einen eigenen zu führen, liegt die
// Wahl hier zentral; der Umschalter in der Seitenleiste und die Auswahl auf den Seiten verstellen
// denselben Wert. Was daraus folgt (Zeitraum, Bezeichnung, Auswahl), rechnet periodForm.ts.

type Choice = PeriodChoice & {
  setAnchor: (anchor: string | null) => void
  setCalendarYear: (year: number | null) => void
}

const Ctx = createContext<Choice | null>(null)

export function PeriodProvider({ children }: { children: ReactNode }) {
  const [anchor, setAnchor] = useState<string | null>(null)
  const [calendarYear, setCalendarYear] = useState<number | null>(null)
  return <Ctx.Provider value={{ anchor, calendarYear, setAnchor, setCalendarYear }}>{children}</Ctx.Provider>
}

function useChoice(): Choice {
  const c = useContext(Ctx)
  if (!c) throw new Error('usePeriod() muss innerhalb von <PeriodProvider> stehen')
  return c
}

// Die Wahl selbst, für die Übersicht über alle Objekte (#700): Jedes Objekt bekommt daraus seinen eigenen Zeitraum nach
// seinen Regeln, denselben, in dem sein Cockpit nach dem Wechsel steht.
export function usePeriodChoice(): PeriodChoice {
  const { anchor, calendarYear } = useChoice()
  return useMemo(() => ({ anchor, calendarYear }), [anchor, calendarYear])
}

// Der gewählte Zeitraum mit allem, was die Seiten daraus brauchen. Außerhalb des PropertyProvider
// (Tests einzelner Teile) gilt das Kalenderjahr.
export function usePeriod(): PeriodView {
  const { anchor, calendarYear } = useChoice()
  const property = useOptionalProperty()?.property ?? null
  const rules = rulesOf(property)
  const today = localToday()
  return useMemo(() => periodView(rules, { anchor, calendarYear }, today), [rules, anchor, calendarYear, today])
}

// Wie `usePeriod`, außerhalb des PeriodProvider aber `null` (Karten, die auch einzeln getestet werden;
// Heizung PR 10).
export function useOptionalPeriod(): PeriodView | null {
  const c = useContext(Ctx)
  const property = useOptionalProperty()?.property ?? null
  const rules = rulesOf(property)
  const today = localToday()
  const anchor = c?.anchor ?? null
  const calendarYear = c?.calendarYear ?? null
  const present = c !== null
  return useMemo(() => (present ? periodView(rules, { anchor, calendarYear }, today) : null), [present, rules, anchor, calendarYear, today])
}

// Der eine Weg, den Zeitraum zu wechseln (Durchsicht zu #141), mit derselben Rückfrage wie beim
// Objekt: Ein offenes Formular legt im gewählten Zeitraum an. Nach dem Wechsel stellt App.tsx die
// Seiten neu auf. `value` ist ein Wert der Auswahl (Jahreszahl oder Schlüssel).
export function useSwitchPeriod(): (value: string) => Promise<boolean> {
  const view = usePeriod()
  const { setAnchor } = useChoice()
  const hasOpenForm = useHasOpenForm()
  const leaveQuestion = useLeaveQuestion()
  const confirm = useConfirm()
  return useCallback(async (value: string) => {
    const anchor = anchorOf(view.rules, value)
    if (anchor === null || value === view.param) return value === view.param
    if (hasOpenForm()) {
      const next = view.options.find((o) => o.value === value)?.label ?? value
      const ok = await confirm(leaveQuestion() ?? {
        title: 'Ungespeicherte Änderungen verwerfen?',
        message: `Sie haben für ${view.label} ein Formular offen oder Eingaben noch nicht übernommen. Beim Wechsel zu ${next} wird das geschlossen, ohne zu speichern.`,
        confirmLabel: view.calendar ? 'Jahr wechseln' : 'Zeitraum wechseln',
        cancelLabel: 'Abbrechen',
        danger: true,
      })
      if (!ok) return false
    }
    setAnchor(anchor)
    return true
  }, [view, setAnchor, hasOpenForm, leaveQuestion, confirm])
}

// Das Kalenderjahr für Mietkonto und Steuer setzen, ohne nach dem gewählten Objekt zu fragen: für einen Sprung, der
// zugleich das Objekt wechselt (Cockpit „Alle Objekte“, „Zum Mietkonto“). Die Wahl gilt für alle Objekte mit
// abweichendem Zeitraum; beim Kalenderobjekt ist das Jahr der Zeitraum selbst und die Wahl ohne Wirkung.
export function useSetCalendarYear(): (year: number | null) => void {
  return useChoice().setCalendarYear
}

// Das Kalenderjahr für Mietkonto und Steuer. Beim Kalenderobjekt ist es der Zeitraum selbst.
export function useSwitchCalendarYear(): (year: number) => Promise<boolean> {
  const view = usePeriod()
  const { setCalendarYear } = useChoice()
  const switchPeriod = useSwitchPeriod()
  return useCallback(async (year: number) => {
    if (view.calendar) return switchPeriod(String(year))
    setCalendarYear(year)
    return true
  }, [view.calendar, switchPeriod, setCalendarYear])
}

// Objekt und Zeitraum auf einmal wechseln, etwa zu einem Beleg der Warteschlange, der in einem anderen hochgeladen
// wurde (#490). Gefragt wird einmal, wie beim Wechsel über die Seitenleiste; der Zeitraum gilt nach den Regeln des
// Zielobjekts. Ergibt, ob gewechselt wurde.
export function useSwitchTo(): (propertyId: string | undefined, periodKey: string | undefined) => Promise<boolean> {
  const view = usePeriod()
  const { setAnchor } = useChoice()
  const { properties, property, setPropertyId, hasOpenForm, leaveQuestion } = useProperty()
  const confirm = useConfirm()
  return useCallback(async (propertyId: string | undefined, periodKey: string | undefined) => {
    // Ein Objekt, das es nicht mehr gibt, ist kein Ziel; ohne Angabe bleibt es beim gewählten.
    const target = propertyId === undefined ? property : properties.find((p) => p.id === propertyId)
    if (!target) return false
    const anchor = periodKey ? anchorOf(rulesOf(target), periodKey) : null
    const otherProperty = target.id !== property?.id
    const otherPeriod = anchor !== null && periodKey !== view.key
    if (!otherProperty && !otherPeriod) return true
    if (hasOpenForm()) {
      const ok = await confirm(leaveQuestion() ?? {
        title: 'Ungespeicherte Änderungen verwerfen?',
        message: 'Sie haben ein Formular offen oder Eingaben noch nicht übernommen. Beim Wechsel wird das geschlossen, ohne zu speichern.',
        // Wie in der Seitenleiste nennt die Bestätigung das Ziel (elfte Durchsicht, #991)
        confirmLabel: otherProperty ? 'Objekt wechseln' : 'Zeitraum wechseln',
        cancelLabel: 'Abbrechen',
        danger: true,
      })
      if (!ok) return false
    }
    if (otherProperty) setPropertyId(target.id)
    if (anchor !== null) setAnchor(anchor)
    return true
  }, [view.key, setAnchor, properties, property, setPropertyId, hasOpenForm, leaveQuestion, confirm])
}

// In ein anderes Objekt und dort in das Kalenderjahr (#1144, „Steuer {Jahr} ansehen“): beim Kalenderobjekt ist das Jahr der
// Zeitraum selbst, sonst bleibt der Abrechnungszeitraum stehen.
export function useSwitchPropertyYear(): (propertyId: string, year: number) => Promise<boolean> {
  const switchTo = useSwitchTo()
  const { setCalendarYear } = useChoice()
  const { properties } = useProperty()
  return useCallback(async (propertyId: string, year: number) => {
    const target = properties.find((p) => p.id === propertyId)
    if (!target || !(await switchTo(propertyId, isCalendarRules(rulesOf(target)) ? calendarPeriod(year) : undefined))) return false
    setCalendarYear(year)
    return true
  }, [switchTo, setCalendarYear, properties])
}
