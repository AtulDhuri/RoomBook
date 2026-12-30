"use strict";

function assertSafeTarget(config) {
  const host = config.database.host.trim().toLowerCase();
  const loopback = host === "localhost" || host === "::1" || /^127\./.test(host);
  if (config.nodeEnv === "production" || !loopback) {
    throw new Error("Fixtures may run only against a non-production loopback database.");
  }
}

module.exports = { assertSafeTarget };
