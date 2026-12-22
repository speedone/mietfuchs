// Ein Haken eines Berichts („Monate zeigen“, „Einzelne Posten zeigen“) gilt je Sitzung weiter wie die Filter, auch nach „← Alle Berichte“
// und „Bearbeiten“. `null`: nicht gewählt, dann entscheidet der Bericht.
import { useState } from 'react'

const read = (key: string): boolean | null => {
  try { const v = sessionStorage.getItem(key); return v === null ? null : v === '1' } catch { return null }
}
export function useStoredChoice(key: string): [boolean | null, (on: boolean) => void] {
  const [wanted, setWanted] = useState<boolean | null>(() => read(key))
  const choose = (on: boolean) => {
    try { sessionStorage.setItem(key, on ? '1' : '0') } catch { /* ohne Speicher gilt es bis zum Verlassen des Berichts */ }
    setWanted(on)
  }
  return [wanted, choose]
}
