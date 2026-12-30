// Kompatibilitätszusage (#447): ein Bestand, den eine veröffentlichte Version geschrieben hat, im Server von heute.
//
// Unter fixtures/releases/<Version>/ liegt je Version, was scripts/altbestand-fixture.mjs einmal erzeugt hat:
//   backup.zip     das Backup, wie die Version es über /api/backup schreibt (Datenbank auf ihrem Stand, Belege)
//   expected.json  Abrechnung, Verbrauch, Mietkonto und Steuer je Objekt, wie die Version sie selbst ausgerechnet hat
//
// Ein Ordner `<Version>+<Bestand>` (ab 0.19.0 `0.19.0+heizung`, #759) hält einen zweiten Bestand derselben Version fest
// (`--stock` des Skripts); `expected.json` nennt ihn in `stock` und trägt unter `requests` die Antworten weiterer
// Abrufe (Folgejahr, Heizkostenabrechnung, Verlauf), die hier ebenso verglichen werden.
//
// Der Test spielt das Backup über die echte Wiederherstellung ein (die Kette der Migrationen läuft dabei über den
// Bestand) und vergleicht, was der Server von heute dazu ausrechnet: **Jeder Wert, den die alte Version nannte, steht
// heute genauso da.** Neue Felder dürfen dazukommen, deshalb der Vergleich „alt in neu“ statt wortgleich. Was sich
// seit der Version bewusst geändert hat, steht je Version in `KNOWN` mit Grund; alles andere ist ein Befund.
//
// **Eine Fixture wird nie erneuert**, auch nicht, wenn dieser Test rot wird: Sie ist der Bestand, den es draußen
// gibt. Rot heißt, dass der Server von heute einen alten Bestand anders liest oder rechnet. Entweder ist das ein
// Fehler, oder die Änderung ist gewollt, im CHANGELOG genannt, und bekommt hier einen Eintrag in `KNOWN`. Zu einer
// neuen Version kommt ein neuer Ordner daneben (Aufruf im Kopf des Skripts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadMigrations } from '../src/db/client.ts'
import { readClosedSettlements } from '../src/db/read.ts'
import { releaseStepsOf } from '../src/db/releaseSteps.ts'
import { besideServer, inDatabase, jsonOf, removeDataDir, restore, startServerIn } from '../testing/api.ts'

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'releases')

type Expected = {
  version: string
  year: number
  today: string
  // Dazu je Objekt `property`, `units`, `tenancies` und oben `settings` für den Nachdruck (client/src/pages/Abrechnung.nachdruck.test.tsx).
  properties: { id: string, name: string, settlement: unknown, consumption: unknown, rentLedger: unknown, taxReport: unknown }[]
  // Nur bei einem zweiten Bestand (#759): sein Name und je Abruf (Pfad samt Suche) die Antwort der Version
  stock?: string
  requests?: Record<string, unknown>
}
// Die Version eines Fixture-Ordners: vor dem „+“ eines zweiten Bestands.
const versionOf = (folder: string): string => folder.split('+')[0] ?? folder
const ROUTES = [['settlement', 'settlement'], ['consumption', 'consumption'], ['rentLedger', 'rentledger'], ['taxReport', 'taxreport']] as const

// Eine Abweichung: die Zeile fürs Protokoll, ob die Abrechnung offen ist, und die ganzen Werte, wo es ein Blatt ist.
type Finding = { line: string, open: boolean, value?: { old: unknown, now: unknown } }
type Known = { path: RegExp, why: string, openOnly?: true, holds?: (line: string, value?: Finding['value']) => boolean }
const coveredBy = (k: Known, f: Finding): boolean => k.path.test(f.line) && (!k.openOnly || f.open) && (k.holds?.(f.line, f.value) ?? true)

