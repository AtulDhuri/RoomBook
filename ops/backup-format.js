"use strict";
// Encrypted backup file layout:
//   magic | key length | AES key wrapped with the RSA public key | IV | data | GCM tag
// The machine that makes backups needs only the public key, so it cannot read
// old backups. Restoring needs the private key.
const crypto = require("node:crypto");
const fs = require("node:fs");
const { Transform } = require("node:stream");

const MAGIC = Buffer.from("RBBK1\n");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const OAEP = { padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" };

function encryptor(publicKeyPem) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(IV_BYTES);
  const wrapped = crypto.publicEncrypt({ key: publicKeyPem, ...OAEP }, key);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  const header = Buffer.concat([MAGIC, length, wrapped, iv]);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  let started = false;
  const start = (stream) => {
    if (!started) stream.push(header);
    started = true;
  };
  return new Transform({
    transform(chunk, _encoding, done) {
      start(this);
      done(null, cipher.update(chunk));
    },
    flush(done) {
      start(this);
      this.push(cipher.final());
      done(null, cipher.getAuthTag());
    },
  });
}

/**
 * Returns the source streams of the decrypted content. The GCM tag is checked
 * when the last stream ends, so read it fully once before acting on the data.
 */
function decryptStreams(file, privateKey) {
  const size = fs.statSync(file).size;
  const handle = fs.openSync(file, "r");
  const read = (length, position) => {
    const buffer = Buffer.alloc(length);
    if (fs.readSync(handle, buffer, 0, length, position) !== length) {
      throw new Error("The backup file is truncated.");
    }
    return buffer;
  };
  try {
    const start = read(MAGIC.length + 2, 0);
    if (!start.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error("This is not an encrypted backup file.");
    }
    const keyLength = start.readUInt16BE(MAGIC.length);
    const rest = read(keyLength + IV_BYTES, start.length);
    const header = Buffer.concat([start, rest]);
    const end = size - TAG_BYTES;
    if (end <= header.length) {
      throw new Error("The backup file is truncated.");
    }
    let key;
    try {
      // privateKey is { key: <pem>, passphrase }.
      key = crypto.privateDecrypt({ ...privateKey, ...OAEP }, rest.subarray(0, keyLength));
    } catch {
      throw new Error("The private key or passphrase does not match this backup.");
    }
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, rest.subarray(keyLength));
    decipher.setAAD(header);
    decipher.setAuthTag(read(TAG_BYTES, end));
    return [fs.createReadStream(file, { start: header.length, end: end - 1 }), decipher];
  } finally {
    fs.closeSync(handle);
  }
}

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

module.exports = { decryptStreams, encryptor, sha256 };
