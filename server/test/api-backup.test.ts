// Integrationstests gegen den echten Server: Backup, Wiederherstellung und die Routen auf der Datenbank.
//
// Jeder Test startet den Server als eigenen Prozess mit NKA_DATA_DIR auf einem Wegwerf-Ordner;
// die gemeinsamen Helfer stehen in testing/api.ts. Bis #263 stand dieser Teil mit allen anderen
// in api.test.ts und lief mit ihnen nacheinander.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { connect } from '../src/db/client.ts'
import type { BackupStatus, CostItem, Meter, Unit, UploadInfo } from '../../shared/types.ts'
import {
  type ClientSettings, type HealthReport, type Server, type UploadBody, archive, besideServer, errorFrom, errorOf, fileOf, jsonOf, listening, portOf, readStartUrl, removeDataDir, restore, serverRoot, startServer, startServerIn, startServerRaw, storedSettings, unitRowsInDatabase, waitForExit,
} from '../testing/api.ts'
import { dumpStock, journalOf, revert } from '../testing/revert.ts'
import { craftZip, storedEntry, zeroEntry } from '../testing/zipCraft.ts'
import { TLS_DIR, ensureCertificate } from '../src/tls.ts'
import { migrateUpTo } from '../testing/migrateUpTo.ts'

// ---------- Backup und Wiederherstellung (#23) ----------

async function withData(fn: (s: Server, data: { unit: Unit, file: string }) => Promise<void>) {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    const fd = new FormData()
    fd.append('file', new Blob([Buffer.from('%PDF-Beleg')], { type: 'application/pdf' }), 'Gebührenbescheid Müll.pdf')
    const file = fileOf(await jsonOf<UploadBody>(await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })))
    await fn(s, { unit, file })
  } finally {
    s.stop()
  }
}

test('Backup: herunterladen und zurückspielen bringt Daten und Belege zurück', async () => {
  await withData(async (s, { unit, file }) => {
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal(backup.subarray(0, 2).toString(), 'PK')
    await fetch(`${s.base}/api/units/${unit.id}`, { method: 'DELETE' })
    fs.rmSync(path.join(s.dataDir, 'uploads', file))
    const r = await restore(s, backup)
    assert.equal(r.status, 200)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), [file]) // Umlaute überleben das ZIP
  })
})

test('Backup: die Datei heißt nach dem Programm, nicht nach seinem alten Namen (#142)', async () => {
  await withData(async (s) => {
    const res = await fetch(`${s.base}/api/backup`)
    await res.arrayBuffer()
    assert.match(res.headers.get('content-disposition') ?? '', /filename="mietfuchs-backup-\d{4}-\d{2}-\d{2}\.zip"/)
  })
})

test('Backup: Belege behalten beim Wiederherstellen ihr Datum (#142)', async () => {
  // Vorher trug jeder Beleg danach das Datum der Wiederherstellung, und im Belegarchiv sah eine
  // Rechnung von 2023 aus wie gestern hochgeladen.
  await withData(async (s, { file }) => {
    const before = new Date('2023-03-14T10:20:30Z')
    fs.utimesSync(path.join(s.dataDir, 'uploads', file), before, before)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    fs.rmSync(path.join(s.dataDir, 'uploads', file))
    assert.equal((await restore(s, backup)).status, 200)
    const listed = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)
    if (!listed) return assert.fail('Beleg fehlt nach dem Wiederherstellen')
    // Ein ZIP speichert die Zeit auf zwei Sekunden genau.
    assert.ok(Math.abs(new Date(listed.mtime).getTime() - before.getTime()) <= 2000, `Datum ${listed.mtime}`)
  })
})

test('Backup: ein Archiv ohne db.json oder mit kaputter db.json ändert nichts', async () => {
  await withData(async (s, { unit }) => {
    for (const zip of [archive({ 'uploads/a.pdf': 'x' }, null), archive({}, '{ kaputt')]) {
      const r = await restore(s, zip)
      assert.equal(r.status, 400)
      assert.match(r.contentType, /json/)
    }
    const r = await restore(s, Buffer.from('kein ZIP'))
    assert.equal(r.status, 400)
    assert.match(errorOf(r.body), /kein gültiges ZIP/)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
  })
})

test('Backup: ein Archiv mit beschädigten Daten wird abgelehnt, ohne etwas zu ersetzen (#59)', async () => {
  // Bisher genügte es, dass die db.json gültiges JSON ist. `{"units": null}` kam damit durch,
  // und danach beantwortete der Server keine einzige Anfrage mehr: Beim Einlesen verdrängt das
  // `null` den Vorgabewert, die Liste ist keine mehr, und jeder weitere Aufruf scheitert erneut.
  await withData(async (s, { unit, file }) => {
    const kaputt = { settings: {}, units: null, tenancies: [], costItems: [], meters: [], readings: [], payments: [] }
    const r = await restore(s, archive({ 'uploads/fremd.pdf': 'x' }, kaputt))
    assert.equal(r.status, 400)
    // Die Meldung nennt, was nicht stimmt, und sagt, dass nichts verändert wurde.
    assert.match(errorOf(r.body), /Wohnungen/)
    assert.match(errorOf(r.body), /unverändert/)
    // Und wirklich nichts ersetzt: weder die Daten noch die Belege. Die fehlenden
    // Sicherheitskopien sind dabei die schärfste Zusicherung: Hier **gäbe** es einen Stand zu
    // sichern, die Datenbank steht ja da. Dass sie trotzdem nicht entstanden sind, heißt, dass
    // die Route gar nicht erst bis zum Ersetzen gekommen ist.
    assert.equal(fs.existsSync(path.join(s.dataDir, 'db.json.vor-restore')), false)
    assert.equal(fs.existsSync(path.join(s.dataDir, 'mietfuchs.sqlite.vor-restore')), false)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual(await unitRowsInDatabase(s.dataDir), [unit.id], 'die Datenbank ist angefasst worden')
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), [file])
  })
})

test('Backup: ein krummer, aber gültiger Bestand wird übernommen', async () => {
  // Der Unterschied zwischen kaputt und krumm entscheidet, wer sein Backup zurückspielen kann.
  // Beides hier entsteht durch gewöhnliche Bedienung: Das Löschen einer Wohnung lässt die
  // Direktzuordnung stehen, und die Vorauszahlungs-Staffel prüft nicht auf doppelte Monate.
  await withData(async (s) => {
    const krumm = {
      settings: {},
      units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }],
      tenancies: [{
        id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 2, start: '2024-01-01', end: null,
        personHistory: [{ from: '2024-01-01', persons: 2 }],
        prepayments: [{ from: '2024-01', monthlyCents: 15000 }, { from: '2024-01', monthlyCents: 18000 }],
        prepaymentOverrides: {}, baseRents: [],
      }],
      costItems: [{ id: 'c1', year: 2024, category: 'Sonstiges', description: 'Rohrbruch', amountCents: 30000, key: 'direct', directUnitId: 'gibt-es-nicht' }],
      meters: [], readings: [], payments: [],
    }
    const r = await restore(s, archive({}, krumm))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual((await s.api<CostItem[]>('/api/costItems')).map((c) => c.id), ['c1'])
  })
})

test('Backup: Wiederherstellen gelingt auch ohne vorhandene db.json (frischer Rechner)', async () => {
  // Das ist der häufigste Fall überhaupt: Ein Backup macht man, um auf einen neuen Rechner zu
  // ziehen oder nach einem Schaden neu anzufangen. Dann liegt keine db.json da, die sich
  // beiseitelegen ließe, denn sie entsteht erst beim ersten Speichern. Vorher brach das
  // Wiederherstellen genau dort mit einem Serverfehler ab (ENOENT beim Kopieren der
  // Sicherheitskopie), also ausgerechnet da, wo es helfen sollte.
  const s = await startServer()
  try {
    assert.equal(fs.existsSync(path.join(s.dataDir, 'db.json')), false, 'ein frischer Datenordner hat noch keine db.json')
    const daten = {
      settings: {}, units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }],
      tenancies: [], costItems: [], meters: [], readings: [], payments: [],
    }
    const r = await restore(s, archive({ 'uploads/beleg.pdf': '%PDF-Beleg' }, daten))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.name), ['EG'])
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), ['beleg.pdf'])
    // Gab es vorher nichts, gibt es auch nichts zu sichern: keine leere oder erfundene
    // Sicherheitskopie, die später jemanden glauben ließe, dort stünde ein früherer Stand.
    assert.equal(fs.existsSync(path.join(s.dataDir, 'db.json.vor-restore')), false)
  } finally {
    s.stop()
  }
})

test('Backup: eine vorhandene db.json.vor-restore wird beim nächsten Einspielen mit Datum beiseitegelegt (Integrationsdurchsicht 0.13.0, K3)', async () => {
  // Wie bei der Sicherung der Datenbank (#416): Beim zweiten Einspielen ginge sonst der Stand von vor dem ersten verloren.
  await withData(async (s) => {
    const before = path.join(s.dataDir, 'db.json.vor-restore')
    fs.writeFileSync(before, 'Stand vor dem ersten Einspielen')
    fs.writeFileSync(path.join(s.dataDir, 'db.json'), 'Stand vor dem zweiten Einspielen')
    const daten = {
      settings: {}, units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }],
      tenancies: [], costItems: [], meters: [], readings: [], payments: [],
    }
    const r = await restore(s, archive({}, daten))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(fs.readFileSync(before, 'utf8'), 'Stand vor dem zweiten Einspielen')
    const aside = fs.readdirSync(s.dataDir).filter((n) => /^db\.json\.vor-restore\.vom-\d{4}-\d{2}-\d{2}-\d{4}$/.test(n))
    assert.equal(aside.length, 1, fs.readdirSync(s.dataDir).join(', '))
    assert.equal(fs.readFileSync(path.join(s.dataDir, aside[0] ?? ''), 'utf8'), 'Stand vor dem ersten Einspielen')
  })
})

// Setzt einen Eintragsnamen roh ins Archiv, wie ein präpariertes ZIP ihn enthielte. adm-zip
// bereinigt Namen schon beim Erzeugen, deshalb erst mit gleich langem Platzhalter bauen und die
// Bytes danach ersetzen (der Name steckt in lokalem Kopf und zentralem Verzeichnis).
function archiveWithRawName(name: string): Buffer {
  const placeholder = `uploads/${'X'.repeat(name.length - 'uploads/'.length)}`
  const raw = archive({ [placeholder]: 'boese' }).toString('latin1')
  assert.equal(raw.split(placeholder).length - 1, 2, 'Platzhalter steht zweimal im Archiv')
  return Buffer.from(raw.replaceAll(placeholder, name), 'latin1')
}

