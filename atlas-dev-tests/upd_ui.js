const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function post(p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3120,path:p,method:"POST",headers:{"Content-Type":"application/json"}},x=>{x.resume();x.on("end",res)});r.write(JSON.stringify(b||{}));r.end()})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage();await pg.goto("http://127.0.0.1:3120/");await sleep(1500);
 const seen=[];const poll=async(n,ms)=>{for(let i=0;i<n;i++){await sleep(ms);const v=(await pg.textContent("#name")).trim().toLowerCase();if(v&&seen[seen.length-1]!==v)seen.push(v)}};
 await post("/api/models/pull",{model:"qwen3:8b"});await poll(14,150);
 console.log("download:",seen.join(">"));let ok=seen.indexOf("updating")>=0;
 const s2=[];seen.length=0;
 await post("/api/model",{model:"qwen3:8b"});await poll(8,100);
 console.log("switch:",seen.join(">"));
 console.log(ok?"PASS download shows updating":"FAIL");await b.close();process.exit(0)})();
