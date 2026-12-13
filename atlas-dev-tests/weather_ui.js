const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body){return new Promise((res,rej)=>{const d=body?JSON.stringify(body):"";const r=http.request({host:"127.0.0.1",port:3121,path,method,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},x=>{let t="";x.on("data",c=>t+=c);x.on("end",()=>{let j={};try{j=JSON.parse(t)}catch(e){}res({s:x.statusCode,json:j})})});r.on("error",rej);r.end(d)})}
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(c?"":" | "+x))};
(async()=>{
 const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1280,height:800}});const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await pg.goto("http://127.0.0.1:3121/");await sleep(1200);await pg.click("#weatherBtn");await sleep(900);
 ok("panel shows the forecast",await pg.isVisible("#weatherPanel")&&/Weather for Juniper Flats, CA/.test(await pg.textContent("#wxText")),await pg.textContent("#wxText"));
 ok("place field filled",(await pg.inputValue("#wxPlace"))==="Juniper Flats, CA","");
 await pg.fill("#wxPlace","Boston, MA");await pg.click("#wxSet");await sleep(1200);
 ok("changing the place reloads",/Weather for Boston, MA/.test(await pg.textContent("#wxText")),await pg.textContent("#wxText"));
 await pg.fill("#wxPlace","Zzzzzz");await pg.click("#wxSet");await sleep(1000);
 ok("bad place shows the error",/couldn't find a place/.test(await pg.textContent("#wxStatus")),await pg.textContent("#wxStatus"));
 await pg.fill("#wxPlace","Juniper Flats, CA");await pg.click("#wxSet");await sleep(1000);
 await pg.selectOption("#wxUnits","metric");await sleep(900);ok("units switch",/°C/.test(await pg.textContent("#wxText")),await pg.textContent("#wxText"));
 await pg.selectOption("#wxUnits","imperial");await sleep(600);
 await pg.uncheck("#wxAlerts");await sleep(600);ok("alerts toggle saved",(await req("GET","/api/weather")).json.settings.alerts===false,"");
 await pg.check("#wxAlerts");await sleep(500);
 await pg.click("#wxShow");await sleep(1200);ok("post in chat",/Posted/.test(await pg.textContent("#wxStatus")),await pg.textContent("#wxStatus"));
 await pg.screenshot({path:"weather_pc.png"});
 const ph=await b.newPage({viewport:{width:390,height:800}});ph.on("pageerror",e=>errs.push("phone:"+e.message));
 await ph.goto("http://127.0.0.1:3121/m/");await sleep(1500);await ph.click("#gear");await sleep(900);
 ok("phone weather row with live summary",/Juniper Flats, CA: 72°F, Partly cloudy\. High 77, low 52/.test(await ph.textContent("#wxNote")),await ph.textContent("#wxNote"));
 await ph.click("#wxAlerts");await sleep(700);ok("phone alerts toggle",/off/.test(await ph.textContent("#wxAlerts"))&&(await req("GET","/api/weather")).json.settings.alerts===false,await ph.textContent("#wxAlerts"));
 await ph.screenshot({path:"weather_m.png"});
 await ph.click("#wxAlerts");await sleep(500);
 await ph.click("#wxShow");await sleep(1500);
 ok("phone show weather lands in chat",/Weather for Juniper Flats/.test(await ph.locator(".msg.atlas").last().textContent()),"");
 ok("no page errors",!errs.length,errs.join("|"));
 console.log(bad?bad+" failed":"all passed");await b.close();process.exit(0)})().catch(e=>{console.log("ERROR",e);process.exit(1)});