test('Backup: ein Eintrag, der aus dem Belegordner ausbrechen will, wird abgelehnt, ohne halb zu ersetzen', async () => {
  await withData(async (s, { unit }) => {
    for (const name of ['uploads/..', 'uploads/../../boese.txt', 'uploads/.', 'uploads/unter/ordner.pdf']) {
      const r = await restore(s, archiveWithRawName(name))
      assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.body)}`)
      assert.match(r.contentType, /json/)
      // Nichts ersetzt: die Wohnung ist noch da, obwohl die db.json im Archiv leer ist
      assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    }
    assert.equal(fs.existsSync(path.join(s.dataDir, 'boese.txt')), false)
    assert.equal(fs.existsSync(path.join(s.dataDir, '..', 'boese.txt')), false)
  })
})

test('Backup: ein Archiv, das ausgepackt zu groß wird, wird abgelehnt, bevor etwas ersetzt wird', async () => {
  // Gegen „ZIP-Bomben“: wenige Kilobyte, die ausgepackt riesig werden. Die Grenze ist hier für
  // den Test auf 100 kB gesetzt, im Betrieb liegt sie bei 20 GB (RESTORE_LIMITS in index.ts).
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-restore-'))
  const s = await startServerIn(dataDir, { NKA_RESTORE_MAX_BYTES: String(100 * 1024) })
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    const bomb = archive({ 'uploads/gross.pdf': Buffer.alloc(200 * 1024) })
    assert.ok(bomb.length < 10 * 1024, 'das Archiv selbst ist klein')
    const r = await restore(s, bomb)
    assert.equal(r.status, 400)
    assert.match(errorOf(r.body), /zu groß/)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.equal((await s.api<UploadInfo[]>('/api/uploads')).length, 0)
  } finally {
    s.stop()
  }
})

// ---------- Lesen mit yauzl, Schreiben mit yazl ----------
//
// Vorher las adm-zip das hochgeladene Archiv ganz in den Speicher und packte jeden Beleg dort aus.
// Gemessen: 896 kB Nullbytes, ehrlich als 900 MB angegeben, liefen unter der Grenze von 1 GB durch,
// brauchten 5 s und 2 GB Arbeitsspeicher und lagen danach als Beleg im Ordner; 65.535 leere
// Einträge brauchten 4,9 s und 880 MB und landeten ebenso. Jetzt prüft server/src/zipRead.ts das
// Verzeichnis, bevor ein Eintrag ausgepackt wird.

const emptyStock = JSON.stringify({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], settings: {} })

test('Wiederherstellen: eine Entpackbombe wird abgelehnt, bevor etwas ausgepackt ist', async () => {
  await withData(async (s, { unit, file }) => {
    const bomb = craftZip([storedEntry('db.json', emptyStock), await zeroEntry('uploads/bombe.pdf', 128 * 1024 * 1024)])
    assert.ok(bomb.length < 512 * 1024, `das Archiv selbst ist klein (${bomb.length} Bytes)`)
    const start = performance.now()
    const r = await restore(s, bomb)
    assert.equal(r.status, 400, JSON.stringify(r.body))
    assert.match(errorOf(r.body), /Vielfache/)
    assert.match(errorOf(r.body), /unverändert/)
    assert.ok(performance.now() - start < 2000, 'die Ablehnung kommt vor dem Auspacken')
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), [file])
  })
})

test('Wiederherstellen: ein Archiv mit Zehntausenden Einträgen wird gezählt und abgelehnt, ohne sie auszupacken', async () => {
  await withData(async (s, { unit }) => {
    const entries = [storedEntry('db.json', emptyStock)]
    for (let i = 0; i < 65534; i++) entries.push(storedEntry(`uploads/b${i}.pdf`, ''))
    const start = performance.now()
    const r = await restore(s, craftZip(entries))
    assert.equal(r.status, 400, JSON.stringify(r.body))
    assert.match(errorOf(r.body), /Einträge/)
    assert.ok(performance.now() - start < 2000, `Ablehnung dauerte ${Math.round(performance.now() - start)} ms`)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.equal(fs.readdirSync(path.join(s.dataDir, 'uploads')).length, 1)
  })
})

test('Wiederherstellen: ein Eintrag, der mehr enthält als angegeben, wird abgelehnt, ohne etwas zu ersetzen', async () => {
  await withData(async (s, { unit, file }) => {
    const liar = craftZip([storedEntry('db.json', emptyStock), await zeroEntry('uploads/luege.pdf', 64 * 1024 * 1024, 1000)])
    const r = await restore(s, liar)
    assert.equal(r.status, 400, JSON.stringify(r.body))
    assert.match(errorOf(r.body), /beschädigt/)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual(fs.readdirSync(path.join(s.dataDir, 'uploads')), [file])
    // Auch die Zwischenablage ist wieder weg.
    assert.deepEqual(fs.readdirSync(s.dataDir).filter((n) => n.startsWith('restore-')), [])
  })
})

test('Wiederherstellen: ein Name, der aus dem Datenordner ausbricht, wird abgelehnt, auch außerhalb von uploads/', async () => {
  // Früher blieb ein Eintrag außerhalb von uploads/ unbeachtet, auch einer mit „../“. Ausgepackt
  // wurde er nie, aber ein Archiv mit so einem Namen ist kein Backup, und es ist besser, das zu sagen.
  await withData(async (s, { unit }) => {
    for (const name of ['../boese.txt', '/etc/boese.txt', 'C:/boese.txt', 'uploads/../../boese.txt']) {
      const r = await restore(s, craftZip([storedEntry('db.json', emptyStock), storedEntry(name, 'boese')]))
      assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.body)}`)
      assert.match(errorOf(r.body), /ungültigen Eintrag/, name)
    }
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.equal(fs.existsSync(path.join(s.dataDir, '..', 'boese.txt')), false)
  })
})

test('Wiederherstellen: ein neu gepacktes Backup ohne UTF-8-Kennzeichen bringt die Belege unter ihrem Namen zurück', async () => {
  // Wer sein Backup ausgepackt und mit einem anderen Programm neu gepackt hat, hat oft Namen in
  // UTF-8 ohne Kennzeichen. adm-zip las sie als UTF-8; als CP437 gelesen stünde der Beleg unter
  // „M├╝ll.pdf“ im Ordner, und die Kostenposition zeigte ins Leere.
  const s = await startServer()
  try {
    const name = '1700000000000_Gebührenbescheid_Müll.pdf'
    const r = await restore(s, craftZip([{ ...storedEntry('db.json', emptyStock), utf8: false }, { ...storedEntry(`uploads/${name}`, '%PDF'), utf8: false }]))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual(fs.readdirSync(path.join(s.dataDir, 'uploads')), [name])
  } finally {
    s.stop()
  }
})

test('Backup: ein Beleg, der sich nicht lesen lässt, beendet den Server nicht', async () => {
  // yazl fragt jede Datei schon beim Hinzufügen ab und meldet einen Fehler als Ereignis, während
  // der Schnappschuss der Datenbank noch läuft. Ohne Horcher von Anfang an beendete das den
  // ganzen Server. Herbeigeführt mit einem Belegordner ohne Ausführungsrecht: Die Namen lassen
  // sich lesen, die Dateien nicht abfragen. (Wo das Dateisystem das nicht kennt, etwa unter
  // Windows, gelingt das Backup einfach; die Zusicherung unten gilt dann ebenso.)
  await withData(async (s) => {
    const uploads = path.join(s.dataDir, 'uploads')
    fs.chmodSync(uploads, 0o444)
    try {
      const res = await fetch(`${s.base}/api/backup`)
      if (res.status === 200) {
        // Gelungen (das Recht greift hier nicht) oder abgebrochen: beides ohne Absturz.
        await res.arrayBuffer().catch(() => undefined)
      } else {
        assert.equal(res.status, 500)
        assert.match(errorOf(await jsonOf<{ error?: string }>(res)), /Ordner „uploads“/)
      }
    } finally {
      fs.chmodSync(uploads, 0o755)
    }
    const health = await fetch(`${s.base}/healthz`)
    assert.equal(health.status, 200, 'der Server läuft weiter')
  })
})

test('Start: Reste eines abgebrochenen Wiederherstellens werden weggeräumt', async () => {
  // Stirbt der Server mitten im Auspacken, bleiben das hochgeladene Archiv und die Zwischenablage
  // liegen, zusammen bis zur doppelten Größe des Backups. Beim Start läuft keine Wiederherstellung.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-reste-'))
  fs.writeFileSync(path.join(dataDir, 'restore-upload-00112233aabbccdd.zip'), 'x')
  fs.mkdirSync(path.join(dataDir, 'restore-00112233aabbccdd'))
  fs.writeFileSync(path.join(dataDir, 'mietfuchs.sqlite.restore-abc'), 'kann die einzige Kopie sein')
  const s = await startServerIn(dataDir)
  try {
    const names = fs.readdirSync(dataDir)
    assert.equal(names.includes('restore-upload-00112233aabbccdd.zip'), false)
    assert.equal(names.includes('restore-00112233aabbccdd'), false)
    assert.ok(names.includes('mietfuchs.sqlite.restore-abc'))
  } finally {
    s.stop()
  }
})

test('Wiederherstellen: reicht der Platz nur knapp für die Belege, wird abgelehnt, bevor etwas ersetzt ist', async () => {
  // Nach den Belegen entstehen noch db.json, Sicherheitskopien und die Sicherung vor einer
  // Migration; ging die Rechnung nur für die Belege auf, kam „ok“, und danach fehlte die Datenbank.
  const beleg = crypto.randomBytes(1024 * 1024)
  const zip = craftZip([storedEntry('db.json', emptyStock), storedEntry('uploads/a.pdf', beleg)])
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-platz-'))
  // Platz für den Beleg und die db.json, aber ohne Reserve.
  const s = await startServerIn(dataDir, { NKA_TEST_FREE_BYTES: String(beleg.length + 4096) })
  try {
    const r = await restore(s, zip)
    assert.equal(r.status, 400, JSON.stringify(r.body))
    assert.match(errorOf(r.body), /nicht genug Platz/)
    assert.equal(fs.existsSync(path.join(dataDir, 'uploads', 'a.pdf')), false)
  } finally {
    s.stop()
  }
})

test('Wiederherstellen: ein Archiv, das größer ist als der freie Platz, wird vor dem Hochladen abgelehnt', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-platz-'))
  const s = await startServerIn(dataDir, { NKA_TEST_FREE_BYTES: String(64 * 1024) })
  try {
    const r = await restore(s, craftZip([storedEntry('db.json', emptyStock), storedEntry('uploads/a.pdf', crypto.randomBytes(256 * 1024))]))
    assert.equal(r.status, 400, JSON.stringify(r.body))
    assert.match(errorOf(r.body), /nicht genug Platz/)
    assert.deepEqual(fs.readdirSync(dataDir).filter((n) => n.startsWith('restore-')), [], 'nichts hochgeladen')
  } finally {
    s.stop()
  }
})

// Was in einem Archiv steht, Eintrag für Eintrag, mit adm-zip gelesen: so, wie es eine ältere
// Mietfuchs-Version beim Wiederherstellen sähe.
function entriesOf(zip: Buffer): Map<string, Buffer> {
  return new Map(new AdmZip(zip).getEntries().filter((e) => !e.isDirectory).map((e) => [e.entryName, e.getData()]))
}

