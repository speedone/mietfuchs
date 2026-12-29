// Seite „Kontoauszug“ (#188, Teil 3): Auszug der Bank einlesen, offene Umsätze Mietverhältnissen zuordnen und buchen,
// Konten. Unabhängig vom gewählten Objekt: Ein Konto empfängt Mieten mehrerer Häuser. Vorschläge, offene Beträge und
// Sätze kommen vom Server, die Entscheidungen der Zeilen aus bankView.ts. Nichts davon geht in den Browserspeicher.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTabRevisit } from '../components/Tabs'
import { api, ApiError, errorText, fmtDate, fmtEuro, loadErrorText } from '../api'
import { useLoad } from '../useLoad'
import LoadGate from '../components/LoadGate'
import { decisionsOf, greenKinds, initialRow, isUntouched, untouchedGreen, untouchedWithoutSuggestion, type BankRow } from '../bankView'
import type { BankAccountInfo, BankLinkPreview, BankPayerView, BankTransactionView } from '../types'
import BankAccountsCard from '../components/BankAccountsCard'
import BankImportDrawer, { type TenancyOption } from '../components/BankImportDrawer'
import BankPayersCard from '../components/BankPayersCard'
import { HAND_OVER_QUESTION_TITLE } from '../depositForm'
import BankOpenTable, { type BankClaimOption } from '../components/BankOpenTable'
import Card from '../components/Card'
import DisclosureButton from '../components/DisclosureButton'
import EmptyState from '../components/EmptyState'
import { NoticeBox } from '../components/Notice'
import PageHeader from '../components/PageHeader'
import Table from '../components/Table'
import TableTools, { groupedRows, SortHeader } from '../components/TableTools'
import { asideText, bankDoneSpec, bankPartyText } from '../bankTable'
import { useTableView } from '../useTableView'
import { useConfirm, useToast } from '../components/feedback'
import { useOpenForm } from '../property'
import Term from '../components/Term'

export const RETENTION_SENTENCE = 'Bewahren Sie die Kontoauszüge Ihrer Bank selbst auf. Mietfuchs ersetzt sie nicht.'

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

// Der Untertitel, im Reiter „Kontoauszug“ des Mietkontos (#991, Schritt 4) im Kopf der Seite Mietkonto.
export function BankSubtitle() {
  return <>Den Auszug Ihrer Bank einlesen (<Term id="bankFormats">camt, MT940 oder CSV</Term>) und die Mieteingänge den Mietverhältnissen zuordnen.</>
}

// Als Reiter des Mietkontos (#991, Schritt 4) stellt der Seitenkopf nur seinen Knopf in den Kopf der Seite (TabActions.tsx).
const NO_ROWS: BankTransactionView[] = []

