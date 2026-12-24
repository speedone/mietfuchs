// Der Wächter über die Anrede (#142): Mietfuchs siezt.
//
// Vorher duzten Cockpit, KI-Einstellungen, Schnellerfassung und Update-Hinweis, während Lexikon,
// Nutzungshilfe, Steuer und alle Meldungen des Servers siezten. Entschieden ist „Sie“ für alles,
// was ein Vermieter in der Oberfläche, auf der Konsole oder im Startmenü liest. README,
// CONTRIBUTING und die Doku für Entwickler bleiben beim „du“; sie liegen außerhalb dieser Prüfung.
//
// Geprüft wird der Quelltext, denn die Texte entstehen an Hunderten Stellen und kein Test rendert
// sie alle. Drei Fallen sind dabei bedacht:
//
// - **Kommentare zählen nicht.** Sie richten sich an Entwickler; der Scanner unten streift sie ab,
//   statt Zeilen anhand von `//` zu raten. Ein `//` im JSX-Text ist dabei kein Kommentar, sondern
//   Text („Wohnung // Haus“), und eine Adresse wie `https://` in einer Zeichenkette ebenso wenig.
// - **Geprüft werden nur Texte, nie Code.** In der Oberfläche sind das Zeichenketten und der
//   JSX-Text zwischen den Tags, im Server nur Zeichenketten. Bezeichner und Attributnamen zählen
//   nicht: Eine Variable `dir` oder ein `dir="auto"` ist kein Pronomen.
// - **Die Prompts an das Modell sind ausgenommen.** „Du bist ein Assistent …“ redet die KI an und
//   nicht den Vermieter. Erkannt werden sie an der Zuweisung an einen Namen oder eine Eigenschaft
//   mit `prompt` (`const PROMPT = …`, `{ prompt: … }`).
//
// JavaScripts `\b` kennt keine Umlaute, deshalb grenzen die Muster mit `\p{L}` ab.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { scan } from '../testing/sourceScan.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const word = (alternatives: string): RegExp => new RegExp(`(?<![\\p{L}\\d_])(?:${alternatives})(?![\\p{L}\\d_])`, 'gu')

// Pronomen der zweiten Person. „eure“ fehlt mit Absicht, es träfe „Euro“ nicht, aber „teure“ schon
// nach einem Bindestrich; vorgekommen ist es ohnehin nie.
const PRONOUNS = word('[Dd]u|[Dd]ich|[Dd]ir|[Dd]ein\\p{L}*|[Ee]uch')
// Verbformen der zweiten Person Singular, die eindeutig sind („nutzt“ ist es nicht: er nutzt).
const VERBS = word('kannst|musst|hast|bist|willst|solltest|brauchst|findest|siehst|bekommst|möchtest|darfst|weißt|wirst|würdest|gibst|nimmst|übernimmst|prüfst|fängst|startest|lädst')
// Imperative in Du-Form am Satzanfang. Die Oberfläche schreibt Anweisungen sonst im Infinitiv
// („Bitte den Betrag prüfen“) oder siezt („Legen Sie … an“). Ein Satz beginnt auch am Anfang eines
// Textstücks, also direkt hinter einem JSX-Tag oder hinter `{…}`. „Lade …“ fehlt hier bewusst: Es
// ist die Fortschrittsanzeige „Lade Abrechnungsstand …“ und spricht niemanden an; als Anrede fällt
// es erst mit „hoch“ auf (LOAD_UP). „Prüfe ich später“ (#1148) ist kein Imperativ: Mit „ich“ dahinter spricht der Nutzer.
const IMPERATIVE_VERBS = 'Lege|Leg|Trage|Trag|Klicke|Wähle|Prüfe|Gib|Nimm|Wirf|Öffne|Starte|Speichere|Schau|Hinterlege|Ergänze|Erfasse|Lösche|Ändere|Füge|Richte|Installiere|Kopiere|Gehe|Geh|Mach|Mache|Setze|Schreibe|Melde|Ziehe|Zieh|Nutze|Verwende|Tippe|Schicke|Lies|Sieh|Lass'
const IMPERATIVES = new RegExp(`(?:^|[.!?:;\\-–]\\s+|[>}]\\s*|^\\s+)(${IMPERATIVE_VERBS})(?![\\p{L}\\d_])(?!\\s+ich(?![\\p{L}\\d_]))`, 'gmu')
// „Bitte prüfe …“: hinter „Bitte“ steht der Imperativ klein. „Bitte den Betrag prüfen“ bleibt frei.
const PLEASE = new RegExp(`(?<![\\p{L}\\d_])[Bb]itte\\s+(${IMPERATIVE_VERBS.toLowerCase()}|lade)(?![\\p{L}\\d_])`, 'gu')
// „Lade den Beleg hoch“ – im selben Satz.
const LOAD_UP = /(?<![\p{L}\d_])([Ll]ade)(?![\p{L}\d_])[^.!?\n]{0,80}?(?<![\p{L}\d_])hoch(?![\p{L}\d_])/gu