test('Backup: ein Archiv von yazl liest auch adm-zip, Byte für Byte und mit UTF-8-Namen', async () => {
  // Wer nach dem Update ein Backup zieht und es in einer älteren Version einspielt (Rückweg aus
  // MIGRATION.md), braucht ein Archiv, das adm-zip liest.
  await withData(async (s, { file }) => {
    const gross = crypto.randomBytes(3 * 1024 * 1024)
    fs.writeFileSync(path.join(s.dataDir, 'uploads', '1700000000000_Hausgeld_Übersicht_ß.pdf'), gross)
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const old = new AdmZip(zip)
    for (const e of old.getEntries()) assert.ok(e.header.flags & 0x800, `${e.entryName}: Name nicht als UTF-8 gekennzeichnet`)
    const entries = entriesOf(zip)
    assert.deepEqual([...entries.keys()].sort(), ['mietfuchs-backup.json', 'mietfuchs.sqlite', `uploads/${file}`, 'uploads/1700000000000_Hausgeld_Übersicht_ß.pdf'].sort())
    for (const name of fs.readdirSync(path.join(s.dataDir, 'uploads'))) {
      assert.ok(entries.get(`uploads/${name}`)?.equals(fs.readFileSync(path.join(s.dataDir, 'uploads', name))), name)
    }
    assert.equal(entries.get('mietfuchs.sqlite')?.subarray(0, 16).toString('latin1'), 'SQLite format 3\0')
    // Kein gespeicherter Eintrag mit Datendeskriptor (Bit 3): Ein Leser, der das Archiv als Strom
    // liest (Java ZipInputStream, bsdtar aus einer Pipe), findet dessen Ende sonst nicht.
    for (const e of old.getEntries()) assert.ok(!(e.header.method === 0 && e.header.flags & 0x8), `${e.entryName}: gespeichert mit Datendeskriptor`)
    assert.match(entries.get('mietfuchs-backup.json')?.toString('utf8') ?? '', /"version"/)
  })
})

test('Backup: Rundreise in einen frischen Datenordner bringt jeden Beleg Byte für Byte zurück', async () => {
  await withData(async (s, { unit, file }) => {
    const gross = crypto.randomBytes(3 * 1024 * 1024)
    const name = '1700000000000_Grundsteuerbescheid_Änderung.pdf'
    fs.writeFileSync(path.join(s.dataDir, 'uploads', name), gross)
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const fresh = await startServer()
    try {
      const r = await restore(fresh, zip)
      assert.equal(r.status, 200, JSON.stringify(r.body))
      assert.deepEqual((await fresh.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
      assert.deepEqual(fs.readdirSync(path.join(fresh.dataDir, 'uploads')).sort(), [file, name].sort())
      for (const n of [file, name]) {
        assert.ok(fs.readFileSync(path.join(fresh.dataDir, 'uploads', n)).equals(fs.readFileSync(path.join(s.dataDir, 'uploads', n))), n)
      }
      // Weder das hochgeladene Archiv noch die Zwischenablage bleibt liegen.
      assert.deepEqual(fs.readdirSync(fresh.dataDir).filter((n) => n.startsWith('restore-')), [])
    } finally {
      fresh.stop()
    }
  })
})

test('Wiederherstellen: ein Backup, wie adm-zip es in älteren Versionen geschrieben hat, wird übernommen', async () => {
  await withData(async (s, { unit, file }) => {
    const when = new Date('2022-11-05T09:30:00Z')
    fs.utimesSync(path.join(s.dataDir, 'uploads', file), when, when)
    const current = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
    // Neu gepackt mit adm-zip, wie die Backup-Route bis 0.11 es tat: addLocalFile für die Belege,
    // addFile für Datenbank und Herkunft.
    const old = new AdmZip()
    old.addLocalFile(path.join(s.dataDir, 'uploads', file), 'uploads')
    for (const name of ['mietfuchs.sqlite', 'mietfuchs-backup.json']) old.addFile(name, entryData(current, name))
    await fetch(`${s.base}/api/units/${unit.id}`, { method: 'DELETE' })
    fs.rmSync(path.join(s.dataDir, 'uploads', file))
    const r = await restore(s, old.toBuffer())
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual(fs.readFileSync(path.join(s.dataDir, 'uploads', file)).toString(), '%PDF-Beleg')
    const listed = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)
    assert.ok(listed && Math.abs(new Date(listed.mtime).getTime() - when.getTime()) <= 2000, `Datum ${listed?.mtime}`)
  })
})

// Mit NKA_PORT=0 vergibt das System einen freien Port. Die Tests starten den Server so und
// lesen den Port aus der Startmeldung (siehe startServerIn).
test('Start: mit NKA_PORT=0 nennt die Startmeldung den tatsächlich vergebenen Port', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-port-'))
  const child = spawn(process.execPath, ['src/index.ts'], {
    cwd: serverRoot,
    env: { ...process.env, NKA_HOST: '127.0.0.1', NKA_AUTH: '', NKA_PASSWORD: '', NKA_PASSWORD_FILE: '', NKA_PORT: '0', NKA_DATA_DIR: dataDir, NKA_UPDATE_URL: 'http://127.0.0.1:9/', CI: '1' },
  })
  try {
    const url = await readStartUrl(child)
    assert.notEqual(new URL(url).port, '0', url)
    assert.equal((await fetch(`${url}/healthz`)).status, 200)
  } finally {
    child.kill()
    removeDataDir(dataDir)
  }
})

test('Start: ein NKA_PORT, der keine Portnummer ist, bricht den Start mit klarer Meldung ab', async () => {
  // node:net nimmt eine Zeichenkette, die keine Zahl ist, als Pfad eines Unix-Sockets (unter
  // Windows einer Named Pipe). Mietfuchs lief damit scheinbar, war aber über HTTP unter keiner
  // Adresse erreichbar: `address()` liefert dann den Pfad statt eines Objekts mit Port, und die
  // Startmeldung nannte „http://127.0.0.1:undefined“.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-port-'))
  const { child, out } = startServerRaw(dataDir, { NKA_PORT: 'kein-port' })
  try {
    assert.equal(await waitForExit(child), 1, out())
    assert.match(out(), /NKA_PORT/)
    assert.doesNotMatch(out(), /läuft auf/)
  } finally {
    child.kill()
    removeDataDir(dataDir)
  }
})

test('Start: ist der Port belegt, meldet der Server das und behauptet nicht, zu laufen', async () => {
  // Express 5 ruft den listen-Callback auch bei einem Fehler auf. Ohne Prüfung meldete Mietfuchs
  // dann „läuft auf …“ und öffnete in der Programmdatei sogar den Browser.
  const net = await import('node:net')
  const blocker = net.createServer()
  // Ohne Host wie Mietfuchs selbst, sonst lauschten beide auf verschiedenen Adressfamilien
  await listening(blocker)
  const port = portOf(blocker)
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-port-'))
  try {
    const child = spawn(process.execPath, ['src/index.ts'], {
      cwd: serverRoot,
      env: { ...process.env, NKA_AUTH: '', NKA_PASSWORD: '', NKA_PASSWORD_FILE: '', NKA_PORT: String(port), NKA_DATA_DIR: dataDir, NKA_UPDATE_URL: 'http://127.0.0.1:9/', CI: 'true' },
    })
    let output = ''
    child.stdout.on('data', (d) => { output += d })
    child.stderr.on('data', (d) => { output += d })
    const code = await Promise.race<number | null | string>([
      new Promise((r) => child.on('exit', r)),
      new Promise((r) => setTimeout(() => { child.kill(); r('läuft nach 15 s noch') }, 15000)),
    ])
    assert.notEqual(code, 'läuft nach 15 s noch', output)
    assert.notEqual(code, 0)
    assert.match(output, /bereits belegt/)
    assert.doesNotMatch(output, /läuft auf/)
  } finally {
    blocker.close()
    removeDataDir(dataDir)
  }
})

// ---------- Backup, Wiederherstellung und die Datenbank (#55, Aufgabe 7a) ----------
//
// Der Grund für diese Gruppe ist ein Ausgang, den es zu vermeiden gilt: Sobald die Routen aus
// der Datenbank lesen, spielt jemand ein Backup ein, sieht eine Bestätigung und arbeitet danach
// mit den alten Daten weiter. Deshalb enthält das Archiv die Datenbank, und deshalb wird sie
// geprüft, bevor irgendetwas ersetzt ist.

// Den Serverprozess beenden, ohne den Datenordner mitzunehmen, und warten, bis er wirklich weg
// ist: Unter Windows hält er sonst noch die Sperre auf der Datenbankdatei.
async function stopKeepingData(s: Awaited<ReturnType<typeof startServerIn>>): Promise<void> {
  const ende = new Promise((r) => s.child.on('exit', r))
  s.child.kill()
  await ende
}

// Ein Server mit gefüllter Datenbank. Seit die Routen die Datenbank schreiben, genügt dafür ein
// Aufruf: Was angelegt wird, steht sofort dort. (Vorher musste der Server dafür zweimal starten,
// damit der Umstieg die db.json übernimmt.)
async function withFilledDatabase(fn: (s: Awaited<ReturnType<typeof startServerIn>>, unit: Unit) => Promise<void>) {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    assert.deepEqual(await unitRowsInDatabase(s.dataDir), [unit.id], 'die Wohnung steht nicht in der Datenbank')
    await fn(s, unit)
  } finally {
    s.stop()
  }
}

// Ein Eintrag aus dem Archiv. Geprüft statt behauptet: Fehlt er, ist genau das der Befund, den
// der Test zutage fördern soll, und ein `!` verdeckte ihn.
function entryData(zip: AdmZip, name: string): Buffer {
  const entry = zip.getEntry(name)
  if (!entry) return assert.fail(`im Archiv fehlt der Eintrag ${name}`)
  return entry.getData()
}

// Die Wohnungen, wie sie in der Datenbank stehen - unabhängig von den Routen gelesen, die
// heute noch aus der db.json antworten.
async function unitsInDatabase(dataDir: string): Promise<string[]> {
  const connection = await connect(path.join(dataDir, 'mietfuchs.sqlite'))
  try {
    return connection.rows('SELECT id FROM units ORDER BY rowid').map((row) => String(row[0]))
  } finally {
    connection.close()
  }
}

// Ein Bestand im Dateiformat, wie ihn eine Version vor dem Umstellen der Routen geschrieben hat.
const jsonStand = (namen: string[]): string => JSON.stringify({
  settings: { houseName: 'Aus der Datei', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30 },
  units: namen.map((name, i) => ({ id: `u${i + 1}`, name, areaM2: 50 + i, participates: true })),
  tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [],
})

