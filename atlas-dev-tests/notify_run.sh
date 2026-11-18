D=atlas-control-center
cp $D/config.json config.bak; cp config.bak config.bak.json
rm -rf $D/data; mkdir -p $D/data
node -e 'const c=require("./config.bak.json");c.ollamaUrl="http://127.0.0.1:11499";c.port=3111;require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock2.js & MP=$!
(cd $D; node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 1.3
say() { curl -s -X POST localhost:3111/api/send -d "{\"text\":\"$1\"}" >/dev/null; sleep 0.9; }
last() { curl -s localhost:3111/api/history | python3 -c 'import sys,json;m=json.load(sys.stdin)["messages"];print("  ",m[-1]["role"]+":",m[-1]["text"])'; }
echo "== notify, no phone subscribed"; say "notify me"; last
echo "== subscribe a fake phone, then notify"
kill $(cat srv.pid); sleep .4
echo '{"vapid":null,"subs":{"x":{"endpoint":"https://127.0.0.1:9/x","keys":{"p256dh":"BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM","auth":"tBHItJI5svbpez7KI4CCXg"}}}}' > $D/data/push.json
(cd $D; node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 1.3
say "notify me"; last
echo "== reminder in 3 seconds"; say "remind me"; last
sleep 14; echo "after 14s:"; last
echo "== reminder at 8:30 (clock parse)"; say "remind8 me"; last
echo "== ask_user"; say "question for me"; last
curl -s localhost:3111/api/pings | python3 -c 'import sys,json;[print("   ping:",p["text"],p["options"]) for p in json.load(sys.stdin)["pings"]]'
echo "== reminders persisted:"; sleep .4; cat $D/data/reminders.json; echo
kill $(cat srv.pid); sleep .4; kill $MP
echo "-- server log"; cat $D/server.log | grep -v "running at\|Talking"
cp config.bak $D/config.json; rm -rf $D/data
