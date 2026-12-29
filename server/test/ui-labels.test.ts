// Meldungen des Servers, die eine Beschriftung der Oberfläche zitieren (Befund M6 aus #341, Durchsicht).
//
// Der Knopf „Selbst abrechnen“ hieß nach M6 „Eigene Heizkostenabrechnung einrichten“, drei Meldungen des
// Servers verwiesen aber weiter auf den alten Namen. Wie guides.test.ts es für die Anleitungen tut, sucht
// dieser Wächter jedes Zitat in „…“, das wie eine Bedienangabe eingeleitet ist („mit „…““, „unter „…““,
// „Knopf „…““ usw.), in server/src und shared/ (ohne Kommentare und Tests) und verlangt es wörtlich im
// Quelltext von client/src.
//
// **Seine Grenze** ist die von guides.test.ts: Er findet den Wortlaut im Quelltext, nicht in der gerenderten
// Seite; Zitate mit eingesetzten Werten (`${…}`) und über mehrere Zeilen prüft er nicht. Zitate, die keine
// Beschriftung von Mietfuchs sind, stehen unten mit Grund.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const sources = (dir: string): [string, string][] => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String)
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => [`${dir}/${f.split(path.sep).join('/')}`, fs.readFileSync(path.join(ROOT, dir, f), 'utf8')])

// Kein Zitat einer Beschriftung von Mietfuchs.
const NOT_UI: Record<string, string> = {
  'server/src/requestGuard.ts: „environment“': 'Abschnitt der compose-Datei',
  'server/src/ai/presets.ts: „Privacy“': 'Abschnitt auf der Seite des Anbieters',
  'shared/guides.ts: „abzüglich CO₂-Kosten Vermieter“': 'Zeile einer Messdienstabrechnung',
  'shared/guides.ts: „§ 5 Absatz 2“': 'Wortlaut des Gesetzes',
  // #893: Wert der Auswahl „Stand“, steht als DAMAGE_STATUS_LABELS in shared/damages.ts, nicht im Quelltext von client/src
  'shared/glossary.ts: „abgelehnt oder zurückgezogen“': 'Stand aus shared/damages.ts',
  'shared/guides.ts: „abgelehnt oder zurückgezogen“': 'Stand aus shared/damages.ts',
  // #698: Wert der Auswahl „Art der Arbeitskosten“ (LABOR_35A_LABELS)
  'shared/glossary.ts: „Sozialversicherungspflichtige Beschäftigung“': 'Art aus shared/labor35a.ts',
}

const LEAD = /(Knopf|Schaltfläche|mit|unter|über|auf|Sie|Heizung|Karte|Seite|wählen|Feld) „([^“]+)“/g

