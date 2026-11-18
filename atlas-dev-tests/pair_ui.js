const {chromium}=require('playwright');const http=require('http');
function req(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{const c=[];x.on("data",d=>c.push(d));x.on("end",()=>res(Buffer.concat(c).toString()))});if(b)r.write(JSON.stringify(b));r.end()})}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:400,height:800},extraHTTPHeaders:{"x-forwarded-for":"100.64.0.9"}});const p=await ctx.newPage();
p.on('console',m=>console.log('console:',m.text()));p.on('pageerror',e=>console.log('err',e.message));
const state=async(l)=>console.log(l,'pairVisible=',await p.evaluate(()=>!document.getElementById('pair').hidden),'whoami=',await p.evaluate(()=>fetch('/api/whoami',{credentials:'same-origin'}).then(r=>r.text())));
await p.goto('http://localhost:3121/m/');await sleep(2500);await state('first');
const code=JSON.parse(await req('POST','/api/pair/new')).code;
await p.fill('#code',code);await p.click('#pairBtn');await sleep(2000);await state('paired');
await p.reload();await sleep(2500);await state('reload');
const devs=JSON.parse(await req('GET','/api/devices'));console.log(JSON.stringify(devs));
const list=devs.devices||devs;for(const d of list) await req('DELETE','/api/devices/'+d.id);
await p.reload();await sleep(3000);await state('after revoke+reload');
await p.goto('http://localhost:3121/m/');await sleep(3000);await state('after revoke+goto');
await b.close()})()
