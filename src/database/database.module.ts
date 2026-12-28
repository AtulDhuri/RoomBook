import { DynamicModule, Module } from "@nestjs/common";
import {
  TypeOrmModule,
  TypeOrmModuleAsyncOptions,
  TypeOrmModuleOptions,
} from "@nestjs/typeorm";
import { DataSource, DataSourceOptions } from "typeorm";

import { ValidatedEnvironment } from "../config/app-config";
import { loadValidatedEnvironment } from "../config/env.validation";
import {
  createDataSourceOptions,
  createInitializedDataSource,
  DatabaseConnectionError,
  initializeDataSource,
} from "./data-source";

/**
 * Builds the Nest TypeORM options from the same shared data-source
 * configuration used by the migration and bootstrap CLIs.
 *
 * autoLoadEntities remains false: entities are registered explicitly in the
 * data-source module rather than discovered from runtime metadata. Startup
 * never retries or logs a driver error that could contain connection secrets.
 */
export function createDatabaseModuleOptions(
  validated: ValidatedEnvironment,
): TypeOrmModuleOptions {
  return {
    ...createDataSourceOptions(validated.config),
    autoLoadEntities: false,
    retryAttempts: 1,
    verboseRetryLog: false,
    toRetry: (error: unknown) => !(error instanceof DatabaseConnectionError),
  };
}

/**
 * Builds HTTP TypeORM wiring around the already validated environment.
 *
 * dataSourceFactory initializes the one shared DataSource before Nest opens
 * the HTTP listener, so MySQL connectivity is verified at startup and any
 * driver failure is reduced to a credential-safe error.
 */
export function createDatabaseModuleAsyncOptions(
  validated: ValidatedEnvironment,
): TypeOrmModuleAsyncOptions {
  return {
    useFactory: (): TypeOrmModuleOptions =>
      createDatabaseModuleOptions(validated),
    dataSourceFactory: async (): Promise<DataSource> =>
      createInitializedDataSource(validated.config),
  };
}

/**
 * Default HTTP wiring for consumers that do not pass validated configuration
 * explicitly. The factory validates the environment before the TypeORM data
 * source is created; no environment value is read at module import time.
 */
export const databaseModuleOptions: TypeOrmModuleAsyncOptions = {
  useFactory: (): TypeOrmModuleOptions =>
    createDatabaseModuleOptions(loadValidatedEnvironment()),
  dataSourceFactory: async (
    options?: DataSourceOptions,
  ): Promise<DataSource> => {
    if (!options) {
      throw new DatabaseConnectionError();
    }

    return initializeDataSource(new DataSource(options));
  },
};

@Module({})
export class DatabaseModule {
  /**
   * Allows the HTTP entrypoint to pass its already validated configuration
   * without re-reading environment variables.
   *
   * The module has no static TypeORM import: Nest merges static imports into
   * dynamic modules, and registering a second data source here would open the
   * connection twice (one default and one verified).
   */
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [
        TypeOrmModule.forRootAsync(createDatabaseModuleAsyncOptions(validated)),
      ],
      exports: [TypeOrmModule],
    };
  }

  /** Explicit default wiring for consumers without validated configuration. */
  static registerDefault(): DynamicModule {
    return {
      module: DatabaseModule,
      imports: [TypeOrmModule.forRootAsync(databaseModuleOptions)],
      exports: [TypeOrmModule],
    };
  }
}