// Die eingefrorenen Stände der Fixtures veröffentlichter Versionen (server/test/fixtures/releases/<Ordner>/backup.zip),
// roh aus der Datenbank im Backup gelesen, wie die Version sie schrieb (#759). Für Wächter über die Leser des
// gespeicherten Stands (frozen-leser.test.ts).
//
// Liegt in testing/ und nicht in test/, weil `node --test` jede Datei unter test/ ausführt.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'

export const RELEASES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'releases')

// Die vier Tabellen mit eingefrorenem Stand; eine ältere Version kennt nicht jede.
const TABLES = ['closed_settlements', 'closed_settlement_history', 'closed_heating_settlements', 'closed_heating_settlement_history'] as const

export type FrozenFixtureStand = { fixture: string; table: (typeof TABLES)[number]; owner: string; period: string; settlement: unknown }

export function releaseFixtures(): string[] {
  return fs.existsSync(RELEASES_DIR) ? fs.readdirSync(RELEASES_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : []
}

export function frozenStandsOf(fixture: string): FrozenFixtureStand[] {
  const entry = new AdmZip(path.join(RELEASES_DIR, fixture, 'backup.zip')).getEntry('mietfuchs.sqlite')
  if (!entry) throw new Error(`${fixture}: im Backup fehlt mietfuchs.sqlite`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-frozen-'))
  const file = path.join(dir, 'mietfuchs.sqlite')
  fs.writeFileSync(file, entry.getData())
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const known = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)))
    return TABLES.filter((t) => known.has(t)).flatMap((table) =>
      // Das Objekt bzw. die Heizanlage, damit Stände desselben Zeitraums auseinanderzuhalten sind
      db.prepare(`SELECT ${table.includes('heating') ? 'plant_id' : 'property_id'} AS owner, period, settlement FROM ${table} ORDER BY rowid`).all().map((r) => ({
        fixture, table, owner: String(r.owner), period: String(r.period), settlement: JSON.parse(String(r.settlement)),
      })),
    )
  } finally {
    db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
