import { access, chmod, mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";

const keyfilePath = resolve(import.meta.dirname, "../docker/mongo-keyfile");
const key = randomBytes(756).toString("base64");

try {
  await access(keyfilePath);
  await chmod(keyfilePath, 0o400);
  console.log(`[mongo:keyfile] already exists ${keyfilePath}`);
  process.exit(0);
} catch {
  // Create the keyfile below.
}

await mkdir(dirname(keyfilePath), { recursive: true });
await writeFile(keyfilePath, key, { mode: 0o400 });
await chmod(keyfilePath, 0o400);

console.log(`[mongo:keyfile] created ${keyfilePath}`);
