// @vitest-environment jsdom
// Datensicherung aus Nutzersicht: Die Karte „Daten & Sicherung“ nennt das letzte Backup, das Wiederherstellen bestätigt
// sich über die Ankunft nach dem Neuladen, und das Cockpit erinnert ruhig.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { BackupStatus, Settings } from '../types'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import BackupReminder from '../components/BackupReminder'
import Einstellungen from './Einstellungen'
import { peekArrivalNotes } from '../relocation'

// Die Karten stehen im Reiter „Daten & Sicherung“ der Einstellungen (#991).
// (gesetzt in `open`, weil Tests hier den Speicher zwischendurch leeren)

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const SETTINGS: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

let reloaded: string[] = []
let deleted: string[] = []
function open(status: BackupStatus | null, restoreAnswer: () => Response = () => json({ ok: true })) {
  sessionStorage.setItem('mietfuchs.einstellungen.reiter', 'daten')
  reloaded = []
  deleted = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      deleted.push(url)
      if (status) delete status.missing
      return json({ ok: true })
    }
    if (url.startsWith('/api/backup/status')) return status ? json(status) : json({ error: 'Nicht gefunden' }, 404)
    if (url.startsWith('/api/restore') && init?.method === 'POST') return restoreAnswer()
    return json(url.startsWith('/healthz') ? { ok: true } : [])
  })
  render(
    <PropertyProvider>
      <UIProvider>
        <Einstellungen settings={SETTINGS} reload={async () => {}} update={{ status: null, checking: false, checkNow: async () => {} }} reloadPage={(arrival) => reloaded.push(arrival)} />
      </UIProvider>
    </PropertyProvider>,
  )
}

test('die Karte nennt, wann zuletzt ein Backup heruntergeladen wurde, und sagt nicht „gesichert“', async () => {
  const at = new Date()
  at.setDate(at.getDate() - 3)
  open({ lastDownloadAt: at.toISOString(), reminder: null })
  const line = await screen.findByText(/Backup zuletzt heruntergeladen am \d\d\.\d\d\.\d{4} \(vor 3 Tagen\)\./, {}, SLOW)
  expect(line.textContent).toMatch(/Ob und wo die Datei gespeichert wurde, sieht Mietfuchs nicht/)
  expect(line.textContent).not.toMatch(/gesichert am/)
})

test('ohne Backup sagt die Karte das; ohne Antwort des Servers steht nichts da', async () => {
  open({ lastDownloadAt: null, reminder: 'never' })
  await screen.findByText(/Von diesem Rechner wurde bisher kein Backup heruntergeladen\./, {}, SLOW)
  cleanup()
  open(null)
  await screen.findByText(/Sonst verlässt nichts den Rechner/, {}, SLOW)
  expect(screen.queryByText(/kein Backup heruntergeladen|zuletzt heruntergeladen/)).toBeNull()
})

test('fehlt eine Datei im Datenordner oder brach das Backup an einer ab, nennt die Karte sie (#1294)', async () => {
  open({ lastDownloadAt: null, reminder: 'never', missing: { count: 1, files: [{ store: 'dokumente', file: 'a.pdf', label: 'Mietvertrag', uses: [], removable: true }] }, failure: { at: '2026-12-24T08:00:00.000Z', file: 'Wasser.pdf' } })
  await screen.findByText('Eine Datei fehlt im Backup', {}, SLOW)
  await screen.findByText(/^Im Datenordner ist diese Datei nicht da oder nicht zu lesen/, {}, SLOW)
  await screen.findByText('„Mietvertrag“', {}, SLOW)
  await screen.findByText(/^Beim Lesen von „Wasser.pdf“ ist das Herunterladen abgebrochen/, {}, SLOW)
  cleanup()
  open({ lastDownloadAt: null, reminder: 'never' })
  await screen.findByText(/bisher kein Backup heruntergeladen/, {}, SLOW)
  expect(screen.queryByText(/im Backup$/)).toBeNull()
})

