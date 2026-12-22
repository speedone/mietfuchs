// Integrationstests gegen den echten Server: Belegordner und die Routen der Belegbuchung.
//
// Jeder Test startet den Server als eigenen Prozess mit NKA_DATA_DIR auf einem Wegwerf-Ordner;
// die gemeinsamen Helfer stehen in testing/api.ts. Bis #263 stand dieser Teil mit allen anderen
// in api.test.ts und lief mit ihnen nacheinander.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import AdmZip from 'adm-zip'
import { createHash } from 'node:crypto'
import { assessments as assessmentsTable, uploads as uploadsTable } from '../src/db/schema.ts'
import type {
  AssessmentView, BookingPreview, CostItem, Property, TaxReport, Unit, UploadCoverage, UploadEntry, UploadInfo,
} from '../../shared/types.ts'
import {
  LONG_TEXT, PDF, RECHNUNGEN, type Server, type UploadBody, type Vorschau, archive, assessmentOf, chatRequests, evaluate, fileOf, firstMessage, grundsteuer, inDatabase, jsonOf, postJson, putJson, restore, startServer, until, uploadBelegFile, withOllama, withProperties,
} from '../testing/api.ts'

// ---------- Belegordner (#170) ----------

test('Belegordner (#170): die Liste nennt Prüfsumme, Originalname und Hochladezeit; gleicher Inhalt ist erkennbar', async () => {
  const s = await startServer()
  try {
    const vorher = Date.now()
    const a = await uploadBelegFile(s, '%PDF-Grundsteuer', 'Grundsteuer 2025.pdf')
    const b = await uploadBelegFile(s, '%PDF-Grundsteuer', 'Kopie.pdf')
    const c = await uploadBelegFile(s, '%PDF-anders', 'Wasser.pdf')
    const list = await s.api<UploadInfo[]>('/api/uploads')
    const of = (file: string) => list.find((u) => u.file === file) ?? assert.fail(`${file} fehlt`)
    assert.equal(of(a).sha256, of(b).sha256, 'gleicher Inhalt, gleiche Prüfsumme')
    assert.notEqual(of(a).sha256, of(c).sha256)
    assert.match(of(a).sha256, /^[0-9a-f]{64}$/)
    assert.match(of(a).originalName, /^Grundsteuer.2025\.pdf$/)
    assert.equal(of(a).mimeType, 'application/pdf')
    const zeit = new Date(of(a).uploadedAt).getTime()
    assert.ok(zeit >= vorher - 1000 && zeit <= Date.now() + 1000, `Hochladezeit ${of(a).uploadedAt}`)
  } finally {
    s.stop()
  }
})

// Die Angaben zu einem Beleg, an den Routen vorbei: so, wie die Liste ihn beschreibt.
async function listedUpload(s: Server, file: string): Promise<UploadInfo> {
  return (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file) ?? assert.fail(`${file} fehlt in der Liste`)
}

