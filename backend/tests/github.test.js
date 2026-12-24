import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {analyze,earlyDecision,mergeGenerated,readmeFacts,verifiedScreenshot,detectLanguage,categories} from '../services/github-analysis.js';
import {publicProject,isPublicProject} from '../services/project-public.js';
import {GitHubClient,rateLimitReset} from '../services/github-client.js';
import {publicAddress,demoURL} from '../services/github-demo.js';
import {privateDisclosure} from '../services/github-admin.js';
import {caseStudyHTML} from '../services/seo.service.js';
import {pool} from '../config/database.js';
// Imported services create a pool; nothing here connects, but the handle must be released.
after(()=>pool.end());
const repo={id:123,name:'support-desk',full_name:'owner/support-desk',owner:{login:'owner'},size:12,visibility:'public',private:false};
const evidence={paths:['src/tickets.js','src/app.js','src/auth.js','tests/auth.test.js'],readme:'Support ticket management.',languages:{JavaScript:100,HTML:50},files:[{path:'package.json',text:JSON.stringify({dependencies:{react:'1',express:'1',mysql2:'1'}})}],head:'abc',ownCommits:1,releaseCount:0,imageSizes:{}};
test('public content comes from the README and real dependencies, without production claims',()=>{
 const r=analyze(repo,{...evidence,readme:'# Support Desk\n\nA helpdesk that routes customer tickets to the right agent.\n\n## Features\n- Ticket assignment by team\n- SLA timers and escalation\n- Customer satisfaction surveys'},'owner');
 assert.equal(r.decision,'include');assert.equal(r.generated.title,'Support Desk');assert.ok(categories.includes(r.generated.category));
 assert.ok(r.generated.technologies.includes('MySQL'));assert.match(r.generated.description,/routes customer tickets/);
 assert.match(r.generated.long_description,/Fonctionnalités clés\n• Ticket assignment by team\n• SLA timers/);
 assert.doesNotMatch(JSON.stringify(r.generated),/production[- ]ready|prêt pour la production/i);
 assert.equal(r.evidence.analyzer,2);assert.equal('readme' in r.evidence,false);
});
test('private generation uses fixed vocabulary only: no identity, documentation, assets or URLs',()=>{
 const r=analyze({...repo,private:true,visibility:'private',name:'Secret-Customer',full_name:'owner/Secret-Customer'}, {...evidence,readme:'# Secret-Customer portal\n\nSecret-Customer password=hunter2 https://internal.example\n\n![shot](docs/private.png)',languages:{'Secret-Customer':1,JavaScript:4},imageSizes:{'docs/private.png':50000}},'owner');
 assert.equal(r.decision,'review');assert.equal(r.generated.github_url,null);assert.equal(r.generated.live_url,null);
 assert.doesNotMatch(JSON.stringify(r.generated),/Secret|hunter2|internal\.example|private\.png|portal/i);
 assert.equal(r.generated.thumbnail,'/assets/images/project-private.svg');assert.match(r.generated.long_description,/Confidentialité/);
});
test('private titles differ by domain and stack instead of repeating one label',()=>{
 const priv={...repo,private:true,visibility:'private'};
 const shop=analyze(priv,{...evidence,readme:'An e-commerce storefront.',paths:[...evidence.paths,'src/cart.js']},'owner').generated.title;
 const mobile=analyze(priv,{...evidence,files:[{path:'pubspec.yaml',text:'dependencies:\n  flutter:\n    sdk: flutter'}],languages:{Dart:80,'C++':10,Swift:5,C:3,HTML:2},readme:''},'owner').generated;
 assert.notEqual(shop,mobile.title);assert.match(shop,/e-commerce/i);assert.match(mobile.title,/Flutter/);
 assert.deepEqual(mobile.technologies,['Flutter','Dart']);assert.equal(mobile.category,'Applications Mobiles');
});
test('classification reports empty, archived, profile, exercises and unproven forks',()=>{
 assert.match(earlyDecision({...repo,size:0}),/vide/);assert.match(earlyDecision({...repo,archived:true}),/archivé/);assert.match(earlyDecision({...repo,name:'owner'}),/profil/);
 assert.equal(analyze({...repo,name:'practice-task'},evidence,'owner').decision,'review');assert.equal(analyze({...repo,fork:true},{...evidence,ownCommits:0},'owner').decision,'review');assert.equal(analyze(repo,{...evidence,truncated:true},'owner').decision,'review');
 assert.equal(analyze(repo,{...evidence,paths:['README.md','logo.png']},'owner').decision,'exclude');
 const forced=analyze(repo,{...evidence,paths:['README.md','logo.png']},'owner',{override:true});assert.equal(forced.decision,'review');assert.match(forced.reason,/administrateur/);
});
test('setup instructions and framework boilerplate do not determine project purpose',()=>{
 const storefront=analyze(repo,{...evidence,readme:'# Shop\n\nReact storefront and Express API.\n\n## Setup\nConfigure email and queue services.',paths:[...evidence.paths,'src/product.js','src/email.js','src/queue.js']},'owner');
 assert.match(storefront.generated.description,/storefront/);assert.doesNotMatch(storefront.generated.description,/email|queue/);assert.equal(storefront.generated.category,'E-commerce');
 const boilerplate=analyze(repo,{...evidence,readme:'## About Laravel\nLaravel is a web application framework with queue workers and email.',paths:[...evidence.paths,'src/queue.js','src/email.js']},'owner');
 assert.doesNotMatch(boilerplate.generated.description,/email|queue|Laravel is/);
});
test('README facts: bold openings, taglines, list lead-ins, file trees and briefing phrases',()=>{
 const f=readmeFacts('# [![Typing SVG](https://x.test/svg)](https://git.io/x)\n\n### Modern Shop | HTML Project\n\n**shop** is a responsive storefront built with **HTML**.\n\nIt presents products and checkout pages.\n\n## About\nThe site can show:\n→ Products\n\n```bash\nshop/\n├── index.html\n```','shop');
 assert.equal(f.title,null);assert.equal(f.tagline,'Modern Shop');assert.equal(f.summary,'Shop is a responsive storefront built with HTML. It presents products and checkout pages.');
 assert.equal(readmeFacts('# A\n\nPortfolio français inspiré des maquettes fournies, avec six pages publiques et une API REST.').summary,'Portfolio français, avec six pages publiques et une API REST.');
 assert.equal(readmeFacts('# A\n\nThe platform focuses on three axes:\n\n- One').summary,null);
 assert.deepEqual(readmeFacts('# A\n\n## Included\n- `api/` — Express REST API\n- `web/` — React dashboard\n\n## Main features\n- Authentication (register/login)\n- Booking flow with price\n- Reservations list').features,['Authentication (register/login)','Booking flow with price','Reservations list']);
});
test('only images that the README displays and that exist in the repository count as screenshots',()=>{
 const ev={head:'a'.repeat(40),imageSizes:{'docs/home.png':120000,'vendor/template/screenshots/preview.jpg':200000,'logo.png':40000}};
 const r={full_name:'owner/app'};
 assert.equal(verifiedScreenshot(r,ev,[]),null,'a screenshot-named file that the README never shows is not evidence');
 assert.equal(verifiedScreenshot(r,ev,['logo.png','https://evil.example/x.png','../secret.png']),null);
 assert.equal(verifiedScreenshot(r,ev,['./docs/home.png']),`https://raw.githubusercontent.com/owner/app/${'a'.repeat(40)}/docs/home.png`);
 assert.equal(verifiedScreenshot(r,ev,['https://raw.githubusercontent.com/owner/app/main/docs/home.png']),`https://raw.githubusercontent.com/owner/app/${'a'.repeat(40)}/docs/home.png`);
 const shot=analyze({...repo,full_name:'owner/app'},{...evidence,...ev,readme:'# App\n\n![Home](docs/home.png)'},'owner').generated;assert.match(shot.thumbnail,/^https:\/\/raw\.githubusercontent\.com\//);
});
test('manual field locks and edits survive sync; untouched generated fields advance',()=>{
 const previous={title:'Old',description:'Generated',technologies:['JS']},next={title:'New',description:'Updated',technologies:['TS']};
 const update=mergeGenerated({...previous,title:'Custom'},previous,next,[]);assert.equal(update.title,undefined);assert.equal(update.description,'Updated');
 assert.equal(mergeGenerated(previous,previous,next,['description']).description,undefined);
});
test('public DTO removes internal data, unsafe URLs and all private external links',()=>{
 const p={id:1,status:'published',source_visibility:'private',private_reviewed:0,github_repo_id:55,metadata:{secret:'hidden'},github_url:'https://github.com/secret/name',live_url:'https://secret.example',thumbnail:'https://secret.example/p.png'};
 assert.equal(isPublicProject(p),false);assert.equal(isPublicProject({...p,private_reviewed:1}),true);
 const dto=publicProject(p);assert.equal(dto.github_repo_id,undefined);assert.equal(dto.metadata,undefined);assert.equal(dto.private_reviewed,undefined);assert.equal(dto.github_url,null);assert.equal(dto.live_url,null);assert.doesNotMatch(JSON.stringify(dto),/secret/);
 assert.equal(publicProject({github_url:'javascript:alert(1)'}).github_url,null);
 assert.equal(publicProject({source_visibility:'public',description:'An app built with the best tools for the web.'}).lang,'en');assert.equal(publicProject({source_visibility:'manual'}).lang,'fr');
});
test('private disclosure check blocks repository names, URLs, emails and tokens',()=>{
 const repository={full_name:'owner/acme-billing'};
 assert.match(privateDisclosure({description:'The acme billing portal'},repository),/nom/);
 for(const text of ['See www.acme.test','Contact ops@acme.test','token ghp_abcdef'])assert.ok(privateDisclosure({long_description:text},repository),text);
 assert.equal(privateDisclosure({description:'Application web confidentielle.'},repository),null);
});
test('case study rendering escapes content and turns bullets into lists',()=>{
 const html=caseStudyHTML('Présentation\n<script>alert(1)</script>\n\nFonctionnalités clés\n• One & two\n• Three');
 assert.match(html,/<h2>Présentation<\/h2><p>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/);assert.match(html,/<ul class="case-study-list"><li>One &amp; two<\/li><li>Three<\/li><\/ul>/);
 assert.equal(detectLanguage('Une application pour les équipes et les clients'),'fr');
});
test('demo verification denies SSRF and credential-bearing destinations',()=>{
 for(const url of ['http://a.vercel.app','https://127.0.0.1','https://a.vercel.app.evil.com','https://u:p@a.vercel.app','https://a.vercel.app?token=x','https://a.vercel.app:444'])assert.equal(demoURL(url),null,url);
 assert.ok(demoURL('https://demo.vercel.app/'));
 for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','172.16.0.1','192.168.1.1','::1','::ffff:127.0.0.1','fc00::1'])assert.equal(publicAddress(ip),false,ip);
 assert.equal(publicAddress('8.8.8.8'),true);
});
test('GitHub discovery requests all affiliations and pages using server-only authentication',async()=>{
 const calls=[];const client=new GitHubClient({token:'test-secret',fetchImpl:async(url,options)=>{calls.push({url:String(url),options});return new Response(JSON.stringify([{id:1,private:true}]),{status:200});}});
 assert.equal((await client.repositories(2))[0].private,true);assert.match(calls[0].url,/affiliation=owner,collaborator,organization_member/);assert.match(calls[0].url,/visibility=all/);assert.match(calls[0].url,/page=2/);assert.equal(calls[0].options.headers.Authorization,'Bearer test-secret');assert.equal(calls[0].options.redirect,'error');await assert.rejects(client.get('//evil.example'),/INVALID_GITHUB_PATH/);
});
test('GitHub failures never reflect raw responses or tokens; access and rate limits are distinguished',async()=>{
 const client=new GitHubClient({token:'hidden-token',fetchImpl:async()=>new Response('secret private repository internal error',{status:403})});
 await assert.rejects(client.repositories(1),error=>{assert.equal(error.code,'GITHUB_ACCESS_DENIED');assert.doesNotMatch(error.message,/secret|hidden-token|private repository/);return true;});
 const reset=Math.floor(Date.now()/1000)+600;
 const limited=new GitHubClient({token:'t',fetchImpl:async()=>new Response('{}',{status:403,headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(reset)}})});
 await assert.rejects(limited.me(),error=>{assert.equal(error.code,'GITHUB_RATE_LIMITED');assert.equal(error.retryAt.getTime(),reset*1000);return true;});
 assert.equal(rateLimitReset(new Headers({'retry-after':'30'}),0).getTime(),30000);
});
test('transient GitHub errors are retried with backoff, then reported',async()=>{
 let n=0;const flaky=new GitHubClient({token:'t',backoff:1,fetchImpl:async()=>++n<3?new Response('',{status:502}):new Response('{"login":"x"}',{status:200})});
 assert.equal((await flaky.me()).login,'x');assert.equal(n,3);
 let m=0;const down=new GitHubClient({token:'t',backoff:1,fetchImpl:async()=>{m++;throw new TypeError('fetch failed');}});
 await assert.rejects(down.me(),/GITHUB_NETWORK_ERROR/);assert.equal(m,3);
});
