// Das Anschreiben je Mietverhältnis (#415): aus den Texten der Ebenen und den Zahlen der Abrechnung,
// mit den Bausteinen und Platzhaltern aus shared/letter.ts. Der Server setzt die Werte ein, damit das,
// was beim Abschluss einfriert, genau das ist, was die Seite gezeigt hat; die Oberfläche wählt nur
// noch, welche Bausteine erscheinen, und setzt Datum und Zahl der Belege ein.
//
// Die Berechnung kennt das Anschreiben nicht: Es hängt an der Route (`letters` neben `statements`),
// und `deviation` vergleicht weiter nur Zahlen.
import type { Property, StatementLetter, TakenConflict } from '../../shared/types.ts'
import { lettersOf, type LetterSource } from '../../shared/letter.ts'
import type { Executor } from './db/client.ts'
import { readInstallationAdjustRules, readInstallationLetterDates, readInstallationLetterTexts, readPropertyAdjustRules, readPropertyLetterDates, readPropertyLetterTexts, readTakenSteps, readTenancyLetters } from './db/letters.ts'
import { effectiveAdjustRules } from '../../shared/adjustRules.ts'
import { effectiveLetterDates } from '../../shared/letterDates.ts'

// Der Schlüssel der Anpassungen je Mieter steht in db/letters.ts (`letterDoc`), eine Stelle.
export { letterDoc } from './db/letters.ts'

// Liest alles, was `lettersOf` braucht: die Texte aller Ebenen und die Anpassungen je Mieter.
export async function lettersFor(
  db: Executor,
  s: Parameters<typeof lettersOf>[0],
  // `openBaseRent` (#1013): die offene Grundmiete je Mietverhältnis mit gewählter Aufrechnung; ohne sie keine Aufrechnung.
  ctx: { settings: LetterSource['settings'], property: Property | null, tenancies: LetterSource['tenancies'], units?: LetterSource['units'], costItems?: LetterSource['costItems'], deposits?: LetterSource['deposits'], doc: string, asOf: string, openBaseRent?: (tenancyIds: string[]) => LetterSource['openBaseRent'] },
  // #762: nimmt auf, wo das Anschreiben von der übernommenen Stufe abweicht (nur für die Anzeige einer offenen Abrechnung)
  conflicts?: TakenConflict[],
): Promise<Record<string, StatementLetter>> {
  const ids = s.statements.map((st) => st.tenancyId)
  const own = await readTenancyLetters(db, ctx.doc, ids)
  const chosen = Object.entries(own).flatMap(([id, l]) => (l.offset === true ? [id] : []))
  const openBaseRent = chosen.length > 0 ? ctx.openBaseRent?.(chosen) : undefined
  return lettersOf(s, {
    settings: ctx.settings,
    property: ctx.property,
    tenancies: ctx.tenancies,
    units: ctx.units,
    costItems: ctx.costItems,
    deposits: ctx.deposits,
    installation: await readInstallationLetterTexts(db),
    propertyTexts: ctx.property ? await readPropertyLetterTexts(db, ctx.property.id) : {},
    own,
    taken: await readTakenSteps(db, ctx.doc, ids),
    asOf: ctx.asOf,
    // #947: die Vorgaben der Anpassung, je Angabe das Objekt vor der Vorlage aller Objekte
    adjustRules: effectiveAdjustRules(await readInstallationAdjustRules(db), ctx.property ? await readPropertyAdjustRules(db, ctx.property.id) : null),
    // #1038: die Termine der Vorlage, je Angabe das Objekt vor der Vorlage aller Objekte
    letterDates: effectiveLetterDates(await readInstallationLetterDates(db), ctx.property ? await readPropertyLetterDates(db, ctx.property.id) : null),
    ...(openBaseRent ? { openBaseRent } : {}),
  }, conflicts)
}