const putUpload = (s: Server, file: string, body: unknown) =>
  fetch(`${s.base}/api/uploads/${encodeURIComponent(file)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

test('Posteingang (#170): ein Beleg kommt mit Objekt, Jahr und seinem echten Namen in die Tabelle', async () => {
  await withProperties(async (s, b) => {
    const file = await uploadBelegFile(s, '%PDF-Posteingang', 'Grundsteuer (Bescheid) 2025.pdf', { propertyId: b.id, year: '2025' })
    const u = await listedUpload(s, file)
    assert.equal(u.propertyId, b.id)
    assert.equal(u.year, 2025)
    // Der Name auf der Platte ist gefiltert, der Originalname nicht.
    assert.equal(u.originalName, 'Grundsteuer (Bescheid) 2025.pdf')
    assert.equal(u.invoiceDate, null)
    // Ohne Angaben landet er im Posteingang ohne Objekt und Jahr.
    const lose = await uploadBelegFile(s, '%PDF-lose', 'lose.pdf')
    assert.equal((await listedUpload(s, lose)).propertyId, null)
  })
})

test('Posteingang (#170): ein unbekanntes Objekt oder Jahr wird abgelehnt, ohne Rest im Ordner', async () => {
  const s = await startServer()
  try {
    for (const fields of [{ propertyId: 'gibt-es-nicht' }, { year: 'zwanzig' }, { year: '0' }]) {
      const fd = new FormData()
      fd.append('file', new Blob([Buffer.from('%PDF')], { type: 'application/pdf' }), 'x.pdf')
      for (const [k, v] of Object.entries(fields)) fd.append(k, v)
      const res = await fetch(`${s.base}/api/upload`, { method: 'POST', body: fd })
      assert.ok(res.status === 400 || res.status === 404, `${JSON.stringify(fields)} → ${res.status}`)
    }
    assert.deepEqual(await s.api<UploadInfo[]>('/api/uploads'), [])
  } finally {
    s.stop()
  }
})

test('Posteingang (#170): Objekt, Jahr und Rechnungsdatum lassen sich ändern, auch bei einem Beleg ohne Zeile', async () => {
  await withProperties(async (s, b) => {
    const file = await uploadBelegFile(s, '%PDF-a', 'a.pdf')
    const ok = await putUpload(s, file, { propertyId: b.id, year: 2024, invoiceDate: '2025-02-15' })
    assert.equal(ok.status, 200)
    const u = await listedUpload(s, file)
    assert.deepEqual([u.propertyId, u.year, u.invoiceDate], [b.id, 2024, '2025-02-15'])
    // Teilweise: nur das Jahr leeren
    assert.equal((await putUpload(s, file, { year: null })).status, 200)
    assert.deepEqual([(await listedUpload(s, file)).propertyId, (await listedUpload(s, file)).year], [b.id, null])

    // Ein Beleg, zu dem die Datenbank nichts weiß (vor der Tabelle hochgeladen, aus einem alten Backup)
    const alt = '1700000000000_alt.pdf'
    fs.writeFileSync(path.join(s.dataDir, 'uploads', alt), '%PDF-alt')
    assert.equal((await listedUpload(s, alt)).propertyId, null)
    assert.equal((await putUpload(s, alt, { propertyId: 'objekt-1' })).status, 200)
    const altInfo = await listedUpload(s, alt)
    assert.equal(altInfo.propertyId, 'objekt-1')
    assert.equal(altInfo.uploadedAt, new Date(1700000000000).toISOString())

    // Abgelehnt: unbekanntes Objekt, ein Jahr, das keines ist, ein Datum, das es nicht gibt, eine fehlende Datei
    assert.equal((await putUpload(s, file, { propertyId: 'gibt-es-nicht' })).status, 404)
    assert.equal((await putUpload(s, file, { year: 2024.5 })).status, 400)
    assert.equal((await putUpload(s, file, { invoiceDate: '2025-02-31' })).status, 400)
    assert.equal((await putUpload(s, 'fehlt.pdf', { year: 2024 })).status, 404)
    assert.deepEqual([(await listedUpload(s, file)).propertyId, (await listedUpload(s, file)).invoiceDate], [b.id, '2025-02-15'])
  })
})

test('Posteingang (#170): Löschen nimmt die Angaben mit; gelöscht wird nur, was an keiner Position irgendeines Objekts hängt', async () => {
  await withProperties(async (s, b) => {
    const file = await uploadBelegFile(s, '%PDF-b', 'b.pdf', { propertyId: 'objekt-1', year: '2025' })
    // Verknüpft im **anderen** Objekt
    const item = await s.api<CostItem>(`/api/costItems?property=${b.id}`, {
      method: 'POST',
      body: JSON.stringify({ year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 100, key: 'area', invoiceFile: file }),
    })
    const verweigert = await fetch(`${s.base}/api/uploads/${encodeURIComponent(file)}`, { method: 'DELETE' })
    assert.equal(verweigert.status, 409)
    await s.api(`/api/costItems/${item.id}`, { method: 'DELETE' })
    assert.equal((await fetch(`${s.base}/api/uploads/${encodeURIComponent(file)}`, { method: 'DELETE' })).status, 200)
    // Entsteht später eine Datei gleichen Namens, erbt sie nichts.
    fs.writeFileSync(path.join(s.dataDir, 'uploads', file), '%PDF-neu')
    assert.equal((await listedUpload(s, file)).propertyId, null)
  })
})

// #974: Mehrere Belege aus dem Eingang auf einmal löschen. Was an einer Position hängt oder fehlt, bleibt und wird
// genannt; der Rest geht in einem Schreibvorgang (ein Eintrag im Verlauf, Rücksprung in api-ruecksprung.test.ts).
test('Posteingang (#974): mehrere Belege auf einmal löschen; verknüpfte und fehlende bleiben und werden genannt', async () => {
  await withProperties(async (s, b) => {
    const a = await uploadBelegFile(s, '%PDF-a', 'a.pdf', { propertyId: 'objekt-1', year: '2025' })
    const c = await uploadBelegFile(s, '%PDF-c', 'c.pdf', { propertyId: 'objekt-1', year: '2025' })
    const linked = await uploadBelegFile(s, '%PDF-v', 'v.pdf', { propertyId: 'objekt-1', year: '2025' })
    await s.api<CostItem>(`/api/costItems?property=${b.id}`, {
      method: 'POST',
      body: JSON.stringify({ year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 100, key: 'area', invoiceFile: linked }),
    })
    const res = await postJson(s, '/api/uploads/delete', { files: [a, linked, 'fehlt.pdf', c, a] })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { deleted: [a, c], inUse: [linked], missing: ['fehlt.pdf'] })
    const left = (await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file)
    assert.ok(!left.includes(a) && !left.includes(c) && left.includes(linked))
    assert.ok(fs.existsSync(path.join(s.dataDir, 'papierkorb', 'uploads', a)) && fs.existsSync(path.join(s.dataDir, 'papierkorb', 'uploads', c)))
    // Ein Name, der aus dem Belegordner hinausführt, oder ein leerer Rumpf: 400, nichts gelöscht
    for (const body of [{ files: ['../mietfuchs.sqlite'] }, { files: [] }, { files: 'a.pdf' }, {}, { files: [42] }]) {
      assert.equal((await postJson(s, '/api/uploads/delete', body)).status, 400, JSON.stringify(body))
    }
    assert.ok(fs.existsSync(path.join(s.dataDir, 'uploads', linked)))
  })
})

test('Posteingang (#974): 1000 lange Namen passen in einen Rumpf; mehr als 1000 sagt die Grenze', async () => {
  await withProperties(async (s) => {
    const a = await uploadBelegFile(s, '%PDF-a', 'a.pdf', { propertyId: 'objekt-1', year: '2025' })
    // 1000 Namen zu 200 Zeichen sind über 200 kB, mehr als die 100 kB, die express.json() sonst annimmt
    const long = Array.from({ length: 999 }, (_, i) => `${String(i).padStart(4, '0')}_${'x'.repeat(195)}.pdf`)
    const res = await postJson(s, '/api/uploads/delete', { files: [a, ...long] })
    assert.equal(res.status, 200)
    const body = await res.json() as { deleted: string[]; missing: string[] }
    assert.deepEqual([body.deleted, body.missing.length], [[a], 999])
    const over = await postJson(s, '/api/uploads/delete', { files: Array.from({ length: 1001 }, (_, i) => `${i}.pdf`) })
    assert.equal(over.status, 400)
    assert.match((await over.json() as { error: string }).error, /höchstens 1000 Belege/)
  })
})

test('Posteingang (#974): Löschen nimmt nur Namen, die genau so im Belegordner stehen (Groß/Klein, Unicode-Form)', async () => {
  await withProperties(async (s) => {
    const file = await uploadBelegFile(s, '%PDF-ä', 'Bärbel.pdf', { propertyId: 'objekt-1', year: '2025' })
    const variants = [file.toUpperCase(), file.normalize('NFD'), file.normalize('NFC')].filter((v, i, all) => v !== file && all.indexOf(v) === i)
    assert.ok(variants.length >= 2, JSON.stringify(variants))
    const res = await postJson(s, '/api/uploads/delete', { files: variants })
    assert.deepEqual(await res.json(), { deleted: [], inUse: [], missing: variants })
    for (const v of variants) assert.equal((await fetch(`${s.base}/api/uploads/${encodeURIComponent(v)}`, { method: 'DELETE' })).status, 404, v)
    assert.ok(fs.existsSync(path.join(s.dataDir, 'uploads', file)))
  })
})

test('Backup (#170): die Angaben zu Belegen kommen mit, auf die Millisekunde', async () => {
  await withProperties(async (s, b) => {
    const file = await uploadBelegFile(s, '%PDF-c', 'Wasser Stadtwerke.pdf', { propertyId: b.id, year: '2025' })
    assert.equal((await putUpload(s, file, { invoiceDate: '2026-02-15' })).status, 200)
    const vorher = await listedUpload(s, file)
    const backup = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    // Danach ändern und löschen, damit das Wiederherstellen wirklich etwas zurückbringt
    assert.equal((await putUpload(s, file, { year: 2020 })).status, 200)
    assert.equal((await restore(s, backup)).status, 200)
    const nachher = await listedUpload(s, file)
    assert.deepEqual(
      [nachher.propertyId, nachher.year, nachher.invoiceDate, nachher.originalName, nachher.uploadedAt, nachher.sha256],
      [b.id, 2025, '2026-02-15', 'Wasser Stadtwerke.pdf', vorher.uploadedAt, vorher.sha256],
    )
  })
})

test('Backup (#170): ein Archiv ohne die Tabelle (nur db.json) bringt seine Belege ohne Angaben in den Posteingang', async () => {
  const s = await startServer()
  try {
    const r = await restore(s, archive({ 'uploads/1700000000000_alt.pdf': '%PDF-alt' }))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const u = await listedUpload(s, '1700000000000_alt.pdf')
    assert.deepEqual([u.propertyId, u.year, u.originalName, u.uploadedAt], [null, null, 'alt.pdf', new Date(1700000000000).toISOString()])
    // Und die Tabelle ist da: Zuordnen geht.
    assert.equal((await putUpload(s, u.file, { year: 2023 })).status, 200)
  } finally {
    s.stop()
  }
})

test('KI-Auswertung (#170): ein Beleg aus dem Posteingang wird ausgewertet, ohne ein zweites Mal hochgeladen zu werden', async () => {
  await withOllama(async (s, ollama) => {
    const file = await uploadBelegFile(s, PDF, 'posteingang.pdf')
    const fd = new FormData()
    fd.append('existingFile', file)
    fd.append('pdfText', LONG_TEXT)
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: fd })
    assert.equal(res.status, 200)
    const body = await jsonOf<UploadBody>(res)
    assert.equal(body.file, file)
    assert.ok(firstMessage(ollama).content.includes(LONG_TEXT))
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), [file], 'keine Kopie im Ordner')

    // Ein Name außerhalb des Ordners oder eine fehlende Datei wird abgelehnt.
    for (const name of ['../db.json', 'fehlt.pdf']) {
      const bad = new FormData()
      bad.append('existingFile', name)
      assert.equal((await fetch(`${s.base}/api/extract`, { method: 'POST', body: bad })).status, 400, name)
    }
  })
})

test('Belege für die Steuer (#170): ein ZIP je Objekt und Jahr nach Gruppen der Anlage V, nur dieses Objekt', async () => {
  await withProperties(async (s, b) => {
    const gs = await uploadBelegFile(s, '%PDF-gs', 'Grundsteuer.pdf')
    const verw = await uploadBelegFile(s, '%PDF-verw', 'Verwaltung.pdf')
    const fremd = await uploadBelegFile(s, '%PDF-fremd', 'Fremd.pdf')
    const post = (property: string, body: Record<string, unknown>) =>
      s.api<CostItem>(`/api/costItems?property=${property}`, { method: 'POST', body: JSON.stringify({ year: 2025, key: 'area', amountCents: 10000, ...body }) })
    await post('objekt-1', { category: 'Grundsteuer', description: 'GS', invoiceFile: gs })
    await post('objekt-1', { category: 'Nicht umlagefähig', description: 'Verwaltung', invoiceFile: verw })
    await post('objekt-1', { category: 'Grundsteuer', description: 'Vorjahr', year: 2024, invoiceFile: verw })
    await post(b.id, { category: 'Grundsteuer', description: 'GS B', invoiceFile: fremd })

    const res = await fetch(`${s.base}/api/receipts/tax/2025?property=objekt-1`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'application/zip')
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="belege-steuer-2025-.*\.zip"/)
    const zip = new AdmZip(Buffer.from(await res.arrayBuffer()))
    const namen = zip.getEntries().map((e) => e.entryName).sort()
    assert.deepEqual(namen, [
      '1 Grundsteuer & öffentliche Abgaben/Grundsteuer - Grundsteuer.pdf',
      '5 Verwaltung & Instandhaltung/Nicht umlagefähig - Verwaltung.pdf',
      // #312 PR 3: die Einnahmen je Mietverhältnis, hier ohne Mietverhältnis nur Kopf und Summe.
      'Einnahmen.csv',
      'Übersicht.csv',
    ])
    assert.equal(zip.readAsText('1 Grundsteuer & öffentliche Abgaben/Grundsteuer - Grundsteuer.pdf'), '%PDF-gs')
    assert.equal((await fetch(`${s.base}/api/receipts/tax/kein-jahr?property=objekt-1`)).status, 400)
    // Ohne Objekt bei mehreren Objekten: abgelehnt statt still beide
    assert.equal((await fetch(`${s.base}/api/receipts/tax/2025`)).status, 400)
  })
})

// #469: Die Teile einer aufgeteilten Rechnung (#455) stehen in zwei Steuerjahren, der Beleg hängt nur am ersten. Das ZIP
// des anderen Jahres nimmt ihn trotzdem mit und nennt ihn in der Übersicht, statt „kein Beleg“.
test('Belege für die Steuer (#469): ein Teil ohne eigenen Beleg bekommt den Beleg seiner Rechnung aus einem anderen Jahr', async () => {
  await withProperties(async (s) => {
    const datei = await uploadBelegFile(s, '%PDF-garten', 'Garten.pdf')
    const teile = await jsonOf<CostItem[]>(await postJson(s, '/api/costItems/split', {
      propertyId: 'objekt-1', period: '2024-01', category: 'Gartenpflege', description: 'Garten', amountCents: 48000, key: 'area',
      serviceFrom: '2024-07-01', serviceTo: '2025-06-30',
    }))
    const [erster, zweiter] = [teile.find((t) => t.period === '2024-01'), teile.find((t) => t.period !== '2024-01')]
    if (!erster || !zweiter) return assert.fail(`Teile: ${JSON.stringify(teile)}`)
    assert.equal((await putJson(s, `/api/costItems/${erster.id}`, { ...erster, invoiceFile: datei })).status, 200)
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2025?property=objekt-1`)).arrayBuffer()))
    const pfad = '2 Laufende Betriebskosten/Gartenpflege - Garten.pdf'
    assert.deepEqual(zip.getEntries().map((e) => e.entryName).sort(), [pfad, 'Einnahmen.csv', 'Übersicht.csv'])
    assert.equal(zip.readAsText(pfad), '%PDF-garten')
    const zeile = zip.readAsText('Übersicht.csv').split('\r\n').find((z) => z.includes(zweiter.description))
    assert.ok(zeile?.includes(`;${pfad};`), zeile)
    // Kein Betrag ändert sich: Die Zeile trägt den Betrag des Teils.
    assert.ok(zeile?.includes(`;${(zweiter.amountCents / 100).toFixed(2).replace('.', ',')};`), zeile)
  })
})

