const http=require("http");let mode="ok";
http.createServer((req,res)=>{let b="";req.on("data",c=>b+=c);req.on("end",()=>{
 if(req.url==="/_mode"){mode=b;return res.end("k")}
 require("fs").appendFileSync("mock_eleven.log",req.method+" "+req.url+" key="+req.headers["xi-api-key"]+" "+b+"\n");
 if(req.headers["xi-api-key"]!=="GOODKEY"){res.statusCode=401;return res.end(JSON.stringify({detail:{message:"invalid api key"}}))}
 if(mode==="quota"){res.statusCode=402;return res.end(JSON.stringify({detail:{message:"quota exceeded"}}))}
 if(!req.url.includes("/v1/text-to-speech/VOICE123")){res.statusCode=404;return res.end("{}")}
 const pcm=Buffer.alloc(16000*2/2);for(let i=0;i<pcm.length/2;i++)pcm.writeInt16LE(Math.round(8000*Math.sin(i/10)),i*2);
 res.setHeader("Content-Type","audio/pcm");res.end(pcm)})}).listen(4888);
