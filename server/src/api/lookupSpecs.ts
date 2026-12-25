// Nachschlagen (#1304): Rechtsregeln und Lexikon, nur beschrieben; Rümpfe in lookup.ts. Beides ist fester Text von Mietfuchs
// ohne eine Angabe des Vermieters, deshalb genügt jeder gültige Schlüssel (`permission: null`).
//
// **Liste und Einzelabruf**: Alles zusammen wäre über 400.000 Zeichen. Die Liste nennt nur, was zur Wahl nötig ist.
import * as z from 'zod'
import { TERM_TOPICS } from '../../../shared/glossary.ts'
import type { SourceCheck, SourceRank, Timing } from '../../../shared/law/register.ts'
import { SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH } from '../../../shared/search.ts'
import { describeAction, inputOf, text, type Assert, type Same } from './define.ts'
import { day } from './specs.ts'

const QUERY_PROBLEM = `Der Suchtext ist ungültig: Erwartet werden ${SEARCH_MIN_LENGTH} bis ${SEARCH_MAX_LENGTH} Zeichen.`
export const query = z.string({ error: QUERY_PROBLEM }).trim().min(SEARCH_MIN_LENGTH, { error: QUERY_PROBLEM }).max(SEARCH_MAX_LENGTH, { error: QUERY_PROBLEM })
const filter = query.optional().describe('nur Einträge, in denen jedes dieser Wörter vorkommt, etwa „Kaution“ oder „§ 556“; am besten ein oder zwei Wörter. Ohne die Angabe alle')
const ENTRY = /^[A-Za-z0-9.-]{1,100}$/
const lawAsOf = day.describe('Rechtsstand: der Tag, an dem zuletzt ein Eintrag dieser Sammlung an der Quelle geprüft wurde')

// ---------- Rechtsregeln ----------
export const LawRuleKindSchema = z.enum(['rule', 'value'])
export const TimingSchema = z.enum(['periodStart', 'incurred', 'overlap', 'eventDate', 'deliveryYear'])
export const SourceRankSchema = z.enum(['law', 'court', 'technical', 'practice', 'software', 'interpretation'])
export const SourceCheckSchema = z.enum(['checked', 'adopted', 'unchecked'])
const head = {
  id: z.string().describe('Kennung des Eintrags für get_law_rule'),
  kind: LawRuleKindSchema.describe('rule Regel, nach der Mietfuchs eine Abrechnung prüft, in Worten; value Wert, eine Frist oder ein Satz, mit dem Mietfuchs rechnet oder den es nennt'),
  title: z.string(),
  norm: z.string().describe('Rechtsgrundlage; bei Auslegung oder Praxis die Entscheidung oder Herkunft'),
}
const listProblem = 'Die Kennung ist ungültig.'

export const listLawRules = describeAction({
  name: 'list_law_rules',
  title: 'Rechtsregeln auflisten',
  description: 'Listet die Rechtsregeln, Fristen und Werte, mit denen Mietfuchs arbeitet (Betriebskosten, Heizkosten, CO₂-Kosten, Miete, Kaution, Steuer, Prüfpflichten, Feiertage), je mit Rechtsgrundlage. Inhalt, Gültigkeit und Fundstelle stehen in get_law_rule. Keine vollständige Rechtssammlung: Was fehlt, ist nicht ungeregelt.',
  path: '/law-rules',
  permission: null,
  input: inputOf({ query: filter }),
  output: z.object({ lawAsOf, rules: z.array(z.object(head).meta({ id: 'LawRuleHead' })) }),
})

