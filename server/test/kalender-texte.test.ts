// Kalender (#801, PR 8, Durchsicht S2, S3, K4): Was in Datei und Abo steht, sagen Lexikon, Karten, das Fenster „Termin“
// und docs/datenschutz.md ehrlich. Freie Texte (Titel, Namen von Objekt, Wohnung, Gerät, Zähler) gehen unverändert hinein;
// die frühere Behauptung „nur Art, Objekt und Wohnung“ steht nirgends mehr.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { GLOSSARY } from '../../shared/glossary.ts'
import { CALENDAR_OVERDUE_TEXT, CALENDAR_OWN_TEXT } from '../../shared/calendarTexts.ts'
import { explained, visible } from '../testing/glossaryText.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const flat = (text: string): string => text.replace(/\s+/g, ' ')

test('Kalender: freie Texte gehen in den Kalender, das sagen Lexikon, Karten, Fenster „Termin“ und Datenschutz', () => {
  const term = GLOSSARY.calendarFeed
  assert.ok(visible(term).includes(CALENDAR_OWN_TEXT), 'am Feld sichtbar, nicht nur in „Mehr“')
  assert.ok(flat(read('docs/datenschutz.md')).includes(CALENDAR_OWN_TEXT))
  for (const file of ['client/src/calendarView.ts', 'client/src/components/ReminderDrawer.tsx']) {
    assert.match(read(file), /CALENDAR_OWN_TEXT/, file)
  }
  for (const text of [explained(term), visible(term), flat(read('docs/datenschutz.md')), read('client/src/calendarView.ts')]) {
    assert.equal(/nur Art, Objekt und Wohnung/.test(text), false)
  }
})

test('Kalender: Überfälliges steht an seinem Tag, eine alte Datei räumt man von Hand (Lexikon und Karte)', () => {
  const term = GLOSSARY.calendarFeed
  assert.ok(explained(term).includes(CALENDAR_OVERDUE_TEXT))
  assert.match(read('client/src/components/CalendarCards.tsx'), /CALENDAR_OVERDUE_TEXT/)
  assert.match(explained(term), /von Hand/)
})
