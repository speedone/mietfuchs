// Die gemeinsamen Helfer der Routen (#1243): requestContext.ts, dataAccess.ts und requestProperty.ts lassen sich ohne
// index.ts benutzen, das beim Import den Server startet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serverRoot } from '../testing/api.ts'

test('Helfer der Routen: Der Import startet keinen Server und legt keine Datei an', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const dataDir = path.join(dir, 'daten')
  try {
    // Ein lauschender Server oder eine offene Datenbank hielte den Prozess bzw. hinterließe den Ordner.
    const code = `for (const m of ['requestContext', 'dataAccess', 'requestProperty']) await import('./src/' + m + '.ts')
      console.log(JSON.stringify(process.getActiveResourcesInfo().filter((r) => /Server|Timeout/.test(r))))`
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: serverRoot, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, NKA_DATA_DIR: dataDir, NKA_HOST: '127.0.0.1', NKA_UPDATE_URL: 'http://127.0.0.1:9', CI: '1' },
    })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stdout.trim(), '[]')
    assert.equal(fs.existsSync(dataDir), false, 'der Datenordner ist entstanden')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
