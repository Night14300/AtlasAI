ATLAS DEV TESTS (not part of the shipped app)
This folder sits next to atlas-control-center. Run everything through sandbox.sh in Git Bash:
  bash sandbox.sh                 rebuild ../atlas-test-sandbox from the current app and tests
  bash sandbox.sh cal_run.sh      rebuild, then run one runner there
  bash sandbox.sh run_all.sh      rebuild, then run every suite and print a verdict for each (add words to filter: run_all.sh call voice)
Full output of run_all.sh goes to ../atlas-test-sandbox/results.
The sandbox is disposable. It gets sandbox.config.json instead of the real config.json, and never gets data/ or notes/.
Do not run the runners directly from this folder: they expect the app in a subfolder, which only the sandbox has.
Mocks: mock8/9/10/11.js, mock_google.js (4999), mock_weather.js (4777), mock_eleven.js.
Rebuilt from how the tests and app use them, because the originals were lost: mock2/3/4/6/7.js (on mock_base.js), twilio_sim.js (4666, 4667), todo_mock.js (4888), hdr.js.
make_fixtures.js creates the sample uploads and fake microphone audio during each rebuild.
Playwright lives in ../atlas-test-sandbox/node_modules and survives rebuilds. If it is gone: run `npm i --no-save playwright` and `npx playwright install chromium` there.
Not wired in: ui_test.js, resume_test.js, off_ui.js, fix_test.js, and sw_test.js. Do not run sw_test.js as it stands: it targets port 3000, the live Atlas.