// Vor dem Wechsel von adm-zip zu yazl auf demselben Bestand abgelesen: die Übersicht wortgleich,
// samt Byte-Order-Mark. Ein Steuerberater öffnet sie in Excel, und ohne BOM stünden dort statt
// der Umlaute Zeichensalat. Seit #96 steht die Gruppe „Erhaltungsaufwand“ vor „Verwaltung & Instandhaltung“, deren
// Ordner trägt deshalb die 5 statt der 4 (die Ordner folgen der Reihenfolge der Steuerübersicht); sonst wortgleich.
const TAX_OVERVIEW_BEFORE_YAZL = '\uFEFFGruppe;Kostenart;Beschreibung;Rechnungssteller;Betrag (EUR);privat (EUR);abziehbar (EUR);Lohnanteil § 35a (EUR);Beleg;Jahr der Zahlung\r\n'
  + 'Grundsteuer & öffentliche Abgaben;Grundsteuer;Grundsteuer B;;612,40;0,00;612,40;;1 Grundsteuer & öffentliche Abgaben/Grundsteuer - Grundsteuerbescheid_Müll.pdf;2025, Jahr der Abrechnung (ohne Angabe)\r\n'
  + 'Verwaltung & Instandhaltung;Nicht umlagefähig;Dachrinne;;450,00;0,00;450,00;200,00;5 Verwaltung & Instandhaltung/Nicht umlagefähig - Dachrinne_Übertrag.pdf;2025, Jahr der Abrechnung (ohne Angabe)\r\n'
  + 'Sonstige Werbungskosten;Versicherung;Ohne Beleg;;300,00;0,00;300,00;;kein Beleg;2025, Jahr der Abrechnung (ohne Angabe)\r\n'

test('Belege für die Steuer: Inhalt, Namen und Übersicht sind mit yazl dieselben wie vorher mit adm-zip', async () => {
  await withProperties(async (s) => {
    const dir = path.join(s.dataDir, 'uploads')
    const files = { gs: '1700000000000_Grundsteuerbescheid_Müll.pdf', dach: '1700000000001_Dachrinne_Übertrag.pdf' }
    fs.writeFileSync(path.join(dir, files.gs), '%PDF-Grundsteuer äöü')
    fs.writeFileSync(path.join(dir, files.dach), Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 31) % 251)))
    const post = (body: Record<string, unknown>) =>
      s.api<CostItem>('/api/costItems?property=objekt-1', { method: 'POST', body: JSON.stringify({ year: 2025, key: 'area', amountCents: 10000, ...body }) })
    await post({ category: 'Grundsteuer', description: 'Grundsteuer B', amountCents: 61240, invoiceFile: files.gs })
    await post({ category: 'Nicht umlagefähig', description: 'Dachrinne', amountCents: 45000, invoiceFile: files.dach, labor35aCents: 20000 })
    await post({ category: 'Versicherung', description: 'Ohne Beleg', amountCents: 30000 })
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2025?property=objekt-1`)).arrayBuffer()))
    const entries = zip.getEntries()
    for (const e of entries) assert.ok(e.header.flags & 0x800, `${e.entryName}: Name nicht als UTF-8 gekennzeichnet`)
    // Ein Steuerberater öffnet das Archiv mit beliebigen Werkzeugen, auch solchen, die es als Strom
    // lesen. Manche (busybox unzip) kennen gar keinen Datendeskriptor (Bit 3), andere (funzip, Java
    // ZipInputStream) finden das Ende eines gespeicherten Eintrags damit nicht. Deshalb keiner.
    for (const e of entries) assert.equal(e.header.flags & 0x8, 0, `${e.entryName}: mit Datendeskriptor`)
    assert.deepEqual(entries.map((e) => e.entryName), [
      '1 Grundsteuer & öffentliche Abgaben/Grundsteuer - Grundsteuerbescheid_Müll.pdf',
      '5 Verwaltung & Instandhaltung/Nicht umlagefähig - Dachrinne_Übertrag.pdf',
      'Übersicht.csv',
      'Einnahmen.csv',
    ])
    assert.ok(entries[0].getData().equals(fs.readFileSync(path.join(dir, files.gs))))
    assert.ok(entries[1].getData().equals(fs.readFileSync(path.join(dir, files.dach))))
    const csv = entries[2].getData()
    assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Byte-Order-Mark')
    assert.equal(csv.toString('utf8'), TAX_OVERVIEW_BEFORE_YAZL)
  })
})

test('Belege für die Steuer: die Übersicht teilt jede Position in privat und abziehbar wie die Steuerübersicht (#163)', async () => {
  // Integrationsdurchsicht: Die CSV im ZIP nannte nur den Bruttobetrag. Bei teilweiser
  // Eigennutzung weist die Steuerübersicht privat und abziehbar getrennt aus, und gerade diese
  // Aufteilung braucht der Steuerberater neben den Belegen.
  await withProperties(async (s) => {
    const unit = (body: Record<string, unknown>) => s.api<Unit>('/api/units?property=objekt-1', { method: 'POST', body: JSON.stringify(body) })
    const eigen = await unit({ name: 'Eigen', areaM2: 60, participates: false, selfUsed: true })
    await unit({ name: 'Vermietet', areaM2: 40, participates: true })
    const post = (body: Record<string, unknown>) =>
      s.api<CostItem>('/api/costItems?property=objekt-1', { method: 'POST', body: JSON.stringify({ year: 2025, key: 'area', amountCents: 10000, ...body }) })
    await post({ category: 'Grundsteuer', description: 'GS', amountCents: 50000 })
    await post({ category: 'Nicht umlagefähig', description: 'Dach', amountCents: 200000 })
    await post({ category: 'Nicht umlagefähig', description: 'Bad Eigen', amountCents: 80000, key: 'direct', directUnitId: eigen.id })

    const tax = await s.api<TaxReport>('/api/taxreport/2025?property=objekt-1')
    assert.ok(tax.expenses.privateCents > 0, 'Vorbedingung: es gibt einen privaten Teil')
    const res = await fetch(`${s.base}/api/receipts/tax/2025?property=objekt-1`)
    assert.equal(res.status, 200)
    const zip = new AdmZip(Buffer.from(await res.arrayBuffer()))
    const [head, ...rows] = zip.readAsText('Übersicht.csv').replace(/^\uFEFF/, '').trim().split('\r\n').map((z) => z.split(';'))
    if (!head) return assert.fail('Übersicht ohne Kopfzeile')
    const col = (name: string) => {
      const i = head.indexOf(name)
      if (i < 0) assert.fail(`Spalte „${name}“ fehlt: ${head.join(';')}`)
      return i
    }
    const cents = (v: string | undefined) => Math.round(Number((v ?? '').replace(',', '.')) * 100)
    const [desc, priv, abz] = [col('Beschreibung'), col('privat (EUR)'), col('abziehbar (EUR)')]
    for (const item of tax.expenses.items) {
      const row = rows.find((r) => r[desc] === item.description)
      if (!row) return assert.fail(`Position ${item.description} fehlt in der Übersicht`)
      assert.deepEqual([cents(row[priv]), cents(row[abz])], [item.privateCents, item.deductibleCents], item.description)
    }
    const sum = (i: number) => rows.reduce((a, r) => a + cents(r[i]), 0)
    assert.deepEqual([sum(priv), sum(abz)], [tax.expenses.privateCents, tax.expenses.deductibleCents])
  })
})

test('Posteingang (#170): PUT nimmt nur einen Beleg im Ordner, keinen Verzeichnisnamen', async () => {
  // Durchsicht: „..“ besteht `basename` und `existsSync` und legte eine Zeile an.
  const s = await startServer()
  try {
    // Kodiert, sonst kürzt schon fetch den Pfad weg
    for (const name of ['%2E%2E', '%2E']) {
      const res = await fetch(`${s.base}/api/uploads/${name}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 2024 }) })
      assert.equal(res.status, 404, name)
    }
  } finally {
    s.stop()
  }
})

