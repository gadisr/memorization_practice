import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEEDBACK_LESSONS, feedbackPayload, normalizedComment, PROMPTS, REASONS } from '../services/lesson-feedback.js';
assert.equal(FEEDBACK_LESSONS.length, 10);
const backend = readFileSync('backend/src/schemas/lesson_feedback.py', 'utf8');
for (const lesson of FEEDBACK_LESSONS) {
  assert.ok(backend.includes('"'+lesson.slug+'": ("'+lesson.title+'", '+lesson.version+')'));
  assert.ok(readFileSync('public'+lesson.href,'utf8').includes('/dist/ui/lesson.js'));
}
assert.equal(new Set(FEEDBACK_LESSONS.map(l=>l.slug)).size, 10);
assert.equal(PROMPTS.length,6);
assert.equal(Object.keys(REASONS).length,7);
assert.equal(normalizedComment('  \r\n 🙂  '),'🙂');
assert.equal(normalizedComment('   '),null);
const saved={rating:2,comment:'Saved',reasons:['visuals'],version:1,revision:3};
assert.deepEqual(feedbackPayload(saved,1,5,saved.comment,saved.reasons),{version:1,expected_revision:3,rating:5,comment:'Saved',reasons:[]});
assert.deepEqual(feedbackPayload(null,1,null,'Comment only',[]),{version:1,expected_revision:0,rating:null,comment:'Comment only',reasons:[]});
const lessonUi=readFileSync('src/ui/lesson.ts','utf8');
assert.match(lessonUi,/mountLessonFeedback\(\)/);
assert.doesNotMatch(lessonUi,/lesson-confusing|mountLessonHelpful/);
console.log('Lesson feedback registry and payload tests passed');
