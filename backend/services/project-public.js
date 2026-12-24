import {detectLanguage} from './github-analysis.js';
// A public DTO is an allowlist, never a spread of a database or GitHub object.
export const publicFields = ['id','title','slug','description','long_description','thumbnail','category','technologies','github_url','live_url','status','featured','seo_title','seo_description','og_image','created_at','updated_at'];
export const isPublicProject = p => p.status === 'published' && ([undefined,null,'manual','public'].includes(p.source_visibility) || p.source_visibility === 'private' && (p.private_reviewed===true||p.private_reviewed===1));
export function safeLink(value) {
  try { const u = new URL(value); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : null; } catch { return null; }
}
export function publicProject(p) {
  const result = Object.fromEntries(publicFields.map(key => [key,p[key] ?? null]));
  result.source_visibility = p.source_visibility || 'manual';
  result.github_url = p.source_visibility === 'private' ? null : safeLink(p.github_url);
  result.live_url = p.source_visibility === 'private' ? null : safeLink(p.live_url);
  if(p.source_visibility === 'public' && p.thumbnail==='/assets/images/project-code.svg')result.thumbnail=`/api/projects/${p.id}/cover.svg`;
  // Private covers are drawn only from the reviewed title, category and technologies.
  if(p.source_visibility === 'private') { result.thumbnail=`/api/projects/${p.id}/cover.svg`; result.og_image=null; }
  // Imported case studies keep the language their evidence was written in; manual projects are French.
  result.lang = ['public','private'].includes(p.source_visibility) ? detectLanguage(`${p.description||''} ${p.long_description||''}`) : 'fr';
  return result;
}
