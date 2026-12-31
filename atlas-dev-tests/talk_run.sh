cd "$(dirname "$0")"
D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data; rm -f mock4.log
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3117;c.voicePort=5107;c.voicePython=process.env.TEST_PYTHON||"python3";require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock4.js & MP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 2.2
echo "== status"; curl -s localhost:3117/api/voice/status; echo
echo "== browser"; node talk_ui.js
echo "== model saw spoken-style prompt:"; cat mock4.log
echo "== listen route: empty/oversize"
curl -s -X POST localhost:3117/api/voice/listen --data-binary "x" -H "Content-Type: audio/wav"; echo
head -c 3600000 /dev/zero > big.bin; curl -s -X POST localhost:3117/api/voice/listen --data-binary @big.bin; echo; rm big.bin
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking" $D/server.log
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
