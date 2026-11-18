cd "$(dirname "$0")"
D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data; rm -f mock4.log
node -e 'const c=require("./config.bak.json");Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3118,voicePort:5108,voicePython:"python3",twilioSid:"ACtest0000000000000000000000000000",twilioToken:"test_auth_token_123",twilioNumber:"+15550002222",myPhone:"+15550001111",twilioApiBase:"http://127.0.0.1:4666",twilioPublicUrl:"https://atlas-test.ts.net:8443",callMaxSeconds:60,answerCalls:true});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock4.js & MP=$!
node twilio_sim.js & TP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 2.5
node in_test.js
kill $(cat srv.pid) $MP $TP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking" $D/server.log | head
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