export const getLawRule = describeAction({
  name: 'get_law_rule',
  title: 'Eine Rechtsregel mit Fundstelle',
  description: 'Eine Rechtsregel mit allen Fassungen, je mit Gültigkeit, Inhalt, Fundstelle und Tag der Prüfung. Maßgeblich ist die Fassung, die zum Zeitraum der Frage gilt, nicht einfach die letzte. Werte, die der Vermieter selbst eingetragen hat, stehen hier nicht. Eine Auskunft über den Einzelfall ist das nicht.',
  path: '/law-rules/{ruleId}',
  permission: null,
  input: inputOf({ ruleId: text(ENTRY, listProblem).describe('Kennung der Regel aus list_law_rules') }),
  output: z.object({
    lawAsOf, ...head,
    timing: TimingSchema.nullable().describe('welche Fassung gilt, entscheidet: periodStart Beginn des Abrechnungszeitraums, incurred anteilig der Zeitraum, in dem die Kosten anfielen, overlap jeder Zeitraum, der in die Gültigkeit hineinreicht, eventDate Tag des Ereignisses, etwa Zugang, Einbau oder Fälligkeit, deliveryYear Lieferjahr des Brennstoffs; null bei einer Regel in Worten'),
    versions: z.array(z.object({
      text: z.string().describe('Inhalt in Worten. Tabellen sind nur zusammengefasst; ihre Werte stehen in der Fundstelle'),
      validFrom: day.nullable().describe('erster Tag der Gültigkeit; null: ohne festgehaltenen Beginn'),
      validTo: day.nullable().describe('letzter Tag der Gültigkeit; null: kein Ende bekannt'),
      enacted: z.string().nullable().describe('Fassung des Gesetzes, an der der Wert gelesen wurde, oder bei einer Auslegung, wo sie festgelegt ist'),
      source: z.object({
        rank: SourceRankSchema.describe('law Gesetz oder Verordnung, court Rechtsprechung, technical technische Regel, practice übliche Praxis, software Verhalten anderer Programme, interpretation Auslegung von Mietfuchs, rechtlich nicht gesichert'),
        cite: z.string().describe('Fundstelle'), url: z.string().describe('Adresse der Quelle'),
        retrievedOn: day.describe('Tag, an dem die Quelle geprüft wurde'),
        check: SourceCheckSchema.describe('checked an der Quelle gelesen, adopted aus einer früheren Prüfung übernommen, unchecked nicht bestätigt'),
      }).nullable().describe('null bei einer Regel in Worten: Dort gelten norm und lawAsOf'),
    })).describe('älteste Fassung zuerst'),
  }),
})

// ---------- Lexikon ----------
export const TermTopicSchema = z.enum(TERM_TOPICS)
const TOPICS = 'costs Kosten und Verteilung, tenants Mieter und Zahlungen, period Zeitraum und Fristen, meters Zähler, heating Heizung, co2 CO₂-Kosten, condo Eigentumswohnung, tax Steuer, operation Betrieb'
const term = {
  id: z.string().describe('Kennung des Begriffs für get_glossary_term'),
  title: z.string(),
  topic: TermTopicSchema.describe(`Thema: ${TOPICS}`),
}
export const listGlossary = describeAction({
  name: 'list_glossary',
  title: 'Begriffe des Lexikons auflisten',
  description: 'Listet die Begriffe, die das Lexikon von Mietfuchs erklärt, etwa Umlageschlüssel, Kappungsgrenze oder Restschuld, alphabetisch. Die Erklärung steht in get_glossary_term.',
  path: '/glossary',
  permission: null,
  input: inputOf({ query: filter, topic: z.enum(TERM_TOPICS, { error: 'Dieses Thema gibt es nicht.' }).optional().describe(`nur ein Thema: ${TOPICS}`) }),
  output: z.object({ terms: z.array(z.object(term).meta({ id: 'TermHead' })) }),
})
export const getGlossaryTerm = describeAction({
  name: 'get_glossary_term',
  title: 'Einen Begriff erklären',
  description: 'Die Erklärung eines Begriffs, wie Mietfuchs sie dem Vermieter zeigt: was er bedeutet, ein Beispiel, wozu man ihn braucht und die Rechtsgrundlage. Beispiele rechnen mit erfundenen Zahlen, nicht mit denen des Vermieters.',
  path: '/glossary/{termId}',
  permission: null,
  input: inputOf({ termId: text(ENTRY, listProblem).describe('Kennung des Begriffs aus list_glossary') }),
  output: z.object({
    lawAsOf, ...term,
    short: z.string().describe('kurze Erklärung'),
    points: z.array(z.string()).describe('dazu in Stichpunkten'),
    more: z.array(z.object({ heading: z.string().nullable().describe('Überschrift des Absatzes'), text: z.string() })).describe('ausführliche Erklärung'),
    example: z.array(z.string()).describe('Beispiel mit erfundenen Zahlen'),
    needed: z.string().describe('wann der Vermieter das braucht'),
    norm: z.string().nullable().describe('Rechtsgrundlage; null, wo es keine gibt'),
  }),
})

export type LookupChecks = [
  Assert<Same<z.output<typeof TimingSchema>, Timing>>, Assert<Same<z.output<typeof SourceRankSchema>, SourceRank>>, Assert<Same<z.output<typeof SourceCheckSchema>, SourceCheck>>,
]
