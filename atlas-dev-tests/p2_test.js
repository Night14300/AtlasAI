const http=require("http"),fs=require("fs");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function call(m,p,b){return new Promise((res,rej)=>{const d=b?JSON.stringify(b):"";const q=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json","Content-Length":Buffer.byteLength(d)}},r=>{let t="";r.on("data",c=>t+=c);r.on("end",()=>{try{res(JSON.parse(t))}catch(e){res(t)}})});q.on("error",rej);q.end(d)})}
let f=0;const ok=(n,c,x)=>{console.log((c?"ok  ":"FAIL")+" "+n+(c?"":" -> "+x));if(!c)f++};
async function say(t){await call("POST","/api/send",{text:t});for(let i=0;i<40;i++){await sleep(250);const s=await call("GET","/api/state");if(!s.busy&&i>2)break}}
(async()=>{
 for(let i=0;i<4;i++)await say("chat number "+i);
 let v=await call("GET","/api/personality");
 ok("8 msgs pending",v.pendingMessages>=8,v.pendingMessages);
 await say("go to rest mode now");
 await sleep(6000);
 const log=fs.readFileSync("mock10.log","utf8").split("\n").filter(Boolean).map(JSON.parse);
 const ri=log.findIndex(x=>x.reflect), gi=log.findIndex((x,i)=>i>ri&&x.generate&&x.keep_alive===0);
 ok("reflected at rest",ri>=0,JSON.stringify(log.slice(-4)));
 ok("unloaded after reflecting",ri>=0&&gi>ri,JSON.stringify(log.slice(-4)));
 v=await call("GET","/api/personality");
 ok("rest reflection saved",/short poems/.test(v.grown),v.grown);
 ok("source rest",v.history.length&&v.history[0].source==="rest",JSON.stringify(v.history));
 const s=await call("GET","/api/state");ok("still resting",s.resting===true,JSON.stringify(s).slice(0,100));
 // stability guard: wipe reflection when file has >=6 lines
 await call("POST","/api/personality",{action:"save",text:"## Likes\n- a1 likes thing one.\n- a2 likes thing two.\n- a3 likes thing three.\n## Dislikes\n- b1 dislikes thing one.\n- b2 dislikes thing two.\n- b3 dislikes thing three.\n"});
 console.log(f?"FAIL":"PASS");process.exit(0)})();
