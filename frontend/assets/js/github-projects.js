import {apiGet,apiPost,request,escapeHTML as e,icons,icon,toast,openDialog} from './api.js';
let report,working=false,stop=false,filter='all';
const content=document.querySelector('#admin-content');
const parse=v=>{try{return typeof v==='string'?JSON.parse(v):v;}catch{return null;}};
const date=v=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'}):'—';
const time=v=>new Date(v).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
const messages={
 GITHUB_TOKEN_REQUIRED:'Ajoutez un GITHUB_TOKEN en lecture seule dans l’environnement du serveur pour connecter GitHub.',
 GITHUB_AUTH_FAILED:'L’authentification GitHub a expiré. Remplacez le jeton du serveur puis reprenez.',
 GITHUB_ACCOUNT_MISMATCH:'Le jeton appartient à un autre compte GitHub que celui configuré.',
 GITHUB_RATE_LIMITED:'GitHub limite temporairement les requêtes. La progression est enregistrée.',
 GITHUB_ACCESS_DENIED:'GitHub a refusé l’accès à ce dépôt avec le jeton actuel.',
 GITHUB_SYNC_BUSY:'Une autre synchronisation est en cours. Patientez un instant puis reprenez.',
 GITHUB_NETWORK_ERROR:'GitHub est injoignable. La progression est enregistrée : reprenez quand la connexion revient.',
 GITHUB_REQUEST_FAILED:'GitHub a renvoyé une erreur inattendue.',
 GITHUB_REPOSITORY_UNAVAILABLE:'Le dépôt ou sa branche par défaut est introuvable.',
 GITHUB_REPOSITORY_EMPTY:'Le dépôt ne contient encore aucun commit.',
 GITHUB_RESPONSE_TOO_LARGE:'Le dépôt est trop volumineux pour être analysé automatiquement.',
 GITHUB_INVALID_RESPONSE:'GitHub a renvoyé une réponse illisible.',
 GITHUB_IMPORT_FAILED:'L’import a échoué. Réessayez ; si le problème persiste, consultez les journaux du serveur.',
 GITHUB_SCHEMA_MISSING:'Les tables GitHub n’existent pas encore dans cette base. Exécutez « npm run db:migrate:github » puis rechargez la page.'
};
const explain=(code,retry)=>`${messages[code]||code}${retry?` Reprise possible après ${time(retry)}.`:''}`;
const phaseLabel={idle:'Jamais synchronisé',discovering:'Découverte des dépôts…',analyzing:'Analyse des dépôts…',completed:'Synchronisation terminée'};
const excluded=r=>r.excluded||r.decision==='exclude';
const filters=[
 ['all','Tous',()=>true],
 ['review','À relire',r=>r.project_id&&r.status==='draft'&&!excluded(r)&&r.available],
 ['published','Publiés',r=>r.status==='published'],
 ['private','Privés',r=>r.visibility!=='public'],
 ['excluded','Exclus',excluded],
 ['failed','Échecs',r=>r.sync_status==='failed'],
 ['unavailable','Indisponibles',r=>!r.available]
];
function statusChip(r){
 if(!r.available)return '<span class="gh-chip gh-chip-muted">Indisponible</span>';
 if(r.sync_status==='failed')return '<span class="gh-chip gh-chip-danger">Échec d’import</span>';
 if(r.sync_status==='queued')return '<span class="gh-chip gh-chip-muted">En attente</span>';
 if(excluded(r))return '<span class="gh-chip gh-chip-muted">Exclu</span>';
 if(r.status==='published')return '<span class="gh-chip gh-chip-success">Publié</span>';
 if(r.project_id)return `<span class="gh-chip gh-chip-warn">${r.visibility==='public'?'Brouillon':'À approuver'}</span>`;
 return '';
}
export async function renderGitHub(){
 try{report=await apiGet('/github');}
 catch(error){
  if(error.message in messages){document.querySelector('#page-actions').innerHTML='';content.innerHTML=`<section class="panel gh-notice gh-notice-danger" role="alert">${icon('database-zap')}<div><h2>Projets GitHub indisponibles</h2><p>${e(explain(error.message))}</p></div></section>`;icons();return;}
  throw error;
 }
 const {state,counts,progress}=report,running=['discovering','analyzing'].includes(state.phase);
 document.querySelector('#page-subtitle').textContent='Importez vos dépôts GitHub et transformez-les en études de cas.';
 document.querySelector('#page-actions').innerHTML=`${counts.failed?`<button class="button secondary" id="retry-failed">${icon('rotate-ccw')}Réessayer les échecs (${counts.failed})</button>`:''}<button class="button secondary" id="sync-full" ${running?'hidden':''}>${icon('scan-search')}Synchronisation complète</button><button class="button" id="sync-github">${icon('refresh-cw')}${running?'Reprendre la synchronisation':'Synchroniser'}</button>`;
 const pct=progress.total?Math.round(progress.processed/progress.total*100):0;
 const paused=state.retry_at&&new Date(state.retry_at)>new Date();
 content.innerHTML=`
 <section class="panel gh-connection-panel">
  <div class="gh-connection-copy">${icon('github')}<div><h2>${report.configured?'GitHub connecté':'Jeton serveur requis'}</h2><p>${report.configured?`Compte ${e(state.login||'non vérifié')} · dernière synchronisation terminée : ${date(state.finished_at)}`:e(messages.GITHUB_TOKEN_REQUIRED)}</p></div></div>
  <p class="gh-rule">Les dépôts publics suffisamment documentés sont publiés automatiquement. Les dépôts privés restent en brouillon jusqu’à votre approbation explicite.</p>
 </section>
 <div class="gh-metrics">${[['Dépôts',counts.total,'folder-git-2'],['Publics',counts.public,'globe'],['Privés',counts.private,'lock-keyhole'],['Publiés',counts.published,'badge-check'],['Brouillons',counts.drafts,'file-pen-line'],['Exclus',counts.excluded,'circle-slash'],['Échecs',counts.failed,'triangle-alert']].map(([label,n,ic])=>`<div class="panel gh-metric${label==='Échecs'&&n?' is-danger':''}">${icon(ic)}<strong>${n}</strong><span>${label}</span></div>`).join('')}</div>
 <section class="panel gh-progress" aria-labelledby="sync-title">
  <div class="gh-progress-head"><div><h2 id="sync-title">${e(phaseLabel[state.phase]||state.phase)}</h2><p id="sync-progress" aria-live="polite">${state.last_error?e(explain(state.last_error,paused?state.retry_at:null)):progress.total?`${progress.processed} / ${progress.total} dépôts traités · mode ${state.mode==='full'?'complet':'incrémental'}`:'Lancez une première synchronisation pour importer vos dépôts.'}</p></div><button class="button secondary" id="pause-sync" hidden>${icon('pause')}Mettre en pause</button></div>
  <div class="gh-bar" role="progressbar" aria-label="Progression de la synchronisation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
 </section>
 ${counts.failed||state.last_error?`<section class="panel gh-errors" aria-labelledby="errors-title"><h2 id="errors-title">${icon('triangle-alert')}Erreurs de synchronisation</h2><ul>${state.last_error?`<li><strong>Synchronisation interrompue</strong><span>${e(explain(state.last_error,paused?state.retry_at:null))}</span></li>`:''}${report.repositories.filter(r=>r.sync_status==='failed').map(r=>`<li><strong>${e(r.full_name)}</strong><span>${e(messages[r.reason]||r.reason)} · ${r.attempts} tentative${r.attempts>1?'s':''} · ${date(r.last_error_at)}</span></li>`).join('')}</ul></section>`:''}
 <section class="panel gh-list">
  <div class="gh-tools"><div class="gh-tabs" role="tablist" aria-label="Filtrer les dépôts">${filters.map(([key,label,fn])=>`<button role="tab" class="gh-tab" data-filter="${key}" aria-selected="${filter===key}">${label}<b>${report.repositories.filter(fn).length}</b></button>`).join('')}</div><label class="search-input gh-search">${icon('search')}<input type="search" id="github-search" placeholder="Rechercher un dépôt ou un projet" aria-label="Rechercher un dépôt ou un projet"></label></div>
  <div id="github-rows"></div>
 </section>
 ${report.history?.length?`<section class="panel gh-history"><h2>Historique</h2><div class="table-wrap"><table><thead><tr><th scope="col">Début</th><th scope="col">Mode</th><th scope="col">Statut</th><th scope="col">Découverts</th><th scope="col">Analysés</th><th scope="col">Inchangés</th><th scope="col">Échecs</th></tr></thead><tbody>${report.history.map(h=>`<tr><td>${date(h.started_at)}</td><td>${h.mode==='full'?'Complet':'Incrémental'}</td><td>${h.status==='completed'?'Terminée':h.error?`Interrompue · ${e(h.error)}`:'En cours'}</td><td>${h.discovered}</td><td>${h.analyzed}</td><td>${h.skipped}</td><td>${h.failed}</td></tr>`).join('')}</tbody></table></div></section>`:''}`;
 document.querySelector('#sync-github').addEventListener('click',()=>synchronize('incremental'));
 document.querySelector('#sync-full').addEventListener('click',()=>synchronize('full'));
 document.querySelector('#retry-failed')?.addEventListener('click',retryAll);
 document.querySelector('#pause-sync').addEventListener('click',event=>{stop=true;event.currentTarget.disabled=true;event.currentTarget.lastChild.textContent='Pause après ce dépôt…';});
 document.querySelector('#github-search').addEventListener('input',renderRows);
 document.querySelectorAll('.gh-tab').forEach(tab=>tab.addEventListener('click',()=>{filter=tab.dataset.filter;document.querySelectorAll('.gh-tab').forEach(t=>t.setAttribute('aria-selected',String(t===tab)));renderRows();}));
 renderRows();icons();
}
function rowActions(r){
 const a=[];
 if(r.project_id){
  const draft=r.status!=='published',canPublish=draft&&r.available&&!excluded(r);
  a.push(`<button class="button ${canPublish?'':'secondary'} gh-btn" data-preview="${r.repo_id}">${icon(canPublish?'send':'eye')}${canPublish?(r.visibility==='public'?'Relire et publier':'Relire et approuver'):'Aperçu'}</button>`);
  a.push(`<a class="button secondary gh-btn" href="/admin/project-form.html?id=${r.project_id}">${icon('pencil')}Modifier</a>`);
  if(r.status==='published')a.push(`<button class="text-link gh-link" data-action="unpublish" data-repo="${r.repo_id}">Dépublier</button>`);
  a.push(`<button class="text-link gh-link" data-action="feature" data-repo="${r.repo_id}" aria-pressed="${Boolean(r.featured)}">${r.featured?'Retirer de la une':'Mettre en avant'}</button>`);
 }
 if(r.sync_status==='failed'&&r.available)a.push(`<button class="text-link gh-link" data-action="retry" data-repo="${r.repo_id}">Réessayer l’import</button>`);
 if(r.excluded)a.push(`<button class="text-link gh-link" data-action="retry" data-repo="${r.repo_id}">Réintégrer</button>`);
 else if(r.decision==='exclude'&&r.available)a.push(`<button class="text-link gh-link" data-action="include" data-repo="${r.repo_id}">Importer quand même</button>`);
 else if(r.available)a.push(`<button class="text-link gh-link gh-danger" data-action="exclude" data-repo="${r.repo_id}">Exclure</button>`);
 return a.join('');
}
function renderRows(){
 const query=document.querySelector('#github-search').value.trim().toLowerCase(),test=filters.find(f=>f[0]===filter)[2];
 const rows=report.repositories.filter(r=>test(r)&&`${r.full_name} ${r.title||''} ${r.category||''}`.toLowerCase().includes(query));
 document.querySelector('#github-rows').innerHTML=rows.length?`<ul class="gh-rows">${rows.map(r=>`<li class="github-row">
  <div class="github-repo-icon ${r.visibility==='public'?'':'is-private'}">${icon(r.visibility==='public'?'folder-git-2':'lock-keyhole')}</div>
  <div class="github-row-copy"><div class="gh-row-title"><h3>${e(r.title||r.full_name)}</h3>${statusChip(r)}${r.featured?'<span class="gh-chip gh-chip-info">En vedette</span>':''}</div>
   <p class="gh-repo">${e(r.full_name)} · ${r.visibility==='public'?'public':'privé'}${r.category?` · ${e(r.category)}`:''}</p>
   <p class="gh-reason">${e(messages[r.reason]||r.reason||'En attente d’analyse')}</p>
   ${(parse(r.manual_fields)||[]).length?'<p class="gh-note">Vos modifications manuelles sont préservées lors des synchronisations.</p>':''}</div>
  <div class="github-row-actions">${rowActions(r)}</div></li>`).join('')}</ul>`:`<div class="admin-empty">${icon('inbox')}<strong>Aucun dépôt dans cette vue</strong><p>${report.repositories.length?'Changez de filtre ou de recherche.':'Lancez une synchronisation pour importer vos dépôts GitHub.'}</p></div>`;
 document.querySelectorAll('[data-preview]').forEach(b=>b.addEventListener('click',()=>preview(b.dataset.preview)));
 document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',()=>confirmAction(b.dataset.repo,b.dataset.action,b)));
 icons();
}
const confirmations={
 exclude:['Exclure ce dépôt ?','Son projet repasse en brouillon et il ne sera plus importé automatiquement. Le rapport est conservé ; vous pourrez le réintégrer.','Exclure'],
 unpublish:['Dépublier ce projet ?','Il disparaît immédiatement du portfolio public et du sitemap. Vous pourrez le republier.','Dépublier']
};
function confirmAction(id,action,button){
 if(!confirmations[action])return act(id,action,button);
 const [title,text,label]=confirmations[action],row=report.repositories.find(r=>String(r.repo_id)===id);
 openDialog(`<h2>${title}</h2><p>« ${e(row.title||row.full_name)} » — ${text}</p><div class="confirm-actions"><button class="button secondary" id="cancel-action">Annuler</button><button class="button danger" id="confirm-action">${label}</button></div>`);
 document.querySelector('#cancel-action').addEventListener('click',()=>document.querySelector('#detail-dialog').close());
 document.querySelector('#confirm-action').addEventListener('click',event=>act(id,action,event.currentTarget));
}
const done={publish:'Projet publié sur le portfolio.',unpublish:'Projet dépublié.',feature:'Mise en avant mise à jour.',exclude:'Dépôt exclu.',retry:'Dépôt remis en file : lancez ou reprenez la synchronisation.',include:'Dépôt remis en file : lancez ou reprenez la synchronisation.'};
async function act(id,action,button,acknowledge=false){
 button.disabled=true;button.setAttribute('aria-busy','true');
 try{await apiPost(`/github/${id}/action`,{action,acknowledge});document.querySelector('#detail-dialog').close();toast(done[action]);await renderGitHub();}
 catch(error){toast(explain(error.message),true);button.disabled=false;button.removeAttribute('aria-busy');}
}
async function preview(id){
 try{
  const row=report.repositories.find(r=>String(r.repo_id)===id),p=await apiGet(`/projects/manage/${row.project_id}`),privateProject=p.source_visibility==='private',publishable=p.status!=='published'&&row.available&&!excluded(row);
  openDialog(`<div class="github-preview"><span class="badge ${privateProject?'badge-private':''}">${privateProject?'Projet confidentiel':'Dépôt public'}</span><h2>${e(p.title)}</h2><p class="gh-preview-category">${e(p.category)}</p><p>${e(p.description)}</p><div class="badges">${(parse(p.technologies)||[]).map(t=>`<span class="badge">${e(t)}</span>`).join('')}</div><p class="github-case-copy">${e(p.long_description)}</p>
   <a class="text-link" href="/api/github/preview/${p.id}" target="_blank" rel="noopener">${icon('external-link')}Ouvrir la page telle que les visiteurs la verront</a>
   ${privateProject&&publishable?'<label class="github-approval"><input type="checkbox" id="approve-private">J’ai relu cette présentation : elle ne contient ni nom de client, ni nom de dépôt, ni URL, ni information confidentielle, et peut être publiée.</label>':''}
   <div class="dialog-actions">${publishable?`<button class="button" id="publish-preview" ${privateProject?'disabled':''}>${icon('send')}${privateProject?'Approuver et publier':'Publier'}</button>`:''}<a class="button secondary" href="/admin/project-form.html?id=${p.id}">${icon('pencil')}Modifier la présentation</a></div></div>`);
  const button=document.querySelector('#publish-preview');if(!button)return;
  document.querySelector('#approve-private')?.addEventListener('change',event=>{button.disabled=!event.target.checked;});
  button.addEventListener('click',()=>act(id,'publish',button,privateProject&&document.querySelector('#approve-private').checked));
 }catch(error){toast(explain(error.message),true);}
}
async function retryAll(event){
 event.currentTarget.disabled=true;
 try{const {queued}=await apiPost('/github/retry-failed');toast(`${queued} dépôt(s) remis en file.`);await synchronize('incremental');}
 catch(error){toast(explain(error.message),true);event.currentTarget.disabled=false;}
}
async function synchronize(mode){
 if(working)return;working=true;stop=false;
 const buttons=[...document.querySelectorAll('#page-actions button')],pause=document.querySelector('#pause-sync'),progress=document.querySelector('#sync-progress'),bar=document.querySelector('.gh-bar');
 buttons.forEach(b=>b.disabled=true);document.querySelector('#sync-github').setAttribute('aria-busy','true');pause.hidden=false;pause.disabled=false;
 try{
  await apiPost('/github/sync',{mode});
  let steps=0;
  while(!stop){
   const result=await request('/github/step',{method:'POST',signal:AbortSignal.timeout(32000)});
   steps++;
   if(result.phase==='completed')break;
   if(steps%3===1||result.phase==='discovering'){const s=await apiGet('/github');const pct=s.progress.total?Math.round(s.progress.processed/s.progress.total*100):0;bar.setAttribute('aria-valuenow',pct);bar.firstElementChild.style.width=pct+'%';progress.textContent=result.phase==='discovering'?`Découverte des dépôts… ${s.progress.total} trouvés`:`${s.progress.processed} / ${s.progress.total} dépôts traités · progression enregistrée`;}
  }
  toast(stop?'Synchronisation en pause : reprenez à tout moment.':'Synchronisation terminée. Consultez le rapport ci-dessous.');
  await renderGitHub();
 }catch(error){
  progress.textContent=explain(error.message);toast(explain(error.message),true);
  await renderGitHub().catch(()=>{});
 }
 finally{working=false;}
}
