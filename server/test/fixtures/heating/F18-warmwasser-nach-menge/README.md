# F18 Warmwasseranteil nach der Menge (§ 9 Abs. 2 HeizkostenV)

Handrechnung nach der Verordnung, nicht aus dem Code (#1340). Zwei Wohnungen: A 60 m², B 40 m², zusammen 100 m²,
beide ganzjährig vermietet. Gasheizung, die auch das Warmwasser bereitet und die Wärme allein erzeugt; die Wärme am
Speicher lässt sich nicht messen. Kalenderjahr 2025, je 70 % nach Verbrauch (§ 7 Abs. 1, § 8 Abs. 1).

| Zähler | 31.12.2024 | 31.12.2025 | Verbrauch |
|---|---|---|---|
| Wärme A | 0 | 6.000 | 6.000 kWh |
| Wärme B | 0 | 4.000 | 4.000 kWh |
| Warmwasser A | 0 | 50 | 50 m³ |
| Warmwasser B | 0 | 150 | 150 m³ |

Eine Position: Erdgas 4.000,00 € (Heizung und Warmwasser), Rechnung über 50.000 kWh, abgerechnet nach dem Heizwert.
Warmwasser: 200 m³ bei 60 °C.

## Herleitung

**Wärme für das Warmwasser** (§ 9 Abs. 2 Satz 2): Q = 2,5 kWh/(m³·K) × V × (t_w − 10 °C) = 2,5 × 200 × 50 = 25.000 kWh.
Die Rechnung nennt kWh nach dem Heizwert; der Faktor 1,11 gilt nur bei Abrechnung nach dem Brennwert.

**Warmwasseranteil**: 25.000 kWh / 50.000 kWh = 50 %. Warmwasser 2.000,00 €, Heizung 2.000,00 €.

**Heizung** (§ 7 Abs. 1): Grundkosten 30 % = 600,00 € nach Fläche: A 360,00 €, B 240,00 €. Verbrauchskosten 1.400,00 €
nach kWh (6.000 : 4.000): A 840,00 €, B 560,00 €.

**Warmwasser** (§ 8 Abs. 1): Grundkosten 600,00 € nach Fläche: A 360,00 €, B 240,00 €. Verbrauchskosten 1.400,00 € nach
m³ (50 : 150): A 350,00 €, B 1.050,00 €.

| | Heizung | Warmwasser | zusammen |
|---|---|---|---|
| A | 1.200,00 € | 710,00 € | **1.910,00 €** |
| B | 800,00 € | 1.290,00 € | **2.090,00 €** |

Mit 2,4 statt 2,5 kWh/(m³·K) wäre der Warmwasseranteil 48 % und A trüge 1.929,60 €.
