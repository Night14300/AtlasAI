// Fake Ollama with a memory: /api/ps lists loaded models, keep_alive 0 unloads, chat loads.
const http=require("http"),fs=require("fs");const LOG="mock9.log";let loaded=new Set();
http.createServer((q,r)=>{let d="";q.on("data",c=>d+=c);q.on("end",()=>{
 const b=d?JSON.parse(d):{};
 if(q.url==="/api/version"){r.end('{"version":"0.12.0"}');return;}
 if(q.url==="/api/tags"){r.end(JSON.stringify({models:[{name:"llama3.1:8b",size:4.9e9}]}));return;}
 if(q.url==="/api/show"){r.end(JSON.stringify({capabilities:["completion","tools"]}));return;}
 if(q.url==="/api/ps"){r.end(JSON.stringify({models:[...loaded].map(n=>({name:n,size:4.9e9,size_vram:4.9e9}))}));return;}
 if(q.url==="/api/generate"){fs.appendFileSync(LOG,JSON.stringify({generate:b.model,keep_alive:b.keep_alive})+"\n");if(b.keep_alive===0)loaded.delete(b.model);else loaded.add(b.model);r.end("{}");return;}
 if(q.url==="/api/chat"){
  const msgs=b.messages;const user=[...msgs].reverse().find(m=>m.role==="user")||{};const last=msgs[msgs.length-1];
  fs.appendFileSync(LOG,JSON.stringify({chat:true,stream:!!b.stream,sysFull:/FULL ACCESS MODE is on/.test(String(msgs[0].content)),restLine:/rest_mode/.test(String(msgs[0].content)),tools:(b.tools||[]).map(t=>t.function.name).filter(n=>/rest_mode|email_search/.test(n))})+"\n");
  r.setHeader("Content-Type","application/x-ndjson");
  const w=t=>r.write(JSON.stringify({message:{role:"assistant",content:t}})+"\n");
  setTimeout(()=>{loaded.add(b.model);
   if(/rest now/.test(String(user.content))){
     if(last.role==="tool")w("[state:happy]\nGoodnight!");else r.write(JSON.stringify({message:{role:"assistant",content:"",tool_calls:[{function:{name:"rest_mode",arguments:{}}}]}})+"\n");
   } else if(/time to nap/.test(String(user.content))) w("[state:happy]\ncall rest_mode\nSleeping now.");
   else w("[state:happy]\nHello there.");
   r.write(JSON.stringify({done:true})+"\n");r.end();},1500);return;}
 r.end("{}");});}).listen(11499);
