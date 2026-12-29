import { parse } from "dotenv";
import { readFileSync } from "node:fs";

/**
 * Environment for the migration CLI. Schema changes use their own account,
 * supplied as DB_MIGRATION_USERNAME and DB_MIGRATION_PASSWORD, optionally from
 * a separate file named by MIGRATION_ENV_FILE that the running application
 * never reads.
 */
export function migrationEnvironment(
  base: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...base,
    ...(base.MIGRATION_ENV_FILE
      ? parse(readFileSync(base.MIGRATION_ENV_FILE))
      : {}),
  };
  const username = env.DB_MIGRATION_USERNAME;
  const password = env.DB_MIGRATION_PASSWORD;

  if (username && password) {
    return { ...env, DB_USERNAME: username, DB_PASSWORD: password };
  }
  if (env.NODE_ENV === "production") {
    throw new Error(
      "DB_MIGRATION_USERNAME and DB_MIGRATION_PASSWORD are required to run migrations in production.",
    );
  }
  return env;
}
