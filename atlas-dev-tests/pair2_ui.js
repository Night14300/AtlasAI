const {chromium}=require('playwright');const http=require('http');const {execSync}=require('child_process');
function req(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{const c=[];x.on("data",d=>c.push(d));x.on("end",()=>res(Buffer.concat(c).toString()))});if(b)r.write(JSON.stringify(b));r.end()})}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:400,height:800},extraHTTPHeaders:{"x-forwarded-for":"100.64.0.9"}});const p=await ctx.newPage();
p.on('pageerror',e=>console.log('err',e.message));
const vis=async l=>console.log(l,'pair=',await p.evaluate(()=>!document.getElementById('pair').hidden),'hint=',await p.evaluate(()=>document.getElementById('connHint').hidden?'-':document.getElementById('connHintText').textContent));
await p.goto('http://localhost:3121/m/');await sleep(2000);
const code=JSON.parse(await req('POST','/api/pair/new')).code;await p.fill('#code',code);await p.click('#pairBtn');await sleep(2000);await vis('paired');
await p.reload();await sleep(2000);await vis('reloaded');
await p.evaluate(()=>{document.getElementById('gear').click()});await p.evaluate(()=>document.getElementById('signOut').click());await sleep(3000);await vis('after reset');
console.log('whoami',await p.evaluate(()=>fetch('/api/whoami').then(r=>r.text())));
// pair again then stop server for hint
const c2=JSON.parse(await req('POST','/api/pair/new')).code;await p.fill('#code',c2);await p.click('#pairBtn');await sleep(2000);
execSync('pkill -f "[n]ode server.js" || true');await sleep(9000);await vis('server down');
await b.close()})()
