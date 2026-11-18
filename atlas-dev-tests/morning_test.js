const http=require("http"),fs=require("fs");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body){return new Promise((res,rej)=>{const d=body?JSON.stringify(body):"";const r=http.request({host:"127.0.0.1",port:3121,path,method,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},x=>{let t="";x.on("data",c=>t+=c);x.on("end",()=>{let j={};try{j=JSON.parse(t)}catch(e){}res({s:x.statusCode,json:j})})});r.on("error",rej);r.end(d)})}
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(c?"":" | "+x))};
const hist=async()=>(await req("GET","/api/history")).json.messages;
(async()=>{
 let r=await req("POST","/api/google/connect",{});const u=new URL(r.json.url);
 await new Promise(res=>http.get("http://127.0.0.1:4999/challenge?c="+encodeURIComponent(u.searchParams.get("code_challenge")),x=>{x.resume();x.on("end",res)}));
 await req("GET","/google/callback?code=goodcode&state="+u.searchParams.get("state"));
 let m=await req("GET","/api/morning");
 ok("defaults on at 07:30, calendar + gmail connected",m.json.settings.on&&m.json.settings.time==="07:30"&&m.json.connected.calendar&&m.json.connected.gmail&&!m.json.latest,JSON.stringify(m.json));
 // settings validation
 m=await req("POST","/api/morning",{action:"settings",time:"25:99"});ok("bad time ignored",m.json.settings.time==="07:30",JSON.stringify(m.json.settings));
 m=await req("POST","/api/morning",{action:"settings",on:false,time:"6:05"});ok("time normalised, switched off",m.json.settings.time==="06:05"&&m.json.settings.on===false,JSON.stringify(m.json.settings));
 // auto: set the time one minute ago and switch on, no summary exists yet
 const d=new Date(Date.now()-60000),hhmm=String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
 if(d.getDate()!==new Date().getDate()){console.log("skip auto (midnight edge)");}
 else{
  await req("POST","/api/morning",{action:"settings",on:false,time:hhmm});await sleep(33000);
  m=await req("GET","/api/morning");ok("switched off: nothing generated",!m.json.latest,JSON.stringify(m.json.latest&&m.json.latest.source));
  await req("POST","/api/morning",{action:"settings",on:true,time:hhmm});
  for(let i=0;i<40&&!(await req("GET","/api/morning")).json.latest;i++)await sleep(1000);
  m=await req("GET","/api/morning");
  ok("auto summary generated at the set time",m.json.latest&&m.json.latest.source==="auto",JSON.stringify(m.json.latest).slice(0,200));
  const gl=fs.readFileSync("mock_google.log","utf8");
  ok("an auto summary lands in the chat",(await hist()).some(x=>x.role==="assistant"&&/^Good morning\. Here is /.test(x.text)),"");
  await sleep(33000);const n=(await hist()).filter(x=>/^Good morning\. Here is /.test(x.text)).length;
  ok("auto runs once a day",n===1,String(n));
 }
 // manual
 m=await req("POST","/api/morning",{action:"generate"});
 const t=m.json.latest&&m.json.latest.text||"";
 ok("manual summary has today's events with times and place",/Today's calendar\n- 9:00 AM to 9:30 AM {2}Morning standup\n- 12:00 PM to 1:00 PM {2}Lunch with Sam \(at Cafe Nero\)/.test(t),t);
 ok("tomorrow preview",/Tomorrow\n- 10:00 AM to 11:00 AM {2}Planning review/.test(t),t);
 ok("unread email section",/Unread email from the last day\n- /.test(t),t);
 ok("model heads-up added (mock says ok)",m.json.latest.intro==="ok"&&/Here is [A-Z][a-z]+day, [A-Z][a-z]+ \d+\.\n\nok\n/.test(t),JSON.stringify(m.json.latest.intro));
 ok("no event ids leak into the text",!/\[e\d\]|\bm1\b/.test(t),t);
 const sr=fs.readFileSync("mock_google.log","utf8");
 // typed command
 const nb=(await hist()).length;
 r=await req("POST","/api/send",{text:"give me my morning summary"});await sleep(2500);
 const h2=await hist();
 ok("typed 'morning summary' answers in chat",h2.length>=nb+2&&/Good morning/.test(h2[h2.length-1].text),h2.slice(-2).map(x=>x.text.slice(0,40)).join("|"));
 // ordinary sentence is not hijacked
 r=await req("POST","/api/send",{text:"I woke up this morning and want a summary of my notes"});await sleep(1500);
 ok("normal chat is not hijacked",!/Good morning\. Here is/.test((await hist()).slice(-1)[0].text),"");
 // rest mode: no model heads-up
 await req("POST","/api/send",{text:"go to rest mode"});await sleep(2500);
 m=await req("POST","/api/morning",{action:"generate"});
 ok("resting: facts only, no heads-up",m.json.latest&&m.json.latest.intro===""&&/Morning standup/.test(m.json.latest.text),JSON.stringify(m.json.latest&&m.json.latest.intro));
 const st=await req("GET","/api/state");ok("still resting after",st.json.resting===true,JSON.stringify(st.json).slice(0,100));
 console.log(bad?bad+" failed":"all passed");process.exit(0);
})().catch(e=>{console.log("ERROR",e);process.exit(1)});
