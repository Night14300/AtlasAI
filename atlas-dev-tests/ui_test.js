const {chromium,devices}=require("playwright");
(async()=>{
 const b=await chromium.launch({args:["--host-resolver-rules=MAP phone.test 127.0.0.1","--unsafely-treat-insecure-origin-as-secure=http://phone.test:3111"]});
 const errs=[];
 const cc=await (await b.newContext({viewport:{width:1280,height:800}})).newPage();
 cc.on("pageerror",e=>errs.push("cc: "+e.message));
 const pctx=await b.newContext({...devices["Pixel 7"],permissions:[]});
 const ph=await pctx.newPage();
 ph.on("pageerror",e=>errs.push("phone: "+e.message));
 ph.on("console",m=>{ if(m.type()==="error" && !/ERR_TUNNEL|fonts/.test(m.text())) errs.push("phone console: "+m.text()); });
 await cc.goto("http://localhost:3111/"); await ph.goto("http://phone.test:3111/m/");
 await ph.waitForTimeout(1200);
 console.log("phone shows pair sheet:", await ph.isVisible("#pair"));
 // pair
 await cc.click("#phoneBtn"); await cc.click("#pairBtn");
 await cc.waitForFunction(()=>/^\d{6}$/.test(document.getElementById("code").textContent));
 const code=await cc.textContent("#code"); console.log("code",code);
 await ph.fill("#code",code); await ph.click("#pairBtn");
 await ph.waitForFunction(()=>document.getElementById("pair").hidden,null,{timeout:5000});
 await ph.waitForTimeout(800);
 console.log("phone conn:",await ph.textContent("#connText"),"| state:",await ph.textContent("#name"));
 // phone sends, cc sees it live
 await ph.fill("#msg","from phone"); await ph.waitForTimeout(150);
 console.log("phone typing ->",await ph.textContent("#name"));
 await ph.click("#send");
 await cc.waitForTimeout(250);
 console.log("cc during phone send ->",await cc.textContent("#name"));
 await cc.waitForTimeout(900);
 console.log("cc log:",JSON.stringify(await cc.textContent("#log")));
 console.log("phone log:",JSON.stringify(await ph.textContent("#log")),"->",await ph.textContent("#name"));
 // ping flow
 await cc.click("#testPing");
 await ph.waitForSelector(".ping");
 console.log("phone ping:",await ph.textContent(".ping .q"), "| state:",await ph.textContent("#name"));
 await ph.screenshot({path:"phone_ping.png"});
 await ph.click(".ping .btn >> text=Confirm");
 await cc.waitForTimeout(500);
 console.log("cc pings left:",await cc.locator("#pings .ping").count(),"| cc log tail:",JSON.stringify((await cc.textContent("#log")).slice(-70)));
 console.log("phone log tail:",JSON.stringify((await ph.textContent("#log")).slice(-70)));
 // reload phone: history kept, still paired
 await ph.reload(); await ph.waitForTimeout(1200);
 console.log("after reload paired:",!(await ph.isVisible("#pair")),"history:",JSON.stringify((await ph.textContent("#log")).slice(0,40)));

 // service worker + notification handling (on localhost, which counts as a secure context)
 const sctx=await b.newContext({permissions:["notifications"]});
 const sp=await sctx.newPage(); sp.on("pageerror",e=>errs.push("sw page: "+e.message));
 await sp.goto("http://localhost:3111/m/");
 await sp.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 console.log("sw registered:",await sp.evaluate(()=>navigator.serviceWorker.getRegistration("/m/").then(r=>r.scope)));
 console.log("manifest:",await sp.evaluate(()=>fetch("/m/manifest.webmanifest").then(r=>r.json()).then(j=>j.name+" "+j.icons.length+" icons")));
 const sw=sctx.serviceWorkers()[0];
 await sw.evaluate(()=>self.dispatchEvent(new PushEvent("push",{data:JSON.stringify({title:"Atlas",body:"Table at 7:30?",pingId:"abc",actions:["Confirm","Decline"],url:"/m/"})})));
 await sp.waitForTimeout(500);
 console.log("notification shown:",await sp.evaluate(()=>navigator.serviceWorker.ready.then(r=>r.getNotifications()).then(l=>l.map(n=>n.title+"|"+n.body+"|"+(n.actions||[]).map(a=>a.action).join("/")))));
 await sctx.close();
 await ph.screenshot({path:"phone_main.png"});
 // settings
 await ph.click("#gear"); await ph.waitForTimeout(200); await ph.screenshot({path:"phone_settings.png"}); await ph.click("#closeSettings");
 // revoke from cc → phone back to pair
 await cc.waitForTimeout(600);
 console.log("devices listed:",await cc.locator("#devices .dev").count());
 await cc.click("#devices .dev button");
 await ph.waitForFunction(()=>!document.getElementById("pair").hidden,null,{timeout:8000});
 console.log("phone back to pairing after revoke: true");
 
 await cc.screenshot({path:"cc_after.png"});
 console.log("errors:",errs);
 await b.close();
})().catch(e=>{console.error("FAIL",e);process.exit(1)});
