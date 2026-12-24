// Seitenfenster „Wohnungen einlesen“ (#1019): was am gemeinsamen Fenster (TableImportDrawer.tsx) den Wohnungen eigen ist.
import { areaText, UNIT_IMPORT_COLUMNS, UNIT_USAGE_WORDS, type UnitImportColumn, type UnitImportPreview, type UnitImportQuestion, type UnitImportRow } from '../../../shared/unitImport.ts'
import { UNIT_KIND_LABELS } from '../../../shared/unitKind.ts'
import { UNIT_WORDS, unitQuestionLabel } from '../unitImportView'
import ImportRowText from './ImportRowText'
import TableImportDrawer from './TableImportDrawer'

const INTRO = 'Lesen Sie Wohnungen, Gewerbe und Stellplätze aus einer CSV-Datei ein, je Zeile eine Einheit. Sie sehen zuerst, was mit jeder Zeile geschieht. Schon angelegte Wohnungen bleiben, wie sie sind; Leeres ergänzt Mietfuchs nur, wenn Sie es wählen.'

export default function UnitImportDrawer(props: { propertyId: string | undefined; onClose: () => void; onDone: (message: string, rejected: string | null) => void }) {
  return (
    <TableImportDrawer<UnitImportColumn, UnitImportQuestion['field'], UnitImportRow> {...props} path="units" title="Wohnungen einlesen" fileLabel="CSV-Datei mit Wohnungen" tableLabel="Vorschau der Wohnungen" intro={INTRO}
      words={UNIT_WORDS} questionLabel={unitQuestionLabel} targets={() => UNIT_IMPORT_COLUMNS} remark={(p) => (p as UnitImportPreview).remark}
      cells={[
        { label: 'Wohnung', cell: (r) => <ImportRowText row={r} /> },
        { label: 'Art und Nutzung', cell: (r) => [r.unitKind && UNIT_KIND_LABELS[r.unitKind], r.usage && UNIT_USAGE_WORDS[r.usage]].filter(Boolean).join(', ') || '-' },
        { label: 'Fläche', numeric: true, cell: (r) => (r.areaM2 === null ? '-' : areaText(r.areaM2)) },
      ]} />
  )
}
