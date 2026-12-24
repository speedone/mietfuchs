// Wächter: Jede schreibende Route hat ihren Satz im Verlauf (#318, journalRoutes.ts), und kein Satz
// steht für eine Route, die es nicht gibt. Geprüft wird der Quelltext von index.ts: Eine Route, deren
// Rumpf `writeData(` oder `saveSettings(` aufruft, schreibt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DRY_RUN_ROUTES, MULTI_WRITE_ROUTES, ROUTE_SENTENCES, currentDescription } from '../src/journalRoutes.ts'
import { serverRoot } from '../testing/api.ts'

const COLLECTIONS = ['units', 'tenancies', 'costItems', 'meters', 'readings', 'payments']


function writingRoutes(): { all: Set<string>, writing: Set<string> } {
  const source = fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8')
  // Grenzen sind alle Routen und Middleware, damit ein Rumpf nicht in den nächsten hineinreicht.
  const boundaries = [...source.matchAll(/\n(?:\s*app\.(?:get|post|put|delete|use)\(|(?:export )?(?:async function|function|const|let|for) )/g)].map((m) => m.index ?? 0)
  const found = [...source.matchAll(/\bapp\.(post|put|delete)\((['`])([^'`]+)\2/g)]
  const all = new Set<string>()
  const writing = new Set<string>()
  for (const match of found) {
    const start = match.index ?? 0
    const end = boundaries.find((b) => b > start + 1) ?? source.length
    const body = source.slice(start, end)
    const paths = match[3].includes('${coll}') ? COLLECTIONS.map((c) => match[3].replace('${coll}', c)) : [match[3]]
    for (const p of paths) {
      const key = `${match[1].toUpperCase()} ${p}`
      all.add(key)
      if (/\bwriteData\(|\bsaveSettings\(/.test(body) && !DRY_RUN_ROUTES.has(key)) writing.add(key)
    }
  }
  return { all, writing }
}

test('Verlauf: Jede schreibende Route hat einen Satz', () => {
  const { writing } = writingRoutes()
  assert.ok(writing.size > 60, `nur ${writing.size} schreibende Routen gefunden`)
  const missing = [...writing].filter((key) => !ROUTE_SENTENCES[key])
  assert.deepEqual(missing, [])
})

test('Verlauf: Jeder Satz und jede Vorschau der Ausnahmeliste gehört zu einer Route, die es gibt', () => {
  const { all } = writingRoutes()
  assert.deepEqual([...DRY_RUN_ROUTES].filter((key) => !all.has(key)), [])
  assert.deepEqual(Object.keys(ROUTE_SENTENCES).filter((key) => !all.has(key)), [])
})

// #318, Schritt 4: Wie oft eine Route schreibt, über die Funktionen von index.ts hinweg (eine Route ruft `saveSettings`,
// das `writeData` ruft). Gezählt wird jede Stelle `writeData(` im Rumpf und in den Funktionen, die er nennt (auch als
// Handler, `app.put('/x', saveRoute)`), je Funktion einmal. Eine Schleife zählt einmal; das genügt, denn ein Schreiben in
// einer Schleife ist ohnehin ein Fall für die Liste.
export function writesPerRoute(source: string): Map<string, number> {
  const boundaries = [...source.matchAll(/\n(?:\s*app\.(?:get|post|put|delete|use)\(|(?:export )?(?:async function|function|const|let|for|type|class) )/g)].map((m) => m.index ?? 0)
  // Ohne Kommentare: Ein Satz, der eine Funktion nennt, ruft sie nicht.
  const bodyAt = (start: number) => source.slice(start, boundaries.find((b) => b > start + 1) ?? source.length).replace(/\/\/.*$/gm, '')
  const defs = new Map<string, string>()
  for (const m of source.matchAll(/\n(?:export )?(?:async function|function) ([A-Za-z0-9_]+)|\n(?:export )?const ([A-Za-z0-9_]+) = (?:async )?(?:\(|<|[a-z]+ =>)/g)) {
    const name = m[1] ?? m[2]
    const body = bodyAt(m.index ?? 0)
    // Ohne die Kopfzeile: Sonst zählte die Definition von `writeData` sich selbst.
    defs.set(name, body.slice(body.indexOf('\n', 1) === -1 ? body.length : body.indexOf(name) + name.length))
  }
  defs.delete('writeData')
  const memo = new Map<string, number>()
  const count = (name: string, seen: Set<string>): number => {
    const known = memo.get(name)
    if (known !== undefined) return known
    if (seen.has(name)) return 0
    seen.add(name)
    const body = defs.get(name) ?? ''
    let n = (body.match(/\bwriteData\(/g) ?? []).length
    for (const other of defs.keys()) if (other !== name && new RegExp(`\\b${other}\\b`).test(body)) n += count(other, seen)
    memo.set(name, n)
    return n
  }
  const out = new Map<string, number>()
  for (const match of source.matchAll(/\bapp\.(post|put|delete)\((['`])([^'`]+)\2/g)) {
    const body = bodyAt(match.index ?? 0)
    let n = (body.match(/\bwriteData\(/g) ?? []).length
    for (const name of defs.keys()) if (new RegExp(`\\b${name}\\b`).test(body)) n += count(name, new Set())
    const paths = match[3].includes('${coll}') ? COLLECTIONS.map((c) => match[3].replace('${coll}', c)) : [match[3]]
    for (const p of paths) out.set(`${match[1].toUpperCase()} ${p}`, n)
  }
  return out
}

test('Verlauf: Jede Route mit Satz schreibt höchstens einmal, außer sie steht mit Grund auf der Liste', () => {
  const counts = writesPerRoute(fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8'))
  const many = [...counts].filter(([key, n]) => n > 1 && ROUTE_SENTENCES[key]).map(([key]) => key).sort()
  assert.deepEqual(many, Object.keys(MULTI_WRITE_ROUTES).sort())
  assert.ok(Object.values(MULTI_WRITE_ROUTES).every((reason) => reason.length > 20))
  // Der Zähler sieht die Wege über Funktionen: PUT /api/settings schreibt über `saveSettings` genau einmal.
  assert.equal(counts.get('PUT /api/settings'), 1)
  assert.equal(counts.get('PUT /api/settlement/:period/letters/:tenancyId'), 1)
})

// Hinter multer steht `inRequest` noch einmal (requestContext.ts), auch beim Einspielen eines Backups: Die Schranke im
// Verlauf nimmt ihren Auslöser aus der laufenden Anfrage.
test('Verlauf: Jede Route mit Upload setzt die laufende Anfrage hinter multer noch einmal', () => {
  const source = fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8')
  const uploads = source.split('\n').filter((line) => /^app\.(post|put)\(.*pload\.(single|array|fields)\(/.test(line))
  assert.ok(uploads.length > 8, `nur ${uploads.length} Routen mit Upload gefunden`)
  assert.deepEqual(uploads.filter((line) => !/pload\.(single|array|fields)\(.*\binRequest\b/.test(line)), [])
})

const withoutComments = (source: string): string => source.replace(/\/\/.*$/gm, '')
// Wo index.ts `writeData` nennt, ohne es aufzurufen (als Argument, unter anderem Namen); erlaubt ist nur die Zeile, aus der
// es kommt. Hieße es anderswo anders, sähe es kein Wächter dieser Datei.
const handedOn = (source: string): string[] => withoutComments(source).split('\n')
  .filter((line) => /\bwriteData\b(?!\()/.test(line) && !/^const \{ [\w, ]+ \} = dataAccess\(/.test(line)).map((line) => line.trim())

test('Verlauf: index.ts reicht writeData nicht weiter und schreibt keine Schranke am Kontext vorbei', () => {
  const source = fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8')
  assert.deepEqual(handedOn(source), [])
  assert.doesNotMatch(withoutComments(source), /\baddBarrier\b/, 'Schranken über writeBarrier (dataAccess.ts), sonst fehlt der Auslöser')
  for (const line of ['registerApi(app, writeData)', 'const save = writeData', 'registerApi({ readData, writeData })']) assert.deepEqual(handedOn(`${source}\n${line}`), [line])
})

// #1243: Seit `writeData` nicht mehr in index.ts entsteht, ließe es sich in ein anderes Modul reichen, und die beiden
// Zähler oben sähen das Schreiben dort nicht. Wer Routen in eigene Dateien legt, erweitert zuerst sie.
test('Verlauf: Außer index.ts ruft kein Modul writeData auf', () => {
  const src = path.join(serverRoot, 'src')
  const callers = fs.readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && /\bwriteData\(/.test(fs.readFileSync(path.join(src, f), 'utf8').replace(/\/\/.*$/gm, '')))
  assert.deepEqual(callers, ['index.ts'])
  // Ein zweites `dataAccess(...)` ergäbe dort ein eigenes writeData unter beliebigem Namen.
  const makers = fs.readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && /(?<!function )\bdataAccess\(/.test(withoutComments(fs.readFileSync(path.join(src, f), 'utf8'))))
  assert.deepEqual(makers, ['index.ts'])
})

// #1247: Seit /api/v1 auch schreibt, gilt für seine Routen dasselbe. Sie stehen in index.ts mit ihrem ganzen Pfad, damit alle
// Prüfungen dieser Datei sie sehen; an einem Router fehlte `req.route.path` der Anfang, und die Änderung bliebe ohne Eintrag.
// Die Liste ist die feste Grenze: Kein Schlüssel ändert Passwort, Zugänge oder Einstellungen oder spielt ein Backup ein. Wer
// sie erweitert, entscheidet das für jeden Zugang.
const API_WRITES = ['POST /api/v1/readings', 'POST /api/v1/receipts']
test('Verlauf: /api/v1 schreibt nur über die beiden Routen in index.ts, jede mit Satz und einem Schreibvorgang', () => {
  const { all, writing } = writingRoutes()
  const ours = (keys: Iterable<string>) => [...keys].filter((key) => key.includes('/api/v1')).sort()
  assert.deepEqual(ours(all), API_WRITES)
  assert.deepEqual(ours(writing), API_WRITES)
  const counts = writesPerRoute(fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8'))
  assert.deepEqual(API_WRITES.map((key) => counts.get(key)), [1, 1])
})

test('Verlauf: Kein Router nimmt etwas anderes als Lesen an', () => {
  const src = path.join(serverRoot, 'src')
  const found = fs.readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).flatMap((f) =>
    writingAtRouter(fs.readFileSync(path.join(src, f), 'utf8')).map((name) => `${f}: ${name}`))
  assert.deepEqual(found, [])
  // Die Prüfung sieht auch einen anderen Namen und die Kette über `route`
  assert.deepEqual(writingAtRouter("const doors = Router()\ndoors.post('/x', f)"), ['doors.post'])
  assert.deepEqual(writingAtRouter("const r = express.Router()\nr.route('/x').put(f)"), ['r.route'])
})
function writingAtRouter(source: string): string[] {
  const code = withoutComments(source)
  return [...code.matchAll(/\bconst (\w+)(?:: Router)? = (?:express\.)?Router\(/g)].flatMap(([, name]) =>
    [...code.matchAll(new RegExp(`\\b${name}\\.(post|put|patch|delete|all|route)\\(`, 'g'))].map((m) => `${name}.${m[1]}`))
}

// Die Mutationsprobe des Zählers: Ein zweites Schreiben in einer Route fällt auf.
test('Verlauf: Der Zähler der Schreibvorgänge schlägt bei einem zweiten Schreiben an', () => {
  const source = fs.readFileSync(path.join(serverRoot, 'src', 'index.ts'), 'utf8')
  const mutated = source.replace("app.put('/api/units/:id/interim-gaps/:date', async (req, res) => {", "app.put('/api/units/:id/interim-gaps/:date', async (req, res) => {\n  await writeData(async () => undefined)")
  assert.notEqual(mutated, source)
  const before = writesPerRoute(source).get('PUT /api/units/:id/interim-gaps/:date') ?? 0
  assert.equal(writesPerRoute(mutated).get('PUT /api/units/:id/interim-gaps/:date'), before + 1)
})

// #490: Schnellerfassung und Belegordner sind eine Seite „Belege“. Ein Satz im Verlauf nennt keine Seite, die es nicht
// mehr gibt; ältere Einträge zeigen danach den neuen Satz.
test('Verlauf: kein Satz nennt Schnellerfassung, Belegordner oder Posteingang', () => {
  const old = Object.entries(ROUTE_SENTENCES).filter(([, s]) => /Schnellerfassung|Belegordner|Posteingang/.test(s.text))
  assert.deepEqual(old, [])
  assert.equal(ROUTE_SENTENCES['POST /api/intake']?.text, 'Beleg mit KI ausgewertet')
})

// #991, elfte und zwölfte Durchsicht: Der Verlauf spricht die Wörter der Knöpfe. Ältere Einträge tragen den alten Satz
// und erscheinen im neuen; der neue Satz ist der Satz der Route.
test('Umbenannte Sätze des Verlaufs erscheinen im Wortlaut der Knöpfe (#991)', () => {
  const pairs: [string, string][] = [
    ['Ausstattung angelegt', 'POST /api/equipment'], ['Ausstattung geändert', 'PUT /api/equipment/:id'],
    ['Ausstattung erneuert', 'POST /api/equipment/:id/renew'], ['Ausstattung gelöscht', 'DELETE /api/equipment/:id'],
    ['Arbeit eingetragen', 'POST /api/works'], ['Schaden erfasst', 'POST /api/damages'],
    ['Heizanlage entfernt', 'DELETE /api/heating-plants/:id'], ['Dokument abgelegt', 'POST /api/documents'],
    ['Mieterhöhung als versendet gespeichert', 'POST /api/rent-increases/:id/send'],
    ['Schreiben zur Freigabe der Kaution vermerkt', 'POST /api/tenancies/:id/deposit-release'],
    ['Heizperiode der Anlage umgestellt', 'PUT /api/heating-plants/:id/period'],
  ]
  for (const [old, route] of pairs) {
    const now = ROUTE_SENTENCES[route]?.text
    assert.ok(now && now !== old, route)
    assert.equal(currentDescription(old), now, old)
  }
  assert.equal(ROUTE_SENTENCES['POST /api/equipment']?.text, 'Gerät angelegt')
})
