import { test, expect, type Page } from '@playwright/test';
import { COURSE_LESSONS } from '../../src/services/learning-path.js';

async function mockFeedback(page: Page) {
  let saved: any = null;
  const writes: any[] = [];
  await page.route('**/lessons/**/feedback/me?*', route=>route.fulfill({json:{response:saved}}));
  await page.route('**/lessons/feedback/guest-session', route=>route.fulfill({json:{ok:true}}));
  await page.route('**/lessons/**/feedback', route=>{
    const request=route.request();
    if(request.method()==='DELETE'){saved=null;return route.fulfill({status:204});}
    const body=request.postDataJSON(); writes.push(body);
    saved={version:body.version,revision:(saved?.revision ?? 0)+1,rating:body.rating,comment:body.comment,reasons:body.reasons};
    return route.fulfill({json:{response:saved,changed:true}});
  });
  return writes;
}
async function openLesson(page: Page, href: string) {
  await page.goto(href === '/intro.html' ? '/intro.html#solve' : href === '/lettering-system.html' ? href + '#corner-letters' : href);
}
test('all lessons have one private feedback prompt and exclude reference pages', async({page})=>{
  await mockFeedback(page);
  for(const lesson of COURSE_LESSONS){
    await openLesson(page, lesson.href);
    await expect(page.locator('#lesson-feedback')).toHaveCount(1);
    await expect(page.getByRole('radio',{name:/3 stars/})).toBeEnabled();
    await expect(page.locator('#lesson-confusing,#lesson-helpful')).toHaveCount(0);
  }
  for(const href of ['/guides/gear.html','/guides/speffz-notation.html']){
    await page.goto(href);await expect(page.locator('#lesson-feedback')).toHaveCount(0);
  }
});
test('rating immediately saves, typed draft requires Send, edit persists',async({page})=>{
  const writes=await mockFeedback(page);
  await openLesson(page, '/intro.html');
  const widget=page.locator('#lesson-feedback');
  await widget.getByRole('radio',{name:/2 stars/}).check();
  await expect(widget.getByText('Rating saved.',{exact:true})).toBeVisible();
  await widget.getByRole('checkbox',{name:'Confusing illustrations'}).check();
  await widget.locator('textarea').fill('A private draft');
  await widget.getByRole('radio',{name:/5 stars/}).check();
  await expect.poll(()=>writes.length).toBe(2);
  expect(writes[1].comment).toBeNull();
  expect(writes[1].reasons).toEqual([]);
  await widget.getByRole('button',{name:'Send feedback'}).click();
  await expect(widget.getByText('Thanks for helping us improve this lesson!')).toBeVisible();
  expect(writes[2].comment).toBe('A private draft');
  await page.reload();
  await widget.getByRole('button',{name:'Edit feedback'}).click();
  await expect(widget.locator('textarea')).toHaveValue('A private draft');
});
test('comment-only, length validation, and mobile layout', async({page})=>{
  const writes=await mockFeedback(page);
  await page.setViewportSize({width:320,height:850});
  await openLesson(page, '/intro.html');
  const widget=page.locator('#lesson-feedback');
  await widget.getByRole('button',{name:'Leave a comment'}).click();
  await widget.locator('textarea').fill('🙂'.repeat(301));
  await expect(widget.getByRole('button',{name:'Send feedback'})).toBeDisabled();
  await widget.locator('textarea').fill('More examples would help.');
  await widget.getByRole('button',{name:'Send feedback'}).click();
  await expect.poll(()=>writes.length).toBe(1);expect(writes[0].rating).toBeNull();
  expect(await widget.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
});

test('all lessons share compact feedback controls on desktop and mobile', async({page})=>{
  for(const width of [1000, 390, 320]){
    await page.unrouteAll({behavior:'wait'});
    await mockFeedback(page);
    await page.setViewportSize({width,height:850});
    await openLesson(page, '/intro.html');
    await page.reload();
    const widget=page.locator('#lesson-feedback');
    const rating=widget.getByRole('radio',{name:/2 stars/});
    await expect(rating).toBeEnabled();
    const collapsed=await widget.boundingBox();
    expect(collapsed!.height).toBeLessThan(180);
    const star=widget.locator('.feedback-stars span').first();
    expect(parseFloat(await star.evaluate(el=>getComputedStyle(el).fontSize))).toBeLessThanOrEqual(24);
    const hitArea=await rating.boundingBox();
    expect(hitArea!.width).toBeGreaterThanOrEqual(24);
    expect(hitArea!.height).toBeGreaterThanOrEqual(24);
    await rating.check();
    await expect(widget.getByText('Rating saved.',{exact:true})).toBeVisible();
    const checkbox=widget.getByRole('checkbox',{name:'Confusing illustrations'});
    const checkSize=await checkbox.boundingBox();
    expect(checkSize!.width).toBeLessThanOrEqual(18);
    expect(checkSize!.height).toBeLessThanOrEqual(18);
    const labelSize=await checkbox.locator('..').boundingBox();
    expect(labelSize!.height).toBeGreaterThanOrEqual(24);
    expect(labelSize!.height).toBeLessThanOrEqual(40);
    expect(await widget.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await checkbox.check();
    await expect(checkbox).toBeChecked();
  }
});

test('a failed comment keeps its draft and retry checks the saved row', async({page})=>{
  let saved: any=null, fail=true;
  await page.route('**/lessons/**/feedback/me?*', route=>route.fulfill({json:{response:saved}}));
  await page.route('**/lessons/feedback/guest-session', route=>route.fulfill({json:{ok:true}}));
  await page.route('**/lessons/**/feedback', route=>{
    const body=route.request().postDataJSON();
    if(fail){fail=false;return route.fulfill({status:503,json:{detail:'Unavailable'}});}
    saved={version:body.version,revision:1,rating:body.rating,comment:body.comment,reasons:body.reasons};
    return route.fulfill({json:{response:saved,changed:true}});
  });
  await openLesson(page, '/intro.html');
  const widget=page.locator('#lesson-feedback');
  await widget.getByRole('button',{name:'Leave a comment'}).click();
  await widget.locator('textarea').fill('Please add diagrams.');
  await widget.getByRole('button',{name:'Send feedback'}).click();
  await expect(widget.getByRole('button',{name:'Retry'})).toBeVisible();
  await expect(widget.locator('textarea')).toHaveValue('Please add diagrams.');
  await widget.getByRole('button',{name:'Retry'}).click();
  await expect(widget.getByText('Thanks for helping us improve this lesson!')).toBeVisible();
});
