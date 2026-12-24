// Anschriften aus vorhandenen E-Rechnungen (#1277), ohne KI: Was in XML-Dateien steht, nennt der Server; das XML in einem PDF
// liest der Browser (der Server öffnet keine PDFs), eins nach dem anderen. Gespeichert wird nichts. Lässt sich ein PDF nicht
// lesen, fehlt nur der Vorschlag.
import { useCallback, useEffect, useState } from 'react'
import type { ContractorInvoices, FoundAddress } from '../../shared/contractorAddress.ts'
import { api } from './api'
import { appFetch } from './access'
import { pdfReader, type PdfReader } from './pdfIntake'
import { useLoad, type LoadState } from './useLoad'

const PDF_TIMEOUT_MS = 20_000
export async function storedFile(file: string, mimeType: string, signal?: AbortSignal): Promise<File> {
  const res = await appFetch(`/uploads/${encodeURIComponent(file)}`, { signal })
  if (!res.ok) throw new Error('Der Beleg ließ sich nicht laden.')
  return new File([await res.blob()], file, { type: mimeType })
}
export async function addressFromPdf(file: string, date: string | null, signal: AbortSignal, reader: PdfReader = pdfReader): Promise<FoundAddress | null> {
  const doc = await reader.open(await storedFile(file, 'application/pdf', signal))
  try {
    const xml = await doc.eInvoiceXml()
    if (!xml) return null
    const body = new FormData()
    body.append('eInvoiceXml', xml, 'e-rechnung.xml')
    const { found } = await api<{ found: { address: string; date: string | null; seller: string | null } | null }>('/api/contractors/e-invoice-address', { method: 'POST', body, signal })
    return found ? { address: found.address, date: found.date ?? date, file, seller: found.seller } : null
  } finally {
    doc.close()
  }
}
const inTime = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([work, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('Zeit abgelaufen')), PDF_TIMEOUT_MS) })]).finally(() => clearTimeout(timer))
}

export type InvoiceAddresses = {
  state: LoadState
  retry: () => void
  reload: () => Promise<void>
  invoices: ContractorInvoices[]
  fromPdf: Record<string, FoundAddress | null>
  // Wie viele PDFs noch zu lesen sind; solange können sich Vorschläge ändern
  pending: number
}
// `only`: nur dieser Name (Schlüssel wie `contractorKey`), sonst alle
export function useInvoiceAddresses(only?: string, reader: PdfReader = pdfReader): InvoiceAddresses {
  const [invoices, setInvoices] = useState<ContractorInvoices[]>([])
  const [fromPdf, setFromPdf] = useState<Record<string, FoundAddress | null>>({})
  const { state, retry, reload } = useLoad(useCallback(async (signal: AbortSignal) => {
    const all = await api<unknown>('/api/contractors/invoices', { signal })
    if (!signal.aborted) setInvoices(Array.isArray(all) ? (all as ContractorInvoices[]).filter((i) => only === undefined || i.key === only) : [])
  }, [only]))
  const files = invoices.flatMap((i) => i.pdfs)
  const next = files.find((p) => !Object.hasOwn(fromPdf, p.file))
  const [file, date] = [next?.file ?? null, next?.date ?? null]
  useEffect(() => {
    if (file === null) return
    const ctl = new AbortController()
    const done = (found: FoundAddress | null) => { if (!ctl.signal.aborted) setFromPdf((now) => ({ ...now, [file]: found })) }
    inTime(addressFromPdf(file, date, ctl.signal, reader)).then(done, () => done(null))
    return () => ctl.abort()
  }, [file, date, reader])
  return { state, retry, reload, invoices, fromPdf, pending: new Set(files.filter((p) => !Object.hasOwn(fromPdf, p.file)).map((p) => p.file)).size }
}
