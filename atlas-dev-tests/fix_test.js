const http=require("http");let say="";
http.createServer((q,r)=>{q.resume();q.on("end",()=>{r.setHeader("Content-Type","application/json");r.end(JSON.stringify({text:say}))})}).listen(5177,async()=>{
 const cfg={voicePort:5177,voiceNameFixes:["Alexis"]};
 const v=require("./atlas-control-center/voice.js")({cfg,root:".",dataDir:"."});
 const cases=[["Alice, what's on my calendar?","Atlas, what's on my calendar?"],["Hey Alice add milk","Hey Atlas add milk"],["okay alice. remind me","okay Atlas. remind me"],["Alice","Atlas"],["Alexis what time is it","Atlas what time is it"],["Tell Alice I said hi","Tell Alice I said hi"],["Alice in Wonderland is good","Atlas in Wonderland is good"],["Alicia called","Alicia called"],["What's the time","What's the time"],["Atlas, hello","Atlas, hello"]];
 let bad=0;for(const [i,o] of cases){say=i;const t=await v.listen(Buffer.alloc(100));const ok=t===o;if(!ok)bad++;console.log(ok?"PASS":"FAIL",JSON.stringify(i),"->",JSON.stringify(t))}
 console.log(bad?bad+" failed":"all passed");process.exit(0)});