test('Backup: gibt es gerade gar keinen Bestand, entsteht kein Archiv, das sich nicht einspielen lässt', async () => {
  // **Ein Backup, das sich nicht wiederherstellen lässt, ist schlimmer als keines**, denn der
  // Vermieter hält sich danach für gesichert. Genau das konnte entstehen: Ist der Umstieg
  // gelaufen (die db.json heißt dann db.json.abgeloest) und geht danach die Datenbank kaputt,
  // enthielte das Archiv nur noch die Belege. `readBackup` lehnt so eines beim Einspielen ab,
  // und zwar zu Recht. Also entsteht es gar nicht erst.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  fs.writeFileSync(path.join(dataDir, 'mietfuchs.sqlite'), 'Das ist ein Brief und keine Datenbank.', 'utf8')
  const s = await startServerIn(dataDir)
  try {
    const res = await fetch(`${s.base}/api/backup`)
    assert.equal(res.status, 503, `erwartet 503, bekommen ${res.status}`)
    const fehler = await errorFrom(res)
    assert.match(fehler, /Datenordner/, 'die Meldung nennt den Weg nicht')
    assert.match(fehler, /Datenbank/, fehler)
  } finally {
    s.stop()
  }
})

test('Backup: ist der Umstieg gescheitert, kommt die db.json ins Archiv und nicht die leere Datenbank', async () => {
  // **Die andere Hälfte derselben Behebung.** Packte das Backup die Datenbank ein, obwohl sie
  // den Bestand gar nicht trägt, entstünde genau das mehrdeutige Archiv, das beim
  // Wiederherstellen Daten kostet: eine leere Datenbank neben einer vollen db.json. Damit führte
  // das Backup an der Sperre vorbei, die für diesen Zustand gerade erfunden wurde.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  // Ein negativer Zählerstand: Der Validator lehnt ihn ab, der Umstieg scheitert, und die
  // Datenbank bleibt offen und leer. Über die Oberfläche erzeugbar, also ein echter Fall.
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    settings: { houseName: 'Haus', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30 },
    units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }],
    tenancies: [], costItems: [],
    meters: [{ id: 'm1', name: 'Küche', unitId: 'u1', type: 'kaltwasser', unit: 'm³' }],
    readings: [{ id: 'r1', meterId: 'm1', date: '2024-12-31', value: -5 }],
    payments: [], closedSettlements: [],
  }))
  const s = await startServerIn(dataDir)
  try {
    const bericht = await jsonOf<HealthReport>(await fetch(`${s.base}/healthz`))
    assert.equal(bericht.database?.changeover.state, 'failed', 'der Umstieg ist wider Erwarten gelungen')

    const namen = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
      .getEntries().map((e) => e.entryName)
    assert.ok(namen.includes('db.json'), `die db.json fehlt im Archiv: ${namen.join(', ')}`)
    assert.equal(namen.includes('mietfuchs.sqlite'), false, `die leere Datenbank ist im Archiv: ${namen.join(', ')}`)
  } finally {
    s.stop()
  }
})

test('Wiederherstellen: führt das Archiv eine db.json, gilt sie und nicht die mitgebrachte Datenbank', async () => {
  // **Das ist der Aktualisierungsweg, und ohne diese Regel verliert er Daten.** Wer den Stand
  // von `main` fährt, hat eine lebende db.json und eine Datenbank, die auf dem Stand des
  // Umstiegstags stehengeblieben ist; sein Archiv führt beides. Ebenso, wer ein Backup zieht,
  // während der Umstieg gescheitert ist: Dann ist die Datenbank im Archiv leer und die db.json
  // trägt alles. Würde die mitgebrachte Datenbank einfach aktiviert, sähe der Vermieter nach der
  // Bestätigung „ok" ein leeres oder veraltetes Haus, schriebe hinein, und ab dem Augenblick
  // findet der Umstieg eine gefüllte Datenbank vor und läuft nie wieder. Die db.json wäre
  // dauerhaft abgehängt.
  //
  // Jede bisher veröffentlichte Version hat die db.json als lebenden Bestand geschrieben. Ein
  // Archiv, das eine führt, stammt also von dort, und sie ist das Neuere. Umgekehrt legt diese
  // Version keine db.json mehr ins Archiv, sobald die Datenbank den Bestand trägt; ein
  // mehrdeutiges Archiv kann ab jetzt gar nicht mehr entstehen.
  await withFilledDatabase(async (s, unit) => {
    const archiv = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
    assert.ok(archiv.getEntry('mietfuchs.sqlite'), 'das Archiv führt keine Datenbank')
    // Ein Archiv aus der Zeit davor: dieselbe Datenbank, dazu eine db.json mit dem neueren Stand.
    archiv.addFile('db.json', Buffer.from(jsonStand(['Aus der Datei EG', 'Aus der Datei OG']), 'utf8'))

    assert.equal((await restore(s, archiv.toBuffer())).status, 200)
    const namen = (await s.api<Unit[]>('/api/units')).map((u) => u.name)
    assert.deepEqual(namen, ['Aus der Datei EG', 'Aus der Datei OG'], 'die veraltete Datenbank hat gewonnen')
    assert.equal(namen.includes(unit.name), false)
    // Und der Bestand ist wirklich übernommen, nicht nur angezeigt.
    assert.equal((await unitRowsInDatabase(s.dataDir)).length, 2, 'die Datenbank trägt den Stand nicht')
  })
})

test('Wiederherstellen: die Einstellungen aus dem Archiv gelten sofort und überleben das nächste Speichern', async () => {
  // **Zwei Schäden hängen daran, und der zweite ist der teure.** Die Einstellungen liegen als
  // Kopie im Arbeitsspeicher (siehe die Begründung am Zwischenspeicher in index.ts). Frischt das
  // Wiederherstellen sie nicht auf, zeigt die Oberfläche bis zum nächsten Neustart den Stand von
  // vorher, und die gedruckte Abrechnung liest von dort **Vermietername und IBAN**. Schlimmer:
  // `PUT /api/settings` geht vom Zwischenspeicher aus, also schreibt die nächste ganz gewöhnliche
  // Änderung den veralteten Stand vollständig über den wiederhergestellten zurück.
  await withFilledDatabase(async (s) => {
    await s.api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ landlordName: 'Vermieter im Backup', iban: 'DE89370400440532013000' }),
    })
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    await s.api('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ landlordName: 'Vermieter danach', iban: 'DE02120300000000202051' }),
    })

    assert.equal((await restore(s, zip)).status, 200)
    const sofort = await s.api<ClientSettings>('/api/settings')
    assert.equal(sofort.landlordName, 'Vermieter im Backup', 'ohne Neustart gilt noch der alte Stand')
    assert.equal(sofort.iban, 'DE89370400440532013000', 'die IBAN steht im Kopf der gedruckten Abrechnung')

    // Eine beliebige andere Einstellung ändern, wie es ein Nutzer täte.
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ paymentDeadlineDays: 45 }) })
    const danach = await s.api<ClientSettings>('/api/settings')
    assert.equal(danach.paymentDeadlineDays, 45)
    assert.equal(danach.landlordName, 'Vermieter im Backup', 'der Stand von vor dem Wiederherstellen ist zurückgekehrt')
    assert.equal(danach.iban, 'DE89370400440532013000', 'die alte IBAN ist zurückgekehrt')
  })
})

test('Backup: das Archiv enthält die Datenbank und sagt, woher es stammt', async () => {
  await withFilledDatabase(async (s) => {
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
    const namen = zip.getEntries().map((e) => e.entryName)
    assert.ok(namen.includes('mietfuchs.sqlite'), namen.join(', '))
    assert.ok(namen.includes('mietfuchs-backup.json'), namen.join(', '))
    // Die db.json steht nur im Archiv, wenn es sie gibt. Auf einem Rechner, der nie eine hatte,
    // entsteht sie seit dem Umstieg der Routen gar nicht mehr.
    assert.equal(namen.includes('db.json'), fs.existsSync(path.join(s.dataDir, 'db.json')), namen.join(', '))

    const info: unknown = JSON.parse(zip.readAsText('mietfuchs-backup.json'))
    assert.ok(info !== null && typeof info === 'object')
    assert.equal(Reflect.get(info, 'app'), 'mietfuchs')
    assert.equal(typeof Reflect.get(info, 'version'), 'string')

    // Der Schnappschuss steht für sich: keine Beidatei, die im Archiv fehlen würde.
    for (const suffix of ['-wal', '-shm', '-journal']) {
      assert.ok(!namen.includes(`mietfuchs.sqlite${suffix}`), `${suffix} liegt im Archiv`)
    }
  })
})

test('Backup: Schlüssel und Zertifikat für HTTPS bleiben draußen (#528)', async () => {
  // Wie zugang.json: Nach dem Wiederherstellen auf einem anderen Rechner entsteht dort ein eigenes Zertifikat
  await withData(async (s) => {
    const pair = await ensureCertificate(s.dataDir)
    assert.ok(!('problem' in pair), 'problem' in pair ? pair.problem : '')
    assert.ok(fs.existsSync(path.join(s.dataDir, TLS_DIR, 'mietfuchs.key')))
    const namen = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())).getEntries().map((e) => e.entryName)
    assert.ok(namen.includes('mietfuchs.sqlite'), namen.join(', '))
    assert.deepEqual(namen.filter((n) => n.startsWith(`${TLS_DIR}/`) || n.includes('mietfuchs.key') || n.includes('mietfuchs.crt')), [], namen.join(', '))
  })
})

test('Backup: zwei gleichzeitige Anfragen liefern beide ein vollständiges Archiv', async () => {
  // Der Schnappschuss entsteht in einer Zwischendatei im Datenordner. Trügen zwei Anfragen
  // denselben Namen dafür, löschte die zweite, was die erste gerade packen will, und der Nutzer
  // bekäme ein Archiv ohne Datenbank oder einen Serverfehler. Zwei Klicks auf denselben Knopf
  // sind nichts Ausgefallenes.
  //
  // **Ehrlich dazu:** Dieser Test war auch mit dem früheren festen Namen grün, gemessen in drei
  // Läufen. Er stellt den Fehler also nicht nach, sondern hält die Eigenschaft fest. Verhindert
  // wurde er bis dahin allein davon, in welcher Reihenfolge Node die Fortsetzungen abarbeitet,
  // und das sagt weder die Schreibschlange zu noch der Treiber darunter. Der eigene Name je
  // Anfrage nimmt der Frage die Grundlage, statt sich auf diese Reihenfolge zu verlassen.
  await withFilledDatabase(async (s) => {
    const hole = async () => {
      const res = await fetch(`${s.base}/api/backup`)
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) }
    }
    const antworten = await Promise.all([hole(), hole(), hole()])
    antworten.forEach((antwort, i) => {
      assert.equal(antwort.status, 200, `Anfrage ${i + 1} scheiterte`)
      const namen = new AdmZip(antwort.body).getEntries().map((e) => e.entryName)
      assert.ok(namen.includes('mietfuchs.sqlite'), `Anfrage ${i + 1} ohne Datenbank: ${namen.join(', ')}`)
    })
  })
})

