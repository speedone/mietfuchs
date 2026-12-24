// Abrechnungen als PDF speichern im Programmfenster (#967), ohne Electron geprüft: Namen der Seite, Ziel im gewählten
// Ordner, Nummern bei gleichem Namen, die eine Frage bei vorhandenen Dateien und die Anfragen über die Brücke.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDF_OPTIONS, conflictChoice, conflictQuestion, nameProblem, pdfPathOf, pdfRequest, pdfRunRegistry, pdfWriteFlag, planFiles, replaceProblem, savePrinted, targetIn, uniqueNames } from '../src/pdfExport.js'

const PLATFORMS = /** @type {NodeJS.Platform[]} */ (['win32', 'darwin', 'linux'])

test('PDF: wie die Selbstprüfung, mit Hintergründen und dem Papierformat der Seite', () => {
  assert.deepEqual(PDF_OPTIONS, { pageSize: 'A4', printBackground: true, preferCSSPageSize: true })
})

test('PDF: ein Name der Seite ist ein Dateiname, kein Pfad', () => {
  for (const platform of PLATFORMS) {
    assert.equal(nameProblem('2025_Nebenkosten_WE 01_Anna Müller.pdf', platform), null, platform)
    assert.equal(nameProblem('2024-07-01_bis_2025-06-30_Nebenkosten_Laden_Bäckerei Groß (2).PDF', platform), null, platform)
    for (const bad of [
      '', '.pdf', 'a/b.pdf', 'a\\b.pdf', '../x.pdf', '..', '.', 'x..pdf', '/etc/x.pdf', 'C:\\x.pdf', 'C:x.pdf', '\\\\server\\x.pdf',
      'x.txt', 'x', 'a:b.pdf', 'a*b.pdf', 'a?b.pdf', 'a"b.pdf', 'a<b.pdf', 'a>b.pdf', 'a|b.pdf', 'a\u0000b.pdf', 'a\nb.pdf',
      'x.pdf.', 'x.pdf ', ' x.pdf', 'CON.pdf', 'nul.pdf', 'Com1.pdf', 'LPT9.pdf', `${'a'.repeat(200)}.pdf`, `${'ä'.repeat(130)}.pdf`,
    ]) {
      assert.equal(typeof nameProblem(bad, platform), 'string', `${platform}: ${JSON.stringify(bad)}`)
    }
    // Kein Text, keine Datei
    assert.equal(typeof nameProblem(/** @type {any} */ (42), platform), 'string')
    assert.equal(typeof nameProblem(/** @type {any} */ (null), platform), 'string')
  }
})

test('PDF: das Ziel liegt immer unmittelbar im gewählten Ordner, je Plattform gerechnet', () => {
  assert.equal(targetIn('C:\\Users\\Anna\\Dokumente\\NK 2025', 'a.pdf', 'win32'), 'C:\\Users\\Anna\\Dokumente\\NK 2025\\a.pdf')
  assert.equal(targetIn('/Users/anna/Documents/NK 2025', 'a.pdf', 'darwin'), '/Users/anna/Documents/NK 2025/a.pdf')
  assert.equal(targetIn('/home/anna/NK', 'a.pdf', 'linux'), '/home/anna/NK/a.pdf')
  // Ein Name, den nameProblem ablehnt, wird nie zu einem Pfad
  assert.throws(() => targetIn('/home/anna/NK', '../a.pdf', 'linux'))
  assert.throws(() => targetIn('C:\\NK', 'C:a.pdf', 'win32'))
  assert.throws(() => targetIn('/home/anna/NK', 'a\\b.pdf', 'linux'))
  // Ohne Ordner kein Ziel
  assert.throws(() => targetIn('', 'a.pdf', 'linux'))
  assert.throws(() => targetIn('relativ', 'a.pdf', 'linux'))
})

