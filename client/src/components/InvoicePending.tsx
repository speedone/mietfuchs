// Rechnung noch nicht ausgestellt (#316, Plan S1-7.1): Der Abschluss läuft auch ohne Rechnung (Spezifikation 6.3 Nr. 2);
// je Mieter der Grund aus dem Hinweis des Servers, dazu „Rechnung ausstellen“, sobald die Angabe nachgetragen ist.
import { useState } from 'react'
import type { PendingInvoice } from '../types'
import { NoticeBox } from './Notice'

export default function InvoicePending({ pending, onIssue }: { pending: readonly PendingInvoice[]; onIssue: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  if (pending.length === 0) return null
  const issue = async () => {
    if (busy) return
    setBusy(true)
    try { await onIssue() } finally { setBusy(false) }
  }
  return (
    <NoticeBox level="warning" className="no-print" title="Rechnung noch nicht ausgestellt">
      <ul className="m-0">
        {pending.flatMap((p) => p.notices.map((n, i) => <li key={`${p.tenancyId}:${i}`}>{p.tenantName}: {n.text}</li>))}
      </ul>
      <div>
        <button className="btn secondary" disabled={busy} onClick={() => void issue()}>Rechnung ausstellen</button>
      </div>
    </NoticeBox>
  )
}
