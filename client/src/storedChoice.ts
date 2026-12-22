// Ein Haken eines Berichts („Monate zeigen“, „Einzelne Posten zeigen“) gilt je Sitzung weiter wie die Filter, auch nach „← Alle Berichte“
// und „Bearbeiten“. `null`: nicht gewählt, dann entscheidet der Bericht.
import { useState } from 'react'

// Der Haken je Bericht: wo er für die Sitzung steht und unter welcher Kennung ihn eine gespeicherte Ansicht (#1147) mitnimmt
export const REPORT_CHOICES = {
  openItems: { id: 'items', key: 'mietfuchs.berichte.posten' },
  rentIncome: { id: 'months', key: 'mietfuchs.berichte.monate' },
} as const

export const readStoredChoice = (key: string): boolean | null => {
  try { const v = sessionStorage.getItem(key); return v === null ? null : v === '1' } catch { return null }
}
// `null` vergisst die Wahl; vor dem Öffnen des Berichts, denn er liest sie beim Einhängen (gespeicherte Ansicht, #1147)
export function storeChoice(key: string, on: boolean | null): void {
  try {
    if (on === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, on ? '1' : '0')
  } catch { /* ohne Speicher gilt es bis zum Verlassen des Berichts */ }
}
export function useStoredChoice(key: string): [boolean | null, (on: boolean) => void] {
  const [wanted, setWanted] = useState<boolean | null>(() => readStoredChoice(key))
  const choose = (on: boolean) => {
    storeChoice(key, on)
    setWanted(on)
  }
  return [wanted, choose]
}
