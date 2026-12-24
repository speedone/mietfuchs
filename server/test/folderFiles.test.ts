import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FolderUnreadable, folderFiles, namedFiles } from '../src/folderFiles.ts'

test('Dateien eines Ordners: Verweise zählen mit ihrem Ziel, ins Leere, im Kreis und unlesbar werden sie genannt', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const folder = path.join(dir, 'uploads')
  fs.mkdirSync(path.join(folder, 'unterordner'), { recursive: true })
  fs.writeFileSync(path.join(folder, 'a.pdf'), 'a')
  fs.writeFileSync(path.join(dir, 'ziel.pdf'), 'b')
  assert.deepEqual(folderFiles(folder), { names: ['a.pdf'], broken: [], unreadable: [] })
  try {
    fs.symlinkSync(path.join(dir, 'ziel.pdf'), path.join(folder, 'b.pdf'))
  } catch {
    return t.skip('kein Recht für Verweise')
  }
  fs.symlinkSync('b.pdf', path.join(folder, 'c.pdf'))
  fs.symlinkSync(dir, path.join(folder, 'ordner.pdf'))
  fs.symlinkSync('kreis.pdf', path.join(folder, 'kreis.pdf'))
  fs.symlinkSync(path.join(dir, 'fehlt.pdf'), path.join(folder, 'leer.pdf'))
  const found = folderFiles(folder)
  assert.deepEqual([found.names.sort(), found.broken], [['a.pdf', 'b.pdf', 'c.pdf'], ['kreis.pdf', 'leer.pdf']])
  assert.deepEqual(folderFiles(folder, (n) => n === 'leer.pdf'), { names: [], broken: ['leer.pdf'], unreadable: [] })
  // Ein Ziel ohne Leserecht bräche sonst den Download mittendrin ab
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    fs.chmodSync(path.join(dir, 'ziel.pdf'), 0)
    assert.deepEqual(folderFiles(folder).broken, ['b.pdf', 'c.pdf', 'kreis.pdf', 'leer.pdf'])
    fs.chmodSync(path.join(folder, 'a.pdf'), 0)
    assert.deepEqual(folderFiles(folder).unreadable, ['a.pdf'])
    fs.chmodSync(folder, 0)
    assert.throws(() => folderFiles(folder), FolderUnreadable)
    fs.chmodSync(folder, 0o755)
  }
  assert.deepEqual(folderFiles(path.join(dir, 'gibt-es-nicht')), { names: [], broken: [], unreadable: [] })
})

test('Viele Namen werden gekürzt', () => {
  assert.equal(namedFiles(['1', '2', '3', '4', '5', '6', '7']), '„1“, „2“, „3“, „4“, „5“ und 2 weitere')
})