export default function Kontoauszug() {
  const confirm = useConfirm()
  const toast = useToast()
  const fileInput = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [accounts, setAccounts] = useState<BankAccountInfo[] | null>(null)
  const [tenancies, setTenancies] = useState<TenancyOption[]>([])
  const [payers, setPayers] = useState<BankPayerView[]>([])
  // #1035, #900: die sonstigen Forderungen für „Für Forderung“; ein Fehler lässt die Auswahl leer.
  const [claims, setClaims] = useState<BankClaimOption[]>([])
  const [rows, setRows] = useState<BankRow[]>([])
  const [done, setDone] = useState<BankTransactionView[] | null>(null)
  const [showDone, setShowDone] = useState(false)
  const doneView = useTableView({ id: 'umsaetze', rows: done ?? NO_ROWS, spec: bankDoneSpec })
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [bookError, setBookError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Neu laden; die Wahl je Zeile bleibt, solange der Umsatz offen ist (auch nach einer 409).
  // `fetchAll` wirft bei einem Fehler (useLoad, #758); `load` nach einer Aktion zeigt ihn als Satz.
  const fetchAll = useCallback(async (signal: AbortSignal) => {
    {
      const [acc, open, ten, pay, cl] = await Promise.all([
        api<BankAccountInfo[]>('/api/bank/accounts', { signal }),
        api<BankTransactionView[]>('/api/bank/transactions?state=open', { signal }),
        api<TenancyOption[]>('/api/bank/tenancies', { signal }),
        api<BankPayerView[]>('/api/bank/payers', { signal }),
        api<BankClaimOption[]>('/api/bank/tenant-claims', { signal }).then((c) => (Array.isArray(c) ? c : []), () => []),
      ])
      if (signal.aborted) return
      setAccounts(acc)
      setTenancies(ten)
      setPayers(pay)
      setClaims(cl)
      setRows((before) => open.map((tx) => {
        const kept = before.find((r) => r.tx.id === tx.id)
        return kept && kept.tx.openCents === tx.openCents ? { ...kept, tx } : initialRow(tx)
      }))
      setLoadError(null)
    }
  }, [])
  const { state: loadState, retry, reload } = useLoad(fetchAll)
  const load = useCallback(() => reload().catch((e: unknown) => setLoadError(loadErrorText(e))), [reload])
  // Als Reiter des Mietkontos: eine unter „Zahlungen“ gelöschte Zahlung steht hier wieder offen (Durchsicht Schritt 4, M1)
  useTabRevisit(load)
  const loadDone = useCallback(async () => {
    try {
      // Der Server nennt den ältesten zuerst (Reihenfolge der Tilgung); hier der jüngste, wie die Gruppen nach Monat
      setDone((await api<BankTransactionView[]>('/api/bank/transactions?state=done')).reverse())
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }, [toast])
  useEffect(() => { if (showDone) void loadDone() }, [showDone, loadDone])

  const book = async (chosen: BankRow[]) => {
    const decisions = decisionsOf(chosen.map((r) => ({ ...r, selected: true })))
    if (decisions.length === 0 || busy) return
    // #1169: Übergabe an den Erwerber nach einem Mietende vor dem Übergang
    const handedOver = new Set(chosen.flatMap((r) => (r.setAside ? [] : r.parts.flatMap((p) => (p.target === 'depositHandedOver' ? [p.tenancyId] : [])))))
    const asked = tenancies.flatMap((t) => (handedOver.has(t.id) && t.handOverQuestion !== undefined ? [{ label: t.label, question: t.handOverQuestion }] : []))
    // Bei mehreren steht davor, um wen es geht
    const message = asked.map((a) => (asked.length > 1 ? `${a.label}: ${a.question}` : a.question)).join('\n\n')
    if (asked.length > 0 && !await confirm({ title: HAND_OVER_QUESTION_TITLE, message, confirmLabel: 'Übergabe buchen' })) return
    setBusy(true)
    setBookError(null)
    try {
      const plan = await api<BankLinkPreview>('/api/bank/links/plan', { method: 'POST', body: JSON.stringify({ decisions }) })
      if (plan.problems.length > 0) {
        setProblems(Object.fromEntries(plan.problems.map((p) => [p.transactionId, p.message])))
        return
      }
      setProblems({})
      const res = await api<{ ok: true; sentence: string }>('/api/bank/links', { method: 'POST', body: JSON.stringify({ decisions, token: plan.token }) })
      toast(res.sentence)
      await load()
      if (showDone) await loadDone()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setBookError(e.message)
        await load()
      } else setBookError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  // Eine Wahl, die vom Vorschlag abweicht, ist ein offenes Formular: Ein Wechsel von Seite oder Objekt fragt nach.
  useOpenForm(rows.some((r) => !isUntouched(r)))

  // Nur Zeilen, die noch wie vorgeschlagen stehen (Durchsicht Teil 3, W3).
  const green = untouchedGreen(rows)
  const bookGreen = async () => {
    const chosen = green
    const sum = chosen.reduce((a, r) => a + r.tx.openCents, 0)
    const ok = await confirm({
      title: 'Alle grünen übernehmen?',
      message: `${plural(chosen.length, 'Umsatz', 'Umsätze')} über ${fmtEuro(sum)} ${chosen.length === 1 ? 'wird' : 'werden'} wie vorgeschlagen gebucht:\n\n${greenKinds(chosen).join('\n')}`,
      confirmLabel: 'Alle grünen übernehmen',
    })
    if (ok) await book(chosen.map((r) => initialRow(r.tx)))
  }

  // Nachtrag 13.11.: Auf einem Konto nur für die Vermietung steht jeder Ausgang einzeln; nach dem Buchen der Mieten legt ein
  // Klick den Rest als „Sonstiges“ beiseite. Einzelne holt „Zurückholen“ unter den erledigten Umsätzen zurück.
  const withoutSuggestion = untouchedWithoutSuggestion(rows)
  const setAsideRest = async () => {
    const chosen = withoutSuggestion
    const ok = await confirm({
      title: 'Alle Ausgänge ohne Vorschlag beiseitelegen?',
      message: `${plural(chosen.length, 'Ausgang', 'Ausgänge')} ohne Vorschlag ${chosen.length === 1 ? 'wird' : 'werden'} als „Sonstiges“ beiseitegelegt. Gebucht wird nichts; einzelne holen Sie unter „Erledigte Umsätze zeigen“ mit „Zurückholen“ zurück.`,
      confirmLabel: 'Beiseitelegen',
    })
    if (ok) await book(chosen.map((r) => ({ ...r, setAside: 'other' as const })))
  }

  const unlink = async (link: BankTransactionView['links'][number]) => {
    const choice: { mode: 'keep' | 'delete' | null } = { mode: null }
    const ok = await confirm({
      title: 'Zuordnung lösen?',
      message: 'Der Umsatz ist danach wieder offen. Die Zahlung bzw. Kautionsbuchung bleibt im Mietkonto, wenn Sie nichts anderes wählen.',
      confirmLabel: link.depositEntryId ? 'Lösen, Kautionsbuchung behalten' : 'Lösen, Zahlung behalten',
      ...(link.created ? { alternativeLabel: link.depositEntryId ? 'Lösen und Kautionsbuchung löschen' : 'Lösen und Zahlung löschen', onAlternative: () => { choice.mode = 'delete' } } : {}),
    })
    if (ok) choice.mode = 'keep'
    const mode = choice.mode
    if (mode === null) return
    try {
      await api(`/api/bank/links/${link.id}${mode === 'delete' ? '?payment=delete' : ''}`, { method: 'DELETE' })
      toast('Zuordnung gelöst.')
      await load()
      await loadDone()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const restore = async (tx: BankTransactionView) => {
    try {
      await api(`/api/bank/transactions/${tx.id}`, { method: 'PUT', body: JSON.stringify({ setAside: null }) })
      toast('Umsatz zurückgeholt.')
      await load()
      await loadDone()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  const choose = () => fileInput.current?.click()
  // Leerzustand: Der Knopf zum Einlesen steht immer oben rechts (#991, ein Ort je Aktion), der Leerzustand nennt ihn nur.
  const empty = accounts !== null && accounts.length === 0 && rows.length === 0

  return (
    <>
      <PageHeader context="none" title="Kontoauszug" subtitle={<BankSubtitle />} actions={loadState.phase !== 'loading' ? <button type="button" className="btn" onClick={choose}>Kontoauszug einlesen</button> : undefined} />
      <input ref={fileInput} type="file" className="sr-only" aria-label="Datei mit Kontoauszügen" accept=".xml,.sta,.txt,.940,.mt940,.zip,.csv"
        onChange={(e) => {
          const chosen = e.target.files?.[0] ?? null
          e.target.value = ''
          if (chosen) setFile(chosen)
        }} />
      {loadError && loadState.phase === 'ready' && <NoticeBox level="error" action={loadError} />}
      {/* #1374: Ein unlesbarer Einzug sperrt nur die Vorschläge seines Objekts; die Seite nennt Mietverhältnis und Weg */}
      {tenancies.flatMap((t) => (t.problem ? [<NoticeBox key={t.id} level="warning" action={`${t.problem} Für Umsätze dieses Objekts gibt es hier bis dahin keinen Vorschlag.`} />] : []))}
      <p className="muted">{RETENTION_SENTENCE}</p>
      <LoadGate state={loadState} retry={retry} what="Konten und Umsätze">
      {empty && (
        <EmptyState>
          Noch kein Kontoauszug eingelesen. Laden Sie ihn bei Ihrer Bank als Datei herunter und lesen Sie ihn oben rechts mit
          „Kontoauszug einlesen“ ein; Mietfuchs schlägt danach vor, welcher Eingang zu welchem Mietverhältnis gehört. Bietet
          Ihre Bank camt an, nehmen Sie das, sonst CSV. Eine eigene Liste Ihrer Zahlungen lesen Sie im Reiter „Zahlungen“ mit
          „Zahlungen einlesen“ ein.
        </EmptyState>
      )}
      {!empty && accounts !== null && (
        <Card title="Offene Umsätze" aside={green.length > 0 ? <button type="button" className="btn small secondary" disabled={busy} onClick={() => void bookGreen()}>{`Alle grünen übernehmen (${green.length})`}</button> : undefined}>
          {bookError && <NoticeBox level="error" action={bookError} />}
          {rows.length === 0
            ? <p>Alle eingelesenen Umsätze sind zugeordnet oder beiseitegelegt.</p>
            : <BankOpenTable rows={rows} tenancies={tenancies} claims={claims} problems={problems} busy={busy}
                onChange={(id, row) => {
                  setRows((rs) => rs.map((r) => (r.tx.id === id ? row : r)))
                  setProblems(({ [id]: _old, ...rest }) => rest)
                }} onBook={(chosen) => void book(chosen)} onUnlink={(l) => void unlink(l)} />}
          {withoutSuggestion.length > 1 && (
            <div>
              <button type="button" className="btn secondary" disabled={busy} onClick={() => void setAsideRest()}>{`Alle Ausgänge ohne Vorschlag beiseitelegen (${withoutSuggestion.length}) …`}</button>
            </div>
          )}
          <DisclosureButton open={showDone} onToggle={() => setShowDone((v) => !v)} closedLabel="Erledigte Umsätze zeigen" openLabel="Erledigte Umsätze ausblenden" controls="bank-done" className="btn ghost" />
          {showDone && (
            <div id="bank-done">
              {done === null ? <p className="muted">Wird geladen …</p> : done.length === 0 ? <p>Noch keine erledigten Umsätze.</p> : (
                <>
                <TableTools view={doneView} noun={{ one: 'Umsatz', many: 'Umsätze', of: 'Umsätzen', none: 'Kein Umsatz' }} searchIn="Gegenseite, Zweck, Datum, Betrag" list={{ title: 'Erledigte Umsätze', place: 'Alle Objekte', propertyOf: () => null, wait: busy ? 'Drucken und CSV gibt es, sobald die Umsätze geladen sind.' : null }} />
                <div hidden={doneView.noMatch}>
                <Table className="stacked" aria-label="Erledigte Umsätze">
                  <thead>
                    <tr>
                      <SortHeader view={doneView} column="date">Datum</SortHeader>
                      <SortHeader view={doneView} column="amount" className="num">Betrag</SortHeader>
                      <SortHeader view={doneView} column="party">Gegenseite</SortHeader>
                      <SortHeader view={doneView} column="purpose">Zweck</SortHeader>
                      <th>Erledigt durch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedRows(doneView, 5, (tx) => (
                      <tr key={tx.id} {...doneView.rowProps(tx.id)}>
                        <td data-label="Datum">{fmtDate(tx.bookingDate)}</td>
                        <td data-label="Betrag" className="num">{fmtEuro(tx.amountCents)}</td>
                        <td data-label="Gegenseite">{bankPartyText(tx)}</td>
                        <td data-label="Zweck">{tx.purpose}</td>
                        <td data-label="Erledigt durch">
                          {/* Beiseitegelegt mit Teilzuordnung (#644): beides steht da, die Zuordnung und der Rest. */}
                          {tx.links.map((l) => (
                            <div key={l.id} className="flex flex-wrap items-baseline gap-2">
                              <span>{`${l.depositEntryId ? 'Kautionsbuchung' : 'Zahlung'} über ${fmtEuro(l.cents)}`}</span>
                              <button type="button" className="btn small ghost danger-ghost ml-auto" onClick={() => void unlink(l)}>Lösen …<span className="sr-only">{` ${fmtDate(tx.bookingDate)}`}</span></button>
                            </div>
                          ))}
                          {tx.setAside !== null && (
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span>{asideText(tx)}</span>
                              <button type="button" className="btn small secondary" onClick={() => void restore(tx)}>Zurückholen<span className="sr-only">{` ${fmtDate(tx.bookingDate)}`}</span></button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                </div>
                </>
              )}
            </div>
          )}
        </Card>
      )}
      {accounts !== null && accounts.length > 0 && <BankAccountsCard accounts={accounts} onChanged={() => void load()} />}
      {payers.length > 0 && <BankPayersCard payers={payers} tenancies={tenancies} onChanged={() => void load()} />}
      </LoadGate>
      {file && (
        <BankImportDrawer key={`${file.name}:${file.size}:${file.lastModified}`} file={file} tenancies={tenancies}
          onClose={() => setFile(null)}
          onDone={(sentence) => {
            setFile(null)
            toast(sentence)
            void load()
          }} />
      )}
    </>
  )
}
