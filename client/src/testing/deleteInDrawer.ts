// Gelöscht wird im Fenster „Bearbeiten“, nicht in der Zeile einer Liste (Rückmeldung zu #991, Drawer.tsx `remove`):
// erst ✎ Bearbeiten, dann „Löschen …“ im Fuß des Fensters. Ergibt das Fenster.
import { fireEvent, screen, within } from '@testing-library/react'

export async function deleteInDrawer(edit: HTMLElement, dialog: string | RegExp): Promise<HTMLElement> {
  fireEvent.click(edit)
  const drawer = await screen.findByRole('dialog', { name: dialog }, { timeout: 5000 })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Löschen …' }))
  return drawer
}
