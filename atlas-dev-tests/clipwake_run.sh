cd "$(dirname "$0")"
D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data; rm -f mock4.log
echo "$LINES_JSON" > stt_lines.json
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3117;c.voicePort=5107;c.voicePython=process.env.TEST_PYTHON||"python3";require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
cp $D/atlas-settings.json set.bak 2>/dev/null; echo "{\"desk\":{\"clipFolder\":\"clips_test\"}}" > $D/atlas-settings.json
node mock4.js & MP=$!
(cd $D; ATLAS_CLIP_FAKE=$(node -p "path.resolve(\"../fake_clip.js\")") ATLAS_FAKE_STT_FILE=$PWD/../stt_lines.json ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 2.5
node wake_ui.js; echo "clips saved: $(ls $D/clips_test | grep -c png)"
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
cp config.bak $D/config.json; rm -rf $D/data $D/server.log; rm -f config.bak config.bak.json stt_lines.json
rm -rf $D/clips_test $D/atlas-settings.json; [ -f set.bak ] && mv set.bak $D/atlas-settings.json; true
