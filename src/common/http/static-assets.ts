import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { NestExpressApplication } from "@nestjs/platform-express";

export const LOCAL_ASSET_PREFIX = "/assets";

export const APPLICATION_SCRIPT_PATH = `${LOCAL_ASSET_PREFIX}/js/app.js`;

export const BOOTSTRAP_VERSION = readInstalledBootstrapVersion();
export const BOOTSTRAP_ASSET_PREFIX = `${LOCAL_ASSET_PREFIX}/vendor/bootstrap/${BOOTSTRAP_VERSION}`;
export const BOOTSTRAP_STYLESHEET_PATH = `${BOOTSTRAP_ASSET_PREFIX}/css/bootstrap.min.css`;
export const BOOTSTRAP_SCRIPT_PATH = `${BOOTSTRAP_ASSET_PREFIX}/js/bootstrap.bundle.min.js`;

/**
 * Serves all browser assets from this origin. Bootstrap is read directly from
 * the installed production dependency so no CDN or frontend build is needed.
 */
export function registerLocalStaticAssets(
  app: NestExpressApplication,
): void {
  const bootstrapDistribution = join(
    dirname(require.resolve("bootstrap/package.json")),
    "dist",
  );

  app.useStaticAssets(bootstrapDistribution, {
    prefix: `${BOOTSTRAP_ASSET_PREFIX}/`,
    index: false,
    redirect: false,
    dotfiles: "ignore",
    fallthrough: true,
    immutable: true,
    maxAge: "365d",
  });

  app.useStaticAssets(resolvePublicAssetDirectory(), {
    prefix: `${LOCAL_ASSET_PREFIX}/`,
    index: false,
    redirect: false,
    dotfiles: "ignore",
    fallthrough: true,
  });
}

function resolvePublicAssetDirectory(): string {
  const compiledAssets = join(__dirname, "..", "..", "public");

  if (existsSync(compiledAssets)) {
    return compiledAssets;
  }

  const sourceAssets = join(__dirname, "..", "..", "..", "public");

  if (existsSync(sourceAssets)) {
    return sourceAssets;
  }

  throw new Error("Local public assets are unavailable.");
}

function readInstalledBootstrapVersion(): string {
  const manifestPath = require.resolve("bootstrap/package.json");
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));

  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !("version" in manifest) ||
    typeof manifest.version !== "string" ||
    !/^[0-9A-Za-z.+-]+$/.test(manifest.version)
  ) {
    throw new Error("The installed Bootstrap version is invalid.");
  }

  return manifest.version;
}