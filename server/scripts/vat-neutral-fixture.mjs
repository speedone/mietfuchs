// Erzeugt die Fixture des Wächters vat-neutral (Umsatzsteuer Stufe 1, Plan Task S1-1.1, Entscheidung E11):
//
//   node server/scripts/vat-neutral-fixture.mjs
//
// Nur auf dem Abzweig des Sammelzweigs von `main` ausführen, also in einem Worktree von `main`
// (`git worktree add …`), dorthin dieses Skript und server/testing/vatNeutral.ts kopieren, ausführen und die Dateien
// aus server/test/fixtures/vat-neutral/ zurück in den Sammelzweig nehmen. Auf dem Sammelzweig selbst erzeugt, hielte
// die Fixture fest, was er rechnet, und der Wächter prüfte nichts. Die Differenz zur vorigen Fixture gehört in die
// Beschreibung des PR.
import { writeNeutralFixtures } from '../testing/vatNeutral.ts'

for (const file of writeNeutralFixtures()) console.log(file)