interface Finding { file: string; line: number; match: string }

function findAll(text: string, firstLine: number, file: string): Finding[] {
  const findings: Finding[] = []
  for (const pattern of [PRONOUNS, VERBS, IMPERATIVES, PLEASE, LOAD_UP]) {
    for (const m of text.matchAll(pattern)) {
      const offset = m.index ?? 0
      const line = firstLine + (text.slice(0, offset).match(/\n/g)?.length ?? 0)
      findings.push({ file, line, match: m[1] ?? m[0] })
    }
  }
  return findings
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.endsWith('.d.ts'))
    .map((f) => path.join(dir, f))
}

type Kind = 'client' | 'server'

// Was der Wächter in einer Quelldatei findet. Geprüft werden nur Textstücke, nie Code; die
// Prompts an das Modell sind ausgenommen.
function check(source: string, kind: Kind, file = 'x.tsx'): Finding[] {
  const { strings } = scan(source, kind === 'client' && file.endsWith('.tsx'))
  return strings
    .filter((s) => !/prompt\w*\s*[=:]\s*$/i.test(s.before))
    .flatMap((s) => findAll(s.text, s.line, file))
}

function clientFiles(): string[] {
  return [...sourceFiles('client/src'), ...sourceFiles('shared')]
}

function clientFindings(): Finding[] {
  return clientFiles().flatMap((file) => check(fs.readFileSync(path.join(ROOT, file), 'utf8'), 'client', file))
}

function serverFindings(): Finding[] {
  return sourceFiles('server/src').flatMap((file) => check(fs.readFileSync(path.join(ROOT, file), 'utf8'), 'server', file))
}

// Der Adapter für KI-Programme (#1245) siezt den Nutzer; duzen darf er nur das Modell (`INSTRUCTIONS`, `DRAFT`)
function adapterFindings(): Finding[] {
  const sources = sourceFiles('mcp/src').flatMap((file) => check(fs.readFileSync(path.join(ROOT, file), 'utf8'), 'server', file))
  const manifest = 'mcp/manifest.json'
  return [...sources, ...findAll(fs.readFileSync(path.join(ROOT, manifest), 'utf8'), 1, manifest)]
}

function desktopFindings(): Finding[] {
  const file = 'packaging/mietfuchs.desktop'
  return fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n')
    .flatMap((text, index) => /^(Name|GenericName|Comment|Keywords)=/.test(text) ? findAll(text, index + 1, file) : [])
}

const report = (findings: Finding[]): string =>
  findings.map((f) => `${f.file}:${f.line}: „${f.match}“`).join('\n')

test('Anrede: die Oberfläche und das Lexikon siezen', () => {
  const findings = clientFindings()
  assert.equal(findings.length, 0, `Du-Anrede in Nutzertexten (#142, Mietfuchs siezt):\n${report(findings)}`)
})

test('Anrede: Meldungen des Servers siezen, die Prompts an das Modell sind ausgenommen', () => {
  const findings = serverFindings()
  assert.equal(findings.length, 0, `Du-Anrede in Meldungen des Servers (#142, Mietfuchs siezt):\n${report(findings)}`)
})

test('Anrede: der Adapter für KI-Programme siezt', () => {
  const findings = adapterFindings()
  assert.equal(findings.length, 0, report(findings))
})