test('der Eintrag einer fehlenden Datei lässt sich nach einer Rückfrage entfernen, die nennt, was danach fehlt (#1294)', async () => {
  const receipt = { store: 'uploads' as const, file: '1 müll.pdf', label: 'Müll.pdf', uses: ['Kostenposition „Müll“ (2025)', 'Darlehen „Hausbank“'], removable: true }
  open({ lastDownloadAt: null, reminder: null, missing: { count: 7, files: [receipt, { store: 'dokumente', file: 'r.pdf', label: 'Rechnung 7', uses: [], removable: false, note: 'Aufzubewahren mindestens bis 31.12.2034.' }] } })
  await screen.findByText('„Rechnung 7“: Aufzubewahren mindestens bis 31.12.2034.', {}, SLOW)
  screen.getByText('und 5 weitere')
  const buttons = screen.getAllByRole('button', { name: /^Eintrag entfernen/ })
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Eintrag entfernen: Müll.pdf'])
  fireEvent.click(buttons[0])
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toMatch(/„Müll\.pdf“.*Ohne diesen Beleg: Kostenposition „Müll“ \(2025\) und Darlehen „Hausbank“\. Die Beträge bleiben\..*Verlauf/)
  expect(deleted).toEqual([])
  const confirm = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Eintrag entfernen')
  if (!confirm) throw new Error('kein Knopf „Eintrag entfernen“')
  fireEvent.click(confirm)
  await waitFor(() => expect(deleted).toEqual(['/api/missing-files/uploads/1%20m%C3%BCll.pdf?confirm=1']), SLOW)
  await waitFor(() => expect(screen.queryByText(/im Backup$/)).toBeNull(), SLOW)
})

test('fehlt der halbe Ordner oder mehr, steht statt des Knopfs der Hinweis auf den Datenträger, dahinter der zweite Schritt (#1294)', async () => {
  open({ lastDownloadAt: null, reminder: null, missing: { count: 40, folders: ['uploads'], files: [{ store: 'uploads', file: 'a.pdf', label: 'A.pdf', uses: [], removable: true, doubtful: true }] } })
  await screen.findByText(/Im Ordner „uploads“ fehlt alles oder ein großer Teil: Vermutlich ist ein Laufwerk oder Datenträger nicht angeschlossen, oder Mietfuchs fehlen die Rechte/, {}, SLOW)
  expect(screen.queryByRole('button', { name: /^Eintrag entfernen/ })).toBeNull()
  const lost = screen.getByText('Die Datei ist endgültig verloren')
  expect(lost.closest('details')?.open).toBe(false)
  fireEvent.click(lost)
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  expect(dialog.textContent).toMatch(/Ist die Datei endgültig verloren\?.*Prüfen Sie zuerst, ob das Laufwerk/)
  const confirm = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Eintrag entfernen')
  if (!confirm) throw new Error('kein Knopf „Eintrag entfernen“')
  deleted.length = 0
  fireEvent.click(confirm)
  await waitFor(() => expect(deleted).toEqual(['/api/missing-files/uploads/a.pdf?confirm=1&lost=1']), SLOW)
})

test('scheitert das Backup, steht die Ablehnung des Servers in der Karte: der Link lädt in einen unsichtbaren Rahmen', async () => {
  open({ lastDownloadAt: null, reminder: 'never' })
  const link = await screen.findByRole('link', { name: /Backup herunterladen \(ZIP\)/ }, SLOW)
  expect(link.getAttribute('href')).toBe('/api/backup')
  // Mit `download` speicherte Chromium die Fehlermeldung als Datei „backup.json“
  expect(link.hasAttribute('download')).toBe(false)
  const frame = document.querySelector('iframe')
  if (!frame) throw new Error('kein Rahmen')
  expect(link.getAttribute('target')).toBe(frame.getAttribute('name'))
  expect(frame.hidden).toBe(true)
  // Der leere Rahmen und ein gelungener Download melden nichts
  fireEvent.load(frame)
  expect(screen.queryByText('Das Backup wurde nicht erstellt')).toBeNull()
  const doc = frame.contentDocument
  if (!doc) throw new Error('kein Dokument im Rahmen')
  doc.body.innerHTML = '<h1>Das Backup wurde nicht erstellt</h1><p id="meldung">Mietfuchs kann gerade kein Backup erstellen.</p><p>Ihre Daten sind unverändert.</p>'
  fireEvent.load(frame)
  await screen.findByText('Mietfuchs kann gerade kein Backup erstellen.', {}, SLOW)
  // Ein neuer Versuch nimmt die Meldung zurück
  link.addEventListener('click', (e) => e.preventDefault())
  fireEvent.click(link)
  expect(screen.queryByText('Mietfuchs kann gerade kein Backup erstellen.')).toBeNull()
  // Eine JSON-Antwort (etwa die abgelaufene Anmeldung) wird ebenso gelesen
  doc.body.innerHTML = '<pre>{"error":"Bitte melden Sie sich an.","login":true}</pre>'
  fireEvent.load(frame)
  await screen.findByText('Bitte melden Sie sich an.', {}, SLOW)
})

