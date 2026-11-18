ATLAS DEV TESTS (not part of the shipped app)
This folder sits next to atlas-control-center. Run everything through sandbox.sh in Git Bash:
  bash sandbox.sh                 rebuild ../atlas-test-sandbox from the current app and tests
  bash sandbox.sh cal_run.sh      rebuild, then run one runner there
The sandbox is disposable. It gets sandbox.config.json instead of the real config.json, and never gets data/ or notes/.
Do not run the runners directly from this folder: they expect the app in a subfolder, which only the sandbox has.
Runners: cal_run.sh | gmail_run.sh | emo_run.sh | notes_run.sh | rest_run.sh | weather_run.sh | p_run.sh (set M=<mock> T=<test>)
Mocks: mock8/9/10/11.js (fake Ollama), mock_google.js (port 4999), mock_weather.js (port 4777).
For the *_ui.js tests: run `npm i playwright` and `npx playwright install chromium` in ../atlas-test-sandbox (kept across rebuilds).
Some runners need mocks that are missing from this folder (mock2/3/4/6/7, todo_mock, twilio_sim, hdr) and cannot run yet.
