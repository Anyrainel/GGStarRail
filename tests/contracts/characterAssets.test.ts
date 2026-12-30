import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { splitCharacterAsset } from "../../contracts/characterAssets";

it("preserves each released character and every localized pointer in the archive", () => {
  for (const part of ["stats", "en", "zh"]) {
    const name = `characters_${part}.json`;
    const raw = readFileSync(`src/generated/catalog/${name}`, "utf8");
    const [base, roles] = splitCharacterAsset(name, raw);
    if (part === "stats") {
      expect(base.value.length).toBe(roles.length);
      for (const [index, row] of base.value.entries()) {
        expect(row.currency_war).toEqual([]);
        expect(row.id).toBe(roles[index].id);
        row.currency_war = roles[index].currency_war;
      }
      expect(JSON.stringify(base)).toBe(JSON.stringify(JSON.parse(raw)));
    } else {
      expect(
        Object.keys(base).every((k) => !k.includes("/currency_war/"))
      ).toBe(true);
      expect(Object.keys(roles).length).toBeGreaterThan(0);
      expect({ ...base, ...roles }).toEqual(JSON.parse(raw));
    }
  }
});
