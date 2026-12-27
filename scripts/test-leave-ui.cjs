// Run from the repository root after building the frontend. The test creates
// its own PostgreSQL 16 cluster and uses the normal loopback backend port.

const { mkdtempSync, rmSync }=require('node:fs'), { tmpdir }=require('node:os'), { join }=require('node:path');
const { spawnSync, spawn }=require('node:child_process'), net=require('node:net'), assert=require('node:assert/strict');
const { randomBytes,randomUUID }=require('node:crypto');
const tmp=mkdtempSync(join(tmpdir(),'hrms-t09-')), data=join(tmp,'db');
const a='d3000000-0000-4000-8000-000000000001';
const password=process.env.T09_BROWSER_PASSWORD || randomBytes(24).toString('hex');
let step,started=false,frontend;
const apps=[];
function run(exe,args,options={}){
 const result=spawnSync(exe,args,{encoding:'utf8',...options});
 if(result.status!==0){console.log('command failed:',args[0],result.status);throw Error('command failed');}
 return result.stdout;
}
const pg=(bin,args,opts)=>run(process.env.PG16_BIN ? join(process.env.PG16_BIN,bin) : bin,args,opts);
async function port(){
 const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));
 const n=s.address().port;await new Promise(r=>s.close(r));return n;
}
async function main(){
 const dbPort=await port(), uiPort=await port();
 Object.assign(process.env,{NODE_ENV:'development',AUTH_COMPANY_ID:a,POSTGRES_DB:'postgres',POSTGRES_USER:'qa',
 POSTGRES_PASSWORD:randomUUID(),POSTGRES_PORT:String(dbPort),JWT_SECRET:randomBytes(32).toString('hex'),DEMO_PASSWORD:password,NEXT_TELEMETRY_DISABLED:'1'});
 step='temporary PostgreSQL';
 pg('initdb',['-D',data,'-U','qa','--auth=scram-sha-256','--pwfile=/dev/stdin','--no-locale','-E','UTF8'],{input:process.env.POSTGRES_PASSWORD+'\n'});
 pg('pg_ctl',['-D',data,'-l',join(tmp,'postgres.log'),'-o','-h 127.0.0.1 -k "" -p '+dbPort,'-w','start']);started=true;
 const version=pg('psql',['-h','127.0.0.1','-p',String(dbPort),'-U','qa','-d','postgres','-Atc','SHOW server_version'],{env:{...process.env,PGPASSWORD:process.env.POSTGRES_PASSWORD}}).trim();
 assert.match(version,/^16\./);
 console.log(version);
 step='deploy/status/drift';
 run('npm',['run','db:deploy','-w','backend']);
 const status=run('npm',['run','db:status','-w','backend']);
 assert.match(status,/up to date/i);
 run('../node_modules/.bin/prisma',['migrate','diff','--from-config-datasource','--to-schema','prisma/schema.prisma','--exit-code'],{cwd:'backend'});
 console.log('PASS migration deployment; current schema; no drift');
 step='seed and rerun';
 console.log(run('npm',['run','demo:seed','-w','backend']).trim());
 const {createApp}=require('../backend/dist/app');
 async function api(companyId,listenPort){
   process.env.AUTH_COMPANY_ID=companyId;
   const app=await createApp();apps.push(app);await app.listen(listenPort,'127.0.0.1');return app;
 }
 const app=await api(a,3001);
 const base=(await app.getUrl())+'/api/v1';
 async function login(login,slug='northstar',url=base,pass=password,status=200){
   step='login '+slug+' '+login;
   const response=await fetch(url+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:login+'@'+slug+'.example.invalid',password:pass})});
   assert.equal(response.status,status);return (await response.json()).accessToken;
 }
 const admin=await login('admin'),hr=await login('hr'), manager=await login('manager'), employee=await login('employee');
 async function get(url,token,status){
   const response=await fetch(url,{headers:{Authorization:'Bearer '+token}});assert.equal(response.status,status);return response.json();
 }
 step='Next startup';
 frontend=spawn(process.execPath,['../node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(uiPort)],{cwd:'frontend',stdio:'ignore',env:{...process.env,NODE_ENV:'production'}});
 const url='http://127.0.0.1:'+uiPort;
 for(let i=0;i<30;i++){try{await fetch(url+'/login');break;}catch{await new Promise(r=>setTimeout(r,250));}}

 const profile=(await get(base+'/employees/me',employee,200)).data;
 async function setup(path, body){
   const response=await fetch(base+'/leave/'+path, {method:'POST',headers:{Authorization:'Bearer '+hr,
     'Content-Type':'application/json'},body:JSON.stringify(body)});
   assert.equal(response.status,201);
   return (await response.json()).data;
 }
 const type=await setup('types',{name:'Synthetic annual leave',paid:true,active:true});
 await setup('types/'+type.id+'/policies',{effectiveFrom:'2025-01-01',approval:'MANAGER_THEN_HR',allowCarryForward:false,allowHalfDay:true});
 await setup('balances/'+profile.id+'/ledger',{typeId:type.id,kind:'OPENING',days:8,reason:'Synthetic opening balance'});
 if(process.env.T09_BROWSER_PASSWORD){
   console.log('BROWSER READY '+url);
   await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});
   return;
 }
 async function page(route,token,status,...texts){
   step='SSR '+route;
   const response=await fetch(url+route,{headers:token?{Cookie:'hrms_session='+token}:{},redirect:'manual'});
   const html=(await response.text()).replace(/<!--.*?-->/g, '');
   if(status===404 && response.status===200) assert.ok(html.includes('Leave record unavailable'));
   else assert.equal(response.status,status);for(const fragment of texts)assert.ok(html.includes(fragment),fragment);
   return html;
 }
 const refs=require('../frontend/.next/server/server-reference-manifest.json').node;
 const {encodeReply}=require('next/dist/compiled/react-server-dom-webpack/client.node');
 async function action(exportName, route, token, args, fields){
   step='server action '+exportName;
   const key=Object.keys(refs).find(key=>refs[key].exportedName===exportName);
   assert.ok(key);
   const form=new FormData();for(const [k,v] of Object.entries(fields))form.set(k,v);
   return fetch(url+route,{method:'POST',headers:{'Next-Action':key,Origin:url,Accept:'text/x-component',Cookie:'hrms_session='+token},body:await encodeReply([...args,{message:''},form])});
 }

 const {calendarDays}=require('../frontend/app/leave/rules.ts');
 assert.equal(calendarDays('2026-03-07','2026-03-09'),3);
 assert.equal(calendarDays('2026-02-30','2026-03-01'),null);
 await page('/leave/apply',employee,200,'Synthetic annual leave');
 await page('/leave/balances',employee,200,'8 days remaining','opening');
 await page('/leave/settings',employee,404);
 await page('/leave/settings',manager,404);
 await page('/leave/settings?type='+type.id,admin,200,'Manager → HR / Company Admin','Add policy version');
 const date=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
 const preview = new URLSearchParams({ typeId: type.id, startDate: date(2), endDate: date(2), portion: 'AM' });
 await page('/leave/apply?'+preview,employee,200,'0.5 leave days','Submit request');
 await page('/leave/calendar',employee,200,'My leave calendar');
 await page('/leave/calendar',manager,200,'Team leave calendar');
 const fields={typeId:type.id,startDate:date(2),endDate:date(3),reason:'Synthetic UI request'};
 const apply=()=>action('apply','/leave/apply',employee,[],fields);
 const firstSubmission=await apply();
 const confirmation=firstSubmission.headers.get('x-action-redirect');
 assert.match(confirmation ?? '',/^\/leave\/applications\/[\da-f-]+\?submitted=1;/);
 assert.match(await (await apply()).text(),/overlapping leave/);
 const requests=await get(base+'/leave/applications',employee,200);
 assert.equal(requests.data.length,1);
 const route='/leave/applications/'+requests.data[0].id;
 assert.equal(confirmation.split(';')[0],route+'?submitted=1');
 await page(route+'?submitted=1',employee,200,'Leave request submitted.','Awaiting Manager');
 await page(route,manager,200,'Riley Demo','Awaiting Manager','8 days remaining now','Decision reason');
 const personal=await page(route,employee,200,'Cancel leave');
 assert.ok(!personal.includes('Decision reason'));
 assert.match(await (await action('review',route,manager,[requests.data[0].id],{decision:'APPROVE',reason:'Synthetic first review'})).text(),/Decision recorded/);
 assert.ok(!(await page('/leave?queue=1',manager,200,'Nothing is awaiting your review')).includes('Riley Demo'));
 await page('/leave?queue=1',hr,200,'Awaiting HR');
 assert.match(await (await action('review',route,hr,[requests.data[0].id],{decision:'APPROVE',reason:'Synthetic final review'})).text(),/Decision recorded/);
 await page('/leave/balances',employee,200,'6 days remaining','consumption');
 assert.match(await (await action('cancel',route,employee,[requests.data[0].id],{reason:'Unauthorized cancellation'})).text(),/not available|unavailable/);
 assert.match(await (await action('cancel',route,admin,[requests.data[0].id],{reason:'Synthetic restoration'})).text(),/Leave cancelled/);
 await page('/leave/balances',employee,200,'8 days remaining','restoration');
 await page(route,employee,200,'Cancelled','Synthetic restoration');
 assert.match((await apply()).headers.get('x-action-redirect') ?? '',/^\/leave\/applications\/[\da-f-]+\?submitted=1;/);
 const pending=(await get(base+'/leave/applications?status=PENDING_MANAGER',employee,200)).data[0];
 assert.match(await (await action('cancel','/leave/applications/'+pending.id,employee,[pending.id],{reason:'Synthetic withdrawal'})).text(),/Leave cancelled/);
 await page('/leave/applications/'+pending.id,employee,200,'Synthetic withdrawal');
 console.log('PASS leave UI: duration, scoped SSR, overlap, staged review, paid restoration, pending cancellation');
}
main().catch(error=>{
 console.error('FAIL',step,error.message); process.exitCode=1;
}).finally(async()=>{
 if(frontend) frontend.kill('SIGTERM');
 await Promise.allSettled(apps.map(app=>app.close()));
 if(started) pg('pg_ctl',['-D',data,'-m','fast','-w','stop']);
 rmSync(tmp,{recursive:true,force:true});
});
