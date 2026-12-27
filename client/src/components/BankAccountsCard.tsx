// Karte „Konten“ der Seite „Kontoauszug“ (#188, Teil 3): je Konto Bezeichnung, IBAN, Art, der Satz zur Lückenlosigkeit
// und die Importe mit „Zurücknehmen …“. „Nur für die Vermietung …“ fragt ausdrücklich nach, denn ab dann wird jeder
// Umsatz einzeln gespeichert.
import { dayOfStamp } from '../../../shared/today.ts'
import { useState } from 'react'
import { api, ApiError, errorText, fmtDate } from '../api'
import { accountLabelProblem, accountRemoveBlock, coverageText, foreignDaysView, openDaysText, duplicatesView, openLinesView, refusedView } from '../bankView'
import type { BankAccountInfo, BankDuplicates, BankForeignDay, BankOpenLineInfo, BankRefusedInfo } from '../types'
import Card from './Card'
import Drawer from './Drawer'
import Field from './Field'
import { NoticeBox } from './Notice'
import { useFormError } from './ErrorSummary'
import { useSaving } from '../useSaving'
import { useConfirm, useToast } from './feedback'
import Term from './Term'

export const MIXED_QUESTION = 'Künftige Auszüge speichern private Umsätze wieder nur als Tagessumme. Bisher einzeln gespeicherte Umsätze bleiben, auch in Verlauf und Sicherungen; ein Rücksprung oder ein Backup stellt die Bestätigung nicht wieder her.'
export const RENTAL_QUESTION = 'Ab jetzt wird jeder Umsatz dieses Kontos einzeln gespeichert, auch ein privater. Das gilt für künftige Auszüge; was bisher nur als Tagessumme steht, bleibt so.'

// Das Fenster „Konto bearbeiten“ (#764): die Bezeichnung und „Löschen …“ im Fuß (#991: gelöscht wird im Fenster), gesperrt
// mit Grund, solange Auszüge daran hängen; die Art ändern die Knöpfe der Karte.
function AccountDrawer({ account, others, onClose, onSaved }: { account: BankAccountInfo; others: number; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(account.label)
  const errors = useFormError<'label'>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  async function remove() {
    const ok = await confirm({
      title: `Konto „${account.label}“ löschen?`,
      message: `Das Konto wird von dieser Seite entfernt. Es hängen keine Auszüge mehr daran; lesen Sie später wieder einen Auszug dieses Kontos ein, legt Mietfuchs es neu an und fragt nach seiner Art.${others > 0 ? ' Umbuchungen von diesem Konto auf Ihre anderen Konten erscheinen danach dort als Eingang unbekannter Herkunft.' : ''}`,
      confirmLabel: 'Löschen',
      danger: true,
    })
    if (!ok) return
    try {
      await api(`/api/bank/accounts/${account.id}`, { method: 'DELETE' })
    } catch (e) {
      errors.show(errorText(e))
      return
    }
    onClose()
    onSaved()
    toast('Konto gelöscht.')
  }
  async function save() {
    const problem = accountLabelProblem(label)
    if (problem) {
      errors.report([{ field: 'label', short: 'Bezeichnung fehlt', text: `Bezeichnung: ${problem}` }])
      return
    }
    errors.clear()
    try {
      await api(`/api/bank/accounts/${account.id}`, { method: 'PUT', body: JSON.stringify({ label: label.trim() }) })
    } catch (e) {
      errors.show(errorText(e))
      return
    }
    onClose()
    onSaved()
    toast('Bezeichnung gespeichert.')
  }
  return (
    <Drawer open title="Konto bearbeiten" onClose={onClose} onSubmit={() => void saving.run(save)} busy={saving.busy} value={label} errors={errors}
      remove={{ onRemove: () => void remove(), reason: accountRemoveBlock(account) }}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>Speichern</button>}>
      <Field label="Bezeichnung" required hint="Nur Ihre Bezeichnung für das Konto auf dieser Seite; die IBAN bleibt." {...errors.field('label')}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
    </Drawer>
  )
}

function DuplicatesNotice({ duplicates }: { duplicates: BankDuplicates }) {
  const { title, text, lines, way } = duplicatesView(duplicates)
  const [all, setAll] = useState(false)
  const shown = all ? lines : lines.slice(0, 5)
  return (
    <NoticeBox level={duplicates.certain ? 'warning' : 'hint'} title={title} action={text}>
      <ul className="wrap-anywhere">{shown.map((line, i) => <li key={duplicates.transactions[i]?.id}>{line}</li>)}</ul>
      {lines.length > shown.length && <div><button type="button" className="btn small secondary" onClick={() => setAll(true)}>{`Alle ${lines.length} zeigen`}</button></div>}
      <p className="m-0 wrap-anywhere">{way}</p>
    </NoticeBox>
  )
}

