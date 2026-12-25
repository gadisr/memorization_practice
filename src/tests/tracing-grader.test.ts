// The tracing drills must accept a correct trace and reject a wrong one

import assert from 'node:assert/strict';
import { CornerTracingValidator } from '../services/corner-tracing-validator.js';
import { generate_scramble_sequence } from '../services/cube-scrambler.js';
import { SequenceValidator } from '../services/sequence-validator.js';

console.log = () => {}; // the tracers narrate every step

const edgeValidator = new SequenceValidator();
const cornerValidator = new CornerTracingValidator();
const graders = [
  (scramble: string, sequence: string) => edgeValidator.scrambleAndValidate(scramble, sequence),
  (scramble: string, sequence: string) => cornerValidator.scrambleAndValidateCorners(scramble, sequence)
];
const usedLetters = new Set<string>();

for (let i = 0; i < 200; i++) {
  const scramble = generate_scramble_sequence(4 + (i % 20));
  for (const grade of graders) {
    const expected = grade(scramble, '').expectedSequence;
    const letters = expected.split(' ').filter(Boolean);
    letters.forEach(letter => usedLetters.add(letter));

    const correct = grade(scramble, expected);
    assert.ok(correct.isValid, `${scramble}: trace "${expected}" should solve the pieces`);
    assert.equal(correct.score, 100);

    if (letters.length === 0) continue;
    const shortened = grade(scramble, letters.slice(0, -1).join(' '));
    assert.ok(!shortened.isValid, `${scramble}: incomplete trace must be rejected`);
  }
}

// d and P have an empty setup and must still be applied
assert.ok(usedLetters.has('d') && usedLetters.has('P'));
assert.ok(!graders[0]('R U F', 'b').isValid);
assert.ok(!graders[1]('R U F', 'nonsense').isValid);

process.stdout.write('Tracing grader tests passed\n');