// #1081: Das Anschreiben einer offenen Abrechnung sagt „Betriebskosten“ statt „Nebenkosten“. Der Eintrag trägt nur, wenn
// der ganze Wert von heute (nicht die gekürzte Zeile) genau der damalige mit diesen drei Ersetzungen ist, und nur an einer
// offenen Abrechnung: Ein abgeschlossenes Anschreiben ist eingefroren und ändert sich nie, auch nicht in der Antwort der Route.
const TO_BETRIEBSKOSTEN: [RegExp, string][] = [[/Nebenkostenabrechnung/g, 'Betriebskostenabrechnung'], [/Nebenkostenvorauszahlung/g, 'Betriebskostenvorauszahlung'], [/übrigen Nebenkosten/g, 'übrigen Betriebskosten']]
function renamedToBetriebskosten(old: unknown, now: unknown): boolean {
  if (typeof old !== 'string' || typeof now !== 'string' || !/Nebenkosten/.test(old)) return false
  return TO_BETRIEBSKOSTEN.reduce((text, [from, to]) => text.replace(from, to), old) === now
}
const BETRIEBSKOSTEN: Known = {
  path: /\.letters\.[^.]+\.(texts|values)\.\w+: "/, openOnly: true, holds: (_line, value) => value !== undefined && renamedToBetriebskosten(value.old, value.now),
  why: '#1081: das Anschreiben einer offenen Abrechnung sagt „Betriebskostenabrechnung“, „Betriebskostenvorauszahlung“ und „übrigen Betriebskosten“',
}

// #1097: Der Rechenweg der Steuer sagt „laut Betriebskostenabrechnung“ bzw. „Die Betriebskostenabrechnung verteilt …“. Er
// entsteht bei jedem Abruf, auch zu einer abgeschlossenen Abrechnung (er friert nicht ein). Der Eintrag trägt nur, wenn der
// ganze Wert von heute genau der damalige mit dieser Ersetzung ist.
const TAX_STEP_1097: [RegExp, string][] = [[/laut Nebenkostenabrechnung/g, 'laut Betriebskostenabrechnung'], [/Die Nebenkostenabrechnung (verteilt|hat diese Position)/g, 'Die Betriebskostenabrechnung $1']]
const TAX_STEP_BETRIEBSKOSTEN: Known = {
  path: /taxreport[^.]*\.expenses\.items\[costItemId=[^\]]+\]\.steps\[\d+\]\.value: "/,
  holds: (_line, value) => typeof value?.old === 'string' && /Nebenkosten/.test(value.old) &&
    TAX_STEP_1097.reduce((text, [from, to]) => text.replace(from, to), value.old) === value.now,
  why: '#1097: der Rechenweg der Steuer sagt „Betriebskostenabrechnung“',
}

// #1460: Anteile an den CO₂-Kosten je Mieter so gerundet, dass sie mit dem Anteil des Vermieters die Kosten ergeben; je Mieter genau ein Cent.
const CO2_SUM: Known = {
  path: /^\/api\/settlement\/2025\?property=[^.]+\.heating\[0\]\.co2\.tenants\[tenancyId=[^\]]+\]\.tenantCents: /,
  holds: (line) => { const m = /: (\d+) wurde (\d+)$/.exec(line); return m !== null && Math.abs(Number(m[1]) - Number(m[2])) === 1 },
  why: '#1460: im CO₂-Ausweis der zentralen Heizung ergeben die Anteile von Vermieter und Mietern jetzt zusammen die Kosten; nur Anzeige, gebucht ist der Anteil des Vermieters, und der bleibt',
}

// Die Fundstelle der Gradtagszahlen sagt, dass die Verordnung keine Tabelle nennt. Nur dieser eine Wortlaut, keine Zahl.
const DEGREE_DAYS_NORM: Known = {
  path: /^\/api\/settlement\/2025\?property=[^.]+\.legalBasis\.values\[id=hkv\.degree-days\]\.norm: "/, openOnly: true,
  holds: (_line, value) => value?.old === '§ 9b Abs. 2 HeizkostenV (anerkannte Regeln der Technik)' && value.now === '§ 9b Abs. 2 HeizkostenV (verlangt Gradtagszahlen, nennt keine Tabelle); Werte aus der Praxis',
  why: 'die Rechtsgrundlage einer offenen Abrechnung nennt die Gradtagszahlen als Werte aus der Praxis; keine Zahl ändert sich',
}

