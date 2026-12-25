// Logo und Briefpapier für alle Objekte (#415, Teil 2b), in den Einstellungen als Zeile der Liste „Vorlagen für
// Schreiben“ (#991). Die Zeile zeigt nur an; bearbeitet und erklärt wird im Seitenfenster.
import { useCallback, useEffect, useState } from 'react'
import type { LetterDesigns } from '../../../shared/types.ts'
import { api, errorText } from '../api'
import { useReloadAfterRevert } from '../revertReload'
import TemplateRow from './TemplateRow'
import LetterDesignDrawer, { designSummary, sendLetterDesign } from './LetterDesignDrawer'
import { asLetterDesigns } from '../letterDesignView'
import { useToast } from './feedback'

export default function LetterDesignCard() {
  const [designs, setDesigns] = useState<LetterDesigns | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const toast = useToast()
  const load = useCallback(() => api<unknown>('/api/letter-design').then((d) => { setDesigns(asLetterDesigns(d)); setError('') }).catch((e) => setError(errorText(e))), [])
  useEffect(() => { void load() }, [load])
  useReloadAfterRevert(load, open)

  return (
    <TemplateRow title="Logo und Briefpapier" error={error} onEdit={designs ? () => setOpen(true) : null} status={designs && designSummary(designs.installation)}>
      {designs && (
        <LetterDesignDrawer
          open={open}
          level="installation"
          title="Logo und Briefpapier"
          stored={designs.installation}
          installation={designs.installation}
          onClose={() => setOpen(false)}
          onSave={async (payload) => {
            await sendLetterDesign('/api/letter-design', payload)
            setOpen(false)
            await load()
            toast('Logo und Briefpapier gespeichert.')
          }}
        />
      )}
    </TemplateRow>
  )
}
