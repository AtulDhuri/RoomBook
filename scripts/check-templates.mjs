import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import Handlebars from "handlebars";

const root = process.cwd();
const viewsDirectory = join(root, "views");

async function templateFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? templateFiles(path) : extname(entry.name) === ".hbs" ? [path] : [];
    }),
  );
  return nested.flat();
}

const failures = [];
for (const path of await templateFiles(viewsDirectory)) {
  try {
    Handlebars.precompile(await readFile(path, "utf8"));
  } catch (error) {
    failures.push(`${relative(root, path)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length > 0) {
  process.stderr.write(`Template syntax check failed:\n${failures.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Handlebars template syntax is valid.\n");
}
