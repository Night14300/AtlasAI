cd "$(dirname "$0")"; D=atlas-control-center
cp $D/config.json config.bak; rm -rf $D/data $D/notes_test_vault; mkdir -p $D/data; : > mock8.log; : > fake_composio.log; echo '{}' > fake_state.json
node -e 'const c=JSON.parse(require("fs").readFileSync("config.bak","utf8"));Object.assign(c,{ollamaUrl:"http://127.0.0.1:11499",port:3121,voicePort:5111,voicePython:"python3",webSearch:false,notesDir:"notes_test_vault",weatherApiBase:"http://127.0.0.1:4777/meteo",geocodeApiBase:"http://127.0.0.1:4777/geo",nwsApiBase:"http://127.0.0.1:4777/nws",googleWeatherApiBase:"http://127.0.0.1:4777/google/v1",googleWeatherKey:"GKEY",weatherTickSeconds:2,weatherCheckMinutes:0.02,weatherQuiet:false});require("fs").writeFileSync("'$D'/config.json",JSON.stringify(c))'
node mock8.js & MP=$!; node mock_weather.js & WP=$!; : > weather_mock.log; echo "{}" > weather_scn.json
(cd $D; COMPOSIO_API_KEY=test ATLAS_COMPOSIO_FAKE="$(cd .. && pwd)/fake_composio.js" ATLAS_FAKE_LOG="$(cd .. && pwd)/fake_composio.log" ATLAS_FAKE_STATE="$(cd .. && pwd)/fake_state.json" ATLAS_NET=${NET:-up} ATLAS_VOICE_FAKE=1 node server.js >server.log 2>&1 & echo $! > ../srv.pid); sleep 3
node ${TESTJS:-weather_test.js}
kill $(cat srv.pid) $MP $WP 2>/dev/null; sleep 1
echo "-- server log"; grep -v "running at\|Talking\|^Chat " $D/server.log | head -60
cp config.bak $D/config.json; rm -rf $D/data $D/server.log $D/notes_test_vault
