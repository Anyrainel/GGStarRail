<div align="center">

<img src="public/apple-touch-icon.png" width="84" alt="">

# GGStarRail

简体中文 · [English](README.md)

**这双速度鞋，队里还有谁能穿？**

[打开 GGStarRail](https://hsr.ggartifact.com) · [配一套遗器](https://hsr.ggartifact.com/builds/configure) · [试试队伍](https://hsr.ggartifact.com/team-damage/analysis)

</div>

给主力换下来的鞋，可能正好能让辅助抢先出手。GGStarRail 帮你从《崩坏：星穹铁道》的背包里找合适的遗器，再看看换装后整队的行动顺序和伤害会怎么变。

## 从一位角色开始

1. 打开账号面板。想先试试，用 UID 就能查看公开展示的角色和身上装备。要把背包里的散件也算进去，请导入 [GGScanner 导出文件](https://hsr.ggartifact.com/download-scanner)或[其他支持的 JSON 文件](docs/account-imports.md)，核对预览后再确认。
2. [选好隧洞遗器和位面饰品](https://hsr.ggartifact.com/builds/configure)，再选主词条，调一调副词条权重。评分会跟着你的需求走。
3. 到[配装评估](https://hsr.ggartifact.com/account-data/evaluation)看看还差哪个部位、套装效果有没有凑齐。花开拓力再刷一轮之前，不妨先试试手里的散件。

## 今天想解决哪件事？

| 你的问题 | 可以试试 |
| --- | --- |
| 背包又满了，哪些该留？ | 在[遗器整理](https://hsr.ggartifact.com/account-data/triage)里分组查看。把指令交给 GGScanner 前，先逐件核对加锁和弃置标记。 |
| 这根连结绳值得用骰子吗？ | [资源规划](https://hsr.ggartifact.com/account-data/resources)会找出适合强化、合成或用变量骰子重掷的候选。能提升多少，还得看实际结果。 |
| 这队战技点够用吗？ | 到[队伍分析](https://hsr.ggartifact.com/team-damage/analysis)看行动顺序、能量和战技点，优化遗器，或比较换光锥、补星魂的收益。结果取决于敌人、行动安排和已支持的效果。 |
| 只差几个成就，想查漏补缺。 | 无需导入也能[手动记录成就](https://hsr.ggartifact.com/archive/achievements)，还可以查[货币战争](https://hsr.ggartifact.com/archive/currency-war)和[角色行迹](https://hsr.ggartifact.com/archive/characters)。 |

**关于账号资料**　公开展示里看不到没穿戴的遗器。米游社和 HoYoLAB 可以导入角色列表和身上装备，Cookie 仅供本次请求使用。清除浏览器数据前，记得先备份。

## 一起改进

[告诉我们你遇到了什么](https://github.com/Anyrainel/GGStarRail/issues)。说说你做了什么、原本期待什么、实际看到了什么。方便的话，请附上平台和版本。截图请遮住 UID 和昵称，别上传账号文件、Cookie、密钥或原始日志。

**想动手修一修？** 下面这段也可以直接交给编程助手。提交前，请自己看一遍改动。

> 先读 [AGENTS.md](AGENTS.md)，核对最新主分支、本地改动、相关 Issue 和已有 PR，保留进行中的工作。一个 PR 可以解决多个问题。请逐项说明谁会受影响、有什么依据、修好后有什么变化。无关的整理留到下次。
>
> 补一个小型回归测试或虚构示例。若本机无法复现，请说明判断依据，并在同一环境下对比修改前后的启动、相关操作和一项相邻的常用功能。写清测试环境、结果和没能验证的部分。
>
> 用模拟数据检查旧存档和导入文件，在中英文界面核对改动。运行 `npm run check`。把验证结果、剩余风险和可能重叠的工作写进 PR 草稿，交给人复核。发布由维护者负责。

<details>
<summary>在本机运行 · Node.js 24</summary>

~~~sh
npm ci
npm run data:restore
npm run assets:webp
npm run dev
~~~

首次运行时，上面的命令会校验资料包并准备图片。详见[导入说明](docs/account-imports.md)、[资料来源](docs/source-provenance.md)和[部署指南](docs/deployment.md)。

</details>

---

玩家自制工具，与 HoYoverse 无隶属关系。