function unquotedLabels(): string[] {
  const ui = sources('client/src').map(([, s]) => s).join('\n').replaceAll('&amp;', '&')
  const missing: string[] = []
  for (const [file, text] of [...sources('server/src'), ...sources('shared')]) {
    const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    for (const m of code.matchAll(LEAD)) {
      const quoted = m[2] ?? ''
      if (/\$\{|'|\n|&/.test(quoted)) continue
      const key = `${file}: „${quoted}“`
      if (!ui.includes(quoted) && !Object.hasOwn(NOT_UI, key)) missing.push(key)
    }
  }
  return missing
}

test('Meldungen des Servers: jede zitierte Beschriftung steht so in der Oberfläche (#341, M6)', () => {
  assert.deepEqual(unquotedLabels(), [])
})

test('Die Ausnahmen sind noch nötig', () => {
  // Eine Ausnahme, deren Zitat es nicht mehr gibt, ginge sonst unbemerkt mit.
  const all = [...sources('server/src'), ...sources('shared')]
  for (const key of Object.keys(NOT_UI)) {
    const [file, quote] = key.split(': ')
    assert.ok(all.some(([f, s]) => f === file && s.includes(quote ?? '')), `Ausnahme ohne Zitat: ${key}`)
  }
})

// Die Prüfung oben verlangt das Zitat nur als Teil des Quelltexts; ein umbenannter Knopf, dessen altes Wort noch anderswo
// steht („Übernehmen“ bei den KI-Modellen), fiele ihr durch. Deshalb dürfen die Beschriftungen, die #346 Schritt 7
// abgelöst hat, in keiner Meldung und keiner Anleitung mehr zitiert werden (Durchsicht K4). Eine ganze Beschriftung statt
// eines Teilstrings zu verlangen ist nicht robust: Viele Zitate nennen den Anfang einer Option („Mieter heizt selbst“).
const RETIRED = [
  'Akte (Dokumente)', // #1168: „Akte öffnen“
  'Übernehmen', 'Hinzufügen', 'Umstellen', 'Tausch speichern', '+ Wohnung hinzufügen', '+ Mietverhältnis hinzufügen', '+ Zähler hinzufügen',
  '+ Kostenposition manuell erfassen', '+ Zahlung erfassen', '+ weitere Heizanlage',
  'Ablesung speichern', 'Lieferung speichern', 'Lieferung eintragen', 'Mieterwechsel durchführen', 'Zeitraum wechseln',
  // #991, Durchsicht der Einheitlichkeit: ein Verb je Datensatz, „anlegen“
  'Zahlung erfassen', 'Arbeit eintragen', 'Rechnung erfassen', 'Erstattung erfassen', 'Als versendet vermerken', 'Als versendet speichern',
  // vierte Durchsicht: dieselbe Aktion heißt überall gleich
  'Rechnung → Kosten', 'Zuordnung entfernen',
  // fünfte Durchsicht: Knöpfe von vor #991, die Texte noch zitierten
  'Ändern', 'Heizanlage ändern', 'Heizung ändern', 'Entfernen …',
  // dreizehnte Durchsicht: Namen ohne Knopf oder Abschnitt dahinter; die Knöpfe heißen „… ändern“ bzw. „… einschalten“
  'Zeitraum der Heizung', 'Getrennte Heizkostenabrechnung',
  // sechzehnte Durchsicht: ein Backup wird überall „eingespielt“
  'Backup wiederherstellen …', '⬆ Backup wiederherstellen …',
  // #1169: die Marke einer offenen Übergabe der Kaution, neben „an den Erwerber übergeben“ nicht zu unterscheiden
  'dem Erwerber übergeben',
]
test('Meldungen und Anleitungen zitieren keine abgelöste Beschriftung (#346 Schritt 7)', () => {
  const found: string[] = []
  for (const [file, text] of [...sources('server/src'), ...sources('shared')]) {
    const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    for (const label of RETIRED) if (code.includes(`„${label}“`)) found.push(`${file}: „${label}“`)
  }
  assert.deepEqual(found, [])
})

// #765, Punkt 6: „Mieterwechsel“, „Kaution führen“ und „Mieterhöhung“ stehen nicht mehr als Knopf in der Zeile des
// Mietverhältnisses, sondern im Menü „Mehr“. Wer sie als Weg nennt (Meldung, Hinweis, Anleitung, Lexikon, Doku), nennt
// „Mehr“ davor; ein Fenster gleichen Namens („Fenster „Mieterhöhung““, „hinter „Kaution führen““) ist kein Weg.
const MENU_ENTRIES = ['Mieterwechsel', 'Kaution führen', 'Mieterhöhung']
const MENU_HOME = new Set(['client/src/tenancyActions.ts', 'client/src/components/ActionMenu.tsx', 'client/src/pages/Muster.tsx'])
export function menuWithoutWay(files: [string, string][]): string[] {
  const found: string[] = []
  for (const [file, text] of files) {
    if (MENU_HOME.has(file)) continue
    const code = file.endsWith('.md') ? text : text.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    for (const entry of MENU_ENTRIES) {
      for (const m of code.matchAll(new RegExp(`„${entry}“`, 'g'))) {
        const before = code.slice(Math.max(0, (m.index ?? 0) - 60), m.index).replace(/\s+/g, ' ')
        if (/„Mehr“/.test(before) || /(?:[Ff]enster|hinter|Titel)\s*$/.test(before)) continue
        found.push(`${file}: …${before.slice(-40)}„${entry}“`)
      }
    }
  }
  return found
}
test('#765: „Mieterwechsel“, „Kaution führen“ und „Mieterhöhung“ werden nur mit „Mehr“ als Weg genannt', () => {
  assert.equal(menuWithoutWay([['x.ts', "'unter Stammdaten bei „Kaution führen“'"]]).length, 1)
  assert.equal(menuWithoutWay([['x.ts', "'unter „Mehr“ bei „Kaution führen“'"], ['y.ts', "'im Fenster „Mieterhöhung“'"]]).length, 0)
  const md = ['docs', ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)].slice(1)
    .map((f): [string, string] => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')])
  const top = ['README.md', 'MIGRATION.md'].map((f): [string, string] => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')])
  assert.deepEqual(menuWithoutWay([...sources('server/src'), ...sources('shared'), ...sources('client/src'), ...md, ...top]), [])
})

// Sechste Durchsicht der Einheitlichkeit (#991): Ein Text, der ein Fenster nennt, nennt es mit seinem Titel. Diese Namen
// tragen die Fenster nicht (mehr): Die Heizanlage öffnet „✎ Bearbeiten“ („Heizanlage bearbeiten“), die Kaution heißt
// „Kaution führen: …“, das Anschreiben „Anschreiben bearbeiten: …“.
const RETIRED_WINDOWS = ['Heizung ändern', 'Kaution', 'Anschreiben']
test('Texte nennen kein Fenster mit einem Titel, den es nicht gibt (#991)', () => {
  const found: string[] = []
  for (const [file, text] of [...sources('server/src'), ...sources('shared')]) {
    const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    for (const label of RETIRED_WINDOWS) if (code.includes(`Fenster „${label}“`)) found.push(`${file}: Fenster „${label}“`)
  }
  assert.deepEqual(found, [])
})

// Zwölfte Durchsicht (#991): Knopf und Mitteilung sagen „Als versendet markieren“/„markiert“; kein Text spricht mehr vom
// Speichern als versendet, auch nicht ohne Anführungszeichen.
test('Kein Text sagt „als versendet speichern“ (#991)', () => {
  const found: string[] = []
  for (const [file, text] of [...sources('server/src'), ...sources('shared'), ...sources('client/src')]) {
    if (/\.test\.tsx?$/.test(file)) continue
    // Die Tabelle der umbenannten Sätze nennt den alten Wortlaut absichtlich
    const code = text.replace(/RENAMED_SENTENCES[^=]*=\s*\{[\s\S]*?\n\}/, '').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
    if (/als versendet (?:speicher|gespeichert)|versendet gespeichert/i.test(code)) found.push(file)
  }
  assert.deepEqual(found, [])
})

// Siebzehnte Durchsicht (#991): Ein Backup wird „eingespielt“ (Knopf, Rückfrage, Mitteilung, Verlauf, erster Start).
// „Wiederherstellen“ bleibt dem archivierten Objekt und den Vorlagen bzw. Vorgaben; im Code-Kommentar darf es stehen.
test('Ein Backup wird in jedem sichtbaren Text eingespielt, nicht wiederhergestellt (#991)', () => {
  const found: string[] = []
  for (const [file, text] of [...sources('server/src'), ...sources('shared'), ...sources('client/src')]) {
    if (/\.test\.tsx?$|\/testing\/|\.md$/.test(file)) continue
    text.split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) return
      if (!/wiederherstell|wiederhergestellt/i.test(line)) return
      if (/Objekt|archiv|Vorlage|Vorgabe|Template|template/i.test(line)) return
      // Knopf am archivierten Objekt; eine Zeile des Verlaufs (Rücksprung), kein Backup
      if (file === 'client/src/components/PropertyCard.tsx' && line.includes("confirmLabel: 'Wiederherstellen'")) return
      if (file === 'server/src/db/revert.ts' && line.includes('nicht vollständig gespeichert')) return
      found.push(`${file}:${i + 1}`)
    })
  }
  assert.deepEqual(found, [])
})

