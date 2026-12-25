// Nachschlagen (#1304): Rechtsregeln und Lexikon; beschrieben in lookupSpecs.ts. Liest nur shared/, nie den Bestand: Auch
// Werte, die der Vermieter für noch nicht veröffentlichte Zahlen einträgt (`law_overrides`), stehen hier nicht.
import { compareName } from '../../../shared/compareName.ts'
import { explainedText, GLOSSARY, type Term } from '../../../shared/glossary.ts'
import { LAW_PARAMS } from '../../../shared/law/params.ts'
import { LAW_AS_OF } from '../../../shared/law/register.ts'
import { RULES } from '../../../shared/law/rules.ts'
import { foldSearch, matchTier, searchWords } from '../../../shared/search.ts'
import { action, ApiProblem, type Action } from './action.ts'
import { getGlossaryTerm, getLawRule, listGlossary, listLawRules } from './lookupSpecs.ts'

const NO_RULE = 'Diese Rechtsregel gibt es nicht. Welche es gibt, nennt /law-rules.'
const NO_TERM = 'Diesen Begriff gibt es im Lexikon nicht. Welche es gibt, nennt /glossary.'

// Mit Suchtext die besten Treffer zuerst, sonst alles in seiner Reihenfolge
type Entry<T> = { value: T, title: string, text: string }
const entryOf = <T>(value: T, title: string, texts: readonly string[]): Entry<T> => ({ value, title: foldSearch(title), text: foldSearch([title, ...texts].join(' ')) })
function pick<T>(entries: readonly Entry<T>[], query: string | undefined): T[] {
  if (query === undefined) return entries.map((e) => e.value)
  const words = searchWords(query)
  return entries.flatMap((e) => {
    const tier = matchTier(words, e.title, e.text)
    return tier === null ? [] : [{ tier, value: e.value }]
  }).sort((a, b) => a.tier - b.tier).map((e) => e.value)
}

// ---------- Rechtsregeln ----------
type Head = { id: string, kind: 'rule' | 'value', title: string, norm: string }
const ruleHead = (r: (typeof RULES)[number]): Head => ({ id: r.code, kind: 'rule', title: r.title, norm: r.norm })
const valueHead = (p: (typeof LAW_PARAMS)[number]): Head => ({ id: p.id, kind: 'value', title: p.title, norm: p.norm })
const LAWS = [
  ...RULES.map((r) => entryOf(ruleHead(r), r.title, [r.norm, r.summary])),
  ...LAW_PARAMS.map((p) => entryOf(valueHead(p), p.title, [p.norm, ...p.versions.flatMap((v) => [p.describe(v.value), v.source.cite])])),
]

const laws = action(listLawRules, async ({ query }) => ({ lawAsOf: LAW_AS_OF, rules: pick(LAWS, query) }))
const law = action(getLawRule, async ({ ruleId }) => {
  const rule = RULES.find((r) => r.code === ruleId)
  if (rule) {
    return { lawAsOf: LAW_AS_OF, ...ruleHead(rule), timing: null, versions: [{ text: rule.summary, validFrom: rule.validFrom ?? null, validTo: rule.validTo ?? null, enacted: null, source: null }] }
  }
  const param = LAW_PARAMS.find((p) => p.id === ruleId)
  if (!param) throw new ApiProblem(404, NO_RULE)
  return {
    lawAsOf: LAW_AS_OF, ...valueHead(param), timing: param.timing,
    versions: param.versions.map((v) => ({
      text: param.describe(v.value), validFrom: v.validFrom ?? null, validTo: v.validTo ?? null, enacted: v.enacted,
      source: { rank: v.source.rank, cite: v.source.cite, url: v.source.url, retrievedOn: v.source.retrieved, check: v.source.checked },
    })),
  }
})

// ---------- Lexikon ----------
const TERMS = new Map<string, Term>(Object.entries(GLOSSARY).sort(([, a], [, b]) => compareName(a.title, b.title)))
const TERM_ENTRIES = [...TERMS].map(([id, t]) => entryOf({ id, title: t.title, topic: t.topic }, t.title, [...explainedText(t), t.norm ?? '']))

const glossary = action(listGlossary, async ({ query, topic }) => ({ terms: pick(TERM_ENTRIES, query).filter((t) => topic === undefined || t.topic === topic) }))
const term = action(getGlossaryTerm, async ({ termId }) => {
  const t = TERMS.get(termId)
  if (!t) throw new ApiProblem(404, NO_TERM)
  return {
    lawAsOf: LAW_AS_OF, id: termId, title: t.title, topic: t.topic, short: t.short, points: [...t.points ?? []],
    more: (t.more ?? []).map((m) => (typeof m === 'string' ? { heading: null, text: m } : { heading: m.heading, text: m.text })),
    example: [t.example, ...t.exampleMore ?? []], needed: t.needed, norm: t.norm ?? null,
  }
})

export const LOOKUP_ACTIONS: readonly Action[] = [laws, law, glossary, term]
