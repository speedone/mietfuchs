// Ein eingefrorener Stand **ohne Kennung** (Format 0, wie bis 0.19.0 und aus einer db.json), für Tests, die mit
// `closeSettlement`/`closeHeatingSettlement` unmittelbar einen Abschluss anlegen (#759, K7 der Durchsicht).
//
// Im Betrieb nimmt das Repository nur einen Stand aus `stampFrozen` (server/src/frozenStand.ts, `StorableSettlement`);
// ein Schreiber ohne Stempel übersetzt nicht. Ein Test, der bewusst einen Stand von vor der Kennung einfügt, sagt es mit
// diesem Helfer. Er ändert den Stand nicht, er gibt ihm nur den Typ.
//
// Liegt in testing/ und nicht in test/, weil `node --test` jede Datei unter test/ ausführt.
import type { StorableSettlement } from '../src/frozenStand.ts'

export function formatZeroStand<T>(settlement: T): T & StorableSettlement {
  // Die Marke gibt es nur im Typ; zur Laufzeit ist es derselbe Stand ohne Kennung.
  return settlement as T & StorableSettlement
}
