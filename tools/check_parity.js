/*
 * Cross-language parity check.
 *
 * Replays shared/vectors.json (produced by the Python engine) against the
 * JavaScript engine. Any mismatch means the two implementations have
 * diverged and the "daily puzzle" would differ between browser and server.
 */
const fs = require('fs');
const path = require('path');
const E = require(path.join(__dirname, '..', 'frontend', 'js', 'engine.js'));

const vectorsPath = path.join(__dirname, '..', 'shared', 'vectors.json');
const vectors = JSON.parse(fs.readFileSync(vectorsPath, 'utf8'));

let failures = 0;

for (const v of vectors) {
  const res = E.generate(v.seed, v.difficulty);
  const puz = JSON.stringify(res.puzzle);
  const sol = JSON.stringify(res.solution);
  const ok =
    puz === JSON.stringify(v.puzzle) &&
    sol === JSON.stringify(v.solution) &&
    res.givens === v.givens &&
    res.tier === v.tier &&
    res.technique === v.technique;

  if (!ok) {
    failures++;
    console.log(`FAIL ${v.difficulty} seed=${v.seed}`);
    console.log(`  py givens=${v.givens} tier=${v.tier} ${v.technique}`);
    console.log(`  js givens=${res.givens} tier=${res.tier} ${res.technique}`);
    if (puz !== JSON.stringify(v.puzzle)) {
      const diff = v.puzzle.findIndex((x, i) => x !== res.puzzle[i]);
      console.log(`  first puzzle mismatch at cell ${diff}: py=${v.puzzle[diff]} js=${res.puzzle[diff]}`);
    }
    if (sol !== JSON.stringify(v.solution)) {
      const diff = v.solution.findIndex((x, i) => x !== res.solution[i]);
      console.log(`  first solution mismatch at cell ${diff}: py=${v.solution[diff]} js=${res.solution[diff]}`);
    }
  }
}

console.log(`\nparity: ${vectors.length - failures}/${vectors.length} vectors match`);
if (failures > 0) {
  console.error('PARITY FAILED');
  process.exit(1);
}
console.log('PARITY OK');
