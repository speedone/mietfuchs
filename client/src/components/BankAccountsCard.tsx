// Karte „Konten“ der Seite „Kontoauszug“ (#188, Teil 3): je Konto Bezeichnung, IBAN, Art, der Satz zur Lückenlosigkeit
// und die Importe mit „Zurücknehmen …“. „Nur für die Vermietung …“ fragt ausdrücklich nach, denn ab dann wird jeder
// Umsatz einzeln gespeichert.
import { useId, useState } from 'react'
import { api, errorText, fmtDate } from '../api'
import { accountLabelProblem, accountRemoveBlock, coverageText } from '../bankView'
import type { BankAccountInfo } from '../types'
import Card from './Card'
import Drawer from './Drawer'
import Field from './Field'
import { useFormError } from './ErrorSummary'
import { useSaving } from '../useSaving'
import { useConfirm, useToast } from './feedback'
import Term from './Term'

export const MIXED_QUESTION = 'Künftige Auszüge speichern private Umsätze wieder nur als Tagessumme. Bisher einzeln gespeicherte Umsätze bleiben, auch in Verlauf und Sicherungen; ein Rücksprung oder ein Backup stellt die Bestätigung nicht wieder her.'
export const RENTAL_QUESTION = 'Ab jetzt wird jeder Umsatz dieses Kontos einzeln gespeichert, auch ein privater. Das gilt für künftige Auszüge; was bisher nur als Tagessumme steht, bleibt so.'

// Die Bezeichnung eines Kontos im Seitenfenster (#764): nur sie, die Art ändern die Knöpfe der Karte.
function RenameDrawer({ account, onClose, onSaved }: { account: BankAccountInfo; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(account.label)
  const errors = useFormError<'label'>()
  const saving = useSaving()
  const toast = useToast()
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
    <Drawer open title="Konto umbenennen" onClose={onClose} onSubmit={() => void saving.run(save)} busy={saving.busy} value={label} errors={errors}
      actions={<button type="button" className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>Speichern</button>}>
      <Field label="Bezeichnung" required hint="Nur Ihre Bezeichnung für das Konto auf dieser Seite; die IBAN bleibt." {...errors.field('label')}>
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
    </Drawer>
  )
}

export default function BankAccountsCard({ accounts, onChanged }: { accounts: readonly BankAccountInfo[]; onChanged: () => void }) {
  const confirm = useConfirm()
  const toast = useToast()
  const blockId = useId()
  const [renaming, setRenaming] = useState<BankAccountInfo | null>(null)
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
      {renaming && <RenameDrawer key={renaming.id} account={renaming} onClose={() => setRenaming(null)} onSaved={onChanged} />}
      {accounts.map((a) => (
        <section key={a.id} className="stack" aria-label={a.label}>
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="m-0">{a.label}</h3>
            <button type="button" className="btn small secondary" onClick={() => setRenaming(a)}>Umbenennen<span className="sr-only">{` ${a.label}`}</span></button>
          </div>
          <p className="m-0">{a.iban ?? a.otherId}{' · '}{a.kind === 'mixed'
            ? <><Term id="mixedAccount">Mischkonto</Term>: Private Umsätze stehen nur als Tagessumme da.</>
            : <><Term id="rentalAccount">nur für die Vermietung</Term>: Jeder Umsatz wird einzeln gespeichert.</>}</p>
          <p className="m-0">{coverageText(a)} <Term id="bankCoverage">Was heißt lückenlos?</Term></p>
          <ul>
            {a.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-baseline gap-2">
                <span>{`${fmtDate(i.fromDate)} bis ${fmtDate(i.toDate)}, ${i.fileName}, eingelesen am ${fmtDate(i.importedAt.slice(0, 10))}`}</span>
                <button type="button" className="btn small ghost danger-ghost ml-auto" onClick={() => void (async () => {
                  const ok = await confirm({
                    title: 'Import zurücknehmen?',
                    message: 'Die Umsätze und Tagessummen dieses Auszugs werden entfernt; danach lässt er sich neu einlesen. Sind Umsätze daraus schon Zahlungen zugeordnet, lösen Sie zuerst diese Zuordnungen.',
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
          {/* Entfernen (#764): erst wenn kein Import mehr daran hängt; ein gesperrter Knopf nennt den Grund. */}
          <div className="flex flex-wrap items-baseline gap-2">
            <button type="button" className="btn ghost danger-ghost ml-auto" disabled={accountRemoveBlock(a) !== null}
              aria-describedby={accountRemoveBlock(a) !== null ? `${blockId}-${a.id}` : undefined} onClick={() => void (async () => {
                const ok = await confirm({
                  title: 'Konto entfernen?',
                  message: `Das Konto „${a.label}“ wird von dieser Seite entfernt. Es hängen keine Auszüge mehr daran; lesen Sie später wieder einen Auszug dieses Kontos ein, legt Mietfuchs es neu an und fragt nach seiner Art.${accounts.length > 1 ? ' Umbuchungen von diesem Konto auf Ihre anderen Konten erscheinen danach dort als Eingang unbekannter Herkunft.' : ''}`,
                  confirmLabel: 'Entfernen',
                  danger: true,
                })
                if (ok) await run(() => api(`/api/bank/accounts/${a.id}`, { method: 'DELETE' }), 'Konto entfernt.')
              })()}>Konto entfernen …<span className="sr-only">{` ${a.label}`}</span></button>
            {accountRemoveBlock(a) !== null && <span id={`${blockId}-${a.id}`} className="muted">{accountRemoveBlock(a)}</span>}
          </div>
        </section>
      ))}
    </Card>
  )
}
