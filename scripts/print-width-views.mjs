// Die übrigen Druckansichten für die Prüfung der Druckbreite (#647): Ableseformular, Kaution, Mieterhöhung, monatliche
// Verbrauchsinformation, CO₂-Blatt, E-Rechnung, getrennte Heizkostenabrechnung, Ableseergebnis, Steuer, die Übersicht
// „Ergebnis je Mieter“ (dieses Objekt und alle Objekte), der Überschuss je Jahr (#1100), Leerstand und Mietausfall (#1108), die Zahlungserinnerung (#763), das Schreiben zu Forderungen (#1071), die Liste der Meldungen und Schäden (#1125) und die Listen aus der Werkzeugzeile (#1140). Die Seite
// Abrechnung prüft print-width-check.mjs selbst; hier stehen nur die Wege zu den anderen Blättern.
//
// Je Ansicht:
//   - `setup(api, ids, stock)` legt über die API an, was die Ansicht über den Beispielbestand (demo-stock.mjs) hinaus
//     braucht. Alle laufen einmal vor der ersten Ansicht, in der Reihenfolge der Liste. Was die Abrechnung von Lindenweg
//     und Eigentumswohnung ändern könnte (Heizanlage, Heizperiode, Belege), kommt in zwei eigene Objekte, „Ulmenweg 7“
//     (eigene Heizkostenabrechnung mit fernablesbaren Wärmezählern) und „Erlenstraße 9“ (getrennte Heizkostenabrechnung,
//     Weg d). Ihre Kennungen trägt `setup` in `ids` ein (`ids.ulmenweg`, `ids.erlenstrasse`), `open` liest sie dort.
//     Am Lindenweg kommen nur Kautionsbuchungen des ausgezogenen Mieters dazu. Alle Daten sind erfunden.
//   - `open(page, ids)` bedient die Oberfläche wie ein Mensch (Objekt im Umschalter der Seitenleiste, Seite in der
//     Navigation, Knöpfe nach ihrem Text, Rückfragen bejahen), bis `window.print()` gerufen wurde (`window.__printed`).
//     Die Seite steht dann so, wie der Browser sie druckt. `window.print` muss der Aufrufer vorher ersetzen (siehe
//     `stubPrint`); nach einem Seitenaufruf (E-Rechnung) setzt `open` den Zähler selbst neu, falls er fehlt.
//
// Allein aufgerufen startet das Skript den Beispielbestand, öffnet jede Ansicht in einem frischen Chromium und meldet
// Breite im Druck, hinausragende Elemente und die Seitenzahl ihrer PDF:
//
//   node scripts/print-width-views.mjs [--out <ordner>] [--only name,name]
//
// Exit 0, wenn jede Ansicht sich öffnen ließ (auch mit zu breitem Inhalt), 1 wenn nicht, 2 wenn der Lauf scheitert.
// Voraussetzungen: `npm install`, `npm run build`, `npx playwright install chromium`.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** @typedef {import('playwright').Page} Page */
/** @typedef {ReturnType<typeof import('./demo-stock.mjs').client>} Api */
/** @typedef {Record<string, string>} Ids */
/** @typedef {typeof import('./demo-stock.mjs')} Stock */
// `together`: Textstücke, die in der PDF auf derselben Seite stehen müssen (print-width-check.mjs).
/** @typedef {{ name: string, label: string, together?: string[], setup?: (api: Api, ids: Ids, stock: Stock) => Promise<void>, open: (page: Page, ids: Ids) => Promise<void>, landscape?: boolean }} PrintView */

// Ein Wort ohne Trennstelle, wie es als Beschreibung oder Firmenname vorkommt (auch in print-width-check.mjs)
export const LONG_WORD = 'Wartungsvertragsverlängerungsvereinbarungsnachtragsrechnungsposition'

// Wie lange auf ein Element gewartet wird, bevor die Ansicht als nicht erreichbar gilt
const WAIT_MS = 20000

// ---------- Bedienung ----------

/** Ersetzt `window.print` durch einen Zähler; für `page.addInitScript` und für `page.evaluate`. */
export function stubPrint() {
  const win = /** @type {any} */ (globalThis)
  if (typeof win.__printed === 'number') return
  win.__printed = 0
  win.print = () => { win.__printed += 1 }
}

/**
 * Wartet, bis der Locator sichtbar ist, sonst ein Fehler mit Ansage.
 * @param {import('playwright').Locator} locator
 * @param {string} what
 */
async function shown(locator, what, timeout = WAIT_MS) {
  try {
    await locator.first().waitFor({ state: 'visible', timeout })
  } catch {
    throw new Error(`Nicht erschienen: ${what}`)
  }
  return locator.first()
}

// Offene Anfragen je Seite; `waitForLoadState('networkidle')` gilt nach dem Seitenaufruf für immer als erreicht
const openRequests = new WeakMap()
/** @param {Page} page @returns {Set<unknown>} */
function requestsOf(page) {
  let open = openRequests.get(page)
  if (!open) {
    const fresh = open = new Set()
    page.on('request', (r) => fresh.add(r))
    page.on('requestfinished', (r) => fresh.delete(r))
    page.on('requestfailed', (r) => fresh.delete(r))
    openRequests.set(page, open)
  }
  return open
}

/**
 * Wartet, bis nichts mehr lädt und alle Bedienelemente 200 ms am selben Ort stehen, und gibt den Locator zurück. Rückt die Seite
 * zwischen Drücken und Loslassen, trifft das Loslassen etwas anderes, und der Klick geht ins Leere; Firefox und WebKit brauchen
 * dazwischen 20 bis 80 ms. Nach 5 s geht es trotzdem weiter: Was fehlt, sagt der nächste Schritt.
 * @template {import('playwright').Locator} L
 * @param {L} locator
 */
