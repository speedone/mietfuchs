// Was „Brief schreiben“ (#1226) und die Liste „Eigene Vorlagen“ in den Einstellungen (#1309) an einer Vorlage gemeinsam
// haben: das Feld für den Namen und der Hinweis auf den Namen eines Mieters. Die Textfelder stehen in FreeLetterFields.tsx,
// Laden und Speichern in letterTemplates.ts.
import { FREE_LETTER_NAME_MAX } from '../../../shared/freeLetter.ts'
import type { FreeLetterAudience, FreeLetterTexts } from '../../../shared/types.ts'
import { quotedNames, tenantNamesIn } from '../letterNames'
import type { useFormError } from './ErrorSummary'
import Field from './Field'
import { NoticeBox } from './Notice'

export function TemplateNamesNotice({ audience, texts, tenantNames }: { audience: FreeLetterAudience; texts: FreeLetterTexts; tenantNames: readonly string[] }) {
  const found = tenantNamesIn(Object.values(texts).join('\n'), tenantNames)
  return found.length === 0 ? null
    : <NoticeBox level="warning" action={`Im Text steht ${quotedNames(found)}, der Name eines Mieters. In der Vorlage stünde er in jedem Brief.${audience === 'tenant' ? ' Nehmen Sie stattdessen {Name} oder {Anrede}.' : ''}`} />
}

export function TemplateNameField({ audience, name, errors, required = false, onChange }: {
  audience: FreeLetterAudience
  name: string
  errors: ReturnType<typeof useFormError<string>>
  // Nur im Fenster der Vorlage: In „Brief schreiben“ druckt man auch ohne
  required?: boolean
  onChange: (name: string) => void
}) {
  return (
    <Field label="Name der Vorlage" required={required} {...errors.field('name')}>
      <input value={name} maxLength={FREE_LETTER_NAME_MAX} placeholder={audience === 'tenant' ? 'z. B. Hinweis Schornsteinfeger' : 'z. B. Reklamation'} onChange={(e) => { onChange(e.target.value); errors.clearField('name') }} />
    </Field>
  )
}
