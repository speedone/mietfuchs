// Alle Aktionen der Schnittstelle (#1244); daraus entstehen Routen (routes.ts) und OpenAPI (openapi.ts). Je Thema eine Datei,
// damit eine neue Aktion diese hier nicht berührt:
//
// 1. Beschreiben mit `describeAction` in <thema>Specs.ts (Muster: specs.ts), samt Abgleich mit shared/types.ts.
// 2. Rumpf mit `action` in <thema>.ts, eingetragen in dessen Liste; Helfer in action.ts. Was der Bestand nicht hergibt,
//    kommt in den Typ `…Source` dort und wird in index.ts gefüllt.
// 3. Abruf und Prüfbestand in server/testing/apiThemes/<thema>.ts, eigene Prüfungen in einer eigenen Testdatei.
// 4. Tabelle in docs/schnittstelle.md an der vorgesehenen Stelle.
import type { Action } from './action.ts'
import { COST_ACTIONS } from './costs.ts'
import { FIND_ACTIONS } from './find.ts'
import { BASE_ACTIONS } from './handlers.ts'
import { LEDGER_ACTIONS } from './ledger.ts'
import { LOOKUP_ACTIONS } from './lookup.ts'
import { METER_ACTIONS } from './meters.ts'
import { REPORT_ACTIONS } from './reports.ts'

export const ACTIONS: readonly Action[] = [...BASE_ACTIONS, ...METER_ACTIONS, ...COST_ACTIONS, ...LEDGER_ACTIONS, ...REPORT_ACTIONS, ...FIND_ACTIONS, ...LOOKUP_ACTIONS]