test('Anrede: der Startmenü-Eintrag siezt', () => {
  const findings = desktopFindings()
  assert.equal(findings.length, 0, report(findings))
})

// Der Wächter selbst: Fängt er, was er fangen soll, und lässt er durch, was er durchlassen muss?
test('Anrede: der Wächter erkennt Du-Formen und übersieht Code, Kommentare und Prompts', () => {
  const sample = [
    '// Kommentar: hier darf du stehen',
    "const dir = path.dirname(file) // dir ist kein Pronomen",
    "const a = 'Deine Daten bleiben gespeichert.'",
    'const b = `Solange er läuft, kannst du ${x} weiterarbeiten.`',
    "const c = 'Fertig. Lege sie unter Stammdaten an.'",
    'const re = /[\'"]/g',
    'const PROMPT = `Du bist ein Assistent. ${schema} Gib JSON zurück.`',
    "const d = 'Wählen Sie Ihre Datei. Laden Sie sie hoch.'",
    'const e = `Wie Sie ${`verschachtelt ${y}`} zurückkommen`',
    "const f = 'Übernommen wird erst, was du geprüft hast.'",
    "const g = 'Prüfe ich später'",
    "const h = 'Prüfe ihn später'",
  ].join('\n')
  const { code } = scan(sample)
  const found = check(sample, 'server')
  assert.deepEqual(found.map((f) => `${f.line}:${f.match}`), ['3:Deine', '4:du', '4:kannst', '5:Lege', '10:du', '10:hast', '12:Prüfe'])
  // Im Code bleibt `dir` als Bezeichner stehen; deshalb zählen nur Textstücke.
  assert.match(code, /const dir/)
  assert.doesNotMatch(code, /Kommentar|Pronomen/)
})

// Ohne diese Probe könnte der Wächter grün sein, weil der Scanner gar keinen Text findet. Gezählt
// werden Stellen, die siezen; liegen sie auf einmal bei null, prüft er nichts mehr.
test('Anrede: der Wächter sieht die Texte, die er prüft', () => {
  const sie = word('Sie|Ihre?[mnrs]?|Ihnen')
  const serverTexts = sourceFiles('server/src').flatMap((file) => scan(fs.readFileSync(path.join(ROOT, file), 'utf8')).strings.map((s) => s.text))
  const clientTexts = sourceFiles('client/src').flatMap((file) =>
    scan(fs.readFileSync(path.join(ROOT, file), 'utf8'), file.endsWith('.tsx')).strings.map((s) => s.text))
  const count = (texts: string[]): number => texts.reduce((n, t) => n + (t.match(sie)?.length ?? 0), 0)
  assert.ok(count(serverTexts) > 50, `nur ${count(serverTexts)} Sie-Stellen in den Zeichenketten des Servers`)
  assert.ok(count(clientTexts) > 30, `nur ${count(clientTexts)} Sie-Stellen in der Oberfläche`)
})

// ---------- Härtung nach der Durchsicht: je Lücke ein Selbsttest ----------

const matches = (source: string, kind: Kind): string[] => check(source, kind).map((f) => f.match)

test('Anrede-Wächter (1): ein Imperativ direkt nach einem JSX-Tag oder nach `}` fällt auf', () => {
  const source = [
    'const a = <p>Lege sie unter Stammdaten an.</p>',
    "const b = <p><b>Kosten</b>{' '}Wähle eine Datei.</p>",
    'const c = <p>{n}  Trage den Stand ein.</p>',
  ].join('\n')
  assert.deepEqual(matches(source, 'client'), ['Lege', 'Wähle', 'Trage'])
})

test('Anrede-Wächter (2): „Bitte prüfe …“ und „Lade … hoch“ fallen auf, „Lade Abrechnungsstand …“ nicht', () => {
  const source = [
    "const a = 'Bitte prüfe den Betrag.'",
    "const b = 'Bitte trag ihn ein.'",
    "const c = 'Fehlt etwas? Bitte gib es an.'",
    "const d = 'Lade den Beleg hoch.'",
    "const e = 'Lade Abrechnungsstand …'",
    "const f = 'Bitte den Betrag prüfen.'",
  ].join('\n')
  assert.deepEqual(matches(source, 'client'), ['prüfe', 'trag', 'gib', 'Lade'])
})

