// scripts/kernel-compare-db.mjs (#1339) als Programm, wie ein Vermieter es startet: über die Beispielbestände, die
// Version 0.29.0 selbst geschrieben hat (fixtures/releases), und über Dateien, die kein Bestand sind. An einem
// unveränderten Bestand aus 0.29.0 darf nichts ohne bekannten Grund abweichen, und der Bericht darf sich nicht
// widersprechen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import AdmZip from 'adm-zip'
import { RELEASES_DIR } from '../testing/frozenFixtures.ts'

const ROOT = path.join(import.meta.dirname, '..', '..')
const run = (args: string[], env: Record<string, string> = {}): { status: number | null; out: string; err: string } => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'kernel-compare-db.mjs'), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined, CI: '1', ...env }, timeout: 240_000 })
  return { status: r.status, out: r.stdout, err: r.stderr }
}
const numberIn = (text: string, pattern: RegExp): number => Number(pattern.exec(text)?.[1] ?? Number.NaN)

test('Beispielbestände aus 0.29.0: nichts ohne bekannten Grund, Ende 0, und die Zahlen des Berichts gehen auf', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vergleich-test-'))
  try {
    for (const fixture of ['0.29.0', '0.29.0+heizung']) {
      const entry = new AdmZip(path.join(RELEASES_DIR, fixture, 'backup.zip')).getEntry('mietfuchs.sqlite') ?? assert.fail(`${fixture}: im Backup fehlt mietfuchs.sqlite`)
      const file = path.join(dir, `${fixture}.sqlite`)
      fs.writeFileSync(file, entry.getData())
      const before = fs.readFileSync(file)
      for (const kernel of ['029', 'basis']) {
        const r = run([file, '--kernel', kernel, '--today', '2026-12-25'])
        const where = `${fixture}, --kernel ${kernel}`
        assert.equal(r.status, 0, `${where}: Ende ${r.status}\n${r.out}\n${r.err}`)
        assert.match(r.out, /Geändert, ohne bekannten Grund: 0 Stellen/, where)
        // Verglichen = gleich + geändert (mit und ohne Grund), in Ergebnissen gezählt; kein Satz widerspricht dem anderen.
        const compared = numberIn(r.out, /hat Mietfuchs (\d+) Ergebnisse zweimal gerechnet/)
        const same = numberIn(r.out, /Gleich geblieben: (\d+) von \d+ Ergebnissen/)
        const explained = numberIn(r.out, /mit bekanntem Grund: \d+ Stellen in (\d+) Ergebnissen/)
        const unexplained = numberIn(r.out, /ohne bekannten Grund: \d+ Stellen in (\d+) Ergebnissen/)
        assert.ok(compared > 50, `${where}: nur ${compared} Ergebnisse`)
        assert.equal(same + explained + unexplained, compared, `${where}: ${same} gleich + ${explained} erklärt + ${unexplained} unerklärt sind nicht ${compared}\n${r.out}`)
        // Kein Name aus dem Beispielbestand, kein Pfad eines Wegwerfordners, keine Begriffe aus dem Programm.
        assert.doesNotMatch(r.out, /Musterstraße|Ulmenhof|Erlenstraße|Birkenweg|mietfuchs-kern|\/tmp\/|rohwerte|abschluss-leser|Probelauf|vor dem Runden|\(gelesen\)/, where)
      }
      assert.ok(fs.readFileSync(file).equals(before), `${fixture}: Die Datei wurde verändert`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Die Lagen aus #1425 und #1426 an einem Bestand, wie ein Vermieter ihn hat: mit Restbestand an Heizöl, einer abgeschlossenen
// Abrechnung davor und einer selbstgenutzten Wohnung.
test('Beispielbestand mit überschneidenden Mietverhältnissen und einem Nutzungswechsel: Jede Abweichung hat einen Grund', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vergleich-test-'))
  try {
    const entry = new AdmZip(path.join(RELEASES_DIR, '0.29.0+heizung', 'backup.zip')).getEntry('mietfuchs.sqlite') ?? assert.fail('im Backup fehlt mietfuchs.sqlite')
    const [unit, tenancy] = ['0000000000000004', '000000000000000a']
    const cases: [string, RegExp, (db: DatabaseSync) => void][] = [
      ['Überschneidung', /#1426/, (db) => {
        const columns = db.prepare('PRAGMA table_info(tenancies)').all().map((c) => `"${String(c.name)}"`)
        const values = columns.map((c) => (c === '"id"' ? "'nachmieter'" : c === '"start"' ? "'2025-05-15'" : c))
        db.exec(`INSERT INTO tenancies (${columns.join()}) SELECT ${values.join()} FROM tenancies WHERE id = '${tenancy}'`)
        db.exec(`UPDATE tenancies SET "end" = '2025-05-31' WHERE id = '${tenancy}'`)
      }],
      ['Nutzungswechsel', /#1425/, (db) => db.exec(`INSERT INTO unit_usage_changes (unit_id, "from", usage) VALUES ('${unit}', '2025-07-01', 'eigen')`)],
    ]
    for (const [name, issue, change] of cases) {
      const file = path.join(dir, `${name}.sqlite`)
      fs.writeFileSync(file, entry.getData())
      const db = new DatabaseSync(file)
      try { change(db) } finally { db.close() }
      const r = run([file, '--today', '2026-12-25'])
      assert.equal(r.status, 0, `${name}: Ende ${r.status}\n${r.out}\n${r.err}`)
      assert.match(r.out, issue, name)
      assert.ok(numberIn(r.out, /mit bekanntem Grund: (\d+) Stellen/) > 100, `${name}\n${r.out}`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Keine Datei, eine leere Datei, eine Datei, die kein Bestand ist: ein Satz, kein Programmfehler', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vergleich-test-'))
  try {
    const empty = path.join(dir, 'leer.sqlite')
    const text = path.join(dir, 'brief.sqlite')
    fs.writeFileSync(empty, '')
    fs.writeFileSync(text, 'Das ist ein Brief und keine Datenbank.\n'.repeat(200))
    const foreign = path.join(dir, 'fremd.sqlite')
    const other = new DatabaseSync(foreign)
    other.exec('CREATE TABLE notizen (id INTEGER PRIMARY KEY, text TEXT)')
    other.close()
    for (const [what, file] of [['fehlt', path.join(dir, 'gibt-es-nicht.sqlite')], ['leer', empty], ['kein Bestand', text], ['Ordner', dir], ['fremde Datenbank', foreign]] as const) {
      const r = run([file])
      const said = `${r.out}${r.err}`
      assert.equal(r.status, 2, `${what}: Ende ${r.status}\n${said}`)
      assert.doesNotMatch(said, /\n\s+at |node:internal|Error:|mietfuchs-kernvergleich-|SQLITE|TypeError/, `${what}: ${said}`)
      assert.equal(said.trim().split('\n').length <= 2 && said.trim().length > 30, true, `${what}: ${said}`)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Was den Bericht nie verlassen darf: alles, woran man einen Menschen, ein Haus oder ein Konto erkennt.
const MARKS = {
  name: 'Zacharias Quittenbaum', address: 'Quittengasse 77, 99999 Quittenau', iban: 'DE02120300000000202051', mail: 'quitte@quittenau.example', phone: '0171 5550123',
  note: 'Notiz Quittenmarke', purpose: 'Verwendungszweck Quittenmarke', unit: 'Wohnung Quittenblick', property: 'Haus Quittenhof', file: 'Beleg-Quittenmarke.pdf', number: 'QM-4711-Quitte',
}
const LEAK = /uitte|DE0212030000|5550123|4711/i
// Jede Spalte des Bestands, die so etwas trägt, mit der passenden Marke.
const MARKED: [table: string, column: string, mark: keyof typeof MARKS][] = [
  ['settings', 'house_name', 'property'], ['settings', 'address', 'address'], ['settings', 'landlord_name', 'name'], ['settings', 'iban', 'iban'], ['settings', 'landlord_address', 'address'],
  ['settings', 'landlord_contact', 'phone'], ['settings', 'tax_number', 'number'],
  ['properties', 'name', 'property'], ['properties', 'address', 'address'], ['properties', 'landlord_name', 'name'], ['properties', 'iban', 'iban'], ['properties', 'landlord_address', 'address'],
  ['properties', 'landlord_contact', 'mail'], ['properties', 'tax_number', 'number'], ['properties', 'ground_tax_file_number', 'number'],
  ['units', 'name', 'unit'], ['units', 'notes', 'note'], ['units', 'address', 'address'],
  ['tenancies', 'tenant_name', 'name'], ['tenancies', 'email', 'mail'], ['tenancies', 'phone', 'phone'], ['tenancies', 'correspondence_address', 'address'], ['tenancies', 'iban', 'iban'],
  ['tenancies', 'deposit_hold_note', 'note'], ['tenancies', 'notes', 'note'], ['tenancies', 'tenant_number', 'number'],
  ['payments', 'note', 'purpose'], ['readings', 'note', 'note'], ['meters', 'name', 'unit'], ['meters', 'meter_number', 'number'], ['heating_plants', 'name', 'property'],
  ['cost_items', 'description', 'purpose'], ['cost_items', 'vendor', 'name'], ['cost_items', 'invoice_file', 'file'], ['cost_items', 'note', 'note'],
  ['documents', 'subject_label', 'unit'], ['documents', 'title', 'purpose'], ['documents', 'original_name', 'file'], ['documents', 'text', 'note'], ['fuel_deliveries', 'label', 'purpose'],
]

test('Ein Bestand voller Namen, Anschriften, Kontodaten und Notizen, mit Abweichungen an sehr vielen Stellen: Keine Marke steht im Bericht, auch nicht mit --technisch und nicht in einer Fehlermeldung', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vergleich-test-'))
  try {
    const entry = new AdmZip(path.join(RELEASES_DIR, '0.29.0+heizung', 'backup.zip')).getEntry('mietfuchs.sqlite') ?? assert.fail('im Backup fehlt mietfuchs.sqlite')
    const file = path.join(dir, 'marken.sqlite')
    fs.writeFileSync(file, entry.getData())
    const db = new DatabaseSync(file)
    let written = 0
    try {
      const columnsOf = (table: string): Set<string> => new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => String(c.name)))
      for (const [table, column, mark] of MARKED) {
        // Eine Spalte, die es in dieser Fassung des Bestands nicht gibt, fehlt eben; die meisten gibt es.
        if (!columnsOf(table).has(column)) continue
        // Wo eine Regel der Datenbank die Marke ablehnt (ein Feld mit fester Form), bleibt der Wert des Beispielbestands.
        try {
          written += Number(db.prepare(`UPDATE "${table}" SET "${column}" = ?`).run(MARKS[mark]).changes)
        } catch { /* feste Form */ }
      }
      // Dazu krumm geschriebene Tage: Daran lehnt 0.29.0 mit einer Meldung ab, die Mieter und Wohnung beim Namen nennt.
      db.exec("UPDATE tenancies SET start = substr(start, 9, 2) || '.' || substr(start, 6, 2) || '.' || substr(start, 1, 4)")
    } finally {
      db.close()
    }
    assert.ok(written > 300, `nur ${written} Felder mit einer Marke`)
    for (const args of [[file], [file, '--technisch'], [file, '--kernel', 'basis', '--technisch']]) {
      // Jede Zahl von heute um einen Cent verschoben: Abweichungen ohne Grund an Hunderten von Stellen, in jeder Art von Ergebnis.
      const r = run([...args, '--today', '2026-12-25'], { MIETFUCHS_VERGLEICH_PROBE: '1' })
      const said = `${r.out}${r.err}`
      assert.equal(r.status, 1, `${args.slice(1).join(' ')}: Ende ${r.status}\n${said.slice(0, 2000)}`)
      assert.ok(numberIn(r.out, /ohne bekannten Grund: (\d+) Stellen/) > 300, said.slice(0, 1500))
      const leak = LEAK.exec(said)
      assert.equal(leak, null, `${args.slice(1).join(' ')}: Im Bericht steht „${leak?.[0]}“: ${said.slice(Math.max(0, (leak?.index ?? 0) - 200), (leak?.index ?? 0) + 100)}`)
      if (args.includes('--technisch')) assert.match(r.out, /Technisch: jede Abweichung/)
    }
    // Und eine Fehlermeldung: dieselbe Datei, mittendrin abgeschnitten.
    const broken = path.join(dir, 'kaputt.sqlite')
    fs.writeFileSync(broken, fs.readFileSync(file).subarray(0, 300_000))
    for (const args of [[broken], [broken, '--technisch']]) {
      const r = run(args)
      const said = `${r.out}${r.err}`
      assert.notEqual(r.status, 0, said.slice(0, 500))
      assert.equal(LEAK.exec(said), null, said.slice(0, 1500))
      assert.doesNotMatch(said, /\n\s+at |node:internal|mietfuchs-kernvergleich-/, said.slice(0, 1500))
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
