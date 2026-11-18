D=atlas-control-center
cp $D/config.json config.bak
run() { # scenario choice
  rm -rf $D/data
  node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3111;c.simulateScenario="'$1'";c.callPauseMs=30;require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
  (cd $D; node server.js >server.log 2>&1 & echo $! > ../srv.pid)
  node res_test.js $1 $2; RC=$?
  kill $(cat srv.pid) 2>/dev/null; sleep .4
  cat $D/server.log | grep -iv "running at\|talking to"
}
cp config.bak config.bak.json
node mock2.js & MP=$!
run open Confirm; run alt Decline; run full; run nohold Confirm
# tool call path + restart recovery
rm -rf $D/data
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3111;c.simulateScenario="open";c.callPauseMs=30;require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
(cd $D; node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 1.2
echo "== chat tool call"; curl -s -X POST localhost:3111/api/send -d '{"text":"please book Nobu for friday 7:30"}' >/dev/null; sleep 1.2
curl -s localhost:3111/api/history | python3 -c 'import sys,json;[print("  ",m["role"],":",m["text"]) for m in json.load(sys.stdin)["messages"]]'
curl -s localhost:3111/api/reservations | python3 -c 'import sys,json;[print("   res:",r["restaurant"],r["status"],r["partySize"],r["requested"]) for r in json.load(sys.stdin)["reservations"]]'
kill $(cat srv.pid); sleep .4; kill $MP
cp config.bak $D/config.json; rm -rf $D/data; cat $D/config.json
