// Fake Ollama for work-session tests.
const http=require("http"),fs=require("fs");const LOG="mock11.log";
http.createServer((q,r)=>{let d="";q.on("data",c=>d+=c);q.on("end",()=>{
 const b=d?JSON.parse(d):{};
 if(q.url==="/api/version"){r.end('{"version":"0.12.0"}');return;}
 if(q.url==="/api/tags"){r.end(JSON.stringify({models:[{name:"llama3.1:8b",size:4.9e9}]}));return;}
 if(q.url==="/api/show"){r.end(JSON.stringify({capabilities:["completion","tools"]}));return;}
 if(q.url==="/api/ps"){r.end(JSON.stringify({models:[{name:"llama3.1:8b",size:4.9e9,size_vram:4.9e9}]}));return;}
 if(q.url==="/api/generate"){r.end("{}");return;}
 if(q.url==="/api/chat"){
  const msgs=b.messages,sys=String(msgs[0].content);
  if(/privately reflecting/.test(sys)){r.end(JSON.stringify({message:{role:"assistant",content:"CHANGES: none"},done:true}));return;}
  const users=msgs.filter(m=>m.role==="user"),u0=String(users[0].content);
  const sess=/^WORK SESSION GOAL/.test(u0);
  const turn=+(/This is turn (\d+)/.exec(u0)||[0,0])[1];
  const tools=msgs.filter(m=>m.role==="tool").length;
  const timeUp=users.some(m=>/TIME IS UP/.test(String(m.content)));
  const scen=/scenario (\w+)/.exec(u0)?.[1]||"";
  fs.appendFileSync(LOG,JSON.stringify({chat:true,sess,turn,tools,timeUp,scen,msgCount:msgs.length,sysHasSession:/WORK SESSION\. You are working/.test(sys),toolNames:(b.tools||[]).map(t=>t.function.name).join(","),sawNotes:/\[finding\] Found alpha/.test(u0),plan:/Plan: Check A then B/.test(u0)})+"\n");
  r.setHeader("Content-Type","application/x-ndjson");
  const w=t=>r.write(JSON.stringify({message:{role:"assistant",content:t}})+"\n");
  const call=(n,a)=>r.write(JSON.stringify({message:{role:"assistant",content:"",tool_calls:[{function:{name:n,arguments:a}}]}})+"\n");
  setTimeout(()=>{
   if(!sess){w("[state:happy]\nHello there.");}
   else if(timeUp){w("[state:neutral]\nFinal report: reached the time limit; found alpha.");}
   else if(scen==="done"){
     if(turn===1){ if(tools===0)call("session_note",{kind:"plan",text:"Check A then B"}); else if(tools===1)call("session_note",{kind:"finding",text:"Found alpha from source one."}); else if(tools===2)call("session_milestone",{text:"Found alpha, moving on to B."}); else if(tools===3)call("session_milestone",{text:"Another one right away."}); else w("[state:neutral]\nTurn one finished: alpha found."); }
     else if(turn===2){ if(tools===0)call("session_note",{kind:"deadend",text:"Searching B directly found nothing."}); else w("[state:neutral]\nTurn two finished."); }
     else { call("session_done",{report:"Report: alpha was found in source one, B was a dead end. Nothing needs your approval."}); }
   }
   else if(scen==="stall"){ w("[state:neutral]\nStill thinking about it."); }
   else if(scen==="endless"){ if(tools===0)call("session_note",{kind:"finding",text:"Found something "+Math.random().toString(36).slice(2,6)}); else w("[state:neutral]\nTurn "+turn+" progress "+Math.random().toString(36).slice(2,6)); }
   else if(scen==="slow"){ if(tools<30)call("session_note",{kind:"finding",text:"slow finding "+tools+" "+Math.random()}); else w("[state:neutral]\nok"); }
   else w("[state:neutral]\nok");
   r.write(JSON.stringify({done:true})+"\n");r.end();},scen==="slow"?400:150);return;}
 r.end("{}");});}).listen(11499);
