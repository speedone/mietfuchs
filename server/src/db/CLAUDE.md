# Die Datenbank

SQLite (#55), Schema in [schema.ts](schema.ts), geöffnet in [open.ts](open.ts), geschrieben über
[repository.ts](repository.ts). Die Grenze zur Berechnung zieht der Schnappschuss
(server/src/snapshot.ts); ein zweites Backend (PostgreSQL) wäre eine neue Datei, kein Umbau.

## Wo was steht

Regeln je Thema stehen in `.claude/rules/` und laden mit den passenden Dateien. Hintergrund und Entscheidungen stehen in
`docs/entwicklung/`; vor einer größeren Änderung den passenden Abschnitt über seine Überschrift suchen und nur ihn lesen:

- [datenbank-schema.md](../../../docs/entwicklung/datenbank-schema.md): Schema, Migrationen, Repository
- [datenbank-betrieb.md](../../../docs/entwicklung/datenbank-betrieb.md): Treiber, Start, Schlange, eingefrorener Eingang, Umstieg aus der db.json
- [datenbank-sicherung.md](../../../docs/entwicklung/datenbank-sicherung.md): Backup, Vorversionen, Verlauf, Rücksprung, Papierkorb
