# Änderungen

Neueste Version zuoberst. Format: `## Version – Datum`, darunter je eine Zeile pro Änderung.
Die Version steht auch in `package.json` und unter «Mehr → Über Kässeli».

## 1.2.1 – 2026-12-27
- Korrektur: Bei monatlichen Posten stand im Budget neben dem Rhythmus «null».

## 1.2.0 – 2026-12-27
- Neu im Budget: Jährliche, halbjährliche und quartalsweise Posten können «direkt» bezahlt werden statt monatlich zurückgelegt (z.B. Säule 3a aus dem 13. Lohn). Sie zählen dann nicht mehr zu den monatlichen Überweisungen, sondern werden in «Einmal im Jahr» im Fälligkeitsmonat abgezogen.
- Standard bleibt «zurücklegen» – bestehende Posten ändern sich nicht.
- Übersicht: Bei Töpfen mit direkten Posten steht das Soll im Fälligkeitsmonat statt gleichmässig verteilt.

## 1.1.0 – 2026-11-28
- Neu: Kategorie-Filter unter «Erfassen» – nach Tippen auf eine Topf-Kachel (z.B. Ferien) erscheinen die Kategorien mit Betrag (z.B. Rom), Unterkategorien mit ↳. In Jahr, Monat und Abrechnung.

## 1.0.0 – 2026-10-30
- Erste Version mit Versionsnummer – unter «Mehr → Über Kässeli» sieht man, welcher Stand läuft, und die App meldet neue Versionen.
- Neu: «Nach Updates suchen / Jetzt aktualisieren» – neue Versionen ohne SSH einspielen; Kässeli sichert vorher und startet von selbst neu. Zurück zu einer früheren Version ebenfalls möglich.
- Angeboten werden nur Versionen, die auf GitHub alle Tests bestanden haben (automatische Markierung vX.Y.Z).
- Einmalig nötig: Umstellung auf der NAS per SSH (siehe README, «Aktualisieren über die App»).
- Umfang: Erfassen (Jahr/Monat/Abrechnung), «Jetzt abrechnen», Übersicht mit Monitoring und Kategorien inkl. Unterkategorien, Budget mit «Geht das Budget auf?», Sparen als Rest am Zyklusende, Import (CSV und Kreditkarten-Text), Regeln, tägliche Sicherung, automatische Tests.
