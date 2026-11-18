cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data; mkdir -p $D/data; : > mock7.log
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3120,voicePort:5110,voicePython:"python3"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock7.js & MP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 3
node upd_ui.js
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
