// Druckbreite (#647): Nichts im Druck darf breiter werden als die Seite.
//
// Ist ein Element im Druck breiter als die Seite ohne Rand (A4 mit 12 mm Rand: 186 mm), verkleinern Chromium (Chrome, Edge,
// das Programmfenster, auch printToPDF), Firefox und Safari das ganze Dokument, bis es passt, und zwar alle Seiten mit
// demselben Faktor. Dann stehen auch im Anschreiben auf Seite 1 Fußzeile, Falz- und Lochmarken zu hoch (#647: eine
// Spaltenüberschrift „Gesamtkosten bzw. Anteil an der Gemeinschaft“ ohne Umbruch, Fußzeile bei drei Vierteln der Seite).
// Abschalten lässt sich das nicht, nur vermeiden; Abschneiden (`overflow: hidden`) verhindert es zwar, ließe aber Beträge
// verschwinden. Diese Prüfung hält den Grundsatz fest, auch für Eingaben, die der Beispielbestand nicht kennt.
//
// Ablauf: Server mit dem Beispielbestand (demo-stock.mjs), dazu Heizanlage und Extremwerte (Wort ohne Trennstelle als
// Beschreibung und als Leistung nach § 35a, Beträge in Millionenhöhe, lange E-Mail im Kontakt, Wort ohne Trennstelle im
// eigenen Brieftext). Dann je Fall eine Seite, bedient wie Strg+P bzw. ihr Knopf „Drucken“, und zwei Prüfungen:
//   1. Breite, in jeder Engine: Medium print, Fenster so breit wie der Satzspiegel (mit Briefpapier: die ganze Seite, denn
//      dann druckt die Seite ohne Rand); jedes sichtbare Element, das hinausragt, ist ein Befund (mit Klasse und Text).
//   2. PDF, nur Chromium (`page.pdf`, wie der Druck): jede Seite A4, und auf jeder Seite mit Anschreiben steht der Betreff
//      an seiner Stelle (98,46 mm nach DIN 5008) und, wo gedruckt, die Fußzeile unten (ab 275 mm). Das ist die Wirkung, die
//      der Nutzer sieht; Prüfung 1 nennt die Ursache. Auf jeder Seite mit Anschreiben bricht die lange E-Mail im
//      Informationsblock nur nach „@“, vor einem Punkt oder nach einem Bindestrich um (#691). Mit Briefpapier (#691) liegt
//      das Papier auf jeder Seite genau auf dem Blatt (0 bis 297 mm; vorher auf der Seite nach dem Anschreiben 3,2 mm zu
//      tief), und das Logo steht im freien Bereich zwischen dem Rand oben und dem Informationsblock (50 mm; vorher fest
//      ab 15 mm, über dem Kopf des Briefpapiers); bleibt dafür kein Platz (Rand 45 mm, Fall `kaution-briefpapier`),
//      druckt kein Logo und kein Fleck.
// Die Fälle der Seite Abrechnung stehen hier, die übrigen Druckansichten (Ableseformular, Kaution, …) in
// print-width-views.mjs.
//
//   node scripts/print-width-check.mjs [--out <ordner>] [--engines chromium,firefox,webkit] [--cases a,b]
//
// Exit 0 ohne Befund, 1 mit Befunden (Bericht `<out>/bericht.md`), 2 wenn der Lauf selbst scheitert.
// Voraussetzungen: `npm install`, `npm run build`, `npx playwright install chromium` (und je weitere Engine).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
const out = path.resolve(option('--out') ?? path.join(os.tmpdir(), 'mietfuchs-druckbreite'))
const engines = (option('--engines') ?? 'chromium').split(',')
const only = option('--cases')?.split(',')
// `--measure`: dazu die gemessenen Lagen (Briefpapier und Logo je Seite, Zeilen der langen E-Mail) auf der Konsole und im
// Bericht, für Nachmessungen wie in #691
const measure = argv.includes('--measure')

const MM = 25.4 / 72
const PX_PER_MM = 96 / 25.4
// A4 minus 2 × 12 mm Rand (@page in client/src/letter.css), in CSS-Pixeln; mit Briefpapier die ganze Seite
export const TEXT_WIDTH_PX = 186 * PX_PER_MM
const PAGE_WIDTH_PX = 210 * PX_PER_MM
// A4 quer
const LANDSCAPE_WIDTH_PX = 297 * PX_PER_MM
// Die Fußzeile des Anschreibens endet bei 281 mm (12 mm Rand + 269 mm Brief); ihre Textzeile steht knapp darüber
const FOOTER_MIN_MM = 275
// Der Betreff beginnt bei 98,46 mm (DIN 5008 Form B); die Grundlinie seiner Zeile liegt wenige Millimeter darunter
const SUBJECT_MM = [98, 106]
// Der Informationsblock beginnt nach DIN 5008 bei 50 mm; ein Logo auf Briefpapier endet davor
const INFO_BLOCK_MM = 50
// Toleranz für die Lage von Bildern in der PDF (Rundung auf Punkt und Pixel)
const IMAGE_SLACK_MM = 0.5
const LONG_MAIL = 'hausverwaltung.klaus.wegener-musterstadt@beispiel-hausverwaltung-mit-langem-namen.example.org'

/** @type {typeof import('./demo-stock.mjs')} */
let stock
/** @type {string} */
let LONG_WORD
/** @type {any} */
let pdfjs = null

/**
 * Ein Fall: welches Objekt, wie man zur gedruckten Ansicht kommt, und was die PDF zeigen muss.
 * `band`: Ränder des Textbereichs mit Briefpapier in mm; dann steht auf jeder Seite der PDF aller Text dazwischen, und
 * die PDF hat mehr als eine Seite (Mieterhöhung mit Briefpapier: vorher lief der Text über den Fuß des Papiers).
 * `logoTop`: Rand oben in mm bei Logo auf Briefpapier; dann steht auf jeder Seite mit Logo dieses zwischen dem Rand und
 * dem Informationsblock, und es gibt mindestens eine solche Seite. `noLogo`: Ein Logo ist hochgeladen, der Rand oben
 * lässt ihm aber keinen Platz (45 mm); dann steht auf keiner Seite ein Bild außer dem Briefpapier, auch kein Fleck.
 * `together`: Textstücke, die in der PDF auf derselben Seite stehen müssen (Auszug des Mietkontos: Summen, Gruß und
 * Unterschrift; allein auf der Folgeseite stünden sonst nur Gruß und Unterschrift). `single`: `band` ohne die Erwartung
 * mehrerer Seiten.
 * @typedef {{ name: string, label: string, property: string, paper?: boolean, letters?: boolean, footer?: boolean, band?: { top: number, bottom: number }, logoTop?: number, noLogo?: boolean, together?: string[], single?: boolean,
 *   before?: (api: any, ids: any) => Promise<void>, after?: (api: any, ids: any) => Promise<void>,
 *   open: (page: any, ids: any) => Promise<void>, brake?: boolean, landscape?: boolean }} PrintCase
 */

