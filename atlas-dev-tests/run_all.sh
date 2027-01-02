#!/usr/bin/env bash
# Runs every suite inside the sandbox and prints one verdict line each. Start it with:  bash sandbox.sh run_all.sh
# Optional: pass words to run only suites whose name contains one of them, e.g.  bash sandbox.sh run_all.sh call voice
cd "$(dirname "$0")"
mkdir -p results; passed=0; failed=0; nochecks=0
cleanup() { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$PWD/cleanup.ps1")" >/dev/null 2>&1; }

# suite  runner  seconds  text-that-proves-it-worked (for runners that only print)  [VAR=value ...]
suite() {
  local name=$1 runner=$2 secs=$3 want=$4; shift 4
  if [ ${#ONLY[@]} -gt 0 ]; then local hit=; for w in "${ONLY[@]}"; do [[ $name == *$w* ]] && hit=1; done; [ -n "$hit" ] || return 0; fi
  local out="results/$name.txt"
  env "$@" timeout "$secs" bash "./$runner" >"$out" 2>&1; local rc=$?
  cleanup
  local p f; p=$(grep -cE '^ *(PASS[[:space:]]|PASS$|ok[[:space:]]|ok$|ALL PASS)' "$out"); f=$(grep -cE '^ *(FAIL\b|ERROR\b|not ok)' "$out")
  local crash; crash=$(grep -cE 'Cannot find module|TimeoutError|Timeout [0-9]+ms exceeded|UnhandledPromiseRejection|^Error: ' "$out")
  local verdict
  if [ "$rc" = 124 ]; then verdict="FAILED (timed out)"
  elif [ "$f" -gt 0 ] || [ "$crash" -gt 0 ]; then verdict="FAILED"
  elif [ -n "$want" ] && ! grep -qE "$want" "$out"; then verdict="FAILED (expected output missing)"
  elif [ "$p" -gt 0 ] || [ -n "$want" ]; then verdict="passed"
  else verdict="NO CHECKS"; fi
  case "$verdict" in passed) passed=$((passed+1));; "NO CHECKS") nochecks=$((nochecks+1));; *) failed=$((failed+1));; esac
  printf '%-16s %-34s %s ok, %s failed\n' "$name" "$verdict" "$p" "$f"
}
ONLY=("$@")
cleanup

