cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data; : > mock8.log
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3121,voicePort:5111,voicePython:"python3",webSearch:false,notesDir:"notes_test_vault"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock8.js & MP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 3
node ${1:-pages_test.js}
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking\|^Chat " $D/server.log | head -10
printf '{\n  "ollamaUrl": "http://127.0.0.1:11434",\n  "model": "llama3.1:8b",\n  "idleState": "neutral",\n  "host": "127.0.0.1",\n  "port": 3000\n}\n' > $D/config.json; cp $D/config.json config.bak
rm -rf $D/data $D/server.log $D/notes_test_vault