// Die Seite Abrechnung wie Strg+P: alle Mieter, mit Anschreiben
async function openSettlement(page) {
  await page.locator('nav.sidebar button', { hasText: 'Abrechnung' }).first().click()
  await page.locator('.card.statement').first().waitFor({ state: 'attached' })
  await page.waitForLoadState('networkidle')
  // Logo und Briefpapier lädt die Seite nach (bis dahin druckt sie ohne)
  await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
  await page.waitForTimeout(500)
}

// Notbremse (client/src/printFit.ts): eine Zeile, die kein Prüffall vorhersieht, in der ersten Aufstellung, nicht
// umbrechend. Ohne Notbremse ragt sie hinaus; mit ihr muss der Druck in voller Größe bleiben und jedes Wort darin stehen.
const BRAKE_TOKENS = Array.from({ length: 60 }, (_, i) => `Z${String(i + 1).padStart(2, '0')}x`)
async function openSettlementWithStranger(page) {
  await openSettlement(page)
  await page.evaluate((tokens) => {
    const document = /** @type {any} */ (globalThis).document
    const table = document.querySelector('.card.statement table:not(.print-pages)')
    if (!table) throw new Error('Keine Tabelle in der ersten Aufstellung')
    const row = document.createElement('tr')
    const cell = document.createElement('td')
    cell.colSpan = 20
    cell.style.whiteSpace = 'nowrap'
    cell.textContent = tokens.join(' ')
    row.append(cell)
    table.querySelector('tbody').append(row)
  }, BRAKE_TOKENS)
}

// Logo und Briefpapier als PNG, erfunden wie der übrige Bestand (wie in safari-print-check.mjs)
async function designImages(browser) {
  const page = await browser.newPage()
  const shot = async (html, width, height) => {
    await page.setViewportSize({ width, height })
    await page.setContent(html)
    return page.screenshot({ type: 'png' })
  }
  const logo = await shot('<body style="margin:0"><div style="width:400px;height:120px;display:flex;align-items:center;justify-content:center;background:#fff;font:bold 54px sans-serif;color:#2f4f8f">WEGENER</div></body>', 400, 120)
  const paper = await shot('<body style="margin:0"><div style="width:1240px;height:1754px;position:relative;background:#fff"><div style="position:absolute;top:0;left:0;right:0;height:60px;background:#2f4f8f"></div><div style="position:absolute;bottom:40px;left:148px;right:118px;border-top:2px solid #2f4f8f;font:20px sans-serif;color:#2f4f8f;padding-top:8px">Hausverwaltung Wegener · Ahornstraße 3 · 12345 Musterstadt</div></div></body>', 1240, 1754)
  await page.close()
  return { logo, paper }
}

async function putDesign(base, body, files = {}) {
  const fd = new FormData()
  fd.append('design', JSON.stringify(body))
  for (const [k, v] of Object.entries(files)) fd.append(k, new Blob([v]), `${k}.png`)
  const res = await fetch(`${base}/api/letter-design`, { method: 'PUT', body: fd })
  if (!res.ok) throw new Error(`Briefpapier: HTTP ${res.status} ${await res.text()}`)
}

// Was alle Fälle brauchen: Heizanlage (Blöcke der Heizung in der Aufstellung) und Extremwerte
async function addStock(api, ids) {
  const settings = await api.get('/api/settings')
  await api.put('/api/settings', { ...settings, landlordAddress: 'Ahornstraße 3, 12345 Musterstadt', landlordContact: `Tel. 0123 456789, E-Mail ${LONG_MAIL}`, printFooter: true, printFoldMarks: true })
  const items = await api.get(`/api/costItems?property=${ids.haus}`)
  const heat = items.find((c) => c.category === 'Heizung und Warmwasser' && c.year === stock.YEAR)
  await api.post(`/api/heating-plants?property=${ids.haus}`, { energy: 'gas', method: 'manual', assignItemIds: heat ? [heat.id] : [] })
  // Mit Lohnanteil, damit das Wort auch in der Tabelle nach § 35a EStG steht
  await api.post(`/api/costItems?property=${ids.haus}`, { year: stock.YEAR, category: 'Sonstige Betriebskosten', description: LONG_WORD, vendor: LONG_WORD, amountCents: 987654321, labor35aCents: 123456789, key: 'area' })
  await api.post(`/api/costItems?property=${ids.etw}`, { year: stock.YEAR, category: 'Sonstige Betriebskosten', description: LONG_WORD, vendor: LONG_WORD, amountCents: 987654321, key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 9876543210 } })
  // Ein eigener Schlusssatz mit einem Wort ohne Trennstelle (Fließtext im Brief)
  await api.put('/api/letter-texts', { texts: { closing: `Für Rückfragen stehe ich Ihnen gern zur Verfügung: ${LONG_WORD}${LONG_WORD}` } })
}