test('PDF: gleiche Namen bekommen eine Nummer, unter Windows und macOS ohne Unterschied der Groß- und Kleinschreibung', () => {
  assert.deepEqual(uniqueNames(['a.pdf', 'b.pdf', 'a.pdf', 'a.pdf'], 'linux'), ['a.pdf', 'b.pdf', 'a (2).pdf', 'a (3).pdf'])
  assert.deepEqual(uniqueNames(['A.pdf', 'a.pdf'], 'linux'), ['A.pdf', 'a.pdf'])
  assert.deepEqual(uniqueNames(['A.pdf', 'a.pdf'], 'win32'), ['A.pdf', 'a (2).pdf'])
  assert.deepEqual(uniqueNames(['A.pdf', 'a.PDF'], 'darwin'), ['A.pdf', 'a (2).PDF'])
  // Eine Nummer, die schon als Name vorkommt, wird übersprungen
  assert.deepEqual(uniqueNames(['a (2).pdf', 'a.pdf', 'a.pdf'], 'linux'), ['a (2).pdf', 'a.pdf', 'a (3).pdf'])
})

test('PDF: vorhandene Dateien im Ordner, eine Frage für den ganzen Lauf', () => {
  const existing = new Set(['/nk/b.pdf', '/nk/c.pdf'])
  const plan = planFiles('/nk', ['a.pdf', 'b.pdf', 'c.pdf'], 'linux', (file) => existing.has(file))
  assert.deepEqual(plan, [
    { name: 'a.pdf', path: '/nk/a.pdf', exists: false },
    { name: 'b.pdf', path: '/nk/b.pdf', exists: true },
    { name: 'c.pdf', path: '/nk/c.pdf', exists: true },
  ])
  const q = conflictQuestion(plan)
  assert.ok(q)
  assert.deepEqual(q.buttons, ['Ersetzen', 'Überspringen', 'Abbrechen'])
  assert.equal(q.cancelId, 2)
  assert.equal(q.defaultId, 1)
  assert.match(q.message, /2 der 3 Dateien gibt es im Ordner schon/)
  assert.match(q.detail, /b\.pdf/)
  assert.match(q.detail, /c\.pdf/)
  assert.equal(conflictQuestion(plan.slice(0, 1)), null)
  // Eine Datei: Einzahl
  assert.match(conflictQuestion(plan.slice(1, 2))?.message ?? '', /Die Datei „b\.pdf“ gibt es im Ordner schon/)
  // Viele: nur die ersten zehn mit Namen
  const many = Array.from({ length: 14 }, (_, i) => ({ name: `n${i}.pdf`, path: `/nk/n${i}.pdf`, exists: true }))
  assert.match(conflictQuestion(many)?.detail ?? '', /und 4 weitere/)

  assert.deepEqual(conflictChoice(0, plan)?.map((f) => f.skip), [false, false, false])
  assert.deepEqual(conflictChoice(0, plan)?.map((f) => f.replace), [false, true, true])
  assert.deepEqual(conflictChoice(1, plan)?.map((f) => f.skip), [false, true, true])
  assert.deepEqual(conflictChoice(1, plan)?.map((f) => f.replace), [false, false, false])
  assert.equal(conflictChoice(2, plan), null)
  // Unbekannte Antwort (Fenster geschlossen): abbrechen
  assert.equal(conflictChoice(7, plan), null)
})

test('PDF: der Speichern-Dialog ergibt eine Datei mit Endung .pdf oder nichts', () => {
  assert.equal(pdfPathOf({ canceled: true, filePath: '/x/a.pdf' }), null)
  assert.equal(pdfPathOf({ canceled: false, filePath: '' }), null)
  assert.equal(pdfPathOf({ canceled: false }), null)
  assert.equal(pdfPathOf({ canceled: false, filePath: '/x/a.pdf' }), '/x/a.pdf')
  assert.equal(pdfPathOf({ canceled: false, filePath: '/x/a.PDF' }), '/x/a.PDF')
  assert.equal(pdfPathOf({ canceled: false, filePath: '/x/a' }), '/x/a.pdf')
})

