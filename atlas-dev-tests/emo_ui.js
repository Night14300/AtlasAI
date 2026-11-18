const {chromium}=require("playwright");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function post(p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:"POST",headers:{"Content-Type":"application/json"}},x=>{x.resume();x.on("end",res)});r.write(JSON.stringify(b));r.end()})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage();await pg.goto("http://127.0.0.1:3121/");await sleep(1500);
 await post("/api/send",{text:"show your emotions"});const seen=[];
 for(let i=0;i<22;i++){await sleep(1000);const v=(await pg.textContent("#name")).trim().toLowerCase();if(v&&seen[seen.length-1]!==v)seen.push(v)}
 console.log("seen:",seen.join(">"));console.log(seen.length>=7?"PASS":"FAIL");await b.close();process.exit(0)})();
