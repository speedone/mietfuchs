// Der eingefrorene Eingang liefert aus einer alten db.json byteweise dasselbe wie vor #759.
//
// **Warum es diesen Test gibt.** Bis #759 holte sich legacy/migrate.ts die Regeln für Staffeln
// (`lastPerFrom`, `straightenPersonHistory`) aus dem lebenden schedule.ts und den Zeichenvergleich
// aus calc.ts. Seitdem liegen die Regeln als Kopie in legacy/schedule.ts unter der Prüfsumme des
// Eingangs, und `compareText` kommt aus apportion.ts, wo er wirklich steht. Dass sich dabei nichts
// daran geändert hat, was aus einem alten Bestand wird, ist hier gemessen: Die Marken unten sind
// **vor** der Umstellung festgehalten worden, über die Fixtures des Prüfkatalogs und über Fälle, die
// jede Regel des Geraderückens einmal auslösen (unsortierte und doppelte Staffeln, der feste
// Monatsbetrag, das frühere Standardmodell, fehlende Anzeigefelder, ein unbekannter Schlüssel für
// den Validator).
//
// Eine Marke wird hier nie neu gesetzt. Ändert sich eine, ändert sich, was aus einer alten db.json
// wird, und das darf nach server/src/legacy/README.md nicht geschehen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { migrateLegacy, straightenForDatabase } from '../src/legacy/migrate.ts'
import { validateDb } from '../src/legacy/validate.ts'
import type { Db } from '../src/store.ts'
import { loadFixtures } from '../testing/fixtures.ts'

// Krumme Altbestände, als Text wie in einer Datei: Sie entsprechen dem Modell gerade nicht, deshalb
// stehen sie nicht als Objekt des Modells da, sondern so, wie der Eingang sie zu sehen bekommt.
const CROOKED: Record<string, string> = {
  'Personen-Staffel unsortiert, doppelt, erste nach dem Einzug': JSON.stringify({
    units: [{ id: 'u1', name: 'EG', areaM2: 70, participates: true }],
    tenancies: [{
      id: 't1', unitId: 'u1', tenantName: 'Muster', start: '2024-01-01', end: null,
      personHistory: [
        { from: '2024-07-01', persons: 4 }, { from: '2024-03-01', persons: 1 }, { from: '2024-07-01', persons: 2 },
        { from: '2024-03-01', persons: 3 }, { from: '2024-1-5', persons: 5 },
      ],
      prepayments: [{ from: '2024-01', monthlyCents: 10000 }, { from: '2024-01', monthlyCents: 25000 }, { from: '2024-06', monthlyCents: 9000 }],
      baseRents: [{ from: '2024-02', monthlyCents: 50000 }, { from: '2024-02', monthlyCents: 52000 }],
      prepaymentOverrides: {},
    }],
  }),
  'Personen-Staffel leer, feste Personenzahl fehlt': JSON.stringify({
    units: [{ id: 'u1', areaM2: 'x' }],
    tenancies: [{ id: 't1', unitId: 'u1', start: '2023-05-15', personHistory: [], prepayments: [] }],
  }),
  'fester Monatsbetrag ohne Staffel, mit leerer Staffel und neben einer gefüllten': JSON.stringify({
    units: [{ id: 'u1', name: 'A', areaM2: 50, participates: true }],
    tenancies: [
      { id: 't1', unitId: 'u1', tenantName: 'A', start: '2022-03-10', persons: 3, prepaymentMonthlyCents: 12000 },
      { id: 't2', unitId: 'u1', tenantName: 'B', start: '2023-01-01', prepayments: [], prepaymentMonthlyCents: 0 },
      { id: 't3', unitId: 'u1', tenantName: 'C', start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 7000 }], prepaymentMonthlyCents: 8000 },
    ],
  }),
  'frühere Vorgaben, Verweise ins Leere, fehlende Anzeigefelder': JSON.stringify({
    settings: { ollamaModel: 'qwen3.6-35b', houseName: null, paymentDeadlineDays: null },
    units: [{ id: 'u1', areaM2: 40, participates: 'false' }],
    tenancies: [],
    costItems: [
      { id: 'c1', year: 2024, category: 'Müllabfuhr', amountCents: 100, key: 'direct', directUnitId: 'weg' },
      { id: 'c2', year: 2024, category: 'Sonstiges', description: 'x', amountCents: 301, key: 'custom', customShares: { u1: 60, weg: 40 } },
      { id: 'c3', year: 2024, category: 'Wasser', description: 'y', amountCents: 5, key: 'unbekannt' },
    ],
    meters: [{ id: 'm1', unitId: '', type: 'kaltwasser' }, { id: 'm2', unitId: 'u1', type: 'waerme', name: 'W', unit: 'kWh' }],
    readings: [{ id: 'r1', meterId: 'm1', date: '2024-12-31', value: 3 }],
    payments: [{ id: 'p1', tenancyId: 'weg', date: '2024-01-05', amountCents: 1 }],
  }),
  'nur Einstellungen mit KI von damals': JSON.stringify({
    settings: { ollamaUrl: 'http://rechner:11434', ollamaModel: 'eigenes', ai: { text: { model: 'qwen3.6-35b' } } },
  }),
}

