// Run from the repository root after building the frontend. The test creates
// its own PostgreSQL 16 cluster and uses the normal loopback backend port.

const { mkdtempSync, rmSync }=require('node:fs'), { tmpdir }=require('node:os'), { join }=require('node:path');
const { spawnSync, spawn }=require('node:child_process'), net=require('node:net'), assert=require('node:assert/strict');
const { randomBytes,randomUUID }=require('node:crypto');
const tmp=mkdtempSync(join(tmpdir(),'hrms-t05f-')), data=join(tmp,'db');
const a='d3000000-0000-4000-8000-000000000001', b='d3000000-0000-4000-8000-000000000002';
const password=randomBytes(24).toString('hex'), second=randomBytes(24).toString('hex');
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
 console.log('PASS migration deployment and status; no schema drift');
 step='seed and rerun';
 console.log(run('npm',['run','demo:seed','-w','backend']).trim());
 const {createApp}=require('../backend/dist/app'),{PrismaService}=require('../backend/dist/prisma.service');
 async function api(companyId,listenPort){
   process.env.AUTH_COMPANY_ID=companyId;
   const app=await createApp();apps.push(app);await app.listen(listenPort,'127.0.0.1');return app;
 }
 const app=await api(a,3001), db=app.get(PrismaService);
 const counts=async()=>Promise.all([db.company.count(),db.branch.count(),db.department.count(),db.designation.count(),db.employee.count(),db.user.count(),db.employeeAssignmentHistory.count()]);
 assert.deepEqual(await counts(),[2,4,4,4,10,8,10]);
 const saved=await db.company.update({where:{id:a},data:{name:'Northstar Demo Updated'}});
 run(process.execPath,['backend/dist/demo-seed.js'],{env:{...process.env,DEMO_PASSWORD:second}});
 assert.deepEqual(await counts(),[2,4,4,4,10,8,10]);
 assert.equal((await db.company.findUnique({where:{id:a}})).name,saved.name);
 console.log('PASS seed rerun preserves counts and edits');
 const other=await api(b,0);
 const base=(await app.getUrl())+'/api/v1', otherBase=(await other.getUrl())+'/api/v1';
 async function login(login,slug='northstar',url=base,pass=password,status=200){
   step='login '+slug+' '+login;
   const response=await fetch(url+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:login+'@'+slug+'.example.invalid',password:pass})});
   assert.equal(response.status,status);return (await response.json()).accessToken;
 }
 const admin=await login('admin'),hr=await login('hr'), manager=await login('manager'), employee=await login('employee');
 await login('admin','northstar',base,second,401);
 await login('admin','harbor',base,password,401);
 const outsider=await login('admin','harbor',otherBase);
 async function get(url,token,status){
   const response=await fetch(url,{headers:{Authorization:'Bearer '+token}});assert.equal(response.status,status);return response.json();
 }
 step='real API role scope';
 assert.equal((await get(base+'/employees',manager,200)).data.length,2);
 assert.equal((await get(base+'/employees/me',employee,200)).data.name,'Riley Demo');
 await get(base+'/employees',employee,403);
 await get(base+'/organization/company',hr,403);
 await get(base+'/employees',outsider,401);
 console.log('PASS passwords unchanged; real API role and company boundaries');
 step='Next startup';
 frontend=spawn(process.execPath,['../node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(uiPort)],{cwd:'frontend',stdio:'ignore',env:{...process.env,NODE_ENV:'production'}});
 const url='http://127.0.0.1:'+uiPort;
 for(let i=0;i<30;i++){try{await fetch(url+'/login');break;}catch{await new Promise(r=>setTimeout(r,250));}}
 async function page(route,token,status,...texts){
   step='SSR '+route;
   const response=await fetch(url+route,{headers:token?{Cookie:'hrms_session='+token}:{},redirect:'manual'});
   const html=await response.text();
   if(status===404 && response.status===200) assert.ok(html.includes('Record unavailable'));
   else assert.equal(response.status,status);for(const fragment of texts)assert.ok(html.includes(fragment),fragment);
   return html;
 }
 const list=await page('/directory?search=Riley&status=active',admin,200,'Riley Demo','Create employee','Designation');
 assert.ok(!list.includes('Morgan Demo'));
 const id=(await get(base+'/employees?search=Riley',admin,200)).data[0].id;
 await page('/directory/employees/'+id,admin,200,'Riley Demo','Edit employee');
 await page('/directory/employees/'+id+'?edit=1',admin,200,'Manager','Save changes');
 await page('/directory/employees/new',hr,200,'Create employee','Joining date');
 await page('/directory/organization/company',admin,200,'Northstar Demo Updated','Company name');
 for(const section of ['branches','departments','designations'])
   await page('/directory/organization/'+section,hr,200,'Create record');
 const reports=await page('/directory',manager,200,'Direct reports','Riley Demo','Morgan Demo');
 assert.ok(!reports.includes('Create employee'));
 await page('/directory/employees/me',employee,200,'Riley Demo','My profile');
 await page('/directory/employees/new',employee,404);
 await page('/directory/organization/company',hr,404);
 await page('/directory',undefined,307);
 
 console.log('PASS Next server-rendered directory, search, profile, forms, organization pages and protected routes');
 const refs=require('../frontend/.next/server/server-reference-manifest.json').node;
 const {encodeReply}=require('next/dist/compiled/react-server-dom-webpack/client.node');
 async function action(exportName, route, token, args, fields){
   step='server action '+exportName;
   const key=Object.keys(refs).find(key=>refs[key].exportedName===exportName);
   assert.ok(key);
   const form=new FormData();for(const [k,v] of Object.entries(fields))form.set(k,v);
   return fetch(url+route,{method:'POST',headers:{'Next-Action':key,Origin:url,Accept:'text/x-component',Cookie:'hrms_session='+token},body:await encodeReply([...args,{message:''},form])});
 }
 const orgRoute='/directory/organization/branches';
 const branchData={name:'Integration Branch',active:'true'};
 assert.equal((await action('saveOrganization',orgRoute,hr,['branches',null],branchData)).status,200);
 const branches=(await get(base+'/organization/branches',admin,200)).data;
 const branch=branches.find(row=>row.name===branchData.name);assert.ok(branch);
 assert.equal((await action('saveOrganization',orgRoute,employee,['branches',null],{name:'Denied Branch',active:'true'})).status,200);
 assert.ok(!(await get(base+'/organization/branches',admin,200)).data.some(row=>row.name==='Denied Branch'));
 const fields={employeeNumber:'T05F-CHECK',firstName:'Temp',lastName:'Synthetic',workEmail:'temp@example.invalid',employmentType:'Full time',joiningDate:'2025-01-06',branchId:branch.id,active:'true'};
 assert.equal((await action('saveEmployee','/directory/employees/new',hr,[null],fields)).status,200);
 const testEmployee=(await get(base+'/employees?search=T05F-CHECK',admin,200)).data[0];
 assert.ok(testEmployee);
 assert.equal((await action('saveEmployee','/directory/employees/'+testEmployee.id+'?edit=1',hr,[testEmployee.id],{...fields,active:'false'})).status,200);
 assert.equal((await get(base+'/employees/'+testEmployee.id,admin,200)).data.active,false);
 assert.equal(await db.employeeAssignmentHistory.count({where:{companyId:a,employeeId:testEmployee.id}}),2);
 assert.equal((await action('saveOrganization',orgRoute,hr,['branches',branch.id],{...branchData,active:'false'})).status,200);
 assert.equal((await get(base+'/organization/branches/'+branch.id,admin,200)).data.active,false);
 console.log('PASS Next server-action create/edit/deactivate; unauthorized mutation denied; history kept');
 step='Next logout revokes backend session';
 const logoutKey=Object.keys(refs).find(key=>refs[key].exportedName==='logout');
 assert.ok(logoutKey);
 const logout=await fetch(url+'/dashboard',{method:'POST',redirect:'manual',headers:{
   'Next-Action':logoutKey,Origin:url,Accept:'text/x-component',Cookie:'hrms_session='+employee,
 },body:await encodeReply([])});
 assert.match(logout.headers.get('x-action-redirect') ?? logout.headers.get('location') ?? '', /^\/login/);
 assert.match(logout.headers.get('set-cookie') ?? '', /hrms_session=;/);
 await get(base+'/auth/me',employee,401);
 console.log('PASS Next sign-out clears cookie and invalidates the server session');
}
main().catch(e=>{console.error('FAIL',step,e.code??e.name,typeof e.actual==='number'?e.actual:'');process.exitCode=1}).finally(async()=>{
 if(frontend) frontend.kill('SIGTERM');
 await Promise.allSettled(apps.map(app=>app.close()));
 if(started)pg('pg_ctl',['-D',data,'-m','fast','-w','stop']);
 rmSync(tmp,{recursive:true,force:true});
});
