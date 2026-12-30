import { Inject, Injectable } from "@nestjs/common";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { DatabaseSslMode } from "../config/app-config";

export const DATABASE_BACKUP_CONFIG = Symbol("DATABASE_BACKUP_CONFIG");

export interface DatabaseBackupConfig {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly username: string;
  readonly password: string;
  readonly sslMode: DatabaseSslMode;
  readonly sslCaPath?: string;
  readonly sslCaCert?: string;
  readonly executablePath: string;
}

export interface DatabaseBackupArtifact {
  readonly path: string;
  readonly filename: string;
  readonly bytes: number;
  dispose(): Promise<void>;
}

export class DatabaseBackupError extends Error {
  constructor() {
    super("The database backup could not be created.");
    this.name = "DatabaseBackupError";
  }
}

const BACKUP_TIMEOUT_MS = 10 * 60 * 1000;
const DUMP_TAIL_BYTES = 1_000;

function optionValue(value: string): string {
  if (/\r|\n/.test(value)) throw new DatabaseBackupError();
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function backupFilename(now: Date): string {
  const stamp = now.toISOString().replace(/[-:.]/g, "");
  return `room-booking-backup-${stamp}.sql.gz`;
}

@Injectable()
export class DatabaseBackupService {
  private busy = false;

  constructor(
    @Inject(DATABASE_BACKUP_CONFIG)
    private readonly config: DatabaseBackupConfig,
  ) {}

  isBusy(): boolean {
    return this.busy;
  }

  async create(): Promise<DatabaseBackupArtifact> {
    if (this.busy) throw new DatabaseBackupError();
    this.busy = true;

    let directory: string;
    try {
      directory = await mkdtemp(join(tmpdir(), "room-booking-web-backup-"));
    } catch {
      this.busy = false;
      throw new DatabaseBackupError();
    }
    const optionFile = join(directory, "client.cnf");
    const caFile = join(directory, "ca.pem");
    const output = join(directory, "backup.sql.gz");

    try {
      const sslMode = this.config.sslMode.toUpperCase();
      let caPath = this.config.sslCaPath;
      if (this.config.sslCaCert) {
        await writeFile(caFile, this.config.sslCaCert, { mode: 0o600 });
        caPath = caFile;
      }
      const lines = [
        "[client]",
        `host=${optionValue(this.config.host)}`,
        `port=${this.config.port}`,
        "protocol=TCP",
        `user=${optionValue(this.config.username)}`,
        `password=${optionValue(this.config.password)}`,
        `ssl-mode=${sslMode}`,
        ...(caPath ? [`ssl-ca=${optionValue(caPath)}`] : []),
      ];
      await writeFile(optionFile, `${lines.join("\n")}\n`, { mode: 0o600 });

      let tail = "";
      let timedOut = false;
      const child = spawn(
        this.config.executablePath,
        [
          `--defaults-extra-file=${optionFile}`,
          "--single-transaction",
          "--quick",
          "--hex-blob",
          "--triggers",
          "--no-tablespaces",
          "--set-gtid-purged=OFF",
          "--default-character-set=utf8mb4",
          this.config.database,
        ],
        { stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
      );

      // Drain stderr without retaining tool output, which may reveal database details.
      child.stderr.resume();
      const watch = new PassThrough();
      watch.on("data", (chunk: Buffer) => {
        tail = (tail + chunk.toString("utf8")).slice(-DUMP_TAIL_BYTES);
      });
      const timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, BACKUP_TIMEOUT_MS);

      const exit = new Promise<number | null>((resolve) => {
        child.once("error", () => resolve(null));
        child.once("close", (code) => resolve(code));
      });

      let streamFailed = false;
      const written = pipeline(child.stdout, watch, createGzip(), createWriteStream(output, { mode: 0o600 })).catch(
        () => {
          streamFailed = true;
          child.kill();
        },
      );
      const [code] = await Promise.all([exit, written]);
      clearTimeout(timeout);

      if (timedOut || streamFailed || code !== 0 || !tail.includes("-- Dump completed")) {
        throw new DatabaseBackupError();
      }

      const details = await stat(output);
      if (!details.isFile() || details.size === 0) throw new DatabaseBackupError();

      let disposed = false;
      return {
        path: output,
        filename: backupFilename(new Date()),
        bytes: details.size,
        dispose: async () => {
          if (disposed) return;
          disposed = true;
          await rm(directory, { recursive: true, force: true });
          this.busy = false;
        },
      };
    } catch {
      await rm(directory, { recursive: true, force: true });
      this.busy = false;
      throw new DatabaseBackupError();
    }
  }
}
