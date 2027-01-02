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
        const summary = page.locator('section').filter({has: page.getByRole('heading',{name:'Summary',exact:true})});
        await expect(summary).toBeVisible();
        await expect(page.getByRole('link',{name:'2. Letters →'})).toBeHidden();
        const solve = page.locator('#solve');
        const swaps = solve.locator(':scope > section').first();
        await expect(swaps).toBeHidden();
        await page.getByRole('link',{name:'Next: Solve the cube →'}).click();
        await expect(summary).toBeHidden();
        await expect(swaps.getByRole('heading',{name:'How do we use this path to solve the cube?',exact:true})).toBeVisible();
        await expect(page.getByRole('link',{name:'2. Letters →'})).toBeVisible();
        await expect(swaps.locator('ol.edge-turns')).toHaveCount(2);
        await expect(swaps.locator('[data-walk-moves]')).toHaveCount(7);
        await expect(swaps.locator('canvas[data-spots][aria-label]')).toHaveCount(7);
        const pictures = [
          'Top-left: white and orange. Top-right: green and white. Top-front: red and green',
          'Top-left: red and green. Top-right: green and white',
          'Top-left: green and white. Top-right: red and green',
          'Top-front: green and white. Top-right: red and green. Front-right: white and red',
          'Top-left: white and red. Top-right: red and green',
          'Top-left: red and green. Top-right: white and red',
          'Front-right: red and green. Top-right: white and red'
        ];
        const labels = await swaps.locator('canvas[data-spots]').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')));
        // Color order depends on which sticker faces up, so compare each pair unordered.
        const normalize = (text: string) => text.replace(/(\w+) and (\w+)/g,(_,a,b)=>[a,b].sort().join(' and '));
        expect(labels.map(label=>normalize(label!))).toEqual(pictures.map(text=>normalize('Cube after these turns. '+text)));
        await expect(widgets).toHaveCount(0);
      }else{
        await expect(widgets.first()).toHaveAttribute('data-guided-mounted','1');
      }
      if (lesson.number === 2) await page.getByRole('link',{name:'Next: Giving corners letters →'}).click();
      await expect(page.locator('#lesson-feedback')).toHaveCount(1);
      expect(await widgets.evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+2))).toBeTruthy();
    }
  }
});
test('lesson 1 next and back keep one step, and direct solve links still draw the cubes',async({page})=>{
  await page.goto('/intro.html');
  await expect(page.locator('#trace')).toBeVisible();
  await expect(page.locator('#solve')).toBeHidden();
  await expect(page.locator('#lesson-feedback')).toBeHidden();
  await page.getByRole('link',{name:'Next: Solve the cube →'}).click();
  await expect(page).toHaveURL(/#solve$/);
  await expect(page.locator('#trace')).toBeHidden();
  const heading = page.getByRole('heading',{name:'How do we use this path to solve the cube?',exact:true});
  await expect(heading).toBeVisible();
  await expect(page.getByRole('heading',{name:'Solving the cube piece by piece'})).toBeVisible();
  const header = await page.locator('#main-navigation').boundingBox();
  const headingBox = await heading.boundingBox();
  expect(header && headingBox && headingBox.y >= header.y + header.height - 1).toBeTruthy();
  await expect(page.locator('#lesson-feedback')).toBeVisible();

  await page.getByRole('link',{name:'← Back to Part 1'}).click();
  await expect(page.locator('#trace')).toBeVisible();
  await expect(page.locator('#solve')).toBeHidden();

  await page.getByRole('link',{name:'Next: Solve the cube →'}).click();
  await page.goBack();
  await expect(page.locator('#trace')).toBeVisible();
  await expect(page.locator('#solve')).toBeHidden();
  await page.getByRole('link',{name:'Next: Solve the cube →'}).click();
  await page.reload();
  await expect(page.locator('#solve')).toBeVisible();
  await expect(page.locator('#trace')).toBeHidden();

  await page.goto('/tutorials');
  await page.goto('/intro.html#solve');
  await expect(page.locator('#trace')).toBeHidden();
  await expect(page.locator('[data-cube3d] canvas')).toHaveCount(0);
  await page.getByRole('link',{name:'← Back to Part 1'}).click();
  await expect(page.locator('#trace')).toBeVisible();
  await expect(page.locator('[data-cube3d] canvas')).toHaveCount(2);
  const drawn = await page.locator('[data-cube3d] canvas').evaluateAll(canvases => canvases.every(canvas => {
    const data = (canvas as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,(canvas as HTMLCanvasElement).width,(canvas as HTMLCanvasElement).height).data;
    for (let i = 3; i < data.length; i += 16) if (data[i]) return true;
    return false;
  }));
  expect(drawn).toBeTruthy();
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

test('Lesson 2 reveals one map per part and offers optional 3D', async ({page})=>{
  await page.goto('/lettering-system.html');
  const edges=page.locator('#edge-letters');
  const corners=page.locator('#corner-letters');
  const map=edges.locator('[data-letter-reveal]');
  await expect(edges).toBeVisible();
  await expect(corners).toBeHidden();
  await expect(map.getByRole('status')).toContainText('White / top');
  await map.getByRole('button',{name:'Next face'}).click();
  await expect(map.getByRole('status')).toContainText('Orange / left');
  await map.getByRole('button',{name:'Show all'}).click();
  await expect(map.getByRole('status')).toContainText('All six faces');
  await edges.getByText('Explore in 3D',{exact:true}).click();
  await expect(edges.locator('[data-cube3d] canvas')).toBeVisible();
  await edges.getByRole('button',{name:'Hide letters'}).click();
  await expect(edges.getByRole('button',{name:'Show letters'})).toBeVisible();
  await edges.getByRole('link',{name:'Next: Giving corners letters →'}).click();
  await expect(edges).toBeHidden();
  await expect(corners).toBeVisible();
  await expect(page.locator('#lesson-feedback')).toBeVisible();
  await corners.getByText('Explore in 3D',{exact:true}).click();
  await expect(corners.locator('[data-cube3d] canvas')).toBeVisible();
  await page.reload();
  await expect(corners).toBeVisible();
  await corners.getByRole('link',{name:'← Back to Part 1'}).first().click();
  await expect(edges).toBeVisible();
});