test('Anrede-Wächter (3): `//` im JSX-Fließtext ist kein Kommentar', () => {
  const source = [
    'const a = <p>Wohnung // dein Haus</p>',
    'const b = <p>Mieter//du</p>',
    '// ein echter Kommentar: du',
  ].join('\n')
  assert.deepEqual(matches(source, 'client'), ['dein', 'du'])
})

test('Anrede-Wächter (4): in der Oberfläche zählen nur JSX-Text und Zeichenketten, keine Bezeichner', () => {
  const source = [
    'const dir = props.dir',
    'const a = <div dir="auto" className="row">Text</div>',
    'const b = <Box dir={dir}>Sie sehen es.</Box>',
    'if (a > b) { const du = 1 } else { return <p>{x > 1 ? "ja" : "nein"} dein Haus</p> }',
  ].join('\n')
  assert.deepEqual(matches(source, 'client'), ['dein'])
})

test('Anrede-Wächter (5): ein Prompt als Objekteigenschaft ist ausgenommen', () => {
  const source = [
    'const options = { prompt: `Du bist ein Assistent. ${schema} Gib JSON zurück.` }',
    "const message = { text: 'Du kannst das ändern.' }",
  ].join('\n')
  assert.deepEqual(matches(source, 'server'), ['Du', 'kannst'])
})

test('Anrede-Wächter (7): weitere Imperative in Du-Form', () => {
  const source = ['Nutze die Vorlage.', 'Verwende Ollama.', 'Tippe den Betrag.', 'Schicke ihn ab.', 'Lies den Stand.', 'Sieh nach.', 'Lass das Feld leer.']
    .map((t, i) => `const t${i} = '${t}'`).join('\n')
  assert.deepEqual(matches(source, 'client'), ['Nutze', 'Verwende', 'Tippe', 'Schicke', 'Lies', 'Sieh', 'Lass'])
})