test('PDF: Anfragen der Seite, nur in bekannter Form', () => {
  assert.deepEqual(pdfRequest({ step: 'begin', mode: 'folder', names: ['a.pdf', 'b.pdf'] }), { step: 'begin', mode: 'folder', names: ['a.pdf', 'b.pdf'] })
  assert.deepEqual(pdfRequest({ step: 'begin', mode: 'file', names: ['a.pdf'] }), { step: 'begin', mode: 'file', names: ['a.pdf'] })
  assert.deepEqual(pdfRequest({ step: 'write', run: 'r1', index: 3 }), { step: 'write', run: 'r1', index: 3 })
  assert.deepEqual(pdfRequest({ step: 'end', run: 'r1' }), { step: 'end', run: 'r1' })
  for (const bad of [
    null, 'begin', {}, { step: 'quit' },
    { step: 'begin', mode: 'dir', names: ['a.pdf'] },
    { step: 'begin', mode: 'folder', names: [] },
    { step: 'begin', mode: 'folder', names: 'a.pdf' },
    { step: 'begin', mode: 'folder', names: [1] },
    { step: 'begin', mode: 'file', names: ['a.pdf', 'b.pdf'] },
    { step: 'begin', mode: 'folder', names: Array.from({ length: 1001 }, (_, i) => `${i}.pdf`) },
    { step: 'write', run: 'r1', index: -1 },
    { step: 'write', run: 'r1', index: 1.5 },
    { step: 'write', run: 7, index: 0 },
    { step: 'write', run: 'x'.repeat(100), index: 0 },
    { step: 'end' },
  ]) {
    assert.throws(() => pdfRequest(bad), JSON.stringify(bad)?.slice(0, 60))
  }
})

// Durchsicht #967 (Kann): Windows nimmt Leerzeichen und Punkte am Ende des Stamms weg und kennt COM¹ bis LPT³
test('PDF: reservierte Namen auch mit Leerzeichen vor der Endung und hochgestellter Ziffer', () => {
  for (const platform of PLATFORMS) {
    for (const bad of ['CON .pdf', 'con  .pdf', 'com¹.pdf', 'LPT².pdf', 'Com³.pdf', 'COM0.pdf', 'aux .x.pdf']) {
      assert.equal(nameProblem(bad, platform), 'Der Dateiname ist unter Windows reserviert.', `${platform}: ${bad}`)
    }
    for (const ok of ['CONTO.pdf', 'COM10.pdf', 'Com 1.pdf', 'Anna CON.pdf', 'com⁴.pdf']) assert.equal(nameProblem(ok, platform), null, `${platform}: ${ok}`)
  }
})

// Durchsicht #967 (Kann): „Ersetzen“ schreibt nie durch einen Verweis und ersetzt nur eine gewöhnliche Datei
test('PDF: ersetzt wird nur eine gewöhnliche Datei, nie ein Verweis oder Ordner', () => {
  const stat = (/** @type {'file' | 'link' | 'dir'} */ kind) => ({ isFile: () => kind === 'file', isSymbolicLink: () => kind === 'link' })
  assert.equal(replaceProblem(null, 'a.pdf'), null)
  assert.equal(replaceProblem(stat('file'), 'a.pdf'), null)
  assert.match(replaceProblem(stat('link'), 'a.pdf') ?? '', /^„a\.pdf“ ist eine Verknüpfung/)
  assert.match(replaceProblem(stat('dir'), 'a.pdf') ?? '', /^„a\.pdf“ ist keine gewöhnliche Datei/)
  // Zwischen Prüfen und Schreiben folgt das Öffnen keinem Verweis, wo das System es kann
  const posix = { O_WRONLY: 1, O_CREAT: 64, O_TRUNC: 512, O_NOFOLLOW: 131072 }
  assert.equal(pdfWriteFlag(false, posix), 'wx')
  assert.equal(pdfWriteFlag(true, posix), 1 | 64 | 512 | 131072)
  assert.equal(pdfWriteFlag(true, { O_WRONLY: 1, O_CREAT: 256, O_TRUNC: 512 }), 'w')
})

