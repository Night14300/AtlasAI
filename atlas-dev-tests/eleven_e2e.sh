cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data; mkdir -p $D/data; : > mock_eleven.log
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{port:3121,voicePort:5111,voicePython:"python3",webSearch:false,elevenLabsBase:"http://127.0.0.1:4888",elevenLabsKey:"GOODKEY",elevenLabsVoiceId:"VOICE123"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock_eleven.js & MP=$!
(cd $D; ATLAS_NET=up ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 4
S=http://127.0.0.1:3121
echo "status:"; curl -s $S/api/voice/status; echo
curl -s -o a.wav -w "say1 %{http_code} %{content_type} %{size_download}\n" -XPOST $S/api/voice/say -H 'content-type: application/json' -d '{"text":"Hello Quinn"}'
curl -s -XPOST localhost:4888/_mode -d quota >/dev/null
curl -s -o b.wav -w "say2 (quota, falls back) %{http_code} %{content_type} %{size_download}\n" -XPOST $S/api/voice/say -H 'content-type: application/json' -d '{"text":"Hello again"}'
echo "status after:"; curl -s $S/api/voice/status; echo
grep -c "text-to-speech" mock_eleven.log
kill $(cat srv.pid) $MP 2>/dev/null; sleep 1
cp config.bak $D/config.json; rm -rf $D/data $D/server.log a.wav b.wav