// Was sich seit einer Version bewusst geändert hat: Pfade (als regulärer Ausdruck über `Objekt/Route/Pfad`) mit Grund.
// Ein Eintrag nimmt den Pfad aus dem Vergleich; er gehört zu einer im CHANGELOG genannten Änderung.
// `holds` prüft eine Zeile, die `path` trifft, zusätzlich in der Sache (etwa: ist der neue Wert die Rundung des alten), auf
// Wunsch an den ganzen Werten (`value`). `openOnly`: nur an einer offenen Abrechnung, wie MOVING_WHILE_OPEN.
const KNOWN: Record<string, Known[]> = {
  '0.13.1': [
    BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN,
    { path: /\/settlement\.legalBasis\.rules\[code=heating-consumption\]\.norm: /, why: 'die Norm der Regel zum Verbrauchsanteil nennt zusätzlich § 10 HeizkostenV (Hinweis „ganz nach Zählern“, rechtsgeschäftliche Bestimmung); nur die Fundstelle einer offenen Abrechnung, keine Zahl ändert sich' },
  ],
  '0.18.1': [
    BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN,
    { path: /\/settlement\.legalBasis\.rules\[code=heating-consumption\]\.norm: /, why: 'die Norm der Regel zum Verbrauchsanteil nennt zusätzlich § 10 HeizkostenV (Hinweis „ganz nach Zählern“, rechtsgeschäftliche Bestimmung); nur die Fundstelle einer offenen Abrechnung, keine Zahl ändert sich' },
  ],
  '0.19.0+heizung': [
    BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM,
    { path: /^\/api\/settlement\/2025\?property=objekt-1\.statements\[tenancyId=[^\]]+\]\.rows\[costItemId=[^\]]+\]\.basisText: "nach Heizkostenverordnung, /, holds: (line) => basisRounded(line), why: '#791: die Verteilbasis nach Heizkostenverordnung mit höchstens zwei statt sechs Nachkommastellen; nur Anzeige einer offenen Abrechnung, der genaue Anteil steht im Rechenweg, kein Betrag ändert sich' },
  ],
  '0.21.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.22.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.21.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.22.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.23.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.24.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.25.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.23.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.24.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.25.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.26.0': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN],
  '0.26.0+heizung': [BETRIEBSKOSTEN, TAX_STEP_BETRIEBSKOSTEN, CO2_SUM, DEGREE_DAYS_NORM],
  '0.27.0': [],
  '0.27.0+heizung': [CO2_SUM, DEGREE_DAYS_NORM],
  '0.28.0': [],
  '0.28.0+heizung': [CO2_SUM, DEGREE_DAYS_NORM],
  '0.29.0': [],
  '0.29.0+heizung': [CO2_SUM, DEGREE_DAYS_NORM],
}
// Was mit jeder Version wandern darf, ohne dass sich am Bestand etwas ändert. **Nur an einer offenen Abrechnung**: Eine
// abgeschlossene ist eingefroren, an ihr wandert nichts.
const MOVING_WHILE_OPEN: { path: RegExp, why: string }[] = [
  { path: /\/settlement\.legalBasis\.asOf: /, why: 'der Stand des Rechtsregisters einer offenen Abrechnung; er wandert mit jeder Durchsicht der Rechtslage (#110)' },
  { path: /^\/api\/settlement\/[^ ]*\.legalBasis\.asOf: /, why: 'dasselbe an einem weiteren Abruf eines zweiten Bestands (#759)' },
]

