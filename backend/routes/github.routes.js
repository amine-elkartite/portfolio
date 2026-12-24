import {Router} from 'express';
import rateLimit from 'express-rate-limit';
import {body,param} from 'express-validator';
import {verifyToken} from '../middleware/auth.js';
import {validate} from '../middleware/validation.js';
import {ok} from '../controllers/crud.controller.js';
import {GitHubSync,MODES,safeError} from '../services/github-sync.js';
import {repositoryAction,retryFailed} from '../services/github-admin.js';
import {githubSchemaReady} from '../scripts/migrate-github.js';
import {publicProject} from '../services/project-public.js';
import {renderProject} from '../services/seo.service.js';
import {projectCover} from '../services/project-cover.js';
import {pool} from '../config/database.js';
const router=Router(),sync=new GitHubSync();
router.use(verifyToken);
router.use(rateLimit({windowMs:60000,limit:180,standardHeaders:'draft-8',legacyHeaders:false}));
let schemaReady=false;
router.use(async(req,res,next)=>{
  try{schemaReady||=await githubSchemaReady();}catch{schemaReady=false;}
  if(!schemaReady)return res.status(503).json({success:false,message:'GITHUB_SCHEMA_MISSING',code:'GITHUB_SCHEMA_MISSING'});
  next();
});
// Only stable codes leave this router: never GitHub responses, repository names or tokens.
const run=fn=>async(req,res)=>{try{return ok(res,await fn(req));}catch(error){if(error.code?.startsWith('GITHUB_'))return res.status(error.status||503).json({success:false,message:safeError(error),code:safeError(error),...(error.retryAt instanceof Date?{retry_at:error.retryAt.toISOString()}:{})});if(error.status&&error.status<500)throw error;return res.status(503).json({success:false,message:'GITHUB_IMPORT_FAILED',code:'GITHUB_IMPORT_FAILED'});}};
router.get('/',run(()=>sync.status()));
router.post('/sync',body('mode').optional().isIn(MODES),validate,run(req=>sync.start({mode:req.validated.mode||'incremental'})));
router.post('/step',run(()=>sync.step()));
router.post('/retry-failed',run(()=>retryFailed()));
router.post('/:id/action',param('id').matches(/^\d{1,20}$/),body('action').isIn(['publish','unpublish','feature','exclude','retry','include']),body('acknowledge').optional().isBoolean().toBoolean(),validate,run(async req=>{await repositoryAction(req.params.id,req.validated.action,req.validated.acknowledge);return null;}));
// The exact page visitors will see, rendered from the same public allowlist, for drafts too.
router.get('/preview/:id',param('id').isInt({min:1}),validate,async(req,res)=>{
  const [[project]]=await pool.execute('SELECT * FROM projects WHERE id=? AND github_repo_id IS NOT NULL',[req.params.id]);
  if(!project)return res.status(404).json({success:false,message:'Projet introuvable.'});
  const dto=publicProject(project);
  // Drafts have no public cover URL yet: inline the same illustration so the preview is complete.
  if(dto.thumbnail?.endsWith('/cover.svg'))dto.thumbnail=`data:image/svg+xml;base64,${Buffer.from(projectCover(dto)).toString('base64')}`;
  const html=(await renderProject(dto)).replace('<meta name="robots" content="index, follow, max-image-preview:large">','<meta name="robots" content="noindex, nofollow, noarchive">').replace('<main id="main"',`<div class="preview-banner" role="status"><strong>Aperçu administrateur</strong><span>${project.status==='published'?'Cette page est publiée.':'Cette page n’est pas encore publiée : seuls les administrateurs la voient.'}</span></div><main id="main"`);
  res.set('Cache-Control','no-store').type('html').send(html);
});
export default router;
