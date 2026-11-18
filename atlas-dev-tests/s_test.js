const http=require("http"),fs=require("fs");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function call(m,p,b){return new Promise((res,rej)=>{const d=b?JSON.stringify(b):"";const q=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},r=>{let t="";r.on("data",c=>t+=c);r.on("end",()=>{try{res(Object.assign(JSON.parse(t),{_s:r.statusCode}))}catch(e){res({_raw:t,_s:r.statusCode})}})});q.on("error",rej);q.end(d)})}
let f=0;const ok=(n,c,x)=>{console.log((c?"ok  ":"FAIL")+" "+n+(c?"":" -> "+x));if(!c)f++};
const logs=()=>fs.existsSync("mock11.log")?fs.readFileSync("mock11.log","utf8").split("\n").filter(Boolean).map(JSON.parse):[];
async function waitEnd(n=60){for(let i=0;i<n*4;i++){await sleep(250);const s=await call("GET","/api/session");if(!s.current)return s}return null}
(async()=>{
 // 1. scenario done via typed command
 let r=await call("POST","/api/send",{text:"work session for 5 minutes: scenario done sort my stuff"});
 ok("typed command accepted",r._s===200,JSON.stringify(r));
 await sleep(500);
 let s=await call("GET","/api/session");
 ok("session running with 5 min",s.current&&s.current.minutes===5&&/scenario done/.test(s.current.goal)&&s.current.status==="running",JSON.stringify(s).slice(0,200));
 let st=await call("GET","/api/state");ok("state busy during session",st.busy===true&&st.session&&/scenario done/.test(st.session.goal),JSON.stringify(st).slice(0,200));
 let rr=await call("POST","/api/send",{text:"hi"});ok("chat blocked during session",rr._s===409&&/work session/i.test(rr.error||""),JSON.stringify(rr));
 s=await waitEnd(30);
 ok("session ended",s&&!s.current,JSON.stringify(s).slice(0,100));
 const past=s.past[0];
 ok("done with report",past&&past.status==="done"&&/alpha was found/.test(past.report)&&past.turns===2,JSON.stringify(past).slice(0,300));
 ok("notes kept",past.notes.some(n=>n.kind==="plan")&&past.notes.some(n=>n.kind==="deadend"),JSON.stringify(past.notes));
 const h=(await call("GET","/api/history")).messages;
 ok("chat has start + report, not per-turn chatter",h.some(m=>/Starting a work session/.test(m.text))&&h.some(m=>m.role==="assistant"&&/Work session finished/.test(m.text)&&/alpha was found/.test(m.text)),JSON.stringify(h.map(m=>m.role+":"+m.text.slice(0,40))));
 ok("milestone event in chat",h.some(m=>m.role==="event"&&/Found alpha, moving on/.test(m.text))&&!h.some(m=>/Another one right away/.test(m.text)),"");
 const L=logs().filter(x=>x.sess);
 ok("session turns use small fresh context",L.filter(x=>x.tools===0).every(x=>x.msgCount===2)&&L.some(x=>x.sysHasSession),JSON.stringify(L.map(x=>x.msgCount)));
 ok("turn 2 saw notes from turn 1",L.some(x=>x.turn===2&&x.sawNotes&&x.plan),JSON.stringify(L.filter(x=>x.turn===2)));
 ok("session tools offered, rest_mode not",L[0].toolNames.includes("session_done")&&!/rest_mode|build_page/.test(L[0].toolNames),L[0].toolNames);
 const normal=await call("POST","/api/send",{text:"hello after"});await sleep(1500);
 ok("normal chat works after",normal._s===200,JSON.stringify(normal));
 ok("normal chat has no session tools",!logs().filter(x=>!x.sess).some(x=>/session_/.test(x.toolNames)),"");
 // 2. stall
 await sleep(1500);
 await call("POST","/api/session",{action:"start",goal:"scenario stall do nothing useful",minutes:5});
 s=await waitEnd(30);
 ok("stalled session ends by itself",s&&s.past[0].status==="stalled",JSON.stringify(s&&s.past[0]).slice(0,200));
 // 3. endless -> time up with wrap-up report
 await call("POST","/api/session",{action:"start",goal:"scenario endless keep going",minutes:0.15});
 s=await waitEnd(40);
 ok("time up writes a report",s&&s.past[0].status==="time"&&/Final report/.test(s.past[0].report),JSON.stringify(s&&s.past[0]).slice(0,300));
 // 4. stop mid-way
 await call("POST","/api/session",{action:"start",goal:"scenario endless keep going",minutes:5});
 await sleep(2500);
 let stp=await call("POST","/api/stop",{});
 s=await waitEnd(20);
 ok("stop ends session",s&&s.past[0].status==="stopped"&&/stopped/i.test(s.past[0].report),JSON.stringify(s&&s.past[0]).slice(0,200));
 // 5. stop via session API during a long turn
 await call("POST","/api/session",{action:"start",goal:"scenario slow long turn",minutes:5});
 await sleep(1500);
 await call("POST","/api/session",{action:"stop"});
 s=await waitEnd(20);
 ok("stop during a long turn",s&&s.past[0].status==="stopped",JSON.stringify(s&&s.past[0]).slice(0,120));
 // 6. missing goal & double start
 let e=await call("POST","/api/session",{action:"start",goal:"x",minutes:5});ok("short goal refused",e._s===409,JSON.stringify(e));
 // 7. continue
 const oldId=s.past[0].id;
 await call("POST","/api/session",{action:"start",continueId:oldId,minutes:0.1});
 await sleep(500);s=await call("GET","/api/session");
 ok("continue keeps goal and notes",s.current&&/slow long turn/.test(s.current.goal)&&s.current.notes.some(n=>/slow finding/.test(n.text)),JSON.stringify(s.current).slice(0,200));
 await waitEnd(20);
 console.log(f?"FAIL":"PASS");process.exit(0)})();
