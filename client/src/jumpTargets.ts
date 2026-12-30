// Wohin die Knöpfe in Leerzuständen, in der Checkliste des Cockpits und in Hinweisen springen (#554). Vorher führten
// sie nur auf die Zielseite, und das Formular oder die Stelle musste man dort selbst suchen. Die Regel: Gibt es genau
// einen betroffenen Eintrag, öffnet der Sprung ihn (wie „Hier beheben →“ seit #142); sonst führt er zur Karte, in der
// man das Offene erledigt; „Anlegen“ öffnet das Formular. Wo es keine eindeutige Stelle gibt (der Eingang der Belege,
// der Kostenvergleich, die Abrechnung als Ganzes), bleibt es bei der Seite. Ohne DOM prüfbar (jumpTargets.test.ts).
import type { NoticeSubject } from './types'
import type { DrawerId, JumpTarget } from './focus'
import { MISSING_LANDLORD_ADDRESS, MISSING_LANDLORD_NAME, MISSING_TAX_ID } from '../../shared/invoiceAddress.ts'

export const NEW_UNIT_TARGET: JumpTarget = { kind: 'new', what: 'unit' }
export const NEW_TENANCY_TARGET: JumpTarget = { kind: 'new', what: 'tenancy' }
export const NEW_COST_ITEM_TARGET: JumpTarget = { kind: 'new', what: 'costItem' }
export const TENANCIES_TARGET: JumpTarget = { kind: 'section', section: 'tenancies' }
// „Zu prüfen“ in der Abrechnung: dort stehen die Hinweise der Berechnung und die Prüfungen der Seite (Anschrift, Absender)
export const CHECKS_TARGET: JumpTarget = { kind: 'section', section: 'checks' }
// #765: die Karte „Hinweise“ der Seite Abrechnung, unter der Übersicht.
export const HINTS_TARGET: JumpTarget = { kind: 'section', section: 'hints' }
// Der Versand einer abgeschlossenen Abrechnung: „Als versendet markieren“, mit gespeichertem Datum das Feld „versendet am“ (#337)
export const SENT_AT_TARGET: JumpTarget = { kind: 'section', section: 'sentAt' }
// Fehlt der Versand nur bei einzelnen Mietern (#699): die Tabelle „Abrechnungen je Mieter“, dort „Versand“
export const DISPATCH_TARGET: JumpTarget = { kind: 'section', section: 'dispatch' }
// Die Karte „Einwendungen“ der Abrechnung (#1016)
export const OBJECTIONS_TARGET: JumpTarget = { kind: 'section', section: 'objections' }
// Die Karte „Nachberechnung“ an einer Abrechnung mit Vorbehalt (#1021)
export const SUPPLEMENT_TARGET: JumpTarget = { kind: 'section', section: 'supplement' }
// Die Karte der offenen Posten im Mietkonto (Bedienwege #991)
export const SETTLEMENT_CLAIMS_TARGET: JumpTarget = { kind: 'section', section: 'settlementClaims' }
// Die Karte „Sonstige Forderungen“ im Mietkonto (#1125, aus Meldung, Schaden und Arbeit)
export const TENANT_CLAIMS_TARGET: JumpTarget = { kind: 'section', section: 'tenantClaims' }
// Die Fenster zum Ansehen (#1099, Seite „Berichte“)
export const drawerTarget = (drawer: DrawerId): JumpTarget => ({ kind: 'drawer', drawer })
// Die Kopfangaben der Anlage V stehen am Objekt, unter „Für die Steuer (Anlage V)“
export const TAX_HEADER_TARGET: JumpTarget = { kind: 'property', part: 'tax' }
// Das Jahr des Endes einer Verteilung nach § 82b EStDV, im selben Teil (#1521)
export const SPREAD_REST_TARGET: JumpTarget = { kind: 'property', part: 'spreadRest' }
export const LANDLORD_SETTINGS_TARGET: JumpTarget = { kind: 'section', section: 'landlord' }
// „Vorlagen verwalten“ im Fenster „Brief schreiben“ (#1309)
export const LETTER_TEMPLATES_TARGET: JumpTarget = { kind: 'section', section: 'letterTemplates' }
export const PROPERTY_LANDLORD_TARGET: JumpTarget = { kind: 'property', part: 'landlord' }
// Die Karte „Umsatzsteuer“ der Einstellungen bzw. die eigenen Angaben zur Umsatzsteuer am Objekt (Steuernummer, Praxistest 0.22)
export const VAT_SETTINGS_TARGET: JumpTarget = { kind: 'section', section: 'vat' }
export const PROPERTY_VAT_TARGET: JumpTarget = { kind: 'property', part: 'vat' }
// Das Häkchen „Die Mieten ziehe ich in einem anderen Programm ein“ am Objekt (#1119)
export const PROPERTY_RENT_ELSEWHERE_TARGET: JumpTarget = { kind: 'property', part: 'rentElsewhere' }
export const AI_SETTINGS_TARGET: JumpTarget = { kind: 'section', section: 'ai' }
// „So aktualisieren Sie“: die Anleitung steht in der Karte „Über Mietfuchs“
export const UPDATE_GUIDE_TARGET: JumpTarget = { kind: 'section', section: 'about' }
// „Ohne Passwort im Netz“ in der Seitenleiste (#528): die Karte „Anmeldung“ der Einstellungen
export const ACCESS_TARGET: JumpTarget = { kind: 'section', section: 'access' }
// Die Erinnerung ans Backup im Cockpit: die Karte „Daten & Sicherung“ der Einstellungen
export const BACKUP_TARGET: JumpTarget = { kind: 'section', section: 'backup' }
// Noch keine Heizanlage: die Karte „Heizung“ der Stammdaten mit „Heizung einrichten“ (wie der Hinweis der Berechnung
// mit leerer Kennung, notices.ts)
export const SET_UP_HEATING_TARGET: JumpTarget = { kind: 'heatingPlant', id: '' }

