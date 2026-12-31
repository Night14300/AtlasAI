cd "$(dirname "$0")"
D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3116;c.voicePort=5105;c.voicePython=process.env.TEST_PYTHON||"python3";require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
mkdir -p $D/voice
node mock2.js & MP=$!
(cd $D; ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 2.2
echo "== status"; curl -s localhost:3116/api/voice/status; echo
echo "== say (dirty text)"
curl -s -D hdr.txt -o out.wav -X POST localhost:3116/api/voice/say -d '{"text":"[state:happy] **Hello** there, see https://example.com now! 😀"}'; head -3 hdr.txt | tr -d '\r'; grep -i "x-gen\|content-type" hdr.txt | tr -d '\r'; head -c 4 out.wav; echo " size:" $(stat -c %s out.wav)
echo "== empty text"; curl -s -X POST localhost:3116/api/voice/say -d '{"text":"  [state:neutral]  "}'; echo
echo "== config bad voice"; curl -s -X POST localhost:3116/api/voice/config -d '{"voice":"../../x"}'; echo
echo "== config bad speed"; curl -s -X POST localhost:3116/api/voice/config -d '{"speed":3}'; echo
echo "== config good"; curl -s -X POST localhost:3116/api/voice/config -d '{"voice":"am_adam","speed":1.1}'; echo
echo "== browser test"; node voice_ui.js
echo "== voice process alive?"; ps aux | grep "[v]oice_server" | wc -l
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
echo "== voice process after server stop:"; ps aux | grep "[v]oice_server" | wc -l
echo "-- server log"; grep -v "running at\|Talking" $D/server.log; echo "-- voice log"; cat $D/data/voice.log 2>/dev/null | head -5
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
