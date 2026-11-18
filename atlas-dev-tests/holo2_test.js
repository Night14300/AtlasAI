const {chromium}=require("playwright");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1200,height:900}});
 const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+" | "+x)};
 const cnt=()=>pg.evaluate(()=>window.__ribbonCount()),set=(id)=>pg.evaluate((i)=>window.AtlasHolo.setState(i),id);
 await set("neutral");await sleep(4000);const nn=await cnt();
 for(const id of["listening","thinking","searching","speaking","scanning","analyzing","alert"]){await set(id);await sleep(5000);const n=await cnt();ok(id+" has neutral's output",Math.abs(n-nn)<=1&&n<=6,n+" vs neutral "+nn)}
 await set("neutral");await sleep(4000);
 const ages=await pg.evaluate(()=>window.__ribbonAges(0));ok("lifetimes are about a minute",ages.every(a=>a[1]>=52&&a[1]<=68),JSON.stringify(ages));
 // jump all ribbons close to the end of life and capture the break-up
 await pg.evaluate(()=>{window.__ribbonAges(0).forEach(()=>{});});
 const life=ages[0][1];await pg.evaluate((d)=>window.__ribbonAges(d),life-5-ages[0][0]+0);
 await pg.evaluate(()=>window.__ribbonAges(0));
 for(let i=0;i<4;i++){await sleep(1100);await pg.screenshot({path:"holo_dis"+i+".png",clip:{x:62,y:70,width:628,height:630}})}
 await sleep(6000);console.log("after:",JSON.stringify(await pg.evaluate(()=>window.__ribbonAges(0))),"live",await cnt());
 ok("no page errors",errs.length===0,errs.join(";"));
 console.log(bad?bad+" failed":"all passed");await b.close();process.exit(0)})();