// Eine betroffene Wohnung öffnet sich selbst, mehrere führen zur Karte „Wohnungen“.
export function unitsTarget(ids: readonly string[]): JumpTarget {
  const [only] = ids
  return ids.length === 1 && only !== undefined ? { kind: 'unit', id: only } : { kind: 'section', section: 'units' }
}

// Der Eintrag, wenn es genau einen gibt; sonst bleibt es bei der Seite (Zähler, Kosten haben keine Karte dafür).
export function soleSubject(kind: NoticeSubject['kind'], ids: readonly string[]): NoticeSubject | undefined {
  const [only] = ids
  return ids.length === 1 && only !== undefined ? { kind, id: only } : undefined
}

// „Absender fehlt“ (Abrechnung): Führt das Objekt einen eigenen Vermieter, zu dessen Angaben am Objekt, sonst zur Karte
// „Vermieter & Zahlung“ der Einstellungen.
export function senderFix(own: boolean): { tab: 'stammdaten' | 'einstellungen'; label: string; focus: JumpTarget } {
  return own
    ? { tab: 'stammdaten', label: 'Hier beheben → Stammdaten', focus: PROPERTY_LANDLORD_TARGET }
    : { tab: 'einstellungen', label: 'Hier beheben → Einstellungen', focus: LANDLORD_SETTINGS_TARGET }
}

// „Rechnung noch nicht ausgestellt“ (Praxistest 0.22): Fehlen Angaben des Vermieters, führt je ein Knopf zu ihrem Feld,
// erkannt an den Sätzen des Servers (shared/invoiceAddress.ts). Die Steuernummer steht am Objekt, wenn es eigene Angaben
// zur Umsatzsteuer führt, sonst in den Einstellungen; Name und Anschrift wie beim fehlenden Absender.
export type InvoiceDataFix = { tab: 'stammdaten' | 'einstellungen'; label: string; focus: JumpTarget }
export function invoiceDataFixes(text: string, own: { ownVat: boolean; ownLandlord: boolean }): InvoiceDataFix[] {
  const out: InvoiceDataFix[] = []
  if (text.includes(MISSING_LANDLORD_NAME) || text.includes(MISSING_LANDLORD_ADDRESS)) out.push(senderFix(own.ownLandlord))
  if (text.includes(MISSING_TAX_ID)) {
    out.push(own.ownVat
      ? { tab: 'stammdaten', label: 'Steuernummer eintragen → Stammdaten', focus: PROPERTY_VAT_TARGET }
      : { tab: 'einstellungen', label: 'Steuernummer eintragen → Einstellungen', focus: VAT_SETTINGS_TARGET })
  }
  return out
}