test('Backup: die Rundreise bringt auch die Datenbank zurück', async () => {
  await withFilledDatabase(async (s, unit) => {
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.deepEqual(await unitsInDatabase(s.dataDir), [unit.id])

    // Die Datenbank verfälschen, wie es ein Schaden täte. Die Routen lesen heute noch aus der
    // db.json, es fällt also nur auf, wenn wirklich in die Datenbank gesehen wird.
    const fremd = await connect(path.join(s.dataDir, 'mietfuchs.sqlite'))
    fremd.exec("DELETE FROM units")
    fremd.close()
    assert.deepEqual(await unitsInDatabase(s.dataDir), [])

    assert.equal((await restore(s, zip)).status, 200)
    assert.deepEqual(await unitsInDatabase(s.dataDir), [unit.id], 'die Datenbank ist wieder da')
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    // Die bisherige Datenbank liegt daneben, wie die db.json auch.
    assert.ok(fs.existsSync(path.join(s.dataDir, 'mietfuchs.sqlite.vor-restore')), 'die Sicherheitskopie fehlt')
  })
})

test('Backup: ein Archiv aus einer neueren Version wird abgelehnt, bevor etwas ersetzt ist', async () => {
  await withFilledDatabase(async (s, unit) => {
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))

    // Die Datenbank im Archiv bekommt eine Änderung am Aufbau, die diese Version nicht kennt.
    const abgelegt = path.join(s.dataDir, 'fremde.sqlite')
    fs.writeFileSync(abgelegt, entryData(zip, 'mietfuchs.sqlite'))
    const fremd = await connect(abgelegt)
    fremd.exec("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('aus-der-zukunft', 1893456000000)")
    fremd.close()
    zip.updateFile('mietfuchs.sqlite', fs.readFileSync(abgelegt))
    fs.rmSync(abgelegt)

    // Dazu eine veränderte db.json, damit sich beweisen lässt, dass nichts davon übernommen wurde.
    zip.updateFile('db.json', Buffer.from(JSON.stringify({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], settings: {} })))

    const r = await restore(s, zip.toBuffer())
    assert.equal(r.status, 400)
    assert.match(errorOf(r.body), /neueren Mietfuchs-Version/)
    assert.match(errorOf(r.body), /Das Archiv stammt aus: Mietfuchs/, errorOf(r.body))
    // Nichts ist ersetzt: weder die Wohnungen noch die Datenbank, und keine Sicherheitskopie.
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual(await unitsInDatabase(s.dataDir), [unit.id])
    assert.equal(fs.existsSync(path.join(s.dataDir, 'db.json.vor-restore')), false)
    assert.equal(fs.existsSync(path.join(s.dataDir, 'mietfuchs.sqlite.vor-restore')), false)
  })
})

test('Backup: ein Archiv mit beschädigter Datenbank wird abgelehnt', async () => {
  await withFilledDatabase(async (s, unit) => {
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
    const kaputt = entryData(zip, 'mietfuchs.sqlite')
    kaputt.fill(0x5a, 4096, 8192)
    zip.updateFile('mietfuchs.sqlite', kaputt)

    const r = await restore(s, zip.toBuffer())
    assert.equal(r.status, 400)
    assert.match(errorOf(r.body), /beschädigt/)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])
    assert.deepEqual(await unitsInDatabase(s.dataDir), [unit.id])
  })
})

test('Backup: ein Archiv ohne Datenbank baut sie aus der db.json neu auf', async () => {
  // Jedes Archiv, das vor dieser Version entstanden ist, sieht so aus. Die db.json zu ersetzen
  // und die alte Datenbank stehen zu lassen wäre der schlimmste Ausgang: Nach Aufgabe 6 sähe
  // der Nutzer eine Bestätigung und arbeitete mit den Daten von vorher weiter.
  await withFilledDatabase(async (s, unit) => {
    // Ein Archiv, wie es eine ältere Version gepackt hat: nur die db.json, keine Datenbank und
    // keine Herkunftsangabe. Es wird hier von Hand gebaut, denn ein heutiges Backup führt genau
    // das nicht mehr - und dieser Test steht gerade für die Archive, die bei den Nutzern schon
    // liegen.
    const alt = archive({}, {
      settings: {},
      units: [{ id: 'aus-dem-archiv', name: 'Aus dem Archiv', areaM2: 55, participates: true }],
      tenancies: [], costItems: [], meters: [], readings: [], payments: [],
    })

    // Der Stand vorher ist ein anderer, sonst bewiese der Test nichts.
    assert.deepEqual(await unitRowsInDatabase(s.dataDir), [unit.id], 'der Ausgangsstand stimmt nicht')

    assert.equal((await restore(s, alt)).status, 200)
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), ['aus-dem-archiv'])
    // Und die Datenbank ist aus der db.json neu entstanden, mit demselben Stand.
    assert.deepEqual(await unitRowsInDatabase(s.dataDir), ['aus-dem-archiv'], 'die Datenbank trägt den alten Stand')
  })
})

// ---------- Die Routen lesen und schreiben die Datenbank (#55, Aufgabe 6) ----------

test('Speichern landet in der Datenbank und nicht in der db.json', async () => {
  const s = await startServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    assert.deepEqual(await unitRowsInDatabase(s.dataDir), [unit.id], 'die Wohnung steht nicht in der Datenbank')
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.id), [unit.id])

    // Und die db.json wird nicht mehr fortgeschrieben. Sie bleibt, was sie nach dem Umstieg ist:
    // der Stand von damals, kein mitlaufendes Abbild.
    const jsonFile = path.join(s.dataDir, 'db.json')
    if (fs.existsSync(jsonFile)) {
      assert.ok(!fs.readFileSync(jsonFile, 'utf8').includes(unit.id), 'die Wohnung steht in der db.json')
    }
  } finally {
    s.stop()
  }
})

test('Ein unbekanntes Feld wird nicht mitgespeichert', async () => {
  // #60: `PUT /api/settings` und die CRUD-Routen übernahmen jeden Schlüssel des Rumpfes, auch
  // einen erfundenen, und er blieb dauerhaft im Datenbestand stehen. Mit Spalten gibt es für ihn
  // keinen Ort mehr.
  const s = await startServer()
  try {
    const angelegt = await s.api<Unit>('/api/units', {
      method: 'POST',
      body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true, fremdesFeld: 'bleibt haengen' }),
    })
    assert.ok(!JSON.stringify(angelegt).includes('bleibt haengen'), JSON.stringify(angelegt))
    const gelesen = await s.api<Unit[]>('/api/units')
    assert.ok(!JSON.stringify(gelesen).includes('bleibt haengen'), JSON.stringify(gelesen))

    // **Und bei den Einstellungen ebenso**, obwohl der Kommentar darüber sie seit jeher nennt:
    // Geprüft wurde bisher nur eine Wohnung. `PUT /api/settings` reicht unbekannte Schlüssel
    // durch bis zum Schreiben, und erst `settingsRow` lässt sie fallen. Dass sie dort und nicht
    // erst in der Antwort verschwinden, hält diese Zusicherung fest: Gelesen wird nach dem
    // Speichern aus der Datenbank.
    await s.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Erika', lieblingsfarbe: 'blau' }) })
    const einstellungen = await s.api<ClientSettings>('/api/settings')
    assert.equal(einstellungen.landlordName, 'Erika', 'das gültige Feld ist nicht angekommen')
    assert.ok(!JSON.stringify(einstellungen).includes('lieblingsfarbe'), JSON.stringify(einstellungen))
    const inDerDatenbank = await storedSettings(s)
    assert.ok(!JSON.stringify(inDerDatenbank).includes('lieblingsfarbe'), JSON.stringify(inDerDatenbank))
  } finally {
    s.stop()
  }
})

test('Aufzählungen: ein Wert, den Mietfuchs nicht kennt, ersetzt den gespeicherten nicht', async () => {
  // Eine neue Entscheidung aus dem Umstieg, die bisher keine Zeile festhielt. Über die db.json
  // wurde ein erfundener Umlageschlüssel übernommen und stand danach im Bestand; die Spalte
  // ließe ihn nicht zu. Statt die Eingabe mit einem technischen Befund abzulehnen, bleibt der
  // bisherige Wert stehen. Das ist die mildere Antwort, aber sie geschieht stillschweigend, und
  // genau deshalb gehört sie festgehalten: Wer sie später anders entscheidet, sieht es hier.
  const s = await startServer()
  try {
    const item = await s.api<CostItem>('/api/costItems', {
      method: 'POST',
      body: JSON.stringify({ year: 2024, category: 'Müllabfuhr', description: 'Abfall', amountCents: 12000, key: 'area' }),
    })
    const geaendert = await s.api<CostItem>(`/api/costItems/${item.id}`, {
      method: 'PUT',
      body: JSON.stringify({ key: 'nach-mondphase', meterType: 'plutonium' }),
    })
    assert.equal(geaendert.key, 'area', 'der erfundene Umlageschlüssel ist angekommen')
    assert.equal(geaendert.meterType, null, 'der erfundene Zählertyp ist angekommen')

    const meter = await s.api<Meter>('/api/meters', {
      method: 'POST',
      body: JSON.stringify({ name: 'Küche', unitId: null, type: 'kaltwasser', unit: 'm³' }),
    })
    const meterGeaendert = await s.api<Meter>(`/api/meters/${meter.id}`, {
      method: 'PUT',
      body: JSON.stringify({ type: 'plutonium' }),
    })
    assert.equal(meterGeaendert.type, 'kaltwasser', 'der erfundene Zählertyp ist angekommen')
  } finally {
    s.stop()
  }
})

test('Einstellungen landen in der Datenbank und überleben einen Neustart', async () => {
  // Sie werden im Arbeitsspeicher gehalten, weil sie auf fast jedem Weg gelesen und selten
  // geschrieben werden. Genau deshalb braucht es diesen Test: Ein Zwischenspeicher, der beim
  // Schreiben nicht bis zur Platte durchschlägt, sieht im laufenden Betrieb völlig richtig aus
  // und ist beim nächsten Start weg.
  const erster = await startServer()
  let dataDir: string
  try {
    dataDir = erster.dataDir
    await erster.api('/api/settings', { method: 'PUT', body: JSON.stringify({ landlordName: 'Erika am Park', paymentDeadlineDays: 45, desktopHintDismissed: '0.15.0' }) })
    assert.equal((await erster.api<ClientSettings>('/api/settings')).landlordName, 'Erika am Park')

    const connection = await connect(path.join(dataDir, 'mietfuchs.sqlite'))
    try {
      const zeilen = connection.rows('SELECT landlord_name, payment_deadline_days FROM settings')
      assert.deepEqual(zeilen, [['Erika am Park', 45]], 'die Einstellungen stehen nicht in der Datenbank')
    } finally {
      connection.close()
    }
    await stopKeepingData(erster)
  } catch (err) {
    erster.stop()
    throw err
  }
  const zweiter = await startServerIn(dataDir)
  try {
    const nachNeustart = await zweiter.api<ClientSettings>('/api/settings')
    assert.equal(nachNeustart.landlordName, 'Erika am Park', 'nach dem Neustart ist der Vermietername weg')
    assert.equal(nachNeustart.paymentDeadlineDays, 45)
    // „Später“ am Hinweis auf das Programmfenster (#517) gilt weiter für diese Version.
    assert.equal(nachNeustart.desktopHintDismissed, '0.15.0')
  } finally {
    zweiter.stop()
  }
})

