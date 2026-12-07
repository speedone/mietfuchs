// Lesbare Fassung einer ausgestellten Rechnung (#316, Plan S1-7.1, E8). Der Server stellt die Rechnung beim Abschluss aus
// und legt die E-Rechnung (XML) ab; die PDF setzt der Browser wie bei einer E-Rechnung im Belegordner (eInvoicePdf.ts),
// und zwar aus der zurückgelesenen XML, nicht aus den Zahlen der Seite. Eine Rechnung bis 250,00 € ohne E-Rechnung
// (§ 33 UStDV) entsteht aus dem gespeicherten Modell; dann ist die PDF die Rechnung selbst. Abgelegt wird sie einmal und
// gesperrt wie die Rechnung (`POST /api/invoices/:number/pdf`).
import { appFetch } from './access'
import { api } from './api'
import { eInvoicePdf } from './eInvoicePdf'
import type { EInvoiceView, Statement } from './types'

// Antwort von `GET /api/invoices/:number/model` (das Modell selbst bleibt beim Server). `intact`: das Modell im Archiv
// passt zu seinem Fingerabdruck; `hasPdf`: die lesbare Fassung ist schon abgelegt.
export type InvoiceModelResponse = { number: string; eInvoice: boolean; intact: boolean; hasPdf: boolean; view: EInvoiceView }

export function invoicePdfFooter(r: Pick<InvoiceModelResponse, 'number' | 'eInvoice'>): string {
  return r.eInvoice ? `Lesbare Darstellung der E-Rechnung Nr. ${r.number}; maßgeblich ist die XML-Datei.` : `Rechnung Nr. ${r.number}`
}

export async function invoicePdf(r: InvoiceModelResponse): Promise<Uint8Array> {
  return eInvoicePdf(r.view, { footer: invoicePdfFooter(r) })
}

type StoreDeps = { load: (number: string) => Promise<InvoiceModelResponse>; upload: (number: string, pdf: Uint8Array) => Promise<void> }

const defaultDeps: StoreDeps = {
  load: (number) => api<InvoiceModelResponse>(`/api/invoices/${encodeURIComponent(number)}/model`),
  upload: async (number, pdf) => {
    const res = await appFetch(`/api/invoices/${encodeURIComponent(number)}/pdf`, { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new Blob([pdf as BlobPart], { type: 'application/pdf' }) })
    // 409: inzwischen von einem anderen Tab abgelegt; das Ziel ist erreicht
    if (!res.ok && res.status !== 409) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Die lesbare Fassung der Rechnung ließ sich nicht ablegen.')
  },
}

// `changed`: Das Modell im Archiv passt nicht mehr zu seinem Fingerabdruck; dann wird nichts gesetzt.
export type StoreResult = 'stored' | 'present' | 'changed'

export async function storeInvoicePdf(number: string, deps: StoreDeps = defaultDeps): Promise<StoreResult> {
  const r = await deps.load(number)
  if (r.hasPdf) return 'present'
  if (!r.intact) return 'changed'
  await deps.upload(number, await invoicePdf(r))
  return 'stored'
}

// Legt die lesbaren Fassungen mehrerer Rechnungen ab (nach dem Abschluss und nach „Rechnung ausstellen“), jede Nummer
// einmal. Gibt die Nummern zurück, bei denen es scheiterte; die übrigen laufen weiter.
export async function storeInvoicePdfs(numbers: readonly string[], store: (number: string) => Promise<StoreResult> = (n) => storeInvoicePdf(n)): Promise<string[]> {
  const failed: string[] = []
  for (const n of [...new Set(numbers)]) {
    try { await store(n) } catch { failed.push(n) }
  }
  return failed
}

// Die Rechnungen der Abrechnung für „Mehr“ (Praxistest 0.22): je Mieter mit ausgestellter Rechnung eine Zeile zum
// Herunterladen, nur wenn die Abrechnung abgeschlossen ist (vorher gibt es keine Rechnung).
export type InvoiceRow = { tenancyId: string; tenantName: string; number: string; eInvoice: boolean }
export function invoiceRows(statements: readonly Pick<Statement, 'tenancyId' | 'tenantName' | 'invoice'>[], closed: boolean): InvoiceRow[] {
  if (!closed) return []
  return statements.flatMap((st) => (st.invoice ? [{ tenancyId: st.tenancyId, tenantName: st.tenantName, number: st.invoice.number, eInvoice: st.invoice.eInvoiceFile !== null }] : []))
}