test('PDF: Läufe je Fenster, jede Datei einmal, Drosseln nur während eines Laufs aus', () => {
  /** @type {string[]} */
  const log = []
  let n = 0
  const runs = pdfRunRegistry((sender, allowed) => log.push(`${sender}:${allowed ? 'drosseln' : 'voll'}`), () => `lauf${++n}`)
  const files = [{ name: 'a.pdf', path: '/x/a.pdf', exists: false, skip: false, replace: false }, { name: 'b.pdf', path: '/x/b.pdf', exists: true, skip: true, replace: false }]
  const id = runs.begin(7, files)
  assert.deepEqual(log, ['7:voll'])
  assert.equal(runs.file(id, 7, 0).name, 'a.pdf')
  // Durchsicht #967 (Kann): dieselbe Nummer ein zweites Mal ist eine eigene, klare Ablehnung
  assert.throws(() => runs.file(id, 7, 0), { message: 'Die Datei „a.pdf“ ist in diesem Lauf schon gespeichert.' })
  assert.throws(() => runs.file(id, 8, 1), { message: 'Dieser Lauf ist beendet. Bitte erneut speichern.' })
  assert.throws(() => runs.file(id, 7, 2), { message: 'Diese Datei gehört nicht zum Lauf.' })
  runs.end(id, 7)
  assert.deepEqual(log, ['7:voll', '7:drosseln'])
  assert.throws(() => runs.file(id, 7, 1), { message: 'Dieser Lauf ist beendet. Bitte erneut speichern.' })
  // Ein Fehler beim Schreiben beendet den Lauf und schaltet das Drosseln wieder ein
  const failing = runs.begin(7, files)
  runs.fail(failing)
  assert.equal(runs.size, 0)
  assert.deepEqual(log.slice(-2), ['7:voll', '7:drosseln'])
  // Neu geladen, abgestürzt oder geschlossen: die Läufe des Fensters verschwinden
  runs.begin(7, files)
  runs.begin(9, files)
  runs.dropSender(7)
  assert.equal(runs.size, 1)
  assert.deepEqual(log.slice(-3), ['7:voll', '9:voll', '7:drosseln'])
  // Ein neuer Lauf desselben Fensters ersetzt den alten
  const again = runs.begin(9, files)
  assert.equal(runs.size, 1)
  assert.equal(runs.file(again, 9, 0).name, 'a.pdf')
})

// #1235
test('PDF: neu geladen, während gedruckt wird: nichts schreiben, sondern melden; ein Fehler des laufenden Laufs bleibt, wie er ist', async () => {
  const runs = pdfRunRegistry(() => {}, () => 'lauf')
  const files = [{ name: 'a.pdf', path: '/x/a.pdf', exists: false, skip: false, replace: true }]
  /** @type {string[]} */
  const log = []
  /** @param {() => void} during */
  const save = async (during) => {
    const run = runs.begin(7, files)
    await savePrinted({
      runs, run, sender: 7, name: runs.file(run, 7, 0).name,
      print: async () => { during(); return 'pdf' },
      write: async (pdf) => { log.push(`geschrieben: ${pdf}`) },
      lost: (message) => { log.push(message) },
    })
  }
  await save(() => {})
  assert.deepEqual(log, ['geschrieben: pdf'])
  log.length = 0
  const message = 'Die Datei „a.pdf“ wurde nicht gespeichert: Die Seite wurde inzwischen neu geladen oder geschlossen. Bitte noch einmal speichern.'
  // Die Seite, die gewartet hat, gibt es nicht mehr: gemeldet wird im Fenster, nicht nur über die Brücke
  await assert.rejects(save(() => runs.dropSender(7)), { message })
  assert.deepEqual(log, [message])
  // Scheitert dabei schon das Drucken, gilt dieselbe Meldung
  await assert.rejects(save(() => { runs.dropSender(7); throw new Error('Printing failed') }), { message })
  assert.deepEqual(log, [message, message])
  await assert.rejects(save(() => { throw new Error('Printing failed') }), { message: 'Printing failed' })
  assert.equal(log.length, 2)
})
