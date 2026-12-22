# Betrieb, Pakete und Release

Jeder Server, den ein Skript für eine Prüfung startet, bekommt `NKA_DATA_DIR`, `CI=1` und
`NKA_UPDATE_URL` (siehe Wurzel-CLAUDE.md, Tests).

## Wo was steht

Regeln je Thema stehen in `.claude/rules/` und laden mit den passenden Dateien. Hintergrund und Entscheidungen stehen in
`docs/entwicklung/`; vor einer größeren Änderung den passenden Abschnitt über seine Überschrift suchen und nur ihn lesen:

- [betrieb-release.md](../docs/entwicklung/betrieb-release.md): Bildschirmfotos, Browserlauf, Messung, Programmdateien, Pakete, Store, Release, Prüfungen
- [programmfenster.md](../docs/entwicklung/programmfenster.md): Programmfenster (Electron), Installer, Updates
