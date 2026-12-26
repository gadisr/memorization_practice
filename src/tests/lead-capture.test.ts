import assert from 'node:assert/strict';
import { confirmationHtml, isValidEmail, sevenDayPlanHtml, SPEFFZ_SHEET_HREF } from '../ui/lead-capture.js';

assert.equal(isValidEmail('learner@example.com'), true);
assert.equal(isValidEmail('not-an-email'), false);
assert.equal(isValidEmail('a@b'), false);

const plan = sevenDayPlanHtml();
assert.ok(plan.includes('data-seven-day-plan'));
assert.ok(plan.includes('Day 1'));
assert.ok(plan.includes('Day 7'));
assert.ok(plan.includes('/guides/first-blind-solve.html'));
assert.ok(plan.includes(SPEFFZ_SHEET_HREF));

const emailed = confirmationHtml(true);
assert.ok(emailed.includes('data-lead-confirmation'));
assert.ok(emailed.includes('data-seven-day-plan'));
assert.ok(emailed.includes('data-speffz-sheet-link'));
assert.ok(emailed.includes('emailed'));

const onPage = confirmationHtml(false);
assert.ok(onPage.includes('data-seven-day-plan'));
assert.ok(onPage.includes(SPEFFZ_SHEET_HREF));
assert.ok(!onPage.includes('We also emailed'));

console.log('Lead capture tests passed');
