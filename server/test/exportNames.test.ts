// Namen im Export (#802, Entwurf 7.2): shared/exportNames.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportFileName, exportPath, inventoryRows, INVENTORY_HEADER } from '../../shared/exportNames.ts'
import type { ArchiveEntry } from '../../shared/archiveTree.ts'

function entry(extra: Partial<ArchiveEntry>): ArchiveEntry {
  return {
    source: 'upload', id: 'x', serial: 142, date: '2025-01-14', kind: 'rechnung', title: 'Stadtwerke Wasser 2025', amountCents: 41230,
    costItemId: 'c1', generated: false, locked: false, retainUntil: null, permanent: false, file: '1736850000000-wasser.pdf',
    originalName: 'wasser.pdf', category: 'Wasser', allocable: true, ...extra,
  }
}

test('Exportname: Datum, Art, Bezug, Titel, Betrag, Nummer', () => {
  assert.equal(exportFileName(entry({}), { subject: 'Haus' }), '2025-01-14 Rechnung - Haus - Stadtwerke Wasser 2025 - 412,30 € [0142].pdf')
  // Kein Betrag außer bei Rechnungen; ein Titel gleich der Art fällt weg.
  assert.equal(exportFileName(entry({ source: 'document', kind: 'mietvertrag', title: 'Mietvertrag', serial: 7, date: '2021-03-01', amountCents: null, file: 'abc-mv.PDF' }), { subject: 'EG links Schulz' }),
    '2021-03-01 Mietvertrag - EG links Schulz [0007].pdf')
  assert.equal(exportFileName(entry({ kind: 'rechnung', amountCents: 123456789 }), { subject: 'Haus' }).includes('1.234.567,89 €'), true)
  // Eine Notiz wird eine Textdatei.
  assert.match(exportFileName(entry({ source: 'document', kind: 'notiz', title: 'Anruf', file: null, originalName: null, amountCents: null }), { subject: 'Haus' }), /\[0142\]\.txt$/)
})

test('Exportname: keine Zeichen, die Windows verbietet', () => {
  const name = exportFileName(entry({ title: 'a/b:c*?"<>|d\\e\u0001' }), { subject: 'EG/links' })
  assert.doesNotMatch(name.replace(/\.pdf$/, ''), /[\\/:*?"<>|\u0000-\u001f]/)
})

test('Exportpfad: ein Titel mit 300 Zeichen ergibt einen Pfad unter 200, Nummer und Endung bleiben', () => {
  const name = exportFileName(entry({ title: 'T'.repeat(300) }), { subject: 'Haus' })
  const full = exportPath(['Musterstr. 5', 'Haus allgemein', 'Ordner mit einem ziemlich langen Namen für den Steuerberater'], name)
  assert.ok(full.length < 200, `${full.length}`)
  assert.match(full, / \[0142\]\.pdf$/)
  assert.ok(full.startsWith('Musterstr. 5/Haus allgemein/'))
})

test('Exportname: zwei gleiche Titel am selben Tag unterscheiden sich nur in der Nummer', () => {
  const a = exportFileName(entry({ serial: 142 }), { subject: 'Haus' })
  const b = exportFileName(entry({ serial: 143 }), { subject: 'Haus' })
  assert.notEqual(a, b)
  assert.equal(a.replace('[0142]', ''), b.replace('[0143]', ''))
  const long = 'L'.repeat(300)
  assert.notEqual(exportPath(['A'], exportFileName(entry({ title: long, serial: 1 }), { subject: 'Haus' })), exportPath(['A'], exportFileName(entry({ title: long, serial: 2 }), { subject: 'Haus' })))
})

test('Inhaltsverzeichnis: Spalten nach dem Entwurf', () => {
  const rows = inventoryRows([{ entry: entry({ permanent: false }), subject: 'Haus', place: 'Musterstr. 5 › Haus allgemein' }])
  assert.deepEqual(rows[0], [...INVENTORY_HEADER])
  assert.deepEqual(rows[1], ['0142', '2025-01-14', 'Rechnung', 'Haus', 'Stadtwerke Wasser 2025', '412,30 €', 'Wasser', 'ja', 'nein', 'wasser.pdf', 'Musterstr. 5 › Haus allgemein'])
})

// Durchsicht Daten D3: Tief verschachtelte eigene Ordner kürzen die Ordnerteile, und der Zusatz „ (n)“ für gleiche Namen
// zählt mit; der ganze Pfad bleibt unter 200 Zeichen.
test('Exportnamen: sechs Ordner zu je 80 Zeichen und ein doppelter Name bleiben unter 200 Zeichen', () => {
  const dirs = Array.from({ length: 6 }, (_, i) => `${i}${'Ordner'.repeat(14)}`.slice(0, 80))
  const name = exportFileName(entry({ title: 'Rechnung Wartung', serial: 12 }), { subject: 'Haus' })
  const first = exportPath(dirs, name)
  const copy = exportPath(dirs, name, 12)
  assert.ok(first.length < 200, `${first.length}: ${first}`)
  assert.ok(copy.length < 200, `${copy.length}: ${copy}`)
  assert.match(copy, / \(12\) \[12\]\.pdf$|\(12\)\.pdf$/)
  assert.notEqual(copy, first)
  assert.equal(copy.split('/').length, 7)
})
