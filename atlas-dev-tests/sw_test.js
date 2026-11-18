const {chromium}=require("playwright");
const {spawn}=require("child_process");
(async()=>{
 const b=await chromium.launch();
 const ctx=await b.newContext({permissions:["notifications"]});
 const p=await ctx.newPage();
 await p.goto("http://localhost:3000/m/");
 await p.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 console.log("perm:",await p.evaluate(()=>Notification.permission));
 const sw=ctx.serviceWorkers()[0];
 const r=await sw.evaluate(async()=>{
   try{ await self.registration.showNotification("direct",{body:"b"}); }catch(e){ return "direct error "+e.message; }
   const l=await self.registration.getNotifications(); return "direct ok "+l.length;
 });
 console.log(r);
 const r2=await sw.evaluate(async()=>{
   let waited=null;
   const h=(e)=>{ };
   const ev=new PushEvent("push",{data:JSON.stringify({title:"Atlas",body:"Table?",pingId:"abc",actions:["Confirm","Decline"]})});
   // run the registered listener the same way the browser would
   self.dispatchEvent(ev);
   await new Promise(r=>setTimeout(r,500));
   const l=await self.registration.getNotifications();
   return l.map(n=>n.title+"|"+n.body+"|"+n.tag+"|"+JSON.stringify(n.actions));
 });
 console.log("via push event:",r2);
 await b.close();
})().catch(e=>{console.error("FAIL",e.message);process.exit(1)});
