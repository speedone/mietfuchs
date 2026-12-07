// Der Umstieg, praktisch durchgespielt (#55).
//
// **Wozu, wenn es 581 Tests gibt.** Weil dieses Release die Daten jedes Nutzers in eine neue
// Ablage schiebt, und weil ein Test immer nur das prüft, woran jemand gedacht hat. Hier läuft
// ein echter Server auf einem echten Datenordner, mit Beständen in den Gestalten, die es
// draußen wirklich gibt, und gefragt wird über dieselben Antworten, die auch die Oberfläche
// liest. Kein Test-Griff, keine eingereichte Migration, keine nachgebaute Umgebung.
//
// Aufruf:
//   node scripts/umstieg-praxislauf.mjs
//   node scripts/umstieg-praxislauf.mjs --nur 6        (nur einen Fall)
//
// Jeder Fall bekommt einen frischen Wegwerf-Ordner und einen eigenen Serverstart. Der Rückgabe-
// wert ist 0, wenn alles hält, sonst 1.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from '../server/node_modules/adm-zip/adm-zip.js'
import { startFakeOllama } from './fake-ollama.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER = path.join(ROOT, 'server', 'src', 'index.ts')

let port = 3210
const nextPort = () => ++port

// ---------- Ausgabe ----------

let fehler = 0
const ok = (text) => console.log(`  ✓ ${text}`)
const info = (text) => console.log(`  ℹ ${text}`)
const fail = (text) => {
  fehler++
  console.log(`  ✗ ${text}`)
}
const gleich = (ist, soll, was) =>
  JSON.stringify(ist) === JSON.stringify(soll)
    ? ok(was)
    : fail(`${was}\n      erwartet: ${JSON.stringify(soll)}\n      bekommen: ${JSON.stringify(ist)}`)
const enthaelt = (text, teil, was) =>
  String(text).includes(teil) ? ok(was) : fail(`${was}\n      in: ${String(text).slice(0, 300)}`)

// ---------- Ein Server auf einem Wegwerf-Ordner ----------

// `env`: etwa `NKA_HOST: '0.0.0.0'` für die Anmeldung (#528); sonst nur auf diesem Rechner, ohne Anmeldung
async function withServer(dataDir, work, env = {}) {
  const p = nextPort()
  const log = []
  const kind = spawn(process.execPath, [SERVER], {
    env: { ...process.env, NKA_HOST: '127.0.0.1', NKA_AUTH: '', NKA_PASSWORD: '', NKA_PASSWORD_FILE: '', ...env, NKA_DATA_DIR: dataDir, NKA_PORT: String(p), CI: 'true', NKA_UPDATE_URL: 'http://127.0.0.1:9/nichts' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  kind.stdout.on('data', (d) => log.push(String(d)))
  kind.stderr.on('data', (d) => log.push(String(d)))
  const base = `http://127.0.0.1:${p}`
  try {
    // Warten, bis er antwortet. /healthz meldet bei einem gescheiterten Umstieg 503, das ist
    // eine Antwort und kein Fehlschlag. Solange er noch Datenbank und Umstieg vorbereitet, sagt
    // er `status: 'starting'` (#244); das ist noch keine Antwort über den Bestand.
    for (let i = 0; i < 150; i++) {
      try {
        const bericht = /** @type {any} */ (await (await fetch(`${base}/healthz`)).json())
        if (bericht?.status !== 'starting') break
      } catch {
        // läuft noch nicht
      }
      await new Promise((r) => setTimeout(r, 200))
    }
    return await work({ base, dataDir, log: () => log.join('') })
  } finally {
    kind.kill()
    await new Promise((r) => setTimeout(r, 400))
  }
}

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-praxis-'))
const jsonOf = async (res) => {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { _keinJson: text.slice(0, 200) }
  }
}
const holen = async (base, pfad) => jsonOf(await fetch(`${base}${pfad}`))

// ---------- Die Bestände, wie es sie draußen gibt ----------

// Gemeinsamer fachlicher Kern: zwei Wohnungen, zwei Mietverhältnisse, eine Kostenposition nach
// Fläche, ein Zähler mit zwei Ablesungen, eine Zahlung. Damit haben alle vier Rechnungen etwas
// zu tun.
const kern = () => ({
  units: [
    { id: 'u1', name: 'EG', areaM2: 80, participates: true },
    { id: 'u2', name: 'OG', areaM2: 40, participates: true },
  ],
  tenancies: [
    {
      id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 2,
      personHistory: [{ from: '2024-01-01', persons: 2 }],
      start: '2024-01-01', end: null,
      prepayments: [{ from: '2024-01', monthlyCents: 15000 }],
      prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 60000 }],
    },
    {
      id: 't2', unitId: 'u2', tenantName: 'Schmidt', persons: 1,
      personHistory: [{ from: '2024-01-01', persons: 1 }],
      start: '2024-01-01', end: null,
      prepayments: [{ from: '2024-01', monthlyCents: 10000 }],
      prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 40000 }],
    },
  ],
  costItems: [
    { id: 'c1', year: 2024, category: 'Müllabfuhr', description: 'Abfallgebühren', amountCents: 120000, key: 'area' },
  ],
  meters: [{ id: 'm1', name: 'Küche', unitId: 'u1', type: 'kaltwasser', unit: 'm³' }],
  readings: [
    { id: 'r1', meterId: 'm1', date: '2023-12-31', value: 100 },
    { id: 'r2', meterId: 'm1', date: '2024-12-31', value: 160 },
  ],
  payments: [{ id: 'p1', tenancyId: 't1', date: '2024-01-05', amountCents: 75000 }],
  closedSettlements: [],
})

// 0.2: Es gab noch keine KI, also auch keine Felder dafür.
const bestand02 = () => ({
  settings: { houseName: 'Haus am Weg', address: 'Weg 1', landlordName: 'V. Vermieter', iban: 'DE02 1234', paymentDeadlineDays: 30 },
  ...kern(),
})

// Vor #18: ollamaUrl und ollamaModel, aber kein `ai`.
const bestandVor18 = () => ({
  settings: {
    houseName: 'Haus am Weg', address: 'Weg 1', landlordName: 'V. Vermieter', iban: 'DE02 1234',
    paymentDeadlineDays: 30, ollamaUrl: 'http://nas:11434', ollamaModel: 'gemma4:12b',
  },
  ...kern(),
})

// Heutiges Format mit beiden Plätzen und einer Bestätigung.
const bestandHeute = () => ({
  settings: {
    houseName: 'Haus am Weg', address: 'Weg 1', landlordName: 'V. Vermieter', iban: 'DE02 1234',
    paymentDeadlineDays: 21, ollamaUrl: 'http://localhost:11434', ollamaModel: 'qwen3.5:4b',
    updateCheck: 'on', printAttachments: true,
    ai: {
      text: { provider: 'ollama', preset: 'ollama-local', url: 'http://localhost:11434', model: 'qwen3.5:4b', vision: null },
      images: { provider: 'openai', preset: 'openai', url: 'https://api.openai.com/v1', model: 'gpt-5-mini', vision: true },
      timeoutSeconds: 300, numCtx: 16384, maxOutputTokens: null, pageImageEdge: 1200,
      jsonMode: 'auto', reasoningEffort: null, extraInstructions: '',
      consent: { images: { url: 'https://api.openai.com/v1', model: 'gpt-5-mini', date: '2026-01-02' } },
    },
  },
  ...kern(),
})

// Fünf Jahre Bestand (#208, Praxislauf Fall 16): dieselben Wohnungen, Mietverhältnisse seit 2021,
// je Jahr eine Müllabfuhr und eine Grundsteuer, eine Jahreskorrektur 2023.
const bestandFuenfJahre = () => {
  const b = bestandHeute()
  for (const t of b.tenancies) {
    t.start = '2021-01-01'
    t.personHistory = [{ from: '2021-01-01', persons: t.persons }]
    t.prepayments = [{ from: '2021-01', monthlyCents: t.prepayments[0].monthlyCents }]
  }
  b.tenancies[0].prepaymentOverrides = { 2023: 170000 }
  b.costItems = [2021, 2022, 2023, 2024, 2025].flatMap((year, i) => [
    { id: `m${year}`, year, category: 'Müllabfuhr', description: `Abfallgebühren ${year}`, amountCents: 120000 + i * 3001, key: 'area' },
    { id: `g${year}`, year, category: 'Grundsteuer', description: `Grundsteuer ${year}`, amountCents: 48000 + i * 7, key: 'units' },
  ])
  return b
}

// Ein Bestand, der mit dem Kern nichts gemein hat: eine andere Wohnung, ein anderer Betrag.
//
// **Er ist der Vorzustand, wenn ein Fall beweisen soll, dass ein Stand von außen wirklich
// angekommen ist.** `fachlichePruefung` misst die Zahlen des Kerns, und stünde derselbe Kern
// schon vorher in der Datenbank, bliebe sie auch dann grün, wenn nichts übernommen wurde. Eine
// Zusicherung, die vor und nach dem Vorgang dasselbe sagt, prüft nichts. Gemessen an Fall 7:
// Mit dem Kern als Vorzustand blieben sechs von zehn Zusicherungen grün, obwohl die Datenbank
// den Stand des Archivs nie zu sehen bekam.
const bestandAnderesHaus = () => ({
  settings: { houseName: 'Anderes Haus', address: 'Allee 7', landlordName: 'V. Vermieter', iban: 'DE09 8765', paymentDeadlineDays: 30 },
  units: [{ id: 'x1', name: 'Dachgeschoss', areaM2: 50, participates: true }],
  tenancies: [
    {
      id: 'xt1', unitId: 'x1', tenantName: 'Lehmann', persons: 1,
      personHistory: [{ from: '2024-01-01', persons: 1 }],
      start: '2024-01-01', end: null,
      prepayments: [{ from: '2024-01', monthlyCents: 9000 }],
      prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 51000 }],
    },
  ],
  costItems: [
    { id: 'xc1', year: 2024, category: 'Gartenpflege', description: 'Heckenschnitt', amountCents: 33300, key: 'area' },
  ],
  meters: [], readings: [],
  payments: [{ id: 'xp1', tenancyId: 'xt1', date: '2024-01-05', amountCents: 60000 }],
  closedSettlements: [],
})

