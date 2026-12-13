// #947: Vorgaben der Vorlage des Anschreibens für die Anpassung der Vorauszahlung, für Server (Anschreiben, `lettersOf`) und
// Oberfläche (Vorlage, Seitenfenster des Mieters). § 560 Abs. 4 BGB: „Sind Betriebskostenvorauszahlungen vereinbart worden,
// so kann jede Vertragspartei nach einer Abrechnung durch Erklärung in Textform eine Anpassung auf eine angemessene Höhe
// vornehmen.“ (gelesen auf gesetze-im-internet.de am 13.12.2026). Ein Recht, keine Pflicht: Wer nicht anpasst, behält die
// bisherige Vorauszahlung. Deshalb darf die Vorlage Erhöhungen oder Senkungen ganz abschalten oder erst ab einer Schwelle
// vorschlagen; darunter gilt „Keine Anpassung ankündigen“. Eine Wahl am einzelnen Mieter geht vor.
//
// Die Vorgaben von Mietfuchs ergeben das Verhalten vor #947: jede Änderung vorschlagen, auf volle Euro gerundet.
import type { AdjustRules, AdjustRulesLayer } from './types.ts'
import { euro } from './costItem.ts'

export const DEFAULT_ADJUST_RULES: AdjustRules = { raise: true, lower: true, raiseMinCents: 0, lowerMinCents: 0, stepCents: 100 }
// Wählbare Schritte der Rundung in Cent (1, 5, 10, 20 und 50 €); die Datenbank sichert dieselbe Liste zu (schema.ts).
export const ADJUST_STEPS = [100, 500, 1000, 2000, 5000] as const
// Obergrenze einer Schwelle (1.000 € im Monat), damit ein Tippfehler nicht jede Anpassung unterdrückt, ohne aufzufallen.
export const ADJUST_MIN_MAX_CENTS = 100000
const KEYS = ['raise', 'lower', 'raiseMinCents', 'lowerMinCents', 'stepCents'] as const

// Was gilt: je Angabe das Objekt, sonst die Vorlage aller Objekte, sonst die Vorgabe von Mietfuchs.
export function effectiveAdjustRules(installation: AdjustRulesLayer | null | undefined, property: AdjustRulesLayer | null | undefined): AdjustRules {
  const pick = <K extends keyof AdjustRules>(k: K): AdjustRules[K] => property?.[k] ?? installation?.[k] ?? DEFAULT_ADJUST_RULES[k]
  return { raise: pick('raise'), lower: pick('lower'), raiseMinCents: pick('raiseMinCents'), lowerMinCents: pick('lowerMinCents'), stepCents: pick('stepCents') }
}

// Der Vorschlag auf den Schritt gerundet, kaufmännisch wie der Vorschlag selbst (calc.ts rundet auf volle Euro; gerundet
// wird von diesem Betrag aus, die Berechnung bleibt unverändert). Ein Vorschlag über 0 bleibt mindestens ein Schritt,
// sonst entfiele er beim Runden ganz.
export function steppedSuggestion(cents: number, stepCents: number): number {
  if (cents <= 0) return 0
  if (stepCents <= 100) return cents
  return Math.max(stepCents, Math.round(cents / stepCents) * stepCents)
}

export type AdjustWithheld = 'raiseOff' | 'lowerOff' | 'raiseBelow' | 'lowerBelow'

// Hält die Vorgabe den Vorschlag zurück? Verglichen wird mit dem „bisher“ des Briefs (die letzte Rate vor dem Monat der
// Anpassung, `prepaymentBeforeFrom`). „Mindestens X €“: genau an der Schwelle wird vorgeschlagen.
export function withheldBy(rules: AdjustRules, newCents: number, beforeCents: number): AdjustWithheld | null {
  const delta = newCents - beforeCents
  if (delta > 0) return !rules.raise ? 'raiseOff' : delta < rules.raiseMinCents ? 'raiseBelow' : null
  if (delta < 0) return !rules.lower ? 'lowerOff' : -delta < rules.lowerMinCents ? 'lowerBelow' : null
  return null
}