test('Belegarchiv (#180): DELETE auf einen Verzeichnisnamen antwortet 404 statt 500 und löscht nichts', async () => {
  // „..“ besteht `basename` und `existsSync`; danach zielte `unlinkSync` auf den Datenordner und
  // scheiterte mit 500. Ebenso ein Unterordner im Belegordner. Gelöscht wurde dabei nichts.
  const s = await startServer()
  try {
    const file = await uploadBelegFile(s, '%PDF-x', 'x.pdf')
    fs.mkdirSync(path.join(s.dataDir, 'uploads', 'unterordner'))
    for (const name of ['%2E%2E', '%2E', 'unterordner']) {
      const res = await fetch(`${s.base}/api/uploads/${name}`, { method: 'DELETE' })
      assert.equal(res.status, 404, name)
    }
    assert.ok(fs.statSync(path.join(s.dataDir, 'uploads', 'unterordner')).isDirectory())
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).map((u) => u.file), [file])
  } finally {
    s.stop()
  }
})

test('Belegordner (Durchsicht): ein Unterordner oder Fremdes im Belegordner bricht die Liste nicht ab', async () => {
  const s = await startServer()
  try {
    const file = await uploadBelegFile(s, '%PDF-x', 'x.pdf')
    fs.mkdirSync(path.join(s.dataDir, 'uploads', 'unterordner'))
    const res = await fetch(`${s.base}/api/uploads`)
    assert.equal(res.status, 200)
    assert.deepEqual((await jsonOf<UploadInfo[]>(res)).map((u) => u.file), [file])
  } finally {
    s.stop()
  }
})

test('Belegordner (Durchsicht): die Prüfsumme eines Belegs ohne Zeile wird einmal gerechnet und festgeschrieben', async () => {
  // Vorher rechnete jeder Start sie neu, synchron und im Speicher, und eine große Altablage hielt
  // dabei den ganzen Server an.
  const s = await startServer()
  try {
    const alt = '1700000000000_alt.pdf'
    const voll = path.join(s.dataDir, 'uploads', alt)
    fs.writeFileSync(voll, '%PDF-alt')
    const erwartet = createHash('sha256').update('%PDF-alt').digest('hex')
    let info: UploadInfo | undefined
    for (let i = 0; i < 50; i++) {
      info = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === alt)
      if (info?.sha256) break
      await new Promise((r) => setTimeout(r, 100))
    }
    assert.equal(info?.sha256, erwartet, 'im Hintergrund nachgetragen')
    // Festgeschrieben: Auch wenn sich die Datei danach ändert, gilt die Zeile, ohne neu zu lesen.
    fs.writeFileSync(voll, '%PDF-anders')
    assert.equal((await listedUpload(s, alt)).sha256, erwartet)
  } finally {
    s.stop()
  }
})

test('Abbrechen per Kennung (#170): ein Beleg aus dem Posteingang bleibt samt Angaben liegen', async () => {
  await withOllama(async (s, ollama) => {
    const file = await uploadBelegFile(s, PDF, 'posteingang.pdf', { year: '2025' })
    const requestId = 'fedcba9876543210fedcba9876543210'
    const fd = new FormData()
    fd.append('existingFile', file)
    fd.append('pdfText', LONG_TEXT)
    fd.append('requestId', requestId)
    const pending = fetch(`${s.base}/api/extract`, { method: 'POST', body: fd, headers: { accept: 'application/x-ndjson' } }).then((r) => r.text())
    assert.ok(await until(() => chatRequests(ollama).length > 0), 'Ollama wurde nicht gefragt')
    assert.equal((await fetch(`${s.base}/api/ai/cancel/${requestId}`, { method: 'POST' })).status, 200)
    assert.ok(await until(() => ollama.closedEarly > 0), 'die Anfrage an Ollama lief weiter')
    await pending
    const u = await listedUpload(s, file)
    assert.equal(u.year, 2025, 'die Zeile ist noch da')
    assert.ok(fs.existsSync(path.join(s.dataDir, 'uploads', file)), 'die Datei ist noch da')
  }, { chat: 'hang' })
})

// Der Eingang speichert jeden Beleg zuerst (/api/upload) und wertet danach den gespeicherten aus (`existingFile`).
// Der Abbruch der Auswertung, das Schließen des Tabs und das Neuladen lassen ihn im Posteingang liegen, mit Objekt
// und Jahr der Ablage, auch wenn der Schuhkarton erst nach der Belegart fragt (Bild). **Das konnte der Server schon**
// (der Test war vor der Umstellung der Warteschlange grün): Er sichert den Weg ab, auf den sich die Oberfläche jetzt
// verlässt; für /api/extract steht dasselbe oben („Abbrechen per Kennung“).
test('Bestehendes abgesichert: ein Abbruch am Schuhkarton lässt einen gespeicherten Beleg im Posteingang des Objekts', async () => {
  await withOllama(async (s, ollama) => {
    const file = await uploadBelegFile(s, Buffer.from('JPEG-Rechnung'), 'foto.jpg', { propertyId: 'objekt-1', year: '2025' })
    const requestId = '0123456789abcdef0123456789abcdef'
    const fd = new FormData()
    fd.append('existingFile', file)
    fd.append('propertyId', 'objekt-1')
    fd.append('year', '2025')
    fd.append('period', '2025')
    fd.append('requestId', requestId)
    const pending = fetch(`${s.base}/api/intake`, { method: 'POST', body: fd, headers: { accept: 'application/x-ndjson' } }).then((r) => r.text())
    assert.ok(await until(() => chatRequests(ollama).length > 0), 'Ollama wurde nicht gefragt')
    assert.equal((await fetch(`${s.base}/api/ai/cancel/${requestId}`, { method: 'POST' })).status, 200)
    assert.ok(await until(() => ollama.closedEarly > 0), 'die Anfrage an Ollama lief weiter')
    await pending
    const u = await listedUpload(s, file)
    assert.deepEqual([u.propertyId, u.year, u.kind], ['objekt-1', 2025, 'receipt'], 'der Beleg liegt weiter im Posteingang des Objekts')
    assert.ok(fs.existsSync(path.join(s.dataDir, 'uploads', file)), 'die Datei ist noch da')
    assert.deepEqual(await s.api<unknown[]>('/api/assessments?property=objekt-1'), [], 'ein Abbruch speichert keine Auswertung')
  }, { chat: 'hang' })
})

// Ein gespeicherter Beleg trägt seinen Typ in `uploads`. Früher kam er bei der ersten Auswertung vom Browser mit; seit
// die Warteschlange jeden Beleg vor der Auswertung speichert, kennt die KI-Route nur den Namen. Die Endung allein
// genügt nicht: Ein Bild mit einer Endung, die Mietfuchs nicht kennt (BMP, AVIF), bliebe sonst unausgewertet.
test('Erst speichern, dann auswerten: ein Bild mit unbekannter Endung wird als Bild ausgewertet', async () => {
  await withOllama(async (s, ollama) => {
    const up = new FormData()
    up.append('file', new Blob([Buffer.from('BMP-Rechnung')], { type: 'image/bmp' }), 'scan.bmp')
    const stored = await fetch(`${s.base}/api/upload`, { method: 'POST', body: up })
    assert.equal(stored.status, 200)
    const file = fileOf(await jsonOf<UploadBody>(stored))
    const fd = new FormData()
    fd.append('existingFile', file)
    fd.append('docType', 'rechnung')
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: fd })
    assert.equal(res.status, 200, await res.clone().text())
    assert.equal(chatRequests(ollama).length > 0, true, 'Ollama wurde gefragt')
  })
})

