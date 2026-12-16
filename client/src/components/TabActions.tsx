import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Knöpfe eines Reiters im Seitenkopf der Seite darüber (#991, Schritt 4; Konzept Regel 6: „Titel und Untertitel
// gehören der Seite, die Knöpfe zum Anlegen dem Reiter“). Eine Seite, die als Reiter eingebettet ist (Mietkonto,
// Kontoauszug, Kosten), rendert ihren `PageHeader` wie allein; liegt er in einem `TabActionsSlot`, zeichnet er nur seine
// `actions` als Portal in den Platz im Kopf der Gastseite, und nur solange sein Reiter offen ist. Titel, Untertitel und
// Kontextzeile setzt dann die Gastseite. So bleiben die Knöpfe samt Zustand bei der Seite, und S27 sieht sie weiter im
// Seitenkopf.
type Slot = { element: HTMLElement | null; active: boolean }
const SlotContext = createContext<Slot | null>(null)

export function TabActionsSlot({ element, active, children }: { element: HTMLElement | null; active: boolean; children: ReactNode }) {
  return <SlotContext.Provider value={{ element, active }}>{children}</SlotContext.Provider>
}

// Für PageHeader: `null` außerhalb eines Reiters, sonst was an Stelle des Seitenkopfs steht.
export function useTabSlot(): Slot | null {
  return useContext(SlotContext)
}

export function TabActions({ slot, children }: { slot: Slot; children: ReactNode }) {
  if (!slot.active || !slot.element || !children) return null
  return createPortal(children, slot.element)
}
