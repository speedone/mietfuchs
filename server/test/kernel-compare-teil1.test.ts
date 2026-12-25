// Vergleichslauf alt gegen neu über Zufallsbestände (#1339), Teil 1 von 4. Was verglichen wird: server/testing/kernelCompare.ts;
// warum vier Dateien und wie der lange Lauf geht: server/testing/kernelRun.ts.
import { test } from 'node:test'
import { checkPart, labelOfPart } from '../testing/kernelRun.ts'

test(`Zufallsbestände: kernBasis rechnet alles wie der Kern von heute, kern029 weicht nur ab, wo es in der Liste steht (${labelOfPart(1)})`, () => {
  checkPart(1)
})
