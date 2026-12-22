// #1174: Die Ampel im Eingang kennt die Heizanlagen des Objekts (db/booking.ts). Ohne sie meldete eine Rechnung über die kurze
// Heizperiode nach einer Umstellung „-67 % gegenüber Vorjahr“.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AssessmentView, HeatingPlant, Property } from '../../shared/types.ts'
import { PDF, type UploadBody, jsonOf, startServer } from '../testing/api.ts'
import { invoice, line, xmlOf } from '../testing/eInvoiceXml.ts'

test('Eingang: nach einer Umstellung der Heizperiode keine Abweichung zum Vorjahr bei der Heizrechnung', async () => {
  const s = await startServer()
  const send = <T>(route: string, method: string, body: unknown) => s.api<T>(route, { method, body: JSON.stringify(body) })
  try {
    const reasonsWith = async (change: boolean): Promise<string> => {
      const property = await send<Property>('/api/properties', 'POST', { name: change ? 'Umgestellt' : 'Unverändert', kind: 'mfh' })
      const at = `?property=${property.id}`
      const { plant } = await send<{ plant: HeatingPlant }>(`/api/heating-plants${at}`, 'POST', { energy: 'gas', method: 'manual', propertyId: property.id })
      if (change) {
        const rules = { startMonth: 1, changes: ['2025-05'] }
        const { token } = await send<{ token: string }>(`/api/heating-plants/${plant.id}/period/preview`, 'POST', { rules })
        await send(`/api/heating-plants/${plant.id}/period`, 'PUT', { rules, answers: { understood: true, token } })
      }
      await send(`/api/costItems${at}`, 'POST', { period: '2024-01', category: 'Heizung und Warmwasser', description: 'Gas 2024', amountCents: 300000, key: 'area', heatingPlantId: plant.id })
      const fd = new FormData()
      fd.append('file', new Blob([`${PDF.toString()}${property.id}`], { type: 'application/pdf' }), 'gas.pdf')
      fd.append('eInvoiceXml', new Blob([xmlOf(invoice({ number: `G-${property.id}`, issueDate: '2025-05-14', periodStart: '2025-01-01', periodEnd: '2025-04-30', deliveryDate: null, lines: [line(84034, 'Gaslieferung Heizung Erdgas')] }))], { type: 'application/xml' }), 'factur-x.xml')
      const upload = await jsonOf<UploadBody>(await fetch(`${s.base}/api/intake${at}`, { method: 'POST', body: fd }))
      const id = upload.assessment?.id ?? assert.fail(JSON.stringify(upload))
      const view = await send<AssessmentView>(`/api/assessments/${id}`, 'PUT', { propertyId: property.id, year: 2025 })
      const gas = view.lines.find((l) => l.category === 'Heizung und Warmwasser') ?? assert.fail(JSON.stringify(view.lines))
      return (gas.suggestion?.reasons ?? []).join(' ')
    }
    assert.match(await reasonsWith(false), /% gegenüber Vorjahr/)
    assert.doesNotMatch(await reasonsWith(true), /gegenüber Vorjahr/)
  } finally {
    s.stop()
  }
})
