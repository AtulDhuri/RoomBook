import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";

const root = process.cwd();
const roots = ["src", "public", "ops", "views", "test", "scripts"];
const extensions = new Set([".ts", ".js", ".mjs", ".css", ".hbs", ".json", ".ps1"]);
const excludedDirectories = new Set(["node_modules", "dist", "backups", "vendor"]);
const maximumLength = 120;

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (excludedDirectories.has(entry.name)) {
          return [];
        }
        return sourceFiles(path);
      }
      return entry.isFile() && extensions.has(extname(entry.name)) ? [path] : [];
    }),
  );
  return files.flat();
}

const failures = [];
for (const directory of roots) {
  for (const path of await sourceFiles(join(root, directory))) {
    const lines = (await readFile(path, "utf8")).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.length > maximumLength) {
        failures.push(`${relative(root, path)}:${index + 1} (${line.length})`);
      }
    });
  }
}

if (failures.length > 0) {
  process.stderr.write(`Lines exceed ${maximumLength} characters:\n${failures.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`All maintained code lines are at most ${maximumLength} characters.\n`);
}
