const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body){return new Promise((res,rej)=>{const d=body?JSON.stringify(body):"";const r=http.request({host:"127.0.0.1",port:3121,path,method,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},x=>{let t="";x.on("data",c=>t+=c);x.on("end",()=>{let j={};try{j=JSON.parse(t)}catch(e){}res({s:x.statusCode,json:j})})});r.on("error",rej);r.end(d)})}
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(c?"":" | "+x))};
(async()=>{
 for(let i=0;i<40;i++){const s=(await req("GET","/api/composio/status")).json;if(s&&s.refreshedAt)break;await sleep(500);}
 await req("POST","/api/morning",{action:"settings",on:false,time:"07:30"});
 const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1280,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await pg.goto("http://127.0.0.1:3121/");await sleep(1200);
 await pg.click("#morningBtn");await sleep(600);
 ok("panel shows, reads Calendar, Todoist and Gmail",await pg.isVisible("#morningPanel")&&/Calendar, Todoist, Gmail/.test(await pg.textContent("#mnStatus")),await pg.textContent("#mnStatus"));
 ok("toggle off reflects server",!(await pg.isChecked("#mnOn")),"");
 await pg.check("#mnOn");await pg.fill("#mnTime","06:45");await pg.dispatchEvent("#mnTime","change");await sleep(600);
 let m=(await req("GET","/api/morning")).json;ok("settings saved from the page",m.settings.on===true&&m.settings.time==="06:45",JSON.stringify(m.settings));
 await req("POST","/api/morning",{action:"settings",on:false,time:"06:45"});
 await pg.click("#mnNow");await sleep(3500);
 ok("summary appears in the Latest box",/Today's calendar/.test(await pg.textContent("#mnLatest"))&&/Morning standup/.test(await pg.textContent("#mnLatest")),await pg.textContent("#mnLatest"));
 await pg.click("#morningBtn");await sleep(300);
 ok("summary is in the chat with a rate bar",await pg.locator(".msg.atlas .rate").count()>=1&&/Good morning/.test(await pg.locator(".msg.atlas").last().textContent()),"");
 await pg.screenshot({path:"morning_chat.png"});
 await pg.click("#morningBtn");await sleep(400);await pg.screenshot({path:"morning_pc.png"});
 const ph=await b.newPage({viewport:{width:390,height:800}});ph.on("pageerror",e=>errs.push("phone:"+e.message));
 await ph.goto("http://127.0.0.1:3121/m/");await sleep(1500);await ph.click("#gear");await sleep(700);
 ok("phone row present",await ph.isVisible("#mnNow")&&await ph.isVisible("#mnOn"),"");
 await ph.click("#mnOn");await sleep(600);
 m=(await req("GET","/api/morning")).json;ok("phone toggle works",m.settings.on===true,JSON.stringify(m.settings));
 ok("phone button label",/On/.test(await ph.textContent("#mnOn")),await ph.textContent("#mnOn"));
 await ph.screenshot({path:"morning_m.png"});
 ok("no page errors",!errs.length,errs.join("|"));
 console.log(bad?bad+" failed":"all passed");await b.close();process.exit(0)})().catch(e=>{console.log("ERROR",e);process.exit(1)});
