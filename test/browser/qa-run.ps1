# Runs the desktop browser QA suite. Start `node test/browser/qa-server.js` first.
# Phones are checked by qa-trial.spec.ts, which emulates them itself.
$out = "$env:TEMP\rb-browser-qa"
$cli = "node_modules/@playwright/test/cli.js"
$config = "test/browser/qa.config.ts"
New-Item -ItemType Directory -Force -Path $out | Out-Null
Remove-Item @(
  "$out\suite.done"
  "$out\problems.jsonl"
  "$out\observations.jsonl"
  "$out\layout.jsonl"
) -ErrorAction SilentlyContinue
$failedProjects = @()
foreach ($project in "desktop-chromium", "firefox", "webkit-desktop", "tablet") {
  $env:QA_REPORT = "$project.json"
  $playwrightArgs = @(
    "test"
    "-c"
    $config
    "qa-workflows"
    "qa-admin"
    "qa-resilience"
    "qa-high"
    "qa-trial"
    "qa-csp"
    "qa-layout"
    "--project=$project"
    "--output=$out\results-$project"
  )
  node $cli @playwrightArgs *> "$out\$project.log"
  if ($LASTEXITCODE -ne 0) {
    $failedProjects += $project
  }
}
if ($failedProjects.Count -gt 0) {
  [Console]::Error.WriteLine("Browser QA failed for: $($failedProjects -join ', '). See $out for logs.")
  exit 1
}
Set-Content "$out\suite.done" "done"