// Festgehalten vor der Umstellung (#759), siehe Kopf. Je Fall die Prüfsumme über das Ergebnis des
// Eingangs (`straightenForDatabase(migrateLegacy(…))`) und über die Befunde des Validators.
const PINNED: Record<string, { migrated: string; findings: string }> = {
  'Fixture F01-flaeche-ausserhalb': {
    migrated: '89e81bd1ee049af5d4ae28e595fad60d79112f3ad20fab8d4acdb33e9ba0b5c4',
    findings: '1208c7d78b019e6392247a1c3cf5c4c7914e21f5c1aae78bb24a6aa4d45324f4',
  },
  'Fixture F02-personen-staffel': {
    migrated: '7ae733fcc080858c7e13239ea4979effaa77d615f36c7e1d8c2aec2bd43b90a4',
    findings: 'ddaa992bc56d3d89c97dbe53833936f60ce374078e323d3b33ae5b7b02b01c37',
  },
  'Fixture F03-mieterwechsel-stichtag': {
    migrated: '640dc30f35dbe254af17406da75ca697a03616c32680a118bc4fc0b65d6b7504',
    findings: '68b587c480d5af9772884c6e6fc125ad7b0030e34890d762bc02c8abe2fd312d',
  },
  'Fixture F04-largest-remainder': {
    migrated: '0508a9668b9c540aeba986dd2154afb5ebf25e96462ae322f7177d2f07b9f91f',
    findings: '8617e5396606ad868407ebc15968f26d3037c76744ed78c0eaddc802adfca3e5',
  },
  'Fixture F05-zaehlertausch': {
    migrated: '75b1a5027c37f51bd5cc08b9a399ec955fee20c46fcb90c1b9f357beec492628',
    findings: 'b3cbd015ecbd3a296c3b51ea4e3c21d6cc6570515ed11de08701de288d20a4c0',
  },
  'Fixture F06-kein-verbrauch-und-nicht-umlagefaehig': {
    migrated: '1c0ebf8d7e260a7cc8a4468c5ae7ec986f03e5cec1e18cc04d9dc07a7e2f5a4f',
    findings: '0aadbdec40c012b6fc83abce9b1fbc00fc5e84c2629a2bde71b0572a5fc92abe',
  },
  'Fixture F07-vorauszahlung-staffel-override': {
    migrated: '3535a3edd5fe7db103ec2a4b8f42b4280ecf080402919fee107d8139b0192058',
    findings: '1f250018f7c3a7dd56166504b01b36d51e0749e109b843f6ceccf63c6f585f90',
  },
  'Fixture F08-paragraf-35a': {
    migrated: '533d368cf29974bdb6c2734f01cec06328d976542c16a6f8597d75cf2a5ade42',
    findings: '8617e5396606ad868407ebc15968f26d3037c76744ed78c0eaddc802adfca3e5',
  },
  'Fixture F09-schaltjahr-leerstand': {
    migrated: 'd96c558c193c7757172cf47f7d7ccc20bd0f1c69604300dbfb3241740412e151',
    findings: '83b98f2a39cd3b82c3bd0bf3f4df76efbd909ad22233ed6bd3eca84a55e1e6b9',
  },
  'Fixture F10-gemischte-schluessel': {
    migrated: 'ed6b2f4c0d12a851f7ac89f36cd93802ecbffcc353d7e7f7175926edbe20779f',
    findings: '1208c7d78b019e6392247a1c3cf5c4c7914e21f5c1aae78bb24a6aa4d45324f4',
  },
  'Fixture F11-eigennutzung': {
    migrated: '259c537a183692f534bf1002f9fae868d94de9af3c6773aac6a9c2da0fb7890e',
    findings: '1208c7d78b019e6392247a1c3cf5c4c7914e21f5c1aae78bb24a6aa4d45324f4',
  },
  'Personen-Staffel unsortiert, doppelt, erste nach dem Einzug': {
    migrated: '2e81c99305a364e021f2c42eee4f068d2f70fc0aa79b82decac45ff0c660c552',
    findings: 'c7f7ff0984779b2dd6a1da03e9f767a0451ae4f7c46d396b55c16b7f6059f301',
  },
  'Personen-Staffel leer, feste Personenzahl fehlt': {
    migrated: '6cebd3d8aebd88015be492a92258a98e1303dba20b3e6640da4bab2c5c2f3dd7',
    findings: '3f9136257820af7e62149fb8eae0a1848213945aa38b6373d90748947073a39c',
  },
  'fester Monatsbetrag ohne Staffel, mit leerer Staffel und neben einer gefüllten': {
    migrated: 'a72f7c2bc897abda77f0aaf826300654bb263c492a192e45f9dde36ec21a269a',
    findings: '071e4ffc5c7a4cb8e5af26b09bce4d89b5e2e09b578ffc864ff1881603ffdcef',
  },
  'frühere Vorgaben, Verweise ins Leere, fehlende Anzeigefelder': {
    migrated: '16f25dd3ceaffe01da3e60a389ed0fbb601c75880e7f2a65407a34d0469af186',
    findings: 'f4b88c710f77c3f955b1ce676d2664d0bb4e560876f595f426f073b83d7bbcf4',
  },
  'nur Einstellungen mit KI von damals': {
    migrated: '0c7c510dbd3664d37a00630e9a0c85c892c4f98a49a46fc13ffa17c0e8c465bd',
    findings: 'ea1778dfee32de5807eef1f718c0511ecf9456b1f5948a92dc656b810be5e823',
  },
}

const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Jeder Fall frisch aus seinem Text geparst, wie der Umstieg die Datei liest; `migrateLegacy` nimmt den
// Inhalt ungeprüft als `Partial<Db>` an (siehe dort), der Validator als `unknown`.
function cases(): { name: string; raw: () => Partial<Db> }[] {
  const fromFixtures = loadFixtures().map((fx) => ({ name: `Fixture ${fx.name}`, raw: (): Partial<Db> => JSON.parse(JSON.stringify(fx.db())) }))
  const crooked = Object.entries(CROOKED).map(([name, text]) => ({ name, raw: (): Partial<Db> => JSON.parse(text) }))
  return [...fromFixtures, ...crooked]
}

test('Der Eingang macht aus jeder alten db.json byteweise dasselbe wie vor #759', () => {
  const all = cases()
  assert.ok(all.length > 5, 'zu wenige Fälle; der Vergleich wäre wirkungslos')
  const actual: Record<string, { migrated: string; findings: string }> = {}
  for (const c of all) {
    actual[c.name] = { migrated: sha(straightenForDatabase(migrateLegacy(c.raw()))), findings: sha(validateDb(c.raw())) }
  }
  assert.deepEqual(actual, PINNED)
})