async function settled(locator) {
  const page = locator.page()
  const open = requestsOf(page)
  const end = Date.now() + 5000
  /** @type {string | null} */
  let last = null
  let since = Date.now()
  while (Date.now() < end) {
    const now = await page.evaluate(() => {
      const { document } = /** @type {any} */ (globalThis)
      if (document.querySelector('[data-load-state="loading"], [data-load-state="refreshing"]')) return null
      return [...document.querySelectorAll('button, input, select, summary')].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}` }).join(' ')
    })
    if (open.size > 0 || now === null || now !== last) { last = now; since = Date.now() }
    else if (Date.now() - since >= 200) break
    await page.waitForTimeout(50)
  }
  return locator
}

/**
 * Wartet, bis der Locator im Dokument steht (auch am Bildschirm ausgeblendet, etwa ein Blatt nur für den Druck).
 * @param {import('playwright').Locator} locator
 * @param {string} what
 */
async function attached(locator, what, timeout = 5000) {
  try {
    await locator.first().waitFor({ state: 'attached', timeout })
  } catch {
    throw new Error(`Nicht im Dokument: ${what}`)
  }
}

/**
 * Beantwortet eine offene Rückfrage mit dem Knopf, der weitermacht (wie safari-print-check.mjs).
 * @param {Page} page
 */
async function answerQuestion(page) {
  return page.evaluate(() => {
    const win = /** @type {any} */ (globalThis)
    const ask = win.document.querySelector('dialog[open][role="alertdialog"]')
    if (!ask) return null
    const text = (el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    const buttons = [...ask.querySelectorAll('button')]
    const yes = buttons.find((b) => /drucken|verwerfen|öffnen/i.test(text(b)) && !/nicht|abbrechen/i.test(text(b))) ?? buttons[buttons.length - 1]
    yes?.click()
    return yes ? text(yes) : null
  })
}

/**
 * Wartet auf `window.print()`, bejaht unterwegs Rückfragen.
 * @param {Page} page
 * @param {string} what
 */
async function untilPrinted(page, what) {
  const end = Date.now() + WAIT_MS
  for (;;) {
    const printed = await page.evaluate(() => /** @type {any} */ (globalThis).__printed)
    if (typeof printed !== 'number') throw new Error('window.print ist nicht ersetzt (window.__printed fehlt); vorher stubPrint() als Init-Skript setzen')
    if (printed > 0) break
    if (Date.now() > end) throw new Error(`window.print() kam nicht: ${what}`)
    await answerQuestion(page)
    await page.waitForTimeout(150)
  }
  // Was nach dem Druckaufruf noch nachlädt (Bilder, Schriften)
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(300)
}

/**
 * Wählt das Objekt im Umschalter der Seitenleiste, wenn es nicht schon gewählt ist.
 * @param {Page} page
 * @param {string | undefined} id
 * @param {string} name
 */
async function chooseProperty(page, id, name) {
  if (!id) throw new Error(`Objekt „${name}“ fehlt in ids; lief setup dieser Ansicht?`)
  requestsOf(page)
  const select = await shown(page.locator('nav.sidebar select[aria-label="Objekt wählen"], select[aria-label="Objekt wählen"]'), 'Umschalter „Objekt“ in der Seitenleiste')
  if ((await select.inputValue()) === id) return
  await select.selectOption(id)
  await answerQuestion(page)
  await page.waitForLoadState('networkidle')
  const now = await select.inputValue()
  if (now !== id) throw new Error(`Objekt „${name}“ ließ sich nicht wählen (gewählt: ${now})`)
}

/**
 * Öffnet eine Seite über die Navigation der Seitenleiste.
 * @param {Page} page
 * @param {string} label
 */
async function navigate(page, label) {
  const button = await shown(page.locator('nav.sidebar button', { hasText: label }), `„${label}“ in der Seitenleiste`)
  await (await settled(button)).click()
  await answerQuestion(page)
  await page.waitForLoadState('networkidle')
}

// Ein Reiter einer Seite (#991): Die Stammdaten merken den Reiter je Sitzung, deshalb wählt jeder Fall seinen.
async function openTab(page, label) {
  const tab = await shown(page.getByRole('tab', { name: new RegExp(`^${label}`) }), `Reiter „${label}“`)
  await (await settled(tab)).click()
}

/**
 * Ein Knopf nach seinem Text, innerhalb von `scope`.
 * @param {Page | import('playwright').Locator} scope
 * @param {string | RegExp} name
 * @param {string} what
 */
async function clickButton(scope, name, what) {
  const button = await shown(scope.locator('button:not([disabled])', { hasText: name }), what)
  await (await settled(button)).click()
}

// Eine seltene Aktion einer Zeile steht im Menü „Mehr“ (#765, Punkt 6); das Menü hängt als Popover an `body`.
async function menuAction(page, row, name, what) {
  await clickButton(row, /^Mehr/, `Menü „Mehr“ für ${what}`)
  const item = await shown(page.locator('[role="menu"] [role="menuitem"]', { hasText: name }), what)
  await (await settled(item)).click()
}

/**
 * Ein offenes Seitenfenster mit seiner Überschrift.
 * @param {Page} page
 * @param {string} title
 */
async function drawer(page, title) {
  return shown(page.locator('dialog[open]').filter({ has: page.locator('h2', { hasText: title }) }), `Fenster „${title}“`)
}

// Ein Bericht in der Seite „Berichte“ (#1128, vorher ein Fenster): der Abschnitt mit seiner Überschrift.
async function report(page, title) {
  return shown(page.getByRole('region', { name: title, exact: true }), `Bericht „${title}“`)
}

// ---------- Bestand ----------

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const monthEnd = (year, month) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)

/**
 * Ein Objekt mit Wohnungen und laufenden Mietverhältnissen.
 * @param {Api} api
 * @param {{ name: string, address: string, flats: { name: string, areaM2: number, floor: string, tenant: string, start: string, prepay: number, rent: number }[] }} spec
 */
async function createHouse(api, spec) {
  const property = await api.post('/api/properties', { name: spec.name, kind: 'mfh', address: spec.address })
  const q = `?property=${property.id}`
  const flats = []
  for (const f of spec.flats) {
    const unit = await api.post(`/api/units${q}`, { name: f.name, areaM2: f.areaM2, rooms: 3, floor: f.floor, participates: true })
    const month = f.start.slice(0, 7)
    const tenancy = await api.post(`/api/tenancies${q}`, {
      unitId: unit.id, tenantName: f.tenant, start: f.start, end: null, personHistory: [{ from: f.start, persons: 2 }],
      prepayments: [{ from: month, monthlyCents: f.prepay }], prepaymentOverrides: {}, baseRents: [{ from: month, monthlyCents: f.rent }],
    })
    flats.push({ unit, tenancy })
  }
  return { id: /** @type {string} */ (property.id), q, flats }
}

// „Ulmenweg 7“: Gasheizung mit eigener Heizkostenabrechnung (Wärmezähler je Wohnung, fernablesbar, Stände an jedem
// Monatsende), dazu eine Gasrechnung als Lieferung für das CO₂-Blatt. Einmal angelegt, auch wenn mehrere Ansichten es
// brauchen.
/** @param {Api} api @param {Ids} ids @param {Stock} stock */
async function ensureUlmenweg(api, ids, stock) {
  if (ids.ulmenweg) return
  const { YEAR, PREV } = stock
  const house = await createHouse(api, {
    name: 'Ulmenweg 7', address: 'Ulmenweg 7, 12345 Musterstadt', flats: [
      { name: 'EG', areaM2: 74, floor: 'EG', tenant: 'Paul Richter', start: '2020-03-01', prepay: 21000, rent: 61000 },
      { name: 'OG', areaM2: 68, floor: '1. OG', tenant: 'Merve Aksoy', start: '2021-06-01', prepay: 19000, rent: 57000 },
    ],
  })
  const { plant } = await api.post(`/api/heating-plants${house.q}`, { energy: 'gas', method: 'manual' })
  const self = await api.put(`/api/heating-plants/${plant.id}/self`, {
    period: `${YEAR}-01`, heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'none', capture: 'heatMeter', dhwHeatMeter: false, totalHeatMeter: false,
  })
  /** @type {any[]} */
  const created = self.created ?? []
  const heatMeters = created.filter((m) => m.unitId && m.type === 'waerme')
  if (heatMeters.length !== house.flats.length) throw new Error(`Ulmenweg 7: ${heatMeters.length} Wärmezähler angelegt, erwartet ${house.flats.length}: ${JSON.stringify(created).slice(0, 300)}`)
  // Verbrauch je Monat in kWh, Winter mehr als Sommer
  const profile = [1900, 1650, 1300, 800, 420, 160, 110, 110, 300, 820, 1350, 1800]
  for (const [i, meter] of heatMeters.entries()) {
    await api.put(`/api/meters/${meter.id}${house.q}`, { ...meter, meterNumber: `WMZ-7${i + 1}0`, remoteReadable: true, installedOn: '2022-09-01' })
    const scale = meter.unit === 'MWh' ? 1000 : 1
    const factor = i === 0 ? 1 : 0.85
    let value = 21000 + i * 6000
    await api.post(`/api/readings${house.q}`, { meterId: meter.id, date: `${PREV}-12-31`, value: value / scale })
    for (const m of range(1, 12)) {
      value += Math.round(profile[m - 1] * factor)
      await api.post(`/api/readings${house.q}`, { meterId: meter.id, date: monthEnd(YEAR, m), value: value / scale })
    }
  }
  // Bei eigener Abrechnung steht der Betrag in der Position, die Rechnung (Lieferung) trägt Energie und CO₂
  const delivery = await api.post(`/api/heating-plants/${plant.id}/deliveries`, {
    label: `Erdgas ${YEAR} ${LONG_WORD}`, invoiceFrom: `${YEAR}-01-01`, invoiceTo: `${YEAR}-12-31`, invoiceDate: `${YEAR + 1}-01-20`,
    energyKwh: 24000, gasBasis: 'hs', emissionsKg: 4353, co2CostCents: 28480,
  })
  const item = (body) => api.post(`/api/costItems${house.q}`, { year: YEAR, category: 'Heizung und Warmwasser', key: 'heatingSystem', heatingPlantId: plant.id, heatingTarget: 'heating', ...body })
  await item({ description: `Erdgas ${YEAR}`, vendor: 'Energieversorgung Musterstadt', amountCents: 286400, heatingPart: 'fuel', fuelDeliveryId: delivery.id ?? delivery.delivery?.id })
  await item({ description: 'Wartung Gasbrennwertkessel', vendor: 'Heizungsbau Beispiel GmbH', amountCents: 31900, heatingPart: 'operating' })
  ids.ulmenweg = house.id
  ids.ulmenwegPlant = plant.id
}

// Eine erfundene XRechnung (UBL), wie sie ein Handwerksbetrieb als XML-Datei schickt.
/** @param {number} year */
function xrechnung(year) {
  const line = (id, name, net) => `<cac:InvoiceLine><cbc:ID>${id}</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">${net}</cbc:LineExtensionAmount><cac:Item><cbc:Name>${name}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">${net}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
<cbc:ID>R-${year}-0815</cbc:ID>
<cbc:IssueDate>${year}-10-02</cbc:IssueDate>
<cbc:DueDate>${year}-10-16</cbc:DueDate>
<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
<cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cbc:StreetName>Werkstraße 7</cbc:StreetName><cbc:CityName>Musterstadt</cbc:CityName><cbc:PostalZone>12345</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Heizungsbau Beispiel GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<cac:AccountingCustomerParty><cac:Party><cac:PostalAddress><cbc:StreetName>Lindenweg 12</cbc:StreetName><cbc:CityName>Musterstadt</cbc:CityName><cbc:PostalZone>12345</cbc:PostalZone><cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyLegalEntity><cbc:RegistrationName>Klaus Wegener</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
<cac:Delivery><cbc:ActualDeliveryDate>${year}-09-26</cbc:ActualDeliveryDate></cac:Delivery>
<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">60.61</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">319.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">60.61</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>19.00</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">319.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">319.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">379.61</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">379.61</cbc:PayableAmount></cac:LegalMonetaryTotal>
${line('1', 'Jährliche Wartung Gasbrennwertkessel einschließlich Abgasmessung', '245.00')}
${line('2', `Dichtungssatz und Zündelektrode ${LONG_WORD}`, '74.00')}
</Invoice>
`
}

/** @type {PrintView[]} */
export const PRINT_VIEWS = [
  {
    name: 'ableseformular',
    label: 'Ableseformular (Seite Zähler)',
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Zähler')
      await clickButton(page, 'Ableseformular drucken', 'Knopf „Ableseformular drucken“')
      const sheet = await drawer(page, 'Ableseformular drucken')
      await clickButton(sheet, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Ableseformular')
      await attached(page.locator('.reading-sheet-print'), 'Ableseformular im Dokument')
    },
  },
  {
    name: 'kaution',
    label: 'Kaution, Aufstellung zum Auszug (Stammdaten)',
    // Der ausgezogene Mieter des Lindenwegs: erhalten, verzinst, mit einem Schaden verrechnet, zum Teil ausgezahlt, der
    // Rest zum Teil einbehalten. Gedruckt wird ein Brief (DepositLetter.tsx) mit der Aufstellung als Tabelle. Aus den
    // Notizen steht dort nur die einer Verrechnung (depositSettlement.ts), deshalb steht das lange Wort dort, doppelt:
    // einmal passt es in die drei Spalten und prüfte nichts (Gegenprobe ohne softBreak); der Zweck „Schaden“
    // berührt weder Mietkonto noch Steuer. Dazu das lange Wort im Grund des Einbehalts (Fließtext des Briefs).
    async setup(api, ids, stock) {
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies?property=${ids.haus}`)
      const hartmann = tenancies.find((t) => t.tenantName === 'Jonas Hartmann')
      if (!hartmann) throw new Error('Mietverhältnis „Jonas Hartmann“ fehlt im Beispielbestand')
      const entry = (body) => api.post('/api/deposit-entries', { tenancyId: hartmann.id, ...body })
      await entry({ date: '2021-08-20', kind: 'received', amountCents: 156000, note: 'Überweisung vor Einzug' })
      await entry({ date: `${stock.PREV}-12-31`, kind: 'interest', amountCents: 1870 })
      await entry({ date: `${stock.YEAR}-08-15`, kind: 'applied', purpose: 'damage', amountCents: 20000, note: `Schaden laut Wohnungsabnahme ${LONG_WORD}${LONG_WORD}` })
      await entry({ date: `${stock.YEAR}-08-15`, kind: 'refunded', amountCents: 100000, note: 'Rückzahlung nach Wohnungsabnahme' })
      await api.put(`/api/tenancies/${hartmann.id}?property=${ids.haus}`, { depositHoldCents: 20000, depositHoldNote: `Nebenkosten ${stock.YEAR} ${LONG_WORD}` })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      const former = await shown(page.locator('details', { has: page.locator('summary', { hasText: 'Frühere Mietverhältnisse' }) }), 'Abschnitt „Frühere Mietverhältnisse“')
      if (!(await former.evaluate((d) => /** @type {any} */ (d).open))) await (await settled(former.locator('summary').first())).click()
      const row = await shown(former.locator('tr', { hasText: 'Jonas Hartmann' }), 'Zeile „Jonas Hartmann“')
      await menuAction(page, row, 'Kaution führen', 'Eintrag „Kaution führen“')
      const deposit = await shown(page.locator('dialog[open].drawer'), 'Fenster „Kaution“')
      await clickButton(deposit, 'Aufstellung drucken', 'Knopf „Aufstellung drucken“')
      await untilPrinted(page, 'Kaution')
      await attached(page.locator('.deposit-print .letter'), 'Brief der Kaution im Dokument')
    },
  },
  {
    name: 'kaution-freigabe',
    label: 'Kaution, Schreiben zur Freigabe des Sparbuchs mit Einbehalt (Stammdaten)',
    // #899: ein eigenes Haus mit einem ausgezogenen Mieter, Form „verpfändetes Sparbuch“, ohne Buchung und mit Einbehalt;
    // der Fall `kaution` druckt weiter die Aufstellung einer Kaution in Geld. Das lange Wort steht im Grund des Einbehalts
    // und im Namen der Wohnung (Betreff, erster Satz).
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: 'Freigabeweg 9', address: 'Freigabeweg 9, 12345 Musterstadt',
        flats: [{ name: `EG ${LONG_WORD}`, areaM2: 60, floor: 'EG', tenant: 'Sabine Sparbuch', start: '2020-04-01', prepay: 15000, rent: 50000 }],
      })
      const [flat] = house.flats
      if (!flat) throw new Error('Mietverhältnis im Freigabeweg fehlt')
      await api.put(`/api/tenancies/${flat.tenancy.id}${house.q}`, {
        end: `${stock.PREV}-12-31`, depositCents: 150000, depositForm: 'pledged',
        depositHoldCents: 30000, depositHoldNote: `Nebenkosten ${stock.PREV} ${LONG_WORD}`,
      })
      ids.freigabe = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.freigabe, 'Freigabeweg 9')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      const former = await shown(page.locator('details', { has: page.locator('summary', { hasText: 'Frühere Mietverhältnisse' }) }), 'Abschnitt „Frühere Mietverhältnisse“')
      if (!(await former.evaluate((d) => /** @type {any} */ (d).open))) await (await settled(former.locator('summary').first())).click()
      const row = await shown(former.locator('tr', { hasText: 'Sabine Sparbuch' }), 'Zeile „Sabine Sparbuch“')
      await menuAction(page, row, 'Kaution führen', 'Eintrag „Kaution führen“')
      const deposit = await shown(page.locator('dialog[open].drawer'), 'Fenster „Kaution“')
      await clickButton(deposit, 'Schreiben zur Freigabe drucken', 'Knopf „Schreiben zur Freigabe drucken“')
      await untilPrinted(page, 'Freigabe der Kaution')
      await attached(page.locator('.deposit-print .letter'), 'Schreiben zur Freigabe im Dokument')
    },
  },
  {
    name: 'mietkonto-auszug',
    label: 'Mietkonto, Auszug eines Mietverhältnisses als Brief',
    // Der Auszug des gewählten Jahres für Anna Becker (#696): je Monat Soll, Zahlungen mit Datum und offener Betrag. Der
    // Bestand bleibt, wie er ist; die Zahlen holt das Druckfenster vom Server.
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Mietkonto')
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: 'Anna Becker' }) }), 'Karte „Anna Becker“')
      await clickButton(card, 'Auszug, Stand oder Erinnerung drucken', 'Knopf „Auszug, Stand oder Erinnerung drucken …“')
      const window = await drawer(page, 'Auszug, Stand oder Erinnerung: Anna Becker')
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Auszug des Mietkontos')
      await attached(page.locator('.rent-letter-print .letter'), 'Brief des Mietkontos im Dokument')
    },
  },
  {
    name: 'mietkonto-auszug-laufend',
    label: 'Mietkonto, voller Auszug des laufenden Jahres (Summen, Gruß und Unterschrift zusammen)',
    // Der längste Auszug (#696, Durchsicht): das laufende Jahr mit zwölf Monaten, im Beispielbestand ohne erfasste
    // Zahlung, also mit allen Summenzeilen (Soll, Miete eingegangen, Rückstand aus fälligen Monaten).
    // Summen, Gruß und Unterschrift stehen auf derselben Seite (`together`): Gruß und Unterschrift standen sonst allein
    // auf Seite 2.
    together: ['Miete eingegangen', 'Rückstand aus fälligen Monaten', 'Mit freundlichen Grüßen'],
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      const year = await shown(page.locator('nav.sidebar').getByLabel('Abrechnungsjahr'), 'Umschalter „Abrechnungsjahr“ in der Seitenleiste')
      // Das laufende Jahr (der Beispielbestand rechnet das Vorjahr ab, demo-stock.mjs).
      await year.selectOption(String(new Date().getFullYear()))
      await answerQuestion(page)
      await page.waitForLoadState('networkidle')
      await navigate(page, 'Mietkonto')
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: 'Anna Becker' }) }), 'Karte „Anna Becker“')
      await clickButton(card, 'Auszug, Stand oder Erinnerung drucken', 'Knopf „Auszug, Stand oder Erinnerung drucken …“')
      const window = await drawer(page, 'Auszug, Stand oder Erinnerung: Anna Becker')
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Auszug des Mietkontos')
      await attached(page.locator('.rent-letter-print .letter'), 'Brief des Mietkontos im Dokument')
    },
  },
  {
    name: 'mietkonto-erinnerung',
    label: 'Mietkonto, Zahlungserinnerung über mehrere Seiten',
    // Die Zahlungserinnerung für Anna Becker (#696): Im Beispielbestand sind die Mieten des laufenden Jahres nicht
    // erfasst, offen sind also dessen fällige Monate. Der freie Zusatz trägt das lange Wort (Fließtext aus einer
    // Eingabe) und so viele Absätze, dass der Brief sicher über mehr als eine Seite läuft (für die Ränder je Seite
    // mit Briefpapier, Fall `mietkonto-erinnerung-briefpapier`). Der QR-Code wird mitgedruckt, wenn er möglich ist.
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Mietkonto')
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: 'Anna Becker' }) }), 'Karte „Anna Becker“')
      await clickButton(card, 'Auszug, Stand oder Erinnerung drucken', 'Knopf „Auszug, Stand oder Erinnerung drucken …“')
      const window = await drawer(page, 'Auszug, Stand oder Erinnerung: Anna Becker')
      await window.getByLabel('Was drucken?').selectOption('reminder')
      // Erst wenn Mietkonto und Einstellungen geladen sind, ist der Schalter des QR-Codes entschieden.
      await shown(window.getByText(/Offen aus fälligen Monaten:/), 'Summe der Erinnerung im Fenster')
      const extra = [`Zusatz ${LONG_WORD}${LONG_WORD} aus dem Druckfenster.`, ...Array.from({ length: 30 }, (_, i) => `Absatz ${i + 1}: Bei Fragen zum Mietkonto melden Sie sich bitte.`)].join('\n\n')
      await window.getByLabel('Zusätzlicher Absatz').fill(extra)
      const qr = window.getByLabel(/QR-Code zum Bezahlen mitdrucken/)
      if (await qr.isEnabled()) await (await settled(qr)).check()
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Zahlungserinnerung')
      await attached(page.locator('.rent-letter-print .letter'), 'Brief der Zahlungserinnerung im Dokument')
    },
  },
  {
    name: 'stand-mieter',
    label: 'Mietkonto, Stand des Mietverhältnisses über mehrere Seiten (#1140)',
    // Alles, was das Blatt zeigen kann, in Millionenhöhe und mit dem langen Wort in Mieter, Wohnung, Forderung und
    // Fußzeile: viele offene Monate, Nachzahlung, zwei Forderungen (eine in 24 Raten), Kaution mit Verrechnung. Der
    // Nachbar hat auch Daten; von ihm steht nichts auf dem Blatt.
    async setup(api, ids, stock) {
      const now = new Date().getFullYear()
      const house = await createHouse(api, {
        name: 'Standweg 5', address: 'Standweg 5, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: `${stock.YEAR}-01-01`, prepay: 20000, rent: 1170000 },
          { name: 'OG', areaM2: 60, floor: 'OG', tenant: 'Nora Nachbarin', start: `${stock.YEAR}-01-01`, prepay: 15000, rent: 90000 },
        ],
      })
      await api.post(`/api/costItems${house.q}`, { year: stock.YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 199000000, key: 'area' })
      await api.post(`/api/settlement/${stock.YEAR}/close${house.q}`, {})
      await api.put(`/api/settlement/${stock.YEAR}/close${house.q}`, { sentAt: `${stock.YEAR}-12-31` })
      for (const { tenancy } of house.flats) {
        await api.put(`/api/tenancies/${tenancy.id}${house.q}`, { depositCents: 351000000, depositForm: 'account' })
        await api.post(`/api/payments${house.q}`, { tenancyId: tenancy.id, date: `${stock.YEAR}-01-03`, amountCents: 1190000, kind: 'rent', note: null })
        for (const [i, reason] of [`Brandfleck ${LONG_WORD}`, 'Haustürschlüssel verloren'].entries()) {
          await api.post(`/api/tenant-claims${house.q}`, { tenancyId: tenancy.id, kind: i === 0 ? 'damage' : 'key', date: `${now}-01-15`, amountCents: 123456700, reason, note: 'Interner Vermerk' })
        }
        await api.post(`/api/deposit-entries${house.q}`, { tenancyId: tenancy.id, date: `${stock.YEAR}-01-05`, kind: 'received', amountCents: 351000000, note: 'Interner Vermerk' })
        await api.post(`/api/deposit-entries${house.q}`, { tenancyId: tenancy.id, date: `${stock.YEAR}-12-31`, kind: 'interest', amountCents: 1234567 })
        const { claims } = await api.get(`/api/tenant-claims${house.q}`)
        const claim = claims.find((c) => c.tenancyId === tenancy.id && c.kind === 'damage')
        const today = new Date().toISOString().slice(0, 10)
        const rates = Array.from({ length: 24 }, (_, i) => ({ dueOn: `${now + 1 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`, cents: i === 23 ? 123456700 - 23 * 5000000 : 5000000 }))
        await api.post(`/api/installment-plans${house.q}`, { tenancyId: tenancy.id, subject: 'claim', designation: claim.designation, agreedOn: today, rates })
      }
      ids.stand = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.stand, 'Standweg 5')
      await navigate(page, 'Mietkonto')
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: `Familie ${LONG_WORD}` }) }), 'Karte des Mieters')
      await clickButton(card, 'Auszug, Stand oder Erinnerung drucken', 'Knopf „Auszug, Stand oder Erinnerung drucken …“')
      const window = await drawer(page, `Auszug, Stand oder Erinnerung: Familie ${LONG_WORD}`)
      await window.getByLabel('Was drucken?').selectOption('standing')
      await shown(window.getByRole('region', { name: 'Vorschau' }), 'Vorschau des Stands')
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Stand des Mietverhältnisses')
      await attached(page.locator('.rent-letter-print .print-pages'), 'Stand des Mietverhältnisses im Dokument')
      if ((await page.locator('.rent-letter-print').textContent() ?? '').match(/Nachbarin|Interner Vermerk/)) throw new Error('Auf dem Stand steht etwas von einem anderen Mieter oder ein interner Vermerk')
    },
  },
  {
    name: 'stand-ausgezogen',
    label: 'Mietkonto, Stand eines ausgezogenen Mieters mit nicht versandter Abrechnung (#1140)',
    // Vor dem laufenden Jahr ausgezogen und ohne Mietrückstand: keine Karte, der Weg führt über das Menü am Abrechnungsposten.
    async setup(api, ids, stock) {
      const now = new Date().getFullYear()
      const house = await createHouse(api, {
        name: 'Auszugsweg 6', address: 'Auszugsweg 6, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Altmieter ${LONG_WORD}`, start: `${stock.YEAR}-01-01`, prepay: 20000, rent: 1170000 },
        ],
      })
      const tenancy = house.flats[0]?.tenancy
      await api.put(`/api/tenancies/${tenancy.id}${house.q}`, { end: `${stock.YEAR}-11-30`, depositCents: 351000000, depositForm: 'account' })
      await api.post(`/api/payments${house.q}`, { tenancyId: tenancy.id, date: `${stock.YEAR}-01-02`, amountCents: 11 * 1190000, kind: 'rent', note: null })
      await api.post(`/api/deposit-entries${house.q}`, { tenancyId: tenancy.id, date: `${stock.YEAR}-01-02`, kind: 'received', amountCents: 351000000 })
      await api.post(`/api/tenant-claims${house.q}`, { tenancyId: tenancy.id, kind: 'damage', date: `${now}-01-15`, amountCents: 123456700, reason: `Brandfleck ${LONG_WORD}`, note: 'Interner Vermerk' })
      await api.post(`/api/costItems${house.q}`, { year: stock.YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 199000000, key: 'area' })
      await api.post(`/api/settlement/${stock.YEAR}/close${house.q}`, {})
      ids.standGone = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.standGone, 'Auszugsweg 6')
      await navigate(page, 'Mietkonto')
      const year = await shown(page.locator('nav.sidebar').getByLabel('Abrechnungsjahr'), 'Umschalter „Abrechnungsjahr“ in der Seitenleiste')
      await year.selectOption(String(new Date().getFullYear()))
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: 'Nachzahlungen und Guthaben aus Abrechnungen' }) }), 'Karte der Abrechnungsposten')
      await menuAction(page, card.locator('tr', { hasText: 'Altmieter' }), 'Stand drucken', 'Eintrag „Stand drucken …“')
      const window = await drawer(page, `Stand des Mietverhältnisses: Altmieter ${LONG_WORD}`)
      await shown(window.getByRole('region', { name: 'Vorschau' }), 'Vorschau des Stands')
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Stand des Mietverhältnisses')
      await attached(page.locator('.rent-letter-print .print-pages'), 'Stand des Mietverhältnisses im Dokument')
      const text = await page.locator('.rent-letter-print').textContent() ?? ''
      if (!text.includes('noch nicht versandt') || !text.includes('Über die Kaution wird gesondert abgerechnet')) throw new Error('Auf dem Stand des Ausgezogenen fehlt „noch nicht versandt“ oder der Satz zur Kaution')
    },
  },
  {
    name: 'forderung-schreiben',
    label: 'Mietkonto, Schreiben zu Forderungen gegen den Mieter (#1071)',
    // Zwei Forderungen gegen Anna Becker, der Grund der ersten mit dem langen Wort (Text aus einer Eingabe in der
    // Spalte „Forderung“), dazu ein freier Zusatz; gedruckt wird die Zahlungserinnerung über beide.
    async setup(api, ids) {
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies?property=${ids.haus}`)
      const becker = tenancies.find((t) => t.tenantName === 'Anna Becker')
      if (!becker) throw new Error('Mietverhältnis „Anna Becker“ fehlt im Beispielbestand')
      const day = `${new Date().getFullYear()}-01-15`
      await api.post(`/api/tenant-claims?property=${ids.haus}`, { tenancyId: becker.id, kind: 'damage', date: day, amountCents: 48000, reason: `Brandfleck ${LONG_WORD}` })
      await api.post(`/api/tenant-claims?property=${ids.haus}`, { tenancyId: becker.id, kind: 'key', date: day, amountCents: 9000, reason: 'Haustürschlüssel verloren' })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Mietkonto')
      const card = await shown(page.locator('section.card', { has: page.locator('h2', { hasText: 'Sonstige Forderungen' }) }), 'Karte „Sonstige Forderungen“')
      await clickButton(card.locator('tr', { hasText: 'Brandfleck' }), 'Schreiben drucken', 'Knopf „Schreiben drucken …“')
      const window = await drawer(page, 'Schreiben zur Forderung: Anna Becker')
      await window.getByLabel('Was drucken?').selectOption('reminder')
      await (await settled(window.getByLabel('Schlüssel: Haustürschlüssel verloren', { exact: false }))).check()
      await window.getByLabel('Zusätzlicher Absatz').fill(`Zusatz ${LONG_WORD} aus dem Druckfenster.`)
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Zahlungserinnerung')
      await attached(page.locator('.rent-letter-print .letter'), 'Schreiben zur Forderung im Dokument')
    },
  },
  {
    name: 'brief-mieter',
    label: 'Freier Brief an einen Mieter über mehrere Seiten (Stammdaten, #1226)',
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      const row = await shown(page.locator('table.tenancy-table tbody tr', { hasText: 'Anna Becker' }), 'Zeile „Anna Becker“')
      await menuAction(page, row, 'Brief schreiben', 'Eintrag „Brief schreiben …“')
      const window = await drawer(page, 'Brief schreiben: Anna Becker')
      await window.getByRole('textbox', { name: /^Betreff/ }).fill(`Betreff ${LONG_WORD}`)
      await window.getByRole('textbox', { name: /^Text/ }).fill(Array.from({ length: 30 }, (_, i) => `Absatz ${i + 1} an {Name} in {Wohnung}: ${LONG_WORD} und noch ein Satz, der über eine Zeile hinausgeht.`).join('\n\n'))
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Brief')
      await attached(page.locator('.rent-letter-print .letter'), 'freier Brief im Dokument')
    },
  },
  {
    name: 'briefe-mieter',
    label: 'Freie Briefe an ein ganzes Objekt, je Mieter ab einer neuen Seite (Stammdaten, #1227)',
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      await clickButton(page, 'Brief an mehrere Mieter', 'Knopf „Brief an mehrere Mieter …“')
      const window = await drawer(page, 'Brief an mehrere Mieter')
      await window.getByRole('textbox', { name: /^Betreff/ }).fill(`Betreff ${LONG_WORD}`)
      await window.getByRole('textbox', { name: /^Text/ }).fill(`{Name} in {Wohnung}: ${LONG_WORD}`)
      await clickButton(window, /Briefe drucken$/, 'Knopf „… Briefe drucken“ im Fenster')
      await untilPrinted(page, 'Briefe')
      await attached(page.locator('.rent-letter-print .letter').nth(1), 'zweiter Brief im Dokument')
    },
  },
  {
    name: 'brief-dienstleister',
    label: 'Freier Brief an einen Dienstleister (Ausstattung & Wartung, #1228)',
    async setup(api) {
      await api.post('/api/contractors', { name: `Haustechnik ${LONG_WORD}`, address: 'Werkstraße 7, 12345 Musterstadt', customerNumber: 'K-1042' })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Ausstattung & Wartung')
      await openTab(page, 'Dienstleister')
      await clickButton(page.locator('tr', { hasText: 'Haustechnik' }), 'Brief schreiben', 'Knopf „Brief schreiben …“')
      const window = await drawer(page, 'Brief schreiben: Haustechnik')
      await window.getByRole('textbox', { name: /^Betreff/ }).fill(`Reklamation ${LONG_WORD}`)
      await window.getByRole('textbox', { name: /^Text/ }).fill(`{Firma}, {Kundennummer}: ${LONG_WORD}`)
      await clickButton(window, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Brief')
      await attached(page.locator('.rent-letter-print .letter'), 'freier Brief im Dokument')
    },
  },
  {
    name: 'mieterhoehung',
    label: 'Mieterhöhung, Schreiben mit Vergleichswohnungen (Stammdaten)',
    // Familie Yilmaz am Lindenweg: Miete nach Vertrag, ein Entwurf mit drei Vergleichswohnungen; die Anschrift der ersten
    // trägt das lange Wort (Tabelle im Brief, #191 PR 3). Der Entwurf ändert weder Staffel noch Abrechnung.
    async setup(api, ids) {
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies?property=${ids.haus}`)
      const yilmaz = tenancies.find((t) => t.tenantName === 'Familie Yilmaz')
      if (!yilmaz) throw new Error('Mietverhältnis „Familie Yilmaz“ fehlt im Beispielbestand')
      await api.put(`/api/tenancies/${yilmaz.id}?property=${ids.haus}`, { rentKind: 'free', rentIncreaseExcluded: false })
      /** @type {Record<string, unknown>} */
      const request = { kind: 'comparison', allStepsEntered: true, residential: true, noThirdPartyFunds: true, comparisonCentsPerM2: 1400, rentCap: 'yes' }
      let plan = await api.post(`/api/tenancies/${yilmaz.id}/rent-increase/plan`, request)
      if (plan.needs.includes('rentAtCapDate')) {
        request.rentAtCapDateCents = plan.currentCents ?? 50000
        plan = await api.post(`/api/tenancies/${yilmaz.id}/rent-increase/plan`, request)
      }
      if (plan.state === 'blocked') throw new Error(`Mieterhöhung gesperrt: ${plan.refusals.join(' ')}`)
      // #1041: mit Ausstattung, die als Absatz nach der Tabelle steht
      const comparable = (address, location, centsPerM2) => ({ address, location, areaM2: 80, centsPerM2, equipment: 'Einbauküche, Balkon, Bad mit Fenster' })
      await api.post(`/api/tenancies/${yilmaz.id}/rent-increases`, {
        request, token: plan.token,
        letter: {
          justification: 'comparables', qualifiedSurvey: 'no', recipientName: 'Ayşe und Mehmet Yilmaz', allLandlordsNamed: true, allTenantsNamed: true,
          comparables: [comparable(`${LONG_WORD}straße 1, 12345 Musterstadt`, '1. OG links', 1450), comparable('Ahornweg 5, 12345 Musterstadt', 'EG rechts', 1420), comparable('Birkenstraße 8, 12345 Musterstadt', '2. OG Mitte', 1500)],
          extraParagraph: `Für Rückfragen erreichen Sie uns unter der bekannten Nummer. ${LONG_WORD}`,
          // #1041: die Aufschlüsselung als Tabelle mit drei Spalten im Druck
          breakdown: true,
        },
      })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      const row = await shown(page.locator('tr', { hasText: 'Familie Yilmaz' }), 'Zeile „Familie Yilmaz“')
      await menuAction(page, row, /^Mieterhöhung$/, 'Eintrag „Mieterhöhung“')
      const win = await shown(page.locator('dialog[open].drawer'), 'Fenster „Mieterhöhung“')
      const item = await shown(win.locator('article', { hasText: 'Entwurf' }), 'Entwurf in der Liste')
      await clickButton(item, /^Drucken$/, 'Knopf „Drucken“ am Entwurf')
      await untilPrinted(page, 'Mieterhöhung')
      await attached(page.locator('.rent-increase-print'), 'Schreiben im Dokument')
    },
  },
  {
    name: 'ratenvereinbarung',
    label: 'Ratenvereinbarung mit dem Mieter, Ausdruck mit vielen Raten (Stammdaten)',
    // #988: Familie Yilmaz am Lindenweg; im Beispielbestand sind die Mieten des laufenden Jahres nicht erfasst, offen sind
    // also dessen fällige Monate. Vereinbart wird der Mietrückstand dieser Monate in 24 Raten mit Verfallklausel, damit die
    // Tabelle über die Seite läuft. Nicht Anna Becker: Jedes `setup` läuft vor dem ersten Druck, und die Fälle des
    // Mietkontos (Auszug, Zahlungserinnerung) brauchen ihren Rückstand ungestundet.
    async setup(api, ids) {
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies?property=${ids.haus}`)
      const yilmaz = tenancies.find((t) => t.tenantName === 'Familie Yilmaz')
      if (!yilmaz) throw new Error('Mietverhältnis „Familie Yilmaz“ fehlt im Beispielbestand')
      /** @type {{ months: { month: string, cents: number }[] }} */
      const options = await api.get(`/api/installment-plans/options?tenancyId=${yilmaz.id}&property=${ids.haus}`)
      if (options.months.length === 0) throw new Error('Familie Yilmaz hat keinen offenen Monat; der Ausdruck der Ratenvereinbarung braucht einen')
      const total = options.months.reduce((a, m) => a + m.cents, 0)
      const count = 24
      const today = new Date().toISOString().slice(0, 10)
      const [y, m] = today.split('-').map(Number)
      const rates = Array.from({ length: count }, (_, k) => ({
        dueOn: new Date(Date.UTC(y ?? 2026, (m ?? 1) + k, 1)).toISOString().slice(0, 10),
        cents: k < count - 1 ? Math.floor(total / count) : total - Math.floor(total / count) * (count - 1),
      }))
      await api.post(`/api/installment-plans?property=${ids.haus}`, { tenancyId: yilmaz.id, subject: 'arrears', months: options.months, agreedOn: today, rates, acceleration: true })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Stammdaten')
      await openTab(page, 'Mietverhältnisse')
      const row = await shown(page.locator('tr', { hasText: 'Familie Yilmaz' }), 'Zeile „Familie Yilmaz“')
      await menuAction(page, row, /^Ratenvereinbarung/, 'Eintrag „Ratenvereinbarung …“')
      const win = await drawer(page, 'Ratenvereinbarung: Familie Yilmaz')
      await clickButton(win, /^Vereinbarung drucken/, 'Knopf „Vereinbarung drucken“')
      await untilPrinted(page, 'Ratenvereinbarung')
      await attached(page.locator('.installment-print .letter'), 'Ausdruck der Ratenvereinbarung im Dokument')
    },
  },
  {
    name: 'monatsinfo',
    label: 'Monatliche Verbrauchsinformation (Heizkosten)',
    setup: ensureUlmenweg,
    async open(page, ids) {
      await chooseProperty(page, ids.ulmenweg, 'Ulmenweg 7')
      await navigate(page, 'Heizkosten')
      const card = await shown(page.locator('section, .card').filter({ has: page.locator('h3', { hasText: 'Monatliche Verbrauchsinformation' }) }), 'Karte „Monatliche Verbrauchsinformation“')
      // Der erste fällige Monat (Januar)
      await clickButton(card, /^Drucken$/, 'Knopf „Drucken“ eines fälligen Monats')
      await untilPrinted(page, 'Monatliche Verbrauchsinformation')
      await attached(page.locator('.monthly-info-print'), 'Blatt der Verbrauchsinformation im Dokument')
    },
  },
  {
    name: 'co2-blatt',
    label: 'CO₂-Angaben für den Messdienst (Heizkosten)',
    setup: ensureUlmenweg,
    async open(page, ids) {
      await chooseProperty(page, ids.ulmenweg, 'Ulmenweg 7')
      await navigate(page, 'Heizkosten')
      await clickButton(page, 'Blatt „CO₂-Angaben für den Messdienst“ öffnen', 'Knopf „Blatt „CO₂-Angaben für den Messdienst“ öffnen“')
      await answerQuestion(page)
      await shown(page.locator('.card table'), 'Tabelle des CO₂-Blatts')
      await clickButton(page, '🖨 Drucken / PDF', 'Knopf „🖨 Drucken / PDF“ am CO₂-Blatt')
      await untilPrinted(page, 'CO₂-Blatt')
    },
  },
  {
    name: 'e-rechnung',
    label: 'E-Rechnung (XRechnung als XML, eigene Seite)',
    async setup(api, ids, stock) {
      await ensureUlmenweg(api, ids, stock)
      const fd = new FormData()
      fd.append('file', new Blob([xrechnung(stock.YEAR)], { type: 'application/xml' }), `Rechnung Wartung ${stock.YEAR}.xml`)
      fd.append('propertyId', ids.ulmenweg)
      fd.append('year', String(stock.YEAR))
      const { file } = await api.post('/api/upload', fd)
      const view = await api.get(`/api/e-invoice/${encodeURIComponent(file)}`)
      if (!view || (Array.isArray(view.unreadable) && view.unreadable.length > 0)) throw new Error(`Die E-Rechnung wird nicht gelesen: ${JSON.stringify(view).slice(0, 300)}`)
    },
    async open(page, ids) {
      await chooseProperty(page, ids.ulmenweg, 'Ulmenweg 7')
      await navigate(page, 'Eingang')
      // Der Link auf den Beleg öffnet sonst einen neuen Tab; gedruckt wird in diesem
      const link = await shown(page.locator('a[href*="e-rechnung="]'), 'Link auf die E-Rechnung im Eingang')
      const href = await link.getAttribute('href')
      if (!href) throw new Error('Der Link auf die E-Rechnung hat kein Ziel')
      await page.goto(new URL(href, page.url()).href)
      await page.evaluate(stubPrint)
      await page.waitForLoadState('networkidle')
      await clickButton(page, 'Drucken / PDF', 'Knopf „🖨 Drucken / PDF“ der E-Rechnung')
      await untilPrinted(page, 'E-Rechnung')
    },
  },
  {
    name: 'heizkostenabrechnung',
    label: 'Getrennte Heizkostenabrechnung, Weg d (Abrechnung)',
    // „Erlenstraße 9“: Gas über den Messdienst, Heizperiode Mai bis April, getrennt abgerechnet ab Mai des Vorvorjahrs
    // (wie setupSeparateHeating in bundle-vergleich.mjs). Die Heizperiode endet im Abrechnungsjahr und steht deshalb
    // im Umschalter der Seite Abrechnung.
    async setup(api, ids, stock) {
      const { YEAR, PREV } = stock
      const house = await createHouse(api, {
        name: 'Erlenstraße 9', address: 'Erlenstraße 9, 12345 Musterstadt', flats: [
          { name: 'Wohnung links', areaM2: 82, floor: 'EG', tenant: 'Sabine Lorenz', start: '2019-10-01', prepay: 26000, rent: 72000 },
          { name: 'Wohnung rechts', areaM2: 77, floor: 'EG', tenant: 'Tobias Brandt', start: '2022-02-01', prepay: 24000, rent: 69000 },
        ],
      })
      const { plant } = await api.post(`/api/heating-plants${house.q}`, { energy: 'gas', method: 'service' })
      const rules = { startMonth: 5, changes: [] }
      const period = await api.post(`/api/heating-plants/${plant.id}/period/preview`, { rules })
      await api.put(`/api/heating-plants/${plant.id}/period`, { rules, answers: { understood: true, token: period.token } })
      const separate = { separate: true, month: `${PREV}-05` }
      const preview = await api.post(`/api/heating-plants/${plant.id}/separate/preview`, separate)
      // Die Heizanteile der Vorauszahlungen, wie die Vorschau sie vorbelegt
      const steps = Object.fromEntries((preview.steps ?? []).map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, r.heatingCents]))]))
      await api.put(`/api/heating-plants/${plant.id}/separate`, { ...separate, answers: { understood: true, steps, token: preview.token } })
      const item = (body) => api.post(`/api/costItems${house.q}`, { period: `${PREV}-05`, category: 'Heizung und Warmwasser', key: 'area', heatingPlantId: plant.id, taxYear: YEAR, ...body })
      await item({ description: `Erdgas ${PREV}/${YEAR}`, vendor: 'Energieversorgung Musterstadt', amountCents: 312450 })
      await item({ description: 'Abrechnung Messdienst', vendor: 'Messdienst Beispiel', amountCents: 21480 })
      const list = await api.get(`/api/heating-settlements${house.q}`)
      if (!Array.isArray(list) || list.length === 0) throw new Error(`Erlenstraße 9: keine getrennte Heizkostenabrechnung: ${JSON.stringify(list).slice(0, 300)}`)
      ids.erlenstrasse = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.erlenstrasse, 'Erlenstraße 9')
      await navigate(page, 'Abrechnung')
      const choice = page.locator('[role="group"][aria-label="Welche Abrechnung?"] button', { hasText: 'Heizkosten' })
      await (await settled((await shown(choice, 'Umschalter „Heizkosten …“ auf der Seite Abrechnung')))).click()
      await answerQuestion(page)
      await page.waitForLoadState('networkidle')
      // Am Bildschirm ausgeblendet (statement-hidden), deshalb nur im Dokument verlangt
      await attached(page.locator('.card.statement'), 'Mieterabrechnungen der Heizkosten', WAIT_MS)
      await clickButton(page, 'Drucken / PDF', 'Knopf „🖨 Drucken / PDF“')
      const print = await drawer(page, 'Drucken')
      await clickButton(print, /^Drucken$/, 'Knopf „Drucken“ im Fenster „Drucken“')
      await untilPrinted(page, 'Heizkostenabrechnung')
    },
  },
  {
    name: 'ableseergebnis',
    label: 'Ableseergebnis der eigenen Heizkostenabrechnung (Heizkosten)',
    setup: ensureUlmenweg,
    async open(page, ids) {
      await chooseProperty(page, ids.ulmenweg, 'Ulmenweg 7')
      await navigate(page, 'Heizkosten')
      await clickButton(page.locator('.reading-result'), 'Ableseergebnis drucken', 'Knopf „Ableseergebnis drucken“')
      await untilPrinted(page, 'Ableseergebnis')
    },
  },
  {
    name: 'steuer',
    label: 'Steuer (Anlage V)',
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Steuer')
      await clickButton(page, 'Drucken / PDF', 'Knopf „🖨 Drucken / PDF“ (Steuer)')
      await untilPrinted(page, 'Steuer')
    },
  },
  {
    name: 'jahresplan',
    label: 'Jahresplan der Prüfungen, A4 quer (Ausstattung & Wartung)',
    // Druckt mit `@page { size: A4 landscape }` (pageCss an startPrint); die Prüfung erwartet dann 297 × 210 mm.
    landscape: true,
    // Rauchwarnmelder in allen Wohnungen (eine Zeile mit „n Wohnungen“) mit letzter Prüfung, dazu ein Aufzug mit dem
    // langen Wort als Bezeichnung: Die Spalte „Prüfung“ trägt Text aus Eingaben, zwölf Monate stehen daneben.
    async setup(api, ids) {
      const q = `?property=${ids.haus}`
      // Die Route verlangt je Wohnung eine Anzahl (wie das Fenster „Rauchwarnmelder für alle Wohnungen“).
      const units = await api.get(`/api/units${q}`)
      await api.post(`/api/equipment/smoke-alarms${q}`, { installedOn: '2018', units: units.map((u) => ({ unitId: u.id, quantity: 2 })), lastDone: { 'smokeAlarm.inspection': '2026-03-01' } })
      await api.post(`/api/equipment${q}`, { kind: 'elevator', label: LONG_WORD, quantity: 1, lastDone: { 'elevator.main': '2025-05-15' } })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Ausstattung & Wartung')
      await clickButton(page, /^Jahresplan$/, 'Umschalter „Jahresplan“')
      await clickButton(page, 'Jahresplan drucken', 'Knopf „🖨 Jahresplan drucken“')
      await untilPrinted(page, 'Jahresplan')
    },
  },
  // Dazu die Kurzfassung (#1251): je Eingang eigene Spalten, im Kopf „unverändert bis …“; nur Summen (#1392): die Anschrift in der ersten Spalte
  ...[{ name: 'muellmeldung', extra: '', box: null }, { name: 'muellmeldung-kurz', extra: ', Kurzfassung', box: /^Nur Monate mit Änderung/ }, { name: 'muellmeldung-summen', extra: ', nur Summen', box: /^Nur Summen zeigen/ }].map(({ name, extra, box }) => ({
    name,
    label: `Müllmeldung${extra}, A4 quer (Seite Berichte)`,
    // #964: zwölf Monatsspalten, eine Wohnung mit dem langen Wort als Namen und als Anschrift des Eingangs (Kopf der
    // Gruppe), dazu eine freie Wohnung („0 frei“). Eigenes Objekt, damit Lindenweg bleibt, wie es ist.
    landscape: true,
    async setup(api, ids) {
      if (ids.muell) return
      const house = await createHouse(api, {
        name: 'Müllweg 3', address: 'Müllweg 3, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: 'Familie Becker', start: '2020-03-01', prepay: 5000, rent: 61000 },
        ],
      })
      const units = await api.get(`/api/units${house.q}`)
      const flat = units[0]
      await api.put(`/api/units/${flat.id}${house.q}`, { ...flat, address: `Müllweg 3a ${LONG_WORD}` })
      await api.post(`/api/units${house.q}`, { name: 'OG frei', areaM2: 50, floor: '1. OG', participates: true })
      ids.muell = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.muell, 'Müllweg 3')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Müllmeldung\)/, 'Knopf „Ansehen“ der Kachel „Müllmeldung“')
      const sheet = await report(page, 'Müllmeldung')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Müllmeldung“')
      if (box) await (await settled(sheet.getByRole('checkbox', { name: box }))).check()
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Müllmeldung')
      await attached(page.locator('.list-print'), 'Blatt „Müllmeldung“ im Dokument')
    },
  })),
  {
    name: 'ueberschuss-je-jahr',
    label: 'Überschuss je Objekt über die Jahre, alle Objekte nach Objekt gruppiert, A4 quer (Seite Berichte, #1100, #1144)',
    landscape: true,
    // Alle Objekte des Beispielbestands und der übrigen Fälle, je Jahr mit Vermietung eine Zeile; ein Hinweis unter dem
    // Jahr, wenn ein Objekt nicht zu rechnen ist. Liest nur, legt nichts an.
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Überschuss je Objekt/, 'Knopf „Ansehen“ der Kachel „Überschuss je Objekt über die Jahre“')
      const sheet = await report(page, 'Überschuss je Objekt über die Jahre')
      await shown(sheet.locator('table'), 'Tabelle im Bericht „Überschuss je Objekt über die Jahre“')
      await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
      await sheet.getByRole('combobox', { name: 'Gruppieren nach' }).selectOption('property')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Überschuss je Objekt über die Jahre')
      await attached(page.locator('.list-print'), 'Blatt „Überschuss je Objekt über die Jahre“ im Dokument')
    },
  },
  {
    name: 'bericht-mit-vermieter',
    label: 'Bericht über alle Objekte mit den Vermietern im Kopf, A4 quer (Seite Berichte, #1223)',
    landscape: true,
    // Ein zweiter Vermieter mit dem langen Wort im Namen. Der Schalter ist nur für diesen Druck an, sonst änderte er die
    // Köpfe der übrigen Berichte; das Blatt behält den Stand beim Klick.
    async setup(api) {
      const house = await createHouse(api, {
        name: 'Erbweg 4', address: 'Erbweg 4, 12345 Musterstadt', flats: [
          { name: 'EG', areaM2: 70, floor: 'EG', tenant: 'Familie Sommer', start: '2020-03-01', prepay: 5000, rent: 61000 },
        ],
      })
      const property = (await api.get('/api/properties')).find((p) => p.id === house.id)
      await api.put(`/api/properties/${house.id}`, { ...property, landlordName: `Erbengemeinschaft ${LONG_WORD}`, landlordAddress: `Am ${LONG_WORD} 1, 12345 Musterstadt` })
    },
    async open(page, ids) {
      const setSwitch = (on) => page.evaluate(async (printLandlord) => {
        const answer = await fetch('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ printLandlord }) })
        if (!answer.ok) throw new Error(`Einstellung nicht gespeichert: ${await answer.text()}`)
      }, on)
      await setSwitch(true)
      try {
        await page.reload()
        await page.evaluate(stubPrint)
        await chooseProperty(page, ids.haus, 'Lindenweg 12')
        await navigate(page, 'Berichte')
        await clickButton(page, /^Ansehen \(Überschuss je Objekt/, 'Knopf „Ansehen“ der Kachel „Überschuss je Objekt über die Jahre“')
        const sheet = await report(page, 'Überschuss je Objekt über die Jahre')
        await shown(sheet.locator('table'), 'Tabelle im Bericht „Überschuss je Objekt über die Jahre“')
        await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
        await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
        await untilPrinted(page, 'Bericht mit Vermietern')
        await attached(page.locator('.list-print dt', { hasText: /^Vermieter$/ }), 'Angabe „Vermieter“ im Kopf des Blatts')
      } finally {
        await setSwitch(false)
      }
    },
  },
  {
    name: 'betriebskosten-je-m2',
    label: 'Betriebskosten je m² im Verlauf, A4 quer (Seite Berichte)',
    // #1101: zwölf Zeiträume mit Kosten (Durchsicht 6: die Tabelle je Kostenart zeigt im Druck die letzten sechs, je Zeitraum
    // eine Spalte, Beträge im Zehntausenderbereich; die Übersicht hat zwölf Zeilen), das lange Wort im Namen des Objekts
    // (Kopf des Blatts), Heizung und Nicht umlagefähig als eigene Spalten. Eigenes Objekt, damit Lindenweg bleibt, wie es ist.
    landscape: true,
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: `Flächenweg ${LONG_WORD}`, address: 'Flächenweg 5, 12345 Musterstadt', flats: [
          { name: 'EG', areaM2: 70, floor: 'EG', tenant: 'Familie Becker', start: '2010-03-01', prepay: 25000, rent: 61000 },
          { name: 'OG', areaM2: 80, floor: '1. OG', tenant: 'Merve Aksoy', start: '2010-03-01', prepay: 25000, rent: 64000 },
        ],
      })
      for (const [i, year] of [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((back) => stock.YEAR - back).entries()) {
        const factor = 10 + i * 0.37
        await api.post(`/api/costItems${house.q}`, { year, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: Math.round(96000 * factor), key: 'area' })
        await api.post(`/api/costItems${house.q}`, { year, category: 'Gebäudereinigung', description: 'Treppenhaus', amountCents: Math.round(30000 * factor), key: 'area' })
        await api.post(`/api/costItems${house.q}`, { year, category: 'Heizung und Warmwasser', description: 'Gas', amountCents: Math.round(180000 * factor), key: 'area' })
        await api.post(`/api/costItems${house.q}`, { year, category: 'Nicht umlagefähig', description: 'Verwaltung', amountCents: 24000, key: 'area' })
      }
      ids.kostenJeM2 = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.kostenJeM2, 'Flächenweg mit langem Namen')
      await navigate(page, 'Berichte')
      const tile = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Betriebskosten je m² im Verlauf', level: 3 }) })
      await clickButton(tile, /^Ansehen/, 'Knopf „Ansehen“ an der Kachel „Betriebskosten je m² im Verlauf“')
      const sheet = await report(page, 'Betriebskosten je m² im Verlauf')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Betriebskosten je m² im Verlauf“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Betriebskosten je m² im Verlauf')
      await attached(page.locator('.list-print'), 'Blatt „Betriebskosten je m² im Verlauf“ im Dokument')
    },
  },
  {
    name: 'miete-im-verlauf',
    label: 'Miete im Verlauf, A4 quer (Seite Berichte)',
    // #1107: je Stichtag eine Spalte, im Druck die letzten fünf Jahre und heute (angelegt ab 2016, gekürzt mit Satz), Beträge im Tausenderbereich mit €/m², Mieter
    // und dem langen Wort als Name einer Wohnung, dazu die Zeile „Abstand je m²“ mit ihrem Satz. Eigenes Objekt, damit
    // Lindenweg bleibt, wie es ist.
    landscape: true,
    async setup(api, ids) {
      const house = await createHouse(api, {
        name: 'Mietweg 9', address: 'Mietweg 9, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 112.5, floor: 'EG', tenant: 'Familie Becker-Schmidt', start: '2016-01-01', prepay: 25000, rent: 128000 },
          { name: 'OG', areaM2: 74, floor: '1. OG', tenant: 'Merve Aksoy', start: '2016-01-01', prepay: 20000, rent: 69500 },
          { name: 'DG', areaM2: 58, floor: 'DG', tenant: 'Paul Richter', start: '2016-01-01', prepay: 18000, rent: 61000 },
        ],
      })
      ids.mieteVerlauf = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.mieteVerlauf, 'Mietweg 9')
      await navigate(page, 'Berichte')
      const tile = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Miete im Verlauf', level: 3 }) })
      await clickButton(tile, /^Ansehen/, 'Knopf „Ansehen“ an der Kachel „Miete im Verlauf“')
      const sheet = await report(page, 'Miete im Verlauf')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Miete im Verlauf“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Miete im Verlauf')
      await attached(page.locator('.list-print'), 'Blatt „Miete im Verlauf“ im Dokument')
    },
  },
  {
    name: 'leerstand',
    label: 'Leerstand und Mietausfall (Seite Berichte, #1108)',
    landscape: true,
    // Eine Wohnung mit dem langen Wort als Namen, vermietet, und eine freie mit früherem Mieter (Zeiträume, Miete der
    // Schätzung, Hinweis). Eigenes Objekt, damit Lindenweg bleibt, wie es ist.
    async setup(api, ids) {
      const house = await createHouse(api, {
        name: 'Leerweg 5', address: 'Leerweg 5, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: 'Familie Becker', start: '2020-03-01', prepay: 5000, rent: 61000 },
        ],
      })
      const og = await api.post(`/api/units${house.q}`, { name: 'OG', areaM2: 50, floor: '1. OG', participates: true })
      await api.post(`/api/tenancies${house.q}`, {
        unitId: og.id, tenantName: 'Ehemals Krause', persons: 1, start: '2019-01-01', end: '2020-04-15', personHistory: [{ from: '2019-01-01', persons: 1 }],
        prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2019-01', monthlyCents: 45000 }],
      })
      ids.leer = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.leer, 'Leerweg 5')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Leerstand und Mietausfall/, 'Knopf „Ansehen“ der Kachel „Leerstand und Mietausfall“')
      const sheet = await report(page, 'Leerstand und Mietausfall')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Leerstand und Mietausfall“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Leerstand und Mietausfall')
      await attached(page.locator('.list-print'), 'Blatt „Leerstand und Mietausfall“ im Dokument')
    },
  },
  {
    name: 'ergebnisse-ueber-die-jahre',
    label: 'Ergebnisse der Abrechnungen über die Jahre, A4 quer (Seite Berichte)',
    // #1109: sieben Jahre Grundsteuer, im Druck die letzten fünf als Spalten je Mieter (gekürzt mit Satz), Beträge im
    // Tausenderbereich in Worten („Nachzahlung 1.234,56 €“), lange Namen von Mieter und Wohnung (ein Wort ohne Trennstelle)
    // und ein Mieter mit Pauschale; darüber die Summen je Zeitraum und der Hinweis nach § 560 Abs. 4 BGB. Eigenes Objekt,
    // damit Lindenweg bleibt, wie es ist.
    landscape: true,
    async setup(api, ids, stock) {
      const start = `${stock.YEAR - 7}-01-01`
      const house = await createHouse(api, {
        name: 'Ergebnisweg 3', address: 'Ergebnisweg 3, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 112.5, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start, prepay: 5000, rent: 128000 },
          { name: 'OG', areaM2: 74, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start, prepay: 90000, rent: 69500 },
        ],
      })
      const dg = await api.post(`/api/units${house.q}`, { name: 'DG', areaM2: 50, rooms: 2, floor: 'DG', participates: true })
      await api.post(`/api/tenancies${house.q}`, {
        unitId: dg.id, tenantName: 'Pauschal Paula', start, end: null, personHistory: [{ from: start, persons: 1 }],
        prepayments: [], prepaymentOverrides: {}, costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: start.slice(0, 7), monthlyCents: 15000 }], baseRents: [{ from: start.slice(0, 7), monthlyCents: 40000 }],
      })
      for (let year = stock.YEAR - 6; year <= stock.YEAR; year++) {
        await api.post(`/api/costItems${house.q}`, { year, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 2400000, key: 'area' })
      }
      ids.ergebnisVerlauf = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.ergebnisVerlauf, 'Ergebnisweg 3')
      await navigate(page, 'Berichte')
      const tile = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Ergebnisse der Abrechnungen über die Jahre', level: 3 }) })
      await clickButton(tile, /^Ansehen/, 'Knopf „Ansehen“ an der Kachel „Ergebnisse der Abrechnungen über die Jahre“')
      const sheet = await report(page, 'Ergebnisse der Abrechnungen über die Jahre')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Ergebnisse der Abrechnungen über die Jahre“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Ergebnisse der Abrechnungen über die Jahre')
      await attached(page.locator('.list-print'), 'Blatt „Ergebnisse der Abrechnungen über die Jahre“ im Dokument')
    },
  },
  {
    name: 'instandhaltung',
    label: 'Instandhaltung je Objekt, A4 quer (Seite Berichte)',
    // #1110: Erhaltung über neun Jahre (im Druck je Einheit die letzten acht, mit Satz), Beträge im Tausenderbereich, eine
    // Position mit zwei Arbeiten und langem Ausführenden, eine Arbeit ohne Kostenposition, das lange Wort als Name einer
    // Wohnung. Eigenes Objekt, damit Lindenweg bleibt, wie es ist.
    landscape: true,
    async setup(api, ids, stock) {
      const { YEAR } = stock
      const house = await createHouse(api, {
        name: 'Erhaltweg 4', address: 'Erhaltweg 4, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 96.5, floor: 'EG', tenant: 'Familie Becker-Schmidt', start: '2017-01-01', prepay: 25000, rent: 98000 },
          { name: 'OG', areaM2: 74, floor: '1. OG', tenant: 'Merve Aksoy', start: '2017-01-01', prepay: 20000, rent: 69500 },
        ],
      })
      const units = await api.get(`/api/units${house.q}`)
      const flat = units.find((u) => u.name.startsWith('Wohnung')) ?? units[0]
      const cost = (body) => api.post(`/api/costItems${house.q}`, { key: 'area', category: 'Nicht umlagefähig', ...body })
      for (let year = YEAR - 8; year <= YEAR; year++) await cost({ year, description: `Kleinreparaturen ${year}`, amountCents: 145000 + (year % 3) * 23050 })
      const bad = await cost({ year: YEAR - 1, description: `Badsanierung ${LONG_WORD}`, amountCents: 1849990, key: 'direct', directUnitId: flat.id, vendor: 'Sanitär- und Heizungsbau Musterfirma GmbH' })
      const contractor = 'Sanitär- und Heizungsbau Musterfirma GmbH'
      await api.post(`/api/works${house.q}`, { unitId: flat.id, kind: 'repair', doneOn: `${YEAR - 1}-03-14`, contractor, costItemIds: [bad.id] })
      await api.post(`/api/works${house.q}`, { unitId: flat.id, kind: 'renewal', doneOn: `${YEAR - 1}-04-02`, contractor, costItemIds: [bad.id] })
      await api.post(`/api/works${house.q}`, { unitId: null, kind: 'maintenance', doneOn: `${YEAR}-02-10`, contractor: 'Dachdecker Schmidt', costItemIds: [] })
      ids.instandhaltung = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.instandhaltung, 'Erhaltweg 4')
      await navigate(page, 'Berichte')
      const tile = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Instandhaltung je Objekt', level: 3 }) })
      await clickButton(tile, /^Ansehen/, 'Knopf „Ansehen“ an der Kachel „Instandhaltung je Objekt“')
      const sheet = await report(page, 'Instandhaltung je Objekt')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Instandhaltung je Objekt“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Instandhaltung je Objekt')
      await attached(page.locator('.list-print'), 'Blatt „Instandhaltung je Objekt“ im Dokument')
    },
  },
  {
    name: 'meldungen',
    label: 'Meldungen, Schäden und Arbeiten, A4 quer (Ausstattung & Wartung)',
    // #1125: das lange Wort als Titel, als Name der Wohnung und als „gemeldet von“, dazu eine Arbeit. Eigenes Objekt.
    landscape: true,
    async setup(api, ids) {
      const house = await createHouse(api, {
        name: 'Meldeweg 5', address: 'Meldeweg 5, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: 'Familie Becker-Schmidt', start: '2020-01-01', prepay: 20000, rent: 70000 },
        ],
      })
      const [flat] = await api.get(`/api/units${house.q}`)
      const base = { equipmentId: null, tenancyId: null, description: null, insurance: null, status: 'open', doneOn: null, unitId: flat.id }
      await api.post(`/api/damages${house.q}`, { ...base, kind: 'request', cause: 'unknown', title: `Klingel ${LONG_WORD}`, noticedOn: '2026-02-03', reportedBy: LONG_WORD })
      await api.post(`/api/damages${house.q}`, { ...base, kind: null, cause: 'tenant', title: 'Balkontür beschädigt, Glas gesprungen und Rahmen verzogen', noticedOn: '2026-02-10', reportedBy: null })
      await api.post(`/api/works${house.q}`, { unitId: flat.id, kind: 'repair', doneOn: '2026-02-12', contractor: 'Glaserei Muster', description: `Scheibe ${LONG_WORD}`, costItemIds: [] })
      ids.meldungen = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.meldungen, 'Meldeweg 5')
      await navigate(page, 'Ausstattung & Wartung')
      await (await settled(page.getByRole('tab', { name: 'Erledigt & Schäden' }))).click()
      // Sichtbar heißt der Knopf „Drucken“, zugänglich „Liste drucken“
      await (await settled(page.getByRole('tabpanel', { name: 'Erledigt & Schäden' }).getByRole('button', { name: 'Liste drucken' }))).click()
      await untilPrinted(page, 'Meldungen')
      await attached(page.locator('.list-print'), 'Blatt „Meldungen“ im Dokument')
    },
  },
  {
    name: 'kosten-je-wohnung',
    label: 'Kosten je Wohnung über zwei Objekte, A4 quer (Seite Berichte, #1144)',
    // Zwei eigene Objekte, eines mit dem langen Wort als Namen und in der Wohnung: „Summe je Objekt“, darunter je Objekt eine
    // Tabelle mit Summenzeile. Gewählt werden genau diese beiden, damit die übrigen Objekte des Laufs draußen bleiben.
    landscape: true,
    async setup(api, ids, stock) {
      for (const [key, name] of [['kostenA', `Kostenweg ${LONG_WORD}`], ['kostenB', 'Kostenweg 8']]) {
        const house = await createHouse(api, { name, address: 'Kostenweg 7, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: 'Familie Becker', start: '2020-03-01', prepay: 5000, rent: 61000 },
        ] })
        await api.post(`/api/costItems${house.q}`, { period: `${stock.YEAR}-01`, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 123456789, key: 'area', invoiceDate: `${stock.YEAR}-03-01` })
        ids[key] = house.id
      }
    },
    async open(page, ids) {
      await chooseProperty(page, ids.kostenB, 'Kostenweg 8')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Kosten je Wohnung/, 'Knopf „Ansehen“ der Kachel „Kosten je Wohnung“')
      const sheet = await report(page, 'Kosten je Wohnung')
      await sheet.getByLabel('Objekte').first().selectOption('some')
      await (await settled(sheet.getByRole('group', { name: 'Objekte' }).getByText(`Kostenweg ${LONG_WORD}`))).click()
      await shown(sheet.getByText('Summe über 2 Objekte').first(), 'Summe über beide Objekte')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Kosten je Wohnung')
      await attached(page.locator('.list-print .list-foot').first(), 'Blatt „Kosten je Wohnung“ mit Summenzeile im Dokument')
    },
  },
  {
    name: 'belegung',
    label: 'Belegung eines Objekts, A4 quer (Seite Berichte, #1144)',
    landscape: true,
    async setup(api, ids) {
      const house = await createHouse(api, { name: 'Belegweg 3', address: 'Belegweg 3, 12345 Musterstadt', flats: [
        { name: `Wohnung ${LONG_WORD}`, areaM2: 104.25, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2020-01-01', prepay: 20000, rent: 170000 },
      ] })
      await api.post(`/api/units${house.q}`, { name: 'OG', areaM2: 50, floor: '1. OG', participates: true })
      ids.belegung = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.belegung, 'Belegweg 3')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Belegung/, 'Knopf „Ansehen“ der Kachel „Belegung“')
      const sheet = await report(page, 'Belegung')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Belegung“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Belegung')
      await attached(page.locator('.list-print .list-note').first(), 'Blatt „Belegung“ mit Hinweis im Dokument')
    },
  },
  {
    name: 'liste-wohnungen',
    label: 'Liste „Wohnungen“ aus der Werkzeugzeile, A4 quer, nach Stand gruppiert (Stammdaten)',
    // #1140: die breiteste der Listen, mit langem Wort in Wohnung, Mieter, Notiz und Merkmal und zehn Zeilen, damit gruppiert wird.
    // Alle anderen Listen druckt dasselbe Blatt (ListPrint.tsx). Eigenes Objekt.
    landscape: true,
    async setup(api, ids) {
      const house = await createHouse(api, {
        name: 'Listenweg 9', address: 'Listenweg 9, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 104.25, floor: '1. Obergeschoss', tenant: `Familie ${LONG_WORD}`, start: '2020-01-01', prepay: 20000, rent: 170000 },
        ],
      })
      for (let i = 2; i <= 10; i++) await api.post(`/api/units${house.q}`, { name: `Wohnung ${i}`, areaM2: 40 + i, rooms: 2.5, floor: '2. Obergeschoss', participates: true, notes: i === 2 ? LONG_WORD : null, features: i === 3 ? ['Balkon', 'Einbauküche', LONG_WORD.slice(0, 40)] : ['Balkon'] })
      ids.liste = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.liste, 'Listenweg 9')
      await navigate(page, 'Stammdaten')
      await (await settled(page.getByRole('tab', { name: /^Wohnungen/ }))).click()
      const panel = page.getByRole('tabpanel', { name: /^Wohnungen/ })
      await panel.getByLabel('Gruppieren nach').selectOption('status')
      // Sichtbar heißt der Knopf in der Werkzeugzeile „Drucken“, zugänglich „Liste drucken“
      await (await settled(panel.getByRole('button', { name: 'Liste drucken' }))).click()
      await untilPrinted(page, 'Wohnungen')
      await attached(page.locator('.list-print .group-head').first(), 'Blatt „Wohnungen“ mit Gruppen im Dokument')
    },
  },
  {
    name: 'liste-mietkonto',
    label: 'Übersicht „Mietkonto je Mieter“, A4 quer (Mietkonto)',
    // #1140: die Liste mit den meisten Spalten: Übertrag, Rückstand, Nachzahlung und Forderung nebeneinander, dazu das lange
    // Wort in Mieter und Wohnung. Eigenes Objekt.
    landscape: true,
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: 'Kontoweg 3', address: 'Kontoweg 3, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2024-01-01', prepay: 20000, rent: 1170000 },
          { name: 'OG', areaM2: 60, floor: 'OG', tenant: 'Familie Becker-Schmidt', start: '2024-01-01', prepay: 15000, rent: 1070000 },
        ],
      })
      // Eine versandte Abrechnung mit Nachzahlung, sonst fehlt die Spalte „Nachzahlungen offen“
      await api.post(`/api/costItems${house.q}`, { year: stock.YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 9900000, key: 'area' })
      await api.post(`/api/settlement/${stock.YEAR}/close${house.q}`, {})
      await api.put(`/api/settlement/${stock.YEAR}/close${house.q}`, { sentAt: `${stock.YEAR}-12-31` })
      const tenancies = await api.get(`/api/tenancies${house.q}`)
      for (const [i, t] of tenancies.entries()) {
        await api.post(`/api/payments${house.q}`, { tenancyId: t.id, date: '2024-01-03', amountCents: 1190000, kind: 'rent', note: null })
        await api.post(`/api/payments${house.q}`, { tenancyId: t.id, date: '2025-02-03', amountCents: i === 0 ? 11190000 : 99900000, kind: 'rent', note: null })
        await api.post(`/api/payments${house.q}`, { tenancyId: t.id, date: '2025-03-03', amountCents: 123400, kind: 'settlement', note: null })
        await api.post(`/api/tenant-claims${house.q}`, { tenancyId: t.id, kind: 'other', date: '2025-05-01', amountCents: 1234500, reason: `Schlüssel ${LONG_WORD}`, note: null, damageId: null })
      }
      ids.mietkonto = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.mietkonto, 'Kontoweg 3')
      await navigate(page, 'Mietkonto')
      // Die erste Liste der Seite; darunter folgen Forderungen und Zahlungen
      await (await settled(page.getByRole('button', { name: 'Liste drucken' }).first())).click()
      await untilPrinted(page, 'Mietkonto je Mieter')
      await attached(page.locator('.list-print'), 'Blatt „Mietkonto je Mieter“ im Dokument')
    },
  },
  {
    name: 'ergebnis-je-mieter',
    label: 'Ergebnis je Mieter, dieses Objekt (Seite Berichte)',
    landscape: true,
    // Ein eigenes Objekt mit sehr langem Namen, langen Namen von Mieter und Wohnung (ein Wort ohne Trennstelle), einer
    // Nachzahlung, einem Guthaben und einem Mieter mit Pauschale (ohne Abrechnung): Die Tabelle hat neun Spalten, und
    // die Namen aus den Eingaben gehen durch `softBreak`. Es steht in einem eigenen Objekt, damit die Abrechnung von
    // Lindenweg und Eigentumswohnung bleibt, wie sie ist.
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: `Objekt ${LONG_WORD}`, address: 'Langweg 1, 12345 Musterstadt', flats: [
          { name: `Wohnung ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2020-03-01', prepay: 5000, rent: 61000 },
          { name: 'OG', areaM2: 70, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start: '2021-06-01', prepay: 29000, rent: 57000 },
        ],
      })
      const pause = await api.post(`/api/units${house.q}`, { name: 'DG', areaM2: 50, rooms: 2, floor: 'DG', participates: true })
      await api.post(`/api/tenancies${house.q}`, {
        unitId: pause.id, tenantName: `Pauschal ${LONG_WORD}`, start: '2022-01-01', end: null, personHistory: [{ from: '2022-01-01', persons: 1 }],
        prepayments: [], prepaymentOverrides: {}, costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: '2022-01', monthlyCents: 15000 }], baseRents: [{ from: '2022-01', monthlyCents: 40000 }],
      })
      await api.post(`/api/costItems${house.q}`, { year: stock.YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 240000, key: 'area' })
      ids.ergebnis = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.ergebnis, 'Objekt mit langem Namen')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Ergebnis je Mieter\)/, 'Knopf „Ansehen“ der Kachel „Ergebnis je Mieter“')
      const sheet = await report(page, 'Ergebnis je Mieter')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Ergebnis je Mieter“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Ergebnis je Mieter')
      await attached(page.locator('.list-print'), 'Blatt „Ergebnis je Mieter“ im Dokument')
    },
  },
  {
    name: 'ergebnis-je-mieter-alle',
    label: 'Ergebnis je Mieter, alle Objekte (Seite Berichte)',
    landscape: true,
    async open(page, ids) {
      await chooseProperty(page, ids.haus, 'Lindenweg 12')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Ergebnis je Mieter\)/, 'Knopf „Ansehen“ der Kachel „Ergebnis je Mieter“')
      const sheet = await report(page, 'Ergebnis je Mieter')
      await sheet.getByLabel('Objekte').first().selectOption('all')
      await shown(sheet.getByRole('table', { name: 'Summe je Objekt' }), 'Tabelle „Summe je Objekt“ im Bericht „Ergebnis je Mieter“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Ergebnis je Mieter, alle Objekte')
      await attached(page.locator('.list-print'), 'Blatt „Ergebnis je Mieter“ im Dokument')
    },
  },
  {
    name: 'ergebnis-je-mieter-viele',
    label: 'Ergebnis je Mieter, 40 Mietverhältnisse über mehrere Seiten (Seite Berichte)',
    landscape: true,
    // Ein Objekt mit 40 Mietverhältnissen: Die Tabelle läuft über mehrere Seiten. Überschrift und Zeitraum des Objekts
    // bleiben bei der ersten Zeile (kein Kopf allein am Seitenfuß), der Tabellenkopf wiederholt sich je Seite.
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: 'Hochhaus Vielzahl 40', address: 'Hochstraße 40, 12345 Musterstadt',
        flats: Array.from({ length: 40 }, (_, i) => ({ name: `WE ${i + 1}`, areaM2: 40 + (i % 7) * 5, floor: `${i % 10}. OG`, tenant: `Mieter Nummer ${i + 1} Beispielname`, start: '2021-03-01', prepay: 8000 + (i % 9) * 1500, rent: 40000 })),
      })
      await api.post(`/api/costItems${house.q}`, { year: stock.YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 960000, key: 'area' })
      ids.vielzahl = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.vielzahl, 'Hochhaus Vielzahl 40')
      await navigate(page, 'Berichte')
      await clickButton(page, /^Ansehen \(Ergebnis je Mieter\)/, 'Knopf „Ansehen“ der Kachel „Ergebnis je Mieter“')
      const sheet = await report(page, 'Ergebnis je Mieter')
      await shown(sheet.locator('table').first(), 'Tabelle im Bericht „Ergebnis je Mieter“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Ergebnis je Mieter, 40 Mietverhältnisse')
      await attached(page.locator('.list-print'), 'Blatt „Ergebnis je Mieter“ im Dokument')
    },
  },
  {
    name: 'mieterhoehung-runde',
    label: 'Runde der Mieterhöhung, A4 quer (Stammdaten, Überblick der Mieterhöhungen)',
    landscape: true,
    // #1154: eine Gruppe aus einem eigenen Haus, die Runde mit langem Namen, ein Schreiben versandt (Frist als Hinweis)
    async setup(api, ids) {
      const house = await createHouse(api, {
        name: `Rundenweg ${LONG_WORD}`, address: 'Rundenweg 5, 12345 Musterstadt', flats: [
          { name: `EG ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2019-01-01', prepay: 10000, rent: 61000 },
          { name: 'OG', areaM2: 80, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start: '2019-01-01', prepay: 90000, rent: 64000 },
        ],
      })
      /** @type {any[]} */
      const tenancies = await api.get(`/api/tenancies${house.q}`)
      for (const t of tenancies) await api.put(`/api/tenancies/${t.id}${house.q}`, { rentKind: 'free', rentIncreaseExcluded: false })
      const shared = { receivedOn: null, allStepsEntered: true, residential: true, noThirdPartyFunds: true, rentCaps: { [house.id]: 'yes' }, comparisonCentsPerM2: 1400 }
      const members = tenancies.map((t) => ({ tenancyId: t.id, features: [], include: true }))
      const letter = { comparables: [1, 2, 3].map((i) => ({ address: `Vergleichsweg ${i}`, location: 'EG', areaM2: 70, centsPerM2: 1400 })), allTenantsNamed: true, extraParagraph: '' }
      const plan = await api.post('/api/rent-increase-group/plan', { shared, members, letter })
      const out = await api.post('/api/rent-increase-group', {
        shared, letter, members: members.map((m, i) => ({ ...m, token: plan.members[i].plan.token })),
        letterByProperty: { [house.id]: { qualifiedSurvey: 'no', qualified: null, severalLandlords: false, allLandlordsNamed: true } },
      })
      const [first] = out.created
      await api.post(`/api/rent-increases/${first.id}/send`, { receivedOn: first.basis.plan.receivedOn, token: first.token })
      await api.put(`/api/rent-increase-rounds/${out.round.id}`, { name: `Runde ${LONG_WORD}` })
      ids.rundenhaus = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.rundenhaus, 'Rundenweg mit langem Namen')
      await navigate(page, 'Stammdaten')
      await (await settled(page.getByRole('tab', { name: 'Mietverhältnisse' }))).click()
      await clickButton(page, 'Mieterhöhungen im Überblick', 'Knopf „Mieterhöhungen im Überblick“')
      await clickButton(await drawer(page, 'Mieterhöhungen im Überblick'), 'Runden ansehen …', 'Knopf „Runden ansehen …“')
      const window = await drawer(page, 'Runden der Mieterhöhung')
      await shown(window.getByRole('table', { name: 'Schreiben der Runde' }), 'Tabelle der Runde')
      await clickButton(window, /drucken$/i, 'Knopf „Drucken“ der Runde')
      await untilPrinted(page, `Runde ${LONG_WORD}`)
      await attached(page.locator('.list-print'), 'Blatt der Runde im Dokument')
    },
  },
  // #1145: die Berichte zu Arbeitsseiten über alle Objekte und je Objekt, mit eigenem Haus: langes Wort in Objekt, Wohnung, Mieter
  // und Kostenart, Beträge im Zehntausenderbereich, eine abgeschlossene Abrechnung mit Nachzahlung und Guthaben.
  ...[
    { name: 'kosten-zum-vorjahr', title: 'Kosten im Überblick und zum Vorjahr' },
    { name: 'nachzahlungen-und-guthaben', title: 'Nachzahlungen und Guthaben je Jahr' },
    { name: 'mieterhoehungen-im-ueberblick', title: 'Mieterhöhungen im Überblick' },
  ].map(({ name, title }) => ({
    name,
    label: `${title}, A4 quer (Seite Berichte)`,
    landscape: true,
    async setup(api, ids, stock) {
      if (ids.berichtshaus) return
      const { YEAR } = stock
      const house = await createHouse(api, {
        name: `Berichtsweg ${LONG_WORD}`, address: 'Berichtsweg 5, 12345 Musterstadt', flats: [
          { name: `EG ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2019-01-01', prepay: 10000, rent: 1061000 },
          { name: 'OG', areaM2: 80, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start: '2019-01-01', prepay: 900000, rent: 64000 },
        ],
      })
      for (const [year, factor] of [[YEAR - 1, 1], [YEAR, 1.4]]) {
        await api.post(`/api/costItems${house.q}`, { year, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: Math.round(3960000 * factor), key: 'area' })
        await api.post(`/api/costItems${house.q}`, { year, category: `Wartung ${LONG_WORD}`, description: 'Aufzug', amountCents: Math.round(1230000 * factor), key: 'area' })
        await api.post(`/api/costItems${house.q}`, { year, category: 'Nicht umlagefähig', description: 'Verwaltung', amountCents: 24000, key: 'area' })
      }
      await api.post(`/api/settlement/${YEAR}/close${house.q}`, {})
      ids.berichtshaus = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.berichtshaus, 'Berichtsweg mit langem Namen')
      await navigate(page, 'Berichte')
      await clickButton(page, `Ansehen (${title})`, `Knopf „Ansehen“ der Kachel „${title}“`)
      const sheet = await report(page, title)
      await shown(sheet.locator('table').first(), `Tabelle im Bericht „${title}“`)
      await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
      await shown(sheet.getByRole('table', { name: 'Summe je Objekt' }), `Tabelle „Summe je Objekt“ im Bericht „${title}“`)
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, title)
      await attached(page.locator('.list-print'), `Blatt „${title}“ im Dokument`)
    },
  })),
  // #1147: Zähler mit langem Wort in Wohnung, Zähler und Mieter, ein Mieterwechsel, Lücken, große Zahlen, Heizkostenverteiler
  {
    name: 'verbrauch-je-wohnung',
    label: 'Verbrauch je Wohnung, A4 quer (Seite Berichte)',
    landscape: true,
    async setup(api, ids, stock) {
      const { YEAR } = stock
      const house = await createHouse(api, {
        name: `Zählerweg ${LONG_WORD}`, address: 'Zählerweg 5, 12345 Musterstadt', flats: [
          { name: `EG ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2019-01-01', prepay: 20000, rent: 61000 },
          { name: 'OG', areaM2: 80, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start: '2019-01-01', prepay: 15000, rent: 64000 },
        ],
      })
      const [first, second] = house.flats
      await api.put(`/api/tenancies/${first.tenancy.id}${house.q}`, { end: `${YEAR}-06-30` })
      const add = async (body, readings) => {
        const m = await api.post(`/api/meters${house.q}`, body)
        for (const [date, value] of readings) await api.post(`/api/readings${house.q}`, { meterId: m.id, date, value })
      }
      const years = (a, b, c) => [[`${YEAR - 2}-12-31`, a], [`${YEAR - 1}-12-31`, b], [`${YEAR}-12-31`, c]]
      await add({ name: `Küche ${LONG_WORD}`, unitId: first.unit.id, type: 'kaltwasser', unit: 'm³' }, years(1000, 1048.333, 1099.875))
      await add({ name: 'Bad', unitId: first.unit.id, type: 'kaltwasser', unit: 'm³' }, [[`${YEAR}-04-30`, 12]])
      await add({ name: 'Bad', unitId: second.unit.id, type: 'kaltwasser', unit: 'm³' }, years(0, 61, 118))
      for (const f of [first, second]) await add({ name: 'Wärmezähler', unitId: f.unit.id, type: 'waerme', unit: 'kWh' }, years(100000, 118345, 131999))
      await add({ name: 'Heizkörper Wohnzimmer', unitId: second.unit.id, type: 'hkv', unit: 'Einheiten', hcaScale: 'unit', ratingFactor: 1.234 }, years(0, 1234, 2100))
      await add({ name: `Hauptzähler ${LONG_WORD}`, unitId: null, type: 'kaltwasser', unit: 'm³' }, years(20000, 20180, 20391))
      ids.zaehlerhaus = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.zaehlerhaus, 'Zählerweg mit langem Namen')
      await navigate(page, 'Berichte')
      await clickButton(page, 'Ansehen (Verbrauch je Wohnung)', 'Knopf „Ansehen“ der Kachel „Verbrauch je Wohnung“')
      const sheet = await report(page, 'Verbrauch je Wohnung')
      await shown(sheet.getByRole('table', { name: 'Kaltwasser' }), 'Tabelle „Kaltwasser“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Verbrauch je Wohnung')
      await attached(page.locator('.list-print'), 'Blatt „Verbrauch je Wohnung“ im Dokument')
    },
  },
  // #1262: alle Objekte in einer Tabelle je Zählerart, mit Marktlokation und den leeren Spalten zum Eintragen (die breiteste Fassung)
  {
    name: 'zaehler-bericht',
    label: 'Zähler, alle Objekte mit Spalten zum Eintragen, A4 quer (Seite Berichte)',
    landscape: true,
    async setup(api, ids, stock) {
      const house = await createHouse(api, {
        name: `Stromweg ${LONG_WORD}`, address: 'Stromweg 5, 12345 Musterstadt', flats: [
          { name: `EG ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: 'Jonas Petersen', start: '2019-01-01', prepay: 20000, rent: 61000 },
        ],
      })
      for (const [name, unitId] of [[`Hausstrom ${LONG_WORD}`, null], [`Strom ${LONG_WORD}`, house.flats[0].unit.id]]) {
        const m = await api.post(`/api/meters${house.q}`, { name, unitId, type: 'strom', unit: 'kWh', meterNumber: `1EMH00${LONG_WORD}`, marketLocation: '41373559241' })
        await api.post(`/api/readings${house.q}`, { meterId: m.id, date: `${stock.YEAR}-12-31`, value: 1234567.891, estimated: true, estimateReason: 'kein Zugang' })
      }
      ids.stromhaus = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.stromhaus, 'Stromweg mit langem Namen')
      await navigate(page, 'Berichte')
      await clickButton(page, 'Ansehen (Zähler)', 'Knopf „Ansehen“ der Kachel „Zähler“')
      const sheet = await report(page, 'Zähler')
      await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
      await (await settled(sheet.getByRole('checkbox', { name: /leere Spalten zum Eintragen/ }))).check()
      await shown(sheet.getByRole('columnheader', { name: 'Objekt', exact: true }).first(), 'Spalte „Objekt“ im Bericht „Zähler“')
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Zähler')
      await attached(page.locator('.list-print td.fill').first(), 'leere Spalte auf dem Blatt „Zähler“')
    },
  },
  {
    name: 'rendite-und-geldfluss',
    label: 'Rendite und Geldfluss, alle Objekte nach Objekt gruppiert, A4 quer (Seite Berichte, #1148)',
    landscape: true,
    // Beträge im Millionenbereich, das lange Wort in Objekt und Mieter (stehen im Hinweis), Kauf im Jahr und ein Haus ohne Kaufpreis
    async setup(api, ids, stock) {
      const start = `${stock.YEAR - 3}-01-01`
      const flat = { name: 'EG', areaM2: 90, floor: 'EG', start, prepay: 20000 }
      const priced = await createHouse(api, { name: `Kaufweg ${LONG_WORD}`, address: 'Kaufweg 1, 12345 Musterstadt', flats: [{ ...flat, tenant: `Familie ${LONG_WORD}`, rent: 1061000 }] })
      await api.put(`/api/properties/${priced.id}`, { purchasePriceCents: 1234567890, purchaseCostsCents: 123456789, ownershipTransferOn: `${stock.YEAR - 2}-05-16` })
      // Schritt 2: Zahlungen und Kosten im Millionenbereich über vier Jahre, Zinsen, Rücklage und eine Zahlung vor dem Kauf
      const tenant = (await api.get(`/api/tenancies?property=${priced.id}`))[0].id
      for (let y = stock.YEAR - 2; y <= stock.YEAR; y++) {
        for (const day of [`${y}-02-03`, `${y}-08-03`]) await api.post('/api/payments', { tenancyId: tenant, date: day, amountCents: 234567890 })
        const cost = (category, description, amountCents) => api.post('/api/costitems', { propertyId: priced.id, period: `${y}-01`, category, description, amountCents, key: 'area' })
        await cost('Nicht umlagefähig', `Dachsanierung ${LONG_WORD}`, 123456789)
        await cost('Nicht umlagefähig', `Darlehenszinsen ${LONG_WORD}`, 98765432)
        await cost('Zuführung Erhaltungsrücklage', 'Zuführung zur Rücklage', 45678901)
      }
      // Schritt 4: zwei Darlehen mit privatem Rest, Sondertilgung, Zuschuss und fehlendem Jahreswert, je Jahr eine zugeordnete Position
      const q = `?property=${priced.id}`
      const items = (await api.get(`/api/costItems${q}`)).filter((c) => c.description.startsWith('Darlehenszinsen'))
      for (const [i, label] of [`Kaufdarlehen ${LONG_WORD}`, 'Förderdarlehen'].entries()) {
        const loan = await api.post(`/api/loans${q}`, { label, amountCents: 900000000, paidOutOn: `${stock.YEAR - 2}-05-16`, splits: [{ validFrom: null, parts: [{ propertyId: priced.id, unitId: null, amountCents: 800000000 }] }],
          // Schritt 5: das fehlende Jahr des zweiten wird geschätzt
          ...(i === 1 ? { terms: [{ validFrom: null, rateMilli: 3000, paymentCents: 5000000, repaymentKind: 'annuity', fixedUntil: `${stock.YEAR + 4}-06-30` }] } : {}) })
        for (let y = stock.YEAR - 2; y <= stock.YEAR - i; y++) await api.put(`/api/loans/${loan.id}/years/${y}${q}`, { interestCents: 98765432, principalCents: 45678901 })
        await api.post(`/api/loans/${loan.id}/repayments${q}`, { kind: i === 0 ? 'extra' : 'grant', date: `${stock.YEAR - 1}-06-30`, amountCents: 12345678 })
        if (i === 0) for (const [n, c] of items.slice(0, 2).entries()) await api.put(`/api/costItems/${c.id}/financing${q}`, { decision: n === 0 ? 'interest' : 'other', loanId: loan.id })
      }
      // Vor dem Übergang bezahlt: eigenes Jahr und eigene Liste
      await api.post('/api/costitems', { propertyId: priced.id, period: `${stock.YEAR - 3}-01`, category: 'Nicht umlagefähig', description: `Renovierung ${LONG_WORD}`, amountCents: 87654321, key: 'area' })
      const plain = await createHouse(api, { name: `Erbweg ${LONG_WORD}`, address: 'Erbweg 1, 12345 Musterstadt', flats: [{ ...flat, tenant: 'Jonas Petersen', rent: 64000 }] })
      Object.assign(ids, { kaufhaus: priced.id, erbhaus: plain.id })
    },
    async open(page, ids) {
      await chooseProperty(page, ids.kaufhaus, 'Kaufweg')
      await navigate(page, 'Berichte')
      await clickButton(page, 'Ansehen (Rendite und Geldfluss)', 'Knopf „Ansehen“ der Kachel „Rendite und Geldfluss“')
      const sheet = await report(page, 'Rendite und Geldfluss')
      await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
      await shown(sheet.getByRole('table', { name: /Alle Objekte/ }), 'Tabelle im Bericht „Rendite und Geldfluss“')
      await (await settled(sheet.getByRole('checkbox', { name: 'Darlehen: Jahre ohne Bankwert schätzen' }))).check()
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Rendite und Geldfluss')
      await attached(page.locator('.list-print'), 'Blatt „Rendite und Geldfluss“ im Dokument')
    },
  },
  {
    // Dasselbe Haus allein: so druckt es, wer ein Objekt hat
    name: 'rendite-und-geldfluss-objekt',
    label: 'Rendite und Geldfluss, ein Objekt mit zwei Darlehen, A4 quer (Seite Berichte, #1148)',
    landscape: true,
    async open(page, ids) {
      await chooseProperty(page, ids.kaufhaus, 'Kaufweg')
      await navigate(page, 'Berichte')
      await clickButton(page, 'Ansehen (Rendite und Geldfluss)', 'Knopf „Ansehen“ der Kachel „Rendite und Geldfluss“')
      const sheet = await report(page, 'Rendite und Geldfluss')
      await shown(sheet.getByRole('table', { name: /Kaufweg/ }), 'Tabelle im Bericht „Rendite und Geldfluss“')
      await (await settled(sheet.getByRole('checkbox', { name: 'Darlehen: Jahre ohne Bankwert schätzen' }))).check()
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, 'Rendite und Geldfluss')
      await attached(page.locator('.list-print'), 'Blatt „Rendite und Geldfluss“ im Dokument')
    },
  },
  // Dasselbe zu Miete und Kaution: ein eigenes Haus mit Rückstand aus zwei Jahren, gestundeten Raten, einem Schaden und Kautionen im
  // Zehntausenderbereich, eine davon nach dem Auszug noch nicht abgerechnet.
  ...[
    { name: 'offene-posten-kurz', title: 'Offene Posten' },
    { name: 'offene-posten', title: 'Offene Posten', details: /^Einzelne Posten zeigen/ },
    { name: 'mieteinnahmen-kurz', title: 'Mieteinnahmen' },
    { name: 'mieteinnahmen', title: 'Mieteinnahmen', details: /^Monate zeigen/ },
    { name: 'mieteinnahmen-jahre', title: 'Mieteinnahmen', span: true },
    { name: 'objektvergleich', title: 'Objektvergleich', loading: true },
    { name: 'kautionen-bericht', title: 'Kautionen' },
  ].map(({ name, title, details = null, span = false, loading = false }) => ({
    name,
    label: `${title}${name.endsWith('-kurz') ? ', Kurzfassung' : span ? ', fünf Jahre' : ''}, A4 quer (Seite Berichte)`,
    landscape: true,
    async setup(api, ids) {
      if (ids.zahlungshaus) return
      const today = new Date().toISOString().slice(0, 10)
      const now = Number(today.slice(0, 4))
      const house = await createHouse(api, {
        name: `Zahlweg ${LONG_WORD}`, address: 'Zahlweg 5, 12345 Musterstadt', flats: [
          { name: `EG ${LONG_WORD}`, areaM2: 70, floor: 'EG', tenant: `Familie ${LONG_WORD}`, start: '2019-01-01', prepay: 200000, rent: 1061000 },
          { name: 'OG', areaM2: 80, floor: '1. OG', tenant: 'Merve Aksoy-Richter', start: '2019-01-01', prepay: 15000, rent: 64000 },
          { name: 'DG', areaM2: 50, floor: 'DG', tenant: 'Jonas Petersen', start: '2019-01-01', prepay: 9000, rent: 52000 },
        ],
      })
      const [late, plan, gone] = house.flats.map((f) => f.tenancy)
      const pay = (tenancy, date, amountCents) => api.post(`/api/payments${house.q}`, { tenancyId: tenancy.id, date, amountCents, kind: 'rent', note: null })
      await pay(late, `${now - 1}-11-03`, 1261000)
      await pay(late, `${now}-01-03`, 700000)
      await pay(plan, `${now}-01-03`, 40000)
      await pay(gone, `${now - 1}-10-03`, 61000)
      // Der Stellplatz als eigener Posten (#1253): „davon Stellplatz“ unter dem Vereinbarten
      await api.put(`/api/tenancies/${late.id}${house.q}`, { depositCents: 3183000, depositForm: 'account', parking: 'separate', parkingRents: [{ from: '2019-01', monthlyCents: 1250000 }] })
      await api.put(`/api/tenancies/${plan.id}${house.q}`, { depositCents: 192000, depositForm: 'pledged', depositStatus: 'erhalten' })
      await api.put(`/api/tenancies/${gone.id}${house.q}`, { end: `${now - 1}-11-30`, depositCents: 156000, depositForm: 'account' })
      await api.post(`/api/deposit-entries${house.q}`, { tenancyId: late.id, date: '2019-01-05', kind: 'received', amountCents: 2122000 })
      await api.post(`/api/deposit-entries${house.q}`, { tenancyId: gone.id, date: '2019-01-05', kind: 'received', amountCents: 156000 })
      await api.post(`/api/deposit-entries${house.q}`, { tenancyId: gone.id, date: `${now - 1}-11-30`, kind: 'interest', amountCents: 1234 })
      await api.post(`/api/tenant-claims${house.q}`, { tenancyId: late.id, kind: 'damage', date: `${now}-01-15`, amountCents: 1234500, reason: `Brandfleck ${LONG_WORD}` })
      /** @type {{ months: { month: string, cents: number }[] }} */
      const options = await api.get(`/api/installment-plans/options?tenancyId=${plan.id}&property=${house.id}`)
      if (options.months.length > 0) {
        const total = options.months.reduce((a, m) => a + m.cents, 0)
        const rates = Array.from({ length: 6 }, (_, k) => ({ dueOn: `${now + 1}-${String(k + 1).padStart(2, '0')}-01`, cents: k < 5 ? Math.floor(total / 6) : total - Math.floor(total / 6) * 5 }))
        await api.post(`/api/installment-plans${house.q}`, { tenancyId: plan.id, subject: 'arrears', months: options.months, agreedOn: today, rates })
      }
      ids.zahlungshaus = house.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.zahlungshaus, 'Zahlweg mit langem Namen')
      await navigate(page, 'Berichte')
      await clickButton(page, `Ansehen (${title})`, `Knopf „Ansehen“ der Kachel „${title}“`)
      const sheet = await report(page, title)
      await shown(sheet.locator('table').first(), `Tabelle im Bericht „${title}“`)
      await sheet.getByRole('combobox', { name: 'Objekte' }).selectOption('all')
      // Der Vergleich ist eine einzige Tabelle; gedruckt wird erst, wenn jede Spalte geladen ist
      if (loading) await sheet.getByText('wird geladen').first().waitFor({ state: 'detached', timeout: 120_000 })
      else await shown(sheet.getByRole('table', { name: 'Summe je Objekt' }), `Tabelle „Summe je Objekt“ im Bericht „${title}“`)
      if (span) { await sheet.getByRole('combobox', { name: 'Kalenderjahr' }).selectOption('last'); await shown(sheet.getByRole('table', { name: 'Je Jahr' }), 'Tabelle „Je Jahr“') }
      if (details) await (await settled(sheet.getByRole('checkbox', { name: details }))).check()
      await clickButton(sheet, /Drucken$/, 'Knopf „Drucken“ im Bericht')
      await untilPrinted(page, title)
      await attached(page.locator('.list-print'), `Blatt „${title}“ im Dokument`)
    },
  })),
  {
    name: 'zahlungserinnerung',
    label: 'Zahlungserinnerung zu einer offenen Nachzahlung (Seite Mietkonto, #763)',
    // Ein eigenes Objekt mit einem ausgezogenen Mieter: Abrechnung abgeschlossen und am letzten Tag des Zeitraums versandt
    // (so steht der Posten im Mietkonto des Abrechnungsjahres, das die Seite vorgibt), eine Teilzahlung im Folgejahr. Lange
    // Namen aus den Eingaben (Mieter, Wohnung, Anschrift) gehen durch Briefkopf und Tabelle.
    async setup(api, ids, stock) {
      const { YEAR } = stock
      const property = await api.post('/api/properties', { name: 'Buchenweg 1', kind: 'mfh', address: 'Buchenweg 1, 12345 Musterstadt' })
      const q = `?property=${property.id}`
      const unit = await api.post(`/api/units${q}`, { name: `Wohnung ${LONG_WORD}`, areaM2: 60, rooms: 2, floor: 'EG', participates: true })
      const other = await api.post(`/api/units${q}`, { name: 'OG', areaM2: 60, rooms: 2, floor: '1. OG', participates: true })
      const tenancy = await api.post(`/api/tenancies${q}`, {
        unitId: unit.id, tenantName: `Familie ${LONG_WORD}`, start: '2019-01-01', end: `${YEAR}-06-30`, personHistory: [{ from: '2019-01-01', persons: 2 }],
        prepayments: [{ from: '2019-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2019-01', monthlyCents: 50000 }],
        correspondenceAddress: `Neue Straße 1\n12345 ${LONG_WORD}`,
      })
      await api.post(`/api/tenancies${q}`, {
        unitId: other.id, tenantName: 'Ole Neumann', start: '2019-01-01', end: null, personHistory: [{ from: '2019-01-01', persons: 1 }],
        // ein Guthaben: keine Erinnerung, nur die Nachzahlung des Ausgezogenen hat den Knopf
        prepayments: [{ from: '2019-01', monthlyCents: 30000 }], prepaymentOverrides: {}, baseRents: [{ from: '2019-01', monthlyCents: 50000 }],
      })
      await api.post(`/api/costItems${q}`, { year: YEAR, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 360000, key: 'area' })
      await api.post(`/api/settlement/${YEAR}/close${q}`, {})
      await api.put(`/api/settlement/${YEAR}/close${q}`, { sentAt: `${YEAR}-12-31` })
      await api.post(`/api/payments${q}`, { tenancyId: tenancy.id, date: `${YEAR + 1}-01-15`, amountCents: 10000, kind: 'settlement' })
      ids.buchenweg = property.id
    },
    async open(page, ids) {
      await chooseProperty(page, ids.buchenweg, 'Buchenweg 1')
      await navigate(page, 'Mietkonto')
      // Der Knopf am Posten, nicht der gleichnamige an der Karte des Mieters darüber
      const statements = page.getByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
      await clickButton(statements, 'Zahlungserinnerung', 'Knopf „Zahlungserinnerung drucken …“ am Posten')
      const sheet = await drawer(page, 'Zahlungserinnerung an')
      await clickButton(sheet, /^Drucken$/, 'Knopf „Drucken“ im Fenster')
      await untilPrinted(page, 'Zahlungserinnerung')
      await attached(page.locator('.reminder-print .letter'), 'Zahlungserinnerung im Dokument')
    },
  },
]

