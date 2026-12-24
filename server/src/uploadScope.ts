// Welche Belege eine Seite braucht (#1079): `GET /api/uploads?property=` und `?unlinked=1`.
//
// Bei 50 Objekten liegen rund 26.000 Belege im Ordner, und die ganze Liste ist 12,7 MB groß. Jede Seite lud sie, die
// Seitenleiste dazu die Positionen aller Objekte (für die Zahl am Eingang), zusammen rund 17 MB je Seitenwechsel. Die
// Seiten eines Objekts (Abrechnung, Cockpit, Kosten, je Objekt die Übersicht aller Objekte) fragen nur nach den Belegen
// des Objekts, die Zahl am Eingang nur nach den Belegen ohne Position.
//
// **Belege des Objekts** sind die, auf die eine seiner Positionen zeigt (`invoiceFile`), an deren gebuchten Zeilen eine
// seiner Positionen hängt (`bookedItemIds`), deren Auswertung ihm gilt, und die im Posteingang ihm zugedacht sind
// (`uploads.property_id`). Mehr liest keine dieser Seiten: Belegabdeckung und gebuchte Belege fragen nur nach Positionen
// des Objekts (die Teile einer Quelle gehören demselben Objekt), die Seite Kosten nach dem Beleg einer ihrer Positionen.
//
// **Ohne Position** heißt, wie `receiptCards` in client/src/receipts.ts es entscheidet: keine Position zeigt auf den
// Beleg, und keine seiner gebuchten Zeilen hängt an einer Position, die es gibt. Mit Objekt (`?unlinked=1&property=`,
// die Zahl am Eingang) nur die, die im Eingang dieses Objekts stehen können: ihm zugedacht oder keinem (`fitsPlacement`
// in client/src/receipts.ts); ein Beleg ohne Zeile ist keinem zugedacht.

// Ein Beleg an einem Darlehen (#1148, `loanFiles`: Beleg zu den beteiligten Objekten) ist nicht ohne Zuordnung und gehört zu
// jedem dieser Objekte.

type ItemRef = { readonly id: string; readonly propertyId: string; readonly invoiceFile?: string | null | undefined }
type LinkRef = { readonly bookedItemIds: readonly string[]; readonly assessment: { readonly propertyId: string | null } | null }
type RowRef = { readonly propertyId: string | null }

export type UploadScope = { kind: 'property'; propertyId: string } | { kind: 'unlinked'; propertyId?: string }

// Die Namen der Belege im Umfang, aus allen Namen im Ordner (`files`).
export function filesInScope(scope: UploadScope, a: {
  files: Iterable<string>
  rows: ReadonlyMap<string, RowRef>
  links: ReadonlyMap<string, LinkRef>
  costItems: readonly ItemRef[]
  loanFiles?: ReadonlyMap<string, ReadonlySet<string>>
}): Set<string> {
  const out = new Set<string>()
  if (scope.kind === 'unlinked') {
    const itemIds = new Set(a.costItems.map((c) => c.id))
    const referenced = new Set(a.costItems.flatMap((c) => (c.invoiceFile ? [c.invoiceFile] : [])))
    for (const file of a.files) {
      if (referenced.has(file) || a.loanFiles?.has(file)) continue
      const placed = a.rows.get(file)?.propertyId ?? null
      if (scope.propertyId !== undefined && placed !== null && placed !== scope.propertyId) continue
      if ((a.links.get(file)?.bookedItemIds ?? []).some((id) => itemIds.has(id))) continue
      out.add(file)
    }
    return out
  }
  const own = a.costItems.filter((c) => c.propertyId === scope.propertyId)
  const ownIds = new Set(own.map((c) => c.id))
  const wanted = new Set(own.flatMap((c) => (c.invoiceFile ? [c.invoiceFile] : [])))
  for (const [file, link] of a.links) {
    if (link.assessment?.propertyId === scope.propertyId || link.bookedItemIds.some((id) => ownIds.has(id))) wanted.add(file)
  }
  for (const [file, row] of a.rows) if (row.propertyId === scope.propertyId) wanted.add(file)
  for (const [file, owners] of a.loanFiles ?? []) if (owners.has(scope.propertyId)) wanted.add(file)
  for (const file of a.files) if (wanted.has(file)) out.add(file)
  return out
}
