D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data; rm -f mock3.log
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3112;c.webSearch=true;require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock3.js & MP=$!
(cd $D; ATLAS_TEST_ALLOW_PRIVATE=1 ATLAS_DDG_URL=http://127.0.0.1:4555/html/ node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 1.3
say() { curl -s -X POST localhost:3112/api/send -d "{\"text\":\"$1\"}" >/dev/null; sleep ${2:-1.2}; }
last() { curl -s localhost:3112/api/history | "${TEST_PYTHON:-python3}" -c 'import sys,json;m=json.load(sys.stdin)["messages"];print("  ",m[-1]["role"]+":",m[-1]["text"])'; }
curl -s -N localhost:3112/api/events > events.log & EP=$!; sleep .3
echo "== plain chat"; say "hi"; last
echo "== search"; say "search pizza"; last
echo "== read page"; say "readit"; last
echo "== json-in-text search"; say "textjson"; last
echo "== find restaurant"; say "findit"; last
echo "== loop cap"; say "loop" 3; last
echo "== tools offered per request:"; cat mock3.log
echo "== events (working):"; grep -A1 "event: working" events.log | grep data
kill $EP; kill $(cat srv.pid); sleep .3; kill $MP
echo "-- server log"; grep -v "running at\|Talking" $D/server.log
cp config.bak $D/config.json; rm -rf $D/data
