const {chromium}=require("playwright");const http=require("http");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function post(p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:"POST",headers:{"Content-Type":"application/json"}},x=>{x.resume();x.on("end",res)});r.write(JSON.stringify(b));r.end()})}
(async()=>{
 await post("/api/models/build",{model:"gemma4:31b"});
 const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1200,height:900}});
 const hits=[];await pg.route("**/api/state*",r=>{hits.push(r.request().frame()&&r.request().frame().url());r.continue()});
 await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 await post("/api/send",{text:"build a hostile page"});
 await pg.waitForSelector(".pagecard iframe",{timeout:20000});await sleep(1500);
 const fr=pg.frames().find(f=>/api\/page\//.test(f.url()));
 const rr=await fr.evaluate(()=>document.body.getAttribute("data-r"));
 console.log("sandbox result:",rr);
 console.log(/fetch-blocked/.test(rr)&&/parent-blocked/.test(rr)?"PASS hostile page contained":"FAIL containment");
 console.log("state hits from iframe:",hits.filter(u=>/api\/page/.test(u||"")).length);
 await pg.screenshot({path:"pages_card.png"});
 const btns=await pg.$$eval(".pagecard button, .pagecard a",e=>e.map(x=>x.textContent.trim()));console.log("buttons:",btns.join(","));
 await b.close();process.exit(0)})().catch(e=>{console.log("ERR",e.message);process.exit(1)});