test('Schuhkarton (#170): ein Zählerfoto ist kein Beleg und steht nicht im Posteingang des Objekts', async () => {
  await withOllama(async (s) => {
    const fd = new FormData()
    fd.append('file', new Blob([Buffer.from('JPEG-Zaehler')], { type: 'image/jpeg' }), 'zaehler.jpg')
    fd.append('propertyId', 'objekt-1')
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: fd })
    assert.equal(res.status, 200)
    const body = await jsonOf<UploadBody & { kind?: string }>(res)
    assert.equal(body.kind, 'zaehler')
    const u = await listedUpload(s, fileOf(body))
    assert.equal(u.kind, 'meterPhoto')
    assert.equal(u.propertyId, null, 'ohne Objekt, damit es in keinem Posteingang als Beleg steht')
    // Ein gewöhnlicher Beleg bleibt ein Beleg
    const beleg = await uploadBelegFile(s, '%PDF-b', 'b.pdf')
    assert.equal((await listedUpload(s, beleg)).kind, 'receipt')
  }, { chat: 'meter' })
})

// ---------- Belegbuchung (#170): die Routen ----------

test('Belegbuchung: Auswerten speichert die Auswertung mit Vorschlag; nach dem Neuladen ist sie offen abrufbar', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'WASSER', { year: '2024' }))
    assert.equal(a.year, 2026, 'das Jahr aus dem Beleg geht vor dem gewählten')
    assert.equal(a.propertyId, 'objekt-1', 'mit einem Objekt gilt dieses')
    // Aus einem anderen Jahr als dem gewählten: gelb und nicht vorab angehakt (Schlussdurchsicht, I1).
    assert.deepEqual(a.lines.map((l) => [l.description, l.amountCents, l.state, l.suggestion?.level, l.suggestion?.preselected]), [
      ['Frischwasser', 70000, 'open', 'gelb', false], ['Abwasser', 80000, 'open', 'gelb', false],
    ])
    const offen = await s.api<AssessmentView[]>('/api/assessments?open=1')
    assert.deepEqual(offen.map((x) => x.id), [a.id])
    assert.equal((await s.api<AssessmentView>(`/api/assessments/${a.id}`)).file, a.file)
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: eine gescheiterte Auswertung speichert nichts', async () => {
  await withOllama(async (s) => {
    const fd = new FormData()
    fd.append('file', new Blob([PDF], { type: 'application/pdf' }), 'fehler.pdf')
    fd.append('pdfText', 'Rechnung WASSER')
    const res = await fetch(`${s.base}/api/extract`, { method: 'POST', body: fd })
    assert.equal(res.status, 502)
    assert.deepEqual(await s.api<AssessmentView[]>('/api/assessments'), [])
  }, { invoices: RECHNUNGEN, chat: 'error' })
})

test('Belegbuchung: Doppelklick und zwei Tabs zugleich ergeben eine Position', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    const decisions = grundsteuer(a)
    const preview = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan`, { decisions }))
    assert.deepEqual(preview.errors, [])
    const [x, y] = await Promise.all([
      postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token }),
      postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token }),
    ])
    assert.deepEqual([x.status, y.status], [200, 200])
    const changed = [(await jsonOf<{ changed: boolean }>(x)).changed, (await jsonOf<{ changed: boolean }>(y)).changed].sort()
    assert.deepEqual(changed, [false, true])
    const again = await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token })
    assert.equal((await jsonOf<{ changed: boolean }>(again)).changed, false, 'eine Wiederholung nach einem Netzfehler bucht nicht noch einmal')
    const items = await s.api<CostItem[]>('/api/costItems')
    assert.deepEqual(items.map((i) => [i.amountCents, i.invoiceFile]), [[61240, a.file]])
    assert.deepEqual(await s.api<AssessmentView[]>('/api/assessments?open=1'), [], 'gebucht ist nicht mehr offen')
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: ohne Vorschau keine Buchung; anders gebucht ergibt 409 mit dem Stand; Unlesbares 400', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    const decisions = grundsteuer(a)
    assert.equal((await postJson(s, `/api/assessments/${a.id}/book`, { decisions })).status, 400)
    assert.equal((await postJson(s, `/api/assessments/${a.id}/plan`, { decisions: [{ idx: 0, action: 'zaubern' }] })).status, 400)
    const preview = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan`, { decisions }))
    assert.equal((await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token })).status, 200)
    const anders = await postJson(s, `/api/assessments/${a.id}/book`, { decisions: [{ idx: 0, action: 'dismiss' }], token: 'egal' })
    assert.equal(anders.status, 409)
    const body = await jsonOf<{ error: string, assessment: AssessmentView }>(anders)
    assert.match(body.error, /schon gebucht/)
    assert.equal(body.assessment.lines[0]?.state, 'created')
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: gebucht wird im Objekt der Auswertung, nicht im gewählten; ihr Objekt ist danach fest', async () => {
  await withOllama(async (s) => {
    const zweites = await jsonOf<Property>(await postJson(s, '/api/properties', { name: 'Zweites Haus' }))
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER', { propertyId: 'objekt-1' }))
    assert.equal(a.propertyId, 'objekt-1')
    const decisions = grundsteuer(a)
    const preview = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan?property=${zweites.id}`, { decisions }))
    assert.equal((await postJson(s, `/api/assessments/${a.id}/book?property=${zweites.id}`, { decisions, token: preview.token })).status, 200)
    assert.equal((await s.api<CostItem[]>('/api/costItems?property=objekt-1')).length, 1)
    assert.equal((await s.api<CostItem[]>(`/api/costItems?property=${zweites.id}`)).length, 0)
    const put = await fetch(`${s.base}/api/assessments/${a.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ propertyId: zweites.id }) })
    assert.equal(put.status, 409)
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: ist die Datei weg, fehlt die Auswertung in der Liste, und Vorschau wie Buchung antworten 404', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    fs.rmSync(path.join(s.dataDir, 'uploads', a.file))
    assert.deepEqual(await s.api<AssessmentView[]>('/api/assessments?open=1'), [])
    const plan = await postJson(s, `/api/assessments/${a.id}/plan`, { decisions: grundsteuer(a) })
    assert.equal(plan.status, 404)
    assert.match((await jsonOf<{ error: string }>(plan)).error, /gibt es nicht mehr/)
    const book = await postJson(s, `/api/assessments/${a.id}/book`, { decisions: grundsteuer(a), token: 'egal' })
    assert.equal(book.status, 404)
    assert.match((await jsonOf<{ error: string }>(book)).error, /gibt es nicht mehr/)
    assert.equal((await fetch(`${s.base}/api/assessments/${a.id}`)).status, 404)
    assert.deepEqual(await s.api<CostItem[]>('/api/costItems'), [], 'gebucht wurde nichts')
  }, { invoices: RECHNUNGEN })
})

// Entscheidungen des Steuerers zu Task 4

