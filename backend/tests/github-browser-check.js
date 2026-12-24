import './github-local-env.js';
import {chromium} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
// Run against a server on the isolated local database: node tests/github-browser-check.js
const base=process.env.TEST_BASE_URL,dir='../output/playwright/github',widths=[320,375,768,1024,1440,1920];
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
const context=await browser.newContext({viewport:{width:1440,height:900}});
const page=await context.newPage();
const errors=[],failed=[],checks=[];
page.on('pageerror',err=>errors.push(err.message));
page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/api/auth/me'))failed.push(`${r.status()} ${r.url()}`);});
const overflow=()=>page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
const broken=()=>page.evaluate(()=>[...document.images].filter(i=>i.complete&&i.naturalWidth===0&&i.getBoundingClientRect().top<innerHeight).map(i=>i.src));
try{
 const api=(await (await fetch(base+'/api/projects')).json()).data.length;
 for(const width of widths){
  await page.setViewportSize({width,height:900});await page.goto(base+'/projects');await page.locator('.project-card:not(.skeleton-card)').first().waitFor();
  assert.equal(await overflow(),false,'public overflow '+width);assert.deepEqual(await broken(),[],'broken images '+width);
  assert.equal(await page.locator('.project-card').count(),api);
  await page.screenshot({path:`${dir}/showcase-${width}.png`,fullPage:width===375||width===1440});
 }
 checks.push(`Showcase: ${api} cards, no overflow or broken images at ${widths.join('/')}px`);
 await page.setViewportSize({width:1440,height:900});
 await page.locator('#project-search').fill('QueueSense');assert.equal(await page.locator('.project-card').count(),1);
 await page.locator('.project-card h2 a').click();await page.locator('.case-study-section').first().waitFor();
 assert.ok(await page.locator('.case-study-list li').count()>=3);assert.equal(await page.locator('script[type="application/ld+json"]').count(),2);assert.equal(await page.locator('figcaption').count(),1);
 for(const width of widths){await page.setViewportSize({width,height:900});assert.equal(await overflow(),false,'detail overflow '+width);}
 checks.push('Search → detail page with case study, feature list, structured data and illustration caption');
 await page.setViewportSize({width:1440,height:900});await page.goto(base+'/projects');await page.locator('.project-card').first().waitFor();
 await page.getByRole('button',{name:/^E-commerce/}).click();assert.ok(await page.locator('.project-card').count()>0);
 await page.locator('#project-search').fill('no-such-project');assert.equal(await page.locator('.project-card').count(),0);await page.getByRole('button',{name:'Réinitialiser les filtres'}).click();assert.equal(await page.locator('.project-card').count(),api);
 checks.push('Category filter, empty state and reset');
 await page.goto(base+'/admin/login.html');await page.getByLabel('Adresse email').fill('amineelkartite@gmail.com');await page.locator('[name=password]').fill(process.env.TEST_ADMIN_PASSWORD);await page.getByRole('button',{name:'Se connecter'}).click();await page.waitForURL('**/admin/dashboard.html');
 for(const width of widths){
  await page.setViewportSize({width,height:900});await page.goto(base+'/admin/github.html');await page.locator('.github-row').first().waitFor();
  assert.equal(await overflow(),false,'admin overflow '+width);
  await page.screenshot({path:`${dir}/admin-${width}.png`,fullPage:width===375||width===1440});
 }
 checks.push(`Admin Projets GitHub: no overflow at ${widths.join('/')}px`);
 await page.setViewportSize({width:1440,height:900});
 assert.equal(await page.locator('.gh-metric').count(),7);assert.equal(await page.locator('#pause-sync').isVisible(),false);
 await page.getByRole('tab',{name:/^Privés/}).click();
 await page.locator('.github-row [data-preview]').first().click();await page.locator('dialog[open]').waitFor();
 assert.equal(await page.locator('#publish-preview').isEnabled(),false);await page.locator('#approve-private').check();assert.equal(await page.locator('#publish-preview').isEnabled(),true);
 await page.screenshot({path:`${dir}/private-review.png`});
 const preview=await page.locator('a[href^="/api/github/preview/"]').getAttribute('href');await page.locator('.dialog-close').click();
 const pv=await context.newPage();await pv.goto(base+preview);assert.ok(await pv.locator('.preview-banner').isVisible());assert.deepEqual(await pv.evaluate(()=>[...document.images].filter(i=>i.naturalWidth===0).map(i=>i.src)),[]);await pv.close();
 checks.push('Private publication requires explicit approval; server preview renders without broken images');
 await page.getByRole('tab',{name:/^Publiés/}).click();await page.locator('[data-action=exclude]').first().click();assert.ok(await page.locator('#confirm-action').isVisible());await page.locator('#cancel-action').click();
 checks.push('Destructive actions ask for confirmation');
 assert.deepEqual(errors,[],'browser exceptions');assert.deepEqual(failed,[],'failed requests');checks.push('No JavaScript errors or failed requests');
 await writeFile(`${dir}/checks.json`,JSON.stringify({checks},null,2));console.log(JSON.stringify({passed:checks.length,checks},null,1));
}finally{await browser.close();}
