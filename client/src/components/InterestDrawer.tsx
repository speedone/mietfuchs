// Die Frage nach dem ersten Jahreswert eines Darlehens (#1148, Schritt 4): Sind die Zinsen schon als Kostenposition erfasst?
// Gefragt wird im LoanYearsDrawer und im Sammelfenster des Cockpits (LoanStatementsDrawer). Regeln in financingForm.ts.
import { useState } from 'react'
import { api, errorText } from '../api'
import { candidateText, interestCandidates, TAX_STAYS } from '../financingForm'
import { withProperty } from '../property'
import { useSaving } from '../useSaving'
import { loanYearShares } from '../../../shared/loanShares.ts'
import type { CostItem, ItemFinancing, Loan } from '../../../shared/types.ts'
import { plural } from '../../../shared/wording.ts'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'

// Die Positionen der beteiligten Objekte; ohne Antwort des Servers keine, dann entfällt die Frage.
export async function loadInterestCandidates(loan: Loan, year: number, owners: readonly string[]): Promise<CostItem[]> {
  const lists = await Promise.all(owners.map(async (id) => {
    const [items, decided] = await Promise.all([api<CostItem[]>(withProperty('/api/costItems', id)), api<ItemFinancing[]>(withProperty('/api/item-financing', id))])
    // Verglichen wird der Anteil dieses Objekts, denn ihn trägt man bei mehreren Häusern je Haus ein
    const share = (loanYearShares(loan, year)?.parts ?? []).reduce((a, p) => a + (p.propertyId === id ? p.interestCents ?? 0 : 0), 0)
    return interestCandidates(items, decided, year, share)
  })).catch((): CostItem[][] => [])
  return lists.flat()
}

// `onAttached`: Ein Beleg ist dazugekommen, die Liste der Darlehen ist veraltet.
export default function InterestDrawer({ loan, year, candidates, onClose, onAttached }: { loan: Loan; year: number; candidates: readonly CostItem[]; onClose: () => void; onAttached: () => void }) {
  const [open, setOpen] = useState(candidates)
  const [chosen, setChosen] = useState<Chosen>({ ids: [], receipt: false })
  const errors = useFormError<'candidates'>()
  const saving = useSaving()
  const toast = useToast()
  const statement = loan.files.find((f) => f.year === year) ?? null
  async function save() {
    if (chosen.ids.length === 0) { errors.report([{ text: 'Haken Sie mindestens eine Position an, oder wählen Sie „Überspringen“.' }]); return }
    errors.clear()
    const done = new Set<string>()
    try {
      let handed = false
      for (const c of open.filter((x) => chosen.ids.includes(x.id))) {
        const down = chosen.receipt && statement !== null && !c.invoiceFile
        const up: boolean = chosen.receipt && statement === null && canHandUp(c, loan) && !handed
        await api(withProperty(`/api/costItems/${c.id}/financing`, c.propertyId), { method: 'PUT', body: JSON.stringify({ decision: 'interest', loanId: loan.id, ...(down ? { statementFile: statement.file } : {}), ...(up ? { receiptYear: year } : {}), ifUnchanged: {} }) })
        handed ||= up
        done.add(c.id)
      }
      toast(`${chosen.ids.length} ${plural(chosen.ids.length, 'Position', 'Positionen')} zugeordnet.`)
      if (chosen.receipt) onAttached()
      onClose()
    } catch (e) {
      // Was schon zugeordnet ist, steht nicht mehr zur Wahl; der Rest bleibt angehakt.
      setOpen(open.filter((c) => !done.has(c.id)))
      setChosen({ ...chosen, ids: chosen.ids.filter((id) => !done.has(id)) })
      errors.show(errorText(e))
    }
  }
  return (
    <Drawer open title={`Zinsen ${year} schon als Kostenposition erfasst?`} width={680} cancelLabel="Überspringen" onClose={onClose} value={chosen} busy={saving.busy} errors={errors}
      onSubmit={() => void saving.run(save)} actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(save)}>Speichern</button>}>
      <div className="stack">
        <InterestQuestion loanLabel={loan.label} year={year} candidates={open} hasStatement={statement !== null} loanFiles={loan.files} chosen={chosen} setChosen={setChosen} />
      </div>
    </Drawer>
  )
}

// Ein Beleg, der schon beim Darlehen liegt, etwa als Auszug eines anderen Jahres, wird nicht noch einmal angeboten.
const canHandUp = (c: Pick<CostItem, 'invoiceFile'>, loan: Pick<Loan, 'files'>): boolean => c.invoiceFile !== undefined && !loan.files.some((f) => f.file === c.invoiceFile)
type Chosen = { ids: string[]; receipt: boolean }
// Exportiert für die Musterseite (pages/Muster.tsx).
export function InterestQuestion({ loanLabel, year, candidates, hasStatement, loanFiles = [], chosen, setChosen }: { loanLabel: string; year: number; candidates: readonly CostItem[]; hasStatement: boolean; loanFiles?: Loan['files']; chosen: Chosen; setChosen: (c: Chosen) => void }) {
  const picked = candidates.filter((c) => chosen.ids.includes(c.id))
  // Der Auszug an die Position, wo noch keiner hängt; ohne Auszug umgekehrt der erste Beleg einer Position
  const offer = hasStatement ? picked.some((c) => !c.invoiceFile) : picked.some((c) => canHandUp(c, { files: loanFiles }))
  return (
    <>
      <p className="m-0">{`Haken Sie an, welche Position die Zinsen von „${loanLabel}“ enthält. Im Bericht „Rendite und Geldfluss“ zählen sie dann nur einmal, mit dem Wert der Bank.`}</p>
      <div className="field-group" role="group" aria-label="Kostenpositionen">
        {candidates.map((c) => (
          <label key={c.id} className="checkline"><input type="checkbox" checked={chosen.ids.includes(c.id)}
            onChange={(e) => setChosen({ ...chosen, ids: e.target.checked ? [...chosen.ids, c.id] : chosen.ids.filter((x) => x !== c.id) })} />{candidateText(c)}</label>
        ))}
      </div>
      {offer && (
        <label className="checkline"><input type="checkbox" checked={chosen.receipt} onChange={(e) => setChosen({ ...chosen, receipt: e.target.checked })} />
          {hasStatement ? `Den Jahresauszug ${year} auch als Beleg der Position ablegen, wo noch keiner hängt` : `Den Beleg der Position auch als Jahresauszug ${year} beim Darlehen ablegen`}</label>
      )}
      <p className="muted m-0">{`${TAX_STAYS} Später ändern Sie die Zuordnung im Bericht oder an der Kostenposition.`}</p>
    </>
  )
}
