import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Plugin } from "vite";

// Partition the verified release at build time. Preserve row indexes because
// localized text uses JSON pointers. Beta additions stay in their own overlay.
export function splitCharacterAsset(name: string, raw: string) {
  const doc = JSON.parse(raw);
  if (name === "characters_stats.json") {
    const roles = doc.value.map(
      (entry: { id: string; currency_war: unknown[] }) => {
        if (!Array.isArray(entry.currency_war))
          throw new Error("Missing Currency Wars variants");
        const row = { id: entry.id, currency_war: entry.currency_war };
        entry.currency_war = [];
        return row;
      }
    );
    return [doc, roles];
  }
  const text = Object.entries(doc);
  const isWar = ([key]: [string, unknown]) => key.includes("/currency_war/");
  return [
    Object.fromEntries(text.filter((item) => !isWar(item))),
    Object.fromEntries(text.filter(isWar)),
  ];
}

export function characterAssets(): Plugin {
  return {
    name: "character-assets",
    apply: "build",
    enforce: "pre",
    async load(id) {
      if (
        this.environment.name !== "client" ||
        !/[/\\]generated[/\\]catalog[/\\]characters_(stats|zh|en)\.json\?url/.test(
          id
        )
      )
        return;
      const [path, query] = id.split("?");
      const war = new URLSearchParams(query).has("war");
      const name = basename(path);
      const parts = splitCharacterAsset(name, await readFile(path, "utf8"));
      const ref = this.emitFile({
        type: "asset",
        name: war ? name.replace("characters_", "character_war_") : name,
        source: JSON.stringify(parts[war ? 1 : 0]),
      });
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`;
    },
  };
}
