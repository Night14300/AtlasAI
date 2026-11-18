const base="http://localhost:3111";
const j=async(p,o)=>{const r=await fetch(base+p,o);return r.json();};
const post=(p,b)=>j(p,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b||{})});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(id,statuses,ms=15000){ const t=Date.now(); let x; while(Date.now()-t<ms){ x=(await j("/api/reservations")).reservations.find(r=>r.id===id); if(x&&statuses.includes(x.status)) return x; await sleep(100);} throw new Error("timeout; status="+(x&&x.status)); }
const sc=process.argv[2];
(async()=>{
 await sleep(800);
 const a=await post("/api/reservations",{restaurant:"Test Bistro",when:"Friday 7:30 PM",partySize:2});
 if(!a.reservation) throw new Error(JSON.stringify(a));
 const r=await waitFor(a.reservation.id,["awaiting_you","failed"]);
 console.log(sc,"=> phase1:",r.status,r.offered?JSON.stringify({t:r.offered.time,h:r.offered.held}):"", "| lines:",r.transcript.length);
 console.log(r.transcript.map(t=>"   "+t.who+": "+t.text).join("\n"));
 if(r.status==="awaiting_you"){
   const pings=(await j("/api/pings")).pings.filter(p=>p.status==="open");
   console.log("   ping:",pings[0]&&pings[0].text);
   const choice=process.argv[3]||"Confirm";
   console.log("   answer:",JSON.stringify(await post("/api/pings/"+pings[0].id+"/answer",{choice})).slice(0,40));
   const f=await waitFor(r.id,["booked","cancelled","failed"]);
   console.log("   final:",f.status,"|",f.summary);
 }
 const h=(await j("/api/history")).messages.filter(m=>m.role!=="user").slice(-2).map(m=>m.role+": "+m.text);
 console.log("   history tail:",h);
})().catch(e=>{console.error("FAIL",e.message);process.exit(1)});
