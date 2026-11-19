cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data; : > mock12.log; : > mock_google.log; : > todo_mock.log
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3121,voicePort:5111,voicePython:"python3",webSearch:false,notesDir:"notes_test_vault",publicUrl:"https://atlas-test.ts.net",notifyPingsPerHour:8,restMinutes:0,googleClientId:"CID",googleClientSecret:"SECRET",googleAuthUrl:"http://127.0.0.1:4999/auth",googleTokenUrl:"http://127.0.0.1:4999/token",gmailApiBase:"http://127.0.0.1:4999/gmail/v1/users/me",calendarApiBase:"http://127.0.0.1:4999/calendar/v3",todoistToken:"abcdef0123456789abcdef0123456789abcdef01",todoistApiBase:"http://127.0.0.1:4888/api/v1"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock12.js & MP=$!; node mock_google.js & GP=$!; node todo_mock.js & TP=$!
(cd $D; ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 3
node ${TESTJS:-triage_test.js}
kill $(cat srv.pid) $MP $GP $TP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking\|^Chat \|^Phone:" $D/server.log | head -20
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/notes_test_vault
