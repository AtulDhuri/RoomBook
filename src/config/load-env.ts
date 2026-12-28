import { config } from "dotenv";

/**
 * Loads the local `.env` file into process.env before configuration
 * validation.
 *
 * - Existing process environment values always take precedence; `.env` only
 *   supplies values that are not already set.
 * - No setting name or value is logged here.
 * - The file is optional: production deployments may provide the environment
 *   directly, and dotenv silently does nothing when `.env` is absent.
 *
 * This module is imported only by the three process entry points (HTTP,
 * migration CLI, and bootstrap CLI) so ordinary module imports and tests do
 * not mutate the process environment.
 */
config();

export {};