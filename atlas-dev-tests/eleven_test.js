const fs=require("fs"),path=require("path"),os=require("os");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"el-"));
const create=require("./atlas-control-center/voice.js");
const base={elevenLabsBase:"http://127.0.0.1:4888",elevenLabsKey:"GOODKEY",elevenLabsVoiceId:"VOICE123",voicePort:5999};
const mk=(x)=>create({cfg:Object.assign({},base,x),root:".",dataDir:dir});
let fail=0;const ok=(c,m)=>{console.log((c?"PASS ":"FAIL ")+m);if(!c)fail++};
const post=(m)=>new Promise(r=>{const q=require("http").request({host:"127.0.0.1",port:4888,path:"/_mode",method:"POST"},x=>{x.resume();x.on("end",r)});q.end(m)});
(async()=>{
 let v=mk({});
 let st=await v.status();ok(st.provider==="elevenlabs"&&st.ready&&st.device==="elevenlabs","status says elevenlabs, ready");
 let r=await v.say("Morning, Quinn.","x",1,null);
 ok(r.wav.toString("ascii",0,4)==="RIFF"&&r.wav.readUInt32LE(24)===16000&&r.wav.readUInt16LE(22)===1,"valid 16k mono WAV");
 ok(r.wav.length===44+16000,"audio length right");
 const log=fs.readFileSync("mock_eleven.log","utf8");
 ok(/output_format=pcm_16000/.test(log)&&/eleven_flash_v2_5/.test(log)&&/key=GOODKEY/.test(log),"request has pcm_16000, flash model, key");
 await v.say("Quiet one.","x",1.5,"soft");await v.say("Loud.","x",1,"shout");
 const l2=fs.readFileSync("mock_eleven.log","utf8").trim().split("\n");
 ok(/"speed":0.95/.test(l2[l2.length-2])&&/"stability":0.8/.test(l2[l2.length-2]),"soft = slower and stable");
 ok(/"style":0.6/.test(l2[l2.length-1]),"shout adds style");
 st=await v.status();ok(st.usage.characters===("Morning, Quinn."+"Quiet one."+"Loud.").length,"usage counted: "+st.usage.characters);
 // v3 tags
 await mk({elevenLabsModel:"eleven_v3"}).say("Hush.","x",1,"whisper");
 ok(/\[whispers\] Hush/.test(fs.readFileSync("mock_eleven.log","utf8")),"v3 gets [whispers] tag");
 // errors
 try{await mk({elevenLabsKey:"BAD"}).say("Hi","x",1,null);ok(false,"bad key should throw")}catch(e){ok(/rejected the key/.test(e.message)&&!/BAD/.test(e.message),"bad key message: "+e.message)}
 try{await mk({elevenLabsVoiceId:"NOPE"}).say("Hi","x",1,null);ok(false,"bad voice")}catch(e){ok(/can't find that voice/.test(e.message),"bad voice message")}
 await post("quota");try{await v.say("Hi","x",1,null);ok(false,"quota")}catch(e){ok(/credits are used up/.test(e.message),"quota message")}
 await post("ok");
 // provider switch back
 const k=mk({voiceProvider:"kokoro"});st=await k.status();ok(st.provider==="kokoro","voiceProvider kokoro disables eleven");
 // no key => kokoro
 st=await mk({elevenLabsKey:""}).status();ok(st.provider==="kokoro","no key => local voice");
 console.log(fail?"FAILED "+fail:"ALL PASSED");process.exit(fail?1:0);
})();
