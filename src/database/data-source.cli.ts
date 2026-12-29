// Load the local .env before validating configuration for the migration CLI.
import "../config/load-env";

import { createDataSourceFromEnvironment } from "./data-source";
import { migrationEnvironment } from "./migration-environment";

/**
 * TypeORM CLI entry point for migration:show, migration:run, and
 * migration:revert.
 *
 * The CLI loads the same validated configuration factory as the HTTP and
 * bootstrap processes. Keeping this instance in a CLI-only file prevents
 * HTTP module imports from reading or validating the environment early.
 */
const dataSource = createDataSourceFromEnvironment(
  migrationEnvironment(process.env),
);

export default dataSource;