// Sprung in einen Reiter einer Seite (#991): `navigate('wartung:geraete')` setzt in App.tsx einen ViewJump, die Seite mit
// diesem Reiter wählt ihn über `useStoredTab(…, { page })` und meldet ihn als erledigt. Die Folgenummer `seq` macht einen
// zweiten Sprung in denselben Reiter zu einem neuen Wert, auch wenn die Seite schon offen ist.
import { createContext, useContext, type ReactNode } from 'react'
import type { Tab } from './nav'

export type ViewJump = { tab: Tab; view: string; seq: number }

const ViewJumpContext = createContext<{ value: ViewJump | null; onDone: () => void } | null>(null)

export function ViewJumpProvider({ value, onDone, children }: { value: ViewJump | null; onDone: () => void; children: ReactNode }) {
  return <ViewJumpContext.Provider value={{ value, onDone }}>{children}</ViewJumpContext.Provider>
}

// Der offene Sprung für diese Seite, sonst `null` (auch ohne Provider, etwa in Seitentests).
export function useViewJump(page: Tab | undefined): { view: string; seq: number; done: () => void } | null {
  const ctx = useContext(ViewJumpContext)
  if (!ctx?.value || page === undefined || ctx.value.tab !== page) return null
  return { view: ctx.value.view, seq: ctx.value.seq, done: ctx.onDone }
}

// Der Sprung nach `navigate(tab, view)`: mit Reiter ein neuer (Folgenummer weiter), ohne Reiter keiner, damit ein Sprung,
// den keine Seite angenommen hat, nicht später feuert (Durchsicht). `unterlagen:ordner` führt App.tsx über categoryJump.
export function nextViewJump(prev: ViewJump | null, tab: Tab, view: string | null): ViewJump | null {
  if (view === null || (tab === 'unterlagen' && view === 'ordner')) return null
  return { tab, view, seq: (prev?.seq ?? 0) + 1 }
}
