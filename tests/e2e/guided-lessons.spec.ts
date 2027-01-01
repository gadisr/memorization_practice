import { test, expect } from '@playwright/test';
import { COURSE_LESSONS } from '../../src/services/learning-path.js';
import { EXAMPLES } from '../../src/services/course-examples.js';
test.beforeEach(async({page})=>{
  await page.route('**/api/v1/**',route=>route.fulfill({json:{response:null}}));
});
test('all lessons render teaching and compact feedback on mobile',async({page})=>{
  test.setTimeout(180000);
  for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:850});
    for(const lesson of COURSE_LESSONS){
      await page.goto(lesson.href);
      const widgets=page.locator('.guided-widget');
      if(lesson.number===1){
        await expect(page.locator('[data-cube3d]')).toHaveCount(2);
        await expect(page.locator('[data-cube3d] canvas')).toHaveCount(2);
        await expect(page.getByRole('heading',{name:'See the swaps happen'})).toHaveCount(0);
        await expect(page.getByRole('heading',{name:'From a path to a list of swaps'})).toBeVisible();
        await expect(widgets).toHaveCount(0);
      }else{
        await expect(widgets.first()).toHaveAttribute('data-guided-mounted','1');
      }
      await expect(page.locator('#lesson-feedback')).toHaveCount(1);
      expect(await widgets.evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+2))).toBeTruthy();
    }
  }
});
test('guided edge trace checks exact stickers, closes buffer and restores previous step',async({page})=>{
  await page.goto('/guides/tracing-edges.html');
  const w=page.locator('[data-guided-trace]');
  const answer=w.getByLabel('Destination',{exact:true});
  await answer.selectOption('i');await w.getByRole('button',{name:'Check destination'}).click();
  await expect(w.getByRole('status')).toContainText('Try again');
  await expect(w.locator('[data-memo]')).toHaveText('Memo: —');
  await answer.selectOption('c');await w.getByRole('button',{name:'Check destination'}).click();
  await expect(w.locator('[data-memo]')).toHaveText('Memo: c');
  await w.getByRole('button',{name:'Back',exact:true}).click();await expect(w.locator('[data-memo]')).toHaveText('Memo: —');
  for(const value of ['c','j','buffer']){await answer.selectOption(value);await w.getByRole('button',{name:'Check destination'}).click();}
  await expect(w.locator('[data-memo]')).toHaveText('Memo: c j');
  await expect(w.locator('[data-question]')).toContainText('Path complete');
  await w.getByLabel('Example').selectOption('break-other');
  for(const value of ['buffer','c','n','i']){await answer.selectOption(value);await w.getByRole('button',{name:'Check destination'}).click();}
  await expect(w.locator('[data-memo]')).toHaveText('Memo: c n i');
  await w.getByRole('button',{name:'Reset',exact:true}).click();await expect(w.locator('[data-memo]')).toHaveText('Memo: —');
});
test('corner trace and setup viewer, parity mismatch and recall',async({page})=>{
  await page.goto('/guides/tracing-corners.html');
  const trace=page.locator('[data-guided-trace]');
  for(const v of ['N','K','buffer']){await trace.getByLabel('Destination',{exact:true}).selectOption(v);await trace.getByRole('button',{name:'Check destination'}).click();}
  await expect(trace.locator('[data-memo]')).toHaveText('Memo: N K');
  await page.goto('/guides/solving-edges.html');
  const view=page.locator('[data-execution]');await view.getByLabel('Target letter').selectOption('x');
  await view.getByRole('button',{name:'Next',exact:true}).click();await expect(view.getByRole('status')).toContainText('Setup for x');
  await expect(view.locator('[data-moves]')).toHaveText('L2');
  await view.getByRole('button',{name:'Next',exact:true}).click();await expect(view.getByRole('status')).toContainText('Swap for x');
  await view.getByRole('button',{name:'Next',exact:true}).click();await expect(view.getByRole('status')).toContainText('Undo for x');
  await page.goto('/guides/parity.html');
  const parity=page.locator('[data-parity-quiz]');
  for(const label of ['No fix','Run the fix','No fix','Run the fix','Check both traces']){await parity.getByRole('button',{name:label,exact:true}).click();await expect(parity.getByRole('status')).toContainText('Correct');await parity.getByRole('button',{name:'Next question'}).click();}
  await page.goto('/guides/improve-visualization-memory.html');
  const recall=page.locator('[data-recall]');
  await recall.getByRole('button',{name:'Hide letters',exact:true}).click();await recall.getByLabel('Recall').fill('vh px cn c');
  await recall.getByRole('button',{name:'Check recall'}).click();await expect(recall.getByRole('status')).toContainText('letter 3');
  await recall.getByLabel('Recall').fill('vh xp cn c');await recall.getByRole('button',{name:'Check recall'}).click();await expect(recall.getByRole('status')).toContainText('Correct');
});
test('first solve guides all reference stages without revealing memos while blind',async({page})=>{
  test.setTimeout(90000);
  await page.goto('/guides/first-blind-solve.html');
  const w=page.locator('[data-guided-solve]');
  page.on('dialog',dialog=>dialog.accept());
  for(const id of ['edge-3','corner-3','combined','short-odd','full-odd','full-even'] as const){
    if(id!=='edge-3')await w.getByLabel('Challenge').selectOption(id);
    const e=EXAMPLES[id];
    if(e.edges)await w.getByLabel('Edge memo',{exact:true}).fill(e.edges);
    if(e.corners)await w.getByLabel('Corner memo',{exact:true}).fill(e.corners);
    await w.getByRole('button',{name:'Check traces'}).click();
    await w.getByRole('button',{name:e.parity?'Run the parity fix':'No fix',exact:true}).click();
    await expect(w.getByRole('status')).toContainText('plan solves');
    await w.getByRole('button',{name:'Hide memos'}).click();
    await w.getByLabel('Recall edges').fill(e.edges);await w.getByLabel('Recall corners').fill(e.corners);
    await w.getByRole('button',{name:'Check recall'}).click();
    await w.getByRole('button',{name:'Start blind attempt'}).click();
    await expect(w.locator('[data-memos]')).toHaveCount(0);
    await expect(page.locator('#lesson-feedback')).toBeHidden();
    await w.getByRole('button',{name:'Finish attempt'}).click();await w.getByRole('button',{name:'Solved',exact:true}).click();
    await expect(w.locator('[data-result]')).toContainText('Well done');
    await expect(page.locator('#first-blind-solve-report')).toContainText('I did my first blind solve');
  }
  await w.getByLabel('Challenge').selectOption('random');
  await expect(w.locator('[data-scramble]')).toContainText('Scramble from solved');
});
test('guided drafts are cleared on identity change',async({page})=>{
  await page.goto('/guides/improve-visualization-memory.html');
  const w=page.locator('[data-recall]');
  await w.getByLabel('Your image or story (optional)').fill('private draft');
  await w.getByLabel('Recall').fill('c j');
  await page.evaluate(()=>{localStorage.setItem('bld_active_account','synthetic-other-user');window.dispatchEvent(new Event('identity-changed'));});
  await expect(w.getByLabel('Your image or story (optional)')).toHaveValue('');
  await expect(w.getByLabel('Recall')).toHaveValue('');
});
