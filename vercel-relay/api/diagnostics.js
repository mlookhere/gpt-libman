'use strict';
// Public review page, protected submission. No GitHub credentials in the extension.
const {createHash}=require('node:crypto');
const LIMIT=45000;
const label='diagnostics-report';
const {diagnosticDetails,isDiagnosticEvent,diagnosticStepLabel}=require('../diagnostics-shared.cjs');
function number(n){return typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e12;}
function sanitize(report){
 if(!report||report.schema!==1||!/^\d+\.\d+\.\d+$/.test(report.version)||!number(report.durationMs)||!number(report.dropped))throw Error('Invalid diagnostic report');
 const cleanEntries=entries=>{
  if(!Array.isArray(entries)||entries.length>100)throw Error('Invalid diagnostic events');
  return entries.map(entry=>{
   if(!Array.isArray(entry)||entry.length!==3||!number(entry[0])||typeof entry[1]!=='string'||!isDiagnosticEvent(entry[1])||!entry[2]||typeof entry[2]!=='object'||Array.isArray(entry[2]))throw Error('Invalid diagnostic event');
   return [entry[0],entry[1],diagnosticDetails(entry[2])];
  });
 };
 const network={};for(const [k,v] of Object.entries(report.network||{}))if(/^(native|manager):(nodes|library|directories|move|delete_stream|favorites|favorites-status|project-files|download|other):(GET|POST|PATCH|DELETE|PUT):\d{1,3}$/.test(k)&&number(v))network[k]=v;
 const clean={schema:1,version:report.version,durationMs:report.durationMs,dropped:report.dropped,steps:cleanEntries(report.steps),events:cleanEntries(report.events),network};
 if(JSON.stringify(clean).length>LIMIT)throw Error('Report too large');return clean;
}
function config(){const repo='mlookhere/gpt-libman', token=process.env.GSM_GITHUB_ISSUES_TOKEN, site=process.env.GSM_TURNSTILE_SITE_KEY, secret=process.env.GSM_TURNSTILE_SECRET_KEY, hostname=process.env.GSM_REPORT_HOSTNAME;return token&&site&&secret&&hostname?{repo,token,site,secret,hostname}:null;}
function json(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));}
function review(res,cfg){
 res.statusCode=cfg?200:503;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
 if(!cfg){res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>GPT Space Manager</title><p>Automatic reporting is not configured yet. Return to the extension and download your recording. You can <a href="https://github.com/mlookhere/gpt-libman/issues/new">report the problem manually</a>.</p></html>');return;}
 const site=JSON.stringify(cfg.site).replace(/</g,'\\u003c');const repo=JSON.stringify(cfg.repo).replace(/</g,'\\u003c');
 res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>GPT Space Manager | Report issue</title><style>body{font:15px system-ui;background:#151515;color:#eee;max-width:760px;margin:48px auto;padding:0 20px}h1{font-size:23px}textarea,pre{box-sizing:border-box;width:100%;background:#202020;color:#eee;border:1px solid #555;border-radius:8px;padding:12px}pre{max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-word}button{padding:11px 17px;border-radius:8px;border:0;font-weight:600}button:disabled{opacity:.5}a{color:#b6d5ff}</style><h1>Report an issue</h1><p>Review the redacted diagnostic evidence before submitting. The report and your notes will be posted publicly on GitHub. Do not include personal information.</p><p id="repo"></p><label for="notes">What happened? (Optional)</label><textarea id="notes" maxlength="1000" rows="4"></textarea><details><summary>Review recording</summary><pre id="preview"></pre></details><p id="status" role="status"></p><div id="challenge"></div><button id="send" disabled>Submit issue</button><script>
 const repo=${repo};document.getElementById('repo').textContent='Repository: '+repo;
 const send=document.getElementById('send'),status=document.getElementById('status');let report,challenge='',sending=false;
 try{report=JSON.parse(decodeURIComponent(location.hash.slice(1)));history.replaceState(null,'',location.pathname);document.getElementById('preview').textContent=JSON.stringify(report,null,2);}catch{status.textContent='Recording unavailable. Return to the extension and download it.';}
 window.ready=function(){turnstile.render('#challenge',{sitekey:${site},action:'gsm_report',callback:t=>{challenge=t;send.disabled=!report||sending;},'expired-callback':()=>{challenge='';send.disabled=true;},'error-callback':()=>{challenge='';send.disabled=true;status.textContent='Verification failed. Please try again.';}});};
 send.onclick=async()=>{if(!report||!challenge||sending)return;sending=true;send.disabled=true;status.textContent='Submitting…';try{const res=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report,notes:document.getElementById('notes').value,challenge})});const result=await res.json();if(!res.ok)throw Error(result.error||'Submission failed.');status.textContent='Issue submitted: ';const a=document.createElement('a');a.href=result.url;a.textContent=result.url;a.rel='noopener noreferrer';status.append(a);report=null;}catch(e){status.textContent='Submission not confirmed. '+e.message+' Your recording is still available in the extension.';turnstile.reset();}finally{sending=false;send.disabled=true;}};
 </script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ready&render=explicit" async defer></script></html>`);
}
async function handler(req,res){
 const cfg=config();if(req.method==='GET'&&req.query?.health==='1')return json(res,cfg?200:503,{ready:!!cfg,networkEvidence:true});if(req.method==='GET')return review(res,cfg);
 if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
 if(!cfg)return json(res,503,{error:'Reporting is not configured.'});
 // Origin check supplements, not replaces, single-use bot verification.
 if(req.headers.origin!==`https://${cfg.hostname}`)return json(res,403,{error:'Invalid origin'});
 let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body;if(Buffer.byteLength(JSON.stringify(body))>80000)throw Error();}catch{return json(res,400,{error:'Invalid report'});}
 let report;try{report=sanitize(body.report);}catch{return json(res,400,{error:'Invalid recording'});}
 if(typeof body.challenge!=='string'||!body.challenge||body.challenge.length>2048)return json(res,400,{error:'Verification required'});
 try{
  const verification=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:cfg.secret,response:body.challenge}),signal:AbortSignal.timeout(10000)});
  const verdict=await verification.json();if(!verdict.success||verdict.hostname!==cfg.hostname||verdict.action!=='gsm_report')return json(res,403,{error:'Verification failed'});
  const notes=typeof body.notes==='string'?body.notes.slice(0,1000).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/@/g,'＠').replace(/`/g,'ˋ').replace(/</g,'＜').replace(/>/g,'＞'):'';
  const digest=createHash('sha256').update(JSON.stringify(report)).digest('hex').slice(0,16);
  const title=`[GSM Diagnostics] v${report.version} · ${digest}`;
  const bodyText=`## User feedback\n${notes||'(No additional notes)'}\n\n## Steps to reproduce (recorded)\n${report.steps.map(([ms,type,data])=>`- ${ms} ms — ${diagnosticStepLabel([ms,type,data])}: ${JSON.stringify(data)}`).join('\n')}\n\n## Redacted diagnostics\n\n\`\`\`json\n${JSON.stringify(report)}\n\`\`\``;
  if(bodyText.length>62000)return json(res,400,{error:'Report too large'});
  const headers={Authorization:`Bearer ${cfg.token}`,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'};
  // Check for a previous identical report before retrying after an uncertain response.
  const search=await fetch(`https://api.github.com/search/issues?q=${encodeURIComponent(`repo:${cfg.repo} is:issue in:title "${digest}"`)}`,{headers,signal:AbortSignal.timeout(10000)});
  if(!search.ok)return json(res,502,{error:'Issue lookup unavailable. Try again later.'});
  const previous=(await search.json()).items?.find(i=>i.title===title);if(previous)return json(res,200,{url:previous.html_url});
  const labelUrl=`https://api.github.com/repos/${cfg.repo}/labels/${label}`;
  const labelResponse=await fetch(labelUrl,{headers,signal:AbortSignal.timeout(10000)});
  if(labelResponse.status===404){const created=await fetch(`https://api.github.com/repos/${cfg.repo}/labels`,{method:'POST',headers,body:JSON.stringify({name:label,color:'7057ff',description:'User-submitted GPT Space Manager diagnostic recordings'}),signal:AbortSignal.timeout(10000)});if(!created.ok&&created.status!==422)return json(res,502,{error:'Issue label setup failed.'});}else if(!labelResponse.ok)return json(res,502,{error:'Issue label lookup failed.'});
  const issue=await fetch(`https://api.github.com/repos/${cfg.repo}/issues`,{method:'POST',headers,body:JSON.stringify({title,body:bodyText,labels:[label,'bug']}),signal:AbortSignal.timeout(12000)});
  if(!issue.ok)return json(res,502,{error:'GitHub rejected the report. Try again later.'});const result=await issue.json();if(!result.html_url?.startsWith(`https://github.com/${cfg.repo}/issues/`))return json(res,502,{error:'Issue confirmation unavailable'});
  return json(res,201,{url:result.html_url});
 }catch{return json(res,502,{error:'Reporting service unavailable'});}
}
module.exports=handler;module.exports.sanitize=sanitize;