function OpenLinesNotice({ open }: { open: readonly BankOpenLineInfo[] }) {
  const { title, text, lines, way } = openLinesView(open)
  const [all, setAll] = useState(false)
  const shown = all ? lines : lines.slice(0, 5)
  return (
    <NoticeBox level="warning" title={title} action={text}>
      <ul className="wrap-anywhere">{shown.map((l) => <li key={l.id}>{l.text}</li>)}</ul>
      {lines.length > shown.length && <div><button type="button" className="btn small secondary" onClick={() => setAll(true)}>{`Alle ${lines.length} zeigen`}</button></div>}
      <p className="m-0 wrap-anywhere">{way}</p>
    </NoticeBox>
  )
}

function RefusedNotice({ refused, onDone }: { refused: readonly BankRefusedInfo[]; onDone: (id: string) => void }) {
  const { text, lines, way } = refusedView(refused)
  const [all, setAll] = useState(false)
  const shown = all ? lines : lines.slice(0, 5)
  return (
    <NoticeBox level="warning" title={lines.length === 1 ? 'Auszug nicht übernommen' : `${lines.length} Auszüge nicht übernommen`} action={text}>
      <ul>
        {shown.map((l) => (
          <li key={l.id}>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="wrap-anywhere">{l.text}</span>
              <button type="button" className="btn small secondary ml-auto" onClick={() => onDone(l.id)}>Erledigt<span className="sr-only">: abgelehnter Auszug {l.text}</span></button>
            </div>
          </li>
        ))}
      </ul>
      {lines.length > shown.length && <div><button type="button" className="btn small secondary" onClick={() => setAll(true)}>{`Alle ${lines.length} zeigen`}</button></div>}
      <p className="m-0 wrap-anywhere">{way}</p>
    </NoticeBox>
  )
}

function ForeignDaysNotice({ days, onDone }: { days: readonly BankForeignDay[]; onDone: (day: string, done: boolean) => void }) {
  const view = foreignDaysView(days)
  if (!view) return null
  return (
    <>
      {view.lines.length > 0 && (
        <NoticeBox level="hint" title="Fremde Währung" action={view.text}>
          <ul>
            {view.lines.map((l) => (
              <li key={l.day}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span>{l.text}</span>
                  <button type="button" className="btn small secondary ml-auto" onClick={() => onDone(l.day, true)}>Erledigt<span className="sr-only">: fremde Währung am {fmtDate(l.day)}</span></button>
                </div>
              </li>
            ))}
          </ul>
          <p className="m-0 wrap-anywhere">{view.way}</p>
        </NoticeBox>
      )}
      {view.done.map((day) => (
        <div key={day} className="flex flex-wrap items-baseline gap-2">
          <span>Hinweis zu fremder Währung am {fmtDate(day)} ist erledigt.</span>
          <button type="button" className="btn small ghost ml-auto" onClick={() => onDone(day, false)}>Wieder öffnen<span className="sr-only">: fremde Währung am {fmtDate(day)}</span></button>
        </div>
      ))}
    </>
  )
}

// Tagesauszüge eines Jahres sind 250 Importe: Zu sehen sind die jüngsten, die übrigen auf Klick
const IMPORTS_SHOWN = 10