// #791: „… {Ziel} {alt} %“ wurde „… {Ziel} {neu} %“ mit demselben Ziel, und `neu` ist `alt` auf zwei Stellen gerundet
// (Schreibweise wie `fmtNum` in calc.ts), ein Anteil über 0 und unter 0,005 % heute „unter 0,01“. Gerundet wird hier der
// damals auf sechs Stellen gerundete Wert; eine Doppelrundung genau an der Grenze bliebe ein Befund.
function basisRounded(line: string): boolean {
  const m = /basisText: "nach Heizkostenverordnung, ([^"]+?) (\d+(?:,\d+)?) %" wurde "nach Heizkostenverordnung, ([^"]+?) ((?:unter )?\d+(?:,\d+)?) %"$/.exec(line)
  if (!m) return false
  const [, oldTarget, oldShare, nowTarget, nowShare] = m
  if (oldTarget !== nowTarget || oldShare === undefined) return false
  const old = Number(oldShare.replace(',', '.'))
  const expected = old > 0 && old < 0.005 ? 'unter 0,01' : new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(old)
  return nowShare === expected
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

// Woran sich die Einträge einer Liste wiedererkennen lassen, in dieser Reihenfolge. `code` heißt: eine Liste von
// Hinweisen der Berechnung.
const LIST_KEYS = ['code', 'costItemId', 'tenancyId', 'id'] as const
const keyOfList = (old: unknown[]): typeof LIST_KEYS[number] | null =>
  LIST_KEYS.find((k) => old.length > 0 && old.every((v) => isRecord(v) && typeof v[k] === 'string')) ?? null
// Hinweise als bloße Sätze (`warnings`) gelten wie die mit `code`.
const isNoticeList = (at: string, key: string | null): boolean => key === 'code' || /\.warnings$/.test(at)

type Findings = { lines: string[], added: string[], values: Map<string, { old: unknown, now: unknown }> }
const none = (): Findings => ({ lines: [], added: [], values: new Map() })

// Jede Stelle, an der `now` nicht enthält, was `old` nannte („alt in neu“).
//
// **Listen werden nach ihrem Schlüssel zugeordnet, nicht nach der Stelle**: Hinweise nach `code`, Zeilen nach
// `costItemId`, `tenancyId` oder `id`; nur Listen ohne solchen Schlüssel nach der Stelle. Jeder damalige Eintrag muss
// wieder da sein und wird Feld für Feld verglichen. **Kommt heute ein Hinweis dazu** (eine neue Prüfung der Berechnung
// an einem alten Bestand), ist das erlaubt und steht nur im Protokoll (`added`); so macht ein neuer Hinweis den Test
// nicht rot und nimmt keinen Geldvergleich aus dem Spiel. Ein zusätzlicher Eintrag in jeder anderen Liste (eine Zeile
// der Abrechnung, des Mietkontos, der Steuer) ist ein Fehler, ebenso eine andere Reihenfolge der damaligen Zeilen.
function missing(old: unknown, now: unknown, at: string, out: Findings): Findings {
  if (Array.isArray(old)) {
    if (!Array.isArray(now)) {
      out.lines.push(`${at}: Liste mit ${old.length} Einträgen, heute ${JSON.stringify(now)?.slice(0, 80)}`)
      return out
    }
    const key = keyOfList(old)
    const notices = isNoticeList(at, key)
    const used = new Set<number>()
    let last = -1
    old.forEach((v, i) => {
      const label = key && isRecord(v) ? `${at}[${key}=${String(v[key])}]` : `${at}[${i}]`
      let found = -1
      if (key && isRecord(v)) {
        // Mehrere Einträge mit demselben Schlüssel (derselbe Hinweis für zwei Mieter): zuerst der, an dem nichts fehlt.
        const candidates = now.flatMap((n, k) => (!used.has(k) && isRecord(n) && n[key] === v[key] ? [k] : []))
        found = candidates.find((k) => missing(v, now[k], label, none()).lines.length === 0) ?? candidates[0] ?? -1
      } else if (notices) {
        found = now.findIndex((n, k) => !used.has(k) && n === v)
      } else if (i < now.length) {
        found = i
      }
      if (found < 0) {
        out.lines.push(`${label}: fehlt heute (${JSON.stringify(v)?.slice(0, 120)})`)
        return
      }
      used.add(found)
      if (!notices && found < last) out.lines.push(`${label}: steht heute an anderer Stelle der Liste`)
      last = Math.max(last, found)
      missing(v, now[found], label, out)
    })
    const extra = now.flatMap((n, k) => (used.has(k) ? [] : [`${at}: heute zusätzlich ${JSON.stringify(n)?.slice(0, 160)}`]))
    if (notices) out.added.push(...extra)
    else out.lines.push(...extra)
  } else if (isRecord(old)) {
    if (!isRecord(now)) out.lines.push(`${at}: Objekt, heute ${JSON.stringify(now)?.slice(0, 80)}`)
    else for (const [k, v] of Object.entries(old)) missing(v, now[k], `${at}.${k}`, out)
  } else if (old !== now) {
    const line = `${at}: ${JSON.stringify(old)?.slice(0, 120)} wurde ${JSON.stringify(now)?.slice(0, 120)}`
    out.lines.push(line)
    out.values.set(line, { old, now })
  }
  return out
}

test('der Vergleich „alt in neu“: Hinweise dürfen dazukommen, Geldzeilen nicht, und daneben wird weiter verglichen', () => {
  const c1 = { costItemId: 'c1', shareCents: 100 }
  const c2 = { costItemId: 'c2', shareCents: 200 }
  const old = { notices: [{ code: 'a', text: 'A' }, { code: 'b', text: 'B' }], warnings: ['ein Satz'], rows: [c1, c2], months: [1, 2] }
  const withHint = [{ code: 'neu', text: 'N' }, ...old.notices]
  // Ein neuer Hinweis vorn: erlaubt, und die Zeilen daneben werden weiter verglichen.
  const hint = missing(old, { ...old, notices: withHint, warnings: ['neu', 'ein Satz'] }, 'x', none())
  assert.deepEqual(hint.lines, [])
  assert.equal(hint.added.length, 2)
  // Ein Cent neben einem neuen Hinweis fällt weiter auf.
  const cent = missing(old, { ...old, notices: withHint, rows: [c1, { ...c2, shareCents: 201 }] }, 'x', none())
  assert.deepEqual(cent.lines, ['x.rows[costItemId=c2].shareCents: 200 wurde 201'])
  // Ein damaliger Hinweis fehlt, sein Text ist anders, eine Geldzeile kommt dazu, fehlt oder steht woanders: Fehler.
  assert.equal(missing(old, { ...old, notices: [{ code: 'a', text: 'A' }] }, 'x', none()).lines.length, 1)
  assert.equal(missing(old, { ...old, notices: [{ code: 'a', text: 'anders' }, { code: 'b', text: 'B' }] }, 'x', none()).lines.length, 1)
  assert.equal(missing(old, { ...old, rows: [c1, c2, { costItemId: 'c3', shareCents: 1 }] }, 'x', none()).lines.length, 1)
  assert.equal(missing(old, { ...old, rows: [c1] }, 'x', none()).lines.length, 1)
  assert.equal(missing(old, { ...old, rows: [c2, c1] }, 'x', none()).lines.length, 1)
  assert.equal(missing(old, { ...old, months: [1, 2, 3] }, 'x', none()).lines.length, 1)
  // Derselbe Hinweis zweimal (zwei Mieter): jeder findet seinen.
  const twice = { notices: [{ code: 'a', text: 'eins' }, { code: 'a', text: 'zwei' }] }
  assert.deepEqual(missing(twice, { notices: [{ code: 'a', text: 'zwei' }, { code: 'a', text: 'eins' }] }, 'x', none()).lines, [])
})

// #791: Der Eintrag zur Verteilbasis nach Heizkostenverordnung trägt nur, wenn der Text von heute dasselbe Ziel nennt und
// der Anteil die Rundung des damaligen auf zwei Stellen ist (unter 0,005 % „unter 0,01 %“), nicht bloß irgendeine Zahl.
test('#791: die Verteilbasis von heute ist die Rundung der damaligen, mit demselben Ziel', () => {
  const line = (old: string, now: string) => `/api/settlement/2025?property=objekt-1.rows[costItemId=c1].basisText: "nach Heizkostenverordnung, ${old} %" wurde "nach Heizkostenverordnung, ${now} %"`
  assert.equal(basisRounded(line('Heizung 39,483611', 'Heizung 39,48')), true)
  assert.equal(basisRounded(line('Heizung und Warmwasser 12,5', 'Heizung und Warmwasser 12,5')), true)
  assert.equal(basisRounded(line('Warmwasser 0,004', 'Warmwasser unter 0,01')), true)
  assert.equal(basisRounded(line('Heizung 39,483611', 'Heizung 39,49')), false, 'falsch gerundet')
  assert.equal(basisRounded(line('Heizung 39,483611', 'Warmwasser 39,48')), false, 'anderes Ziel')
  assert.equal(basisRounded(line('Heizung 39,483611', 'Heizung 39')), false, 'zu grob')
  assert.equal(basisRounded(line('Heizung 0,004', 'Heizung 0')), false, 'ein Anteil über 0 zeigt nie 0 %')
})

// #1097: Der Eintrag zum Rechenweg trägt nur die Umbenennung, am ganzen Wert.
test('#1097: der Rechenweg der Steuer von heute ist der damalige mit „Betriebskostenabrechnung“', () => {
  const finding = (old: string, now: string): Finding => {
    const shape = (v: string) => ({ expenses: { items: [{ costItemId: 'c1', steps: [{ label: 'Zuordnung', value: v }] }] } })
    const f = missing(shape(old), shape(now), 'Haus/taxreport', none())
    const line = f.lines[0] ?? assert.fail('keine Abweichung')
    return { line, open: false, value: f.values.get(line) }
  }
  const old = 'verhältnismäßig laut Nebenkostenabrechnung 2025, verteilt nach Wohnfläche (abgeschlossene Abrechnung)'
  assert.equal(coveredBy(TAX_STEP_BETRIEBSKOSTEN, finding(old, old.replace('Nebenkosten', 'Betriebskosten'))), true)
  assert.equal(coveredBy(TAX_STEP_BETRIEBSKOSTEN, finding(old, old.replace('Nebenkosten', 'Betriebskosten').replace('Wohnfläche', 'Personenzahl'))), false, 'anders verteilt')
  assert.equal(coveredBy(TAX_STEP_BETRIEBSKOSTEN, finding('nach Wohnfläche', 'nach Personenzahl')), false, 'ohne Nebenkosten')
})

// #1081: Der Eintrag zum Anschreiben trägt nur die Umbenennung, am ganzen Wert und nur an einer offenen Abrechnung.
test('#1081: das Anschreiben von heute ist das damalige mit „Betriebskosten“ statt „Nebenkosten“', () => {
  const finding = (old: string, now: string, open = true): Finding => {
    const f = missing({ letters: { t1: { texts: { subject: old } } } }, { letters: { t1: { texts: { subject: now } } } }, 'Haus/settlement', none())
    const line = f.lines[0] ?? assert.fail('keine Abweichung')
    return { line, open, value: f.values.get(line) }
  }
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('Nebenkostenabrechnung 2025, Wohnung EG', 'Betriebskostenabrechnung 2025, Wohnung EG')), true)
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('die monatliche Nebenkostenvorauszahlung', 'die monatliche Betriebskostenvorauszahlung')), true)
  // S2: an einer abgeschlossenen Abrechnung nie, auch wenn es nur die Umbenennung wäre
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('Nebenkostenabrechnung 2025, Wohnung EG', 'Betriebskostenabrechnung 2025, Wohnung EG', false)), false, 'abgeschlossen')
  // C1: eine Änderung hinter den 120 Zeichen der Zeile fällt auf, weil der ganze Wert verglichen wird
  const long = 'Davon entfallen 135,00 € auf Heizung, Warmwasser und Wasser/Abwasser (bisher 60,00 €) und 63,00 € auf die übrigen Nebenkosten (bisher 1,00 €).'
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding(long, long.replace('Nebenkosten', 'Betriebskosten'))), true, 'lang, nur umbenannt')
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding(long, long.replace('Nebenkosten', 'Betriebskosten').replace('(bisher 1,00 €)', '(bisher 2,00 €)'))), false, 'hinter dem Schnitt geändert')
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('Nebenkostenabrechnung 2025, Wohnung EG', 'Betriebskostenabrechnung 2025, Wohnung OG')), false, 'anderer Text')
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('Abrechnung 2025', 'Abrechnung 2026')), false, 'ohne Nebenkosten')
  assert.equal(coveredBy(BETRIEBSKOSTEN, finding('Nebenkostenabrechnung 2025', 'Nebenkostenabrechnung 2026')), false)
})

