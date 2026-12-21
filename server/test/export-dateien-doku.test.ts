// Integrationsdurchsicht 0.22 (#802): Jede CSV-Datei, die ein ZIP von Mietfuchs mitbringt (Belege für die Steuer,
// taxReceipts.ts und taxDocuments.ts; Unterlagen, archiveZip.ts), steht in docs/daten-backup.md unter „Exporte und ihre
// Form“, samt Kopfzeile, wo sie fest ist. Die Namen schreibt die Route in index.ts (`addBuffer(…, '<Name>.csv')`);
// eine neue Datei ohne Doku macht diesen Test rot. Muster: kalender-texte.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { INVENTORY_HEADER } from '../../shared/exportNames.ts'
import { DOCUMENTS_CSV_HEADER } from '../src/taxDocuments.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')

const exportsSection = (): string => {
  const doc = read('docs/daten-backup.md')
  const start = doc.indexOf('## Exporte und ihre Form')
  assert.ok(start >= 0, 'Abschnitt „Exporte und ihre Form“ fehlt')
  const end = doc.indexOf('\n## ', start + 1)
  return doc.slice(start, end < 0 ? undefined : end)
}

test('Exporte: jede CSV-Datei in einem ZIP steht in docs/daten-backup.md', () => {
  const names = [...read('server/src/index.ts').matchAll(/addBuffer\([^\n]*?'([^'\n]+\.csv)'\)/g)].map((m) => m[1] as string)
  // Belege für die Steuer (Übersicht, Einnahmen, Dokumente) und Unterlagen (Inhaltsverzeichnis): mindestens diese vier.
  for (const expected of ['Übersicht.csv', 'Einnahmen.csv', 'Dokumente.csv', '00 Inhaltsverzeichnis.csv']) {
    assert.ok(names.includes(expected), `${expected} wird in index.ts nicht mehr gefunden; den Test nachziehen`)
  }
  const section = exportsSection()
  for (const name of names) assert.ok(section.includes(`\`${name}\``), `${name} fehlt in docs/daten-backup.md, „Exporte und ihre Form“`)
})

test('Exporte: die festen Kopfzeilen der Unterlagen stehen wortgleich in docs/daten-backup.md', () => {
  const section = exportsSection()
  assert.ok(section.includes(`\`${INVENTORY_HEADER.join(';')}\``), '00 Inhaltsverzeichnis.csv: Kopfzeile')
  assert.ok(section.includes(`\`${DOCUMENTS_CSV_HEADER}\``), 'Dokumente.csv: Kopfzeile')
})

test('Exporte: die Zahl der Stellen stimmt mit den Abschnitten überein', () => {
  const section = exportsSection()
  const count = (section.match(/\n### /g) ?? []).length
  const words = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn']
  assert.match(section, new RegExp(`an ${words[count]} Stellen`), `${count} Abschnitte, der Satz nennt eine andere Zahl`)
})
