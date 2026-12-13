cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data; mkdir -p $D/data
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3119,voicePort:5109,voicePython:"python3",twilioSid:"ACtest0000000000000000000000000000",twilioToken:"test_auth_token_123",twilioNumber:"+15550002222",myPhone:"+15550001111",twilioApiBase:"http://127.0.0.1:4666",twilioPublicUrl:"https://atlas-test.ts.net:8443"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock6.js & MP=$!; node twilio_sim.js & TP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 2.5
curl -s -X POST localhost:3119/api/reservations -H 'Content-Type: application/json' -d '{"restaurant":"X","when":"Friday 7 PM","partySize":2,"phone":"(312) 555-0100"}'; echo
curl -s localhost:3119/api/call/status | head -c 300; echo
curl -s -X POST localhost:3119/api/reservations -H 'Content-Type: application/json' -d '{"restaurant":"Practice","when":"Friday 7 PM","partySize":2}' | head -c 120; echo
curl -s localhost:4667/rec
kill $(cat srv.pid) $MP $TP 2>/dev/null; sleep 1
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