// Ein Haus mit Messdienst und gebuchter CO₂-Aufteilung (Vorwegabzug, docs/heizung.md „CO₂ beim Messdienst“): Der Block
// der CO₂-Kosten nennt dann je Mieter „… (näherungsweise nach Ihrem Anteil an den Heizkosten; maßgeblich ist der
// Betrag in der Einzelabrechnung des Messdienstes)“ in einer Zelle mit Betrag (Durchsicht dieses Fixes).
async function addServiceCo2(api, ids) {
  const property = await api.post('/api/properties', { name: 'Birkenweg 2', kind: 'mfh', address: 'Birkenweg 2, 12345 Musterstadt' })
  const q = `?property=${property.id}`
  const tenants = [['EG', 70, 'Lea Krüger', 52000], ['OG', 64, 'Murat Demir', 48000]]
  /** @type {Record<string, number>} */
  const amounts = {}
  for (const [name, areaM2, tenantName, cents] of tenants) {
    const unit = await api.post(`/api/units${q}`, { name, areaM2, participates: true })
    const t = await api.post(`/api/tenancies${q}`, {
      unitId: unit.id, tenantName, personHistory: [{ from: '2020-01-01', persons: 2 }], start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 60000 }],
    })
    amounts[t.id] = /** @type {number} */ (cents)
  }
  const { plant } = await api.post(`/api/heating-plants${q}`, { energy: 'gas', method: 'service' })
  const users = Object.values(amounts).reduce((a, b) => a + b, 0)
  const landlord = 4800
  await api.post(`/api/costItems${q}`, { year: stock.YEAR, category: 'Heizung und Warmwasser', description: `Heizkostenabrechnung Messdienst ${stock.YEAR}`, vendor: 'Messdienst Beispiel GmbH', amountCents: users + landlord, key: 'amounts', tenancyAmounts: amounts })
  await api.put(`/api/heating-plants/${plant.id}/periods/${stock.YEAR}-01/co2${q}`, { method: 'serviceDeducted', serviceUsersTotalCents: users, serviceLandlordCents: landlord, serviceUnitsCount: tenants.length })
  ids.messdienst = property.id
}

// #760 Punkt 1: Eigene Heizkostenabrechnung mit Heizkostenverteilern ohne Bewertungsfaktor und Heizölvorrat. Der Fehler
// nimmt die Heizkosten aus der Verteilung; das Anschreiben druckt dann statt Guthaben und Anpassung den Satz zum
// vorläufigen Stand, der Ergebniskasten „vorläufig“ und den Betrag, der nicht verteilt ist.
async function addProvisional(api, ids) {
  const property = await api.post('/api/properties', { name: 'Eschenweg 4', kind: 'mfh', address: 'Eschenweg 4, 12345 Musterstadt' })
  const q = `?property=${property.id}`
  const { plant } = await api.post(`/api/heating-plants${q}`, { energy: 'oil', method: 'manual' })
  const flats = [['EG', 80, 'Anna Albers', 500], ['OG', 70, 'Bernd Bauer', 300]]
  for (const [name, areaM2, tenantName] of flats) {
    const unit = await api.post(`/api/units${q}`, { name, areaM2, participates: true })
    await api.post(`/api/tenancies${q}`, {
      unitId: unit.id, tenantName, personHistory: [{ from: '2020-01-01', persons: 2 }], start: '2020-01-01', end: null,
      prepayments: [{ from: '2020-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 60000 }],
    })
  }
  await api.put(`/api/heating-plants/${plant.id}/self${q}`, { period: `${stock.YEAR}-01`, heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'none', capture: 'hca', dhwHeatMeter: false, totalHeatMeter: false })
  const units = await api.get(`/api/units${q}`)
  for (const [name, , , value] of flats) {
    const unit = units.find((u) => u.name === name)
    const meter = await api.post(`/api/meters${q}`, { name: `HKV ${name}`, unitId: unit.id, type: 'hkv', unit: 'Einheiten', hcaScale: 'unit' })
    await api.post(`/api/readings${q}`, { meterId: meter.id, date: `${stock.PREV}-12-31`, value: 0 })
    await api.post(`/api/readings${q}`, { meterId: meter.id, date: `${stock.YEAR}-12-31`, value })
  }
  await api.put(`/api/heating-plants/${plant.id}/periods/${stock.YEAR}-01/stock${q}`, { stockUnit: 'l', openingQuantity: 2000, openingCostCents: 180000, openingEmissionsKg: 5352.6, openingCo2Cents: 0, openingInvoicedBefore2023: true, closingQuantity: 1500, closingMeasuredOn: `${stock.YEAR}-12-31` })
  const delivery = await api.post(`/api/heating-plants/${plant.id}/deliveries${q}`, { label: 'Heizöl', deliveredAt: `${stock.YEAR}-03-15`, quantity: 3000, quantityUnit: 'l', emissionsKg: 8028.9, co2CostCents: 52549 })
  const item = (body) => api.post(`/api/costItems${q}`, { year: stock.YEAR, category: 'Heizung und Warmwasser', key: 'heatingSystem', heatingPlantId: plant.id, heatingTarget: 'heating', ...body })
  await item({ description: 'Heizöl', vendor: 'Brennstoffhandel Beispiel', amountCents: 300000, heatingPart: 'fuel', fuelDeliveryId: delivery.id })
  await item({ description: 'Wartung', vendor: 'Heizungsbau Beispiel GmbH', amountCents: 30000, heatingPart: 'operating' })
  await item({ description: 'Ablesung', vendor: 'Messdienst Beispiel', amountCents: 12000, heatingPart: 'metering' })
  ids.vorlaeufig = property.id
}

async function readPages(file) {
  pdfjs ??= await import(pathToFileURL(path.join(root, 'client/node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href)
  const fonts = path.join(root, 'client/node_modules/pdfjs-dist/standard_fonts/').split(path.sep).join('/')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0, standardFontDataUrl: fonts }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const vp = page.getViewport({ scale: 1 })
    const items = (await page.getTextContent()).items.filter((it) => 'str' in it && it.str.trim() !== '').map((it) => ({ s: it.str, y: (vp.height - it.transform[5]) * MM }))
    pages.push({ w: vp.width * MM, h: vp.height * MM, items, text: items.map((it) => it.s).join(' '), images: await readImages(page, vp.height) })
  }
  return pages
}

// Wo die Bilder einer Seite liegen (Briefpapier, Logo), in mm ab der oberen linken Blattkante: Die Anweisungen der Seite
// werden mit ihrer Matrix verfolgt; ein Bild füllt das Einheitsquadrat seiner Matrix.
/** @returns {Promise<{ left: number, right: number, top: number, bottom: number }[]>} */
async function readImages(page, pageHeight) {
  const ops = await page.getOperatorList()
  const name = Object.fromEntries(Object.entries(pdfjs.OPS).map(([k, v]) => [v, k]))
  /** @param {number[]} a @param {number[]} b */
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
  let ctm = [1, 0, 0, 1, 0, 0]
  /** @type {number[][]} */
  const stack = []
  const images = []
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i]
    const op = name[fn] ?? ''
    if (op === 'save') stack.push(ctm)
    else if (op === 'restore') ctm = stack.pop() ?? ctm
    else if (op === 'transform') ctm = mul(ctm, args)
    else if (op === 'paintFormXObjectBegin') { stack.push(ctm); if (Array.isArray(args?.[0])) ctm = mul(ctm, args[0]) }
    else if (op === 'paintFormXObjectEnd') ctm = stack.pop() ?? ctm
    else if (op.startsWith('paintImage')) {
      const xs = [ctm[4], ctm[0] + ctm[4]]
      const ys = [ctm[5], ctm[3] + ctm[5]]
      images.push({ left: Math.min(...xs) * MM, right: Math.max(...xs) * MM, top: (pageHeight - Math.max(...ys)) * MM, bottom: (pageHeight - Math.min(...ys)) * MM })
    }
  })
  return images
}

