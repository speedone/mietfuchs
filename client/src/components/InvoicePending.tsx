// Rechnung noch nicht ausgestellt (#316, Plan S1-7.1, S1-7.2): Der Abschluss läuft auch ohne Rechnung (Spezifikation 6.3
// Nr. 2); je Mieter der Grund aus dem Hinweis des Servers (der Satz nennt den Mieter selbst), dazu „Rechnung ausstellen“,
// sobald eine Angabe nachgetragen ist. Offen sagt derselbe Kasten vorher, was beim Abschluss warten würde. Nach Rücknahme
// der Option ohne Zustimmung und beim Wegfall hilft der Knopf nicht (erst Zustimmung bzw. neu abschließen): dann ohne ihn.
import { useState } from 'react'
import type { Notice, PendingInvoice } from '../types'
import { NoticeBox, OpenNotice } from './Notice'
import { saveDownload } from '../download'
import { storeInvoicePdf, type StoreResult } from '../invoiceIssue'

const ISSUABLE = new Set(['vat.invoice-data-missing', 'vat.prepayment-invoice-unknown', 'vat.invoice-correction-due'])

// `fixesOf`: je Hinweis die Knöpfe zum Feld einer fehlenden Angabe (Praxistest 0.22, `invoiceDataFixes` in jumpTargets.ts).
export type InvoiceFix = { label: string; onClick: () => void }
export default function InvoicePending({ pending, onIssue, open = false, fixesOf }: { pending: readonly PendingInvoice[]; onIssue: () => Promise<void>; open?: boolean; fixesOf?: (n: Notice) => InvoiceFix[] }) {
  const [busy, setBusy] = useState(false)
  if (pending.length === 0) return null
  const issue = async () => {
    if (busy) return
    setBusy(true)
    try { await onIssue() } finally { setBusy(false) }
  }
  const notices = pending.flatMap((p) => p.notices.map((n, i) => ({ key: `${p.tenancyId}:${i}`, n })))
  const canIssue = !open && notices.some(({ n }) => ISSUABLE.has(n.code))
  const title = open ? 'Rechnung würde beim Abschluss warten' : canIssue ? 'Rechnung noch nicht ausgestellt' : 'Zur ausgestellten Rechnung'
  return (
    <NoticeBox level="warning" className="no-print" title={title}>
      <ul className="m-0">
        {notices.map(({ key, n }) => {
          const fixes = fixesOf?.(n) ?? []
          return (
            <li key={key}>
              <OpenNotice notice={n} />
              {fixes.length > 0 && (
                <div className="row">
                  {fixes.map((f) => <button key={f.label} type="button" className="btn ghost small" onClick={f.onClick}>{f.label}</button>)}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {canIssue && (
        <div>
          <button className="btn secondary" disabled={busy} onClick={() => void issue()}>Rechnung ausstellen</button>
        </div>
      )}
    </NoticeBox>
  )
}

// Restpunkt S1-7.1: XML und lesbare Fassung einer ausgestellten Rechnung als ZIP, über `appFetch` (eine Ablehnung des
// Servers landet so nicht als Datei). Vorher legt der Knopf die lesbare Fassung ab, falls sie fehlt (D2: eine Rechnung bis
// 250,00 € ist sonst noch keine Datei); scheitert das, entscheidet der Server und nennt den Grund.
export function InvoiceDownload({ number, onError, save = saveDownload, store = storeInvoicePdf }: { number: string; onError: (text: string) => void; save?: (path: string, fallback: string) => Promise<void>; store?: (number: string) => Promise<StoreResult> }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (busy) return
    setBusy(true)
    try { await store(number) } catch { /* der Server sagt beim Herunterladen, was fehlt */ }
    try { await save(`/api/invoices/${encodeURIComponent(number)}/zip`, `Rechnung-${number}.zip`) } catch (e) { onError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <p className="no-print m-0">
      <button type="button" className="btn secondary small" disabled={busy} onClick={() => void run()}>
        Rechnung als ZIP herunterladen<span className="sr-only">{` (Nr. ${number})`}</span>
      </button>
    </p>
  )
}
