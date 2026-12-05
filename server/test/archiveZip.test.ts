// Inhaltsverzeichnis des ZIPs der Unterlagen (#802, server/src/archiveZip.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inventoryCsv } from '../src/archiveZip.ts'
import { INVENTORY_HEADER } from '../../shared/exportNames.ts'

// Durchsicht Steuer T4: Ein negativer Betrag (Gutschrift) ist eine Zahl und bekommt keinen Apostroph; Texte mit „=“ oder
// „-“ am Anfang behalten den Schutz gegen Formeln.
test('Inhaltsverzeichnis: ein negativer Betrag bleibt eine Zahl, ein Titel mit Minus bekommt den Schutz', () => {
  const row = ['0001', '2025-01-01', 'Beleg', 'Haus', '-Gutschrift', '-12,00 €', 'Wasser', 'ja', 'nein', 'g.pdf', 'Haus']
  const [, line] = inventoryCsv([[...INVENTORY_HEADER], row]).replace(/^﻿/, '').split('\r\n')
  const cells = (line ?? assert.fail('keine Zeile')).split(';')
  assert.equal(cells[5], '-12,00 €')
  assert.equal(cells[4], "'-Gutschrift")
})
