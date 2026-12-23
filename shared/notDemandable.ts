// Offene Vorauszahlungen, die nicht mehr einzeln einforderbar sind (Abrechnungsreife, `NotDemandable`): was davon schon im
// Saldo der erteilten Abrechnung steckt. **Die eine Stelle** für alles, was Miete und Abrechnung nebeneinander nennt
// (Druckblatt, Akte, Kautionsaufstellung); dort stünde es sonst doppelt (#1213). `inStatement` steckt ganz darin. Bei
// `creditedAsPaid` fehlt in der Abrechnung nur, was sie über das Gezahlte hinaus anrechnet (`differenceCents`): Vereinbart
// 1.200 €, angerechnet 1.100 €, gezahlt 1.000 €, dann stecken 100 € im Saldo, und 100 € fehlen dort.
import type { NotDemandable } from './types.ts'

export const statedInSettlement = (list: readonly NotDemandable[]): number => list.reduce((a, n) => {
  if (n.reason === 'inStatement') return a + n.cents
  return n.reason === 'creditedAsPaid' ? a + n.cents - Math.min(n.cents, n.differenceCents ?? n.cents) : a
}, 0)
