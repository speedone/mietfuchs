// Regeln der Ausstattung, die Server und Oberfläche teilen (#801, shared/equipment.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { smokeAlarmLawSentence } from '../../shared/equipment.ts'
import type { FederalState } from '../../shared/types.ts'

const DAY = '2026-12-05'
const NOBODY = 'Wer für die Betriebsbereitschaft sorgt, regelt das Gesetz nicht.'

// Durchsicht M1: Der Satz trägt jeden Registertext, ohne ihn in einen Satzbau zu zwingen (kein Einschub zwischen
// „stellen“ und „sicher“, kein Akkusativ nach „in“).
const EXPECTED: Record<FederalState, string> = {
  BW: '§ 15 Abs. 9 LBO: Rauchwarnmelder verlangt für: Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Rettungswege von dort in derselben Nutzungseinheit. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer.',
  BY: 'Art. 46 Abs. 4 BayBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie.',
  BE: '§ 48 Abs. 4 BauO Bln: Rauchwarnmelder verlangt für: Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die Mieter oder sonstigen Nutzungsberechtigten, es sei denn, der Eigentümer übernimmt sie.',
  BB: `§ 48 Abs. 4 BbgBO: Rauchwarnmelder verlangt für: Aufenthaltsräume, ausgenommen Küchen, und Flure, über die Rettungswege von Aufenthaltsräumen führen. ${NOBODY}`,
  HB: '§ 48 Abs. 4 BremLBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie.',
  HH: `§ 48 Abs. 5 HBauO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen. ${NOBODY}`,
  HE: '§ 14 Abs. 2 HBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer, es sei denn, der Eigentümer hat sie übernommen.',
  MV: `§ 48 Abs. 4 LBauO M-V: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen. ${NOBODY}`,
  NI: '§ 44 Abs. 5 NBauO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die Mieter, Pächter, sonstigen Nutzungsberechtigten oder wer die tatsächliche Gewalt über die Wohnung ausübt, es sei denn, der Eigentümer übernimmt sie.',
  NW: '§ 47 Abs. 2 BauO NRW 2018: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbare besitzhabende Person, es sei denn, der Eigentümer übernimmt sie.',
  RP: `§ 44 Abs. 7 LBauO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. ${NOBODY}`,
  SL: '§ 46 Abs. 4 LBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie.',
  SN: '§ 47 Abs. 4 SächsBO: Rauchwarnmelder verlangt für: Aufenthaltsräume, in denen bestimmungsgemäß Personen schlafen, und Flure, die zu diesen Räumen führen. Für die Betriebsbereitschaft sorgen: die unmittelbaren Besitzer, es sei denn, der Eigentümer übernimmt sie.',
  ST: `§ 47 Abs. 4 BauO LSA: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege aus Aufenthaltsräumen führen; auf Verlangen mit optischen Signalen für gehörlose Menschen. ${NOBODY}`,
  SH: `§ 48 Abs. 4 LBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, über die Rettungswege von Aufenthaltsräumen führen. ${NOBODY}`,
  TH: `§ 51 Abs. 4 ThürBO: Rauchwarnmelder verlangt für: Schlafräume und Kinderzimmer sowie Flure, die zu Aufenthaltsräumen führen. ${NOBODY}`,
}

test('Rauchwarnmelder: der Satz je Land trägt den Registertext grammatisch (Durchsicht M1)', () => {
  for (const [state, sentence] of Object.entries(EXPECTED) as [FederalState, string][]) {
    const got = smokeAlarmLawSentence(state, DAY)
    assert.equal(got, sentence, state)
    assert.doesNotMatch(got, /es sei denn[^.]* sicher\./, `${state}: „sicher“ nach dem Einschub`)
    assert.doesNotMatch(got, /\bin Schlafräume\b|\bin Aufenthaltsräume\b/, `${state}: Akkusativ nach „in“`)
  }
})