// Alles, was der Validator ausdrücklich hinnimmt: fester Monatsbetrag neben leerer Staffel,
// zwei Staffeleinträge zum selben Stichtag, fehlende Wohnfläche, Direktzuordnung ins Leere,
// Zähler ohne Wohnung, fehlende Beteiligung.
const bestandKrumm = () => {
  const b = bestand02()
  // Absichtlich ohne Wohnfläche und Beteiligung, deshalb am Übersetzer vorbei
  b.units.push(/** @type {any} */ ({ id: 'u3', name: 'Keller' }))
  b.tenancies[0].prepayments = []
  b.tenancies[0].prepaymentMonthlyCents = 15000
  b.tenancies[1].baseRents = [{ from: '2024-01', monthlyCents: 40000 }, { from: '2024-01', monthlyCents: 45000 }]
  b.costItems.push({ id: 'c2', year: 2024, category: 'Sonstiges', description: 'Direkt', amountCents: 5000, key: 'direct', directUnitId: 'gibt-es-nicht' })
  b.meters.push({ id: 'm2', name: 'Hauptzähler', unitId: '', type: 'kaltwasser', unit: 'm³' })
  return b
}

// Ein Bestand, den der Validator ablehnt: ein negativer Zählerstand.
const bestandKaputt = () => {
  const b = bestand02()
  b.readings.push({ id: 'r3', meterId: 'm1', date: '2024-06-30', value: -5 })
  return b
}

// ---------- Was die Oberfläche liest ----------

// Die Zahlen, an denen der Vermieter merkt, ob sein Bestand angekommen ist. Genau diese Wege
// ruft die Oberfläche auf.
async function fachlichePruefung(base, name) {
  const units = await holen(base, '/api/units')
  gleich(units.map((u) => u.name).sort(), ['EG', 'OG'], `${name}: die Wohnungen sind da`)

  // Die Zahl, an der ein Vermieter sofort sieht, ob sein Bestand angekommen ist. Geprüft wird
  // sie **auf den Cent**: 1200 Euro Müllabfuhr, nach Fläche auf 80 und 40 Quadratmeter.
  const abrechnung = await holen(base, '/api/settlement/2024')
  gleich(abrechnung.totalCostsCents, 120000, `${name}: die Abrechnung 2024 rechnet auf den Cent`)
  const anteile = (abrechnung.statements ?? []).map((st) => st.totalShareCents).sort((a, b) => b - a)
  gleich(anteile, [80000, 40000], `${name}: die Anteile stimmen (800 € und 400 €)`)

  const mietkonto = await holen(base, '/api/rentledger/2024')
  Array.isArray(mietkonto) || typeof mietkonto === 'object'
    ? ok(`${name}: das Mietkonto antwortet`)
    : fail(`${name}: das Mietkonto antwortet nicht`)

  const steuer = await holen(base, '/api/taxreport/2024')
  steuer && !steuer.error
    ? ok(`${name}: die Steuerübersicht antwortet`)
    : fail(`${name}: die Steuerübersicht antwortet nicht`)

  const verbrauch = await holen(base, '/api/consumption/2024')
  verbrauch && !verbrauch.error
    ? ok(`${name}: die Verbrauchsübersicht antwortet`)
    : fail(`${name}: die Verbrauchsübersicht antwortet nicht`)

  return { abrechnung }
}

// Die Meldung, die `client/src/components/Database.tsx` aus /healthz liest.
async function umstiegGelungen(base, name) {
  const bericht = await holen(base, '/healthz')
  gleich(bericht.database?.changeover?.state, 'done', `${name}: der Umstieg meldet sich als gelungen`)
  gleich(bericht.status, 'ok', `${name}: der Zustandsbericht ist in Ordnung`)
  enthaelt(bericht.database?.changeover?.message, 'Datenbank', `${name}: die Oberfläche bekommt einen Satz dazu`)
  // Der Umstieg schreibt in eine neue Datei, eine Sicherung davor gibt es nicht; der Rückweg ist
  // die abgelöste db.json. Also auch kein zweiter Hinweis neben diesem (#154).
  gleich(bericht.database?.migrated, null, `${name}: keine Meldung über eine Sicherung vor dem Update`)
  return bericht
}

function dateienImOrdner(dataDir, name, erwartet) {
  const liegt = fs.readdirSync(dataDir).sort()
  for (const [datei, sollDa] of Object.entries(erwartet)) {
    liegt.includes(datei) === sollDa
      ? ok(`${name}: ${datei} ${sollDa ? 'liegt da' : 'liegt nicht da'}`)
      : fail(`${name}: ${datei} ${sollDa ? 'fehlt' : 'liegt doch da'} (${liegt.join(', ')})`)
  }
}

// ---------- Die Fälle ----------

const faelle = []
const fall = (nr, titel, work) => faelle.push({ nr, titel, work })

fall(1, 'Frischer Rechner, keine db.json', async () => {
  const dataDir = tempDir()
  await withServer(dataDir, async ({ base }) => {
    const bericht = await holen(base, '/healthz')
    gleich(bericht.status, 'ok', 'der Server ist gesund')
    gleich(bericht.database?.changeover?.state, 'none', 'es gibt nichts zu übernehmen')
    gleich(await holen(base, '/api/units'), [], 'die Wohnungsliste ist leer')
    const angelegt = /** @type {any} */ (await (await fetch(`${base}/api/units`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Neu', areaM2: 50, participates: true }),
    })).json())
    gleich(angelegt.name, 'Neu', 'eine neue Wohnung lässt sich anlegen')
    dateienImOrdner(dataDir, 'frisch', { 'mietfuchs.sqlite': true, 'db.json': false })
  })
})

fall(2, 'db.json aus 0.2, ganz ohne KI-Felder', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestand02()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, '0.2')
    await fachlichePruefung(base, '0.2')
    // Seit #92 trägt das Objekt den Namen des Hauses; Migration 0001 hat ihn übernommen.
    const [objekt] = await holen(base, '/api/properties')
    gleich(objekt?.name, 'Haus am Weg', '0.2: der Hausname ist übernommen')
    const s = await holen(base, '/api/settings')
    gleich(s.iban, 'DE02 1234', '0.2: die IBAN ist übernommen')
    gleich(s.paymentDeadlineDays, 30, '0.2: die Zahlungsfrist ist übernommen')
    gleich(s.ai?.text?.provider, 'ollama', '0.2: ein KI-Platz ist entstanden')
    gleich(s.ai?.images, null, '0.2: kein Bilder-Platz erfunden')
    dateienImOrdner(dataDir, '0.2', { 'db.json': false, 'db.json.abgeloest': true, 'umstieg-protokoll.txt': true })
  })
})

fall(3, 'db.json von vor #18, mit ollamaUrl und ollamaModel', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandVor18()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'vor #18')
    await fachlichePruefung(base, 'vor #18')
    const s = await holen(base, '/api/settings')
    gleich(s.ai?.text?.url, 'http://nas:11434', 'vor #18: die Adresse ist im Platz angekommen')
    gleich(s.ai?.text?.model, 'gemma4:12b', 'vor #18: das Modell ist im Platz angekommen')
    gleich(s.ai?.text?.preset, 'ollama-remote', 'vor #18: nas ist nicht dieser Rechner, also die entfernte Vorlage')
    gleich(s.ollamaUrl, 'http://nas:11434', 'vor #18: das alte Feld bleibt für ein Downgrade stehen')
  })
})

fall(4, 'db.json im heutigen Format mit beiden KI-Plätzen', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandHeute()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'heute')
    await fachlichePruefung(base, 'heute')
    const s = await holen(base, '/api/settings')
    gleich(s.paymentDeadlineDays, 21, 'heute: die eigene Zahlungsfrist bleibt')
    gleich(s.updateCheck, 'on', 'heute: die Zustimmung zur Update-Prüfung bleibt')
    gleich(s.printAttachments, true, 'heute: die Druckeinstellung bleibt')
    gleich(s.ai?.images?.model, 'gpt-5-mini', 'heute: der Bilder-Platz ist übernommen')
    gleich(s.ai?.pageImageEdge, 1200, 'heute: die Bildkante ist übernommen')
    gleich(s.ai?.consent?.images?.date, '2026-01-02', 'heute: die Bestätigung ist übernommen')
  })
})

fall(5, 'Alle krummen Fälle, die der Validator hinnimmt', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandKrumm()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'krumm')
    const units = await holen(base, '/api/units')
    gleich(units.length, 3, 'krumm: auch die Wohnung ohne Fläche ist da')
    const ohneFlaeche = units.find((u) => u.name === 'Keller')
    gleich(ohneFlaeche?.areaM2, 0, 'krumm: die fehlende Fläche ist 0 m²')
    const kosten = await holen(base, '/api/costItems')
    gleich(kosten.length, 2, 'krumm: die Kostenposition mit Verweis ins Leere ist erhalten')
    gleich(kosten.find((c) => c.id !== 'c1')?.directUnitId ?? null, null, 'krumm: der Verweis ins Leere ist null')
    const mieter = await holen(base, '/api/tenancies')
    const t1 = mieter.find((t) => t.tenantName === 'Müller')
    gleich(t1?.prepayments, [{ from: '2024-01', monthlyCents: 15000 }], 'krumm: aus dem festen Monatsbetrag ist eine Staffel geworden')
    const t2 = mieter.find((t) => t.tenantName === 'Schmidt')
    gleich(t2?.baseRents, [{ from: '2024-01', monthlyCents: 45000 }], 'krumm: beim doppelten Stichtag gilt der letzte')
    const protokoll = fs.readFileSync(path.join(dataDir, 'umstieg-protokoll.txt'), 'utf8')
    enthaelt(protokoll, 'geradegerückt', 'krumm: das Protokoll nennt, was geradegerückt wurde')
    const bericht = await holen(base, '/healthz')
    Array.isArray(bericht.database?.changeover?.notes) && bericht.database.changeover.notes.length > 0
      ? ok('krumm: die Oberfläche bekommt den Hinweis zum Mietkonto')
      : fail(`krumm: kein Hinweis, notes: ${JSON.stringify(bericht.database?.changeover?.notes)}`)
  })
})

fall(6, 'Ein Bestand, den der Validator ablehnt', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandKaputt()))
  await withServer(dataDir, async ({ base }) => {
    const bericht = await holen(base, '/healthz')
    gleich(bericht.database?.changeover?.state, 'failed', 'abgelehnt: der Umstieg meldet sich als gescheitert')
    gleich(bericht.status, 'error', 'abgelehnt: ein Container sieht den Fehler')
    enthaelt(bericht.database?.changeover?.message, 'Küche', 'abgelehnt: die Meldung nennt den Zähler')
    enthaelt(bericht.database?.changeover?.message, 'nichts verloren', 'abgelehnt: die Meldung beruhigt zu Recht')
    const units = await fetch(`${base}/api/units`)
    gleich(units.status, 503, 'abgelehnt: die Datenrouten sperren, statt ein leeres Haus zu zeigen')
    dateienImOrdner(dataDir, 'abgelehnt', { 'db.json': true, 'db.json.abgeloest': false })
  })
})

