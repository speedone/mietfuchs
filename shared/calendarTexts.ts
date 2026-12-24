// Kalender (#801, PR 8): Sätze, die Karten, Seitenfenster „Termin“ und Lexikon wortgleich nennen (Durchsicht S2, S3).
// docs/datenschutz.md zitiert CALENDAR_OWN_TEXT wörtlich; ein Wächter in server/test/kalender-texte.test.ts prüft beides.

// Freie Texte gehen unverändert in Datei und Abo: Titel eigener Termine, Namen von Objekt, Wohnung, Gerät, Zähler und Darlehen.
export const CALENDAR_OWN_TEXT = 'Was Sie selbst als Titel oder Bezeichnung eintragen, steht so im Kalender.'

// Ein Kalender kennt kein „überfällig“: Der Termin bleibt an seinem Tag stehen, auch wenn er verstrichen ist.
export const CALENDAR_OVERDUE_TEXT = 'Überfälliges steht an seinem ursprünglichen Tag; im Blick behalten Sie es unter „Demnächst fällig“.'

// Zurücksetzen des Passworts und „Auf allen Geräten abmelden“ lassen die Abo-Adresse gelten (Sicherheitsdurchsicht K2):
// Ein Kalenderprogramm meldet sich nicht an, sein Zugang hängt allein am Geheimnis.
export const CALENDAR_FEED_STAYS_TEXT = 'Eine Abo-Adresse für den Kalender gilt weiter; erzeugen Sie bei Bedarf in den Einstellungen eine neue.'