const versions = fs.existsSync(DIR) ? fs.readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : []

test('es gibt mindestens den Bestand aus 0.13.1, den #447 verlangt', () => {
  assert.ok(versions.includes('0.13.1'), `unter ${DIR} fehlt 0.13.1`)
  for (const v of versions) assert.ok(v in KNOWN, `Zu ${v} fehlt der Eintrag in KNOWN (leer, wenn nichts abweicht)`)
})

for (const version of versions) {
  test(`Bestand aus ${version}: Backup einspielen, Abrechnung, Verbrauch, Mietkonto und Steuer wie damals`, async (t) => {
    const expected = JSON.parse(fs.readFileSync(path.join(DIR, version, 'expected.json'), 'utf8')) as Expected
    assert.equal(expected.version, versionOf(version))
    assert.equal(expected.stock, version.includes('+') ? version.split('+')[1] : undefined, 'der Ordner nennt den Bestand, den expected.json trägt')
    assert.ok(expected.properties.length > 0, 'kein Objekt in der Fixture')
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-altbestand-'))
    const s = await startServerIn(dataDir, { NKA_TEST_TODAY: expected.today })
    try {
      const restored = await restore(s, fs.readFileSync(path.join(DIR, version, 'backup.zip')))
      assert.equal(restored.status, 200, JSON.stringify(restored.body))

      // Das Backup stand auf dem Stand der Version, heute steht die ganze Kette in der Datenbank.
      const beside = await besideServer(dataDir)
      let applied = 0
      try {
        applied = Number(beside.rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0])
      } finally {
        beside.close()
      }
      const steps = (await loadMigrations()).length
      assert.equal(applied, steps, 'nach dem Einspielen steht die ganze Kette in der Datenbank')
      const release = versionOf(version)
      assert.ok(releaseStepsOf(release) > 0 && releaseStepsOf(release) <= steps, `${release} brachte ${releaseStepsOf(release)} Schritte mit, heute sind es ${steps}`)

      const closedStock = await inDatabase(s, (db) => readClosedSettlements(db))
      const found: Finding[] = []
      const added: string[] = []
      for (const p of expected.properties) {
        const isOpen = !(isRecord(p.settlement) && isRecord(p.settlement.closed))
        for (const [key, route] of ROUTES) {
          const res = await fetch(`${s.base}/api/${route}/${expected.year}?property=${encodeURIComponent(p.id)}`)
          assert.equal(res.status, 200, `${route} für ${p.name}: HTTP ${res.status}`)
          const result = missing(p[key], await jsonOf<unknown>(res), `${p.name}/${route}`, none())
          // Was wandern darf, wandert nur an der offenen Abrechnung.
          found.push(...result.lines.filter((line) => !(isOpen && MOVING_WHILE_OPEN.some((m) => m.path.test(line)))).map((line) => ({ line, open: isOpen, value: result.values.get(line) })))
          added.push(...result.added)
        }
      }
      // Weitere Abrufe eines zweiten Bestands (#759): Folgejahr, Heizkostenabrechnung, Verlauf. Eine Heizkostenabrechnung
      // nach Weg d und der Verlauf sind eingefroren, offen ist dort nichts.
      for (const [route, old] of Object.entries(expected.requests ?? {})) {
        const res = await fetch(`${s.base}${route}`)
        assert.equal(res.status, 200, `${route}: HTTP ${res.status}`)
        const isOpen = !(isRecord(old) && isRecord(old.closed))
        const result = missing(old, await jsonOf<unknown>(res), route, none())
        found.push(...result.lines.filter((line) => !(isOpen && MOVING_WHILE_OPEN.some((m) => m.path.test(line)))).map((line) => ({ line, open: isOpen, value: result.values.get(line) })))
        added.push(...result.added)
      }
      // Neue Hinweise der Berechnung an einem alten Bestand sind erlaubt und stehen im Protokoll.
      for (const line of added) t.diagnostic(`neuer Hinweis: ${line}`)
      const known = KNOWN[version] ?? []
      const open = found.filter((f) => !known.some((k) => coveredBy(k, f))).map((f) => f.line)
      assert.deepEqual(open.slice(0, 40), [],
        `Der Server von heute liest oder rechnet den Bestand aus ${version} anders als ${version} selbst (${open.length} Stellen). ` +
        'Die Fixture wird nicht erneuert: Sie ist der Bestand, den es draußen gibt. Entweder ist das ein Fehler, oder die Änderung ist gewollt und im CHANGELOG genannt; ' +
        'dann bekommt sie einen Eintrag mit Grund in KNOWN in diesem Test, so eng wie möglich (ein Feld, nicht eine ganze Liste).')
      for (const k of known) assert.ok(found.some((f) => coveredBy(k, f)), `KNOWN ${k.path} (${k.why}) trifft nichts mehr und kann weg`)

      // Der eingefrorene Stand der abgeschlossenen Abrechnung liegt **ganz und wortgleich** in der Datenbank, wie die
      // Version ihn schrieb: jedes Feld, auch Hinweise, Anschreiben und der Stand des Rechts. Hier gilt keine Ausnahme,
      // weder KNOWN noch was an einer offenen Abrechnung wandern darf. Verglichen wird mit der Antwort der Version auf
      // ihren eigenen Abschluss, die den Stand unverändert enthält.
      const frozen = expected.properties.filter((p) => isRecord(p.settlement) && isRecord(p.settlement.closed))
      assert.ok(frozen.length > 0, 'die Fixture enthält keine abgeschlossene Abrechnung')
      assert.equal(closedStock.length, frozen.length)
      for (const p of frozen) {
        const stored = closedStock.find((c) => c.propertyId === p.id)?.settlement ?? assert.fail(`der Abschluss von ${p.name} fehlt`)
        if (!isRecord(p.settlement) || !isRecord(stored)) assert.fail('der eingefrorene Stand ist kein Objekt')
        for (const part of ['statements', 'landlord', 'totalCostsCents', 'letters', 'notices', 'legalBasis']) assert.ok(part in stored, `${p.name}: dem eingefrorenen Stand fehlt „${part}“`)
        for (const [part, value] of Object.entries(stored)) {
          assert.deepEqual(value, p.settlement[part], `${p.name}: „${part}“ des eingefrorenen Standes ist nicht mehr, was ${version} zugestellt hat`)
        }
      }
    } finally {
      s.stop()
      removeDataDir(dataDir)
    }
  })
}
