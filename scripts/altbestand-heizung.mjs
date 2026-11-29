// Der zweite Bestand für altbestand-fixture.mjs (`--stock heizung`, #759): Heizung mit eingefrorenen Ständen, die
// spätere Jahre lesen. Er entsteht **über die API der alten Version**, wie der Beispielbestand; deshalb steht hier nur,
// was eine veröffentlichte Version (zuerst 0.19.0) über ihre Routen annimmt. Vorlagen waren `ensureUlmenweg` und die
// Ansicht „heizkostenabrechnung“ in scripts/print-width-views.mjs und der Ölkessel aus scripts/perf-stock.mjs, jeweils
// in der Fassung des Tags.
//
//   - „Ulmenhof 7“: Ölheizung mit eigener Heizkostenabrechnung nach Heizkostenverordnung (Wärmezähler je Wohnung,
//     fernablesbar, Stände an jedem Monatsende), Lieferungen mit Menge, CO₂ und Rechnung, Vorrat mit Anfangs- und
//     Endbestand, Betriebsstrom als Abzug vom Allgemeinstrom (Schätzhilfe), Aufteilung der CO₂-Kosten, eine selbst
//     bewohnte Wohnung (Eigenanteil). Das Vorjahr wird abgeschlossen, wieder geöffnet (eine Rechnung berichtigt) und
//     erneut abgeschlossen, also mit Verlauf. Das Abrechnungsjahr bleibt offen und liest aus dem eingefrorenen Vorjahr
//     den Endbestand des Vorrats, den Abzug des Betriebsstroms, die angerechneten Vorauszahlungen und, für eine im
//     Folgejahr bezahlte Rechnung, den Eigenanteil.
//   - „Erlenstraße 9“: Gas über den Messdienst, Heizperiode Mai bis April, getrennt abgerechnet (Weg d), Beträge je
//     Nutzer laut Messdienst und CO₂ mit Abzugszeile; die Heizkostenabrechnung der Heizperiode, die im Vorjahr beginnt,
//     wird für sich abgeschlossen.
//   - „Birkenweg 3“: Gas mit freien Schlüsseln, die Jahresrechnungen des Versorgers laufen von Juli bis Juni (Übertrag
//     in die Heizperiode davor, mit dem Abschluss eingefroren), dazu eine Rechnung samt Storno (als storniert behandelte
//     Lieferung).
//     Das Vorjahr wird abgeschlossen, das Abrechnungsjahr bleibt offen.
//   - Die eigene Heizstaffel deckt am Ulmenhof auch Wasser/Abwasser (#712); das Anschreiben nennt die Anpassung je Teil.
//     Die Betriebskostenabrechnung der Erlenstraße im Vorjahr wird ohne Heizung abgeschlossen (getrennte Heizperioden).
//   - Anschreiben mit Zahlungs-QR-Code: Vermieter, Beispiel-IBAN und „QR-Code zum Bezahlen bei Nachzahlung“ in den
//     Einstellungen; das eingefrorene Anschreiben trägt Verwendungszweck, IBAN und Empfänger.
//
// **Alle Daten sind erfunden** (Musterstadt, die Beispiel-IBAN aus demo-stock.mjs).

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const monthEnd = (year, month) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
const pad = (n) => String(n).padStart(2, '0')

/**
 * Schließt ab wie die Seite: Fragt der Server nach Fehlern oder Lücken, wird bestätigt (Marke) bzw. ohne Schätzung
 * abgeschlossen. Was gefragt wurde, steht im Ergebnis.
 * @param {{ base: string }} api
 * @param {string} url
 * @param {Record<string, unknown>} body
 */
