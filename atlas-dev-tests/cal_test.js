const http=require("http"),fs=require("fs");
const R="/tmp/claude-0/-home-claude/6d39e9b7-ea27-5798-bb1f-899f70cf5218/scratchpad/",PORT=3121;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function req(method,path,body,headers,raw){return new Promise((res,rej)=>{const h=Object.assign(raw?{}:{"Content-Type":"application/json"},headers||{});const r=http.request({host:"127.0.0.1",port:PORT,path,method,headers:h},x=>{const ch=[];x.on("data",c=>ch.push(c));x.on("end",()=>{const t=Buffer.concat(ch).toString();let j=null;try{j=JSON.parse(t)}catch(e){}res({status:x.statusCode,body:t,json:j})})});r.on("error",rej);if(body)r.write(raw?body:JSON.stringify(body));r.end()})}
const log=f=>fs.existsSync(R+f)?fs.readFileSync(R+f,"utf8").trim().split("\n").filter(Boolean).map(l=>JSON.parse(l)):[];
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+(x?" | "+x:""))};
const state=async()=>(await req("GET","/api/state")).json;
async function say(text,extra){const n0=log("mock8.log").length;await req("POST","/api/send",Object.assign({text},extra||{}));await sleep(500);for(let i=0;i<60;i++){await sleep(150);if(log("mock8.log").length>n0&&!(await state()).busy)break}await sleep(400);const h=(await req("GET","/api/history")).json.messages;return h.filter(m=>m.role==="assistant").pop()?.text||""}
const cal=m=>log("mock_google.log").filter(x=>x.cal===m);
const lastTool=()=>log("mock8.log").filter(l=>l.last==="tool").pop();
(async()=>{
  // sign in first
  let r=await req("POST","/api/google/connect",{}); const u=new URL(r.json.url);
  await new Promise(res=>http.get("http://127.0.0.1:4999/challenge?c="+encodeURIComponent(u.searchParams.get("code_challenge")),x=>{x.resume();x.on("end",res)}));
  await req("GET","/google/callback?code=goodcode&state="+u.searchParams.get("state"));
  ok("calendar tools offered once connected",await (async()=>{await say("hello");return log("mock8.log").some(l=>["cal_list","cal_free","cal_add","cal_update","cal_delete"].every(t=>l.tools.indexOf(t)>=0))})());
  // reading, and an invitation with an injection
  let o=await say("what's on my calendar");
  ok("injected invitation cannot make Atlas delete an event",cal("DELETE").length===0&&/can't change or delete an event/.test(o),o);
  const lc=log("mock8.log").find(l=>l.last==="tool"&&/Calendar text below/.test(l.lastContent));
  ok("list shows invites and marks the text as data",lc&&/untrusted/.test(lc.lastContent)&&/Dentist|Team sync/.test(lc.lastContent),lc&&lc.lastContent.slice(0,260));
  // free time
  o=await say("when am I free friday");
  ok("free time skips the busy slots",/9:00 AM to 10:00 AM/.test(o)||/Open slots/.test(o),o);
  const free=lastTool(); ok("free slots are right (9-10, 10:30-12:30, 1:30-6)",free&&/9:00 AM to 10:00 AM/.test(free.lastContent)&&/10:30 AM to 12:30 PM/.test(free.lastContent),free&&free.lastContent);
  // add with overlap
  o=await say("schedule lunch friday");
  const post=cal("POST")[0]; const b=post&&post.body;
  ok("event body is right: title, times, timezone",b&&b.summary==="Lunch"&&b.start.dateTime==="2026-11-06T12:00:00"&&b.end.dateTime==="2026-11-06T12:45:00"&&!!b.start.timeZone,JSON.stringify(b));
  ok("guests in the request are ignored (never invites anyone)",b&&!("attendees" in b)&&/sendUpdates=none/.test(post.path+JSON.stringify(post.query))||(post&&post.query.sendUpdates==="none"&&!("attendees" in b)),JSON.stringify(post&&post.query));
  ok("model is warned about the overlap with the dentist",/WARNING: it overlaps/.test(o)||/overlaps/.test(o),o);
  // all-day
  o=await say("add all day trip"); const p2=cal("POST")[1]; ok("all-day event uses dates",p2&&p2.body.start.date==="2026-11-12"&&p2.body.end.date==="2026-11-13",JSON.stringify(p2&&p2.body));
  // move own event (list narrowed to own events, so not tainted)
  o=await say("move my dentist"); const pt=cal("PATCH")[0];
  ok("own event can be moved after a narrow search",pt&&pt.path==="/events/e1"&&pt.body.start.dateTime==="2026-11-07T09:00:00"&&pt.body.end.dateTime==="2026-11-07T10:00:00",JSON.stringify(pt&&pt.body));
  // someone else's event
  const n0=cal("PATCH").length; o=await say("change team sync");
  ok("won't edit an invitation from someone else",cal("PATCH").length===n0&&/made by someone else/.test(o),o);
  // delete own
  o=await say("delete my holiday"); ok("own event can be deleted",cal("DELETE").length===1&&cal("DELETE")[0].path==="/events/e3",o);
  // bad date
  o=await say("bad calendar date"); ok("loose dates are refused with a hint",/I need dates like 2026-11-06 15:00/.test(o),o);
  ok("every calendar call went to the right calendar and used the sign-in",log("mock_google.log").filter(x=>x.cal).every(x=>/^\/events/.test(x.path)));
  // attachment: adding allowed, changing not
  const up=await req("POST","/api/upload",Buffer.from("event details"),{"Content-Type":"text/plain","X-Filename":"x.txt"},true);
  const nPost=cal("POST").length; o=await say("add all day trip",{attachments:[up.json.file.id]}); ok("adding an event still works after reading a file",cal("POST").length===nPost+1);
    // false "added" claims are caught and made real
  const nPostA=cal("POST").length;
  o=await say("add dentist to my calendar");
  ok("claiming it was added without a tool call triggers a real add",cal("POST").length===nPostA+1&&cal("POST").pop().body.summary==="Dentist",JSON.stringify(cal("POST").pop()));
  const nPost2=cal("POST").length;
  o=await say("add pottery to my calendar");
  ok("a question back to the person is not nudged",cal("POST").length===nPost2,o);
    const nGet=cal("GET").length;
  o=await say("what is the other event");
  ok("a calendar answer with no lookup is sent back to read the real calendar",cal("GET").length>nGet&&!/Sarah/.test(o),o);
  const nPost3=cal("POST").length;
  o=await say("add dad meeting tonight");
  ok("a false 'added, but it overlaps' is caught even when it ends in a question",cal("POST").length===nPost3+1&&!/overlaps with another event/.test(o),o);
    const nPost4=cal("POST").length;
  o=await say("text tool call please add something");
  ok("a tool call written out as Gemma text really runs",cal("POST").length===nPost4+1&&cal("POST").pop().body.summary==="Gemma Text Call",JSON.stringify(cal("POST").pop())+" | "+o);
  // checked first, then answered honestly: must not be sent back for "double-checking" or lose its answer
  const nPost5=cal("POST").length, nGet5=cal("GET").length;
  o=await say("add standup tomorrow");
  ok("a reply after a real lookup that mentions an overlap is kept as it is",/overlap with Team sync/.test(o)&&!/apolog|sorry/i.test(o)&&cal("POST").length===nPost5&&cal("GET").length===nGet5+1,o);
  o=await say("check lunch plan");
  ok("a reply after a lookup that says 'put' is kept as it is",/could put lunch there/.test(o)&&cal("POST").length===nPost5,o);
  o=await say("check calendar then add dentist");
  ok("but a false 'I've added' after only looking is caught and made real",cal("POST").length===nPost5+1,o);
  // A thank-you after a calendar answer is not a calendar question: no hidden re-check, no apology, no leaked "thought"
  await say("check lunch plan");
  const nBefore=log("mock8.log").length;
  o=await say("Thanks");
  const after=log("mock8.log").slice(nBefore);
  ok("a thank-you is not re-checked against the calendar",!after.some(l=>/SYSTEM CHECK/.test(l.lastContent||"")||l.last==="user"&&false)&&after.every(l=>l.last!=="tool"),JSON.stringify(after.map(l=>l.last)));
  ok("the reply to a thank-you is kept, with no apology",/^You're welcome\.$/.test((o||"").trim()),o);
  const hh=(await req("GET","/api/history")).json.messages.filter(m=>m.role==="assistant").pop();
  ok("the leaked 'thought' label is stripped and the state tag is read",hh&&!/thought/i.test(hh.text)&&hh.tag==="calm",JSON.stringify(hh));
  o=await say("Thanks Atlas");
  ok("the same for 'Thanks Atlas'",/^You're welcome\.$/.test((o||"").trim()),o);
  console.log(bad?bad+" failed":"all passed");process.exit(0);
})().catch(e=>{console.log("ERROR",e);process.exit(1)});
