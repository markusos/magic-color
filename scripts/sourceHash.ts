/**
 * Content hash of source files, for the stamps that tie a committed artifact to the sources it came
 * from. A caller names what it EXCLUDES, so a new file counts until someone decides otherwise.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Each file under `dir` as a sorted `/`-path from `root`. An `exclude` entry is a file, or a folder with `/`. */
export function filesUnder(dir: string, exclude: readonly string[], root = ROOT): string[] {
  const files: string[] = [];
  const walk = (path: string) => {
    for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue; // .DS_Store and editor files
      const child = `${path}/${entry.name}`;
      if (exclude.includes(entry.isDirectory() ? `${child}/` : child)) continue;
      if (entry.isDirectory()) walk(child);
      else files.push(child);
    }
  };
  walk(dir);
  return files.sort();
}

/** The first 16 hex digits of a SHA-256 over the paths and contents, so a rename counts too. */
export function hashFiles(files: readonly string[], root = ROOT): string {
  const hash = createHash('sha256');
  for (const file of files)
    hash
      .update(`${file}\0`)
      .update(readFileSync(join(root, file)))
      .update('\0');
  return hash.digest('hex').slice(0, 16);
}
