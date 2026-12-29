"use strict";
// Creates the backup key pair. Run once, on a machine other than the server:
//   BACKUP_PRIVATE_KEY_PASSPHRASE=... node ops/backup-keys.js <directory>
// Copy only backup-public.pem to the server.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const lib = require("./lib");

lib.main(() => {
  lib.loadEnv();
  const passphrase = lib.required("BACKUP_PRIVATE_KEY_PASSPHRASE");
  if (passphrase.length < 16) {
    throw new Error("BACKUP_PRIVATE_KEY_PASSPHRASE must be at least 16 characters.");
  }
  const target = process.argv[2];
  if (!target) {
    throw new Error("Give the directory for the key pair.");
  }
  const directory = lib.privateDirectory(target);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 4096,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase },
  });
  // "wx" refuses to replace a key that existing backups depend on.
  fs.writeFileSync(path.join(directory, "backup-private.pem"), privateKey, { mode: 0o600, flag: "wx" });
  fs.writeFileSync(path.join(directory, "backup-public.pem"), publicKey, { mode: 0o644, flag: "wx" });
  process.stdout.write(`Key pair written to ${directory}\n`);
});
