// Seltene Aktionen stehen im Menü „Mehr“ (#765, Punkt 6, ActionMenu.tsx): erst den Knopf, dann den Eintrag wählen. Das
// Menü hängt als Popover an `body`, deshalb wird der Eintrag im ganzen Dokument gesucht.
import { fireEvent, screen } from '@testing-library/react'

export async function chooseAction(trigger: HTMLElement, name: string | RegExp): Promise<void> {
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}

// Der Eintrag eines geöffneten Menüs, ohne ihn zu wählen
export async function menuEntry(trigger: HTMLElement, name: string | RegExp): Promise<HTMLElement> {
  fireEvent.click(trigger)
  return screen.findByRole('menuitem', { name })
}