export default function BankAccountsCard({ accounts, onChanged }: { accounts: readonly BankAccountInfo[]; onChanged: () => void }) {
  const confirm = useConfirm()
  const toast = useToast()
  const [editing, setEditing] = useState<BankAccountInfo | null>(null)
  const [allImports, setAllImports] = useState<readonly string[]>([]) // Konten, deren ganze Importliste offen ist
  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work()
      toast(done)
      onChanged()
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Card title="Konten">
      {editing && <AccountDrawer key={editing.id} account={editing} others={accounts.length - 1} onClose={() => setEditing(null)} onSaved={onChanged} />}
      {accounts.map((a) => (
        <section key={a.id} className="stack" aria-label={a.label}>
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="m-0">{a.label}</h3>
            <button type="button" className="btn small secondary" onClick={() => setEditing(a)}>✎ Bearbeiten<span className="sr-only">: {a.label}</span></button>
          </div>
          <p className="m-0">{a.iban ?? a.otherId}{' · '}{a.kind === 'mixed'
            ? <><Term id="mixedAccount">Mischkonto</Term>: Private Umsätze stehen nur als Tagessumme da.</>
            : <><Term id="rentalAccount">nur für die Vermietung</Term>: Jeder Umsatz wird einzeln gespeichert.</>}</p>
          <p className="m-0">{coverageText(a)} <Term id="bankCoverage">Was heißt lückenlos?</Term></p>
          {a.openDays && <NoticeBox level={a.openDays.late ? 'warning' : 'hint'} title={a.openDays.late ? 'Tage fehlen' : 'Noch offen'} action={openDaysText(a.openDays)} />}
          <ForeignDaysNotice days={a.foreignDays ?? []} onDone={(day, done) => void run(() => api(`/api/bank/accounts/${a.id}/foreign-days/${day}`, { method: 'PUT', body: JSON.stringify({ done }) }), done ? 'Hinweis erledigt.' : 'Hinweis wieder geöffnet.')} />
          {a.refused && a.refused.length > 0 && <RefusedNotice refused={a.refused} onDone={(id) => void run(async () => {
            // Ist er schon weg (in einem anderen Fenster erledigt), ist das Ziel erreicht: Die Seite lädt neu, und die Zeile geht
            try { await api(`/api/bank/refused-statements/${id}`, { method: 'DELETE' }) } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e }
          }, 'Hinweis erledigt.')} />}
          {a.openLines && a.openLines.length > 0 && <OpenLinesNotice open={a.openLines} />}
          {a.duplicates?.map((d) => <DuplicatesNotice key={`${d.importId}:${d.certain}`} duplicates={d} />)}
          {a.imports.length > IMPORTS_SHOWN && !allImports.includes(a.id) && <div><button type="button" className="btn small secondary" onClick={() => setAllImports([...allImports, a.id])}>{`Alle ${a.imports.length} Importe zeigen`}<span className="sr-only">{`: ${a.label}`}</span></button></div>}
          <ul>
            {(allImports.includes(a.id) ? a.imports : a.imports.slice(-IMPORTS_SHOWN)).map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline gap-2">
                <span>{`${fmtDate(i.fromDate)} bis ${fmtDate(i.toDate)}, ${i.fileName}, eingelesen am ${fmtDate(dayOfStamp(i.importedAt))}`}</span>
                <button type="button" className="btn small ghost danger-ghost ml-auto" onClick={() => void (async () => {
                  const ok = await confirm({
                    title: 'Import zurücknehmen?',
                    message: 'Die Umsätze und Tagessummen dieses Auszugs werden entfernt; danach lässt er sich neu einlesen. Tage, die auch in anderen Dateien standen, fehlen danach ebenfalls: Lesen Sie diese Dateien noch einmal ein. Sind Umsätze daraus schon Zahlungen zugeordnet, lösen Sie zuerst diese Zuordnungen.',
                    confirmLabel: 'Zurücknehmen',
                    danger: true,
                  })
                  if (ok) await run(() => api(`/api/bank/imports/${i.id}`, { method: 'DELETE' }), 'Import zurückgenommen.')
                })()}>Zurücknehmen …<span className="sr-only">{` ${i.fileName}`}</span></button>
              </li>
            ))}
          </ul>
          {a.kind === 'rental' && (
            <div>
              {/* Ein Widerruf (Integrationsdurchsicht D3): ab dann wieder Mischkonto; Rücksprung und Backup holen die
                  Bestätigung nicht zurück. */}
              <button type="button" className="btn secondary" onClick={() => void (async () => {
                const ok = await confirm({ title: 'Zurück zum Mischkonto?', message: MIXED_QUESTION, confirmLabel: 'Zurück zum Mischkonto' })
                if (ok) await run(() => api(`/api/bank/accounts/${a.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'mixed' }) }), 'Das Konto gilt wieder als Mischkonto.')
              })()}>Zurück zum Mischkonto …</button>
            </div>
          )}
          {a.kind === 'mixed' && (
            <div>
              <button type="button" className="btn secondary" onClick={() => void (async () => {
                const ok = await confirm({ title: 'Konto nur für die Vermietung?', message: RENTAL_QUESTION, confirmLabel: 'Nur für die Vermietung' })
                if (ok) await run(() => api(`/api/bank/accounts/${a.id}`, { method: 'PUT', body: JSON.stringify({ kind: 'rental', confirm: true }) }), 'Das Konto gilt jetzt als Konto nur für die Vermietung.')
              })()}>Nur für die Vermietung …</button>
            </div>
          )}
        </section>
      ))}
    </Card>
  )
}