suite training       training_run.sh  180 ''
suite nightly        nightly_run.sh   300 ''
suite ws-unit        ws_unit_run.sh    60 ''
suite code-flow      code_flow_run.sh 300 ''
suite cad-flow       cad_flow_run.sh  300 ''
suite mind           mind_run.sh      300 ''
suite email-tab      mailtab_run.sh   180 ''
suite email-tab-ui   mailtab_ui_run.sh 180 ''
suite tiers          tiers_run.sh      60 ''
suite gateway        gateway_run.sh    60 ''
suite journal        journal_run.sh    180 ''
suite heartbeat      heartbeat_run.sh  240 ''
suite ask-gate       gate_run.sh       180 ''
suite trust          trust_run.sh      180 ''
suite desk           desk_run.sh       200 ''
suite live           live_run.sh       110 ''
suite robot          robot_run.sh     110 ''
suite deskkeys       keys_run.sh       70 "all passed"
suite honesty        honesty_run.sh    180 ''
suite safeguards     safeguards_run.sh 240 ''
suite phone-dot      phone_dot_ui_run.sh 120 ''
suite glasses        glasses_run.sh    120 ''
suite mission        mission_run.sh    180 ''
suite views-ui       views_ui_run.sh   180 ''
suite stack          stack_run.sh     120 ''
suite bpm            bpm_run.sh        120 ''
suite copilot        copilot_run.sh    240 ''
suite copilot-ui     copilot_ui_run.sh 240 ''
suite notes          notes_run.sh     120 ''
suite notes-ui       notes_ui_run.sh  120 ''
suite weather        weather_run.sh   120 '' TESTJS=weather_test.js
suite pages          pages_run.sh     120 ''
suite emotions       emo_run.sh       120 ''
suite personality    p_run.sh         120 '' M=mock10.js T=p_test.js
suite elevenlabs     eleven_e2e.sh    120 'say1 200'
suite call-out       call_run.sh      120 ''
suite call-in        in_run.sh        120 ''
suite call-restaurant restaurant_run.sh 420 ''
suite models         models_run.sh    120 ''
suite models-ui      models_ui_run.sh 120 'tray cleared after send: true'
suite header         hdr_run.sh       120 ''
suite updating-ui    upd_run.sh       120 ''
suite notif-manager triage_run.sh    120 ''
suite notif-ui      triage_run.sh    120 '' TESTJS=triage_ui.js
suite restart       restart_run.sh   120 ''
suite power         power_run.sh     200 ''
suite hud           hud_run.sh       200 ''
suite brain         brain_run.sh     200 ''
suite asides        asides_run.sh     60 ''
suite home          home_run.sh      200 ''
suite hub           hub_run.sh       200 ''
suite hub-server    hub_srv_run.sh   240 ''
suite hub-spotify   hub_spotify_run.sh 240 ''
suite glasses-app   glassesapp_run.sh 200 ''
suite glasses-page  glassespage_run.sh 260 ''
suite sandbox       sandbox_run.sh   300 ''
suite sandbox-own    sandbox_own_run.sh 220 ''
suite sandbox-design sandbox_design_run.sh 120 ''
suite direct        direct_run.sh    240 ''
suite goodnight     goodnight_run.sh 110 ''
suite reservations   res_run.sh       180 'final: booked'
suite notify         notify_run.sh    120 'ping: Pizza tonight'
suite voice          voice_run.sh     120 'say clicks -> requests: [1-9]'
suite talk           talk_run.sh      120 '/api/voice/listen'
suite wake           wake_run.sh      120 'sent: \[.+\]' 'LINES_JSON=["hey atlas what time is it","what time is it"]'
suite clipwake       clipwake_run.sh  120 'clips saved: 1' 'LINES_JSON=["Atlas, clip that.","what time is it"]'
suite web            web_run.sh       120 'From the web: .*Tony'
suite find-restaurant find_run.sh      60 '312\) 555-0142'
suite real-call-gate off_run.sh        60 'awaiting|switched off|Real calls'
suite morning        weather_run.sh   120 '' TESTJS=morning_test.js MORNING=1
suite morning-ui     weather_run.sh   120 '' TESTJS=morning_ui.js MORNING=1
suite weather-ui     weather_run.sh   120 '' TESTJS=weather_ui.js
suite sessions       p_run.sh         180 '' M=mock11.js T=s_test.js
suite sessions-ui    p_run.sh         180 '' M=mock11.js T=s_ui.js
suite personality2   p_run.sh         120 '' M=mock10.js T=p2_test.js
suite personality-ui p_run.sh         120 '' M=mock10.js T=p_ui.js
suite ratings-ui     p_run.sh         120 '' M=mock10.js T=r_ui.js
suite rest-mode-ui   p_run.sh         120 '' M=mock9.js T=rest9_ui.js
suite full-steps     p_run.sh         240 '' M=mock13.js T=full_rounds_test.js
suite ui-limp        rest_run.sh      120 '' UI=limp_ui.js NET=down
suite ui-limp2       rest_run.sh      120 '' UI=limp2_ui.js NET=down
for ui in rest_ui hud_ui full_ui style_ui pair_ui pair2_ui pages_ui emo_ui holo_test holo2_test; do suite "ui-$ui" rest_run.sh 120 '' "UI=$ui.js"; done

echo; echo "Suites passed: $passed   failed: $failed   ran with no checks: $nochecks   (full output in atlas-test-sandbox/results)"
[ "$failed" -eq 0 ]
