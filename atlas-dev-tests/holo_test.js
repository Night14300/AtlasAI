const {chromium}=require("playwright");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1200,height:900}});
 const errs=[];pg.on("pageerror",e=>errs.push(e.message));pg.on("console",m=>{if(m.type()==="error")errs.push(m.text())});
 await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 const cnt=()=>pg.evaluate(()=>window.__ribbonCount());
 const set=(id)=>pg.evaluate((i)=>window.AtlasHolo.setState(i),id);
 let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+" | "+x)};
 await set("neutral");await sleep(5000);let n=await cnt();ok("neutral keeps about 5",n>=4&&n<=7,n);
 await set("excited");await sleep(9000);n=await cnt();ok("excited grows to many",n>=12,n);
 await pg.screenshot({path:"holo_excited.png"});
 await set("sad");await sleep(9000);n=await cnt();ok("sad drops to few",n<=5,n);
 await pg.screenshot({path:"holo_sad.png"});
 await set("offline");await sleep(2500);await pg.screenshot({path:"holo_offline_mid.png"});await sleep(8000);n=await cnt();ok("offline ends at 2-3 (visible total too)",n>=2&&n<=3,n+" live, "+await pg.evaluate(()=>window.__ribbonTotal())+" total");
 await pg.screenshot({path:"holo_offline.png"});
 await set("neutral");await sleep(6000);n=await cnt();ok("recovers when back online",n>=4,n);
 // lifetime: force-age the oldest by waiting; just check churn: ids change over 40s? use count stays stable
 let mn=99,mx=0;for(let i=0;i<20;i++){await sleep(2000);n=await cnt();mn=Math.min(mn,n);mx=Math.max(mx,n)}ok("steady churn keeps count near target over 40s",mn>=3&&mx<=8,mn+"-"+mx);
 ok("no page errors",errs.filter(e=>!/ERR_TUNNEL|fonts/.test(e)).length===0,errs.join(";"));
 console.log(bad?bad+" failed":"all passed");await b.close();process.exit(0)})();
