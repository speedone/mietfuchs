// Schäden (#801, PR 7, Entwurf 2026-12-04-wartung-design.md, 8 und 10.4), für Server und Oberfläche: Arten der Ursache,
// Versicherung und Stand mit Beschriftung (höchstens etwa 30 Zeichen, sie stehen in Auswahlfeldern) und die Grenzen.
// Geld steht nie am Schaden (E4, E30): Kosten sind die Positionen seiner Arbeiten, eine Erstattung der Versicherung ist
// eine Gutschrift auf demselben Weg.
import type { Damage, DamageCause, DamageInsurance, DamageKind, DamageStatus } from './types.ts'

export const DAMAGE_CAUSES: readonly DamageCause[] = ['unknown', 'wear', 'tenant', 'thirdParty', 'chance']
export const isDamageCause = (v: unknown): v is DamageCause => typeof v === 'string' && (DAMAGE_CAUSES as readonly string[]).includes(v)
export const DAMAGE_CAUSE_LABELS: Readonly<Record<DamageCause, string>> = {
  unknown: 'unbekannt',
  wear: 'Abnutzung oder Alterung',
  tenant: 'durch den Mieter',
  thirdParty: 'durch einen Dritten',
  chance: 'Zufall oder Unwetter',
}

export const DAMAGE_INSURANCES: readonly DamageInsurance[] = ['none', 'claimed', 'paid', 'refused']
export const isDamageInsurance = (v: unknown): v is DamageInsurance => typeof v === 'string' && (DAMAGE_INSURANCES as readonly string[]).includes(v)
export const DAMAGE_INSURANCE_LABELS: Readonly<Record<DamageInsurance, string>> = {
  none: 'keine Versicherung',
  claimed: 'gemeldet, offen',
  paid: 'erstattet',
  refused: 'abgelehnt',
}

export const DAMAGE_STATUSES: readonly DamageStatus[] = ['open', 'commissioned', 'done', 'declined']
export const isDamageStatus = (v: unknown): v is DamageStatus => typeof v === 'string' && (DAMAGE_STATUSES as readonly string[]).includes(v)
export const DAMAGE_STATUS_LABELS: Readonly<Record<DamageStatus, string>> = {
  open: 'offen',
  commissioned: 'beauftragt',
  done: 'erledigt',
  // #893 (Durchsicht des Entwurfs, M3): ein abgelehnter Wunsch, eine zurückgezogene Meldung; ohne Tag.
  declined: 'abgelehnt oder zurückgezogen',
}
// Erledigt oder abgelehnt: nicht mehr offen (Liste „Nur offene“, Cockpit, Auswahl an der Arbeit).
export const isDamageClosed = (status: DamageStatus): boolean => status === 'done' || status === 'declined'

// Ursachen, deren Kosten bei der 15-%-Grenze nur bei Nachweis ausgenommen sind (BMF-Schreiben vom 26.01.2026, IV C 1 -
// S 2253/00082/001/064, Rn. 61: Substanzschaden, der nachweislich erst nach der Anschaffung durch das schuldhafte
// Handeln eines Dritten verursacht wurde oder zufällig entstanden ist). Der Mieter zählt hier als Dritter; das ist eine
// Auslegung (Entwurf 8.3), deshalb nennt der Hinweis den Betrag nur „wenn nachweisbar“ und mindert die Summe nie.
export const DAMAGE_CAUSES_EXEMPT_IF_PROVEN: readonly DamageCause[] = ['tenant', 'thirdParty', 'chance']

// Rn. 61 im Wortlaut der Oberfläche, eine Stelle für Hinweis der Steuer, „Mehr dazu“ und Lexikon (Durchsicht S2): Der
// Schaden war beim Kauf weder vorhanden noch angelegt und entstand erst danach schuldhaft durch einen Dritten oder
// zufällig. Für die Ursache „durch den Mieter“: gewöhnliche Abnutzung ist nicht schuldhaft (§ 538 BGB).
export const SUBSTANCE_DAMAGE_CONDITION = 'beim Kauf weder vorhanden noch angelegt war und erst danach durch das schuldhafte Handeln eines Dritten oder zufällig entstand'
export const TENANT_USE_NOT_CULPABLE = 'Abnutzung durch den vertragsgemäßen Gebrauch des Mieters ist kein schuldhaftes Handeln.'

export const DAMAGE_TITLE_MAX = 120
export const DAMAGE_DESCRIPTION_MAX = 2000
export const DAMAGE_REPORTED_BY_MAX = 120

// Meldung (#893, Entwurf 2026-12-19-meldungen-design.md, E1, E2): ein offenes Anliegen des Mieters, gespeichert wie ein
// Schaden mit `kind: 'request'`. Sie hat keine Ursache (`unknown`) und keine Versicherung; wer beides festhalten will,
// führt sie als Schaden.
export const isDamageKind = (v: unknown): v is DamageKind => v === 'request'
export const isRequest = (d: Pick<Damage, 'kind'>): boolean => d.kind === 'request'
// Das Wort für den Eintrag in Sätzen und Überschriften.
export const damageNoun = (d: Pick<Damage, 'kind'>): 'Meldung' | 'Schaden' => (isRequest(d) ? 'Meldung' : 'Schaden')
