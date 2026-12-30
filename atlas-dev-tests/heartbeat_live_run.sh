# LIVE: real Ollama model and the real Composio account, read-only (see heartbeat_live_test.js). The key goes to the server only.
cd "$(dirname "$0")"; D=atlas-control-center
REAL_CFG="$(cd .. && pwd)/atlas-control-center/config.json"
cp $D/config.json config.bak; rm -rf $D/data $D/hb_live_vault; mkdir -p $D/data $D/hb_live_vault/journal
printf '# Atlas open questions\n\n- [ ] What is a good default focus-block length for a freelance web designer? (asked 2026-12-10)\n' > $D/hb_live_vault/journal/open_questions.md
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11434",model:"qwen4:35b-a3b-q4_K_M",port:3136,voicePort:5136,webSearch:true,notesDir:"hb_live_vault"});fs.writeFileSync("'$D'/config.json",JSON.stringify(c))'
printf '{"heartbeat":{"startupDelayMinutes":0,"everyMinutes":600,"quietStart":"00:00","quietEnd":"00:00","skipIfChattedMinutes":0,"allowSessions":false,"maxPingsPerDay":0},"journal":{"quietSeconds":600,"idleMinutes":600}}' > $D/atlas-settings.json
KEY="$(REAL_CFG="$REAL_CFG" node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.env.REAL_CFG,"utf8")).composioApiKey||""))}catch(e){}')"
(cd $D; COMPOSIO_API_KEY="$KEY" ATLAS_HEARTBEAT_CHECK_MS=2000 ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid)
unset KEY
node heartbeat_live_test.js; R=$?
kill $(cat srv.pid) 2>/dev/null; sleep 1
echo "-- server errors:"; grep -iE "TypeError|ReferenceError|Unhandled" $D/server.log | head -5
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/hb_live_vault $D/atlas-settings.json; rm -f config.bak
exit $R
