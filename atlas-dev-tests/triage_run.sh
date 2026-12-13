cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data; : > mock12.log; : > fake_composio.log; echo '{}' > fake_state.json
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3121,voicePort:5111,voicePython:"python3",webSearch:false,notesDir:"notes_test_vault",publicUrl:"https://atlas-test.ts.net",notifyPingsPerHour:8,restMinutes:0});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock12.js & MP=$!;
(cd $D; COMPOSIO_API_KEY=test ATLAS_COMPOSIO_FAKE="$(cd .. && pwd)/fake_composio.js" ATLAS_FAKE_LOG="$(cd .. && pwd)/fake_composio.log" ATLAS_FAKE_STATE="$(cd .. && pwd)/fake_state.json" ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 3
node ${TESTJS:-triage_test.js}
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking\|^Chat \|^Phone:" $D/server.log | head -20
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/notes_test_vault
