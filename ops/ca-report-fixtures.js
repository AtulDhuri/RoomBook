"use strict";

/**
 * Creates/removes realistic local data for list and CA-report validation.
 * Refuses production and non-loopback databases.
 *
 * Seed:    node ops/ca-report-fixtures.js --seed
 * Cleanup: node ops/ca-report-fixtures.js --cleanup <manifest.json>
 */
require("../dist/config/load-env");

const path = require("node:path");
const { loadValidatedEnvironment } = require("../dist/config/env.validation");
const { createDataSource } = require("../dist/database/data-source");
const { assertSafeTarget } = require("./ca-report-fixtures.safety");
const { seed } = require("./ca-report-fixtures.seed");
const { cleanup } = require("./ca-report-fixtures.cleanup");

async function main() {
  const validated = loadValidatedEnvironment();
  assertSafeTarget(validated.config);
  const db = createDataSource(validated.config);
  await db.initialize();
  try {
    if (process.argv[2] === "--seed") {
      const result = await seed(db, validated.config);
      const output = {
        marker: result.manifest.marker,
        manifest: path.relative(process.cwd(), result.manifestPath),
        counts: result.manifest.counts,
      };
      process.stdout.write(`${JSON.stringify(output)}\n`);
      return;
    }
    if (process.argv[2] === "--cleanup" && process.argv[3]) {
      const counts = await cleanup(db, validated.config, path.resolve(process.argv[3]));
      process.stdout.write(`${JSON.stringify({ cleaned: true, counts })}\n`);
      return;
    }
    throw new Error("Use --seed or --cleanup <manifest.json>.");
  } finally {
    await db.destroy();
  }
}
main().catch((error) => {
  process.stderr.write(`Fixture operation failed: ${error.message}\n`);
  process.exitCode = 1;
});
