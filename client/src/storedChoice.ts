// Was ein Bericht außer dem gemeinsamen Filter zu wählen gibt und was seine Zahlen ändert („Monate zeigen“, „Gezählt am“): gilt je
// Sitzung weiter wie die Filter, auch nach „← Alle Berichte“ und „Bearbeiten“. `null`: nicht gewählt, dann entscheidet der Bericht.
import { useState } from 'react'

export type ChoiceValue = boolean | number
export type ReportChoices = Readonly<Record<string, ChoiceValue>>
// `id` in einer gespeicherten Ansicht (#1147), `key` in der Sitzung; `words` für Verlauf und Kachel, dort nur, was `special` ist
export type ReportChoice = { id: string; key: string; kind: 'flag' | 'day'; words: (v: ChoiceValue) => string; special?: (v: ChoiceValue) => boolean }
// **Jede solche Angabe steht hier**, sonst fehlt sie still in gespeicherten Ansichten (Wächter reportChoices.test.ts)
export const ITEMS_CHOICE: ReportChoice = { id: 'items', key: 'mietfuchs.berichte.posten', kind: 'flag', words: (v) => (v ? 'mit einzelnen Posten' : 'nur Summen je Mieter') }
export const MONTHS_CHOICE: ReportChoice = { id: 'months', key: 'mietfuchs.berichte.monate', kind: 'flag', words: (v) => (v ? 'mit Monaten' : 'nur Summen je Jahr') }
export const COUNT_DAY_CHOICE: ReportChoice = { id: 'day', key: 'mietfuchs.berichte.zaehltag', kind: 'day', words: (v) => `gezählt am ${v}. des Monats`, special: () => true }
export const COUNT_SELF_CHOICE: ReportChoice = { id: 'self', key: 'mietfuchs.berichte.selbst', kind: 'flag', words: (v) => (v ? 'mit selbst genutzten Wohnungen' : 'ohne selbst genutzte Wohnungen'), special: (v) => v === false }
export const ESTIMATE_CHOICE: ReportChoice = { id: 'estimates', key: 'mietfuchs.berichte.schaetzung', kind: 'flag', words: (v) => (v ? 'Jahre ohne Bankwert geschätzt' : 'ohne Schätzung'), special: (v) => v === true }
// #1251: nur gemerkt, wenn an (`useStoredFlag`); eine Ansicht von vorher zeigt weiter alle Monate
export const WASTE_SHORT_CHOICE: ReportChoice = { id: 'short', key: 'mietfuchs.berichte.kurzfassung', kind: 'flag', words: (v) => (v ? 'nur Monate mit Änderung' : 'alle Monate'), special: (v) => v === true }
// #1392: ebenso
export const WASTE_SUMS_CHOICE: ReportChoice = { id: 'sums', key: 'mietfuchs.berichte.nursummen', kind: 'flag', words: (v) => (v ? 'nur Summen, ohne einzelne Wohnungen' : 'mit einzelnen Wohnungen'), special: (v) => v === true }
// #1262: beide nur gemerkt, wenn an
export const METERS_FILL_CHOICE: ReportChoice = { id: 'fill', key: 'mietfuchs.berichte.eintragen', kind: 'flag', words: (v) => (v ? 'mit Spalten zum Eintragen' : 'ohne Spalten zum Eintragen'), special: (v) => v === true }
export const METERS_RETIRED_CHOICE: ReportChoice = { id: 'retired', key: 'mietfuchs.berichte.ausgebaut', kind: 'flag', words: (v) => (v ? 'mit ausgebauten Zählern' : 'ohne ausgebaute Zähler'), special: (v) => v === true }
export const REPORT_CHOICES: Readonly<Record<string, readonly ReportChoice[]>> = {
  openItems: [ITEMS_CHOICE],
  propertyReturn: [ESTIMATE_CHOICE],
  rentIncome: [MONTHS_CHOICE],
  meters: [METERS_FILL_CHOICE, METERS_RETIRED_CHOICE],
  wasteReport: [COUNT_DAY_CHOICE, COUNT_SELF_CHOICE, WASTE_SHORT_CHOICE, WASTE_SUMS_CHOICE],
}
export const choicesOf = (view: string): readonly ReportChoice[] => (Object.hasOwn(REPORT_CHOICES, view) ? REPORT_CHOICES[view] ?? [] : [])
export const isChoiceValue = (c: ReportChoice, v: unknown): v is ChoiceValue =>
  c.kind === 'flag' ? typeof v === 'boolean' : typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 31

export function readStoredChoice(c: ReportChoice): ChoiceValue | null {
  try {
    const raw = sessionStorage.getItem(c.key)
    const v = raw === null ? null : c.kind === 'flag' ? raw === '1' : Number(raw)
    return isChoiceValue(c, v) ? v : null
  } catch { return null }
}
// `null` vergisst die Wahl; vor dem Öffnen des Berichts, denn er liest sie beim Einhängen
export function storeChoice(c: ReportChoice, v: ChoiceValue | null): void {
  try {
    if (v === null) sessionStorage.removeItem(c.key)
    else sessionStorage.setItem(c.key, v === true ? '1' : v === false ? '0' : String(v))
  } catch { /* ohne Speicher gilt es bis zum Verlassen des Berichts */ }
}
// Was in der Sitzung gewählt ist, je Kennung
export const storedChoices = (view: string): ReportChoices => Object.fromEntries(choicesOf(view).flatMap((c) => { const v = readStoredChoice(c); return v === null ? [] : [[c.id, v]] }))

function useChoice(c: ReportChoice): [ChoiceValue | null, (v: ChoiceValue | null) => void] {
  const [wanted, setWanted] = useState<ChoiceValue | null>(() => readStoredChoice(c))
  return [wanted, (v) => { storeChoice(c, v); setWanted(v) }]
}
export function useStoredChoice(c: ReportChoice): [boolean | null, (on: boolean) => void] {
  const [wanted, choose] = useChoice(c)
  return [typeof wanted === 'boolean' ? wanted : null, choose]
}
// Der Tag der Vorgabe wird vergessen statt gemerkt: Eine Ansicht unterscheidet so „Vorgabe“ und einen festen Tag
export function useStoredDay(c: ReportChoice, normal: number): [number, (day: number) => void] {
  const [wanted, choose] = useChoice(c)
  return [typeof wanted === 'number' ? wanted : normal, (day) => choose(day === normal ? null : day)]
}
// Ein Haken, dessen Vorgabe aus ist: Ausgeschaltet wird er vergessen, wie der Tag der Vorgabe
export function useStoredFlag(c: ReportChoice): [boolean, (on: boolean) => void] {
  const [wanted, choose] = useChoice(c)
  return [wanted === true, (on) => choose(on ? true : null)]
}
