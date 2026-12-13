# LIVE: the Connections panel against the real Composio account (read-only; connect requests are intercepted by the test).
cd "$(dirname "$0")"; D=atlas-control-center
REAL_CFG="$(cd .. && pwd)/atlas-control-center/config.json"
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data
node -e 'const fs=require("fs");const c=JSON.parse(fs.readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3122,voicePort:5122,webSearch:false,notesDir:"notes_test_vault"});fs.writeFileSync("'$D'/config.json",JSON.stringify(c))'
KEY="$(REAL_CFG="$REAL_CFG" node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.env.REAL_CFG,"utf8")).composioApiKey||""))}catch(e){}')"
start() { (cd $D; COMPOSIO_API_KEY="$KEY" ATLAS_TEST_EXPIRED="$1" ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >>server.log 2>&1 & echo $! > ../srv.pid); sleep 4; }
start ""; PHASE=normal node conn_ui.js; kill $(cat srv.pid) 2>/dev/null; sleep 2
start "gmail"; PHASE=expired node conn_ui.js; kill $(cat srv.pid) 2>/dev/null; sleep 2
start ""; sleep 6; node -e 'const h=JSON.parse(require("fs").readFileSync("'$D'/data/composio-health.json","utf8"));console.log((Object.keys(h.warned).length===0?"PASS":"FAIL")+" [recovered] the warning resets once Gmail works again | "+JSON.stringify(h.warned))'
kill $(cat srv.pid) 2>/dev/null; sleep 1; unset KEY
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/notes_test_vault
