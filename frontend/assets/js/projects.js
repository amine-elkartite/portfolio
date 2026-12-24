import {apiGet,escapeHTML as e,safeURL,icons,icon,errorState} from './api.js';
const grid=document.querySelector('#projects-grid'),search=document.querySelector('#project-search'),filters=document.querySelector('.filters'),count=document.querySelector('#project-count');
let projects=[],category='Tous';
function technologies(p){try{return Array.isArray(p.technologies)?p.technologies:JSON.parse(p.technologies||'[]');}catch{return [];}}
const image=p=>safeURL(p.thumbnail,true)||'/assets/images/project-code.svg';
// Generated covers are labelled as illustrations so they are never mistaken for screenshots.
const illustrated=p=>/(cover\.svg|project-code\.svg|project-private\.svg)$/.test(p.thumbnail||'');
const link=p=>`/projects/${encodeURIComponent(p.slug)}`;
function card(p){
 const shown=technologies(p),extra=shown.length-4;
 return `<article class="panel project-card"${p.lang&&p.lang!=='fr'?` lang="${e(p.lang)}"`:''}>
 <a class="project-cover" href="${link(p)}" tabindex="-1" aria-hidden="true"><img class="project-image" src="${e(image(p))}" alt="" loading="lazy" decoding="async" width="600" height="300">${illustrated(p)?'<span class="cover-label" lang="fr">Illustration</span>':''}</a>
 <div class="project-info"><div class="project-labels" lang="fr"><span class="project-category">${e(p.category)}</span>${p.featured?'<span class="badge featured-label">En vedette</span>':''}${p.source_visibility==='private'?`<span class="badge badge-private">${icon('lock-keyhole')}Confidentiel</span>`:''}</div>
 <h2><a href="${link(p)}">${e(p.title)}</a></h2><p>${e(p.description)}</p>
 <div class="project-meta"><ul class="badges" aria-label="Technologies">${shown.slice(0,4).map(t=>`<li class="badge">${e(t)}</li>`).join('')}${extra>0?`<li class="badge badge-more">+${extra}</li>`:''}</ul><a class="text-link" href="${link(p)}" lang="fr" aria-label="Voir le projet ${e(p.title)}">Voir le projet ${icon('arrow-up-right')}</a></div></div></article>`;
}
function render(){
 const query=search.value.trim().toLocaleLowerCase('fr');
 const filtered=projects.filter(p=>(category==='Tous'||p.category===category)&&[p.title,p.description,p.category,...technologies(p)].join(' ').toLocaleLowerCase('fr').includes(query));
 count.textContent=`${filtered.length} projet${filtered.length>1?'s':''} affiché${filtered.length>1?'s':''}${category!=='Tous'?` · ${category}`:''}`;
 grid.setAttribute('aria-busy','false');
 grid.innerHTML=filtered.length?filtered.map(card).join(''):`<div class="panel empty-state">${icon('search-x')}<h2>Aucun projet trouvé</h2><p>Aucun projet ne correspond à « ${e(search.value.trim()||category)} ». Essayez une autre recherche ou une autre catégorie.</p><button class="button" id="reset-filters">Réinitialiser les filtres</button></div>`;
 grid.querySelector('#reset-filters')?.addEventListener('click',()=>{search.value='';category='Tous';renderFilters();render();search.focus();});icons();
}
function renderFilters(){
 const counts=projects.reduce((m,p)=>m.set(p.category,(m.get(p.category)||0)+1),new Map());
 const list=['Tous',...[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a)||a.localeCompare(b,'fr'))];
 filters.innerHTML=list.map(c=>`<button type="button" class="filter ${category===c?'selected':''}" data-filter="${e(c)}" aria-pressed="${category===c}">${e(c)}<span class="filter-count" aria-hidden="true">${c==='Tous'?projects.length:counts.get(c)}</span></button>`).join('');
 filters.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{category=button.dataset.filter;renderFilters();render();filters.querySelector(`[data-filter="${CSS.escape(category)}"]`)?.focus();}));
}
search.addEventListener('input',render);
// Skeletons reserve the grid's final shape so nothing shifts when projects arrive.
grid.setAttribute('aria-busy','true');
grid.innerHTML=Array.from({length:6},()=>'<div class="panel project-card skeleton-card" aria-hidden="true"><div class="skeleton skeleton-cover"></div><div class="project-info"><div class="skeleton skeleton-line short"></div><div class="skeleton skeleton-title"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-chips"></div></div></div>').join('')+'<p class="sr-only">Chargement des projets…</p>';
async function load(){try{projects=(await apiGet('/projects')).sort((a,b)=>Number(b.featured)-Number(a.featured)||new Date(b.updated_at)-new Date(a.updated_at)||b.id-a.id);renderFilters();render();}catch(error){grid.setAttribute('aria-busy','false');errorState(grid,error,load);}}
load();