// Ein Backup herunterladen und wieder einspielen, beides über die echten Routen.
async function backupHolen(base) {
  return Buffer.from(await (await fetch(`${base}/api/backup`)).arrayBuffer())
}
async function backupEinspielen(base, zip) {
  const form = new FormData()
  form.append('file', new Blob([zip], { type: 'application/zip' }), 'backup.zip')
  const res = await fetch(`${base}/api/restore`, { method: 'POST', body: form })
  return { status: res.status, body: await jsonOf(res) }
}

fall(7, 'Archive von vor der Datenbank: mit Belegen und mit nichts als der db.json', async () => {
  // **Das ist das Archiv, das bei den heutigen Nutzern liegt**, und in einem Jahr ist es bei
  // manchem das Einzige, was noch da ist. Es führt keine `mietfuchs.sqlite`, denn die gab es
  // damals nicht. Fall 8 hat eine veraltete Datenbank dabei, Fall 9 nur die Datenbank; dieser
  // hier ist der Fall davor, und er war bis zuletzt ungeprüft - ausgerechnet der, der am
  // längsten vorkommen wird. MIGRATION.md verweist Nutzer ausdrücklich auf diesen Weg.
  const archiv = new AdmZip()
  archiv.addFile('db.json', Buffer.from(JSON.stringify(bestandHeute())))
  archiv.addFile('uploads/beleg.pdf', Buffer.from('%PDF-1.4 ein Beleg'))
  const altesZip = archiv.toBuffer()

  // Ein Rechner, auf dem schon gearbeitet wurde: Es gibt eine Datenbank, und der Stand des
  // Archivs soll sie ersetzen. **Darin steht ein anderes Haus**, damit jede Zusicherung weiter
  // unten den Unterschied auch sehen kann; die Begründung steht bei `bestandAnderesHaus`.
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandAnderesHaus()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'Vorbereitung')
    const vorher = await holen(base, '/api/units')
    gleich(vorher.map((u) => u.name), ['Dachgeschoss'], 'vorher steht ein anderes Haus in der Datenbank')

    const antwort = await backupEinspielen(base, altesZip)
    gleich(antwort.status, 200, 'ein Archiv ganz ohne Datenbank wird angenommen')
    gleich((await holen(base, '/api/settings')).paymentDeadlineDays, 21, 'die Einstellungen kommen mit')

    // Dass die Datenbank aus der wiederhergestellten db.json **neu aufgebaut** wurde und nicht
    // bloß beiseitegelegt, zeigen die Zahlen weiter unten. Diese Zeile deckt den anderen Ausgang
    // ab: einen Neuaufbau, der **gelaufen und gescheitert** ist, etwa weil seine centgenaue
    // Regression nicht aufging. Dann steht `changeover` auf `failed`, die Datenrouten bleiben
    // gesperrt, und der Vermieter sieht eine Bestätigung, hinter der nichts steht. Gegen einen
    // Neuaufbau, der gar nicht erst anläuft, hilft sie nicht, denn dann bleibt der Stand der
    // Vorbereitung stehen; das fangen die Zahlen. `database.open` stand hier vorher und maß
    // nichts von beidem, offen wäre auch eine frisch angelegte leere Datei.
    await umstiegGelungen(base, 'nach dem Wiederherstellen')
    const beleg = await fetch(`${base}/uploads/beleg.pdf`)
    gleich(beleg.status, 200, 'der Beleg aus dem Archiv ist abrufbar')
    dateienImOrdner(dataDir, 'Wiederherstellen', { 'mietfuchs.sqlite.vor-restore': true })

    await fachlichePruefung(base, 'nach dem Wiederherstellen')

    // **Ein Archiv mit nichts als der db.json darin.** Das ist der Weg, den MIGRATION.md dem
    // empfiehlt, der nur noch die eine lose Datei hat: einpacken und wiederherstellen, statt sie
    // in den Datenordner zu legen. Das Hineinlegen geht nämlich nur, solange die Datenbank leer
    // ist, und ist damit ausgerechnet dort unbrauchbar, wo jemand es braucht. Geprüft wird es
    // hier, weil eine Anleitung, die einen Weg empfiehlt, ihn auch begangen haben sollte.
    //
    // Genommen wird dafür ein Bestand von vor #18, damit die Zusicherung darunter zugleich
    // zeigt, dass die alten Felder `ollamaUrl` und `ollamaModel` beim Übernehmen mitgezogen
    // werden. Wer nur noch eine lose Datei hat, hat meist auch eine alte.
    const nurDatei = new AdmZip()
    nurDatei.addFile('db.json', Buffer.from(JSON.stringify(bestandVor18())))
    const zweite = await backupEinspielen(base, nurDatei.toBuffer())
    gleich(zweite.status, 200, 'ein Archiv mit nichts als der db.json wird angenommen')
    gleich((await holen(base, '/api/settings')).ai?.text?.url, 'http://nas:11434', 'auch daraus gilt der Stand')
    await fachlichePruefung(base, 'nach der losen Datei')
  })
})

fall(8, 'Backup vom heutigen main-Stand: db.json und veraltete Datenbank', async () => {
  // **Der Aktualisierungsweg, und ohne die Regel verliert er Daten.** Wer heute den Stand von
  // `main` fährt, hat eine lebende db.json und eine Datenbank, die auf dem Stand des Umstiegstags
  // stehengeblieben ist. Sein Archiv führt beides. Gilt beim Einspielen die Datenbank, verliert
  // er alles seit dem Umstieg.
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestand02()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'Archiv bauen')
    const zip = await backupHolen(base)
    const archiv = new AdmZip(zip)
    const namen = archiv.getEntries().map((e) => e.entryName)
    gleich(namen.includes('mietfuchs.sqlite'), true, 'Archiv bauen: die Datenbank ist drin')
    gleich(namen.includes('db.json'), false, 'Archiv bauen: die abgelöste db.json ist nicht drin')

    // Jetzt ein Archiv, wie es der heutige main-Stand erzeugt: dieselbe Datenbank, dazu eine
    // db.json mit dem neueren Stand.
    const neuer = bestand02()
    neuer.units.push({ id: 'u9', name: 'Dachgeschoss', areaM2: 30, participates: true })
    neuer.settings.houseName = 'Haus aus der Datei'
    archiv.addFile('db.json', Buffer.from(JSON.stringify(neuer), 'utf8'))

    const antwort = await backupEinspielen(base, archiv.toBuffer())
    gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
    const units = await holen(base, '/api/units')
    gleich(units.map((u) => u.name).sort(), ['Dachgeschoss', 'EG', 'OG'], 'Wiederherstellen: die db.json hat gewonnen')
    const [objekt] = await holen(base, '/api/properties')
    gleich(objekt?.name, 'Haus aus der Datei', 'Wiederherstellen: der Stand der Datei gilt sofort, bis in den Namen des Objekts')
  })
})

fall(9, 'Backup nur mit Datenbank, wie es diese Version erzeugt', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandHeute()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'Archiv bauen')
    const zip = await backupHolen(base)

    // Etwas ändern, damit das Zurückspielen sichtbar wird.
    await fetch(`${base}/api/units`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nach dem Backup', areaM2: 10, participates: true }),
    })
    gleich((await holen(base, '/api/units')).length, 3, 'Wiederherstellen: vorher sind es drei Wohnungen')

    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
    const units = await holen(base, '/api/units')
    gleich(units.map((u) => u.name).sort(), ['EG', 'OG'], 'Wiederherstellen: der Stand des Archivs gilt')
    const s2 = await holen(base, '/api/settings')
    gleich(s2.paymentDeadlineDays, 21, 'Wiederherstellen: die Einstellungen kommen mit zurück')
    gleich(s2.ai?.images?.model, 'gpt-5-mini', 'Wiederherstellen: auch der Bilder-Platz')
    dateienImOrdner(dataDir, 'Wiederherstellen', { 'mietfuchs.sqlite.vor-restore': true })
  })
})

fall(10, 'Zweiter Start, der Umstieg ist schon gelaufen', async () => {
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestand02()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'erster Start')
  })
  await withServer(dataDir, async ({ base }) => {
    const bericht = await holen(base, '/healthz')
    gleich(bericht.database?.changeover?.state, 'none', 'zweiter Start: es gibt nichts mehr zu übernehmen')
    // #180: nicht „noch keine db.json“, denn die abgelöste liegt daneben
    enthaelt(bericht.database?.changeover?.message, 'bereits erfolgt', 'zweiter Start: die Meldung sagt, dass der Umstieg erfolgt ist')
    gleich(bericht.status, 'ok', 'zweiter Start: der Server ist gesund')
    await fachlichePruefung(base, 'zweiter Start')
  })
})