// ---------- Allein aufgerufen: jede Ansicht öffnen und messen ----------

// Läuft in der Seite: alles Sichtbare, das hinausragt (auch print-width-check.mjs misst hiermit)
export function overflowingElements(limit) {
  // Die Skripte kennen die Typen des DOM nicht (wie safari-print-check.mjs)
  const win = /** @type {any} */ (globalThis)
  const document = win.document
  // Wie weit ein Element im Druck reicht; null, wenn es nicht gedruckt wird. Text, der aus seinem Block ragt, macht dessen
  // Box nicht breiter, nur seinen Inhalt (scrollWidth).
  const reach = (el) => {
    const style = win.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return null
    const r = el.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return null
    return { left: r.left, right: style.overflowX === 'visible' ? Math.max(r.right, r.left + el.scrollWidth) : r.right }
  }
  const outside = (x) => x !== null && (x.right > limit + 0.5 || x.left < -0.5)
  const found = []
  for (const el of document.querySelectorAll('body *')) {
    const x = reach(el)
    if (!outside(x)) continue
    // Nur das innerste Element nennen: ragt ein Kind hinaus, ist das Elternteil meist nur deshalb so breit
    if ([...el.children].some((c) => outside(reach(c)))) continue
    found.push({ tag: el.tagName.toLowerCase(), cls: String(el.className), right: Math.round(/** @type {any} */ (x).right), text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) })
  }
  // #791: Eine Tabelle mit fester Spaltenbreite wird nicht breiter, ihr Inhalt ragt dann über die Spalte in die nächste
  // (Kopfzelle „Vorauszahlungen“ in „Ergebnis je Mieter“). Jede gedruckte Zelle, deren Inhalt breiter ist als sie selbst.
  for (const el of document.querySelectorAll('body th, body td')) {
    const style = win.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.overflowX !== 'visible') continue
    if (el.getBoundingClientRect().width === 0 || el.scrollWidth <= el.clientWidth + 1) continue
    found.push({ tag: el.tagName.toLowerCase(), cls: `${String(el.className)} (ragt aus der Zelle)`.trim(), right: Math.round(el.getBoundingClientRect().left + el.scrollWidth), text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) })
  }
  return { documentWidth: document.documentElement.scrollWidth, found }
}

