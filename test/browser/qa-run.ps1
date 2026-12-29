# Runs the desktop browser QA suite. Start `node test/browser/qa-server.js` first.
# Phones are checked by qa-trial.spec.ts, which emulates them itself.
$out = "$env:TEMP\rb-browser-qa"
$cli = "node_modules/@playwright/test/cli.js"
$config = "test/browser/qa.config.ts"
Remove-Item "$out\suite.done", "$out\problems.jsonl", "$out\observations.jsonl", "$out\layout.jsonl" -ErrorAction SilentlyContinue
foreach ($project in "desktop-chromium", "firefox", "webkit-desktop", "tablet") {
  $env:QA_REPORT = "$project.json"
  node $cli test -c $config qa-workflows qa-admin qa-resilience qa-high qa-trial qa-csp qa-layout --project=$project --output="$out\results-$project" *> "$out\$project.log"
}
Set-Content "$out\suite.done" "done"
