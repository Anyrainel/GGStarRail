// Both sites ship standalone builds. Refresh the shared pure module and its
// integrity check together. Normal builds never need a sibling checkout.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const destination = resolve(
  process.argv[2] ?? resolve(root, "../GenshinTools")
);
const modulePath = "src/domain/game-account/profilePolicy.ts";
const source = readFileSync(resolve(root, modulePath), "utf8").replaceAll(
  "\r\n",
  "\n"
);
const digest = createHash("sha256").update(source).digest("hex");
const testPath = "tests/contracts/profile-policy.test.ts";
const contract = readFileSync(resolve(root, testPath), "utf8").replace(
  /const digest =\s*"[a-f0-9]{64}";/,
  `const digest =\n  "${digest}";`
);
if (!contract.includes(digest))
  throw new Error("Missing profile policy digest");
const target = JSON.parse(
  readFileSync(resolve(destination, "package.json"), "utf8")
);
if (target.name !== "genshintools")
  throw new Error("Expected GenshinTools checkout");
writeFileSync(resolve(destination, modulePath), source);
for (const site of [root, destination])
  writeFileSync(resolve(site, testPath), contract);
