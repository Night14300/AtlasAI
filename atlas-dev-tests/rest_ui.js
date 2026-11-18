const {chromium}=require("playwright");const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const b=await chromium.launch();const pg=await b.newPage();const errs=[];pg.on("pageerror",e=>errs.push(e.message));
 await pg.goto("http://127.0.0.1:3121/");await sleep(1800);
 const name=async()=>(await pg.textContent("#name")).trim().toLowerCase();
 console.log("start:",await name());
 await pg.evaluate(()=>{AtlasClient.restMinutes=0.04});await sleep(8000);
 const r=await name();console.log("after idle:",r);
 await pg.mouse.click(300,300);await sleep(800);const w=await name();console.log("after click:",w);
 const chips=await pg.evaluate(()=>[...document.querySelectorAll("#system .chip, #system button")].map(x=>x.textContent.trim().toLowerCase()));
 console.log("system chips:",chips.join(","));
 for(const id of ["rest","starting","limp"]){await pg.evaluate(i=>HoloCore&&0,id).catch(()=>{});}
 console.log("errors:",errs.length?errs.join("|"):"none");
 console.log(r==="rest"&&w!=="rest"&&["rest","starting","limp"].every(x=>chips.some(c=>c.indexOf(x)>=0))&&!errs.length?"PASS":"FAIL");await b.close();process.exit(0)})();