async function pageCount(file) {
  const pdfjs = await import(pathToFileURL(path.join(root, 'client/node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href)
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise
  return doc.numPages
}

async function main() {
  const argv = process.argv.slice(2)
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
  const out = path.resolve(arg('--out') ?? path.join(os.tmpdir(), 'mietfuchs-druckbreite-ansichten'))
  const only = arg('--only')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null
  const views = only ? PRINT_VIEWS.filter((v) => only.includes(v.name)) : PRINT_VIEWS
  if (only && views.length !== only.length) throw new Error(`Unbekannte Ansicht in --only; bekannt: ${PRINT_VIEWS.map((v) => v.name).join(', ')}`)
  fs.mkdirSync(out, { recursive: true })
  // A4 ohne die Ränder von 2 × 12 mm, hoch oder quer (wie printAreaOf in print-width-check.mjs)
  /** @param {PrintView} v */
  const limitOf = (v) => ((v.landscape ? 273 : 186) * 96) / 25.4
  const stock = await import('./demo-stock.mjs')
  const { chromium } = await stock.loadPlaywright()
  const browser = await chromium.launch({ args: ['--lang=de-DE'] })
  /** @type {Awaited<ReturnType<typeof stock.startDemo>> | null} */
  let demo = null
  let failed = 0
  try {
    demo = await stock.startDemo({ pdf: (html) => stock.textPdf(html), prefix: 'mietfuchs-druckansichten-' })
    /** @type {Ids} */
    const ids = { ...demo.ids }
    // Die Setups der gewählten Ansichten, in der Reihenfolge der Liste
    for (const v of views) {
      if (!v.setup) continue
      console.log(`Anlegen für ${v.name} …`)
      await v.setup(demo.api, ids, stock)
    }
    const rows = []
    for (const v of views) {
      const limit = limitOf(v)
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'light' })
      const page = await context.newPage()
      /** @type {string[]} */
      const pageErrors = []
      page.on('pageerror', (e) => pageErrors.push(e.message))
      await page.addInitScript(stubPrint)
      await page.addInitScript((id) => { try { localStorage.setItem('mietfuchs.property', id) } catch { /* ohne Speicher das erste Objekt */ } }, ids.haus)
      const row = { name: v.name, opened: false, width: /** @type {number | null} */ (null), overflow: /** @type {boolean | null} */ (null), pages: /** @type {number | null} */ (null), note: '' }
      try {
        await page.goto(demo.base)
        await page.waitForLoadState('networkidle')
        await v.open(page, ids)
        row.opened = true
        await page.emulateMedia({ media: 'print' })
        await page.setViewportSize({ width: Math.floor(limit), height: 900 })
        await page.waitForTimeout(300)
        const width = await page.evaluate(overflowingElements, limit)
        row.width = width.documentWidth
        row.overflow = width.found.length > 0 || width.documentWidth > limit + 1
        if (row.overflow) {
          const seen = new Set()
          const distinct = width.found.filter((f) => { const k = `${f.tag}.${f.cls}`; if (seen.has(k)) return false; seen.add(k); return true })
          row.note = distinct.slice(0, 4).map((f) => `<${f.tag}${f.cls ? `.${f.cls.split(/\s+/).join('.')}` : ''}> „${f.text}“ bis ${f.right} px`).join('; ')
        }
        const file = path.join(out, `${v.name}.pdf`)
        await page.pdf({ path: file, preferCSSPageSize: true })
        row.pages = await pageCount(file)
      } catch (err) {
        failed += 1
        row.note = err instanceof Error ? err.message.split('\n')[0] : String(err)
        await page.screenshot({ path: path.join(out, `${v.name}-fehler.png`), fullPage: true }).catch(() => {})
      }
      if (pageErrors.length > 0) row.note = [row.note, ...pageErrors.map((e) => `Fehler in der Seite: ${e}`)].filter(Boolean).join('; ')
      rows.push(row)
      const yes = (b) => (b === null ? '–' : b ? 'ja' : 'nein')
      console.log(`${v.name}: geöffnet ${yes(row.opened)}, Breite ${row.width ?? '–'} px, zu breit ${yes(row.overflow)}, ${row.pages ?? '–'} Seiten${row.note ? `; ${row.note}` : ''}`)
      await context.close()
      if (demo.problem()) throw new Error(/** @type {string} */ (demo.problem()))
    }
    const table = ['| Ansicht | geöffnet | Breite im Druck (px) | zu breit | Seiten | Anmerkung |', '|---|---|---|---|---|---|',
      ...rows.map((r) => `| ${r.name} | ${r.opened ? 'ja' : 'nein'} | ${r.width ?? '–'} | ${r.overflow === null ? '–' : r.overflow ? 'ja' : 'nein'} | ${r.pages ?? '–'} | ${r.note.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')} |`)]
    fs.writeFileSync(path.join(out, 'ansichten.md'), `# Druckansichten\n\nSatzspiegel 702 px, bei A4 quer 1031 px.\n\n${table.join('\n')}\n`)
    console.log(`\n${table.join('\n')}\n\nPDFs und Bericht: ${out}`)
  } finally {
    await browser.close()
    await demo?.stop()
  }
  return failed > 0 ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code }, (err) => {
    console.error(err)
    process.exitCode = 2
  })
}
