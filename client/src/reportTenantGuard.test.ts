// Wächter (#1168): Zeigt ein Bericht am Bildschirm Namen von Mietern, öffnen sie die Akte, über `TenantName` oder `TenantText`, in
// Tabellen aus reportList.ts über `tenants` an der Spalte. Ein neuer Bericht muss sich hier einordnen. Dass die Akte des Richtigen
// aufgeht, prüft components/reportTenantLinks.test.tsx.
import { expect, test } from 'vitest'
import type { ReportViewId } from './reports'

const files = import.meta.glob<string>(['./*.ts', './components/*.tsx', '!./**/*.test.*'], { query: '?raw', import: 'default', eager: true })
const source = (path: string): string => files[path] ?? expect.fail(`${path} fehlt`)

// Dateien, in denen die Namen des Berichts stehen; `null`: Er nennt keinen Mieter
const REPORTS: Record<ReportViewId, { names: string[] } | { none: string[] }> = {
  surplus: { none: ['./surplusView.ts', './components/SurplusYearsReport.tsx'] },
  costPerM2: { none: ['./costPerAreaView.ts', './components/CostPerAreaReport.tsx'] },
  rentHistory: { names: ['./components/RentHistoryReport.tsx'] },
  vacancy: { names: ['./components/VacancyReport.tsx'] },
  resultHistory: { names: ['./components/ResultHistoryReport.tsx'] },
  maintenance: { none: ['./maintenanceHistoryView.ts', './components/MaintenanceHistoryReport.tsx'] },
  costsByUnit: { none: ['./components/CostsByUnitReport.tsx'] },
  tenantResults: { names: ['./components/TenantOverviewTable.tsx'] },
  occupancy: { names: ['./components/OccupancyReport.tsx'] },
  wasteReport: { none: ['./wasteReportView.ts', './components/WasteReport.tsx'] },
  costsOverview: { none: ['./costsOverviewView.ts', './components/CostsOverviewReport.tsx'] },
  settlementClaims: { names: ['./settlementClaimsReportView.ts'] },
  rentIncreases: { names: ['./rentIncreaseReportView.ts'] },
  deposits: { names: ['./depositsReportView.ts'] },
  openItems: { names: ['./openItemsView.ts'] },
  rentIncome: { names: ['./rentIncomeView.ts'] },
  comparison: { none: ['./components/ComparisonReport.tsx'] },
  consumption: { names: ['./consumptionView.ts'] },
  meters: { none: ['./metersReportView.ts', './components/MetersReport.tsx'] },
  propertyReturn: { none: ['./components/PropertyReturnReport.tsx'] },
}

test.each(Object.entries(REPORTS))('%s: Namen von Mietern öffnen die Akte, oder der Bericht nennt keine', (_id, r) => {
  if ('names' in r) for (const f of r.names) expect(source(f), f).toMatch(f.endsWith('.tsx') ? /<Tenant(Name|Text)\b/ : /\btenants: /)
  else for (const f of r.none) expect(source(f), f).not.toMatch(/\btenantName\b/)
})

// Alles, was die Berichte zeichnet: jede Komponente mit ReportFrame und die Bausteine oben
const drawn = Object.entries(files).filter(([path, text]) => text.includes('<ReportFrame') || Object.values(REPORTS).some((r) => 'names' in r && r.names.includes(path))).filter(([path]) => path.endsWith('.tsx'))
test('kein Name steht in einem Bericht als bloßer Text', () => {
  expect(drawn.length).toBeGreaterThan(15)
  // Ein verborgener Zusatz an einem Knopf („Kaution führen Erika“) zählt nicht. `{r.tenantName}` oder `{r.tenant}` als Inhalt; als Eigenschaft (`name={r.tenantName}`) steht ein `=` davor
  expect(drawn.flatMap(([path, text]) => [...text.replace(/<span className="sr-only">.*?<\/span>/g, '').matchAll(/(?<![=$])\{\w+\.(?:tenantName|tenant)\}/g)].map((m) => `${path}: ${m[0]}`))).toEqual([])
})

test('eine Spalte, deren Zelle den Namen nennt, sagt auch, wessen Akte er öffnet', () => {
  const columns = Object.entries(files).filter(([path, text]) => path.endsWith('.ts') && text.includes("from './reportList'")).flatMap(([path, text]) => text.split('\n').map((line) => ({ path, line })))
  const named = columns.filter(({ line }) => /\blines: \(.*(?:tenantName|\bwho\()/.test(line) && /\blabel: /.test(line))
  expect(named.length).toBeGreaterThan(4)
  // Die Spalte der Mieteinnahmen steht auf mehreren Zeilen
  expect(named.filter(({ line }) => !/tenants: /.test(line) && !line.trimEnd().endsWith("''],")).map((c) => `${c.path}: ${c.line.trim()}`)).toEqual([])
})
