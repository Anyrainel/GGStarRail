<div align="center">

<img src="public/apple-touch-icon.png" width="84" alt="">

# GGStarRail

English · [简体中文](README.zh-CN.md)

**Which Relics are worth keeping for your next team?**

[Open GGStarRail](https://hsr.ggartifact.com) · [Plan a build](https://hsr.ggartifact.com/builds/configure) · [Try a team](https://hsr.ggartifact.com/team-damage/analysis)

</div>

Those SPD boots you just replaced might let your support act first. GGStarRail helps you find a home for gear you already own in **Honkai: Star Rail**, then see how a swap plays out across a battle.

## Start with one Character

1. Open **Accounts**. Try a public UID for showcase Characters and equipped gear. To include the rest of your inventory, import a [GGScanner export](https://hsr.ggartifact.com/download-scanner) or a [supported JSON file](docs/account-imports.md). Review the preview before applying it.
2. Choose [Cavern Relics and Planar Ornaments](https://hsr.ggartifact.com/builds/configure). Set the main stats and substats you care about. Your choices determine how pieces score.
3. Check [Build Evaluation](https://hsr.ggartifact.com/account-data/evaluation) for missing set bonuses or a weak slot. Try swapping a piece before spending Trailblaze Power on another run.

## What would you like to try next?

| A question aboard the Express | Where to go |
| --- | --- |
| My inventory is full. What can I let go of? | [Relic Triage](https://hsr.ggartifact.com/account-data/triage) groups pieces for review. Double-check lock and discard marks before sending instructions to GGScanner. |
| Is this Link Rope worth rerolling? | [Resources](https://hsr.ggartifact.com/account-data/resources) highlights leveling, synthesis and Variable Dice candidates. An optimistic roll is never guaranteed. |
| Will my team run out of Skill Points? | [Team Analysis](https://hsr.ggartifact.com/team-damage/analysis) shows actions, Energy and Skill Points on a timeline. Optimize Relics or compare Light Cones and Eidolons for the battle you set up. Results depend on the rotation, enemy and supported effects. |
| I’m missing a few achievements. | [Track progress](https://hsr.ggartifact.com/archive/achievements) by hand, even before importing. You can also explore [Currency War](https://hsr.ggartifact.com/archive/currency-war) and [Character Traces](https://hsr.ggartifact.com/archive/characters). |

**Your account data** · Public profiles can’t show unequipped Relics. HoYoLAB and Miyoushe cover the roster and equipped gear and require a cookie for that request. Keep a backup before clearing browser data.

## Helping out

[Found something odd?](https://github.com/Anyrainel/GGStarRail/issues) Tell us what you tried, what you expected and what happened. Include your platform and version if you know them. Crop UIDs and names out of screenshots. Keep account files, cookies, keys and raw logs private.

**Working on a fix?** You can paste this into a coding agent. Please read the changes yourself before submitting.

> Read [AGENTS.md](AGENTS.md) first. Check current main, local changes, related issues and open PRs. Preserve work in progress. A PR can fix several problems. For each one, show who is affected, how you verified it and what changes for them. Keep unrelated cleanup separate.
>
> Add a small regression test or synthetic example. If you can’t reproduce the original report, explain the evidence and compare startup, the affected task and a nearby everyday task before and after on your system. Record your environment, results and anything you couldn’t check.
>
> Test existing saves and imports with synthetic data. Check changed screens in English and Simplified Chinese. Run `npm run check`. Summarize evidence, overlap and remaining risks in a PR draft for human review. Leave releases to the maintainer.

<details>
<summary>Run locally · Node.js 24</summary>

~~~sh
npm ci
npm run data:restore
npm run assets:webp
npm run dev
~~~

The setup verifies the pinned data bundle and prepares images. See [account imports](docs/account-imports.md), [data sources](docs/source-provenance.md) and [deployment](docs/deployment.md).

</details>

---

Made by fans. Unaffiliated with HoYoverse.