// Schreibweise (#180), am selben Scanner wie die Anrede: In Texten an den Nutzer steht keine
// Ein- und Mehrzahl in Klammern („Wohnung(en)“, „Mietverhältnis(se)“), sondern die passende Form
// (Helfer in shared/wording.ts). Und ein typografisch geöffnetes Anführungszeichen wird auch
// typografisch geschlossen. Das prüft der rohe Quelltext samt Kommentaren, denn ein Zitat in einer
// Vorlage wie `„${name}"` zerfällt im Scanner in zwei Stücke. Ausgenommen sind die drei
// eingefrorenen Dateien des Eingangs (server/src/legacy/README.md): Ihre Prüfsumme hängt am Text.
const PAREN_PLURAL = /\p{L}\((?:en|se|n|e|s)\)/gu
const MIXED_QUOTES = /„[^“"\n]*"/gu
const FROZEN = new Set(['schema.ts', 'write.ts', 'migrate.ts'].map((f) => path.join('server', 'src', 'legacy', f)))

function spellingFindings(): Finding[] {
  const files = [...clientFiles(), ...sourceFiles('server/src')].filter((f) => !FROZEN.has(f))
  return files.flatMap((file) => {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8')
    const lineOf = (offset: number) => 1 + (source.slice(0, offset).match(/\n/g)?.length ?? 0)
    const kind: Kind = file.startsWith('server') ? 'server' : 'client'
    const plurals = scan(source, kind === 'client' && file.endsWith('.tsx')).strings
      .flatMap((s) => [...s.text.matchAll(PAREN_PLURAL)].map((m) => ({ file, line: s.line, match: m[0] })))
    const quotes = [...source.matchAll(MIXED_QUOTES)].map((m) => ({ file, line: lineOf(m.index ?? 0), match: m[0] }))
    return [...plurals, ...quotes]
  })
}

test('Schreibweise: keine Mehrzahl in Klammern, keine gemischten Anführungszeichen (#180)', () => {
  const findings = spellingFindings()
  assert.equal(findings.length, 0, `\n${report(findings)}`)
})

test('Schreibweise-Wächter: erkennt beides', () => {
  const plurals = scan("const a = `${n} Wohnung(en) und ${m} Mietverhältnis(se)`\nconst Person = f(x)(en)").strings
    .flatMap((s) => [...s.text.matchAll(PAREN_PLURAL)].map((m) => m[0]))
  assert.deepEqual(plurals, ['g(en)', 's(se)'])
  assert.deepEqual([...'„A“ und „B" und „C“'.matchAll(MIXED_QUOTES)].map((m) => m[0]), ['„B"'])
})

// Ein- und Mehrzahl nach einer Zahl und Leerzeichen zwischen Sätzen (Abnahme B4). Beides hängt im
// Allgemeinen am Wert zur Laufzeit; zwei Muster im JSX lassen sich aber am Quelltext erkennen:
// - Eine Zahl aus einer Variablen, unmittelbar gefolgt von einem Hauptwort („{n} grüne Vorschläge“):
//   Bei 1 stünde „1 grüne Vorschläge“. Dafür gibt es `countOf` und `plural` aus shared/wording.ts.
//   Hängt die Endung als eigener Ausdruck am Wort („Beleg{n === 1 ? '' : 'e'}“), ist es bedacht.
// - Ein Satzende im JSX, danach eine Zeile nur mit einem Ausdruck und dann der nächste Satz: JSX
//   streicht die Zeilenumbrüche um den Ausdruck, und es steht „520,00 €.Stimmt er“ da.
const COUNT_NOUN = /(?<![\w$])\{([A-Za-z_][\w.]*)\}(?:<\/strong>)?[ \t]+(?:\p{Ll}+[ \t]+)?\p{Lu}\p{Ll}+(?![\p{L}{])/gu
// Ausdrücke, die keine Anzahl sind (eine Adresse)
const NOT_COUNTS = new Set(['status.found'])
const GLUED_SENTENCE = /^(?!\s*(?:\/\/|\*|\/\*|\{\/\*))[^\n]*[^\s{}'"`;,(][.!?:]\n(?:\s*\{(?!' '\})[^\n]*\}\s*\n)+\s*\p{Lu}\p{Ll}/gmu

function wordingFindings(sources: readonly { file: string, source: string }[]): Finding[] {
  return sources.flatMap(({ file, source }) => {
    const lineOf = (offset: number) => 1 + (source.slice(0, offset).match(/\n/g)?.length ?? 0)
    const counts = [...source.matchAll(COUNT_NOUN)].filter((m) => !NOT_COUNTS.has(m[1] ?? ''))
      .map((m) => ({ file, line: lineOf(m.index ?? 0), match: m[0] }))
    const glued = [...source.matchAll(GLUED_SENTENCE)].map((m) => ({ file, line: lineOf(m.index ?? 0), match: m[0].trim().slice(-60) }))
    return [...counts, ...glued]
  })
}

test('Schreibweise (Abnahme B4): keine feste Mehrzahl nach einer Zahl, kein verklebter Satz im JSX', () => {
  const sources = clientFiles().filter((f) => f.endsWith('.tsx')).map((file) => ({ file, source: fs.readFileSync(path.join(ROOT, file), 'utf8') }))
  const findings = wordingFindings(sources)
  assert.equal(findings.length, 0, `\n${report(findings)}`)
})

test('Schreibweise-Wächter (B4): erkennt beide Muster und lässt Bedachtes durch', () => {
  const source = [
    '<strong>{greenReady}</strong> grüne Vorschläge bereit.',
    '{count} Positionen',
    '{plan.documents.length} Beleg{plan.documents.length === 1 ? \'\' : \'e\'}',
    '{countOf(n, \'Position\', \'Positionen\')}',
    'Betrag: <strong>{x}</strong>.',
    '  {closed && <div>…</div>}',
    '  Stimmt er?',
    'Erster Satz.',
    "  {' '}",
    '  Zweiter Satz.',
  ].join('\n')
  assert.deepEqual(wordingFindings([{ file: 'x.tsx', source }]).map((f) => f.line), [1, 2, 5])
})
