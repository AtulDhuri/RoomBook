"use strict";
// Shared helpers for the operator scripts. They run with plain Node.js.
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const APP_DIR = path.resolve(__dirname, "..");

/** Settings come from the process environment, then from OPS_ENV_FILE. */
function loadEnv() {
  const file = process.env.OPS_ENV_FILE;
  if (file) {
    require("dotenv").config({ path: file });
  }
  return process.env;
}

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required.`);
  }
  return value;
}

function positive(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") {
    return fallback;
  }
  const number = Number(value);
  if (!(number > 0)) {
    throw new Error(`${name} must be a positive number.`);
  }
  return number;
}

/** An identifier safe to place inside backticks. */
function identifier(value, name) {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(value)) {
    throw new Error(`${name} may contain only letters, digits and underscores.`);
  }
  return value;
}

/** True when the database is on another host than this script. */
function isRemote() {
  const host = required("DB_HOST").trim().toLowerCase();
  return !(host === "localhost" || host === "::1" || /^127\./.test(host));
}

function sslMode() {
  const remote = isRemote();
  const mode = process.env.DB_SSL_MODE || (remote ? "verify_identity" : "required");
  if (!["disabled", "required", "verify_ca", "verify_identity"].includes(mode)) {
    throw new Error("DB_SSL_MODE is not a supported value.");
  }
  // These scripts send passwords and whole dumps, so the server is verified.
  if (remote && !mode.startsWith("verify_")) {
    throw new Error("DB_SSL_MODE must be verify_ca or verify_identity for a database on another host.");
  }
  return mode;
}

/** The configured certificate authority, as PEM text. */
function caCertificate() {
  if (process.env.DB_SSL_CA_CERT) {
    return process.env.DB_SSL_CA_CERT.replace(/\\n/g, "\n");
  }
  return process.env.DB_SSL_CA ? fs.readFileSync(process.env.DB_SSL_CA, "utf8") : undefined;
}

/** Options for a mysql2 connection with the same TLS rules as the application. */
function connectionOptions(user, password, extra = {}) {
  const mode = sslMode();
  const ca = caCertificate();
  const ssl =
    mode === "disabled"
      ? undefined
      : mode === "required"
        ? { rejectUnauthorized: false }
        : { ...(ca ? { ca } : {}), rejectUnauthorized: true, verifyIdentity: mode === "verify_identity" };
  return {
    host: required("DB_HOST"),
    port: positive("DB_PORT", 3306),
    user,
    password,
    ssl,
    ...extra,
  };
}

/**
 * Runs `work` with a private MySQL option file, so the password never appears
 * in a process list, and removes the file afterwards.
 */
async function withOptionFile(user, password, work) {
  if (/[\r\n]/.test(password)) {
    throw new Error("The database password may not contain line breaks.");
  }
  const quote = (value) => `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "rb-opt-"));
  const file = path.join(directory, "client.cnf");
  const mode = sslMode();
  // The MySQL client tools need a CA file to verify a server. Without one
  // configured, use the public authorities that Node.js itself trusts.
  const ca = mode.startsWith("verify_")
    ? (caCertificate() ?? require("node:tls").rootCertificates.join("\n"))
    : undefined;
  const caFile = path.join(directory, "ca.pem");
  const lines = [
    "[client]",
    `host=${quote(required("DB_HOST"))}`,
    `port=${positive("DB_PORT", 3306)}`,
    "protocol=TCP",
    `user=${quote(user)}`,
    `password=${quote(password)}`,
    `ssl-mode=${mode.toUpperCase()}`,
    ...(ca ? [`ssl-ca=${quote(caFile)}`] : []),
  ];
  try {
    if (ca) fs.writeFileSync(caFile, ca, { mode: 0o600 });
    fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });
    return await work(file);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function isInside(parent, child) {
  const relative = path.relative(parent, path.resolve(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Creates a directory only its owner can use. An existing directory that other
 * users can open is refused on systems with POSIX permissions.
 */
function privateDirectory(directory) {
  const resolved = path.resolve(directory);
  if (isInside(APP_DIR, resolved)) {
    throw new Error(`${resolved} is inside the application directory. Choose a place outside it.`);
  }
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, { recursive: true, mode: 0o700 });
    if (process.platform === "win32") {
      // Drop inherited rights; keep this account, SYSTEM and Administrators.
      const user = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
      execFileSync(
        "icacls",
        [resolved, "/inheritance:r", "/grant:r", `${user}:(OI)(CI)F`, "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F"],
        { stdio: "ignore" },
      );
    } else {
      fs.chmodSync(resolved, 0o700);
    }
  } else if (process.platform !== "win32" && (fs.statSync(resolved).mode & 0o077) !== 0) {
    throw new Error(`${resolved} is open to other users. Run: chmod 700 "${resolved}"`);
  }
  return resolved;
}

/** Runs a configured command without a shell. `value` is a JSON array. */
function runCommand(value, replacements, name) {
  let argv;
  try {
    argv = JSON.parse(value);
  } catch {
    argv = undefined;
  }
  if (!Array.isArray(argv) || argv.length === 0 || !argv.every((item) => typeof item === "string")) {
    throw new Error(`${name} must be a JSON array such as ["rsync","-a","{file}","host:/path/"].`);
  }
  const [command, ...args] = argv.map((item) =>
    Object.entries(replacements).reduce((text, [key, to]) => text.split(`{${key}}`).join(to), item),
  );
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore", timeout: 3_600_000 });
    child.on("error", () => reject(new Error(`${name} could not be started.`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${name} exited with code ${code}.`))));
  });
}

/** Removes known secrets before text reaches a log. */
function redact(text) {
  return Object.entries(process.env)
    .filter(([name, value]) => /PASSWORD|PASSPHRASE|SECRET/.test(name) && value && value.length > 3)
    .reduce((result, [, value]) => result.split(value).join("[redacted]"), String(text));
}

/** Runs a script's main function and reports failures without stack traces. */
function main(work) {
  Promise.resolve()
    .then(work)
    .catch((error) => {
      process.stderr.write(`FAILED: ${redact(error.message)}\n`);
      process.exitCode = 1;
    });
}

module.exports = {
  APP_DIR,
  connectionOptions,
  identifier,
  isInside,
  isRemote,
  loadEnv,
  main,
  positive,
  privateDirectory,
  redact,
  required,
  runCommand,
  sslMode,
  withOptionFile,
};