fall(11, 'Datenbank von v0.8.0, Update auf mehrere Objekte (#92)', async () => {
  // Der häufigste Weg nach diesem Release: Die Datenbank steht auf Migration 0000 mit Bestand,
  // gebaut mit demselben eingefrorenen Schreiber wie beim Umstieg, und die neue Version startet
  // darauf. Erwartet: Objekt 1 benannt wie das Haus, dieselben Zahlen, eine Sicherung daneben.
  const { applyMigrations, connect, loadMigrations } = await import('../server/src/db/client.ts')
  const { migrateLegacy, straightenForDatabase } = await import('../server/src/legacy/migrate.ts')
  const { writeStock } = await import('../server/src/legacy/write.ts')
  const { releaseStepsOf } = await import('../server/src/db/releaseSteps.ts')
  const { APP_VERSION } = await import('../server/src/version.ts')
  const dataDir = tempDir()
  const connection = await connect(path.join(dataDir, 'mietfuchs.sqlite'))
  const [baseline] = await loadMigrations()
  applyMigrations(connection, [baseline])
  const bestand = bestandHeute()
  // Wie aus einer db.json gelesen: ein roher Bestand, dessen Werte migrateLegacy erst prüft
  await writeStock(connection.db, straightenForDatabase(migrateLegacy(/** @type {any} */ (bestand))))
  connection.close()

  const schritte = (await loadMigrations()).length - 1
  await withServer(dataDir, async ({ base }) => {
    // Die Oberfläche erfährt von der Sicherung, mit Namen und ohne Pfad (#154).
    const bericht = await holen(base, '/healthz')
    const { at, ...genannt } = bericht.database?.migrated ?? {}
    // Die Version nennt sie nur, wenn die laufende genau diese Schritte veröffentlicht hat (beim Release, nicht auf main
    // zwischen zwei Releases); dieselbe Regel wie in api-start.test.ts.
    const version = releaseStepsOf(APP_VERSION) === schritte + 1 ? { version: APP_VERSION } : {}
    gleich(genannt, { steps: schritte, backup: 'mietfuchs.sqlite.vor-0001_objekte', ...version },
      'Update: /healthz nennt die Sicherung vor dem Update')
    gleich(at, fs.statSync(path.join(dataDir, 'mietfuchs.sqlite.vor-0001_objekte')).mtime.toISOString(),
      'Update: /healthz nennt den Zeitpunkt der Sicherung')
    const objekte = await holen(base, '/api/properties')
    gleich(objekte.map((o) => [o.id, o.name, o.address]), [['objekt-1', bestand.settings.houseName, bestand.settings.address]],
      'Update: der Bestand steht in Objekt 1, benannt wie das Haus')
    await fachlichePruefung(base, 'Update')
    const einstellungen = await holen(base, '/api/settings')
    gleich('houseName' in einstellungen, false, 'Update: der Hausname kommt aus dem Objekt, nicht mehr aus den Einstellungen')
  })
  dateienImOrdner(dataDir, 'Update', { 'mietfuchs.sqlite.vor-0001_objekte': true })

  // Ein zweiter Start hat nichts nachzuholen und legt keine weitere Sicherung an. Den Hinweis
  // nennt er weiter, denn niemand hat ihn weggeklickt (#180); erst danach ist er weg.
  await withServer(dataDir, async ({ base }) => {
    const bericht = await holen(base, '/healthz')
    const genannt = bericht.database?.migrated
    gleich(genannt?.backup, 'mietfuchs.sqlite.vor-0001_objekte', 'Update, zweiter Start: der Hinweis auf die Sicherung übersteht den Neustart')
    const res = await fetch(`${base}/api/database/migrated/seen`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: `${genannt?.backup}@${genannt?.at}` }),
    })
    gleich(res.status, 200, 'Update, zweiter Start: der Hinweis lässt sich wegklicken')
    gleich((await holen(base, '/healthz')).database?.migrated, null, 'Update, zweiter Start: weggeklickt ist er weg')
    await fachlichePruefung(base, 'Update, zweiter Start')
  })
  const sicherungen = fs.readdirSync(dataDir).filter((n) => n.includes('.vor-0'))
  gleich(sicherungen, ['mietfuchs.sqlite.vor-0001_objekte'], 'Update: genau eine Sicherung')
})

fall(12, 'Alte db.json hineingelegt, nachdem schon gespeichert wurde (#89)', async () => {
  // Der Weg aus #89: Beim ersten Start fragt das Cockpit nach der Update-Prüfung, beide Antworten
  // speichern die Einstellungen, und danach wird die alte Datei hineingelegt. Der Umstieg
  // unterbleibt zu Recht; gesagt werden muss es trotzdem.
  const dataDir = tempDir()
  await withServer(dataDir, async ({ base }) => {
    const res = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ updateCheck: 'off' }) })
    gleich(res.status, 200, 'die Einstellungen sind gespeichert')
  })
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestand02()))
  await withServer(dataDir, async ({ base }) => {
    const bericht = await holen(base, '/healthz')
    gleich(bericht.database?.changeover?.state, 'stale', 'der unterbliebene Umstieg hat seinen eigenen Zustand')
    enthaelt(bericht.database?.changeover?.message, 'noch nicht übernommen', 'die Meldung sagt, dass die Daten noch nicht übernommen sind')
    enthaelt(bericht.database?.changeover?.message, 'ZIP-Archiv', 'die Meldung nennt den gangbaren Weg über ein ZIP-Archiv')
    gleich(bericht.status === 'ok', false, 'der Bericht meldet, dass die Daten noch nicht übernommen sind')
    const res = await fetch(`${base}/api/units`)
    gleich(res.status, 503, 'die Datenrouten sperren, damit kein zweiter, leerer Bestand entsteht')
    gleich(fs.existsSync(path.join(dataDir, 'db.json')), true, 'die Datei bleibt, wo sie ist')
  })
})

fall(13, 'Backup mit Belegen im Posteingang und ihren Angaben (#170)', async () => {
  // Seit #170 stehen zu jedem Beleg Originalname, genaue Hochladezeit, Prüfsumme und, solange er
  // an keiner Position hängt, Objekt und Jahr in der Tabelle `uploads`. Das Backup ist ein
  // Schnappschuss der Datenbank, die Angaben müssen also mitkommen, und zwar auf die
  // Millisekunde: Die Zeit der Datei im ZIP taugt dafür nicht (zwei Sekunden, Ortszeit).
  const dataDir = tempDir()
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(bestandHeute()))
  await withServer(dataDir, async ({ base }) => {
    await umstiegGelungen(base, 'Archiv bauen')
    // Nach dem Umstieg liegt nichts in der Tabelle, und die Liste antwortet trotzdem.
    gleich((await holen(base, '/api/uploads')).length, 0, 'nach dem Umstieg ist der Belegordner leer')
    const form = new FormData()
    form.append('file', new Blob(['%PDF-Posteingang'], { type: 'application/pdf' }), 'Grundsteuer (Bescheid) 2024.pdf')
    form.append('propertyId', 'objekt-1')
    form.append('year', '2024')
    const hoch = await fetch(`${base}/api/upload`, { method: 'POST', body: form })
    gleich(hoch.status, 200, 'ein Beleg kommt in den Posteingang')
    const { file } = await jsonOf(hoch)
    const vorher = (await holen(base, '/api/uploads')).find((u) => u.file === file)
    gleich([vorher?.propertyId, vorher?.year, vorher?.originalName], ['objekt-1', 2024, 'Grundsteuer (Bescheid) 2024.pdf'], 'der Posteingang kennt Objekt, Jahr und echten Namen')
    const zip = await backupHolen(base)

    // Danach ändern, damit das Zurückspielen sichtbar wird
    const put = await fetch(`${base}/api/uploads/${encodeURIComponent(file)}`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 2020 }),
    })
    gleich(put.status, 200, 'das Jahr lässt sich ändern')
    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
    const nachher = (await holen(base, '/api/uploads')).find((u) => u.file === file)
    gleich(
      [nachher?.year, nachher?.originalName, nachher?.uploadedAt, nachher?.sha256],
      [2024, vorher?.originalName, vorher?.uploadedAt, vorher?.sha256],
      'Wiederherstellen: Jahr, Name, Hochladezeit und Prüfsumme sind die des Archivs',
    )
  })
  // Und ein zweiter Start ändert daran nichts.
  await withServer(dataDir, async ({ base }) => {
    const u = (await holen(base, '/api/uploads'))[0]
    gleich([u?.propertyId, u?.year], ['objekt-1', 2024], 'zweiter Start: der Posteingang steht unverändert da')
  })
})

