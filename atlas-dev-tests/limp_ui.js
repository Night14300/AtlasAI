const {chromium}=require("playwright");const fs=require("fs");const http=require("http");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function post(p,b){return new Promise(res=>{const r=http.request({host:"127.0.0.1",port:3121,path:p,method:"POST",headers:{"Content-Type":"application/json"}},x=>{x.resume();x.on("end",res)});r.write(JSON.stringify(b||{}));r.end()})}
(async()=>{const b=await chromium.launch();const pg=await b.newPage();await pg.goto("http://127.0.0.1:3121/");await sleep(2500);
 const name=(await pg.textContent("#name")).trim().toLowerCase();console.log("core:",name);
 await post("/api/send",{text:"hello there"});await sleep(2500);
 const l=fs.readFileSync("mock8.log","utf8").trim().split("\n").map(x=>JSON.parse(x)).filter(x=>x.tools).pop();
 const tools=l.tools.join(",");console.log("tools:",tools);
 const bad=/web_search|todo_|cal_|email_|book_restaurant|find_restaurant|read_page/.test(tools);
 const told=/Chatting, notes|LIMP MODE|online function|internet is down/i.test(l.sys);console.log("told:",told);
 console.log(/^limp/.test(name)&&!bad&&told?"PASS":"FAIL");await b.close();process.exit(0)})();
