# LIVE: real Ollama model and the real Composio account (read-only). The key is passed to the server process only, never printed.
cd "$(dirname "$0")"; D=atlas-control-center
REAL_CFG="$(cd .. && pwd)/atlas-control-center/config.json"
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11434",model:"qwen4:35b-a3b-q4_K_M",port:3122,voicePort:5122,webSearch:false,notesDir:"notes_test_vault"});fs.writeFileSync("'$D'/config.json",JSON.stringify(c))'
printf '{"integrations":{"'$SVC'":"composio"}}' > $D/atlas-settings.json; cp ../atlas-control-center/tier-overrides.json $D/tier-overrides.json 2>/dev/null
KEY="$(REAL_CFG="$REAL_CFG" node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.env.REAL_CFG,"utf8")).composioApiKey||""))}catch(e){}')"
(cd $D; COMPOSIO_API_KEY="$KEY" ATLAS_DEBUG_CHAT=1 ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 4
COMPOSIO_API_KEY="$KEY" SVC=$SVC node composio_switch_test.js
unset KEY; kill $(cat srv.pid) 2>/dev/null; sleep 1
grep -c "DEBUG round" $D/server.log; cp $D/server.log switch_$SVC.log
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/notes_test_vault $D/atlas-settings.json
