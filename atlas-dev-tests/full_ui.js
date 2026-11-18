const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function rq(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{const c=[];x.on("data",d=>c.push(d));x.on("end",()=>res(Buffer.concat(c).toString()))});if(b)r.write(JSON.stringify(b));r.end()})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1300,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
await pg.goto("http://127.0.0.1:3121/");await sleep(2500);
const info=async l=>{const st=await pg.evaluate(()=>[...document.querySelectorAll(".mv, [id^=mv]")].map(e=>e.textContent).join(" / "));console.log(l,"|",(await pg.textContent("#name")).trim(),"|",st)};
await info("normal idle");await pg.screenshot({path:"full_before.png"});
await rq("POST","/api/fullaccess",{on:true});await sleep(3500);await info("full idle");await pg.screenshot({path:"full_idle.png"});
await pg.evaluate(()=>AtlasHolo.stopAuto());
for(const e of ["happy","sad","angry"]){await pg.evaluate(x=>AtlasHolo.setState(x),e);await sleep(2800);await info("full "+e);if(e==="happy")await pg.screenshot({path:"full_happy.png"});}
await rq("POST","/api/fullaccess",{on:false});await sleep(3000);await info("back to normal");
console.log("errors:",errs);await b.close()})()