// Achtzehnte Durchsicht (#991): Doku für Nutzer und Programmfenster sprechen wie die Oberfläche. Ein Backup wird
// eingespielt; ein gekoppeltes Programmfenster wird gelöscht („Löschen …“), nicht entfernt.
const userDocs = (): [string, string][] => ['README.md', 'MIGRATION.md', ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)]
  .map((f): [string, string] => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')])
test('Doku für Nutzer: ein Backup wird eingespielt, ein Programmfenster gelöscht (#991)', () => {
  const found: string[] = []
  const files = [...userDocs(), ...sources('desktop/src'), ...sources('server/src'), ...sources('shared')]
  for (const [file, text] of files) {
    if (/\.test\.|CLAUDE\.md$/.test(file)) continue
    // Absätze, nicht Zeilen: Die Doku bricht Sätze um
    const paragraphs = file.endsWith('.md') ? text.split(/\n\s*\n/) : text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    paragraphs.forEach((para) => {
      const p = para.replace(/\s+/g, ' ')
      for (const sentence of p.split(/(?<=[.!?])\s/)) {
        if (/wiederherstell|wiederhergestellt|Wiederherstellung/i.test(sentence) && /Backup|ZIP|Archiv\b|\*\*Archiv\*\*/.test(sentence) && !/archiviert|Objekt|Vorlage|Vorgabe|Rücksprung/.test(sentence)) found.push(`${file}: ${sentence.slice(0, 80)}`)
        if (/entfern/i.test(sentence) && /Programmfenster|gekoppelte|Notebook|Fenster dort/.test(sentence)) found.push(`${file}: ${sentence.slice(0, 80)}`)
      }
    })
  }
  assert.deepEqual(found, [])
})

// Neunzehnte Durchsicht (#991): Seit die Einstellungen Reiter haben, nennt ein Pfad erst den Reiter
// („Einstellungen → Zugang & Geräte → Anmeldung“). Gilt für Oberfläche, Server, Programmfenster und Doku für Nutzer.
test('Pfade in die Einstellungen nennen zuerst einen Reiter (#991)', async () => {
  const { PAGE_VIEWS } = await import('../../client/src/nav.ts')
  const tabs: string[] = Object.values(PAGE_VIEWS.einstellungen)
  const found: string[] = []
  const files = [...userDocs(), ...sources('desktop/src'), ...sources('server/src'), ...sources('shared'), ...sources('client/src')]
  for (const [file, raw] of files) {
    if (/\.test\.|\/testing\/|CLAUDE\.md$/.test(file)) continue
    const text = raw.replace(/&amp;/g, '&').replace(/\*|_/g, '').replace(/\s+/g, ' ')
    for (const m of text.matchAll(/Einstellungen\s*→\s*(?:Reiter\s*„)?([^→„“]+?)(?=\s*(?:→|“|$)|[,.;:)]|\s(?:fest|ein|legst|änderst|geht|mit|dort|ab)\b)/g)) {
      const next = (m[1] ?? '').trim()
      // Einstellungen des Betriebssystems (Windows, macOS, Browser) sind keine von Mietfuchs
      if (/^(?:Apps|Allgemein|Sicherheit|Datenschutz & Sicherheit|Netzwerk und Internet|System)\b/.test(next)) continue
      if (!tabs.includes(next)) found.push(`${file}: Einstellungen → ${next}`)
    }
    // Die Kommaform („unter Einstellungen, Anmeldung“) ist derselbe Pfad ohne Reiter
    for (const m of text.matchAll(/Einstellungen, (Anmeldung|Beim Start|Mietfuchs im Heimnetz|Programmfenster koppeln)\b/g)) found.push(`${file}: Einstellungen, ${m[1]}`)
  }
  assert.deepEqual(found, [])
})