// Wo die lange E-Mail im Text einer Seite umbricht: die Stellen, an denen sie mitten im Wort getrennt ist (leer, wenn
// sie nur nach „@“, vor einem Punkt oder nach einem Bindestrich umbricht), oder `null`, wenn sie nicht als Folge von
// Textstücken zu finden ist.
/** @param {{ s: string }[]} items @returns {string[] | null} */
export function mailBreaks(items, mail = LONG_MAIL) {
  const start = items.findIndex((it) => it.s.length > 3 && mail.startsWith(it.s.trim()))
  if (start < 0) return null
  let seen = ''
  /** @type {string[]} */
  const wrong = []
  for (let i = start; i < items.length && seen !== mail; i += 1) {
    const piece = (items[i]?.s ?? '').trim()
    if (!mail.startsWith(seen + piece)) return null
    if (seen !== '' && !(seen.endsWith('@') || seen.endsWith('-') || piece.startsWith('.'))) wrong.push(`„${seen.slice(-8)}|${piece.slice(0, 8)}“`)
    seen += piece
  }
  return seen === mail ? wrong : null
}

// Die Stücke der langen E-Mail, wie sie in der PDF auf Zeilen stehen (nur für `--measure`)
/** @param {{ s: string }[]} items */
function mailLines(items, mail = LONG_MAIL) {
  const start = items.findIndex((it) => it.s.length > 3 && mail.startsWith(it.s.trim()))
  /** @type {string[]} */
  const lines = []
  let seen = ''
  for (let i = start; start >= 0 && i < items.length && seen !== mail; i += 1) {
    const piece = (items[i]?.s ?? '').trim()
    lines.push(piece)
    seen += piece
  }
  return lines
}

/** @param {any} browser @param {any} demo @param {{ name: string, label: string, property: string, paper?: boolean }} c */
async function openPage(browser, demo, c, open) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'light' })
  const page = await context.newPage()
  /** @type {string[]} */
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  await page.addInitScript((id) => {
    const win = /** @type {any} */ (globalThis)
    try { win.localStorage.setItem('mietfuchs.property', id) } catch { /* ohne Speicher das erste Objekt */ }
    // Gedruckt wird von außen (page.pdf); die Seite setzt vor window.print() ihren Zustand
    win.__printed = 0
    win.print = () => { win.__printed += 1 }
  }, demo.ids[c.property])
  await page.goto(demo.base)
  await page.waitForLoadState('networkidle')
  await open(page, demo.ids)
  return { context, page, pageErrors }
}

// Wie breit das Fenster der Messung ist und wie weit der Druck reichen darf. Sonst der Satzspiegel (mit Briefpapier die
// Seite). In Firefox druckt die Seite ohne Rand, und body hält die 12 mm frei (#735, `print-page-edge` in letter.css):
// Dann ist das Fenster so breit wie die Seite, und erlaubt ist, was vor dem Innenabstand rechts endet (mit Briefpapier
// gibt es keinen). Ein Blatt quer (`landscape`, `@page { size: A4 landscape }` über `pageCss` von startPrint) ist 297 mm
// breit, wie die Notbremse es misst (`pageContentWidthPx`); vorher maß der Lauf auch dann gegen 186 mm.
/** @param {any} page @param {{ paper?: boolean, landscape?: boolean }} c */
async function printArea(page, c) {
  const edge = await page.evaluate(() => /** @type {any} */ (globalThis).document.documentElement.classList.contains('print-page-edge'))
  return printAreaOf(edge, c)
}

/** @param {boolean} edge @param {{ paper?: boolean, landscape?: boolean }} c */
function printAreaOf(edge, c) {
  const pagePx = c.landscape ? LANDSCAPE_WIDTH_PX : PAGE_WIDTH_PX
  const textPx = pagePx - 24 * PX_PER_MM
  if (!edge) {
    const limit = c.paper ? pagePx : textPx
    return { viewport: limit, limit }
  }
  return { viewport: pagePx, limit: c.paper ? pagePx : pagePx - 12 * PX_PER_MM }
}

