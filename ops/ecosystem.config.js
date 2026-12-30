"use strict";
// Supervision with PM2 (free, runs on Linux, Windows and macOS):
//   APP_ENV_FILE=/path/app.env OPS_ENV_FILE=/path/backup.env pm2 start ops/ecosystem.config.js
// Any other supervisor works: restart the process whenever it exits.
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const restart = {
  cwd: root,
  autorestart: true,
  // Waits longer after each quick failure, so a database outage does not spin.
  exp_backoff_restart_delay: 500,
  min_uptime: "10s",
  kill_timeout: 10000,
};

module.exports = {
  apps: [
    { name: "room-booking", script: "dist/main.js", env: { APP_ENV_FILE: process.env.APP_ENV_FILE }, ...restart },
    {
      name: "room-booking-backup",
      script: "ops/backup-scheduler.js",
      env: { OPS_ENV_FILE: process.env.OPS_ENV_FILE },
      ...restart,
    },
  ],
};
