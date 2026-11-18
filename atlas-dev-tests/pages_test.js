const http=require("http"),fs=require("fs");
const R="/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/",PORT=3121,PD=R+"atlas-control-center/data/pages";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body,headers,raw){return new Promise((res,rej)=>{const h=Object.assign(raw?{}:{"Content-Type":"application/json"},headers||{});const r=http.request({host:"127.0.0.1",port:PORT,path,method,headers:h},x=>{const ch=[];x.on("data",c=>ch.push(c));x.on("end",()=>{const t=Buffer.concat(ch).toString();let j=null;try{j=JSON.parse(t)}catch(e){}res({status:x.statusCode,body:t,json:j,headers:x.headers})})});r.on("error",rej);if(body)r.write(raw?body:JSON.stringify(body));r.end()})}
const log=()=>fs.existsSync(R+"mock8.log")?fs.readFileSync(R+"mock8.log","utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l)):[];
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(x?" | "+x:""))};
const state=async()=>(await req("GET","/api/state")).json;
const count=()=>fs.existsSync(PD)?fs.readdirSync(PD).filter(f=>f.endsWith(".html")).length:0;
async function say(text,wait){const n0=log().length;await req("POST","/api/send",{text});await sleep(500);for(let i=0;i<(wait||120);i++){await sleep(150);if(log().length>n0&&!(await state()).busy)break}await sleep(400);const h=(await req("GET","/api/history")).json.messages;return {reply:h.filter(m=>m.role==="assistant").pop()||{text:""},h}}
(async()=>{
  let r=await req("GET","/api/models"); ok("build model defaults to the chat model",r.json.buildModel==="llama3.1:8b"&&r.json.model==="llama3.1:8b",r.body.slice(0,200));
  r=await req("POST","/api/models/build",{model:"nope:1b"}); ok("unknown build model refused",r.status===400);
  r=await req("POST","/api/models/build",{model:"gemma4:31b"}); ok("build model can be set",r.json.ok&&r.json.buildModel==="gemma4:31b");
  r=await req("GET","/api/state"); ok("state carries the build model and keeps chat/call models separate",r.json.buildModel==="gemma4:31b"&&r.json.model==="llama3.1:8b"&&r.json.callModel==="llama3.1:8b",JSON.stringify([r.json.model,r.json.callModel,r.json.buildModel]));
  // build
  let o=await say("build me a page"); const m=o.reply;
  ok("reply says what was built and by which model",/Here's Weekly plan\. Built with gemma4:31b\./.test(m.text),m.text);
  ok("message carries the page",m.pages&&m.pages.length===1&&m.pages[0].title==="Weekly plan"&&m.pages[0].model==="gemma4:31b"&&/^[0-9a-f]{16}$/.test(m.pages[0].id),JSON.stringify(m.pages));
  const bl=log().filter(l=>l.build); ok("the build model wrote it, with the brief and data, thinking off",bl.length===1&&bl[0].model==="gemma4:31b"&&bl[0].think===false&&/weekly planner/.test(bl[0].user)&&/Mon: gym/.test(bl[0].user),JSON.stringify(bl[0]));
  ok("chat itself stayed on the chat model",log().filter(l=>!l.build&&l.tools).every(l=>l.model==="llama3.1:8b"));
  ok("build tool offered to the chat model",log().some(l=>l.tools&&l.tools.indexOf("build_page")>=0));
  const id=m.pages[0].id;
  r=await req("GET","/api/page/"+id);
  ok("page served with locked-down headers",r.status===200&&/default-src 'none'/.test(r.headers["content-security-policy"])&&/connect-src 'none'/.test(r.headers["content-security-policy"])&&/sandbox allow-scripts/.test(r.headers["content-security-policy"])&&/frame-ancestors 'self'/.test(r.headers["content-security-policy"])&&r.headers["x-content-type-options"]==="nosniff",r.headers["content-security-policy"]);
  ok("the file itself also carries the no-network rule",/<meta http-equiv="Content-Security-Policy"/.test(r.body)&&/<h1>Weekly plan<\/h1>/.test(r.body));
  r=await req("GET","/api/page/"+id+"?download=1"); ok("download gives a named file",/attachment; filename="weekly-plan\.html"/.test(r.headers["content-disposition"]||""),r.headers["content-disposition"]);
  r=await req("GET","/api/page/"+id+"?source=1"); ok("source view returns the code",r.json&&r.json.title==="Weekly plan"&&/<h1>/.test(r.json.html));
  r=await req("GET","/api/page/0000000000000000"); ok("missing page is a 404",r.status===404);
  r=await req("GET","/api/page/..%2F..%2Fetc%2Fpasswd"); ok("path tricks go nowhere",r.status===404);
  // bad model output
  const c0=count(); o=await say("build a garbage page"); ok("bad model output is reported, nothing saved",/I couldn't build that page/.test(o.reply.text)&&count()===c0,o.reply.text);
  // stop during a build
  const n0=log().length; await req("POST","/api/send",{text:"build a slow page"}); await sleep(2500);
  ok("busy while building",(await state()).busy===true);
  await req("POST","/api/stop",{}); await sleep(1200);
  ok("Stop ends the build and saves nothing",(await state()).busy===false&&count()===c0,"pages "+count());
  // memory of pages in history
  const h=(await req("GET","/api/history")).json.messages; ok("page stays attached to its message in history",h.some(x=>x.pages&&x.pages[0]&&x.pages[0].id===id));
  console.log(bad?bad+" failed":"all passed");process.exit(0);
})().catch(e=>{console.log("ERROR",e);process.exit(1)});
