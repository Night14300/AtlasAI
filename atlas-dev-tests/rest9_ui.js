const {chromium}=require("playwright");const http=require("http"),fs=require("fs");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function rq(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{const c=[];x.on("data",d=>c.push(d));x.on("end",()=>res(Buffer.concat(c).toString()))});if(b)r.write(JSON.stringify(b));r.end()})}
let fails=0;const ok=(n,c)=>{console.log((c?"PASS ":"FAIL ")+n);if(!c)fails++};
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1300,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await pg.goto("http://127.0.0.1:3121/");await sleep(2500);
 const name=async()=>(await pg.textContent("#name")).trim();
 const snap=async()=>JSON.parse(await rq("GET","/api/state"));
 // warm the model with a normal message
 await rq("POST","/api/send",{text:"hi"});await sleep(6500);
 ok("model loaded after chat",(await snap()).loaded.length===1);
 // 1. typed command
 await rq("POST","/api/send",{text:"Activate rest mode"});await sleep(4500);
 let s=await snap();ok("typed command: resting, nothing loaded",s.resting===true&&s.loaded.length===0);
 ok("core shows Rest",(await name())==="Rest");
 const hist=JSON.parse(await rq("GET","/api/history")).messages;ok("goodbye message added without a model call",/Going to rest/.test(hist[hist.length-1].text));
 // wake on message, sample states
 await rq("POST","/api/send",{text:"hello again"});
 const seen=new Set();for(let i=0;i<18;i++){seen.add(await name());await sleep(250);}
 console.log("states seen after waking:",[...seen].join(", "));
 ok("woke: not resting",(await snap()).resting===false);
 ok("starting state shown while loading",seen.has("Starting"));
 ok("model loaded again",(await snap()).loaded.length===1);
 // 2. tool path (model decides)
 await rq("POST","/api/send",{text:"please rest now"});await sleep(6500);for(let i=0;i<20&&(await snap()).loaded.length;i++)await sleep(500);
 s=await snap();ok("tool path: resting, nothing loaded",s.resting===true&&s.loaded.length===0);
 ok("core shows Rest (tool)",(await name())==="Rest");
 await rq("POST","/api/send",{text:"wake up"});await sleep(2800);
 ok("woke again",(await snap()).resting===false);
 // 2b. the model types the call as text instead of calling it, with a happy tag
 // going to rest writes the pending journal entry first, so wait for the unload instead of a fixed time
 await rq("POST","/api/send",{text:"time to nap"});await sleep(6500);for(let i=0;i<20&&(await snap()).loaded.length;i++)await sleep(500);
 s=await snap();ok("typed 'call rest_mode' text: still rests, nothing loaded",s.resting===true&&s.loaded.length===0);
 ok("core shows Rest, not stuck on happy",(await name())==="Rest");
 const h2=JSON.parse(await rq("GET","/api/history")).messages;ok("stray text removed from the reply",!/rest_mode/.test(h2[h2.length-1].text)&&/Sleeping now/.test(h2[h2.length-1].text));
 await rq("POST","/api/send",{text:"wake up again"});await sleep(2800);
 // 2c. a polite wording
 await rq("POST","/api/send",{text:"Atlas, can you go into rest mode please?"});await sleep(4500);
 s=await snap();ok("polite wording rests",s.resting===true&&s.loaded.length===0&&(await name())==="Rest");
 await rq("POST","/api/send",{text:"what is rest mode?"});await sleep(3500);
 s=await snap();ok("a question about rest mode does not rest",s.resting===false);
 // 3. full access toggle
 ok("full access off by default",(await snap()).fullAccess===false);
 await pg.click("#notesBtn");await sleep(400);await pg.check("#fullAccess");await sleep(800);
 ok("toggle sets server flag",(await snap()).fullAccess===true);
 ok("badge shows",await pg.isVisible("#faBadge"));
 await rq("POST","/api/send",{text:"hello"});await sleep(2800);
 const log=fs.readFileSync("mock9.log","utf8").trim().split("\n").map(x=>JSON.parse(x)).filter(x=>x.chat&&x.stream);
 ok("system prompt has rest_mode instruction",log.every(x=>x.restLine));
 ok("full access paragraph only absent unless apps connected",log[log.length-1].sysFull===false);
 await pg.uncheck("#fullAccess");await sleep(600);ok("toggle off",(await snap()).fullAccess===false&&!(await pg.isVisible("#faBadge")));
 console.log("errors:",errs);console.log(fails?"FAILED":"ALL PASS");await b.close();process.exit(0)})();