fall(14, 'Backup mit offener und gebuchter Auswertung (#170)', async () => {
  // Seit der Belegbuchung steht das Ergebnis der KI in der Datenbank, mit dem Buchungsstand je
  // Zeile. Ein Backup muss beides zurückbringen, und zwar so, dass eine gebuchte Zeile gebucht und
  // eine offene offen bleibt; sonst böte die Schnellerfassung nach dem Wiederherstellen dieselbe
  // Rechnung ein zweites Mal zum Anlegen an.
  const ollama = await startFakeOllama()
  const dataDir = tempDir()
  const JSON_HEADERS = { 'content-type': 'application/json' }
  const post = (base, pfad, body) => fetch(`${base}${pfad}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) })
  let wasserId = ''
  let offenVorher = []
  try {
    await withServer(dataDir, async ({ base }) => {
      await fetch(`${base}/api/settings`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ ollamaUrl: ollama.url, ollamaModel: 'probe' }) })
      const auswerten = async (marker) => {
        const fd = new FormData()
        // Der Inhalt hängt am Kennwort (sonst gleiche Prüfsumme), die Textebene ist lang genug für „kein Scan“.
        fd.append('file', new Blob([`%PDF-1.4 Probe ${marker}`], { type: 'application/pdf' }), `${marker.toLowerCase()}.pdf`)
        fd.append('pdfText', `Rechnung ${marker}: Positionen wie aufgeführt, Betrag in Euro, zahlbar binnen 14 Tagen.`)
        return (await jsonOf(await fetch(`${base}/api/extract`, { method: 'POST', body: fd }))).assessment
      }
      const grund = await auswerten('GRUNDSTEUER')
      const wasser = await auswerten('WASSER')
      gleich([grund?.lines?.length, wasser?.lines?.length], [1, 2], 'zwei Auswertungen sind gespeichert')
      wasserId = wasser?.id ?? ''
      const decisions = [{ idx: 0, action: 'create', fields: grund?.lines?.[0]?.suggestion?.fields }]
      const vorschau = await jsonOf(await post(base, `/api/assessments/${grund?.id}/plan`, { decisions }))
      gleich((await post(base, `/api/assessments/${grund?.id}/book`, { decisions, token: vorschau.token })).status, 200, 'die Grundsteuer ist gebucht')
      // Der Stand im Archiv, ganz: die offene Auswertung mit Zeilen, Beträgen und Vorschlägen, die gebuchte und ihre Position.
      offenVorher = await holen(base, '/api/assessments?open=1')
      const gebuchtVorher = await holen(base, `/api/assessments/${grund?.id}`)
      const zip = await backupHolen(base)
      const [position] = await holen(base, '/api/costItems')
      gleich(gebuchtVorher.lines?.[0]?.costItemId, position?.id, 'die gebuchte Zeile zeigt auf die Position')
      await fetch(`${base}/api/costItems/${position?.id}`, { method: 'DELETE' })
      gleich((await holen(base, '/api/assessments?open=1')).length, 2, 'nach dem Löschen der Position sind beide Auswertungen offen')
      const antwort = await backupEinspielen(base, zip)
      gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
      gleich((await holen(base, '/api/assessments?open=1')).map((a) => a.id), [wasserId], 'Wiederherstellen: nur Wasser ist offen, wie im Archiv')
      gleich(await holen(base, '/api/assessments?open=1'), offenVorher, 'Wiederherstellen: die offene Auswertung steht mit Zeilen, Beträgen und Vorschlägen da wie im Archiv')
      const gebuchtNachher = await holen(base, `/api/assessments/${grund?.id}`)
      gleich(gebuchtNachher.lines?.map((l) => l.state), ['created'], 'Wiederherstellen: die Grundsteuer ist gebucht, wie im Archiv')
      gleich(gebuchtNachher, gebuchtVorher, 'Wiederherstellen: die gebuchte Auswertung steht da wie im Archiv')
      const positionen = await holen(base, '/api/costItems')
      gleich(positionen, [position], 'Wiederherstellen: die Position ist wieder da, genau einmal und unverändert')
      gleich([gebuchtNachher.lines?.[0]?.costItemId, gebuchtNachher.lines?.[0]?.itemDescription], [position?.id, position?.description],
        'Wiederherstellen: die gebuchte Zeile zeigt auf die wiederhergestellte Position')
    })
    await withServer(dataDir, async ({ base }) => {
      gleich((await holen(base, '/api/assessments?open=1')).map((a) => a.id), [wasserId], 'zweiter Start: die offene Auswertung steht unverändert da')
      gleich(await holen(base, '/api/assessments?open=1'), offenVorher, 'zweiter Start: Zeilen, Beträge und Vorschläge wie im Archiv')
    })
  } finally {
    ollama.stop()
  }
})

fall(15, 'Backup mit abweichendem Zeitraum und Rumpf (#208)', async () => {
  // Die eigene Heizperiode prüft Fall 17.
  const dataDir = tempDir()
  const regeln = { startMonth: 1, changes: ['2025-05'] }
  const senden = (base, pfad, method, body) => fetch(`${base}${pfad}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const pruefen = async (base, name) => {
    const [o] = await holen(base, '/api/properties')
    gleich(o?.periodRules, regeln, `${name}: der Rhythmus ist da`)
    const kosten = (await holen(base, '/api/costItems')).map((c) => [c.period, c.amountCents]).sort()
    gleich(kosten, [['2025-01', 15781], ['2025-05', 32219]], `${name}: die Grundsteuer ist nach Tagen aufgeteilt`)
    const rumpf = await holen(base, '/api/settlement/2025-01')
    gleich([rumpf.period?.label, rumpf.deadline, rumpf.statements?.[0]?.prepaymentCents], ['01.01.–30.04.2025', '2026-04-30', 70000], `${name}: der Rumpf rechnet mit der neu erfassten Jahreskorrektur`)
    gleich((await fetch(`${base}/api/settlement/2025`)).status, 404, `${name}: die nackte Jahreszahl gibt es für dieses Objekt nicht`)
  }
  await withServer(dataDir, async ({ base }) => {
    const unit = await jsonOf(await senden(base, '/api/units', 'POST', { name: 'EG', areaM2: 60, participates: true }))
    const mieter = await jsonOf(await senden(base, '/api/tenancies', 'POST', {
      unitId: unit.id, tenantName: 'Müller', persons: 1, start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: { '2025-01': 220000 },
    }))
    await senden(base, '/api/costItems', 'POST', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 48000, key: 'area', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })
    const [objekt] = await holen(base, '/api/properties')
    const vorschau = await jsonOf(await senden(base, `/api/properties/${objekt.id}/period/preview`, 'POST', { rules: regeln }))
    gleich(vorschau.newShort?.map((p) => p.label), ['01.01.–30.04.2025'], 'Wechsel: die Vorschau nennt den Rumpf')
    const ohne = await senden(base, `/api/properties/${objekt.id}/period`, 'PUT', { rules: regeln, answers: { token: vorschau.token } })
    gleich(ohne.status, 409, 'Wechsel: ohne die neu erfasste Jahreskorrektur wird nicht gespeichert')
    const mit = await senden(base, `/api/properties/${objekt.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: vorschau.token, overrides: { [mieter.id]: { '2025-01': 70000, '2025-05': null } } } })
    gleich(mit.status, 200, 'Wechsel: mit Antworten gespeichert')
    await pruefen(base, 'vor dem Backup')
    const zip = await backupHolen(base)
    await senden(base, '/api/units', 'POST', { name: 'Nach dem Backup', areaM2: 10, participates: true })
    gleich((await holen(base, '/api/units')).length, 2, 'Wiederherstellen: vorher sind es zwei Wohnungen')
    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
    gleich((await holen(base, '/api/units')).length, 1, 'Wiederherstellen: der Stand des Archivs gilt')
    await pruefen(base, 'nach dem Wiederherstellen')
  })
  await withServer(dataDir, async ({ base }) => {
    await pruefen(base, 'nach dem Neustart')
  })
})

fall(16, 'Datenbank von 0.10.1 mit Kostenpositionen in fünf Jahren, Update auf Zeiträume (#208)', async () => {
  // Der Weg der meisten Nutzer nach diesem Release: Die Datenbank steht auf 0013, und die neue
  // Version zieht `year` auf `period` um (0014/0015) und legt die Spalten aus 0016/0017 an. Jede
  // Zahl muss bleiben, wie die Berechnung sie vorher ergab.
  const { applyMigrations, connect, loadMigrations } = await import('../server/src/db/client.ts')
  const { migrateLegacy, straightenForDatabase } = await import('../server/src/legacy/migrate.ts')
  const { writeStock } = await import('../server/src/legacy/write.ts')
  const { computeSettlement } = await import('../server/src/calc.ts')
  const { snapshotFromDb } = await import('../server/src/snapshot.ts')
  const dataDir = tempDir()
  const connection = await connect(path.join(dataDir, 'mietfuchs.sqlite'))
  const migrations = await loadMigrations()
  const bis = migrations.findIndex((m) => m.tag === '0014_zeitraum')
  if (bis < 0) return fail('Schritt 0014_zeitraum fehlt')
  applyMigrations(connection, migrations.slice(0, 1))
  const gerade = straightenForDatabase(migrateLegacy(/** @type {any} */ (bestandFuenfJahre())))
  await writeStock(connection.db, gerade)
  applyMigrations(connection, migrations.slice(0, bis))
  connection.close()

  const jahre = [2021, 2022, 2023, 2024, 2025]
  const zeilen = (s) => (s.statements ?? []).map((st) => [st.tenancyId, st.totalShareCents, st.prepaymentCents, st.balanceCents]).sort()
  const vorher = Object.fromEntries(jahre.map((y) => [y, zeilen(computeSettlement(snapshotFromDb(gerade, y)))]))
  await withServer(dataDir, async ({ base }) => {
    const kosten = await holen(base, '/api/costItems')
    gleich([...new Set(kosten.map((c) => c.period))].sort(), jahre.map((y) => `${y}-01`), 'Update: jede Position trägt den Kalenderzeitraum ihres Jahres')
    gleich(kosten.every((c) => c.year === Number(String(c.period).slice(0, 4))), true, 'Update: ein Tab von vor dem Update liest weiter das Jahr')
    for (const y of jahre) {
      const s = await holen(base, `/api/settlement/${y}`)
      gleich(zeilen(s), vorher[y], `Update: Abrechnung ${y} auf den Cent wie vorher`)
      gleich([s.period?.key, s.deadline], [`${y}-01`, `${y + 1}-12-31`], `Update: Abrechnung ${y} mit Zeitraum und Frist`)
    }
    const mieter = await holen(base, '/api/tenancies')
    // Beim Kalenderobjekt nennt die Route die Jahreskorrektur nach Jahreszahl, für Tabs von vor dem
    // Update (Durchsicht von #222, M1); gespeichert ist sie unter dem Zeitraum 2023-01, und die
    // Abrechnung 2023 oben rechnet mit ihr.
    gleich(mieter.find((t) => t.id === 't1')?.prepaymentOverrides, { 2023: 170000 }, 'Update: die Jahreskorrektur ist da')
  })
  dateienImOrdner(dataDir, 'Update', { 'mietfuchs.sqlite.vor-0014_zeitraum': true })
})

fall(17, 'Backup mit eigener Heizperiode und getrennter Heizkostenabrechnung (#217)', async () => {
  // Entwurf 5.9: Heizperiode, Spanne nach Weg d, Heizstaffel und abgeschlossene Heizkostenabrechnung
  // überstehen Backup, Wiederherstellen und Neustart, und jede Zahl bleibt.
  const dataDir = tempDir()
  const senden = (base, pfad, method, body) => fetch(`${base}${pfad}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  let anlageId = ''
  const pruefen = async (base, name) => {
    const [anlage] = await holen(base, '/api/heating-plants')
    gleich([anlage?.periodStartMonth, anlage?.separateSpans], [5, [{ from: '2025-05', until: null }]], `${name}: Heizperiode und Spanne`)
    const heiz = await holen(base, `/api/heating-settlement/${anlageId}/2025-05`)
    gleich([heiz.deadline, heiz.statements?.[0]?.prepaymentCents, heiz.closed !== null], ['2027-04-30', 147600, true], `${name}: Heizkostenabrechnung 2025/2026 abgeschlossen, 12 · 123 € angerechnet`)
    const p2026 = await holen(base, '/api/settlement/2026')
    gleich(p2026.separateHeating?.map((h) => h.period.key), ['2025-05'], `${name}: die Abrechnung 2026 enthält die Heizkosten nicht`)
    const [mieter] = await holen(base, '/api/tenancies')
    gleich(mieter?.heatingPrepayments, [{ from: '2025-05', monthlyCents: 12300 }], `${name}: die Heizstaffel ist da`)
  }
  await withServer(dataDir, async ({ base }) => {
    const unit = await jsonOf(await senden(base, '/api/units', 'POST', { name: 'EG', areaM2: 60, participates: true }))
    const mieter = await jsonOf(await senden(base, '/api/tenancies', 'POST', { unitId: unit.id, tenantName: 'Müller', persons: 1, start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 30000 }] }))
    const { plant } = await jsonOf(await senden(base, '/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    anlageId = plant.id
    // Jede Vorschau trägt eine Marke; geschrieben wird nur mit ihr.
    const marke = async (pfad, body) => (await jsonOf(await senden(base, pfad, 'POST', body))).token
    const regeln = { rules: { startMonth: 5, changes: [] } }
    const zeitraum = await marke(`/api/heating-plants/${plant.id}/period/preview`, regeln)
    gleich((await senden(base, `/api/heating-plants/${plant.id}/period`, 'PUT', { ...regeln, answers: { understood: true, token: zeitraum } })).status, 200, 'Heizperiode Mai bis April')
    const getrennt = await marke(`/api/heating-plants/${plant.id}/separate/preview`, { separate: true, month: '2025-05' })
    const ein = await senden(base, `/api/heating-plants/${plant.id}/separate`, 'PUT', { separate: true, month: '2025-05', answers: { understood: true, steps: { [mieter.id]: { '2025-05': 12300 } }, token: getrennt } })
    gleich(ein.status, 200, 'Weg d ab 05/2025')
    await senden(base, '/api/costItems', 'POST', { period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst 2025/2026', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 })
    gleich((await senden(base, `/api/heating-settlement/${plant.id}/2025-05/close`, 'POST', {})).status, 201, 'Heizkostenabrechnung abgeschlossen')
    await pruefen(base, 'vor dem Backup')
    const zip = await backupHolen(base)
    await senden(base, '/api/units', 'POST', { name: 'Nach dem Backup', areaM2: 10, participates: true })
    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Wiederherstellen: die Route nimmt das Archiv an')
    gleich((await holen(base, '/api/units')).length, 1, 'Wiederherstellen: der Stand des Archivs gilt')
    await pruefen(base, 'nach dem Wiederherstellen')
  })
  await withServer(dataDir, async ({ base }) => {
    await pruefen(base, 'nach dem Neustart')
  })
})

fall(18, 'Datenbank von 0.13 mit aufgeteilten Rechnungen, Update auf Quellen (#455)', async () => {
  // Der Weg jedes Nutzers von 0.13 auf 0.14: Die Datenbank steht auf 0076, und der Datenschritt zu 0077 gibt den Teilen
  // einer aufgeteilten Rechnung ihre Quelle. Die Zeilen stehen roh da, wie 0.13.1 sie schrieb (Werte wie in
  // data-step-quellrechnung.test.ts): eine Versicherung über Juli bis Juni, in 0.13.1 aufgeteilt in zwei Teile, und
  // eine zweimal erfasste Müllrechnung ohne Leistungszeitraum. Nur die Teile bekommen eine Quelle, keine Zahl bewegt sich.
  const { applyMigrations, connect, loadMigrations } = await import('../server/src/db/client.ts')
  const { databaseFile } = await import('../server/src/db/open.ts')
  const dataDir = tempDir()
  const connection = await connect(databaseFile(dataDir))
  const migrations = await loadMigrations()
  const bis = migrations.findIndex((m) => m.tag === '0077_quellrechnung')
  if (bis < 0) return fail('Schritt 0077_quellrechnung fehlt')
  applyMigrations(connection, migrations.slice(0, bis))
  const wert = (v) => (typeof v === 'number' ? String(v) : `'${String(v).split("'").join("''")}'`)
  const zeile = (tabelle, z) => connection.exec(`INSERT INTO ${tabelle} (${Object.keys(z).map((k) => `"${k}"`).join(', ')}) VALUES (${Object.values(z).map(wert).join(', ')})`)
  for (const id of ['u1', 'u2']) zeile('units', { id, property_id: 'objekt-1', name: id, area_m2: 50, participates: 1 })
  const versicherung = { property_id: 'objekt-1', category: 'Sach- und Haftpflichtversicherung', key: 'area', service_from: '2024-07-01', service_to: '2025-06-30', participants_limited: 0 }
  zeile('cost_items', { ...versicherung, id: 'vs-1', period: '2024-01', description: 'Versicherung (anteilig 01.07.–31.12.2024)', amount_cents: 60493 })
  zeile('cost_items', { ...versicherung, id: 'vs-2', period: '2025-01', description: 'Versicherung (anteilig 01.01.–30.06.2025)', amount_cents: 59507 })
  for (const id of ['muell-1', 'muell-2']) {
    zeile('cost_items', { id, property_id: 'objekt-1', period: '2025-01', category: 'Müllbeseitigung', description: 'Müll 2025', amount_cents: 30000, key: 'area', participants_limited: 0 })
  }
  connection.close()

  await withServer(dataDir, async ({ base }) => {
    const kosten = await holen(base, '/api/costItems')
    const quelle = (id) => kosten.find((c) => c.id === id)?.sourceId ?? null
    gleich([quelle('vs-1'), quelle('vs-2')], ['vs-1', 'vs-1'], 'Update: beide Teile der Versicherung tragen eine Quelle')
    gleich([quelle('muell-1'), quelle('muell-2')], [null, null], 'Update: die zweimal erfasste Rechnung bleibt zwei Rechnungen')
    gleich(kosten.map((c) => [c.id, c.period, c.amountCents]).sort(), [
      ['muell-1', '2025-01', 30000], ['muell-2', '2025-01', 30000], ['vs-1', '2024-01', 60493], ['vs-2', '2025-01', 59507],
    ], 'Update: jede Position steht mit Zeitraum und Betrag wie vorher da')
    const summe = async (zeitraum) => (await holen(base, `/api/settlement/${zeitraum}`)).totalCostsCents
    gleich([await summe('2024-01'), await summe('2025-01')], [60493, 119507], 'Update: die Abrechnungen rechnen dieselben Kosten')
  })
  dateienImOrdner(dataDir, 'Update', { 'mietfuchs.sqlite.vor-0077_quellrechnung': true })
  await withServer(dataDir, async ({ base }) => {
    const kosten = await holen(base, '/api/costItems')
    gleich(kosten.filter((c) => c.sourceId).map((c) => c.id).sort(), ['vs-1', 'vs-2'], 'zweiter Start: die Quelle bleibt, keine kommt hinzu')
  })
})

// Anmeldung (#528, Stufe A): Wer Mietfuchs schon im Netz betreibt, wird nach dem Update nicht ausgesperrt; ein neuer
// Datenordner im Netz verlangt das Passwort von Anfang an. Zugang und Code gehen nie ins Backup.
const IM_NETZ = { NKA_HOST: '0.0.0.0' }
const codeIn = (dataDir) => fs.readFileSync(path.join(dataDir, 'einrichtungscode.txt'), 'utf8').trim()
const einrichten = async (base, dataDir, password = 'ein langes Passwort im Praxislauf') => {
  const res = await fetch(`${base}/api/auth/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: codeIn(dataDir), password }) })
  return { status: res.status, cookie: (res.headers.get('set-cookie') ?? '').split(';')[0] }
}

fall(19, 'Anmeldung: alter Bestand im Netz bleibt offen mit Hinweis, neuer Ordner startet in der Einrichtung (#528)', async () => {
  // Ein Bestand einer frühen Fassung (db.json aus 0.2), jetzt im Netz gestartet
  const alt = tempDir()
  fs.writeFileSync(path.join(alt, 'db.json'), JSON.stringify(bestand02()))
  await withServer(alt, async ({ base, log }) => {
    await umstiegGelungen(base, 'im Netz')
    const zugang = await holen(base, '/api/auth')
    gleich([zugang.mode, zugang.required], ['transition', false], 'alter Bestand im Netz: Übergang, keine Anmeldung nötig')
    gleich((await fetch(`${base}/api/units`)).status, 200, 'alter Bestand im Netz: die Daten sind ohne Anmeldung lesbar wie bisher')
    enthaelt(log(), 'Ab Version 1.0.0-rc.1, der ersten Testversion von 1.0, verlangt Mietfuchs hier ein Passwort.', 'alter Bestand im Netz: das Protokoll nennt die Pflicht ab 1.0.0-rc.1')
    enthaelt(log(), `Einrichtungscode zum Festlegen eines Passworts: ${codeIn(alt)}`, 'alter Bestand im Netz: das Protokoll nennt den Code')
    gleich(fs.existsSync(path.join(alt, 'zugang.json')), false, 'alter Bestand im Netz: es wird nichts entschieden (keine zugang.json)')
  }, IM_NETZ)
  // Ein zweiter Start im Netz entscheidet ebenso wenig: weiter Übergang, weiter keine zugang.json
  await withServer(alt, async ({ base }) => {
    gleich((await holen(base, '/api/auth')).mode, 'transition', 'alter Bestand, zweiter Start im Netz: weiter im Übergang')
    gleich(fs.existsSync(path.join(alt, 'zugang.json')), false, 'alter Bestand, zweiter Start im Netz: weiter keine zugang.json')
  }, IM_NETZ)
  // Derselbe Bestand, inzwischen in der Datenbank, wieder lokal: nichts davon
  await withServer(alt, async ({ base }) => {
    gleich((await holen(base, '/api/auth')).mode, 'none', 'lokal: keine Anmeldung, kein Hinweis')
    gleich(fs.existsSync(path.join(alt, 'einrichtungscode.txt')), false, 'lokal: kein Code')
  })

  // Ein neuer Ordner im Netz: Einrichtung, dann Passwort, Backup ohne Zugang
  const neu = tempDir()
  /** @type {Buffer | null} */
  let zip = null
  await withServer(neu, async ({ base, log }) => {
    const zugang = await holen(base, '/api/auth')
    gleich([zugang.mode, zugang.required], ['setup', true], 'neuer Ordner im Netz: Einrichtung verlangt')
    gleich((await fetch(`${base}/api/units`)).status, 401, 'neuer Ordner im Netz: ohne Passwort keine Daten')
    enthaelt(log(), `Einrichtungscode: ${codeIn(neu)}`, 'neuer Ordner im Netz: Code im Protokoll')
    const { status, cookie } = await einrichten(base, neu)
    gleich(status, 200, 'neuer Ordner im Netz: Passwort mit dem Code festgelegt')
    const angelegt = await fetch(`${base}/api/units`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ name: 'EG', areaM2: 50, participates: true }) })
    gleich(angelegt.status, 201, 'mit Sitzung lässt sich anlegen')
    const backup = await fetch(`${base}/api/backup`, { headers: { cookie } })
    zip = Buffer.from(await backup.arrayBuffer())
    const namen = new AdmZip(zip).getEntries().map((e) => e.entryName)
    gleich(namen.filter((n) => /zugang|einrichtungscode/.test(n)), [], 'das Backup enthält weder Zugang noch Code')
  }, IM_NETZ)
  // Wiederherstellen auf einem frischen Ordner im Netz: dort gilt dessen Einrichtung mit eigenem Code
  const anderer = tempDir()
  await withServer(anderer, async ({ base }) => {
    const { cookie } = await einrichten(base, anderer, 'ein anderes langes Passwort')
    const fd = new FormData()
    fd.append('file', new Blob([/** @type {Buffer} */ (zip)], { type: 'application/zip' }), 'backup.zip')
    const res = await fetch(`${base}/api/restore`, { method: 'POST', body: fd, headers: { cookie } })
    gleich(res.status, 200, 'Wiederherstellen auf dem anderen Ordner gelingt')
    gleich((await jsonOf(await fetch(`${base}/api/units`, { headers: { cookie } }))).map((u) => u.name), ['EG'], 'der Bestand ist da')
    const ohne = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'ein langes Passwort im Praxislauf' }) })
    gleich(ohne.status, 401, 'das Passwort des alten Rechners gilt dort nicht')
  }, IM_NETZ)
})

fall(20, 'Backup mit Kautionsbuchungen und einer Verrechnung als Zahlung (#228)', async () => {
  // Eine Kaution in Raten, Zinsen, eine Verrechnung mit Mietrückstand (legt eine gebundene Zahlung an) und der Einbehalt
  // am Mietverhältnis. Nach Backup, einer Änderung und Wiederherstellen sind Buchungen, Zahlung, Verweis und Einbehalt
  // wieder da, und die Zahlung ist weiter gebunden.
  const dataDir = tempDir()
  const senden = (base, pfad, method, body) => fetch(`${base}${pfad}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  await withServer(dataDir, async ({ base }) => {
    const unit = await jsonOf(await senden(base, '/api/units', 'POST', { name: 'EG', areaM2: 80, participates: true }))
    const tenancy = await jsonOf(await senden(base, '/api/tenancies', 'POST', {
      unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2024-01-01', end: '2025-12-31', depositCents: 240000,
      prepayments: [{ from: '2024-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 80000 }],
    }))
    for (const [date, kind, amountCents] of [['2024-01-05', 'received', 80000], ['2024-02-05', 'received', 80000], ['2024-03-05', 'received', 80000], ['2025-12-31', 'interest', 1234]]) {
      gleich((await senden(base, '/api/deposit-entries', 'POST', { tenancyId: tenancy.id, date, kind, amountCents })).status, 201, `Kaution: ${kind} am ${date} gebucht`)
    }
    const verrechnet = await jsonOf(await senden(base, '/api/deposit-entries', 'POST', { tenancyId: tenancy.id, date: '2026-01-20', kind: 'applied', purpose: 'rent', amountCents: 95000 }))
    gleich(typeof verrechnet.paymentId, 'string', 'Kaution: die Verrechnung mit Mietrückstand legt eine Zahlung an')
    gleich((await senden(base, `/api/tenancies/${tenancy.id}`, 'PUT', { depositHoldCents: 30000, depositHoldNote: 'Nebenkosten 2025' })).status, 200, 'Kaution: Einbehalt gespeichert')
    const vorher = { buchungen: await holen(base, '/api/deposit-entries'), zahlungen: await holen(base, '/api/payments') }
    const zip = await backupHolen(base)

    await senden(base, `/api/deposit-entries/${verrechnet.id}`, 'DELETE')
    gleich((await holen(base, '/api/payments')).length, 0, 'Kaution: mit der Verrechnung ist die Zahlung weg')

    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Kaution: die Route nimmt das Archiv an')
    gleich(await holen(base, '/api/deposit-entries'), vorher.buchungen, 'Kaution: die Buchungen kommen samt Verweis zurück')
    gleich(await holen(base, '/api/payments'), vorher.zahlungen, 'Kaution: die gebundene Zahlung kommt zurück und ist gekennzeichnet')
    const t = (await holen(base, '/api/tenancies')).find((x) => x.id === tenancy.id)
    gleich([t?.depositHoldCents, t?.depositHoldNote], [30000, 'Nebenkosten 2025'], 'Kaution: der Einbehalt kommt zurück')
    const gesperrt = await senden(base, `/api/payments/${verrechnet.paymentId}`, 'PUT', { amountCents: 1 })
    gleich(gesperrt.status, 409, 'Kaution: die Zahlung ist nach dem Wiederherstellen weiter gebunden')
  })
})

fall(21, 'Backup mit eingelesenem Kontoauszug, einer gebuchten Miete und einer Kaution (#188)', async () => {
  // Ein erfundener Juni-Auszug auf ein Mischkonto, eine Miete als Zahlung und ein Eingang als Kaution gebucht. Nach
  // Backup, Zurücknehmen der Zuordnungen und Wiederherstellen sind Konto, Import, Tage, Umsätze und beide Zuordnungen
  // wieder da, und der Umsatz ist weiter erledigt.
  const dataDir = tempDir()
  const senden = (base, pfad, method, body) => fetch(`${base}${pfad}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const datei = fs.readFileSync(path.join(import.meta.dirname, '..', 'server', 'test', 'fixtures', 'camt', 'kontoauszug-juni.xml'))
  const formular = (felder) => {
    const fd = new FormData()
    fd.append('statement', new Blob([datei]), 'juni.xml')
    for (const [k, v] of Object.entries(felder)) fd.append(k, v)
    return fd
  }
  await withServer(dataDir, async ({ base }) => {
    const unit = await jsonOf(await senden(base, '/api/units', 'POST', { name: 'EG', areaM2: 80, participates: true }))
    const tenancy = await jsonOf(await senden(base, '/api/tenancies', 'POST', {
      unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2025-01-01', iban: 'DE02120300000000202051',
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }],
    }))
    const antworten = JSON.stringify([{ type: 'account', iban: 'DE89370400440532013000', accept: true }])
    const vorschau = await jsonOf(await fetch(`${base}/api/bank/import/plan`, { method: 'POST', body: formular({ decisions: antworten }) }))
    gleich(vorschau.sentence, '2 Umsätze übernommen.', 'Kontoauszug: die Vorschau nennt zwei Umsätze der Vermietung')
    gleich((await fetch(`${base}/api/bank/import`, { method: 'POST', body: formular({ decisions: antworten, token: vorschau.token }) })).status, 200, 'Kontoauszug: eingelesen')
    const [miete, kaution] = await holen(base, '/api/bank/transactions?state=open')
    const entscheidungen = [
      { transactionId: miete.id, parts: [{ tenancyId: tenancy.id, amountCents: miete.openCents, target: { type: 'newPayment', kind: 'rent' } }] },
      { transactionId: kaution.id, parts: [{ tenancyId: tenancy.id, amountCents: kaution.openCents, target: { type: 'deposit', kind: 'received' } }] },
    ]
    const plan = await jsonOf(await senden(base, '/api/bank/links/plan', 'POST', { decisions: entscheidungen }))
    gleich(plan.problems, [], 'Kontoauszug: der Buchungslauf hat keine Probleme')
    gleich((await senden(base, '/api/bank/links', 'POST', { decisions: entscheidungen, token: plan.token })).status, 200, 'Kontoauszug: gebucht')
    const vorher = { erledigt: await holen(base, '/api/bank/transactions?state=done'), konten: await holen(base, '/api/bank/accounts'), zahlungen: await holen(base, '/api/payments'), kaution: await holen(base, '/api/deposit-entries') }
    gleich(vorher.erledigt.length, 2, 'Kontoauszug: beide Umsätze sind erledigt')
    const zip = await backupHolen(base)

    for (const t of vorher.erledigt) for (const l of t.links) await senden(base, `/api/bank/links/${l.id}?payment=delete`, 'DELETE')
    gleich((await holen(base, '/api/bank/transactions?state=open')).length, 2, 'Kontoauszug: nach dem Lösen wieder offen')

    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Kontoauszug: die Route nimmt das Archiv an')
    gleich(await holen(base, '/api/bank/transactions?state=done'), vorher.erledigt, 'Kontoauszug: Umsätze und Zuordnungen kommen zurück')
    gleich(await holen(base, '/api/bank/accounts'), vorher.konten, 'Kontoauszug: Konto, Import und Lückenlosigkeit kommen zurück')
    gleich(await holen(base, '/api/payments'), vorher.zahlungen, 'Kontoauszug: die Zahlung kommt zurück, mit Vermerk')
    gleich(await holen(base, '/api/deposit-entries'), vorher.kaution, 'Kontoauszug: die Kautionsbuchung kommt zurück')
  })
})

// ---------- Dokumentenablage (#802) ----------

const PDF = Buffer.from('%PDF-1.4\n%Mietvertrag\n')
const jsonSenden = (base, pfad, method, body) => fetch(`${base}${pfad}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
async function dokumentAblegen(base, felder) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(felder)) fd.append(k, v)
  fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'Mietvertrag.pdf')
  return jsonOf(await fetch(`${base}/api/documents`, { method: 'POST', body: fd }))
}
// Die Sperre nach § 14b UStG entsteht nur an einer eigenen Rechnung; hier wird sie wie in api-dokumente.test.ts gesetzt,
// über eine zweite Verbindung, die auf die Sperren des Servers wartet.
async function sperren(dataDir, id) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(path.join(dataDir, 'mietfuchs.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    db.prepare("UPDATE documents SET locked_until = '2099-12-31', lock_rule = 'ustg.invoice-retention-years' WHERE id = ?").run(id)
  } finally {
    db.close()
  }
}

fall(22, 'Backup von vor 0.22, ohne Dokumente (#802)', async () => {
  // Eine Datenbank auf dem Stand vor der Migration der Dokumente, mit Bestand, als Archiv eingespielt: Sie wird beim
  // Einspielen weitergeführt, der Bestand kommt an, und die Ablage ist leer statt kaputt.
  const { applyMigrations, connect, loadMigrations } = await import('../server/src/db/client.ts')
  const { migrateLegacy, straightenForDatabase } = await import('../server/src/legacy/migrate.ts')
  const { writeStock } = await import('../server/src/legacy/write.ts')
  const quelle = tempDir()
  const datei = path.join(quelle, 'mietfuchs.sqlite')
  const connection = await connect(datei)
  const alle = await loadMigrations()
  const bis = alle.findIndex((m) => m.tag.includes('dokumente'))
  if (bis < 1) {
    fail('Backup vor 0.22: die Migration der Dokumente ist nicht zu finden')
    connection.close()
    return
  }
  const [baseline] = alle
  applyMigrations(connection, [baseline])
  await writeStock(connection.db, straightenForDatabase(migrateLegacy(/** @type {any} */ (bestandHeute()))))
  applyMigrations(connection, alle.slice(0, bis))
  connection.close()
  const archiv = new AdmZip()
  archiv.addFile('mietfuchs.sqlite', fs.readFileSync(datei))

  await withServer(tempDir(), async ({ base, dataDir }) => {
    const antwort = await backupEinspielen(base, archiv.toBuffer())
    gleich(antwort.status, 200, 'Backup vor 0.22: die Route nimmt das Archiv an')
    gleich((await holen(base, '/api/units')).map((u) => u.name).sort(), ['EG', 'OG'], 'Backup vor 0.22: der Bestand ist da')
    gleich(await holen(base, '/api/documents'), [], 'Backup vor 0.22: die Ablage ist leer und antwortet')
    const neu = await dokumentAblegen(base, { kind: 'mietvertrag', date: '2024-01-01', title: 'Mietvertrag' })
    gleich(typeof neu.id, 'string', 'Backup vor 0.22: danach lässt sich ein Dokument ablegen')
    gleich(fs.readdirSync(path.join(dataDir, 'dokumente')).length, 1, 'Backup vor 0.22: die Datei liegt unter „dokumente“')
  })
})

fall(23, 'Backup mit Dokumenten, einer Notiz und einem gesperrten Dokument (#802)', async () => {
  // Abgelegt, gesichert, gelöscht und eingespielt: Zeilen, Dateien und die Sperre kommen zurück, und das gesperrte
  // Dokument lässt sich danach weiter nicht löschen.
  const dataDir = tempDir()
  await withServer(dataDir, async ({ base }) => {
    const unit = await jsonOf(await jsonSenden(base, '/api/units', 'POST', { name: 'EG', areaM2: 80, participates: true }))
    const tenancy = await jsonOf(await jsonSenden(base, '/api/tenancies', 'POST', {
      unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2024-01-01',
      prepayments: [{ from: '2024-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 70000 }],
    }))
    const vertrag = await dokumentAblegen(base, { kind: 'mietvertrag', date: '2023-12-15', title: 'Mietvertrag', tenancyId: tenancy.id })
    const rechnung = await dokumentAblegen(base, { kind: 'sonstiges', date: '2025-03-01', title: 'Rechnung Garage' })
    const notiz = await jsonOf(await jsonSenden(base, '/api/documents', 'POST', { kind: 'notiz', date: '2025-04-01', title: 'Absprache', text: 'Fenster zieht', unitId: unit.id }))
    gleich([vertrag.id, rechnung.id, notiz.id].every((x) => typeof x === 'string'), true, 'Backup mit Dokumenten: drei abgelegt')
    await sperren(dataDir, rechnung.id)
    const vorher = await holen(base, '/api/documents')
    const zip = await backupHolen(base)
    const namen = new AdmZip(zip).getEntries().map((e) => e.entryName)
    gleich(namen.filter((n) => n.startsWith('dokumente/')).length, 2, 'Backup mit Dokumenten: beide Dateien sind im Archiv')

    gleich((await jsonSenden(base, `/api/documents/${vertrag.id}?confirm=1`, 'DELETE')).status, 200, 'Backup mit Dokumenten: der Vertrag lässt sich löschen')
    gleich((await jsonSenden(base, `/api/documents/${notiz.id}?confirm=1`, 'DELETE')).status, 200, 'Backup mit Dokumenten: die Notiz lässt sich löschen')

    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'Backup mit Dokumenten: die Route nimmt das Archiv an')
    gleich(await holen(base, '/api/documents'), vorher, 'Backup mit Dokumenten: alle drei kommen zurück, mit Bezug und Sperre')
    const datei = Buffer.from(await (await fetch(`${base}/api/documents/${vertrag.id}/file`)).arrayBuffer())
    gleich(datei.equals(PDF), true, 'Backup mit Dokumenten: die Datei des Vertrags ist unverändert')
    gleich((await jsonSenden(base, `/api/documents/${rechnung.id}?confirm=1`, 'DELETE')).status, 409, 'Backup mit Dokumenten: das gesperrte bleibt gesperrt')
  })
})

fall(24, 'Vorversion von vor der Sperre eines Dokuments (#802)', async () => {
  // Eine automatische Vorversion, entstanden bevor das Dokument gesperrt wurde, wird eingespielt. Die Sperre gilt weiter:
  // Sie folgt aus dem Gesetz, nicht aus dem Stand, zu dem man zurückkehrt.
  const { PRIOR_DIR, priorVersionName } = await import('../server/src/db/priorVersions.ts')
  const dataDir = tempDir()
  await withServer(dataDir, async ({ base }) => {
    const rechnung = await dokumentAblegen(base, { kind: 'sonstiges', date: '2025-03-01', title: 'Rechnung Garage' })
    const name = priorVersionName(new Date(Date.now() - 24 * 60 * 60 * 1000))
    fs.mkdirSync(path.join(dataDir, PRIOR_DIR), { recursive: true })
    const ziel = path.join(dataDir, PRIOR_DIR, name)
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(path.join(dataDir, 'mietfuchs.sqlite'))
    try {
      db.exec('PRAGMA busy_timeout = 5000')
      db.exec(`VACUUM INTO '${ziel.replaceAll("'", "''")}'`)
    } finally {
      db.close()
    }
    await sperren(dataDir, rechnung.id)
    const vorschau = await jsonOf(await jsonSenden(base, `/api/prior-versions/${encodeURIComponent(name)}/restore/preview`, 'POST', {}))
    gleich(vorschau.refusals, [], 'Vorversion: die Vorschau erlaubt das Einspielen')
    const antwort = await jsonSenden(base, `/api/prior-versions/${encodeURIComponent(name)}/restore`, 'POST', { token: vorschau.token })
    gleich(antwort.status, 200, 'Vorversion: eingespielt')
    const [nachher] = await holen(base, '/api/documents')
    gleich(nachher?.lockedUntil, '2099-12-31', 'Vorversion: die Sperre steht weiter am Dokument')
    gleich((await jsonSenden(base, `/api/documents/${rechnung.id}?confirm=1`, 'DELETE')).status, 409, 'Vorversion: das Dokument lässt sich weiter nicht löschen')
  })
})

fall(25, 'Backup mit ausgestellter E-Rechnung (#316)', async () => {
  // Integrationsdurchsicht Daten S1-10, 1: Die E-Rechnung liegt als XML in `dokumente/`. Ein Backup danach ließ sich
  // nicht einspielen („ungültiger Eintrag“). Abgeschlossen, gesichert und auf einem frischen Ordner eingespielt: Zeile,
  // Datei und Sperre kommen mit, die Rechnung im Archiv bleibt eine.
  const quelle = tempDir()
  const env = { NKA_TEST_TODAY: '2027-01-15' }
  let zip = Buffer.alloc(0)
  /** @type {any[]} */
  let erwartet = []
  await withServer(quelle, async ({ base }) => {
    gleich((await jsonSenden(base, '/api/settings', 'PUT', { vatStatus: [{ from: '2025-01-01', status: 'regular' }], landlordName: 'Erna Eigen', landlordAddress: 'Lindenweg 2, 12345 Musterstadt', taxNumber: '12/345/67890' })).status, 200, 'E-Rechnung: Einstellungen')
    const [objekt] = await holen(base, '/api/properties')
    gleich((await jsonSenden(base, `/api/properties/${objekt.id}`, 'PUT', { ...objekt, address: 'Hauptstr. 5, 12345 Musterstadt' })).status, 200, 'E-Rechnung: Anschrift des Objekts')
    const laden = await jsonOf(await jsonSenden(base, '/api/units', 'POST', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }))
    const mieter = await jsonOf(await jsonSenden(base, '/api/tenancies', 'POST', {
      unitId: laden.id, tenantName: 'Bäckerei Korn GmbH', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [],
      vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'gross', optedAreaM2: null, endReason: null, consentOn: null }],
      prepaymentInvoiced: [{ from: '2025-01', answer: 'yes' }],
    }))
    gleich((await jsonSenden(base, `/api/tenancies/${mieter.id}/vat-convert`, 'PUT', { from: '2025-01' })).status, 200, 'E-Rechnung: Umstieg auf netto')
    gleich((await jsonSenden(base, '/api/costItems', 'POST', { period: '2025-01', category: 'Hauswart', description: 'Hauswart', amountCents: 476000, key: 'area', inputVatCents: 76000 })).status, 201, 'E-Rechnung: Kostenposition')
    const abschluss = await jsonSenden(base, '/api/settlement/2025/close', 'POST', {})
    gleich(abschluss.status, 201, 'E-Rechnung: abgeschlossen')
    gleich((await jsonOf(abschluss)).invoices?.issued?.length, 1, 'E-Rechnung: eine Rechnung ausgestellt')
    erwartet = (await holen(base, '/api/documents')).filter((d) => d.kind === 'e-rechnung')
    gleich(erwartet.length, 1, 'E-Rechnung: als Dokument abgelegt')
    zip = await backupHolen(base)
  }, env)
  const ziel = tempDir()
  await withServer(ziel, async ({ base }) => {
    const antwort = await backupEinspielen(base, zip)
    gleich(antwort.status, 200, 'E-Rechnung: das Backup lässt sich einspielen')
    const docs = (await holen(base, '/api/documents')).filter((d) => d.kind === 'e-rechnung')
    gleich(docs.map((d) => [d.id, d.file, d.lockedUntil]), erwartet.map((d) => [d.id, d.file, d.lockedUntil]), 'E-Rechnung: Zeile mit Sperre ist da')
    gleich(fs.existsSync(path.join(ziel, 'dokumente', erwartet[0].file)), true, 'E-Rechnung: die XML liegt im Ordner')
    gleich((await jsonSenden(base, `/api/documents/${erwartet[0].id}?confirm=1`, 'DELETE')).status, 409, 'E-Rechnung: bleibt gesperrt')
  }, env)
})

// ---------- Lauf ----------

// **Eine leere Auswahl ist ein Abbruch und kein stiller Erfolg.** Ohne diese Zeilen meldete
// `--nur 99` „Alle Prüfungen bestanden.“ und einen Rückgabewert von 0, obwohl es den Fall 99 gar
// nicht gibt und nichts gelaufen war. Das ist dieselbe Gestalt wie eine Matrix ohne Einträge, vor
// scripts/CLAUDE.md beim Prüfumfang warnt: keine Arbeit, kein Fehler, nur ein Überspringen. Wer eine
// Nummer eintippt, die es nicht gibt, will nicht bestätigt bekommen, dass alles in Ordnung ist.
//
// Aus demselben Grund wird jede Angabe zurückgewiesen, die das Skript nicht versteht. `--nur 1 99`
// lief sonst den Fall 1 und ließ die 99 wortlos fallen, und `--nur` ohne Wert meldete „Es gibt
// keinen Fall NaN". Beides ist ein Vertippen, und beides sah vorher wie ein Lauf aus, der alles
// geprüft hat.
const argumente = process.argv.slice(2)
const nurIndex = argumente.indexOf('--nur')
const uebrig = nurIndex === -1 ? argumente : argumente.filter((_, i) => i !== nurIndex && i !== nurIndex + 1)
if (uebrig.length > 0) {
  console.error(`Damit kann ich nichts anfangen: ${uebrig.join(' ')}. Das Skript kennt nur \`--nur <Fallnummer>\`.`)
  process.exit(1)
}
const nurWert = nurIndex === -1 ? null : argumente[nurIndex + 1]
if (nurIndex !== -1 && !/^\d+$/.test(nurWert ?? '')) {
  console.error('`--nur` braucht genau eine Fallnummer, zum Beispiel `--nur 7`.')
  process.exit(1)
}

const nur = nurWert === null ? null : Number(nurWert)
const gewaehlt = faelle.filter(({ nr }) => nur === null || nr === nur)
if (gewaehlt.length === 0) {
  console.error(`Es gibt keinen Fall ${nur}. Vorhanden sind: ${faelle.map((f) => f.nr).join(', ')}.`)
  process.exit(1)
}

console.log('Der Umstieg, praktisch durchgespielt\n')
for (const { nr, titel, work } of gewaehlt) {
  console.log(`Fall ${nr}: ${titel}`)
  try {
    await work()
  } catch (err) {
    fail(`der Fall ist abgestürzt: ${err instanceof Error ? err.stack : String(err)}`)
  }
  console.log('')
}

console.log(fehler === 0 ? 'Alle Prüfungen bestanden.' : `${fehler} Prüfungen fehlgeschlagen.`)
process.exit(fehler === 0 ? 0 : 1)