test('Belegbuchung: eine veraltete Vorschau ergibt 409 mit der neuen Vorschau, gebucht wird nichts', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    const decisions = grundsteuer(a)
    const fresh = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan`, { decisions }))
    const res = await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: 'eine-alte-marke' })
    assert.equal(res.status, 409)
    const body = await jsonOf<{ error: string, preview?: BookingPreview }>(res)
    assert.match(body.error, /neue Vorschau/)
    const preview = body.preview ?? assert.fail('die neue Vorschau fehlt in der Antwort')
    assert.equal(preview.token, fresh.token, 'mit der mitgeschickten Marke lässt sich ohne zweite Anfrage buchen')
    assert.deepEqual(await s.api<CostItem[]>('/api/costItems'), [])
    assert.equal((await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token })).status, 200)
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: nach einer Buchung lassen sich weder Objekt noch Jahr der Auswertung ändern, und die Meldung sagt beides', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    const decisions = grundsteuer(a)
    const preview = await jsonOf<BookingPreview>(await postJson(s, `/api/assessments/${a.id}/plan`, { decisions }))
    assert.equal((await postJson(s, `/api/assessments/${a.id}/book`, { decisions, token: preview.token })).status, 200)
    const put = await fetch(`${s.base}/api/assessments/${a.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: a.year + 1 }) })
    assert.equal(put.status, 409)
    const { error } = await jsonOf<{ error: string }>(put)
    assert.match(error, /Objekt/)
    assert.match(error, /Jahr/)
    assert.match(error, /Lösen Sie/, 'sagt, was zu tun ist')
    assert.equal((await s.api<AssessmentView>(`/api/assessments/${a.id}`)).year, a.year)
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: ohne Buchung ändert PUT Jahr und Objekt der Auswertung', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER'))
    const put = await fetch(`${s.base}/api/assessments/${a.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 2024 }) })
    assert.equal(put.status, 200)
    assert.equal((await jsonOf<AssessmentView>(put)).year, 2024)
    const falsch = await fetch(`${s.base}/api/assessments/${a.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 'zwanzig' }) })
    assert.equal(falsch.status, 400)
    const fehlt = await fetch(`${s.base}/api/assessments/gibt-es-nicht`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ year: 2024 }) })
    assert.equal(fehlt.status, 404)
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: das Jahr der Auswertung wird zum Jahr des Belegs im Posteingang, solange nichts gebucht ist', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'WASSER', { year: '2024' }))
    assert.equal(a.year, 2026)
    const beleg = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === a.file) ?? assert.fail('der Beleg fehlt im Ordner')
    assert.equal(beleg.year, 2026, 'der Posteingang zeigt den Beleg im Jahr, das er selbst nennt')
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: eine Rechnung vom Februar ohne Leistungszeitraum, ausgewertet aus dem Vorjahr, ist gelb und nicht vorab angehakt', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'VORJAHR', { year: '2024' }))
    assert.deepEqual([a.detectedYear, a.year, a.requestedPeriod], [2025, 2025, '2024-01'], 'gebucht wird im Jahr des Belegs, das gewählte ist gespeichert')
    const s0 = a.lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.deepEqual([s0.level, s0.preselected], ['gelb', false])
    assert.ok(s0.reasons.some((r) => /2025/.test(r) && /2024/.test(r)), s0.reasons.join('\n'))
    // Nach dem Neuladen derselbe Befund: Er hängt am gespeicherten Jahr, nicht am Tab.
    const again = await s.api<AssessmentView>(`/api/assessments/${a.id}`)
    assert.deepEqual([again.lines[0]?.suggestion?.level, again.lines[0]?.suggestion?.preselected], ['gelb', false])
    // Wer das Jahr ausdrücklich wählt, hat entschieden: Danach weicht nichts mehr ab.
    const put = await putJson(s, `/api/assessments/${a.id}`, { year: 2025 })
    assert.equal(put.status, 200)
    const chosen = await jsonOf<AssessmentView>(put)
    assert.deepEqual([chosen.requestedPeriod, chosen.lines[0]?.suggestion?.level, chosen.lines[0]?.suggestion?.preselected], ['2025-01', 'gruen', true])
  }, { invoices: RECHNUNGEN })
})

test('Belegbuchung: PUT auf die Auswertung eines gelöschten Belegs antwortet 404 und schreibt nichts', async () => {
  await withOllama(async (s) => {
    const a = assessmentOf(await evaluate(s, 'GRUNDSTEUER', { year: '2025' }))
    fs.rmSync(path.join(s.dataDir, 'uploads', a.file))
    const res = await putJson(s, `/api/assessments/${a.id}`, { year: 2023 })
    assert.equal(res.status, 404)
    assert.match((await jsonOf<{ error: string }>(res)).error, /gibt es nicht mehr/)
    const stored = await inDatabase(s, async (db) => db.select({ id: assessmentsTable.id, year: assessmentsTable.year }).from(assessmentsTable))
    assert.deepEqual(stored.filter((r) => r.id === a.id).map((r) => r.year), [2025], 'das Jahr der Auswertung ist unverändert')
    const row = await inDatabase(s, async (db) => db.select({ file: uploadsTable.file, year: uploadsTable.year }).from(uploadsTable))
    assert.deepEqual(row.filter((r) => r.file === a.file).map((r) => r.year), [2025], 'die Zeile des Belegs ist nicht verschoben')
  }, { invoices: RECHNUNGEN })
})

// Fehler mit Ausweg (#487, Durchsicht): Scheitert nach der Erkennung „Zählerfoto“ das Ablesen und erkennt der neue
// Versuch eine Rechnung, gehört der Beleg wieder in den Posteingang: Art „receipt“, Objekt und Jahr des Formulars.
test('Schuhkarton: ein als Zählerfoto erkannter Beleg wird beim neuen Versuch als Rechnung wieder ein Beleg im Posteingang', async () => {
  await withOllama(async (s, ollama) => {
    ollama.control.docType = 'zaehlerstand'
    ollama.control.meterFails = true
    const first = new FormData()
    // Ein Foto: Nur bei Bildern fragt der Schuhkarton das Modell nach der Belegart
    first.append('file', new Blob([Buffer.from('JPEG-Foto')], { type: 'image/jpeg' }), 'beleg.jpg')
    first.append('propertyId', 'objekt-1')
    first.append('year', '2025')
    const failed = await fetch(`${s.base}/api/intake`, { method: 'POST', body: first })
    assert.equal(failed.status, 502)
    const body = await jsonOf<UploadBody>(failed)
    assert.deepEqual([body.kept, body.meterPhoto], [true, true])
    const file = fileOf(body)
    const photo = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)
    assert.deepEqual([photo?.kind, photo?.propertyId], ['meterPhoto', null])

    ollama.control.docType = 'rechnung'
    ollama.control.meterFails = false
    const again = new FormData()
    again.append('existingFile', file)
    again.append('propertyId', 'objekt-1')
    again.append('year', '2025')
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: again })
    assert.equal(res.status, 200)
    assert.equal((await jsonOf<UploadBody>(res)).kind, 'rechnung')
    const receipt = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)
    assert.deepEqual([receipt?.kind, receipt?.propertyId, receipt?.year], ['receipt', 'objekt-1', 2025])
  })
})

// #490: Die Seite Kosten wertet über den Schuhkarton aus und sagt dabei, dass es eine Rechnung ist. Dann fragt der
// Server das Modell nicht nach der Belegart: kein zusätzlicher Aufruf, keine Verwechslung mit einem Zählerfoto, der
// Beleg liegt im Posteingang des Objekts wie vorher mit /api/extract.
const docTypeAsked = (ollama: { requests: { url: string | undefined; body: unknown }[] }) =>
  ollama.requests.filter((r) => r.url === '/api/chat' && JSON.stringify(r.body).includes('"docType"')).length
test('Schuhkarton (#490): mit docType=rechnung fragt ein Foto das Modell nicht nach der Belegart', async () => {
  await withOllama(async (s, ollama) => {
    // Das Modell hielte das Foto für einen Zähler; gefragt wird es nicht
    ollama.control.docType = 'zaehlerstand'
    const fd = new FormData()
    fd.append('file', new Blob([Buffer.from('JPEG-Foto')], { type: 'image/jpeg' }), 'rechnung.jpg')
    fd.append('propertyId', 'objekt-1')
    fd.append('year', '2025')
    fd.append('docType', 'rechnung')
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: fd })
    assert.equal(res.status, 200)
    const body = await jsonOf<UploadBody>(res)
    assert.equal(body.kind, 'rechnung')
    assert.equal(docTypeAsked(ollama), 0)
    const receipt = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === fileOf(body))
    assert.deepEqual([receipt?.kind, receipt?.propertyId], ['receipt', 'objekt-1'])
  })
})

// #490: „Als Rechnung auswerten“ an einem erkannten Zählerfoto schickt den Beleg mit Namen und docType=rechnung; der
// Server führt ihn wieder als Beleg im Posteingang (unmarkMeterPhoto aus #487) und wertet ihn als Rechnung aus.
test('Schuhkarton (#490): ein erkanntes Zählerfoto lässt sich als Rechnung auswerten', async () => {
  await withOllama(async (s, ollama) => {
    ollama.control.docType = 'zaehlerstand'
    const first = new FormData()
    first.append('file', new Blob([Buffer.from('JPEG-Foto')], { type: 'image/jpeg' }), 'beleg.jpg')
    first.append('propertyId', 'objekt-1')
    first.append('year', '2025')
    const photo = await fetch(`${s.base}/api/intake`, { method: 'POST', body: first })
    assert.equal(photo.status, 200)
    const recognized = await jsonOf<UploadBody>(photo)
    assert.equal(recognized.kind, 'zaehler')
    const file = fileOf(recognized)
    const again = new FormData()
    again.append('existingFile', file)
    again.append('propertyId', 'objekt-1')
    again.append('year', '2025')
    again.append('docType', 'rechnung')
    const asked = docTypeAsked(ollama)
    const res = await fetch(`${s.base}/api/intake`, { method: 'POST', body: again })
    assert.equal(res.status, 200)
    assert.equal((await jsonOf<UploadBody>(res)).kind, 'rechnung')
    assert.equal(docTypeAsked(ollama), asked)
    const receipt = (await s.api<UploadInfo[]>('/api/uploads')).find((u) => u.file === file)
    assert.deepEqual([receipt?.kind, receipt?.propertyId, receipt?.year], ['receipt', 'objekt-1', 2025])
  })
})

