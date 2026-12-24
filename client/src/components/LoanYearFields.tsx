// Zinsen, Tilgung und Restschuld eines Jahres (#1148): dieselben Felder im Fenster eines Darlehens (LoanYearsDrawer) und im
// Fenster „Jahresauszüge der Bank“ für alle (LoanStatementsDrawer).
import type { LoanYearForm } from '../loanForm'
import Field from './Field'
import Term from './Term'

type Values = Pick<LoanYearForm, 'interest' | 'principal' | 'balance'>
export default function LoanYearFields({ value, onChange, field }: {
  value: Values
  onChange: (patch: Partial<Values>) => void
  field: (name: keyof Values) => { id: string; error?: string; onFix: () => void }
}) {
  return (
    <div className="field-grid">
      <Field label="Zinsen €" hint="Im Jahr gezahlt." {...field('interest')}><input value={value.interest} inputMode="decimal" onChange={(e) => onChange({ interest: e.target.value })} /></Field>
      <Field label={<><Term id="loanRepayment">Tilgung</Term> €</>} width="s" hint="Ohne Sondertilgung und Tilgungszuschuss." {...field('principal')}><input value={value.principal} inputMode="decimal" onChange={(e) => onChange({ principal: e.target.value })} /></Field>
      <Field label={<><Term id="remainingDebt">Restschuld</Term> €</>} width="s" hint="Am 31. Dezember." {...field('balance')}><input value={value.balance} inputMode="decimal" onChange={(e) => onChange({ balance: e.target.value })} /></Field>
    </div>
  )
}
