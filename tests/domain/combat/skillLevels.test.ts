import { describe, expect, it } from "vitest";
import { eidolonLevelBonuses } from "@/domain/combat/kit/skillLevels";

const bonuses = (text: string, eidolon = 3) =>
  eidolonLevelBonuses(
    {
      ranks: [
        { rank: 3, description: { en: { value: text } }, parameters: [] },
      ],
    },
    eidolon
  );

describe("Eidolon ability labels in source sentences", () => {
  it.each([". ", "; ", "\n", "\\n"])(
    "recognizes a generic ability after %j",
    (separator) => {
      const result = bonuses(
        `Skill Lv. +2, up to a maximum of Lv. 15${separator}Talent Lv. +2, up to a maximum of Lv. 15.`
      );
      expect(result.skill).toBe(2);
      expect(result.talent).toBe(2);
      const other = bonuses(
        `Ultimate Lv. +2, up to a maximum of Lv. 15${separator}Skill Lv. +2, up to a maximum of Lv. 15.`
      );
      expect(other.ultimate).toBe(2);
      expect(other.skill).toBe(2);
    }
  );

  it("keeps Memosprite and Elation names separate from generic Skill and Talent", () => {
    const result = bonuses(
      "Memosprite Skill Lv. +1, up to a maximum of Lv. 15. Memosprite Talent Lv. +1, up to a maximum of Lv. 10; Elation Skill Lv. +2, up to a maximum of Lv. 15."
    );
    expect(result).toEqual({
      basic: 0,
      skill: 0,
      ultimate: 0,
      talent: 0,
      memospriteSkill: 1,
      memospriteTalent: 1,
      elationSkill: 2,
    });
  });

  it("recognizes generic and Memosprite talents in the same description without counting either twice", () => {
    const result = bonuses(
      "Memosprite Talent Lv. +1, up to a maximum of Lv. 10. Talent Lv. +2, up to a maximum of Lv. 15."
    );
    expect(result.memospriteTalent).toBe(1);
    expect(result.talent).toBe(2);
  });

  it("retains the Eidolon activation boundary and Chinese-only fallback", () => {
    expect(bonuses("Skill Lv. +2. Talent Lv. +2.", 2).talent).toBe(0);
    const result = eidolonLevelBonuses(
      {
        ranks: [
          {
            rank: 3,
            description: { "zh-CN": { value: "战技等级+2；天赋等级+2" } },
            parameters: [],
          },
        ],
      },
      3
    );
    expect(result.skill).toBe(2);
    expect(result.talent).toBe(2);
  });
});
