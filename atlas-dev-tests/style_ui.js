const { chromium } = require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(m,p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:m,headers:{"Content-Type":"application/json"}},x=>{const c=[];x.on("data",d=>c.push(d));x.on("end",()=>res({status:x.statusCode,body:Buffer.concat(c)}))});if(b)r.write(JSON.stringify(b));r.end()})}
(async()=>{
 const b=await chromium.launch({args:["--autoplay-policy=no-user-gesture-required"]});const p=await b.newPage();
 const says=[];p.on("request",r=>{if(r.url().includes("/api/voice/say"))says.push(JSON.parse(r.postData()))});
 const errs=[];p.on("pageerror",e=>errs.push(e.message));
 await p.goto("http://127.0.0.1:3121/");await sleep(1500);
 await p.evaluate(()=>{window.AtlasVoice.on=true});
 await req("POST","/api/send",{text:"whisper test please"});await sleep(3500);
 const h=JSON.parse((await req("GET","/api/history")).body.toString()).messages;const m=h[h.length-1];
 console.log("shown text:",JSON.stringify(m.text));console.log("speech field:",JSON.stringify(m.speech));
 console.log("clips asked:",JSON.stringify(says));
 const w=await req("POST","/api/voice/say",{text:"hello there friend",style:"whisper"}),n=await req("POST","/api/voice/say",{text:"hello there friend"}),sh=await req("POST","/api/voice/say",{text:"hello there friend",style:"shout"});
 const peak=(buf)=>{let mx=0;for(let i=44;i+1<buf.length;i+=2)mx=Math.max(mx,Math.abs(buf.readInt16LE(i)));return mx};
 console.log("peaks normal/whisper/shout:",peak(n.body),peak(w.body),peak(sh.body));
 const bad=(await req("POST","/api/voice/say",{text:"[whisper] tag leaks?"}));
 const okText=m.text.indexOf("[")<0&&/secret/.test(m.text)&&/\[whisper\]/.test(m.speech||"");
 const okClips=says.length>=3&&says[0].style==="whisper"&&says.some(x=>x.style==="shout")&&says.some(x=>!x.style&&/Back to normal/.test(x.text));
 const okPeaks=peak(w.body)<peak(sh.body)&&peak(sh.body)>peak(n.body)*0.9;
 console.log("errors:",errs.length?errs:"none");
 console.log(okText&&okClips&&okPeaks&&!errs.length?"PASS":"FAIL",okText,okClips,okPeaks);await b.close();process.exit(0)})();
