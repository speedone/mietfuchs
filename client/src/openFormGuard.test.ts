// Wächter zu #346, Schritt 7a: Eine Seite oder Karte mit eigenen Eingaben, die selbst speichert, meldet sich
// als offenes Formular an. Sonst ginge eine angefangene Eingabe beim Wechsel von Seite, Objekt oder Zeitraum
// still verloren. Angemeldet ist, wer `useOpenForm`, `useOpenWhenDiffers` oder `useDraft` benutzt oder in
// einem Seitenfenster (`<Drawer`, meldet sich selbst an) arbeitet.
//
// Geprüft wird der Quelltext, grob: Eine Datei unter components/ oder pages/ mit `<input`, `<select` oder
// `<textarea` und einem Aufruf von `api(` ohne eine der Anmeldungen. Was so auffällt und keine offene Eingabe
// verlieren kann, steht unten mit Grund. Bausteine ohne eigenes `api(` (Feldteile in einem angemeldeten
// Formular) sieht der Wächter nicht; das prüfen die Tests der Karten (testing/openForm.tsx).
import { describe, expect, test } from 'vitest'

const sources: Record<string, string> = import.meta.glob<string>(['./components/*.tsx', './pages/*.tsx', '!./**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const EXCEPTIONS: Record<string, string> = {
  './components/CalendarCards.tsx': 'Nur die Wahl für den Download der Kalenderdatei (Objekte, Namen), die nichts speichert (#801); das Abo schaltet ein Knopf.',
  './components/DepositOverview.tsx': 'Nur die Wahl „Alle Objekte“ des Reiters „Kautionen“ (#991), eine Ansicht ohne gespeicherten Wert.',
  './components/Database.tsx':'Nur die Wahl der Backup-Datei im Hinweis bei geschlossener Datenbank, die sofort eingespielt wird; kein ungespeicherter Stand.',
  './components/SearchDialog.tsx': 'Nur die Suchanfrage der globalen Suche (#1060), kein gespeicherter Stand; `api(` fragt nur die Treffer.',
  './components/LoginDialog.tsx': 'Nur das Passwort der Anmeldung (#528); es ist kein Stand der Seite, und unter dem modalen Dialog gibt es keinen Seitenwechsel.',
  './components/ServiceImportReview.tsx': 'Teil von ServiceImportCard, die sich anmeldet, solange der Vorschlag offen ist.',
  './components/SurplusYearsReport.tsx': 'Nur die Wahl „Objekte“ des Berichts (#1100), eine Ansicht ohne gespeicherten Wert; seit #1128 in der Seite statt im Seitenfenster, `api(` lädt nur die Jahre.',
  './components/OccupancyReport.tsx': 'Nur Wahl und Filter des Berichts „Belegung“ (#886, seit #1128 in der Seite „Berichte“), eine Ansicht ohne gespeicherten Wert; `api(` lädt Wohnungen und Mietverhältnisse.',
  './components/TenantOverviewReport.tsx': 'Nur die Wahl „Zeigen“ des Berichts „Ergebnis je Mieter“ (#947, seit #1128 in der Seite „Berichte“), eine Ansicht ohne gespeicherten Wert; `api(` lädt die Übersicht.',
  './components/WasteReport.tsx': 'Nur Jahr, Zähltag und Häkchen des Berichts „Müllmeldung“ (#964, seit #1128 in der Seite „Berichte“), eine Ansicht ohne gespeicherten Wert; `api(` lädt die Meldung.',
  './components/UnitsTable.tsx': 'Nur die Wahl „Alle Objekte“ der Tabelle der Wohnungen (#1051), eine Ansicht ohne gespeicherten Wert; `api(` lädt die übrigen Objekte.',
  './components/SmallRepairField.tsx': 'Feldteil im Seitenfenster der Kostenposition (#982), dessen `value` die Zuordnung umfasst; `api(` holt nur die Vorschau des Jahres.',
  './components/RentEquipmentSection.tsx': 'Teil des Seitenfensters „Mieterhöhung“ (#1052), dessen `value` die gewählte Ausstattung (`equipmentIds`) umfasst; `api(` lädt nur die Ausstattung.',
  './pages/BelegeEingang.tsx': 'Nur Dateifelder der Ablage und das Häkchen „Ordner übernehmen“ für die nächste Wahl, kein ungespeicherter Stand; der Wächter sah die Seite bisher wegen des Imports `../useDraft` als angemeldet.',
  './pages/BelegeOrdner.tsx': 'Suche und Umfang („Belege aller … zeigen“) sind keine gespeicherten Werte; „Aus dem Eingang …“ und „Betrag prüfen“ melden sich in ReceiptParts.tsx (`useDraft`, `useAttach`).',
  './pages/Wartung.tsx': 'Nur der Filter „Ausgebaute zeigen“, kein ungespeicherter Stand; angelegt und bearbeitet wird im Seitenfenster.',
  './pages/Steuer.tsx': 'Nur Auswahl des Jahres und der Ansicht, kein ungespeicherter Stand.',
  './pages/Umzug.tsx': 'Nur die Wahl der Backup-Datei, die sofort eingespielt wird (#517); kein ungespeicherter Stand.',
  './pages/Verlauf.tsx': 'Nur die Filter des Verlaufs, kein ungespeicherter Stand; der Rücksprung fragt vorher.',
}

const hasFields = (src: string) => /<input|<select|<textarea/.test(src)
const saves = (src: string) => /\bapi(<[^>]*>)?\(/.test(src)
// Gezählt wird der Name des Hooks, nicht der Pfad eines Imports: `import { keepDraft } from '../useDraft'` meldet nichts an.
const registers = (src: string) => /\b(useOpenForm|useOpenWhenDiffers|useDraft)\b(?!['"])|<Drawer/.test(src)

describe('Eingaben melden sich als offenes Formular an (#346, 7a)', () => {
  test('der Wächter sieht die Karten', () => {
    expect(Object.keys(sources)).toContain('./components/HeatingRulesCard.tsx')
    expect(Object.keys(sources).length).toBeGreaterThan(50)
  })

  test('nur die Ausnahmen haben Eingaben, speichern und melden sich nicht an', () => {
    const found = Object.entries(sources)
      .filter(([, src]) => hasFields(src) && saves(src) && !registers(src))
      .map(([file]) => file)
      .sort()
    expect(found).toEqual(Object.keys(EXCEPTIONS).sort())
  })

  test('jede Ausnahme nennt ihren Grund', () => {
    for (const [file, reason] of Object.entries(EXCEPTIONS)) expect(reason, file).toMatch(/\S{10}/)
  })
})
