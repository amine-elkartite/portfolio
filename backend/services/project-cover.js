import {escapeHTML as e} from './seo.service.js';
// A labeled technical illustration drawn from the project's own stack, never a fabricated screenshot.
const tiers=[
  ['Interface',['React','Next.js','Vue','Nuxt','Svelte','Angular','Flutter','React Native','Expo','HTML','CSS','SCSS','Vite','Tailwind CSS','Bootstrap','HTML/CSS']],
  ['Application',['Express','Fastify','NestJS','Laravel','Symfony','Django','Flask','FastAPI','Spring Boot','PHP','Node.js','Java','Python','Go','Rust','C#','OpenAI API','Claude API','Socket.IO']],
  ['Données',['MySQL','PostgreSQL','MongoDB','Redis','Prisma','Sequelize','TypeORM','Firebase','Supabase']]
];
const accents={'Applications Mobiles':'#59c8c4','IA & Machine Learning':'#a78bfa','Plateformes SaaS':'#829cff','E-commerce':'#f5b95b','Applications Métier':'#5eead4','Sites Web':'#38bdf8','APIs':'#7dd3fc'};
function wrap(text,max,lines) {
  const out=[''];
  for(const word of String(text).split(/\s+/)){const i=out.length-1;if((out[i]+' '+word).trim().length>max&&out[i]){if(out.length===lines){out[i]=(out[i].includes(' ')?out[i].slice(0,out[i].lastIndexOf(' ')):out[i])+'…';break;}out.push(word);}else out[i]=(out[i]+' '+word).trim();}
  return out;
}
export function projectCover(project) {
  const accent=accents[project.category]||'#38bdf8';
  let technologies=[];try{technologies=Array.isArray(project.technologies)?project.technologies:JSON.parse(project.technologies||'[]');}catch{}
  const layers=tiers.map(([name,list])=>[name,technologies.filter(t=>list.includes(t)).slice(0,2)]).filter(([,items])=>items.length);
  const diagram=(layers.length?layers:[['Projet',technologies.slice(0,2)]]).slice(0,3);
  const top=300-diagram.length*62;
  const boxes=diagram.map(([name,items],i)=>{const y=top+i*124;return `<rect x="790" y="${y}" width="330" height="88" rx="14" fill="#0b2338" stroke="${i===0?accent:'#24506e'}" stroke-width="2"/><text x="816" y="${y+34}" fill="${accent}" font-size="17" letter-spacing="2">${e(name.toUpperCase())}</text><text x="816" y="${y+64}" fill="#e6f0f8" font-size="24" font-weight="600">${e((items.join(' · ')||'—').slice(0,24))}</text>${i<diagram.length-1?`<path d="M955 ${y+88}v36" stroke="#24506e" stroke-width="2" stroke-dasharray="4 5"/><circle cx="955" cy="${y+106}" r="4" fill="${accent}"/>`:''}`;}).join('');
  const title=wrap(project.title||'Projet',22,2);
  const lock=project.source_visibility==='private'?`<g transform="translate(64 476)"><rect width="190" height="40" rx="20" fill="#0b2338" stroke="#24506e"/><path d="M24 18v-4a8 8 0 0 1 16 0v4M21 18h22v14H21z" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linejoin="round"/><text x="54" y="26" fill="#c9d8e9" font-size="16">Confidentiel</text></g>`:'';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600" role="img" aria-label="Illustration technique : ${e(project.title)}"><defs><radialGradient id="g" cx="80%" cy="30%" r="70%"><stop offset="0" stop-color="${accent}" stop-opacity=".16"/><stop offset="1" stop-color="#071725" stop-opacity="0"/></radialGradient><pattern id="d" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#16354b"/></pattern></defs><rect width="1200" height="600" fill="#071725"/><rect width="1200" height="600" fill="url(#d)"/><rect width="1200" height="600" fill="url(#g)"/><g font-family="Inter,Arial,sans-serif"><text x="64" y="96" fill="${accent}" font-size="20" letter-spacing="3">${e(String(project.category||'').toUpperCase())}</text>${title.map((line,i)=>`<text x="64" y="${200+i*72}" fill="#f8fafc" font-size="62" font-weight="700" letter-spacing="-1.5">${e(line)}</text>`).join('')}${lock}<text x="64" y="${lock?566:540}" fill="#7f9cb5" font-size="17">Illustration technique · aucune capture disponible</text>${boxes}</g></svg>`;
}
