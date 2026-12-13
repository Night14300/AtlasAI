const http=require("http"),fs=require("fs");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body){return new Promise((res,rej)=>{const d=body?JSON.stringify(body):"";const r=http.request({host:"127.0.0.1",port:3121,path,method,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},x=>{let t="";x.on("data",c=>t+=c);x.on("end",()=>{let j={};try{j=JSON.parse(t)}catch(e){}res({s:x.statusCode,json:j})})});r.on("error",rej);r.end(d)})}
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(c?"":" | "+x))};
const hist=async()=>(await req("GET","/api/history")).json.messages;
const scn=o=>fs.writeFileSync("weather_scn.json",JSON.stringify(o));
const wlog=()=>fs.readFileSync("weather_mock.log","utf8").split("\n").filter(Boolean).map(JSON.parse);
async function say(t){await req("POST","/api/send",{text:t});for(let i=0;i<40;i++){await sleep(250);const s=(await req("GET","/api/state")).json;if(!s.busy&&i>2)break}const h=await hist();return h.filter(m=>m.role==="assistant").pop().text}
(async()=>{
 let r=await req("GET","/api/weather");let w=r.json;
 ok("default place Juniper Flats, imperial, Open-Meteo",w.settings.place==="Juniper Flats, CA"&&w.settings.units==="imperial"&&w.data&&w.data.source==="Open-Meteo",JSON.stringify(w).slice(0,200));
 ok("current, hours and 7 days normalised",w.data.current.temp===72&&w.data.hours.length>=6&&w.data.days.length===7&&w.data.days[0].hi===77,JSON.stringify(w.data.current));
 ok("text summary reads well",/^Weather for Juniper Flats, CA \(Open-Meteo, as of /.test(w.text)&&/Today: high 77°F, low 52°F/.test(w.text)&&/Coming days:/.test(w.text)&&/Sunrise 6:20 AM, sunset 4:55 PM/.test(w.text),w.text);
 ok("service called with the saved coordinates and fahrenheit",wlog().some(l=>l.path==="/meteo/forecast"&&l.q.latitude==="35.12"&&l.q.temperature_unit==="fahrenheit"),"");
 ok("identifies itself with a User-Agent",wlog().every(l=>/Atlas/.test(l.ua||"")),"");
 // settings: geocoding with a decoy in another country listed first
 r=await req("POST","/api/weather",{action:"settings",place:"Boston, MA"});ok("Boston found and saved",r.json.settings&&r.json.settings.place==="Boston, MA"&&Math.abs(r.json.settings.lat-42.36)<.01,JSON.stringify(r.json.settings));
 r=await req("POST","/api/weather",{action:"settings",place:"Juniper Flats, CA"});ok("state hint beats a same-named town elsewhere",r.json.settings.place==="Juniper Flats, CA"&&Math.abs(r.json.settings.lat-35.1234)<.001,JSON.stringify(r.json.settings));
 r=await req("POST","/api/weather",{action:"settings",place:"Zzzzzz"});ok("unknown place is explained",r.s===400&&/couldn't find a place called "Zzzzzz"/.test(r.json.error),JSON.stringify(r.json));
 r=await req("GET","/api/weather");ok("failed place change left the old place",r.json.settings.place==="Juniper Flats, CA","");
 r=await req("POST","/api/weather",{action:"settings",units:"metric"});ok("metric units",r.json.data.units==="metric"&&r.json.data.current.temp===22&&/°C/.test(r.json.text),r.json.text);
 r=await req("POST","/api/weather",{action:"settings",units:"imperial"});
 // google provider
 r=await req("POST","/api/weather",{action:"settings",provider:"google"});w=r.json;
 ok("Google source normalised (current, days)",w.data&&w.data.source==="Google Weather"&&w.data.current.temp===68&&w.data.current.cond==="Sunny"&&w.data.days.length===7&&w.data.days[0].hi===75,JSON.stringify(w.data&&w.data.current)+(w.error||""));
 ok("Google key is sent but never shown in the API answer",wlog().some(l=>l.path.startsWith("/google/")&&l.q.key==="GKEY")&&!JSON.stringify(w).includes("GKEY")&&w.googleKey===true,"");
 ok("missing hourly data is tolerated",w.data.hours.length===0,"");
 await req("POST","/api/weather",{action:"settings",provider:"open-meteo"});
 // typed
 let t=await say("weather");ok("typed 'weather' posts the forecast",/^Weather for Juniper Flats, CA/.test(t),t);
 t=await say("What's the weather?");ok("question form too",/^Weather for Juniper Flats, CA/.test(t),t);
 t=await say("the weather is nice, anyway add milk");ok("a sentence mentioning weather is not hijacked",!/^Weather for/.test(t),t);
 // via the model's tool
 t=await say("should I bring an umbrella");ok("model answers from the weather tool result",/\(Weather data from a weather service\.\) Weather for Juniper Flats, CA/.test(t)&&/Rain chance 10%/.test(t),t);
 t=await say("what's the weather like in Boston");ok("a named place is looked up",/Weather for Boston, MA/.test(t)&&!/Juniper Flats/.test(t)&&wlog().some(l=>l.path==="/meteo/forecast"&&Math.abs(l.q.latitude-42.36)<.01),t);
 ok("saved place unchanged after a one-off lookup",(await req("GET","/api/weather")).json.settings.place==="Juniper Flats, CA","");
 // morning summary includes it
 r=await req("POST","/api/morning",{action:"generate"});
 ok("morning summary has a weather section",r.json.latest&&/Weather in Juniper Flats, CA\n- Now 72°F, Partly cloudy\. Today: high 77°F, low 52°F/.test(r.json.latest.text),r.json.latest&&r.json.latest.text);
 // background check
 const ev=async()=>(await hist()).filter(m=>m.role==="event"&&/^Weather: /.test(m.text));
 await sleep(5000);ok("quiet weather: no pings",(await ev()).length===0,JSON.stringify(await ev()));
 scn({alert:true});await sleep(7000);
 let e=await ev();ok("a new alert is announced once",e.length===1&&/Wind Advisory issued until 9 PM PST/.test(e[0].text),JSON.stringify(e));
 await sleep(6000);ok("not repeated on later checks",(await ev()).length===1,String((await ev()).length));
 scn({alert:true,rainSoon:true});await sleep(7000);
 e=await ev();ok("rain soon announced once, separately",e.length===2&&/Rain is likely around/.test(e[1].text),JSON.stringify(e.map(x=>x.text)));
 await req("POST","/api/weather",{action:"settings",alerts:false});
 scn({alert:true,rainSoon:true,heat:true});await sleep(7000);
 ok("alerts off: heat is not announced",(await ev()).length===2,JSON.stringify((await ev()).map(x=>x.text)));
 await req("POST","/api/weather",{action:"settings",alerts:true});await sleep(7000);
 e=await ev();ok("alerts back on: heat announced",e.length===3&&/Hot today: a high of 102°F/.test(e[2].text),JSON.stringify(e.map(x=>x.text)));
 console.log(bad?bad+" failed":"all passed");process.exit(0);
})().catch(e=>{console.log("ERROR",e);process.exit(1)});
