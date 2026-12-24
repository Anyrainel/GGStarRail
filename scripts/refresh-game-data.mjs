import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    "hoyodata-root": { type: "string" },
    "skip-pull": { type: "boolean" },
    "cached-sources": { type: "boolean" },
    "prepare-assets": { type: "boolean" },
    "dry-run": { type: "boolean" },
  },
});
const site = path.resolve(import.meta.dirname, "..");
const producer = path.resolve(
  values["hoyodata-root"] ?? path.join(site, "../HoyoData")
);
if (!existsSync(path.join(producer, "src/hoyodata/cli.py"))) {
  throw new Error("HoyoData checkout missing. Use --hoyodata-root DIR.");
}
const args = ["run", "hoyodata", "ggstarrail", "--website-root", site];
if (!values["skip-pull"] && !values["cached-sources"]) args.push("--pull");
for (const flag of ["cached-sources", "prepare-assets", "dry-run"]) {
  if (values[flag]) args.push(`--${flag}`);
}
const env = { ...process.env };
delete env.VIRTUAL_ENV;
const result = spawnSync("uv", args, { cwd: producer, env, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