// #312 PR 3: Das Steuer-ZIP trägt neben der unveränderten Übersicht `Einnahmen.csv`, je Mietverhältnis aus derselben
// Steuerübersicht, mit der Zehn-Tage-Regel in eigener Spalte. Nur Mietverhältnisse des Objekts.
test('Belege für die Steuer: Einnahmen.csv je Mietverhältnis, Übersicht unverändert, nur dieses Objekt (#312)', async () => {
  await withProperties(async (s, b) => {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units?property=objekt-1', { name: 'EG', areaM2: 80, participates: true })
    const fremd = await post<Unit>(`/api/units?property=${b.id}`, { name: 'Fremd', areaM2: 50, participates: true })
    const t = await post<{ id: string }>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Meyer', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }],
    })
    const tf = await post<{ id: string }>('/api/tenancies', {
      unitId: fremd.id, tenantName: 'Fremder', persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 0 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    // Jeden Monat 800 €, dazu die Januarmiete 2026 per Dauerauftrag am 28.12.2025; 150 € Nachzahlung.
    for (let m = 1; m <= 12; m++) await post('/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 80000 })
    await post('/api/payments', { tenancyId: t.id, date: '2025-12-28', amountCents: 80000 })
    await post('/api/payments', { tenancyId: t.id, date: '2025-06-15', amountCents: 15000, kind: 'settlement' })
    await post('/api/payments', { tenancyId: tf.id, date: '2025-03-03', amountCents: 50000 })
    await post('/api/costItems?property=objekt-1', { year: 2025, key: 'area', amountCents: 10000, category: 'Grundsteuer', description: 'GS' })

    const tax = await s.api<TaxReport>('/api/taxreport/2025?property=objekt-1')
    const row = tax.income.received?.byTenancy[0] ?? assert.fail('kein Mietverhältnis im Bericht')
    const zip = new AdmZip(Buffer.from(await (await fetch(`${s.base}/api/receipts/tax/2025?property=objekt-1`)).arrayBuffer()))
    assert.deepEqual(zip.getEntries().map((e) => e.entryName), ['Übersicht.csv', 'Einnahmen.csv'])
    const csv = zip.getEntries()[1]?.getData() ?? assert.fail('Einnahmen.csv fehlt')
    assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'Byte-Order-Mark')
    const lines = csv.toString('utf8').replace(/^﻿/, '').split('\r\n')
    assert.equal(lines[0], 'Wohnung;Mieter;Beginn;Ende;an Angehörige vermietet;Miete ohne Umlagen (EUR);davon Inklusivmiete (EUR);davon ohne vereinbarte Miete (EUR);Umlagen laufend (EUR);davon Pauschale (EUR);Abrechnung Nachzahlung/Erstattung (EUR);Mieten für frühere Jahre (EUR);Einnahmen 2025, Summe der Zeilen (EUR);darin aus dem Vorjahr nach der Zehn-Tage-Regel (EUR);nicht darin, zählt im Folgejahr nach der Zehn-Tage-Regel (EUR);gezahlt 2025 laut Datum, zum Abgleich mit dem Kontoauszug (EUR)')
    // 12 × 600 Kalt und 12 × 200 Umlagen, 150 Nachzahlung; die Zahlung vom 28.12. für Januar 2026 zählt dort (§ 556b).
    // gezahlt nach Datum: 13 × 800 + 150 = 10550 = 9750 + 800 (Folgejahr)
    assert.equal(lines[1], 'EG;Meyer;01.01.2025;;nein;7200,00;0,00;0,00;2400,00;0,00;150,00;0,00;9750,00;0,00;800,00;10550,00')
    assert.equal(lines[2], 'Summe;;;;;7200,00;0,00;0,00;2400,00;0,00;150,00;0,00;9750,00;0,00;800,00;10550,00')
    assert.equal(tax.income.received?.totalCents, 975000)
    assert.equal(lines.length, 4)
    assert.equal(row.rentCents + row.allocationsCents + row.settlementCents + row.formerYearsCents, 975000)
    assert.equal(row.forwardCents, 80000)
    assert.ok(!csv.toString('utf8').includes('Fremder'))
  })
})

// ---------- Belege ohne Skript (#517) ----------
//
// Belege kommen vom selben Ursprung wie die App. Ein Skript in einem Beleg (SVG, HTML) liefe beim Öffnen mit den
// Rechten der Seite: API aufrufen, im Programmfenster die Brücke `window.mietfuchsDesktop`. Deshalb trägt jede
// Antwort unter /uploads `nosniff` und `Content-Security-Policy: sandbox` (eigener, undurchsichtiger Ursprung, kein
// Skript), und der Typ kommt aus der festen Liste in uploads.ts, nie aus dem Inhalt.

const fetchUpload = (s: Server, file: string) => fetch(`${s.base}/uploads/${encodeURIComponent(file)}`)
const SVG_MIT_SKRIPT = '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/uploads")</script></svg>'

test('Belege ohne Skript (#517): PDF, JPEG und PNG kommen mit nosniff, sandbox und ihrem Typ', async () => {
  const s = await startServer()
  try {
    const pdf = await uploadBelegFile(s, '%PDF-1.4 Beleg', 'Rechnung.pdf')
    const jpeg = await uploadBelegFile(s, Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'Foto.jpg')
    const png = await uploadBelegFile(s, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'Zähler.png')
    for (const [file, type] of [[pdf, 'application/pdf'], [jpeg, 'image/jpeg'], [png, 'image/png']] as const) {
      const res = await fetchUpload(s, file)
      assert.equal(res.status, 200, file)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', file)
      assert.equal(res.headers.get('content-security-policy'), 'sandbox', file)
      assert.equal(res.headers.get('content-type')?.split(';')[0], type, file)
      assert.equal(res.headers.get('content-disposition'), null, `${file} zeigt der Browser an`)
    }
  } finally {
    s.stop()
  }
})

test('Belege ohne Skript (#517): eine SVG- oder HTML-Datei im Belegordner (etwa aus einem Backup) kommt nur als Download', async () => {
  const s = await startServer()
  try {
    // Am Hochladen vorbei, wie ein Wiederherstellen oder ein übernommener Ordner sie ablegen könnte
    fs.writeFileSync(path.join(s.dataDir, 'uploads', '1700000000000_Grundriss.svg'), SVG_MIT_SKRIPT)
    fs.writeFileSync(path.join(s.dataDir, 'uploads', '1700000000001_Seite.html'), '<script>fetch("/api/uploads")</script>')
    fs.writeFileSync(path.join(s.dataDir, 'uploads', '1700000000002_Notiz.xhtml'), '<html xmlns="http://www.w3.org/1999/xhtml"><script>1</script></html>')
    for (const file of ['1700000000000_Grundriss.svg', '1700000000001_Seite.html', '1700000000002_Notiz.xhtml']) {
      const res = await fetchUpload(s, file)
      assert.equal(res.status, 200, file)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', file)
      assert.equal(res.headers.get('content-security-policy'), 'sandbox', file)
      assert.equal(res.headers.get('content-type'), 'application/octet-stream', file)
      assert.match(res.headers.get('content-disposition') ?? '', /^attachment/, file)
    }
    // Groß geschrieben findet Express denselben Ordner; die Header gelten auch dort
    const upper = await fetch(`${s.base}/UPLOADS/1700000000000_Grundriss.svg`)
    assert.equal(upper.headers.get('content-security-policy'), 'sandbox')
    assert.equal(upper.headers.get('content-type'), 'application/octet-stream')
    // Ohne Datei antwortet die Fehlerseite von Express, ebenso ohne Skript
    const missing = await fetchUpload(s, 'gibt-es-nicht.svg')
    assert.equal(missing.status, 404)
    assert.match(missing.headers.get('content-security-policy') ?? '', /sandbox|default-src 'none'/)
    assert.equal(missing.headers.get('x-content-type-options'), 'nosniff')
  } finally {
    s.stop()
  }
})

test('Belege ohne Skript (#517): SVG, HTML und XML lehnt das Hochladen ab, nach Endung und nach angegebenem Typ', async () => {
  const s = await startServer()
  try {
    const before = fs.readdirSync(path.join(s.dataDir, 'uploads')).length
    const cases: Array<[string, string]> = [
      ['Grundriss.svg', 'image/svg+xml'],
      ['Grundriss.SVG', 'application/octet-stream'],
      ['Seite.html', 'text/html'],
      ['Seite.htm', 'text/plain'],
      ['Seite.xhtml', 'application/xhtml+xml'],
      ['Daten.xml', 'text/xml'],
      ['Tarnung.png', 'image/svg+xml'],
    ]
    for (const route of ['/api/upload', '/api/intake']) {
      for (const [name, type] of cases) {
        const fd = new FormData()
        fd.append('file', new Blob([SVG_MIT_SKRIPT], { type }), name)
        const res = await fetch(`${s.base}${route}`, { method: 'POST', body: fd })
        assert.equal(res.status, 400, `${route} ${name} (${type})`)
        const body = await jsonOf<{ error: string }>(res)
        assert.match(body.error, /PDF oder Bild/, `${route} ${name}`)
      }
    }
    assert.equal(fs.readdirSync(path.join(s.dataDir, 'uploads')).length, before, 'nichts davon liegt im Belegordner')
    assert.deepEqual((await s.api<UploadInfo[]>('/api/uploads')).length, 0)
  } finally {
    s.stop()
  }
})

