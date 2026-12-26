// Der Abschnitt „Konditionen“ im Fenster eines Darlehens (#1148, Schritt 5), zugeklappt, solange nichts eingetragen ist.
// Regeln und Prüfung in loanTermsForm.ts.
import { dayText, fmtEuro } from '../api'
import type { LoanField, LoanForm } from '../loanForm'
import { addTerm, initialPayment, removeTerm, setTerm } from '../loanTermsForm'
import { LOAN_TERM_KIND_LABELS } from '../../../shared/loans.ts'
import type { LoanTermKind } from '../../../shared/types.ts'
import type { FormErrors } from './ErrorSummary'
import Field from './Field'
import Term from './Term'

const KIND_TEXTS: Record<LoanTermKind, string> = {
  annuity: 'Sie zahlen jeden Monat denselben Betrag, Zinsen und Tilgung zusammen.',
  linear: 'Sie tilgen jeden Monat denselben Betrag, die Zinsen kommen dazu. Die ganze Zahlung wird mit der Zeit kleiner.',
  bullet: 'Sie zahlen nur Zinsen. Ist das Darlehen endfällig, tragen Sie oben das vereinbarte „Ende des Darlehens“ ein. Beginnt danach die Tilgung, legen Sie dafür weitere Konditionen an.',
}

// `amount`: der Betrag, mit dem auch das Speichern rechnet, bei einer Aufstockung der bisherige (`effectiveForm`)
export default function LoanTermsFields({ form, amount, setForm, errors, open, jump }: { form: LoanForm; amount: string; setForm: (f: LoanForm) => void; errors: FormErrors<LoanField>; open: boolean; jump: boolean }) {
  // Hinzufügen und Entfernen verschiebt Zeilen: Meldungen an ihnen gälten dann der falschen.
  const change = (next: LoanForm) => { errors.clear(); setForm(next) }
  const several = form.terms.length > 1
  return (
    <details className="extra-details" open={open} data-autofocus={jump || undefined}>
      <summary>Konditionen</summary>
      <div className="stack">
        <p className="muted m-0">Freiwillig. Mit <Term id="borrowingRate">Sollzins</Term> und Rate schätzt Mietfuchs Zinsen, Tilgung und Restschuld für Jahre, zu denen Sie keinen Wert der Bank eingetragen haben. Beides steht im Darlehensvertrag.</p>
        {form.terms.map((t, i) => {
          const title = i === 0 && t.validFrom === '' ? 'Von Anfang an' : t.validFrom ? `Ab ${dayText(t.validFrom)}` : 'Neue Konditionen'
          const last = i === form.terms.length - 1
          const payment = i === 0 ? initialPayment(amount, t) : null
          return (
            <section key={i} className="field-group" aria-label={several ? `Konditionen: ${title}` : 'Konditionen'}>
              {several && <h4>{title}</h4>}
              {i > 0 && (
                <Field label="Gilt ab" required hint="Der erste Tag mit dem neuen Zins oder der neuen Rate." {...errors.field(`term-from-${i}`)}>
                  <input type="date" value={t.validFrom} onChange={(e) => setForm(setTerm(form, i, { validFrom: e.target.value }))} />
                </Field>
              )}
              <Field label="Art der Rückzahlung" {...errors.field(`term-kind-${i}`)}>
                <select value={t.kind} onChange={(e) => setForm(setTerm(form, i, { kind: e.target.value as LoanTermKind | '' }))}>
                  {t.kind === '' && <option value="">Bitte wählen …</option>}
                  {(['annuity', 'linear', 'bullet'] as const).map((k) => <option key={k} value={k}>{LOAN_TERM_KIND_LABELS[k]}</option>)}
                </select>
              </Field>
              {t.kind !== '' && <p className="muted m-0">{KIND_TEXTS[t.kind]}</p>}
              <div className="field-grid">
                <Field label="Sollzins % im Jahr" width="s" hint="Nicht der Effektivzins. Ohne Zinsen tragen Sie 0 ein." {...errors.field(`term-rate-${i}`)}>
                  <input value={t.rate} inputMode="decimal" onChange={(e) => setForm(setTerm(form, i, { rate: e.target.value }))} />
                </Field>
                {t.kind !== 'bullet' && (
                  <Field label={t.kind === 'linear' ? 'Tilgung im Monat €, ohne Zinsen' : 'Monatsrate €'} width="s" hint={t.kind === 'linear' ? 'Nur die Tilgung, die Zinsen rechnet Mietfuchs dazu.' : 'Zinsen und Tilgung zusammen.'} {...errors.field(`term-payment-${i}`)}>
                    <input value={t.payment} inputMode="decimal" onChange={(e) => setForm(setTerm(form, i, { payment: e.target.value }))} />
                  </Field>
                )}
                {i === 0 && t.kind === 'annuity' && (
                  <Field label="Oder anfängliche Tilgung %" width="s" hint="Wenn Sie die Rate nicht kennen. Gespeichert wird die Rate." {...errors.field('term-initial-0')}>
                    <input value={t.initial} inputMode="decimal" onChange={(e) => setForm(setTerm(form, i, { initial: e.target.value }))} />
                  </Field>
                )}
                {!last && (
                  <Field label="Zinsbindung bis" width="s" {...errors.field(`term-fixed-${i}`)}>
                    <input type="date" value={t.fixedUntil} onChange={(e) => setForm(setTerm(form, i, { fixedUntil: e.target.value }))} />
                  </Field>
                )}
              </div>
              <p role="status" className="m-0">{payment === null ? '' : `Das ergibt eine Monatsrate von ${fmtEuro(payment)}.`}</p>
              {several && last && <p className="muted m-0">Die Zinsbindung dieser Konditionen steht oben unter „Zinsbindung bis“.</p>}
              {i > 0 && <div><button type="button" className="btn small ghost" onClick={() => change(removeTerm(form, i))}>Diese Konditionen entfernen<span className="sr-only">{` (${title})`}</span></button></div>}
            </section>
          )
        })}
        <div><button type="button" className="btn small secondary" onClick={() => change(addTerm(form, amount))}>+ weitere Konditionen ab einem Tag</button></div>
        <p className="muted m-0">Nötig bei einem Anschlusszins oder einer geänderten Rate. Mietfuchs übernimmt die Werte von davor, Sie ändern nur, was neu ist. Frühere Jahre rechnen weiter mit den bisherigen.</p>
      </div>
    </details>
  )
}