// Zwanzigste Durchsicht (#991): Knöpfe aus dem Seitenkopf eines Reiters werden nicht in eine Karte verortet, und was
// unter „Mehr“ steht, wird mit „Mehr“ genannt.
test('Anleitung und Doku verorten Knöpfe dort, wo sie stehen (#991)', () => {
  const wrong = [
    /in der Karte „Mietverhältnisse“ auf „Mietverhältnisse einlesen“/,
    /Karte „Wohnungen“, „Müllmeldung …“/,
    /„Mehr“, „Ergebnis je Mieter ansehen“/,
    /Seite Abrechnung, „Als (JSON|CSV) exportieren“/,
    // Einundzwanzigste Durchsicht
    /unter „Mehr“ mit „Ergebnis je Mieter ansehen“/,
    /Knopf über der Liste/,
    /unter der Tabelle der Wohnungen/,
    /Unter den Wohnungen zeigt/,
    // #1128, Schritt 3: „Kosten je Wohnung“, „Belegung“ und „Müllmeldung“ sind Berichte der Seite „Berichte“
    /Reiter „Kosten je Wohnung“/,
    /„Müllmeldung …“/,
  ]
  const found: string[] = []
  const ui = sources('client/src').filter(([f]) => !/\.test\.|\/testing\//.test(f))
  for (const [file, raw] of [...userDocs(), ...sources('shared'), ...ui]) {
    const text = raw.replace(/\s+/g, ' ')
    for (const re of wrong) if (re.test(text)) found.push(`${file}: ${re.source}`)
  }
  assert.deepEqual(found, [])
})

// Rückmeldung zu #991 („löschen ins Bearbeiten-Fenster, einheitlich überall“): Gelöscht wird im Fenster „… bearbeiten“,
// links im Fuß (Drawer `remove`), nie über einen Eintrag im Menü „Mehr“ und nie über einen eigenen Knopf im Körper eines
// Fensters. Ausnahmen sind Zeilen ohne eigenes Fenster (gekoppelte Geräte, gemerkte Zahler, Kautionsbuchungen, Stichtag,
// Belege im Eingang, „Kann weg“, die Leiste der Auswahl) und Einträge in einer Liste im Fenster („Entwurf löschen …“).
export function deleteOutsideWindow(files: [string, string][]): string[] {
  const found: string[] = []
  for (const [file, text] of files) {
    if (/\.test\./.test(file)) continue
    for (const m of text.matchAll(/\bid:\s*'[^']*'(?:\s+as const)?,\s*label:\s*[`'][^`']*löschen …[`']/g)) found.push(`${file}: Menüeintrag ${m[0]}`)
    if (/Drawer\.tsx$/.test(file) && !/components\/Drawer\.tsx$/.test(file)) {
      for (const m of text.matchAll(/>\s*(Arbeit|Schaden|Termin|Gerät|Ordner|Objekt|Wohnung|Mietverhältnis|Zähler|Ablesung|Dokument) löschen …</g)) found.push(`${file}: Knopf ${m[0]}`)
    }
  }
  return found
}
test('Gelöscht wird im Fenster „Bearbeiten“, nicht über ein Menü (#991)', () => {
  assert.equal(deleteOutsideWindow([['x.tsx', "{ id: 'delete', label: 'Wohnung löschen …', reason: null }"]]).length, 1)
  assert.equal(deleteOutsideWindow([['components/WorkDrawer.tsx', '<button>Arbeit löschen …</button>']]).length, 1)
  assert.equal(deleteOutsideWindow([['x.tsx', "confirm({ title: 'Ordner löschen?', confirmLabel: 'Löschen' })"]]).length, 0)
  assert.deepEqual(deleteOutsideWindow([...sources('client/src'), ...sources('shared')]), [])
})