test('Ohne Datenbank antwortet die Route, statt Daten vorzutäuschen', async () => {
  // Die Umkehrung des bisherigen Zustands: Bis zum Umstieg war eine nicht geöffnete Datenbank
  // harmlos, weil Mietfuchs mit der db.json weiterarbeitete. Jetzt liegen die Daten dort, und
  // ein Start ohne sie ist ein Start ohne Daten. Eine leere Liste wäre die schlimmste Antwort:
  // Sie sähe aus wie „Sie haben noch nichts erfasst".
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ohne-db-'))
  // Eine Datei, die keine Datenbank ist. Der Server startet trotzdem, damit die Oberfläche die
  // Meldung zeigen kann; die Datenrouten antworten aber nicht mit Daten.
  fs.writeFileSync(path.join(dataDir, 'mietfuchs.sqlite'), 'Das ist ein Brief und keine Datenbank.', 'utf8')
  const s = await startServerIn(dataDir)
  try {
    const res = await fetch(`${s.base}/api/units`)
    assert.equal(res.status, 503, `erwartet 503, bekommen ${res.status}`)
    const meldung = errorOf(await jsonOf<{ error?: string }>(res))
    assert.match(meldung, /Datenbank/)

    // **Und auf jeder anderen Datenroute ebenso, nicht nur beim Lesen.** Geprüft war bisher nur
    // dieses eine GET, dabei ist das Schreiben der Ausgang, dessentwegen es die Sperre gibt:
    // Was der Vermieter in eine leere Datenbank hineinschriebe, stünde danach als zweiter
    // Bestand da. Eine neue Route, die `database.db` unmittelbar benutzte, ginge an der
    // Nahtstelle vorbei, ohne dass irgendetwas rot würde.
    const gesperrt: [string, string, string | undefined][] = [
      ['POST', '/api/units', JSON.stringify({ name: 'EG', areaM2: 80, participates: true })],
      ['PUT', '/api/units/egal', JSON.stringify({ name: 'EG' })],
      ['DELETE', '/api/units/egal', undefined],
      ['GET', '/api/units/egal/dependents', undefined],
      ['GET', '/api/settlement/2024', undefined],
      ['GET', '/api/consumption/2024', undefined],
      ['GET', '/api/rentledger/2024', undefined],
      ['GET', '/api/taxreport/2024', undefined],
      ['POST', '/api/settlement/2024/close', JSON.stringify({})],
      ['DELETE', '/api/settlement/2024/close', undefined],
    ]
    for (const [method, pfad, body] of gesperrt) {
      const antwort = await fetch(`${s.base}${pfad}`, {
        method,
        ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body }),
      })
      assert.equal(antwort.status, 503, `${method} ${pfad} antwortet ${antwort.status} statt 503`)
    }
    // Die Wohnung ist auch wirklich nirgends gelandet.
    assert.equal(fs.existsSync(path.join(dataDir, 'db.json')), false, 'es ist doch eine db.json entstanden')

    // Nicht über `s.api`: Der Helfer wirft bei allem außer 200, und genau das tut /healthz hier
    // zu Recht. Ein Container, der den Zustand abfragt, soll einen Fehler sehen und keine 200
    // mit „error" im Rumpf.
    const health = await fetch(`${s.base}/healthz`)
    assert.equal(health.status, 503, 'der Zustandsbericht meldet sich als gesund')
    const bericht = await jsonOf<HealthReport>(health)
    if (!bericht.database) assert.fail('der Zustandsbericht nennt die Datenbank nicht')
    assert.equal(bericht.database.open, false)
    // Ab jetzt ist das ein Fehler und kein Hinweis: Ein Container soll ihn sehen.
    assert.equal(bericht.status, 'error', `der Bericht meldet „${bericht.status}"`)
    // **Der Grund steht in der Meldung jeder Route** und nicht nur auf der Konsole: Die sieht niemand, der Mietfuchs aus
    // dem Store, dem Startmenü oder dem Programmfenster startet. Sonst blieb der Vermieter mit „keine Verbindung“ allein.
    assert.ok(meldung.includes(bericht.database.detail), `der Grund „${bericht.database.detail}“ fehlt in „${meldung}“`)
    assert.doesNotMatch(meldung, /Meldung beim Start/)
  } finally {
    s.stop()
  }
})

// Durchsicht vor 0.15.0 (Daten, 6): Lässt sich die Datenbank nicht öffnen, bietet der Hinweis oben „Backup einspielen“
// an (components/Database.tsx). Das muss dann auch gehen, und die Datei, die sich nicht öffnen ließ, bleibt erhalten:
// Sie kann aus einer neueren Fassung stammen und den jüngsten Stand tragen.
test('Wiederherstellen: auch wenn sich die Datenbank nicht öffnen lässt; die alte Datei bleibt als vor-restore', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-zu-'))
  const kaputt = 'Das ist ein Brief und keine Datenbank.'
  fs.writeFileSync(path.join(dataDir, 'mietfuchs.sqlite'), kaputt, 'utf8')
  const s = await startServerIn(dataDir)
  try {
    assert.equal((await fetch(`${s.base}/api/units`)).status, 503)
    const daten = { settings: {}, units: [{ id: 'u1', name: 'EG', areaM2: 80, participates: true }], tenancies: [], costItems: [], meters: [], readings: [], payments: [] }
    const r = await restore(s, archive({}, daten))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual((await s.api<Unit[]>('/api/units')).map((u) => u.name), ['EG'])
    assert.equal(fs.readFileSync(path.join(dataDir, 'mietfuchs.sqlite.vor-restore'), 'utf8'), kaputt)
  } finally {
    s.stop()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

// #802, Durchsicht Daten D1: Der Zähler der Belegnummern steht in der Datenbank. Spielt man einen älteren Stand ein,
// darf eine seither vergebene Nummer nicht noch einmal vergeben werden.
const note = async (s: Server, title: string): Promise<number | null> =>
  (await s.api<{ serial: number | null }>('/api/documents', { method: 'POST', body: JSON.stringify({ kind: 'notiz', date: '2025-01-01', title, text: title }) })).serial

test('Backup: nach dem Einspielen eines älteren Stands vergibt Mietfuchs keine Belegnummer zweimal', async () => {
  const s = await startServer()
  try {
    assert.equal(await note(s, 'eins'), 1)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal(await note(s, 'zwei'), 2)
    assert.equal((await restore(s, backup)).status, 200)
    assert.equal(await note(s, 'drei'), 3)
  } finally {
    s.stop()
  }
})

// Integrationsdurchsicht 0.22 (#802): Ein Backup von vor 0.22 hat keine Belegnummern. Beim Einspielen nummeriert der
// Datenschritt 0124 seinen Bestand ab 1, und Nummern, die diese Installation schon vergeben hatte, kamen wieder. Die
// Nummern eines solchen Archivs beginnen deshalb nach der höchsten bisherigen.
async function archiveBefore0124(): Promise<Buffer> {
  const quelle = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-vor-0124-'))
  try {
    // Ein Stand vor dem Schritt 0124: ein Beleg an einer Position und eine Notiz.
    const c = await migrateUpTo(quelle, '0124_unterlagen')
    try {
      c.exec(`INSERT OR IGNORE INTO properties (id, name, kind, address) VALUES ('objekt-1', 'Haus', 'mfh', '')`)
      c.exec(`INSERT INTO uploads (file, original_name, mime_type, size_bytes, sha256, uploaded_at, kind) VALUES ('1700000000000_beleg.pdf', 'beleg.pdf', 'application/pdf', 10, 'x', '2025-01-01T10:00:00.000Z', 'receipt')`)
      c.exec(`INSERT INTO cost_items (id, period, category, description, amount_cents, key, property_id, invoice_file, participants_limited)
        VALUES ('k1', '2025-01', 'Grundsteuer', 'Grundsteuer', 10000, 'area', 'objekt-1', '1700000000000_beleg.pdf', 0)`)
      c.exec(`INSERT INTO documents (id, property_id, subject_label, kind, date, title, text, in_tax_zip, created_at)
        VALUES ('d1', 'objekt-1', 'Objekt Haus', 'notiz', '2025-01-01', 'Alt', 'Alt', 0, '2025-01-02T10:00:00.000Z')`)
    } finally {
      c.close()
    }
    const zip = new AdmZip()
    zip.addFile('mietfuchs.sqlite', fs.readFileSync(path.join(quelle, 'mietfuchs.sqlite')))
    zip.addFile('uploads/1700000000000_beleg.pdf', Buffer.from('%PDF-1.4 beleg'))
    return zip.toBuffer()
  } finally {
    fs.rmSync(quelle, { recursive: true, force: true })
  }
}
async function serialsAfterRestore(s: Server, zip: Buffer): Promise<{ uploads: unknown[], documents: unknown[], next: number }> {
  const r = await restore(s, zip)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const db = await besideServer(s.dataDir)
  try {
    return {
      uploads: db.rows('SELECT file, serial FROM uploads').map((x) => [x[0], Number(x[1])]),
      documents: db.rows('SELECT id, serial FROM documents').map((x) => [x[0], Number(x[1])]),
      next: Number(db.rows('SELECT next FROM serial_counter')[0]?.[0]),
    }
  } finally {
    db.close()
  }
}

test('Backup von vor 0.22: die Belege bekommen Nummern nach den bisher vergebenen', async () => {
  const s = await startServer()
  try {
    assert.equal(await note(s, 'eins'), 1)
    assert.deepEqual(await serialsAfterRestore(s, await archiveBefore0124()), {
      uploads: [['1700000000000_beleg.pdf', 2]], documents: [['d1', 3]], next: 4,
    })
    assert.equal(await note(s, 'danach'), 4)
  } finally {
    s.stop()
  }
})

// Ohne Vorgeschichte bleibt es bei 1: Hat die Installation noch keine Nummer vergeben, nummeriert der Schritt wie bisher.
test('Backup von vor 0.22: ohne bisher vergebene Nummern beginnen sie bei 1', async () => {
  const s = await startServer()
  try {
    assert.deepEqual(await serialsAfterRestore(s, await archiveBefore0124()), {
      uploads: [['1700000000000_beleg.pdf', 1]], documents: [['d1', 2]], next: 3,
    })
  } finally {
    s.stop()
  }
})

// ---------- Belege, die nur als Verweis im Ordner liegen (#1294) ----------

test('Backup: Ein Beleg oder Dokument als Verweis kommt mit seinem Inhalt mit, was ins Leere zeigt, wird genannt', async () => {
  await withData(async (s, { file }) => {
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
    const uploads = path.join(s.dataDir, 'uploads')
    const outsource = (dir: string, name: string): string => {
      const target = path.join(elsewhere, name)
      fs.renameSync(path.join(dir, name), target)
      fs.symlinkSync(target, path.join(dir, name))
      return target
    }
    const [property] = await s.api<{ id: string }[]>('/api/properties')
    const documents: string[] = []
    for (const title of ['Vertrag', 'Verschollen']) {
      const fd = new FormData()
      fd.append('file', new Blob([Buffer.from(`%PDF-${title}`)], { type: 'application/pdf' }), `${title}.pdf`)
      const sent = fileOf(await jsonOf<UploadBody>(await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })))
      const filed = await fetch(`${s.base}/api/uploads/${encodeURIComponent(sent)}/as-document`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ propertyId: property.id, kind: 'mietvertrag', title, date: '2026-01-02' }) })
      assert.ok(filed.ok, await filed.text())
      documents.push(fs.readdirSync(path.join(s.dataDir, 'dokumente')).find((n) => n.endsWith(`${title}.pdf`)) ?? assert.fail(title))
    }
    outsource(uploads, file)
    outsource(path.join(s.dataDir, 'dokumente'), documents[0])
    assert.equal((await s.api<BackupStatus>('/api/backup/status?files=1')).missing, undefined)
    fs.rmSync(outsource(path.join(s.dataDir, 'dokumente'), documents[1]))
    fs.symlinkSync(path.join(elsewhere, 'gibt-es-nicht.pdf'), path.join(uploads, 'leer.pdf'))
    fs.symlinkSync('kreis.pdf', path.join(uploads, 'kreis.pdf'))
    // Ein Ordner ist kein Beleg, auch nicht über einen Verweis; er wird übergangen wie jeder Unterordner
    fs.symlinkSync(elsewhere, path.join(uploads, 'ordner'))

    // Mit dem Titel, nicht dem Namen in der Ablage; ohne Zeile bleibt nur der Dateiname
    const missing = ['Verschollen', 'kreis.pdf', 'leer.pdf']
    const shown = (await s.api<BackupStatus>('/api/backup/status?files=1')).missing
    assert.equal(shown?.count, 3)
    assert.deepEqual(shown?.files.map((f) => [f.label, f.removable]), [['Verschollen', true], ['kreis.pdf', false], ['leer.pdf', false]])
    assert.match(shown?.files[1].note ?? '', /Verweis im Ordner „uploads“.*löschen Sie ihn dort/)
    const res = await fetch(`${s.base}/api/backup`)
    assert.equal(res.status, 200)
    const backup = Buffer.from(await res.arrayBuffer())
    const names = new AdmZip(backup).getEntries().map((e) => e.entryName)
    assert.deepEqual(names.filter((n) => /^(uploads|dokumente)/.test(n)).sort(), [`dokumente/${documents[0]}`, `uploads/${file}`])

    const other = await startServer()
    try {
      const restored = await restore(other, backup)
      assert.equal(restored.status, 200, JSON.stringify(restored.body))
      const arrived = path.join(other.dataDir, 'uploads', file)
      assert.ok(fs.lstatSync(arrived).isFile())
      assert.equal(fs.readFileSync(arrived, 'utf8'), '%PDF-Beleg')
      assert.equal(fs.readFileSync(path.join(other.dataDir, 'dokumente', documents[0]), 'utf8'), '%PDF-Vertrag')
      const notes = (restored.body as { notes?: string[] }).notes?.join() ?? ''
      for (const name of missing) assert.ok(notes.includes(`„${name}“`), notes)
    } finally {
      other.stop()
      fs.rmSync(elsewhere, { recursive: true, force: true })
    }
  })
})

