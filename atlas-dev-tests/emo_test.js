const http=require("http"),fs=require("fs");const R="/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{let t="";x.on("data",c=>t+=c);x.on("end",()=>{let j=null;try{j=JSON.parse(t)}catch(e){}res({j,t})})});if(b)r.write(JSON.stringify(b));r.end()})}
const log=()=>fs.readFileSync(R+"mock8.log","utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l));
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(x?" | "+x:""))};
(async()=>{
 // listen for SSE demo event
 let demo=null;const sse=http.get({host:"127.0.0.1",port:3121,path:"/api/events"},x=>{let b="";x.on("data",c=>{b+=c;const m=/event: demo\ndata: (.*)\n/.exec(b);if(m)demo=JSON.parse(m[1])})});
 await sleep(500);
 await req("POST","/api/send",{text:"show your emotions"});await sleep(2500);
 const sys=log().filter(l=>l.system).pop();
 ok("demo event fired with every state, neutral last",demo&&demo.states.length===8&&demo.states[7]==="neutral"&&demo.states.indexOf("sad")>=0,JSON.stringify(demo));
 let h=(await req("GET","/api/history")).j.messages;ok("reply says it showed them",/Showing my emotional states/.test(h[h.length-1].text),h[h.length-1].text);
 demo=null;await req("POST","/api/send",{text:"typed emotions please"});await sleep(2500);
 h=(await req("GET","/api/history")).j.messages;ok("typed 'call show_emotions' still plays the demo",demo&&demo.states.length===8,JSON.stringify(demo));
 ok("the typed call line is removed from the reply",!/show_emotions/.test(h[h.length-1].text)&&/Here you go/.test(h[h.length-1].text),h[h.length-1].text);
 demo=null;await req("POST","/api/send",{text:"show me every feeling you have"});await sleep(2500);
 ok("asking to see emotions plays the demo even if the model just talks",demo&&demo.states.length===8,JSON.stringify(demo));
 await req("POST","/api/send",{text:"leaky tokens please"});await sleep(2000);
 h=(await req("GET","/api/history")).j.messages;ok("leaked Gemma tokens never reach the screen",h[h.length-1].text.indexOf("<")<0&&/clean answer/.test(h[h.length-1].text)&&!/thought|planning/.test(h[h.length-1].text),JSON.stringify(h[h.length-1].text));
 await req("POST","/api/send",{text:"end the call now"});await sleep(2500);
 h=(await req("GET","/api/history")).j.messages;ok("end_call with no call is explained",/no call in progress/.test(h[h.length-1].text),h[h.length-1].text);
 const l=log().filter(x=>x.tools&&x.tools.indexOf("show_emotions")>=0);ok("tools offered",l.length>0&&l[0].tools.indexOf("end_call")>=0);
 console.log(bad?bad+" failed":"all passed");process.exit(0)})();
