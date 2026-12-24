import {createHash} from 'node:crypto';
// Bump when generation rules change: incremental sync then re-analyzes every repository once.
export const ANALYZER_VERSION=2;
// Shares the portfolio's existing French taxonomy; new entries only where none fits.
export const categories=['Sites Web','E-commerce','Applications Web','Applications Mobiles','APIs','IA & Machine Learning','Plateformes SaaS','Applications Métier','DevOps & Cloud','Cybersécurité','Autres'];
export const generatedFields=['title','description','long_description','category','technologies','github_url','live_url','thumbnail','seo_title','seo_description','og_image'];
export const caseStudyHeadings=['Présentation','Contexte & approche','Fonctionnalités clés','Architecture','Stack technique','Contribution','État du projet','Confidentialité'];
export const json=value=>typeof value==='string'?JSON.parse(value):value;
const clean=value=>String(value||'').replace(/<[^>]*>/g,'').replace(/[\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim();
const stackNames={'react':'React','next':'Next.js','vue':'Vue','nuxt':'Nuxt','svelte':'Svelte','@angular/core':'Angular','typescript':'TypeScript','vite':'Vite','tailwindcss':'Tailwind CSS','bootstrap':'Bootstrap','express':'Express','fastify':'Fastify','@nestjs/core':'NestJS','laravel/framework':'Laravel','symfony/framework-bundle':'Symfony','django':'Django','flask':'Flask','fastapi':'FastAPI','mysql2':'MySQL','mysql':'MySQL','pg':'PostgreSQL','mongoose':'MongoDB','mongodb':'MongoDB','redis':'Redis','ioredis':'Redis','prisma':'Prisma','@prisma/client':'Prisma','sequelize':'Sequelize','typeorm':'TypeORM','socket.io':'Socket.IO','firebase':'Firebase','@supabase/supabase-js':'Supabase','react-native':'React Native','expo':'Expo','flutter':'Flutter','electron':'Electron','three':'Three.js','tensorflow':'TensorFlow','torch':'PyTorch','scikit-learn':'scikit-learn','openai':'OpenAI API','@anthropic-ai/sdk':'Claude API','stripe':'Stripe','spring-boot':'Spring Boot'};
const languageNames=new Set(['JavaScript','TypeScript','Python','PHP','Java','Kotlin','Swift','Dart','Go','Rust','C#','C++','C','HTML','CSS','SCSS','Shell','Ruby','Vue','Svelte']);
const groups={frontend:['React','Next.js','Vue','Nuxt','Svelte','Angular','Vite','Tailwind CSS','Bootstrap'],backend:['Express','Fastify','NestJS','Laravel','Symfony','Django','Flask','FastAPI','Spring Boot'],data:['MySQL','PostgreSQL','MongoDB','Redis','Prisma','Sequelize','TypeORM','Firebase','Supabase'],mobile:['React Native','Expo','Flutter'],ai:['TensorFlow','PyTorch','scikit-learn','OpenAI API','Claude API']};
// Fixed vocabulary: private projects are described only with these words, never with repository text.
const domains=[
  {re:/\bSaaS\b/i,path:/billing|subscription|tenant|credit/i,label:'Plateforme SaaS',purpose:'proposer un service en ligne avec comptes, abonnements et administration',audience:'des clients abonnés et leurs administrateurs',category:'Plateformes SaaS'},
  {re:/\bAI\b|\bIA\b|agent|LLM|GPT|intelligence artificielle/i,path:/(^|[\/_.-])(agents?|chat|prompts?|llm|ai)([\/_.-]|$)/i,label:'Espace de travail IA',purpose:'intégrer l’assistance par intelligence artificielle dans le travail quotidien',audience:'des utilisateurs de workflows assistés par IA',category:'IA & Machine Learning'},
  {re:/queue|file d.attente|waiting/i,path:/queue|waiting|location/i,label:'Gestion de files d’attente',purpose:'rendre les temps d’attente visibles avant de se déplacer',audience:'des établissements recevant du public et leurs visiteurs',category:'Applications Métier'},
  {re:/e-?mail|courriel/i,path:/mail|email|compose|smtp/i,label:'Espace de rédaction d’e-mails',purpose:'rédiger, organiser et envoyer des e-mails plus efficacement',audience:'des professionnels qui gèrent beaucoup de correspondance',category:'Applications Web'},
  {re:/marketplace|service providers|prestataires/i,path:/booking|provider|service/i,label:'Place de marché de services',purpose:'mettre en relation des clients et des prestataires locaux',audience:'des clients et des professionnels de services',category:'Applications Mobiles'},
  {re:/barber|coiffure|salon/i,path:/booking|appointment|service|reservation|rendez/i,label:'Site de réservation pour salon',purpose:'présenter les prestations d’un salon et faciliter la prise de rendez-vous',audience:'la clientèle d’un salon',category:'Sites Web'},
  {re:/real estate|immobili|property/i,path:/building|propert|account|immo/i,label:'Vitrine immobilière',purpose:'présenter des biens et des informations immobilières',audience:'des acquéreurs et locataires potentiels',category:'Sites Web'},
  {re:/ticket|helpdesk|support/i,path:/ticket|helpdesk/i,label:'Gestion du support',purpose:'centraliser les demandes de support et suivre leur traitement',audience:'des équipes support',category:'Applications Métier'},
  {re:/attendance|présence|presence/i,path:/attendance|presence/i,label:'Gestion des présences',purpose:'enregistrer et suivre les présences',audience:'des administrateurs et équipes pédagogiques',category:'Applications Métier'},
  {re:/timetable|emploi du temps|scheduling|planning/i,path:/schedule|emploi|planning|timetable/i,label:'Gestion des emplois du temps',purpose:'organiser les plannings, les salles et les intervenants',audience:'des établissements de formation',category:'Applications Métier'},
  {re:/restaurant/i,path:/restaurant|menu|reservation|table|order/i,label:'Gestion de restaurant',purpose:'organiser les menus, les commandes et l’activité d’un restaurant',audience:'des équipes de restauration',category:'Applications Métier'},
  {re:/e-?commerce|shopping|storefront|boutique|online store/i,path:/cart|product|shop|catalog|checkout|panier/i,label:'Plateforme e-commerce',purpose:'présenter des produits et accompagner le parcours d’achat en ligne',audience:'des clients et des gestionnaires de boutique',category:'E-commerce'},
  {re:/bicycle|bike|vélo/i,path:/product|bike|buy|insurance/i,label:'Vitrine produit',purpose:'présenter une gamme de produits et les services associés',audience:'des clients qui comparent des produits',category:'Sites Web'},
  {re:/driving|auto.?[ée]cole/i,path:/lesson|course|exam|driv|autoecole|index/i,label:'Site d’auto-école',purpose:'présenter les formations et faciliter la prise de contact',audience:'de futurs élèves conducteurs',category:'Sites Web'},
  {re:/portfolio/i,path:/project|portfolio/i,label:'Portfolio professionnel',purpose:'présenter des réalisations et faciliter la prise de contact',audience:'des recruteurs et des clients potentiels',category:'Applications Web'},
  {re:/file|document|fichier/i,path:/file|document|upload/i,label:'Outil de gestion de fichiers',purpose:'manipuler et organiser des fichiers et documents',audience:'des utilisateurs qui gèrent des documents',category:'Autres'}
];
const projectType={'Sites Web':'Site web','E-commerce':'Plateforme e-commerce','Applications Web':'Application web','Applications Mobiles':'Application mobile','APIs':'API back-end','IA & Machine Learning':'Application d’intelligence artificielle','Plateformes SaaS':'Plateforme SaaS','Applications Métier':'Application métier','DevOps & Cloud':'Projet d’infrastructure cloud','Cybersécurité':'Projet de cybersécurité','Autres':'Projet logiciel'};

export function earlyDecision(repo) {
  if(repo.archived)return 'Dépôt archivé : conservé dans le rapport pour revue.';
  if(repo.disabled)return 'Dépôt désactivé.';
  if(!repo.size)return 'Dépôt vide : aucune implémentation à présenter.';
  if(repo.name?.toLowerCase()===repo.owner?.login?.toLowerCase())return 'Dépôt de profil GitHub, pas un projet autonome.';
  return null;
}
// Empty and disabled repositories cannot be inspected even when an administrator includes them.
export const canOverride=repo=>!repo.disabled&&Boolean(repo.size);

const stripMarkdown=value=>clean(String(value||'').replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/<[^>]*>/g,'').replace(/https?:\/\/\S+/g,'').replace(/[*_`~]+/g,'').replace(/^[→•\-*+]\s*/,''));
const sentences=(value,max)=>{let out='';for(const s of value.split(/(?<=[.!?])\s+/)){if((out+' '+s).trim().length>max)break;out=(out+' '+s).trim();}return out||value.slice(0,max).replace(/\s+\S*$/,'')+'…';};
const humanize=name=>clean(name.replace(/[-_]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2')).split(' ').map(w=>/^[A-Z0-9]+$/.test(w)?w:w.charAt(0).toUpperCase()+w.slice(1)).join(' ');
const sameName=(a,b)=>a.toLowerCase().replace(/[^a-z0-9]/g,'')===b.toLowerCase().replace(/[^a-z0-9]/g,'');
const boilerplate=/bootstrapped with|about laravel|laravel is a web application framework|getting started with|this template|create react app|^table of contents/i;
const skipSection=/install|setup|set up|start|démarrage|prérequis|prerequis|usage|utilisation|licen[cs]e|contents|sommaire|deploy|déploiement|environ+ement|environment|configuration|vérification|verification|session|assets|test|contribut|author|auteur|support|contact/i;
const featureSection=/feature|fonctionnalit|what is implemented|included|highlights|capabilit|points forts|modules|what it does/i;
// Phrases that describe how a project was briefed rather than what it does.
const briefing=/,?\s*(inspired by|based on|built from|réalisée? à partir|inspirée? (de|des|par))\s+[^.;,]*?(mock-?ups?|maquettes?|ui reference|references?|designs?)[^.;,]*/gi;

// Facts are extracted from a public README only; the raw text is never stored.
export function readmeFacts(readme,repoName='') {
  // A framework's default README says nothing about the project built with it.
  if(/## About Laravel|Laravel is a web application framework/i.test(readme||''))return {title:null,tagline:null,summary:null,features:[],images:[]};
  const text=String(readme||'').replace(/\r/g,'').replace(/(```|~~~)[\s\S]*?(\1|$)/g,'').replace(/<!--[\s\S]*?-->/g,'');
  const blocks=[];let heading='',level=0,lines=[];
  const flush=()=>{blocks.push({heading,level,lines});lines=[];};
  for(const line of text.split('\n')){const m=/^(#{1,6})\s+(.*)$/.exec(line.trim());if(m){flush();heading=stripMarkdown(m[2]);level=m[1].length;}else lines.push(line);}
  flush();
  let title=null,tagline=null;
  for(const b of blocks){
    if(!b.heading)continue;
    if(b.level===1&&!title&&b.heading.length<=70&&!sameName(b.heading,repoName))title=b.heading;
    if(!tagline&&b.level>1&&b.heading.includes('|'))tagline=b.heading.split('|')[0].trim();
  }
  let summary=null,seenSection=false,first=true;
  for(const b of blocks){
    if(b.level===2&&b.heading)seenSection=true;
    if(b.level>1&&b.heading&&(skipSection.test(b.heading)||featureSection.test(b.heading)))continue;
    // Sub-headings count only in the introduction, where READMEs often put a tagline.
    if(b.level>2&&seenSection)continue;
    for(const para of b.lines.join('\n').split(/\n\s*\n/)){
      const rows=para.split('\n').map(l=>l.trim()).filter(Boolean);
      if(!rows.length||rows.every(l=>/^\*\*[^*]+:\*\*/.test(l)||/^(\||[-*+→•]\s|\d+\.\s|>|<|!\[|---)/.test(l)))continue;
      let prose=stripMarkdown(rows.filter(l=>!/^(\||[-*+→•]\s|\d+\.\s|<|!\[|---)/.test(l)).join(' ').replace(/^>\s*/,'')).replace(briefing,'').replace(/\s+([.,;])/g,'$1');
      // A sentence that introduces a list is incomplete without it.
      prose=prose.split(/(?<=[.!?])\s+/).filter(x=>!/:\s*$/.test(x)).join(' ').trim();
      const usable=/[a-zà-ÿ]{3,}/i.test(prose)&&!boilerplate.test(prose)&&!/[├└│]/.test(prose)&&(prose.match(/\S+\.(html|js|css|md|json)\b/gi)||[]).length<2&&!/^(the |les? )?(schema|migration|temporary|keep )/i.test(prose)&&!/\s\|\s/.test(prose);
      // A one-line pitch reads better with the paragraph that follows it.
      if(summary&&usable){summary=sentences(`${summary} ${prose}`,320);break;}
      if(usable&&(prose.length>=50||first&&prose.length>=25&&prose.split(' ').length>=3)){summary=prose.charAt(0).toUpperCase()+prose.slice(1);if(summary.length>=120){summary=sentences(summary,320);break;}continue;}
      if(prose)first=false;
    }
    if(summary)break;
  }
  if(summary&&summary.length>320)summary=sentences(summary,320);
  let features=[];
  // Explicit feature sections outrank inventories such as "Included".
  const ranked=blocks.filter(b=>featureSection.test(b.heading)&&!skipSection.test(b.heading)).sort((a,b)=>Number(/feature|fonctionnalit/i.test(b.heading))-Number(/feature|fonctionnalit/i.test(a.heading)));
  for(const b of ranked){
    const items=[];
    for(const line of b.lines){
      const m=/^\s*(?:[-*+→•]|\d+\.)\s+(.+)$/.exec(line);if(!m)continue;
      let item=stripMarkdown(m[1]).replace(/^[\w.-]+\/\s+[—-]\s+/,'').split(/\s+;\s+|(?<=[a-zà-ÿ)])\.\s+/i)[0].replace(/[.;:]$/,'');
      if(item.length>120)item=item.slice(0,119).replace(/[\s,]+\S*$/,'')+'…';
      if(item.length>=8&&!items.some(f=>f.toLowerCase()===item.toLowerCase()))items.push(item.charAt(0).toUpperCase()+item.slice(1));
      if(items.length>=6)break;
    }
    if(items.length>=3){features=items;break;}
    if(!features.length)features=items;
  }
  const images=[...text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)|<img\s[^>]*src=["']([^"']+)["']/gi)].map(m=>m[1]||m[2]);
  return {title,tagline,summary,features,images};
}
// Only an image file that exists in this repository and that its own README displays counts as a verified screenshot.
export function verifiedScreenshot(repo,evidence,images) {
  const sizes=evidence.imageSizes||{};
  for(const ref of images){
    let path=ref.trim();
    const raw=new RegExp(`^https://(?:raw\\.githubusercontent\\.com/${repo.full_name}/[^/]+/|github\\.com/${repo.full_name}/(?:raw|blob)/[^/]+/)`,'i');
    if(/^https?:/i.test(path)){if(!raw.test(path))continue;path=path.replace(raw,'');}
    path=decodeURIComponent(path.replace(/^\.?\//,'').split(/[?#]/)[0]);
    if(!/\.(png|jpe?g|webp|gif)$/i.test(path)||/(^|\/|[-_])(logo|icon|badge|favicon|avatar)/i.test(path)||path.includes('..'))continue;
    if(!(path in sizes)||sizes[path]>3_000_000||sizes[path]<10_000)continue;
    if(!/^[0-9a-f]{40}$/.test(evidence.head||''))return null;
    return `https://raw.githubusercontent.com/${repo.full_name.split('/').map(encodeURIComponent).join('/')}/${evidence.head}/${path.split('/').map(encodeURIComponent).join('/')}`;
  }
  return null;
}
export function detectLanguage(value) {
  const words=String(value||'').toLowerCase().match(/[a-zà-ÿ’']+/g)||[];
  const count=list=>words.filter(w=>list.includes(w)).length;
  return count(['the','and','with','for','is','of','to','an','built','this'])>count(['le','la','les','des','une','est','pour','avec','et','du','au','aux'])?'en':'fr';
}
function technologiesFrom(evidence) {
  const dependencies=new Set();
  for(const file of evidence.files||[]){
    if(/(package|composer)\.json$/.test(file.path)){try{const p=JSON.parse(file.text);Object.keys({...p.dependencies,...p.devDependencies,...p.require}).forEach(d=>dependencies.add(d));}catch{}}
    else for(const name of Object.keys(stackNames))if(new RegExp(`(^|[\\s<>="'])${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}([\\s<>=.!'":-]|$)`,'im').test(file.text))dependencies.add(name);
  }
  const frameworks=[...new Set([...dependencies].filter(d=>stackNames[d]).map(d=>stackNames[d]))];
  if((evidence.paths||[]).some(p=>/(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/.test(p)))frameworks.push('Docker');
  const bytes=Object.entries(evidence.languages||{}).filter(([l])=>languageNames.has(l));
  const total=bytes.reduce((n,[,b])=>n+b,0)||1;
  // Native runner folders of cross-platform apps are generated code, not the project's stack.
  const generated=frameworks.includes('Flutter')?['C','C++','Swift','Kotlin','HTML','Objective-C']:frameworks.some(f=>['React Native','Expo'].includes(f))?['Kotlin','Swift','Objective-C','Java','Ruby','C++']:[];
  const langs=bytes.filter(([l,b],i)=>!generated.includes(l)&&(i===0||b/total>=0.01)).map(([l])=>l);
  return [...new Set([...frameworks,...langs])].slice(0,12);
}
export function analyze(repo,evidence,login,{override}={}) {
  const paths=evidence.paths||[],readme=evidence.readme||'';
  const privateRepo=repo.private||repo.visibility==='private'||repo.visibility==='internal';
  const technologies=technologiesFrom(evidence);
  const has=group=>technologies.filter(t=>groups[group].includes(t));
  const frontend=has('frontend').concat(technologies.some(t=>['HTML','CSS','SCSS'].includes(t))&&!has('frontend').length?['HTML/CSS']:[]),backend=has('backend').concat(!has('backend').length&&technologies.includes('PHP')&&paths.some(p=>/\.php$/.test(p))?['PHP']:[]),data=has('data');
  const sourcePaths=paths.filter(p=>/\.(tsx?|jsx?|py|php|java|go|rs|swift|kt|dart|html|vue|svelte|cs)$/i.test(p)&&!/(^|\/)(tests?|examples?|docs|archive|vendor|public\/vendor)\//i.test(p));
  const httpServer=paths.some(p=>/(^|\/)(routes?|api|controllers?)(\/|\.[jt]s$|\.php$)|(^|\/)(server|app|main)\.(py|[jt]s)$/i.test(p));
  // README purpose first; the repository name is a fallback (matched against fixed vocabulary only).
  const introduction=/about laravel|laravel is a web application framework/i.test(readme)?'':readme.split(/\n## (?!#)/)[0].replace(/<[^>]*>/g,'').slice(0,1800);
  const named=humanize(repo.name||'').replace(/(gestion|manage)\s*/i,'$1 ');
  const matches=text=>domains.find(d=>d.re.test(text)&&paths.some(p=>d.path.test(p)));
  const domain=matches(introduction)||matches(named);
  let category=has('mobile').length||['Swift','Kotlin','Dart'].includes(technologies.find(t=>languageNames.has(t)))?'Applications Mobiles'
    :domain?.category==='Plateformes SaaS'?'Plateformes SaaS'
    :has('ai').length||domain?.category==='IA & Machine Learning'?'IA & Machine Learning'
    :domain&&domain.category!=='Applications Mobiles'&&(domain.category!=='Applications Métier'||backend.length)?domain.category
    :frontend.length&&backend.length?'Applications Web'
    :backend.length&&httpServer?'APIs'
    :frontend.length?'Sites Web'
    :paths.some(p=>/Dockerfile|\.tf$/.test(p))?'DevOps & Cloud':'Autres';
  if(category==='Sites Web'&&backend.length)category='Applications Web';
  let reason=earlyDecision(repo),decision='include';
  if(reason&&!override)decision='exclude';
  else if(repo.fork&&!evidence.ownCommits){decision='review';reason='Fork : la contribution personnelle n’est pas établie dans les commits analysés.';}
  else if(/(^|[-_])(exercise|exercices|exercises|task|tutorial|sandbox|demo|experiment|test|challenge)([-_]|$)/i.test(repo.name)){decision='review';reason='Exercice ou expérimentation probable : vérifier sa pertinence pour le portfolio.';}
  else if(sourcePaths.length===0&&!paths.some(p=>/Dockerfile|\.tf$/.test(p))){decision='exclude';reason='Aucun code applicatif détecté : dépôt de ressources ou de configuration.';}
  else if(sourcePaths.length<3){decision='review';reason='Implémentation limitée : vérifier la maturité avant publication.';}
  else if(evidence.truncated){decision='review';reason='Arborescence tronquée par GitHub : analyse incomplète.';}
  else if(!evidence.ownCommits){decision='review';reason='Dépôt accessible, mais la contribution personnelle n’est pas établie.';}
  else reason='Implémentation et technologies identifiées dans le dépôt.';
  if(override&&decision==='exclude'){decision='review';reason=`Inclus par l’administrateur malgré : ${reason}`;}
  if(privateRepo&&decision==='include'){decision='review';reason='Projet privé : relire la présentation anonymisée avant publication.';}
  const facts=privateRepo?{features:[],images:[]}:readmeFacts(readme,repo.name);
  const frameworks=technologies.filter(t=>!languageNames.has(t)&&t!=='Docker');
  // Lead with the interface and application frameworks: they distinguish projects best.
  const ordered=[...frameworks.filter(t=>groups.frontend.includes(t)||groups.mobile.includes(t)).slice(0,1),...frameworks.filter(t=>groups.backend.includes(t)||groups.ai.includes(t)).slice(0,1)];
  if(ordered.length<2)ordered.push(...frameworks.filter(t=>groups.data.includes(t)&&!ordered.includes(t)).slice(0,2-ordered.length));
  const lead=(ordered.length?ordered:frameworks.length?frameworks:technologies).slice(0,2).join(' & ');
  // Private titles come only from the fixed vocabulary above plus public framework names.
  const title=privateRepo?`${domain?.label||projectType[category]}${lead?` · ${lead}`:''}`.slice(0,150)
    :clean(facts.title||humanize(repo.name)).slice(0,150);
  const stack=technologies.slice(0,4).join(', ');
  const type=projectType[category],feminine=/^(Plateforme|Application|API)/.test(type);
  const template=domain?`${domain.label} : un projet conçu pour ${domain.purpose}.`:`${type} développé${feminine?'e':''} avec ${stack||'des technologies web'}.`;
  const description=privateRepo?`${template} Réalisé dans un cadre confidentiel : seule une vue d’ensemble technique est présentée.`
    :(facts.summary||(facts.tagline?`${facts.tagline}. ${template}`:template));
  const architecture=[frontend.length?`Interface : ${frontend.join(', ')}.`:'',backend.length?`Couche applicative : ${backend.join(', ')}.`:'',data.length?`Données : ${data.join(', ')}.`:'',technologies.includes('Docker')?'Conteneurisation : Docker.':''].filter(Boolean);
  const evidenceFeatures=[];
  if(!privateRepo&&!facts.features.length){
    for(const [pattern,label] of [[/auth|login|signin/i,'Authentification des utilisateurs'],[/dashboard|admin/i,'Tableau de bord d’administration'],[/upload/i,'Téléversement de fichiers'],[/search/i,'Recherche'],[/(^|\/)(api|routes?)(\/|\.)/i,'API et routage applicatif'],[/(^|\/)(tests?|__tests__|spec)(\/|\.)|\.(test|spec)\.[jt]sx?$/i,'Tests automatisés']])if(paths.some(p=>pattern.test(p)))evidenceFeatures.push(label);
  }
  const features=facts.features.length?facts.features:evidenceFeatures;
  const sections=[
    ['Présentation',description],
    domain&&!facts.summary?['Contexte & approche',`Pensé pour ${domain.audience}, ce projet a pour objectif de ${domain.purpose}.`]:null,
    features.length?['Fonctionnalités clés',features.map(f=>`• ${f}`).join('\n')]:null,
    architecture.length?['Architecture',architecture.join(' ')]:null,
    technologies.length?['Stack technique',technologies.join(', ')]:null,
    evidence.ownCommits&&!privateRepo?['Contribution','Conçu et développé par Amine ELKARTITE. Les commits récents du dépôt lui sont attribués.']:null,
    !privateRepo&&evidence.releaseCount?['État du projet','Une version stable est publiée sur GitHub.']:null,
    privateRepo?['Confidentialité','Le code source, l’identité du dépôt et les détails internes ne sont pas divulgués. Cette présentation a été relue avant sa publication.']:null
  ].filter(Boolean);
  const long=sections.map(([h,b])=>`${h}\n${b}`).join('\n\n');
  const screenshot=privateRepo?null:verifiedScreenshot(repo,evidence,facts.images);
  const generated={title,description:description.slice(0,500),long_description:long.slice(0,10000),category,technologies,github_url:privateRepo?null:`https://github.com/${repo.full_name}`,live_url:null,thumbnail:screenshot||(privateRepo?'/assets/images/project-private.svg':'/assets/images/project-code.svg'),seo_title:title,seo_description:description.slice(0,320),og_image:screenshot};
  // Only structured evidence is persisted. Raw README/source never enters storage or logs.
  const audit={analyzer:ANALYZER_VERSION,pushedAt:repo.pushed_at||null,treeSha:evidence.treeSha||null,sourceFiles:sourcePaths.length,readmeRead:Boolean(readme),readmeSummary:Boolean(facts.summary),readmeFeatures:facts.features.length,manifests:(evidence.files||[]).filter(f=>/(package|composer)\.json$/.test(f.path)).map(f=>f.path),technologies,features:privateRepo?[]:features,head:evidence.head,ownCommits:evidence.ownCommits,releaseCount:evidence.releaseCount,truncated:evidence.truncated,screenshot:Boolean(screenshot)};
  const fingerprint=createHash('sha256').update(JSON.stringify({generated,audit,visibility:repo.visibility})).digest('hex');
  return {generated,evidence:audit,decision,reason,fingerprint};
}
export function mergeGenerated(current,previous,next,locked=[]) {
  const output={};
  for(const field of generatedFields){
    const normalize=v=>field==='technologies'?JSON.stringify(json(v)||[]):JSON.stringify(v??null);
    if(!locked.includes(field)&&(!previous||normalize(current[field])===normalize(previous[field])))output[field]=next[field];
  }
  return output;
}