/** @returns {PrintCase[]} */
function settlementCases(images, base) {
  const margins = { top: 45, right: 20, bottom: 30, left: 25 }
  return [
    { name: 'abrechnung', label: 'Abrechnung Lindenweg 12 (mit Heizung)', property: 'haus', letters: true, footer: true, open: openSettlement },
    { name: 'abrechnung-etw', label: 'Abrechnung Eigentumswohnung Kastanienallee 5', property: 'etw', letters: true, footer: true, open: openSettlement },
    // Eigene Heizkostenabrechnung mit Gaslieferung (Blöcke Brennstoff und CO₂ aus eigener Aufteilung), aus print-width-views.mjs
    { name: 'abrechnung-ulmenweg', label: 'Abrechnung Ulmenweg 7 (eigene Heizkostenabrechnung)', property: 'ulmenweg', letters: true, footer: true, open: openSettlement },
    { name: 'abrechnung-messdienst', label: 'Abrechnung Birkenweg 2 (Messdienst mit CO₂-Aufteilung)', property: 'messdienst', letters: true, footer: true, open: openSettlement },
    { name: 'abrechnung-vorlaeufig', label: 'Abrechnung Eschenweg 4 (Heizkosten nicht verteilt, vorläufiger Stand, #760)', property: 'vorlaeufig', letters: true, footer: true, open: openSettlement },
    {
      // Rand oben 25 mm (#691): Das Logo hat dann zwischen Rand und Informationsblock Platz in voller Größe
      name: 'abrechnung-briefpapier', label: 'Abrechnung Lindenweg 12 mit Logo und Briefpapier', property: 'haus', paper: true, letters: true, footer: false, logoTop: 25,
      before: () => putDesign(base, { logo: 'new', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins: { ...margins, top: 25 } }, images),
      after: () => putDesign(base, { logo: 'remove', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins }),
      open: openSettlement,
    },
    // Ohne Anschreiben (#691, Durchsicht): Der Rahmen der Aufstellung begann mitten auf Seite 1, und das Papier der
    // Folgeseiten in seinem Kopf lag dort bei 59,5 bis 356,7 mm und ragte auf Seite 2; mit einem transparenten
    // Briefpapier druckte dessen Fuß ein zweites Mal quer über den Tabellenkopf von Seite 2. Geprüft wird die Lage
    // jedes Blattes (0 bis 297 mm) wie in jedem Fall mit Briefpapier.
    {
      name: 'abrechnung-briefpapier-ohne-anschreiben', label: 'Abrechnung Lindenweg 12 mit Briefpapier, ohne Anschreiben', property: 'haus', paper: true,
      before: async (api) => {
        await api.put('/api/settings', { ...(await api.get('/api/settings')), printLetter: false })
        await putDesign(base, { logo: 'keep', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins: { ...margins, top: 40 } }, { paper: images.paper })
      },
      after: async (api) => {
        await putDesign(base, { logo: 'keep', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins })
        await api.put('/api/settings', { ...(await api.get('/api/settings')), printLetter: true })
      },
      open: openSettlement,
    },
    { name: 'notbremse', label: 'Notbremse: unbekannte breite Zeile in der Abrechnung Lindenweg 12', property: 'haus', letters: true, footer: true, brake: true, open: openSettlementWithStranger },
  ]
}

// Das Schreiben der Mieterhöhung mit Briefpapier (#191): derselbe Weg wie die Ansicht `mieterhoehung`, mit Rändern, die
// man am Text erkennt (oben 42, unten 38 mm). Das Schreiben hat mehrere Seiten; jede hält die Ränder ein.
/** @param {any[]} views @returns {PrintCase[]} */
function rentIncreasePaperCases(views, images, base) {
  const view = views.find((v) => v.name === 'mieterhoehung')
  if (!view) throw new Error('Ansicht „mieterhoehung“ fehlt in print-width-views.mjs')
  const margins = { top: 42, right: 20, bottom: 38, left: 25 }
  return [{
    name: 'mieterhoehung-briefpapier', label: 'Mieterhöhung, Schreiben mit Briefpapier (Ränder je Seite)', property: 'haus', paper: true, band: { top: margins.top, bottom: margins.bottom },
    before: () => putDesign(base, { logo: 'keep', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins }, { paper: images.paper }),
    after: () => putDesign(base, { logo: 'keep', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins }),
    open: async (page, ids) => {
      await view.open(page, ids)
      // Logo und Briefpapier lädt das Blatt nach; gedruckt wird erst danach
      await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
    },
  }]
}