// Die Oberfläche selbst (#517, Durchsicht): nur eigene Skripte, keine Plugins, keine fremde Basis, nicht in fremden
// Rahmen. Geprüft an Antworten, die es auch ohne gebaute Oberfläche gibt (CI testet vor dem Build): der API und, je
// nachdem ob client/dist liegt, der index.html oder dem 404 von Express (dann `default-src 'none'`, ebenso ohne Skript).
// /API/… lief an der Ausnahme für /api vorbei in die Auslieferung der Seite, ohne Policy (Durchsicht).
test('Belege ohne Skript (#517): die Oberfläche und die API tragen eine Content-Security-Policy, Belege ihre eigene', async () => {
  const s = await startServer()
  try {
    const appCsp = (csp: string, where: string) => {
      assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'(;|$)/, where)
      assert.match(csp, /object-src 'none'/, where)
      assert.match(csp, /base-uri 'none'/, where)
      assert.match(csp, /frame-ancestors 'self'/, where)
      assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'/, where)
    }
    appCsp((await fetch(`${s.base}/api/uploads`)).headers.get('content-security-policy') ?? '', '/api/uploads')
    for (const p of ['/', '/belege', '/einstellungen?x=1', '/API/gibt-es-nicht', '/Api/uploads/x']) {
      const res = await fetch(`${s.base}${p}`)
      const csp = res.headers.get('content-security-policy') ?? ''
      if (res.status === 404 && csp === "default-src 'none'") continue // ohne client/dist: die Fehlerseite von Express
      appCsp(csp, p)
    }
    const pdf = await uploadBelegFile(s, '%PDF-1.4 Beleg', 'Rechnung.pdf')
    assert.equal((await fetchUpload(s, pdf)).headers.get('content-security-policy'), 'sandbox')
  } finally {
    s.stop()
  }
})

// Fremde Belege kommen auch über ein Backup herein (Durchsicht): Was es mitbringt, liefert der Server ebenso aus.
test('Belege ohne Skript (#517): Belege aus einem eingespielten Backup kommen mit sandbox, SVG und HTML nur als Download', async () => {
  const s = await startServer()
  try {
    const r = await restore(s, archive({
      'uploads/1700000000000_Plan.svg': SVG_MIT_SKRIPT,
      'uploads/1700000000001_Seite.html': '<script>fetch("/api/uploads")</script>',
      'uploads/1700000000002_Scan.pdf': '%PDF-1.4 Beleg',
      'uploads/1700000000003_Foto.png': Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    }))
    assert.equal(r.status, 200, JSON.stringify(r.body))
    for (const [file, type, download] of [
      ['1700000000000_Plan.svg', 'application/octet-stream', true],
      ['1700000000001_Seite.html', 'application/octet-stream', true],
      ['1700000000002_Scan.pdf', 'application/pdf', false],
      ['1700000000003_Foto.png', 'image/png', false],
    ] as const) {
      const res = await fetchUpload(s, file)
      assert.equal(res.status, 200, file)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', file)
      assert.equal(res.headers.get('content-security-policy'), 'sandbox', file)
      assert.equal(res.headers.get('content-type')?.split(';')[0], type, file)
      assert.equal(/^attachment/.test(res.headers.get('content-disposition') ?? ''), download, file)
    }
  } finally {
    s.stop()
  }
})

// #1079: Bei 50 Objekten ist die ganze Liste 12,7 MB groß, und jede Seite lud sie. Die Seiten eines Objekts fragen nur
// nach seinen Belegen, die Zahl am Eingang nur nach Belegen ohne Position (uploadScope.ts).
test('Belegordner (#1079): ?property= nennt nur die Belege des Objekts, ?unlinked=1 nur die ohne Position', async () => {
  await withProperties(async (s, b) => {
    const a = 'objekt-1'
    const verknuepftA = await uploadBelegFile(s, '%PDF-a', 'a.pdf')
    const eingangA = await uploadBelegFile(s, '%PDF-ea', 'ea.pdf', { propertyId: a, year: '2025' })
    const verknuepftB = await uploadBelegFile(s, '%PDF-b', 'b.pdf', { propertyId: a, year: '2025' })
    const lose = await uploadBelegFile(s, '%PDF-lose', 'lose.pdf')
    const position = (property: string, invoiceFile: string) => s.api<CostItem>(`/api/costItems?property=${property}`, {
      method: 'POST',
      body: JSON.stringify({ year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 100, key: 'area', invoiceFile }),
    })
    await position(a, verknuepftA)
    // Im Eingang für A abgelegt, dann an einer Position von B: gehört zu beiden
    await position(b.id, verknuepftB)
    const namesOf = async (url: string) => (await s.api<UploadInfo[]>(url)).map((u) => u.file).sort()
    assert.deepEqual(await namesOf(`/api/uploads?property=${a}`), [verknuepftA, eingangA, verknuepftB].sort())
    assert.deepEqual(await namesOf(`/api/uploads?property=${b.id}`), [verknuepftB])
    assert.deepEqual(await namesOf('/api/uploads?unlinked=1'), [eingangA, lose].sort())
    // Die Angaben sind dieselben wie in der ganzen Liste
    const ganz = await s.api<UploadInfo[]>('/api/uploads')
    assert.equal(ganz.length, 4)
    for (const u of await s.api<UploadInfo[]>(`/api/uploads?property=${a}`)) {
      assert.deepEqual(u, ganz.find((g) => g.file === u.file))
    }
  })
})

// #1079: Die Übersicht aller Objekte braucht für „Belege vollständig“ nur, welche Dateien es gibt und an welchen
// Positionen sie gebucht sind; die ganze Liste kostete bei 50 Objekten 12,7 MB je Aufruf.
test('Belegordner (#1079): ?fields=coverage nennt je Beleg nur Datei und gebuchte Positionen', async () => {
  await withProperties(async (s, b) => {
    await uploadBelegFile(s, '%PDF-a', 'a.pdf', { propertyId: 'objekt-1', year: '2025' })
    await uploadBelegFile(s, '%PDF-b', 'b.pdf', { propertyId: b.id, year: '2025' })
    fs.writeFileSync(path.join(s.dataDir, 'uploads', 'alt.pdf'), '%PDF-alt')
    const ganz = await s.api<UploadEntry[]>('/api/uploads')
    const knapp = await s.api<UploadCoverage[]>('/api/uploads?fields=coverage')
    assert.deepEqual(knapp, ganz.map((u) => ({ file: u.file, bookedItemIds: u.bookedItemIds })))
  })
})

// #1079: Für die Zahl am Eingang eines Objekts genügen die Belege ohne Position, die ihm oder keinem zugedacht sind
// (wie `fitsPlacement` in client/src/receipts.ts).
test('Belegordner (#1079): ?unlinked=1&property= nennt nur Belege ohne Position dieses Objekts oder keines', async () => {
  await withProperties(async (s, b) => {
    const a = 'objekt-1'
    const fuerA = await uploadBelegFile(s, '%PDF-a', 'a.pdf', { propertyId: a, year: '2025' })
    const fuerB = await uploadBelegFile(s, '%PDF-b', 'b.pdf', { propertyId: b.id, year: '2025' })
    const lose = await uploadBelegFile(s, '%PDF-lose', 'lose.pdf')
    // Ohne Zeile in der Datenbank (älterer Beleg): keinem zugedacht
    fs.writeFileSync(path.join(s.dataDir, 'uploads', 'alt.pdf'), '%PDF-alt')
    const namesOf = async (url: string) => (await s.api<UploadInfo[]>(url)).map((u) => u.file).sort()
    assert.deepEqual(await namesOf(`/api/uploads?unlinked=1&property=${a}`), [fuerA, lose, 'alt.pdf'].sort())
    assert.deepEqual(await namesOf(`/api/uploads?unlinked=1&property=${b.id}`), [fuerB, lose, 'alt.pdf'].sort())
    // Ein Schreiben ändert die gemerkten Zeilen: der Beleg wandert zu B
    assert.equal((await fetch(`${s.base}/api/uploads/${encodeURIComponent(fuerA)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ propertyId: b.id }) })).status, 200)
    assert.deepEqual(await namesOf(`/api/uploads?unlinked=1&property=${a}`), [lose, 'alt.pdf'].sort())
  })
})
