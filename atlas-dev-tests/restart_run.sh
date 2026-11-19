cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data; mkdir -p $D/data; : > mock12.log
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3121,voicePort:5111,voicePython:"python3"});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock12.js & MP=$!; sleep 0.5
(cd $D; ATLAS_WATCHDOG_HEALTH=http://127.0.0.1:11499/watchdog-health ATLAS_WATCHDOG_EVERY_MS=500 ATLAS_WATCHDOG_GRACE_MS=1500 ATLAS_NET=up ATLAS_VOICE_FAKE=1 node "$PWD/watchdog.js" >server.log 2>&1 & echo $! > ../wd.pid); sleep 3
node restart_test.js
kill $(cat wd.pid) $MP 2>/dev/null; powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$PWD/cleanup.ps1")" >/dev/null 2>&1; sleep 1
echo "-- server log"; grep "Watchdog" $D/server.log | head -12
cp config.bak $D/config.json; rm -rf $D/data $D/server.log