// Der Brief zur Aufstellung der Kaution mit Logo und Briefpapier (#228): derselbe Weg wie die Ansicht `kaution`, mit 29
// Buchungen (die vier der Ansicht und 25 Erträge), damit er über mehr als eine Seite läuft, und den Rändern des
// Gegenbeispiels der Durchsicht (oben 45, unten 30 mm; vorher Text bis 288,7 mm und Folgeseite ab 4 mm). Die Erträge
// gehören nur diesem Fall und werden danach wieder gelöscht.
/** @param {any[]} views @returns {PrintCase[]} */
function depositPaperCases(views, images, base) {
  const view = views.find((v) => v.name === 'kaution')
  if (!view) throw new Error('Ansicht „kaution“ fehlt in print-width-views.mjs')
  const margins = { top: 45, right: 20, bottom: 30, left: 25 }
  /** @type {string[]} */
  const added = []
  return [{
    name: 'kaution-briefpapier', label: 'Kaution, Brief mit Logo und Briefpapier über mehrere Seiten (Ränder je Seite)', property: 'haus', paper: true, band: { top: margins.top, bottom: margins.bottom }, noLogo: true,
    before: async (api, ids) => {
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies?property=${ids.haus}`)
      const hartmann = tenancies.find((t) => t.tenantName === 'Jonas Hartmann')
      if (!hartmann) throw new Error('Mietverhältnis „Jonas Hartmann“ fehlt im Beispielbestand')
      for (let i = 0; i < 25; i += 1) {
        const month = String((i % 12) + 1).padStart(2, '0')
        const created = await api.post('/api/deposit-entries', { tenancyId: hartmann.id, date: `${2022 + Math.floor(i / 12)}-${month}-28`, kind: 'interest', amountCents: 10 + i })
        added.push(created.id)
      }
      await putDesign(base, { logo: 'new', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins }, images)
    },
    after: async () => {
      await putDesign(base, { logo: 'remove', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins })
      for (const id of added.splice(0)) {
        const res = await fetch(`${base}/api/deposit-entries/${id}`, { method: 'DELETE' })
        if (!res.ok) throw new Error(`Kautionsbuchung löschen: HTTP ${res.status} ${await res.text()}`)
      }
    },
    open: async (page, ids) => {
      await view.open(page, ids)
      await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
    },
  }]
}

// Die Zahlungserinnerung des Mietkontos mit Logo und Briefpapier (#696; bei 45 mm Rand oben druckt das Logo nicht, `noLogo`): derselbe Weg wie die Ansicht
// `mietkonto-erinnerung`, deren freier Zusatz den Brief über mehr als eine Seite laufen lässt; auf jeder Seite steht
// aller Text zwischen den Rändern des Briefpapiers (dieselben Ränder wie beim Brief der Kaution).
/** @param {any[]} views @returns {PrintCase[]} */
function rentLetterPaperCases(views, images, base) {
  const view = views.find((v) => v.name === 'mietkonto-erinnerung')
  if (!view) throw new Error('Ansicht „mietkonto-erinnerung“ fehlt in print-width-views.mjs')
  const statement = views.find((v) => v.name === 'mietkonto-auszug-laufend')
  if (!statement) throw new Error('Ansicht „mietkonto-auszug-laufend“ fehlt in print-width-views.mjs')
  const standing = views.find((v) => v.name === 'stand-mieter')
  if (!standing) throw new Error('Ansicht „stand-mieter“ fehlt in print-width-views.mjs')
  const margins = { top: 45, right: 20, bottom: 30, left: 25 }
  return [{
    // Der Stand des Mietverhältnisses (#1140) mit Briefpapier: Kopf wie die Abrechnung ohne Anschreiben, jede Seite in den Rändern
    name: 'stand-mieter-briefpapier', label: 'Mietkonto, Stand des Mietverhältnisses mit Logo und Briefpapier über mehrere Seiten (Ränder je Seite)', property: 'haus', paper: true, band: { top: margins.top, bottom: margins.bottom }, noLogo: true,
    before: async () => {
      await putDesign(base, { logo: 'new', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins }, images)
    },
    after: async () => {
      await putDesign(base, { logo: 'remove', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins })
    },
    open: async (page, ids) => {
      await standing.open(page, ids)
      await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
    },
  }, {
    name: 'mietkonto-erinnerung-briefpapier', label: 'Mietkonto, Zahlungserinnerung mit Logo und Briefpapier über mehrere Seiten (Ränder je Seite)', property: 'haus', paper: true, band: { top: margins.top, bottom: margins.bottom }, noLogo: true,
    before: async () => {
      await putDesign(base, { logo: 'new', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins }, images)
    },
    after: async () => {
      await putDesign(base, { logo: 'remove', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins })
    },
    open: async (page, ids) => {
      await view.open(page, ids)
      await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
    },
  }, {
    // Der volle Auszug des laufenden Jahres mit Briefpapier: weniger Platz je Seite, der Schluss bleibt trotzdem zusammen.
    name: 'mietkonto-auszug-briefpapier', label: 'Mietkonto, voller Auszug des laufenden Jahres mit Logo und Briefpapier (Schluss zusammen, Ränder je Seite)', property: 'haus', paper: true,
    band: { top: margins.top, bottom: margins.bottom }, single: true, together: statement.together, noLogo: true,
    before: async () => {
      await putDesign(base, { logo: 'new', paper: 'new', paperNextFile: 'keep', paperNext: 'same', margins }, images)
    },
    after: async () => {
      await putDesign(base, { logo: 'remove', paper: 'remove', paperNextFile: 'keep', paperNext: 'none', margins })
    },
    open: async (page, ids) => {
      await statement.open(page, ids)
      await page.waitForFunction(() => [.../** @type {any} */ (globalThis).document.images].every((img) => img.complete))
    },
  }]
}

/** @param {PrintCase} c @param {string} engine */
const tagOf = (c, engine) => (engines.length > 1 ? `${c.label} [${engine}]` : c.label)

async function main() {
  fs.mkdirSync(out, { recursive: true })
  stock = await import('./demo-stock.mjs')
  const viewsModule = await import('./print-width-views.mjs')
  const views = /** @type {any[]} */ (viewsModule.PRINT_VIEWS)
  const overflowingElements = viewsModule.overflowingElements
  LONG_WORD = viewsModule.LONG_WORD
  const pw = await stock.loadPlaywright()
  for (const e of engines) if (!['chromium', 'firefox', 'webkit'].includes(e)) throw new Error(`Unbekannte Engine: ${e}`)
  /** @type {Record<string, any>} */
  const browsers = {}
  /** @type {Awaited<ReturnType<typeof stock.startDemo>> | null} */
  let demo = null
  /** @type {string[]} */
  const findings = []
  /** @type {string[]} */
  const measured = []
  // Ab hier räumt `finally` auf, auch wenn eine Engine nicht startet (sonst blieben die übrigen offen, und der Lauf endete nie)
  try {
    for (const e of engines) browsers[e] = await pw[e].launch()
    demo = await stock.startDemo({ pdf: (html) => stock.textPdf(html), prefix: 'mietfuchs-druckbreite-' })
    await addStock(demo.api, demo.ids)
    await addServiceCo2(demo.api, demo.ids)
    await addProvisional(demo.api, demo.ids)
    for (const v of views) await v.setup?.(demo.api, demo.ids, stock)
    const images = await designImages(browsers.chromium ?? Object.values(browsers)[0])
    /** @type {PrintCase[]} */
    const cases = [
      ...settlementCases(images, demo.base),
      ...views.map((v) => ({ name: v.name, label: v.label, property: v.property ?? 'haus', open: v.open, together: v.together, landscape: v.landscape })),
      ...rentIncreasePaperCases(views, images, demo.base),
      ...depositPaperCases(views, images, demo.base),
      ...rentLetterPaperCases(views, images, demo.base),
    ].filter((c) => !only || only.includes(c.name))
    if (cases.length === 0) throw new Error('Kein Fall gewählt')

    for (const c of cases) {
      await c.before?.(demo.api, demo.ids)
      try {
        for (const engine of engines) {
          const { context, page, pageErrors } = await openPage(browsers[engine], demo, c, c.open)
          try {
            const tag = tagOf(c, engine)
            // Erst messen, dann die PDF: page.pdf() löst `afterprint` aus, und Blätter wie Ableseformular und
            // Monatsinformation räumen dann ihre Druckklasse ab (die Messung danach sähe die ganze Oberfläche)
            const { viewport, limit } = await printArea(page, c)
            await page.emulateMedia({ media: 'print' })
            await page.setViewportSize({ width: Math.floor(viewport), height: 900 })
            await page.waitForTimeout(300)
            const width = await page.evaluate(overflowingElements, limit)
            // Notbremse (client/src/printFit.ts) wie beim Druck: `beforeprint` aus dem Zustand am Bildschirm (Medium screen,
            // 1440 px), denn sie stellt das Drucklayout selbst nach; unter nachgestelltem Druck prüfte das nichts (Durchsicht).
            // Im Normalfall markiert sie nichts, im Fall `notbremse` die Tabelle. In jeder Engine, nicht nur in der mit PDF.
            await page.emulateMedia({ media: null })
            await page.setViewportSize({ width: 1440, height: 900 })
            await page.waitForTimeout(300)
            const fitted = await page.evaluate(() => {
              const win = /** @type {any} */ (globalThis)
              delete win.document.documentElement.dataset.printFit
              win.dispatchEvent(new win.Event('beforeprint'))
              return {
                ran: win.document.documentElement.dataset.printFit,
                marks: [...win.document.querySelectorAll('.print-fit')].map((el) => `<${el.tagName.toLowerCase()}> „${(el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}“`),
              }
            })
            if (fitted.ran === undefined) findings.push(`${tag}: die Notbremse lief bei beforeprint nicht`)
            else if (fitted.ran === 'skipped') findings.push(`${tag}: die Notbremse kennt eine Media-Query nicht und setzte aus (Konsole der Seite)`)
            else if (fitted.ran === 'error') findings.push(`${tag}: die Notbremse scheiterte (Konsole der Seite)`)
            if (c.brake) {
              if (width.found.length === 0) findings.push(`${tag}: die fremde Zeile ragt nicht hinaus, der Fall prüft die Notbremse nicht`)
              if (fitted.marks.length === 0) findings.push(`${tag}: die Notbremse markierte nichts`)
              await page.emulateMedia({ media: 'print' })
              await page.setViewportSize({ width: Math.floor(viewport), height: 900 })
              await page.waitForTimeout(300)
              const after = await page.evaluate(overflowingElements, limit)
              if (after.found.length > 0) findings.push(`${tag}: nach der Notbremse ragen noch ${after.found.length} Elemente hinaus, darunter <${after.found[0].tag}> „${after.found[0].text}“ (bis ${after.found[0].right} px)`)
              width.found = []
              width.documentWidth = 0
              await page.emulateMedia({ media: null })
              await page.setViewportSize({ width: 1440, height: 900 })
              await page.waitForTimeout(300)
            } else if (fitted.marks.length > 0) {
              findings.push(`${tag}: die Notbremse griff im Normalfall (${fitted.marks.join('; ')})`)
            }
            /** @type {string | null} */
            let file = null
            if (engine === 'chromium') {
              // Spuren des Laufs eben entfernen: Die PDF muss selbst `beforeprint` auslösen, sonst bewiese sie nichts
              await page.evaluate(() => {
                const document = /** @type {any} */ (globalThis).document
                delete document.documentElement.dataset.printFit
                for (const el of document.querySelectorAll('.print-fit')) el.classList.remove('print-fit')
              })
              file = path.join(out, `${c.name}.pdf`)
              await page.pdf({ path: file, preferCSSPageSize: true })
              const pdfFit = await page.evaluate(() => {
                const document = /** @type {any} */ (globalThis).document
                return { ran: document.documentElement.dataset.printFit, marks: document.querySelectorAll('.print-fit').length }
              })
              if (pdfFit.ran === undefined) findings.push(`${tag}: page.pdf() löste die Notbremse nicht aus`)
              if (!c.brake && pdfFit.marks > 0) findings.push(`${tag}: die Notbremse griff beim Druck (${pdfFit.marks} Elemente)`)
              if (c.brake && pdfFit.marks === 0) findings.push(`${tag}: die Notbremse markierte beim Druck nichts`)
            }
            if (width.found.length > 0 || width.documentWidth > viewport + 1) {
              // Eine zu breite Tabelle schiebt jede ihrer Zellen mit hinaus; je Fall eine Zeile und die ersten verschiedenen Elemente
              const seen = new Set()
              const distinct = width.found.filter((f) => { const k = `${f.tag}.${f.cls}`; if (seen.has(k)) return false; seen.add(k); return true })
              const sample = distinct.slice(0, 8).map((f) => `<${f.tag}${f.cls ? ` class="${f.cls}"` : ''}> „${f.text}“ (bis ${f.right} px)`)
              findings.push(`${tag}: im Druck ${width.documentWidth} px breit (Fenster ${Math.floor(viewport)} px), erlaubt bis ${Math.floor(limit)} px; ${width.found.length} Elemente ragen hinaus, darunter ${sample.join('; ') || 'keines einzeln erkennbar'}`)
            }
            for (const e of pageErrors) findings.push(`${tag}: Fehler in der Seite: ${e}`)
            let summary = `${width.found.length} Elemente zu breit`
            if (file) {
              const pages = await readPages(file)
              if (c.brake) {
                const all = pages.map((p) => p.text).join(' ')
                const missing = BRAKE_TOKENS.filter((t) => !all.includes(t))
                if (missing.length > 0) findings.push(`${tag}: im Druck fehlen ${missing.length} Wörter der fremden Zeile (${missing.slice(0, 5).join(', ')} …), die Notbremse schnitt ab`)
              }
              let letters = 0
              pages.forEach((p, i) => {
                const [pw, ph] = c.landscape ? [297, 210] : [210, 297]
                if (Math.abs(p.w - pw) > 1 || Math.abs(p.h - ph) > 1) findings.push(`${tag}: Seite ${i + 1} ist ${p.w.toFixed(1)} × ${p.h.toFixed(1)} mm, nicht A4${c.landscape ? ' quer' : ''}`)
                if (!c.letters || !p.text.includes(`Betriebskostenabrechnung ${stock.YEAR}, `)) return
                const subject = p.items.find((it) => it.s.startsWith(`Betriebskostenabrechnung ${stock.YEAR}, `))
                if (!subject) {
                  findings.push(`${tag}: Seite ${i + 1} nennt die Abrechnung, aber kein Textstück beginnt mit dem Betreff; Lage nicht prüfbar`)
                  return
                }
                letters += 1
                if (subject.y < SUBJECT_MM[0] || subject.y > SUBJECT_MM[1]) findings.push(`${tag}: Seite ${i + 1} (Anschreiben): Betreff bei ${subject.y.toFixed(1)} mm statt bei 98,46 mm, der Druck ist verkleinert oder verschoben`)
                const breaks = mailBreaks(p.items)
                if (breaks === null) findings.push(`${tag}: Seite ${i + 1} (Anschreiben): die lange E-Mail steht nicht im Informationsblock; ihr Umbruch ist nicht prüfbar`)
                if (measure && breaks !== null) measured.push(`${tag}: Seite ${i + 1}: E-Mail in Zeilen ${mailLines(p.items).map((l) => `„${l}“`).join(', ')}`)
                if (breaks !== null && breaks.length > 0) findings.push(`${tag}: Seite ${i + 1} (Anschreiben): die E-Mail bricht mitten im Wort um (${breaks.join(', ')}), nicht nur nach „@“, vor einem Punkt oder nach einem Bindestrich`)
                if (!c.footer) return
                const footer = p.items.filter((it) => it.s.includes('Ahornstraße 3')).sort((a, b) => b.y - a.y)[0]
                if (!footer) findings.push(`${tag}: Seite ${i + 1} (Anschreiben) ohne Fußzeile`)
                else if (footer.y < FOOTER_MIN_MM) findings.push(`${tag}: Seite ${i + 1} (Anschreiben): Fußzeile bei ${footer.y.toFixed(1)} mm statt unten (ab ${FOOTER_MIN_MM} mm), der Druck ist verkleinert`)
              })
              if (c.letters && letters === 0) findings.push(`${tag}: kein Anschreiben im Druck, die Prüfung von Betreff und Fußzeile lief ins Leere`)
              if (c.together) {
                const where = c.together.map((t) => pages.findIndex((p) => p.text.includes(t)))
                const missing = c.together.filter((_, i) => (where[i] ?? -1) < 0)
                if (missing.length > 0) findings.push(`${tag}: im Druck fehlt „${missing.join('“, „')}“; ob der Schluss zusammensteht, ist nicht prüfbar`)
                else if (new Set(where).size > 1) findings.push(`${tag}: ${c.together.map((t, i) => `„${t}“ auf Seite ${(where[i] ?? 0) + 1}`).join(', ')}; sie gehören auf dieselbe Seite`)
              }
              if (c.paper) {
                // Briefpapier ist jedes Bild über die ganze Blattbreite; es liegt auf jeder Seite genau auf dem Blatt
                let sheets = 0
                let logos = 0
                pages.forEach((p, i) => {
                  for (const img of p.images) {
                    if (measure) measured.push(`${tag}: Seite ${i + 1}: Bild bei ${img.top.toFixed(1)} bis ${img.bottom.toFixed(1)} mm, ${(img.right - img.left).toFixed(1)} mm breit`)
                    if (img.right - img.left >= 200) {
                      sheets += 1
                      if (Math.abs(img.top) > IMAGE_SLACK_MM || Math.abs(img.bottom - 297) > IMAGE_SLACK_MM) findings.push(`${tag}: Seite ${i + 1}: Briefpapier bei ${img.top.toFixed(1)} bis ${img.bottom.toFixed(1)} mm statt 0 bis 297 mm`)
                    } else if (c.noLogo) {
                      findings.push(`${tag}: Seite ${i + 1}: ein Bild bei ${img.top.toFixed(1)} bis ${img.bottom.toFixed(1)} mm (${(img.right - img.left).toFixed(1)} mm breit), obwohl das Logo neben dem Briefpapier keinen Platz hat und nicht drucken soll`)
                    } else if (c.logoTop !== undefined && img.left > 100 && img.top < 100) {
                      logos += 1
                      if (img.top < c.logoTop - IMAGE_SLACK_MM || img.bottom > INFO_BLOCK_MM) findings.push(`${tag}: Seite ${i + 1}: Logo bei ${img.top.toFixed(1)} bis ${img.bottom.toFixed(1)} mm, nicht im freien Bereich zwischen dem Rand oben (${c.logoTop} mm) und dem Informationsblock (${INFO_BLOCK_MM} mm)`)
                    }
                  }
                })
                if (measure) pages.forEach((p, i) => { const ys = p.items.map((it) => it.y); if (ys.length > 0) measured.push(`${tag}: Seite ${i + 1}: Text ab ${Math.min(...ys).toFixed(1)} mm`) })
                if (sheets === 0) findings.push(`${tag}: kein Briefpapier im Druck, die Prüfung seiner Lage lief ins Leere`)
                if (c.logoTop !== undefined && logos === 0) findings.push(`${tag}: kein Logo im Druck, die Prüfung seiner Lage lief ins Leere`)
              }
              const band = c.band
              if (band) {
                if (pages.length < 2 && !c.single) findings.push(`${tag}: nur ${pages.length} Seite, die Prüfung der Ränder je Seite lief ins Leere`)
                pages.forEach((p, i) => {
                  const ys = p.items.map((it) => it.y)
                  if (ys.length === 0) return findings.push(`${tag}: Seite ${i + 1} ohne Text`)
                  const [first, last] = [Math.min(...ys), Math.max(...ys)]
                  if (first < band.top) findings.push(`${tag}: Seite ${i + 1}: Text ab ${first.toFixed(1)} mm, über dem oberen Rand des Briefpapiers (${band.top} mm)`)
                  if (last > 297 - band.bottom) findings.push(`${tag}: Seite ${i + 1}: Text bis ${last.toFixed(1)} mm, im Fuß des Briefpapiers (ab ${297 - band.bottom} mm)`)
                })
              }
              summary = `${pages.length} Seiten${c.letters ? `, ${letters} Anschreiben` : ''}, ${summary}`
            }
            console.log(`${tag}: ${summary}`)
          } finally {
            await context.close()
          }
          if (demo.problem()) throw new Error(/** @type {string} */ (demo.problem()))
        }
      } finally {
        await c.after?.(demo.api, demo.ids)
      }
    }
  } finally {
    for (const b of Object.values(browsers)) await b.close()
    await demo?.stop()
  }
  const report = (findings.length === 0 ? '# Druckbreite\n\nKeine Befunde.\n' : `# Druckbreite\n\n${findings.map((f) => `- ${f}`).join('\n')}\n`)
    + (measured.length > 0 ? `\n## Gemessen\n\n${measured.map((m) => `- ${m}`).join('\n')}\n` : '')
  if (measured.length > 0) for (const m of measured) console.log(`gemessen: ${m}`)
  fs.writeFileSync(path.join(out, 'bericht.md'), report)
  if (findings.length > 0) {
    console.log(`\n${findings.length} Befunde:`)
    for (const f of findings) console.log(`- ${f}`)
    console.log(`Bericht und PDFs: ${out}`)
    return 1
  }
  console.log(`Keine Befunde. PDFs: ${out}`)
  return 0
}

main().then((code) => { process.exitCode = code }, (err) => {
  console.error(err)
  process.exitCode = 2
})