// Durchsicht von #1294
const fileDocument = async (s: Server, title: string): Promise<void> => {
  const [property] = await s.api<{ id: string }[]>('/api/properties')
  const fd = new FormData()
  fd.append('file', new Blob([Buffer.from(`%PDF-${title}`)], { type: 'application/pdf' }), `${title}.pdf`)
  const sent = fileOf(await jsonOf<UploadBody>(await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })))
  const filed = await fetch(`${s.base}/api/uploads/${encodeURIComponent(sent)}/as-document`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ propertyId: property.id, kind: 'mietvertrag', title, date: '2026-01-02' }) })
  assert.ok(filed.ok, await filed.text())
}

test('Backup: Lässt sich ein Ordner nicht lesen, entsteht keines, und die Meldung nennt ihn', { skip: process.getuid === undefined || process.getuid() === 0 }, async () => {
  await withData(async (s) => {
    await fileDocument(s, 'Vertrag')
    // 0444: Die Namen lassen sich lesen, die Dateien nicht
    for (const [folder, mode] of [['dokumente', 0], ['uploads', 0], ['dokumente', 0o444]] as const) {
      const dir = path.join(s.dataDir, folder)
      fs.chmodSync(dir, mode)
      try {
        const res = await fetch(`${s.base}/api/backup`)
        assert.equal(res.status, 500)
        const message = await errorFrom(res)
        assert.match(message, new RegExp(`Ordner „${folder}“.*lässt sich nicht lesen`))
        assert.doesNotMatch(message, /Datenbank/)
      } finally {
        fs.chmodSync(dir, 0o755)
      }
      assert.equal((await s.api<BackupStatus>('/api/backup/status')).lastDownloadAt, null)
      assert.deepEqual(fs.readdirSync(s.dataDir).filter((n) => n.endsWith('.backup')), [], 'kein Schnappschuss bleibt liegen')
    }
  })
})

test('Backup: Dateien, die der Bestand nennt und die im Ordner fehlen, stehen im Hinweis, bei vielen als Zahl', async () => {
  await withData(async (s) => {
    for (let i = 1; i <= 7; i++) await fileDocument(s, `Vertrag ${i}`)
    // Der Datenträger ist nicht eingehängt
    fs.renameSync(path.join(s.dataDir, 'dokumente'), path.join(s.dataDir, 'weg'))
    fs.symlinkSync(path.join(s.dataDir, 'nicht-eingehaengt'), path.join(s.dataDir, 'dokumente'))
    // Das Cockpit fragt ohne `files`, dafür wird kein Ordner gelesen
    assert.equal((await s.api<BackupStatus>('/api/backup/status')).missing, undefined)
    const { missing } = await s.api<BackupStatus>('/api/backup/status?files=1')
    assert.equal(missing?.count, 7)
    assert.deepEqual(missing?.files.map((f) => f.label), ['Vertrag 1', 'Vertrag 2', 'Vertrag 3', 'Vertrag 4', 'Vertrag 5'])
    // Der ganze Ordner fehlt: ohne den bewussten zweiten Schritt lässt sich nichts austragen, auch nicht an der Karte vorbei
    assert.deepEqual(missing?.folders, ['dokumente'])
    assert.ok(missing?.files.every((f) => f.doubtful))
    const refused = await fetch(`${s.base}/api/missing-files/dokumente/${encodeURIComponent(missing?.files[0].file ?? '')}?confirm=1`, { method: 'DELETE' })
    assert.equal(refused.status, 409)
    assert.match(await errorFrom(refused), /Datenträger/)
    const res = await fetch(`${s.base}/api/backup`)
    assert.equal(res.status, 200)
    const archive = Buffer.from(await res.arrayBuffer())
    // Nur die Zahl und die ersten Namen: Die Auskunft wird nur bis 1 MB gelesen
    assert.deepEqual(JSON.parse(new AdmZip(archive).readAsText('mietfuchs-backup.json')).missing, { count: 7, names: ['Vertrag 1', 'Vertrag 2', 'Vertrag 3', 'Vertrag 4', 'Vertrag 5'] })
    const other = await startServer()
    try {
      const restored = await restore(other, archive)
      assert.match(String((restored.body as { notes?: string[] }).notes), /„Vertrag 5“ und 2 weitere fehlten schon/)
    } finally {
      other.stop()
    }
  })
})

// /proc liefert beides ohne Umweg: `mem` sieht aus wie eine lesbare Datei und scheitert erst beim Lesen, `version` hat
// mehr Inhalt, als ihre Größe sagt (wie eine Datei, die während des Packens wächst).
test('Backup: Bricht es beim Lesen einer Datei ab, sagt der Stand, an welcher, und es zählt nicht', { skip: !fs.existsSync('/proc/self/mem') }, async () => {
  await withData(async (s) => {
    const uploads = path.join(s.dataDir, 'uploads')
    fs.symlinkSync('/proc/version', path.join(uploads, 'waechst.pdf'))
    const backup = async () => Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    assert.equal(new AdmZip(await backup()).readAsText('uploads/waechst.pdf'), fs.readFileSync('/proc/version', 'utf8'))
    const before = await s.api<BackupStatus>('/api/backup/status')
    assert.ok(before.lastDownloadAt)
    fs.symlinkSync('/proc/self/mem', path.join(uploads, 'kaputt.pdf'))
    await assert.rejects(backup())
    const after = await s.api<BackupStatus>('/api/backup/status')
    assert.deepEqual([after.lastDownloadAt, after.failure?.file], [before.lastDownloadAt, 'kaputt.pdf'])
    fs.rmSync(path.join(uploads, 'kaputt.pdf'))
    await backup()
    assert.equal((await s.api<BackupStatus>('/api/backup/status')).failure, undefined)
  })
})

// Sonst packte das nächste Backup eine fremde Datei des Rechners ein
test('Wiederherstellen: Ein Eintrag, der sich als Verweis ausgibt, wird eine gewöhnliche Datei', async () => {
  await withData(async (s) => {
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer()))
    zip.addFile('uploads/verweis.pdf', Buffer.from('/etc/hostname'))
    const entry = zip.getEntry('uploads/verweis.pdf') ?? assert.fail('kein Eintrag')
    entry.attr = (0o120777 << 16) >>> 0
    entry.header.made = (3 << 8) | 20
    const crafted = zip.toBuffer()
    assert.equal((new AdmZip(crafted).getEntry('uploads/verweis.pdf')?.attr ?? 0) >>> 28, 0o12, 'der Eintrag gibt sich als Verweis aus')
    const restored = await restore(s, crafted)
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    const arrived = path.join(s.dataDir, 'uploads', 'verweis.pdf')
    assert.ok(fs.lstatSync(arrived).isFile())
    assert.equal(fs.readFileSync(arrived, 'utf8'), '/etc/hostname')
  })
})

const missingOf = async (s: Server) => (await s.api<BackupStatus>('/api/backup/status?files=1')).missing
const removeEntry = (s: Server, store: string, file: string, query = '') =>
  fetch(`${s.base}/api/missing-files/${store}/${encodeURIComponent(file)}${query}`, { method: 'DELETE' })

