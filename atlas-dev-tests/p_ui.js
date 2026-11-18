const {chromium}=require("playwright");const sleep=ms=>new Promise(r=>setTimeout(r,ms));const http=require("http");
function post(b){return new Promise(r=>{const d=JSON.stringify(b);const q=http.request({host:"127.0.0.1",port:3121,path:"/api/personality",method:"POST",headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},x=>{x.resume();x.on("end",r)});q.end(d)})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1280,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await post({action:"save",text:"## Likes\n- I like short poems like haiku.\n## Preferences\n- I prefer few words."});
 await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 await pg.click("#persBtn");await sleep(800);
 const vis=await pg.isVisible("#persPanel");
 const grown=await pg.inputValue("#persGrown");const hist=await pg.locator(".persH").count();
 console.log("visible",vis,"hist",hist,"grown has haiku",/haiku/.test(grown));
 await pg.fill("#persGrown",grown+"\n");await pg.click("#persSave");await sleep(600);
 await pg.click("#persReflect");await sleep(2500);
 console.log("msg:",await pg.textContent("#persMsg"));
 await pg.uncheck("#persOn");await sleep(600);console.log("status:",(await pg.textContent("#persStatus")).slice(0,60));
 await pg.screenshot({path:"pers_tab.png"});
 await pg.setViewportSize({width:390,height:800});await sleep(500);await pg.screenshot({path:"pers_tab_m.png"});
 console.log("errors:",errs.length?errs.join("|"):"none");
 console.log(vis&&hist>=1&&!errs.length?"PASS":"FAIL");await b.close();process.exit(0)})();
