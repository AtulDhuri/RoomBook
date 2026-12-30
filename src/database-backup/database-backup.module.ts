import { DynamicModule, Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { CsrfService } from "../auth/csrf.service";
import { ValidatedEnvironment } from "../config/app-config";
import { DatabaseBackupController } from "./database-backup.controller";
import {
  DATABASE_BACKUP_CONFIG,
  DatabaseBackupConfig,
  DatabaseBackupService,
} from "./database-backup.service";

@Module({})
export class DatabaseBackupModule {
  static register(validated: ValidatedEnvironment): DynamicModule {
    return {
      module: DatabaseBackupModule,
      imports: [AuditModule],
      controllers: [DatabaseBackupController],
      providers: [
        DatabaseBackupService,
        CsrfService,
        {
          provide: DATABASE_BACKUP_CONFIG,
          useFactory: (): DatabaseBackupConfig => {
            const database = validated.config.database;
            const backup = validated.config.databaseBackup;
            return Object.freeze({
              host: database.host,
              port: database.port,
              database: database.database,
              username: backup.username,
              password: backup.password,
              sslMode: database.sslMode ?? "disabled",
              sslCaPath: database.sslCaPath,
              sslCaCert: database.sslCaCert,
              executablePath: backup.executablePath,
            });
          },
        },
      ],
    };
  }
}