test('Fehlende Datei: Ihr Eintrag lässt sich entfernen, samt Beleg an der Position, und im Verlauf zurückholen', async () => {
  await withData(async (s, { file }) => {
    const item = await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ year: 2025, category: 'Müllbeseitigung', description: 'Müll', amountCents: 12000, key: 'area', invoiceFile: file }) })
    const [property] = await s.api<{ id: string }[]>('/api/properties')
    const loan = await s.api<{ id: string }>('/api/loans', { method: 'POST', body: JSON.stringify({ label: 'Hausbank', amountCents: 10_000_000, paidOutOn: '2019-04-01', firstPaymentOn: '2019-05-31', splits: [{ validFrom: null, parts: [{ propertyId: property.id, unitId: null, amountCents: 10_000_000 }] }] }) })
    await s.api(`/api/loans/${loan.id}/files`, { method: 'POST', body: JSON.stringify({ file, year: 2025 }) })
    const here = path.join(s.dataDir, 'uploads', file)
    const away = path.join(s.dataDir, 'weg.pdf')

    // Da, und wieder da: nichts wird entfernt
    assert.equal((await removeEntry(s, 'uploads', file)).status, 409)
    fs.renameSync(here, away)
    assert.deepEqual((await missingOf(s))?.files, [{ store: 'uploads', file, label: 'Gebührenbescheid Müll.pdf', uses: ['Kostenposition „Müll“ (2025)', 'Darlehen „Hausbank“'], removable: true, doubtful: true }])
    fs.renameSync(away, here)
    const back = await removeEntry(s, 'uploads', file)
    assert.equal(back.status, 409)
    assert.match(await errorFrom(back), /fehlt nicht/)
    const before = await dumpStock(s.dataDir)

    fs.renameSync(here, away)
    assert.equal((await removeEntry(s, 'uploads', file, '?lost=1')).status, 200)
    assert.equal(await missingOf(s), undefined)
    const [left] = (await s.api<CostItem[]>('/api/costItems')).filter((c) => c.id === item.id)
    assert.equal(left.amountCents, 12000)
    assert.ok(!left.invoiceFile)
    const [entry] = await journalOf(s)
    assert.equal(entry.title, 'Eintrag ohne Datei entfernt: Gebührenbescheid Müll.pdf')

    // Die Datei fehlte schon vorher, daran scheitert der Rücksprung nicht; auch nicht der Rücksprung des Rücksprungs
    await revert(s, entry.id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
    assert.equal((await missingOf(s))?.count, 1)
    await revert(s, (await journalOf(s))[0].id)
    assert.equal(await missingOf(s), undefined)
    await revert(s, (await journalOf(s))[0].id)
    assert.deepEqual(await dumpStock(s.dataDir), before)
  })
})

test('Fehlende Datei: Ein Verweis ins Leere geht mit in den Papierkorb und kommt mit dem Rücksprung zurück', async () => {
  await withData(async (s, { file }) => {
    const here = path.join(s.dataDir, 'uploads', file)
    fs.renameSync(here, path.join(s.dataDir, 'ausgelagert.pdf'))
    fs.symlinkSync('../nicht-da.pdf', here)
    assert.equal((await removeEntry(s, 'uploads', file)).status, 200)
    assert.equal(fs.lstatSync(here, { throwIfNoEntry: false }), undefined)
    assert.equal(await missingOf(s), undefined)
    await revert(s, (await journalOf(s))[0].id)
    assert.equal(fs.readlinkSync(here), '../nicht-da.pdf')
    assert.equal((await missingOf(s))?.files[0].removable, true)
  })
})

test('Fehlende Datei: Aufbewahrung und Sperre eines Dokuments gelten auch hier', async () => {
  await withData(async (s) => {
    await fileDocument(s, 'Vertrag')
    const dir = path.join(s.dataDir, 'dokumente')
    const [name] = fs.readdirSync(dir)
    fs.renameSync(path.join(dir, name), path.join(s.dataDir, 'weg.pdf'))
    const set = async (column: 'retain_until' | 'locked_until', rule: string) => {
      const c = await besideServer(s.dataDir)
      try { c.rows(`UPDATE documents SET ${column} = '2099-12-31', ${rule}`) } finally { c.close() }
    }
    await set('retain_until', "retain_rule = 'custom'")
    assert.equal((await missingOf(s))?.files[0].retainUntil, '2099-12-31')
    assert.match(await errorFrom(await removeEntry(s, 'dokumente', name, '?lost=1')), /aufbewahr/i)
    await set('locked_until', "lock_rule = '14b-ustg'")
    const file = (await missingOf(s))?.files[0]
    assert.equal(file?.removable, false)
    assert.match(file?.note ?? '', /31\.12\.2099 \(§ 14b/)
    assert.equal((await removeEntry(s, 'dokumente', name, '?confirm=1&lost=1')).status, 409)
  })
})

test('Fehlende Datei: Ein Verweis auf eine Datei ohne Leserecht fehlt nicht, ihr Eintrag bleibt', { skip: process.getuid === undefined || process.getuid() === 0 }, async () => {
  await withData(async (s, { file }) => {
    const here = path.join(s.dataDir, 'uploads', file)
    const target = path.join(s.dataDir, 'ausgelagert.pdf')
    fs.renameSync(here, target)
    fs.symlinkSync(target, here)
    fs.chmodSync(target, 0)
    const shown = (await missingOf(s))?.files[0]
    assert.equal(shown?.removable, false)
    assert.match(shown?.note ?? '', /darf sie aber nicht lesen/)
    assert.equal((await removeEntry(s, 'uploads', file)).status, 409)
    assert.equal((await s.api<UploadInfo[]>('/api/uploads')).length, 1)
  })
})

// Durchsicht: ein abgehängter Einhängepunkt ist ein leerer Ordner, und neue Belege kommen inzwischen dazu
test('Fehlende Datei: Ist der Ordner leer oder fehlt die Hälfte, braucht das Entfernen den zweiten Schritt', async () => {
  await withData(async (s, { file }) => {
    const uploads = path.join(s.dataDir, 'uploads')
    const add = async (n: string) => {
      const fd = new FormData()
      fd.append('file', new Blob([Buffer.from(`%PDF-${n}`)], { type: 'application/pdf' }), `${n}.pdf`)
      return fileOf(await jsonOf<UploadBody>(await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })))
    }
    const old = [file, await add('a')]
    for (const f of old) fs.rmSync(path.join(uploads, f))
    // macOS und Windows legen solche Dateien selbst an
    fs.writeFileSync(path.join(uploads, '.DS_Store'), '')
    assert.deepEqual((await missingOf(s))?.files.map((f) => f.doubtful), [true, true])
    assert.deepEqual((await missingOf(s))?.folders, ['uploads'])
    const refused = await removeEntry(s, 'uploads', file)
    assert.equal(refused.status, 409)
    assert.match(await errorFrom(refused), /Datenträger/)

    // Zwei fehlen, eine ist da: Das sind einzelne Dateien
    const c = await add('c')
    assert.deepEqual((await missingOf(s))?.files.map((f) => f.doubtful), [undefined, undefined])
    assert.equal((await missingOf(s))?.folders, undefined)
    // Drei von sechs
    const d = await add('d')
    await add('e')
    fs.rmSync(path.join(uploads, c))
    await add('f')
    assert.deepEqual((await missingOf(s))?.folders, ['uploads'])
    assert.equal((await removeEntry(s, 'uploads', file)).status, 409)
    assert.equal((await removeEntry(s, 'uploads', file, '?lost=1')).status, 200)
    assert.ok(fs.existsSync(path.join(uploads, d)))
  })
})

// Die Liste der Belege trägt die Zeile einer zurückgekehrten Datei nach, neben der Anfrage
const backfilled = async (s: Server, file: string): Promise<void> => {
  const until = Date.now() + 10_000
  while (!(await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)?.sha256) {
    assert.ok(Date.now() < until, 'nicht nachgetragen')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

for (const target of ['Eintrag', 'Eintrag davor'] as const) {
  test(`Fehlende Datei: Kommt sie nach dem Entfernen zurück, geht der Rücksprung trotzdem (${target})`, async () => {
    await withData(async (s, { file }) => {
      await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ year: 2025, category: 'Müllbeseitigung', description: 'Müll', amountCents: 12000, key: 'area', invoiceFile: file }) })
      let before = await dumpStock(s.dataDir)
      if (target === 'Eintrag davor') await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ year: 2025, category: 'Grundsteuer', description: 'Steuer', amountCents: 100, key: 'area' }) })
      else before = await dumpStock(s.dataDir)
      const from = (await journalOf(s))[0].id
      const here = path.join(s.dataDir, 'uploads', file)
      const away = path.join(s.dataDir, 'weg.pdf')
      fs.renameSync(here, away)
      assert.equal((await removeEntry(s, 'uploads', file, '?lost=1')).status, 200)
      const removed = (await journalOf(s))[0].id
      fs.renameSync(away, here)
      await backfilled(s, file)
      // Was seither am nachgetragenen Beleg geändert wurde, steht im Verlauf und wird mit zurückgenommen
      await s.api(`/api/uploads/${encodeURIComponent(file)}`, { method: 'PUT', body: JSON.stringify({ year: 2024 }) })
      const later = await dumpStock(s.dataDir)
      await revert(s, target === 'Eintrag' ? removed : from)
      assert.deepEqual(await dumpStock(s.dataDir), before)
      assert.ok(fs.existsSync(here))
      await revert(s, (await journalOf(s))[0].id)
      assert.deepEqual(await dumpStock(s.dataDir), later)
      assert.ok(fs.existsSync(here))
    })
  })
}

test('Fehlende Datei: Trägt die nachgetragene Zeile Angaben, die nicht im Verlauf stehen, lehnt der Rücksprung ab', async () => {
  await withData(async (s, { file }) => {
    const here = path.join(s.dataDir, 'uploads', file)
    const away = path.join(s.dataDir, 'weg.pdf')
    fs.renameSync(here, away)
    assert.equal((await removeEntry(s, 'uploads', file, '?lost=1')).status, 200)
    fs.renameSync(away, here)
    await backfilled(s, file)
    const c = await besideServer(s.dataDir)
    try { c.rows('UPDATE uploads SET year = 2023') } finally { c.close() }
    const before = await dumpStock(s.dataDir)
    const [entry] = await journalOf(s)
    const preview = await s.api<{ refusals: string[] }>(`/api/journal/${entry.id}/revert/preview`, { method: 'POST', body: JSON.stringify({ mode: 'including' }) })
    assert.match(preview.refusals.join(), /Beleg „.*“.*wieder.*eingetragen/)
    assert.deepEqual(await dumpStock(s.dataDir), before)
  })
})

test('Fehlende Datei: Nach einem späteren gewöhnlichen Löschen lehnt der Rücksprung eine verschwundene Datei wieder ab', async () => {
  await withData(async (s, { file }) => {
    const here = path.join(s.dataDir, 'uploads', file)
    const away = path.join(s.dataDir, 'weg.pdf')
    fs.renameSync(here, away)
    assert.equal((await removeEntry(s, 'uploads', file, '?lost=1')).status, 200)
    fs.renameSync(away, here)
    await backfilled(s, file)
    await s.api(`/api/uploads/${encodeURIComponent(file)}`, { method: 'DELETE' })
    fs.rmSync(path.join(s.dataDir, 'papierkorb', 'uploads', file))
    const [entry] = await journalOf(s)
    const preview = await s.api<{ refusals: string[] }>(`/api/journal/${entry.id}/revert/preview`, { method: 'POST', body: JSON.stringify({ mode: 'including' }) })
    assert.match(preview.refusals.join(), /weder im Datenordner noch im Papierkorb/)
  })
})
