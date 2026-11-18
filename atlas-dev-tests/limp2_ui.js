const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function post(p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:"POST",headers:{"Content-Type":"application/json"}},x=>{x.resume();x.on("end",res)});r.write(JSON.stringify(b||{}));r.end()})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1300,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
await pg.goto("http://127.0.0.1:3121/");await sleep(2500);
const info=async l=>console.log(l,"| name:",(await pg.textContent("#name")).trim(),"| limp:",await pg.evaluate(()=>AtlasHolo.isLimp()));
await info("idle");
await pg.screenshot({path:"limp_idle.png"});
await post("/api/send",{text:"show me your emotions"});
for(let i=0;i<6;i++){await sleep(1600);await info("demo"+i);if(i==1)await pg.screenshot({path:"limp_emo.png"});}
await pg.evaluate(()=>AtlasHolo.setState("happy"));await sleep(2500);await info("happy");await pg.screenshot({path:"limp_happy.png"});
await pg.evaluate(()=>{AtlasHolo.setLimp(false);AtlasHolo.setState("happy")});await sleep(2500);await info("happy normal");await pg.screenshot({path:"normal_happy.png"});
console.log("errors:",errs);await b.close();process.exit(0)})();