async function close(api, url, body) {
  /** @type {string[]} */
  const asked = []
  let next = { ...body }
  for (let i = 0; i < 4; i++) {
    const res = await fetch(`${api.base}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next) })
    if (res.status === 201) return asked
    /** @type {any} */
    const answer = await res.json().catch(() => ({}))
    if (res.status !== 409 || (!answer.errorToken && !answer.fuelGaps)) throw new Error(`POST ${url}: HTTP ${res.status} ${JSON.stringify(answer).slice(0, 400)}`)
    asked.push(answer.error)
    next = { ...next, ...(answer.errorToken ? { despiteErrors: answer.errorToken } : {}), ...(answer.fuelGaps ? { fuel: 'none' } : {}) }
  }
  throw new Error(`POST ${url}: nach vier Rückfragen nicht abgeschlossen`)
}

/**
 * @param {{ base: string, get: (p: string) => Promise<any>, post: (p: string, b?: unknown) => Promise<any>, put: (p: string, b?: unknown) => Promise<any> }} api
 * @param {{ YEAR: number, PREV: number }} years  das Abrechnungsjahr der Version und das Jahr davor
 * @returns {Promise<{ year: number, extra: string[], notes: string[] }>} das Jahr, das die Fixture vergleicht (das abgeschlossene), die
 *   weiteren Abrufe für expected.json und was der Server beim Abschließen fragte
 */
export async function seedHeating(api, { YEAR, PREV }) {
  /** @type {string[]} */
  const notes = []
  await api.put('/api/settings', {
    landlordName: 'Petra Muster', landlordAddress: 'Musterweg 1, 12345 Musterstadt',
    iban: 'DE02 1203 0000 0000 2020 51', paymentDeadlineDays: 30, updateCheck: 'off', printPaymentQr: true,
  })

  // ---------- Ulmenhof 7: Öl, eigene Heizkostenabrechnung, Vorrat, Betriebsstrom ----------
  const [first] = await api.get('/api/properties')
  const ulmen = await api.put(`/api/properties/${first.id}`, { name: 'Ulmenhof 7', kind: 'mfh', address: 'Ulmenhof 7, 12345 Musterstadt' })
  const A = `?property=${ulmen.id}`
  const unit = (body) => api.post(`/api/units${A}`, { participates: true, ...body })
  const eg = await unit({ name: 'EG', areaM2: 68, rooms: 3, floor: 'EG' })
  const og = await unit({ name: 'OG', areaM2: 74, rooms: 3, floor: '1. OG' })
  const dg = await unit({ name: 'DG (Eigennutzung)', areaM2: 45, rooms: 2, floor: 'DG', participates: false, selfUsed: true, selfPersons: 1 })
  const tenancy = (body) => api.post(`/api/tenancies${A}`, { prepaymentOverrides: {}, end: null, ...body })
  const richter = await tenancy({
    unitId: eg.id, tenantName: 'Paul Richter', start: '2019-03-01', personHistory: [{ from: '2019-03-01', persons: 2 }],
    prepayments: [{ from: '2019-03', monthlyCents: 9000 }], heatingPrepayments: [{ from: '2019-03', monthlyCents: 6000 }], baseRents: [{ from: '2019-03', monthlyCents: 61000 }],
  })
  const aksoy = await tenancy({
    unitId: og.id, tenantName: 'Merve Aksoy', start: '2021-06-01', personHistory: [{ from: '2021-06-01', persons: 1 }],
    prepayments: [{ from: '2021-06', monthlyCents: 11000 }], heatingPrepayments: [{ from: '2021-06', monthlyCents: 8000 }], baseRents: [{ from: '2021-06', monthlyCents: 57000 }],
  })
  // Pünktlich gezahlt, Miete und Vorauszahlung in einer Überweisung. Herr Richter zahlt wenig voraus und bekommt eine
  // Nachzahlung, also ein Anschreiben mit Zahlungs-QR-Code.
  for (const [t, cents] of [[richter, 76000], [aksoy, 76000]]) {
    for (const y of [PREV, YEAR]) for (const m of range(1, 12)) await api.post(`/api/payments${A}`, { tenancyId: t.id, date: `${y}-${pad(m)}-02`, amountCents: cents, kind: 'rent' })
  }

  const { plant } = await api.post(`/api/heating-plants${A}`, { name: 'Ölkessel Keller', energy: 'oil', method: 'manual' })
  // Die zweite Vorauszahlung (eigene Heizstaffel) deckt auch Wasser/Abwasser (#712); das Anschreiben nennt die Anpassung
  // dann je Teil.
  await api.put(`/api/heating-plants/${plant.id}${A}`, { secondPrepaymentCoversWater: true })
  const self = await api.put(`/api/heating-plants/${plant.id}/self`, {
    period: `${PREV}-01`, heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'none', capture: 'heatMeter', dhwHeatMeter: false, totalHeatMeter: false,
  })
  /** @type {any[]} */
  const created = self.created ?? []
  const heatMeters = created.filter((m) => m.unitId && m.type === 'waerme')
  if (heatMeters.length !== 3) throw new Error(`Ulmenhof 7: ${heatMeters.length} Wärmezähler angelegt, erwartet 3: ${JSON.stringify(self).slice(0, 400)}`)
  // Verbrauch je Monat in kWh, Winter mehr als Sommer
  const profile = [1900, 1650, 1300, 800, 420, 160, 110, 110, 300, 820, 1350, 1800]
  for (const [i, meter] of heatMeters.entries()) {
    await api.put(`/api/meters/${meter.id}${A}`, { ...meter, meterNumber: `WMZ-7${i + 1}0`, remoteReadable: true, installedOn: '2022-09-01' })
    const scale = meter.unit === 'MWh' ? 1000 : 1
    const factor = [1, 0.85, 0.6][i] ?? 1
    let value = 21000 + i * 6000
    await api.post(`/api/readings${A}`, { meterId: meter.id, date: `${PREV - 1}-12-31`, value: value / scale })
    for (const y of [PREV, YEAR]) {
      for (const m of range(1, 12)) {
        value += Math.round(profile[m - 1] * factor * (y === YEAR ? 0.95 : 1))
        await api.post(`/api/readings${A}`, { meterId: meter.id, date: monthEnd(y, m), value: value / scale })
      }
    }
  }

  // Lieferungen: Heizöl mit Menge, kg CO₂ und CO₂-Kosten brutto (45 €/t im Vorjahr, 55 €/t im Abrechnungsjahr, je mit
  // 19 % Umsatzsteuer)
  const co2 = (litres, euroPerTonne) => {
    const kg = Math.round(litres * 2.6763 * 10) / 10
    return { emissionsKg: kg, co2CostCents: Math.round(kg / 1000 * euroPerTonne * 119) }
  }
  const delivery = async (label, deliveredAt, quantity, euroPerTonne) => {
    const d = await api.post(`/api/heating-plants/${plant.id}/deliveries`, { label, deliveredAt, quantity, quantityUnit: 'l', ...co2(quantity, euroPerTonne) })
    return d.id ?? d.delivery?.id
  }
  const item = (body) => api.post(`/api/costItems${A}`, { category: 'Heizung und Warmwasser', key: 'heatingSystem', heatingPlantId: plant.id, heatingTarget: 'heating', ...body })
  const prevOil = await delivery(`Heizöl ${PREV}`, `${PREV}-09-16`, 3000, 45)
  await item({ year: PREV, description: `Heizöl ${PREV}`, vendor: 'Heizöl Beispiel GmbH', amountCents: 291000, heatingPart: 'fuel', fuelDeliveryId: prevOil })
  await item({ year: PREV, description: 'Wartung Ölbrenner', vendor: 'Heizungsbau Beispiel GmbH', amountCents: 28900, heatingPart: 'operating' })
  const yearOil = await delivery(`Heizöl ${YEAR}`, `${YEAR}-10-07`, 3200, 55)
  await item({ year: YEAR, description: `Heizöl ${YEAR}`, vendor: 'Heizöl Beispiel GmbH', amountCents: 297600, heatingPart: 'fuel', fuelDeliveryId: yearOil })
  await item({ year: YEAR, description: 'Wartung Ölbrenner', vendor: 'Heizungsbau Beispiel GmbH', amountCents: 29900, heatingPart: 'operating' })

  // Vorrat: Anfangsbestand nur in der ersten Heizperiode (Rechnung aus dem Jahr davor), danach aus dem Endbestand
  await api.put(`/api/heating-plants/${plant.id}/periods/${PREV}-01/stock`, {
    stockUnit: 'l', closingQuantity: 1350, closingMeasuredOn: `${PREV}-12-31`,
    openingQuantity: 1500, openingCostCents: 1500 * 98, ...(() => { const c = co2(1500, 30); return { openingEmissionsKg: c.emissionsKg, openingCo2Cents: c.co2CostCents } })(),
    openingInvoicedBefore2023: false,
  })
  await api.put(`/api/heating-plants/${plant.id}/periods/${YEAR}-01/stock`, { stockUnit: 'l', closingQuantity: 1480, closingMeasuredOn: `${YEAR}-12-31` })

  // Kalte Betriebskosten, der Allgemeinstrom mit dem Betriebsstrom der Heizung als Abzug (Schätzhilfe)
  const cold = (year, category, description, amountCents, key, extra = {}) => api.post(`/api/costItems${A}`, { year, category, description, amountCents, key, ...extra })
  for (const y of [PREV, YEAR]) {
    await cold(y, 'Grundsteuer', `Grundsteuer ${y}`, 61200, 'area')
    await cold(y, 'Wasser/Abwasser', `Frisch- und Abwasser ${y}`, 84600, 'persons')
    await cold(y, 'Müllabfuhr', `Abfallgebühren ${y}`, 43800, 'persons')
    const strom = await cold(y, 'Beleuchtung/Allgemeinstrom', `Allgemeinstrom ${y}`, y === PREV ? 98000 : 102400, 'area')
    // Beide Positionen wie das Kostenformular sie anlegt. Die Schätzhilfe (POST …/operating-power) lehnt in 0.19.0 eine
    // eigene Heizkostenabrechnung ohne zentrales Warmwasser ab: Sie legt die Heizposition mit `heatingTarget: 'both'` an.
    const basis = 'Umwälzpumpe: 45 W × 24 h × 230 Tage = 248,4 kWh; Ölbrenner: 120 W × 6 h × 230 Tage = 165,6 kWh; zusammen 414 kWh von 2.600 kWh der Stromrechnung'
    const cents = Math.round((414 / 2600) * (y === PREV ? 98000 : 102400))
    const heatingPower = await item({ year: y, description: 'Betriebsstrom Heizung (geschätzt)', amountCents: cents, heatingPart: 'operating', operatingPower: 'included', operatingPowerBasis: basis })
    await cold(y, 'Beleuchtung/Allgemeinstrom', 'Abzug Betriebsstrom Heizung (geschätzt)', -cents, 'area', {
      operatingPower: 'deduction', operatingPowerBasis: basis, operatingPowerGeneralId: strom.id, operatingPowerItemId: heatingPower.id,
    })
  }
  // Im Folgejahr bezahlt: Die Steuer des Abrechnungsjahrs nimmt ihren Eigenanteil aus dem eingefrorenen Vorjahr.
  const insurance = await cold(PREV, 'Sach- und Haftpflichtversicherung', `Wohngebäudeversicherung ${PREV}`, 51600, 'area', { paidOn: `${YEAR}-01-14`, confirmPaidOn: true })

  // Abschließen, wieder öffnen, berichtigen, erneut abschließen
  notes.push(...await close(api, `/api/settlement/${PREV}/close${A}`, { sentAt: `${YEAR}-03-10` }))
  const reopened = await fetch(`${api.base}/api/settlement/${PREV}/close${A}`, { method: 'DELETE' })
  if (!reopened.ok) throw new Error(`Wiederöffnen: HTTP ${reopened.status} ${await reopened.text()}`)
  await api.put(`/api/costItems/${insurance.id}${A}`, { amountCents: 52900, description: `Wohngebäudeversicherung ${PREV} (berichtigt)` })
  notes.push(...await close(api, `/api/settlement/${PREV}/close${A}`, { sentAt: `${YEAR}-03-24` }))

  // ---------- Erlenstraße 9: Messdienst, Heizperiode Mai bis April, getrennt (Weg d), CO₂ ----------
  const erlen = await api.post('/api/properties', { name: 'Erlenstraße 9', kind: 'mfh', address: 'Erlenstraße 9, 12345 Musterstadt' })
  const B = `?property=${erlen.id}`
  const left = await api.post(`/api/units${B}`, { name: 'Wohnung links', areaM2: 82, rooms: 3, floor: 'EG', participates: true })
  const right = await api.post(`/api/units${B}`, { name: 'Wohnung rechts', areaM2: 77, rooms: 3, floor: 'EG', participates: true })
  const lorenz = await api.post(`/api/tenancies${B}`, {
    unitId: left.id, tenantName: 'Sabine Lorenz', start: '2019-10-01', end: null, personHistory: [{ from: '2019-10-01', persons: 2 }],
    prepayments: [{ from: '2019-10', monthlyCents: 26000 }], prepaymentOverrides: {}, baseRents: [{ from: '2019-10', monthlyCents: 72000 }],
  })
  const brandt = await api.post(`/api/tenancies${B}`, {
    unitId: right.id, tenantName: 'Tobias Brandt', start: '2022-02-01', end: null, personHistory: [{ from: '2022-02-01', persons: 1 }],
    prepayments: [{ from: '2022-02', monthlyCents: 24000 }], prepaymentOverrides: {}, baseRents: [{ from: '2022-02', monthlyCents: 69000 }],
  })
  const { plant: gas } = await api.post(`/api/heating-plants${B}`, { name: 'Gastherme', energy: 'gas', method: 'service' })
  const rules = { startMonth: 5, changes: [] }
  const period = await api.post(`/api/heating-plants/${gas.id}/period/preview`, { rules })
  await api.put(`/api/heating-plants/${gas.id}/period`, { rules, answers: { understood: true, token: period.token } })
  const separate = { separate: true, month: `${PREV - 1}-05` }
  const preview = await api.post(`/api/heating-plants/${gas.id}/separate/preview`, separate)
  // Die Heizanteile der Vorauszahlungen, wie die Vorschau sie vorbelegt
  // Je Stufe der Vorauszahlung 90 € für Heizung und Warmwasser
  const steps = Object.fromEntries((preview.steps ?? []).map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 9000]))]))
  await api.put(`/api/heating-plants/${gas.id}/separate`, { ...separate, answers: { understood: true, steps, token: preview.token } })
  for (const [t, cents] of [[lorenz, 98000], [brandt, 93000]]) {
    for (const y of [PREV, YEAR]) for (const m of range(1, 12)) await api.post(`/api/payments${B}`, { tenancyId: t.id, date: `${y}-${pad(m)}-01`, amountCents: cents, kind: 'rent' })
  }
  // Die Gasrechnung der Heizperiode für den CO₂-Ausweis (Energie und kg; den Betrag rechnet der Messdienst ab)
  await api.post(`/api/heating-plants/${gas.id}/deliveries`, {
    label: `Erdgas ${PREV}/${YEAR}`, invoiceFrom: `${PREV}-05-01`, invoiceTo: `${YEAR}-04-30`, invoiceDate: `${YEAR}-05-20`, energyKwh: 38000, gasBasis: 'hs', emissionsKg: 6893, co2CostCents: 45116,
  })
  // Laut Messdienst: Heizkosten je Nutzer, dazu der CO₂-Anteil des Vermieters als Abzugszeile
  const users = { [lorenz.id]: 118450, [brandt.id]: 104320 }
  // 6.893 kg auf 159 m² sind 43,4 kg je m²: Stufe 42 bis unter 47, der Vermieter trägt 70 % von 451,16 €
  const landlordCo2 = 31581
  const served = Object.values(users).reduce((a, b) => a + b, 0)
  await api.post(`/api/costItems${B}`, {
    period: `${PREV}-05`, category: 'Heizung und Warmwasser', description: `Heizkostenabrechnung Messdienst ${PREV}/${YEAR}`, vendor: 'Messdienst Beispiel',
    amountCents: served + landlordCo2, key: 'amounts', tenancyAmounts: users, heatingPlantId: gas.id, taxYear: YEAR,
  })
  await api.put(`/api/heating-plants/${gas.id}/periods/${PREV}-05/co2`, {
    method: 'serviceDeducted', serviceUsersTotalCents: served, serviceLandlordCents: landlordCo2, serviceUnitsCount: 2,
    serviceEmissionsKg: 6893, serviceAreaM2: 159, serviceKgPerM2: 43.4, serviceLandlordPermille: 700, serviceTotalCents: 45116,
  })
  notes.push(...await close(api, `/api/heating-settlement/${gas.id}/${PREV}-05/close${B}`, { sentAt: `${YEAR}-07-01` }))
  for (const y of [PREV, YEAR]) await api.post(`/api/costItems${B}`, { year: y, category: 'Grundsteuer', description: `Grundsteuer ${y}`, amountCents: 58400, key: 'area' })
  // Die Betriebskostenabrechnung des Vorjahrs ohne Heizung (sie geht getrennt): eingefroren mit den getrennten Heizperioden
  notes.push(...await close(api, `/api/settlement/${PREV}/close${B}`, { sentAt: `${YEAR}-04-02` }))

  // ---------- Birkenweg 3: Gas mit freien Schlüsseln, Rechnung über die Jahresgrenze, eine stornierte ----------
  const birke = await api.post('/api/properties', { name: 'Birkenweg 3', kind: 'mfh', address: 'Birkenweg 3, 12345 Musterstadt' })
  const C = `?property=${birke.id}`
  const up = await api.post(`/api/units${C}`, { name: 'oben', areaM2: 64, rooms: 2, floor: '1. OG', participates: true })
  const down = await api.post(`/api/units${C}`, { name: 'unten', areaM2: 71, rooms: 3, floor: 'EG', participates: true })
  const wolf = await api.post(`/api/tenancies${C}`, {
    unitId: up.id, tenantName: 'Jana Wolf', start: '2020-08-01', end: null, personHistory: [{ from: '2020-08-01', persons: 1 }],
    prepayments: [{ from: '2020-08', monthlyCents: 17000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-08', monthlyCents: 54000 }],
  })
  const kaya = await api.post(`/api/tenancies${C}`, {
    unitId: down.id, tenantName: 'Deniz Kaya', start: '2018-04-01', end: null, personHistory: [{ from: '2018-04-01', persons: 3 }],
    prepayments: [{ from: '2018-04', monthlyCents: 21000 }], prepaymentOverrides: {}, baseRents: [{ from: '2018-04', monthlyCents: 63000 }],
  })
  for (const [t, cents] of [[wolf, 71000], [kaya, 84000]]) {
    for (const y of [PREV, YEAR]) for (const m of range(1, 12)) await api.post(`/api/payments${C}`, { tenancyId: t.id, date: `${y}-${pad(m)}-03`, amountCents: cents, kind: 'rent' })
  }
  const { plant: therme } = await api.post(`/api/heating-plants${C}`, { name: 'Gasbrennwerttherme', energy: 'gas', method: 'manual' })
  const gasItem = (body) => api.post(`/api/costItems${C}`, { category: 'Heizung und Warmwasser', key: 'area', heatingPlantId: therme.id, heatingPart: 'fuel', ...body })
  // Die Jahresrechnungen des Versorgers laufen von Juli bis Juni und gehören in die Heizperiode, in der sie enden; den Teil
  // davor bucht Mietfuchs hinüber. Die Rechnung, die im Abrechnungsjahr endet, trägt so einen Teil ins Vorjahr, und der
  // Abschluss des Vorjahrs friert diesen Übertrag ein; das offene Abrechnungsjahr liest ihn von dort.
  const span = await api.post(`/api/heating-plants/${therme.id}/deliveries`, {
    label: `Erdgas ${PREV}/${YEAR}`, invoiceFrom: `${PREV}-07-01`, invoiceTo: `${YEAR}-06-30`, invoiceDate: `${YEAR}-07-15`, energyKwh: 21000, gasBasis: 'hs', emissionsKg: 3809, co2CostCents: 24930,
  })
  await gasItem({ year: YEAR, description: `Erdgas ${PREV}/${YEAR}`, vendor: 'Energieversorgung Musterstadt', amountCents: 214800, fuelDeliveryId: span.id ?? span.delivery?.id })
  const before = await api.post(`/api/heating-plants/${therme.id}/deliveries`, {
    label: `Erdgas ${PREV - 1}/${PREV}`, invoiceFrom: `${PREV - 1}-07-01`, invoiceTo: `${PREV}-06-30`, invoiceDate: `${PREV}-07-12`, energyKwh: 22400, gasBasis: 'hs', emissionsKg: 4063, co2CostCents: 21760,
  })
  await gasItem({ year: PREV, description: `Erdgas ${PREV - 1}/${PREV}`, vendor: 'Energieversorgung Musterstadt', amountCents: 206400, fuelDeliveryId: before.id ?? before.delivery?.id })
  // Eine Rechnung, die der Versorger vollständig storniert hat: Rechnung und Gutschrift heben sich auf.
  const cancelled = await api.post(`/api/heating-plants/${therme.id}/deliveries`, {
    label: `Erdgas Abschlussrechnung ${PREV} (storniert)`, invoiceFrom: `${PREV}-01-01`, invoiceTo: `${PREV}-03-31`, invoiceDate: `${PREV}-04-10`, energyKwh: 7800, gasBasis: 'hs', emissionsKg: 1415, co2CostCents: 7570,
  })
  const cancelledId = cancelled.id ?? cancelled.delivery?.id
  await gasItem({ year: PREV, description: `Erdgas Abschlussrechnung ${PREV}`, vendor: 'Energieversorgung Musterstadt', amountCents: 79600, fuelDeliveryId: cancelledId })
  await gasItem({ year: PREV, description: `Storno Erdgas Abschlussrechnung ${PREV}`, vendor: 'Energieversorgung Musterstadt', amountCents: -79600, fuelDeliveryId: cancelledId })
  await api.post(`/api/costItems${C}`, { year: PREV, category: 'Heizung und Warmwasser', description: 'Wartung Gastherme', amountCents: 18900, key: 'area', heatingPlantId: therme.id, heatingPart: 'operating' })
  await api.post(`/api/costItems${C}`, { year: YEAR, category: 'Heizung und Warmwasser', description: 'Wartung Gastherme', amountCents: 19400, key: 'area', heatingPlantId: therme.id, heatingPart: 'operating' })
  for (const y of [PREV, YEAR]) await api.post(`/api/costItems${C}`, { year: y, category: 'Grundsteuer', description: `Grundsteuer ${y}`, amountCents: 47300, key: 'area' })
  notes.push(...await close(api, `/api/settlement/${PREV}/close${C}`, { sentAt: `${YEAR}-03-31` }))

  return {
    year: PREV,
    extra: [
      ...[A, B, C].flatMap((q) => [`/api/settlement/${YEAR}${q}`, `/api/consumption/${YEAR}${q}`, `/api/rentledger/${YEAR}${q}`, `/api/taxreport/${YEAR}${q}`, `/api/heating-settlements${q}`]),
      `/api/settlement/${PREV}/history${A}`,
      `/api/heating-settlement/${gas.id}/${PREV}-05${B}`,
      `/api/heating-plants/${plant.id}/periods?period=${YEAR}`,
      `/api/heating-plants/${therme.id}/periods?period=${YEAR}`,
    ],
    notes,
  }
}
