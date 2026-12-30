# LIVE: real Ollama model, no outside services (see honesty_live_test.js).
cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data $D/hon_live_vault; mkdir -p $D/data $D/hon_live_vault
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11434",model:"qwen4:35b-a3b-q4_K_M",port:3139,voicePort:5139,webSearch:false,notesDir:"hon_live_vault",personalityEvery:1000});fs.writeFileSync("'$D'/config.json",JSON.stringify(c))'
printf '{"heartbeat":{"on":false},"journal":{"quietSeconds":600,"idleMinutes":600}}' > $D/atlas-settings.json
(cd $D; ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid)
node honesty_live_test.js; R=$?
kill $(cat srv.pid) 2>/dev/null; sleep 1
echo "-- server errors:"; grep -iE "TypeError|ReferenceError|Unhandled" $D/server.log | head -5
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/hon_live_vault $D/atlas-settings.json; rm -f config.bak
exit $R
