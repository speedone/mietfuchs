// Inhaltsverzeichnis des ZIPs der Unterlagen (#802, server/src/archiveZip.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inventoryCsv } from '../src/archiveZip.ts'
import { INVENTORY_HEADER, inventoryRows } from '../../shared/exportNames.ts'
import type { ArchiveEntry } from '../../shared/archiveTree.ts'

// Durchsicht Steuer T4: Ein negativer Betrag (Gutschrift) ist eine Zahl und bekommt keinen Apostroph; Texte mit „=“ oder
// „-“ am Anfang behalten den Schutz gegen Formeln.
test('Inhaltsverzeichnis: ein negativer Betrag bleibt eine Zahl, ein Titel mit Minus bekommt den Schutz', () => {
  const row = ['0001', '2025-01-01', 'Beleg', 'Haus', '-Gutschrift', '-12,00', 'Wasser', 'ja', 'nein', 'g.pdf', 'Haus']
  const [, line] = inventoryCsv([[...INVENTORY_HEADER], row]).replace(/^﻿/, '').split('\r\n')
  const cells = (line ?? assert.fail('keine Zeile')).split(';')
  assert.equal(cells[5], '-12,00')
  assert.equal(cells[4], "'-Gutschrift")
})

// Der Betrag steht wie in Übersicht.csv (`euro` in taxReceipts.ts) als Zahl mit Komma, ohne Tausenderpunkt und
// Eurozeichen, damit eine Tabellenkalkulation ihn als Zahl liest und summieren kann.
test('Inhaltsverzeichnis: der Betrag ist eine Zahl wie in Übersicht.csv, ohne Tausenderpunkt und Eurozeichen', () => {
  const entry: ArchiveEntry = {
    source: 'upload', id: 'r.pdf', serial: 7, date: '2025-03-01', kind: 'rechnung', title: 'Dach', amountCents: 123456,
    costItemId: 'k1', generated: false, locked: false, retainUntil: null, permanent: false, file: 'r.pdf',
    originalName: 'r.pdf', category: 'Sonstiges', allocable: false,
  }
  const [, row] = inventoryRows([{ entry, subject: 'Haus', place: 'Haus' }, { entry: { ...entry, amountCents: -1200 }, subject: 'Haus', place: 'Haus' }])
  assert.equal((row ?? assert.fail('keine Zeile'))[INVENTORY_HEADER.indexOf('Betrag')], '1234,56')
  const [, , credit] = inventoryRows([{ entry, subject: 'Haus', place: 'Haus' }, { entry: { ...entry, amountCents: -1200 }, subject: 'Haus', place: 'Haus' }])
  assert.equal((credit ?? assert.fail('keine Zeile'))[INVENTORY_HEADER.indexOf('Betrag')], '-12,00')
})
