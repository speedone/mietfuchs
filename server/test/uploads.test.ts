// Die Angaben zu einem Beleg im Belegordner (#170), soweit sie sich aus der Datei selbst ergeben.
// Sie sind der Rückfall für jeden Beleg, zu dem die Datenbank nichts weiß: alles, was vor der
// Tabelle hochgeladen wurde, und jeder Beleg aus einem Backup einer älteren Version.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { describeFile, describeFolder, hashFile, listedUploads, mimeTypeOf, originalNameOf, uploadedAtOf } from '../src/uploads.ts'

test('Belegordner: der Originalname ist der Name ohne den Zeitstempel davor', () => {
  assert.equal(originalNameOf('1767225600000_Grundsteuer_2025.pdf'), 'Grundsteuer_2025.pdf')
  // Ohne Zeitstempel (etwa ein Beleg aus einem Backup, von Hand angelegt) bleibt der Name.
  assert.equal(originalNameOf('beleg.pdf'), 'beleg.pdf')
})

test('Belegordner: der Zeitstempel im Namen ist der genaue Zeitpunkt des Hochladens', () => {
  // Die Zeit der Datei taugt dafür nicht: Ein ZIP speichert sie auf zwei Sekunden genau und in
  // Ortszeit ohne Zone, nach dem Wiederherstellen eines Backups aus dem Docker-Image steht sie
  // ein bis zwei Stunden daneben (Kommentar zu #170).
  const mtime = new Date('2026-01-01T09:00:00Z')
  assert.equal(uploadedAtOf('1767225600000_beleg.pdf', mtime), '2026-01-01T00:00:00.000Z')
  assert.equal(uploadedAtOf('beleg.pdf', mtime), '2026-01-01T09:00:00.000Z')
  // Eine Zahl, die kein plausibler Zeitpunkt ist, gilt nicht als Zeitstempel.
  assert.equal(uploadedAtOf('0000000000001_beleg.pdf', mtime), '2026-01-01T09:00:00.000Z')
})

test('Belegordner: die Art der Datei ergibt sich aus der Endung', () => {
  assert.equal(mimeTypeOf('a.PDF'), 'application/pdf')
  assert.equal(mimeTypeOf('a.jpeg'), 'image/jpeg')
  assert.equal(mimeTypeOf('a.jpg'), 'image/jpeg')
  assert.equal(mimeTypeOf('a.png'), 'image/png')
  assert.equal(mimeTypeOf('a.webp'), 'image/webp')
  assert.equal(mimeTypeOf('a.txt'), 'application/octet-stream')
})

test('Belegordner: die Prüfsumme ist SHA-256 über den Inhalt, gestreamt gerechnet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-uploads-'))
  try {
    const file = path.join(dir, '1767225600000_a.pdf')
    fs.writeFileSync(file, '%PDF-eins')
    assert.equal(await hashFile(file), createHash('sha256').update('%PDF-eins').digest('hex'))
    await assert.rejects(hashFile(path.join(dir, 'fehlt.pdf')))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Belegordner: ein Beleg ohne Angaben in der Datenbank wird aus der Datei beschrieben, ohne sie zu lesen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-uploads-'))
  try {
    const name = '1767225600000_Müll_2025.pdf'
    fs.writeFileSync(path.join(dir, name), '%PDF-x')
    const info = describeFile(dir, name) ?? assert.fail('nicht beschrieben')
    assert.equal(info.file, name)
    assert.equal(info.originalName, 'Müll_2025.pdf')
    assert.equal(info.mimeType, 'application/pdf')
    assert.equal(info.size, 6)
    assert.equal(info.uploadedAt, '2026-01-01T00:00:00.000Z')
    // Noch nicht gerechnet: leer, bis der Server sie im Hintergrund nachträgt
    assert.equal(info.sha256, '')
    assert.match(info.mtime, /^\d{4}-\d{2}-\d{2}T/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Belegordner: Unterordner und verschwundene Dateien übergeht die Liste', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-uploads-'))
  try {
    fs.writeFileSync(path.join(dir, 'a.pdf'), '%PDF')
    fs.mkdirSync(path.join(dir, 'unter'))
    assert.equal(describeFile(dir, 'unter'), null)
    assert.equal(describeFile(dir, 'fehlt.pdf'), null)
    assert.deepEqual(describeFolder(dir, new Map()).map((u) => u.file), ['a.pdf'])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Belegordner (#974): gelistet ist jede Datei, auch über eine Verknüpfung, kein Ordner, genau so geschrieben', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-listed-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-listed-ziel-'))
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, 'Beleg.pdf'), '%PDF')
  fs.writeFileSync(path.join(outside, 'ziel.pdf'), '%PDF')
  fs.mkdirSync(path.join(dir, 'ordner'))
  // Verknüpfungen (Symlinks) gibt es nicht überall; ohne Recht dazu (Windows) prüft der Test nur den Rest
  let linked = true
  try {
    fs.symlinkSync(path.join(outside, 'ziel.pdf'), path.join(dir, 'verlinkt.pdf'))
    fs.symlinkSync(outside, path.join(dir, 'verlinkter-ordner'))
    fs.symlinkSync(path.join(outside, 'fehlt.pdf'), path.join(dir, 'kaputt.pdf'))
  } catch {
    linked = false
  }
  // describeFolder zeigt eine verknüpfte Datei; löschbar muss sie dann auch sein
  const shown = describeFolder(dir, new Map()).map((u) => u.file).sort()
  assert.deepEqual([...listedUploads(dir)].sort(), shown)
  assert.deepEqual([...listedUploads(dir)].sort(), linked ? ['Beleg.pdf', 'verlinkt.pdf'] : ['Beleg.pdf'])
  assert.equal(listedUploads(dir).has('beleg.pdf'), false)
  assert.deepEqual([...listedUploads(path.join(dir, 'gibt-es-nicht'))], [])
})