// Der Satz für das Seitenfenster des Mieters: warum die Vorgabe nichts ankündigt, und wie es doch geht.
export function withheldText(w: AdjustWithheld, rules: AdjustRules, newCents: number, beforeCents: number): string {
  const delta = Math.abs(newCents - beforeCents)
  const way = 'Soll das Anschreiben ihn trotzdem ankündigen, wählen Sie oben den Vorschlag von Mietfuchs.'
  switch (w) {
    case 'raiseOff': return `Die Vorlage schlägt keine Erhöhungen vor; der Vorschlag von ${euro(newCents)} läge über der bisherigen Vorauszahlung von ${euro(beforeCents)}. ${way}`
    case 'lowerOff': return `Die Vorlage schlägt keine Senkungen vor; der Vorschlag von ${euro(newCents)} läge unter der bisherigen Vorauszahlung von ${euro(beforeCents)}. ${way}`
    case 'raiseBelow': return `Der Vorschlag erhöht die Vorauszahlung um ${euro(delta)}; die Vorlage schlägt Erhöhungen erst ab mindestens ${euro(rules.raiseMinCents)} im Monat vor. ${way}`
    case 'lowerBelow': return `Der Vorschlag senkt die Vorauszahlung um ${euro(delta)}; die Vorlage schlägt Senkungen erst ab mindestens ${euro(rules.lowerMinCents)} im Monat vor. ${way}`
  }
}

// Die Vorgaben in einem Satz, für die Karte der Vorlage.
export function adjustRulesSummary(r: AdjustRules): string {
  const part = (on: boolean, min: number, what: string) => (!on ? `keine ${what}` : min > 0 ? `${what} ab ${euro(min)}` : `jede ${what.replace(/en$/, '')}`)
  return `${part(r.raise, r.raiseMinCents, 'Erhöhungen')}, ${part(r.lower, r.lowerMinCents, 'Senkungen')}, gerundet auf ${euro(r.stepCents)}`
}

// Eine Ebene aus einem Rumpf, geprüft; der Server antwortet bei einer Meldung mit 400. Nach Anwesenheit des Schlüssels:
// `null` nimmt die Angabe der Ebene weg, ein fehlender Schlüssel bleibt, wie er war.
export function parseAdjustRules(input: unknown): { rules: AdjustRulesLayer } | { error: string } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Die Vorgaben zur Anpassung der Vorauszahlung fehlen.' }
  const out: AdjustRulesLayer = {}
  for (const [key, value] of Object.entries(input)) {
    if (!(KEYS as readonly string[]).includes(key)) return { error: `Eine Vorgabe „${key}“ zur Anpassung der Vorauszahlung gibt es nicht.` }
    if (value === null) { Reflect.set(out, key, null); continue }
    if (key === 'raise' || key === 'lower') {
      if (typeof value !== 'boolean') return { error: `„${key === 'raise' ? 'Erhöhungen vorschlagen' : 'Senkungen vorschlagen'}“ ist ja oder nein.` }
      out[key] = value
    } else if (key === 'stepCents') {
      if (!ADJUST_STEPS.some((s) => s === value)) return { error: `Der Vorschlag rundet auf ${ADJUST_STEPS.map((s) => euro(s)).join(', ')}.` }
      out.stepCents = value as number
    } else {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > ADJUST_MIN_MAX_CENTS) {
        return { error: `Die Schwelle für ${key === 'raiseMinCents' ? 'Erhöhungen' : 'Senkungen'} ist ein Betrag von 0 bis ${euro(ADJUST_MIN_MAX_CENTS)} im Monat.` }
      }
      out[key as 'raiseMinCents' | 'lowerMinCents'] = value
    }
  }
  return { rules: out }
}