async function restoreFile() {
  await screen.findByText(/Sonst verlässt nichts den Rechner/, {}, SLOW)
  const input = document.querySelector('input[type="file"]')
  if (!input) throw new Error('kein Dateifeld')
  fireEvent.change(input, { target: { files: [new File(['x'], 'backup.zip', { type: 'application/zip' })] } })
  const dialog = await screen.findByRole('alertdialog', {}, SLOW)
  // Sechzehnte Durchsicht (#991): Knopf, Rückfrage, Meldung und Verlauf sagen „einspielen“, wie beim ersten Start
  expect(dialog.textContent).toMatch(/Backup „backup\.zip“ einspielen\?/)
  expect(screen.getByText(/⬆ Backup einspielen …/)).toBeTruthy()
  const confirm = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Einspielen')
  if (!confirm) throw new Error('kein Knopf „Einspielen“')
  fireEvent.click(confirm)
}

test('nach dem Wiederherstellen lädt die Seite mit dem Anlass neu, damit die Bestätigung erscheint', async () => {
  open({ lastDownloadAt: null, reminder: 'never' })
  await restoreFile()
  await waitFor(() => expect(reloaded).toEqual(['backup']), SLOW)
})

// Durchsicht S2: Mit Hinweisen lud die Seite nicht neu, und Seitenleiste und Objekte blieben leer. Jetzt lädt sie immer
// neu; die Hinweise reisen über das Neuladen in die Ankunft (`keepArrivalNotes`, Arrival.tsx).
test('mit Hinweisen des Servers lädt die Seite ebenso neu, die Hinweise gehen mit in die Ankunft; ein Fehler lädt nicht neu', async () => {
  sessionStorage.clear()
  open(null, () => json({ ok: true, notes: ['Ein Beleg fehlt im Archiv.'] }))
  await restoreFile()
  await waitFor(() => expect(reloaded).toEqual(['backup']), SLOW)
  expect(peekArrivalNotes()).toEqual(['Ein Beleg fehlt im Archiv.'])
  sessionStorage.clear()
  cleanup()
  open(null, () => json({ error: 'Die Datei ist kein gültiges ZIP-Archiv.' }, 400))
  await restoreFile()
  await screen.findByText(/Fehler: Die Datei ist kein gültiges ZIP-Archiv\./, {}, SLOW)
  expect(reloaded).toEqual([])
})

test('Cockpit: die Erinnerung ist ein ruhiger Hinweis mit Sprung, und ohne Anlass fehlt sie', async () => {
  let opened = 0
  vi.stubGlobal('fetch', async () => json({ lastDownloadAt: new Date(Date.now() - 50 * 86_400_000).toISOString(), reminder: 'old' } satisfies BackupStatus))
  render(<BackupReminder onOpen={() => { opened++ }} />)
  await screen.findByText(/^Das letzte Backup wurde vor (49|50|51) Tagen heruntergeladen$/, {}, SLOW)
  expect(document.querySelector('.notice-item')?.textContent).toMatch(/Hinweis/)
  fireEvent.click(screen.getByRole('button', { name: 'Zum Backup → Einstellungen' }))
  expect(opened).toBe(1)
  cleanup()
  let asked = 0
  vi.stubGlobal('fetch', async () => { asked++; return json({ lastDownloadAt: '2026-11-19T12:00:00.000Z', reminder: null } satisfies BackupStatus) })
  const { container } = render(<BackupReminder onOpen={() => {}} />)
  await waitFor(() => expect(asked).toBeGreaterThan(0), SLOW)
  expect(container.textContent).toBe('')
})
