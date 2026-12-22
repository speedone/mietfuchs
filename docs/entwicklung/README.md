# Entwicklerdoku: Hintergrund und Entscheidungen

Warum Mietfuchs etwas so macht: Rechtslage, geprüfte Grenzfälle, verworfene Wege, bekannte Grenzen. Zum Nachschlagen,
nicht zum Durchlesen. Die Heizung steht in [../heizung.md](../heizung.md), die KI in
[server/src/ai/CLAUDE.md](../../server/src/ai/CLAUDE.md).

Verweise in Code und Doku wie „server/src/CLAUDE.md, „Anmeldung““ stammen aus der Zeit, als alles dort stand, und meinen
den Abschnitt dieses Namens hier (`grep -rn '^#.*Anmeldung' docs/entwicklung`).

**Was wohin gehört:**

- **`.claude/rules/<thema>.md`**: verbindliche Regeln, die beim Ändern einen stillen Fehler verhindern und die man dem
  Code nicht ansieht. Kurz; Claude Code lädt sie mit den Dateien, die unter `paths` stehen.
- **Hier**: die Begründung dazu, wenn sie nicht als Kommentar an der Stelle im Code steht.
- **Nirgends**: was eine Funktion tut, welche Felder eine Route hat, welcher Test sie prüft. Das sagt der Code.

Eine neue Funktion braucht deshalb meist keinen Eintrag. Ändert sie eine Regel, wird die Regel ersetzt und nicht ergänzt.
Der Test `claude-md.test.ts` begrenzt die Größe der Dateien, die Claude Code von selbst lädt.

Ein Teil der Texte hier beschreibt nur, was der Code tut, und veraltet. Weicht er vom Code ab, gilt der Code; der Absatz wird
gekürzt oder gelöscht, nicht nachgeführt.
