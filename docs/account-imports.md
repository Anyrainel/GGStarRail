# Account imports

Achievement tracking also works before any account import. The workspace stores
that manual progress in `localAchievementCompletion`; account imports and merges
continue to use the selected account's own achievement completion. Anonymous
progress is preserved separately rather than assigned to an unverified account.
Workspace backups include both, build-only imports leave both untouched, and
clearing the workspace clears both.

The account-import contracts in this repository were checked against current
upstream implementations and deployed HSR web clients on 2026-09-02. Every
source is normalized into `AccountSnapshot` v5 before the review screen and
the same source-aware merge boundary is used by scoring, filters, build
recommendations, and triage.

## Coverage hierarchy

No website source is presented as a complete HSR inventory:

1. A public UID import reads only the Characters displayed in a profile and
   their equipped Light Cones and Relics. Enka raw is primary and MiHoMo raw is
   the independent failover.
2. HoYoLAB or 米游社 Battle Chronicle can return the signed-in account's
   Character roster and each Character's equipped gear. It does not return
   unequipped Light Cones or Relics.
3. Complete inventory coverage requires an explicitly complete scanner or
   packet-capture export. Reliquary packet capture is the preferred full-data
   source and Kel/HSR-Scanner OCR is the fallback when capture is unavailable.
   A source that reports unknown or partial coverage is never promoted to
   complete by GGStarRail.

Partial imports merge by stable source identity and visible equipped-item
identity. They do not delete richer locally imported inventory when a showcase
or Battle Chronicle response omits it. Empty or private showcase data remains
a valid partial result, distinct from a missing UID, rate limit, or upstream
failure.

Import review resolves account identity before writing. An empty workspace is
replaced directly, the same UID can merge, and a different UID requires an
explicit replacement confirmation. If either side has no UID, the identity is
unknown and the user must deliberately choose merge-as-the-same-account or a
confirmed replacement. This prevents UID-less demo or scanner data from being
silently mixed with a known account.

## Public UID

The browser calls the local Worker using only
`GET /api/enka/uid/{nine-digit-uid}`. The Worker allowlists that path, sends an
identifying user agent to Enka, preserves the raw payload and TTL, and can fall
back to MiHoMo raw without treating its DTO as an Enka response. There is no
force-refresh control and no claimed fixed request quota. Upstream 429 and
failure states remain actionable result codes.

Contract evidence:

- Enka HSR API policy and raw response:
  <https://github.com/EnkaNetwork/API-docs/blob/88d341fa734bc0554d62114775afc2b6696fc19c/api.md>
- current TypeScript provider behavior and raw normalization:
  <https://github.com/yuko1101/starrail.js/blob/792648b17909fdc1a9ae0de67040ae197d3b60f3/src/client/StarRail.ts>
  and
  <https://github.com/yuko1101/starrail.js/blob/792648b17909fdc1a9ae0de67040ae197d3b60f3/src/models/StarRailUser.ts>
- MiHoMo raw contract:
  <https://github.com/Mar-7th/March7th-Docs/blob/8240dd3b482048b94f30db51845ffd581fd3bac0/docs/en/api/raw.md>

These providers are reverse-engineered community services, not an official
arbitrary-UID HoYoverse API.

## Battle Chronicle credentials

The normal UI accepts a raw Cookie for one request. The provider also accepts
an explicit allowlist of the modern v2 fields: `cookie_token_v2`,
`account_mid_v2`, `account_id_v2`, `ltoken_v2`, `ltmid_v2`, and `ltuid_v2`.
The local Worker extracts only these names from raw input and sends only those
allowlisted pairs upstream. Global HoYoLAB additionally requires a device ID
and device fingerprint. CN 米游社 uses only Cookie credentials; device inputs
are not collected or forwarded for the ordinary web request.

Global and CN contracts are deliberately separate:

- Global web primary:
  `https://sg-act-public-api.hoyolab.com/event/game_record/hkrpg/api/avatar/info`
- CN web primary:
  `https://api-takumi-record.mihoyo.com/game_record/hkrpg/api/avatar/info`

Both use `role_id`, the UID-derived server, and `need_wiki=true`. Each request
uses its region's current browser fingerprint and DS1 salt; the CN browser
contract is not mixed with the embedded-app `/app` route or DS2 signing.
Fingerprint values are isolated so that an upstream change can be updated
without changing canonical account data.

The browser fingerprints checked against the deployed 2026-11-07 bundles are
documented in [the upstream audit](audits/hoyolab-upstream-2026-11-07.md):

- Global: `x-rpc-client_type: 5`, `x-rpc-app_version: 1.5.0`,
  `x-rpc-platform: 4`, language and device headers, and DS1 salt
  `6s25p5ox5y14umn1p61aqyyvbvvl3lrt`.
- CN: `x-rpc-client_type: 5`, `x-rpc-app_version: 2.3.0`, DS1 salt
  `h8w582wxwgqvahcdkpvdhbh2w9casgfl`, `x-rpc-page` prefixed by
  `v4.6.0`, the `#/rpg/role` page hash for the `avatar/info` request, and the
  deployed spelling `x-rpc-tool_verison: v4.6.0`.
  Platform, language and device headers from the embedded-app branch are not
  added to this web request.

DS1 uses epoch seconds `t`, a six-character random nonce `r` drawn from
`ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678`, and
`MD5("salt=<salt>&t=<t>&r=<r>")`, serialized as `t,r,digest`. These public
compatibility constants are not authentication secrets. UID prefix mapping is
`1/2 -> prod_gf_cn`, `5 -> prod_qd_cn`, `6 -> prod_official_usa`,
`7 -> prod_official_eur`, `8 -> prod_official_asia`, and
`9 -> prod_official_cht`.

Current deployed web bundles still emit DS headers. Authenticated success,
the smallest sufficient cookie set, and DS-omission tolerance were not live
verified because no user-authorized credential was used during development.
The UI and import receipt retain that limitation instead of claiming a tested
live login.

Global retcodes 10034 and 10035, CN retcode 10035, and both regions' 5003 / 1034
are surfaced as an interactive verification requirement. Retcode 10041 is treated as a hard
risk/forbidden state. GGStarRail does not automate Geetest solving; the user
must complete verification in HoYoLAB or 米游社 and retry.
Authentication errors include -100 / 10001 / 10103; rate-limit responses include
-110 / 1028 / 10101. Retcode -10001 denotes an incompatible/malformed request,
not expired credentials.

Contract evidence:

- first-party Global page:
  <https://act.hoyolab.com/app/community-game-records-sea/rpg/index.html?bbs_presentation_style=fullscreen&bbs_auth_required=true#/hsr>
- first-party CN page:
  <https://webstatic.mihoyo.com/app/community-game-records/rpg/index.html>
- maintained response models and error behavior:
  <https://github.com/seriaati/genshin.py/blob/20d9179ce415da20139185b4e976080f7dc35afd/genshin/models/starrail/chronicle/characters.py>
- current CN signing corroboration:
  <https://github.com/PaiGramTeam/SIMNet/blob/eae122be380a0660ed2ab5fe453d63aca641cf7f/simnet/utils/ds.py>

## Scanner files and manager instructions

Current GGScanner capture and screenshot exports follow `docs/HSR_EXPORT.md`
at GGScanner revision `4e4bc88`: HSR-Scanner format v4, `source: "HSR-Scanner"`,
`build: "v1.2.0"`, and a `generator` object retaining the historical `GOODScanner` producer identifier. Both use
the same adapter as third-party v4 imports. The import receipt records the
actual generator and capture revision. Synthetic `_uid` values are not stable
item identities. Explicit section coverage is retained; absent coverage remains
unknown. Unknown extension fields are ignored after the credential guard.

The optional `achievements` array contains sorted unique public completed IDs,
validated against the reference catalog. Omission preserves completion during
merge; a present array, including `[]`, replaces completion. V4 does not supply
the older v3 capture-evidence object, so the importer does not invent it.
Optional OCR skills, traces, and memosprite levels are imported when present
and mapped to catalog trace point IDs; `ability_version` is not required.
Trailblazer metadata is accepted, while Character identity and Path continue to
come from each public Character ID.

## Character Trace records

`Character.traces` maps catalog trace point IDs (`${characterId}${suffix}`) to
levels for every source. Ability suffixes are `001` Basic ATK, `002` Skill,
`003` Ultimate, `004` Talent, `007` Technique, `301`/`302` Memosprite
Skill/Talent, and `420` Elation Skill; their values are base levels without
Eidolon bonuses. Bonus Abilities use `101`–`103` and Stat Bonuses `201`–`210`,
holding 1 when unlocked and 0 when the source reports them locked. A missing
key means the source did not report that node. `src/domain/game-account/traces.ts`
owns this vocabulary.

Account snapshots v1–v3 accepted arbitrary keys, and the interoperable v4
adapter stored `skill:*`, `memosprite:*`, `trace:*`, and `source:*` keys.
Snapshot v5 accepts only point IDs and optionally preserves captured Quests.
Workspace v3 combines the published v2 trace migration with Quest support.
Native imports, workspace v1/v2 hydration, and backup payloads migrate older
snapshots by mapping legacy interoperable keys and dropping source metadata.
Both published account v4 (canonical traces) and the unpublished Quest v4
format (legacy traces with optional Quest records) migrate without losing
equipment, achievements, captured Quests, or workspace settings.

The file importer accepts the native GGStarRail envelope,
`goodscanner.hsr.experimental` v1 and v2, and interoperable Reliquary,
HSR-Scanner, Kel, and Fribbels v4 JSON. Experimental v2 distinguishes the exact
source kinds `screenCapture`, `packetCapture`, and `sanitizedFixture`, carries
explicit per-section coverage, and requires reference provider
`gilore.ggstarrail-reference`. Its source revision is a public
implementation/version identifier, never an account, session, or device
identifier. Its account-identifier, raw-packet, and server-item-identifier
privacy flags must all be literal `false`. Character, Light Cone, and Relic
identities use public reference string keys plus their actual public numeric game
IDs. Stat records contain only canonical property key, bilingual display name,
and display-unit value; ratio values are percentage points. V1 remains accepted
with unknown coverage. Arbitrary Kel/HSR-Scanner scan-order `_uid` values are
not treated as stable instance identity, while Reliquary instance IDs are
source-aware and hashed before entering canonical state.

Cross-record validation rejects duplicate instance keys, orphan equipment
references, mismatched two-way Character/equipment references, and more than
one equipped Relic in the same HSR slot. Unknown lock or discard observations
remain `null`, never an inferred unlocked/unmarked state.

Triage submits `goodscanner.hsr.manager-instructions` v1 to the local Star Rail
manager after an explicit Apply. The reference
provider is also `gilore.ggstarrail-reference`. `requestId` and every
instruction `id` are 1 to 128 characters containing only safe ASCII
`[A-Za-z0-9._:-]`. Each instruction contains a full public visible-item
matcher (including nullable
`locationKey`), an always-present `before` object with nullable `lock` and
`discard`, and a `desired` object containing exactly one lock or discard-mark
change.

The `sha256:` idempotency key is computed from the exact no-whitespace UTF-8
serialization of the two-field object containing `referenceRevision` followed
by `instructions`, in the generator's deterministic field and instruction
order; `requestId` is excluded. The scanner rebinds each matcher to the current
reference and observation before device actions. For the matcher, the website
validates the stored main stat against the generated progression and sends the
exact value in display units, even when the import rounded it. Substat numbers
retain their imported precision. Verified results use the same matcher without
changing stored stat values. Both prior lock and discard
values must be known, fresh, and equal to the observation; unknown prior state,
equipped pieces, and duplicate or ambiguous visible matchers remain
preview-only. Repeated matchers and locked discard instructions stay in the
website preview counts but are omitted from the submitted envelope; the
idempotency key covers only the submitted instructions. The manager envelope sets
`accountIdentifiersIncluded`, `rawPacketDataIncluded`, and
`serverItemIdentifiersIncluded` to literal `false` and excludes local IDs.
GGStarRail never emits salvage, delete, equip, or unlock operations.

The desktop Manager tab starts a loopback HTTP service (default 127.0.0.1:8765).
The website checks the Star Rail game marker before POST /manage, polls
GET /status, and reads GET /result?jobId=...; POST /cancel?jobId=... stops the
task while keeping the connection open. POST is never retried automatically.
Concurrent tasks are rejected, completed duplicates retain their job ID, and
errors / skipped reasons / manual-review counts remain visible next to the action.
Only verified journal changes are patched into the unchanged submitting
account, using the same unique public visible matcher and observed prior state.
If the account changes during execution, results remain visible but no account
is patched. Reconnecting to historical results never silently changes inventory.

## Secret lifetime

Authentication material lives only in the form and an `EphemeralAuthMaterial`
instance for one request. It is cleared in `finally` and cannot be serialized.
It is never placed in localStorage, sessionStorage, IndexedDB, Zustand,
backups, URLs, logs, fixtures, error objects, or manager/scanner exports. The
Worker applies `no-store` response headers and returns only bounded error
codes, never request material or an upstream error body.

## Continuous scanner inventory

The Accounts dialog contains the only continuous-sync switch and an always-visible
port input (8765 by default). Turning on the switch immediately starts background
sync using the Star Rail loopback manager connection, without a second Start or
review step. Its enabled choice and port are device-local. The app owns the
session, so closing the dialog and navigating between pages keep syncing. A
global status bar shows the destination and opens the same Accounts settings.
Disabling sync, importing another source, or leaving
the site aborts requests and clears timers. GET /continuous is serialized
at three-second intervals with an eight-second request deadline; revisions are
deduplicated per server session. During an active sync, waiting, connection
failures and Retry preserve the last accepted revision in memory. Older
revisions from that session cannot overwrite inventory. A new scanner session
can restart numbering. Turning sync off or reloading the page clears this
in-memory check. Unix-millisecond updatedAt is the import timestamp.

Continuous sync is an explicit device-local setting. Once enabled, identified
captures and reviewed imports use the same policy. A matching UID wins, then
an unbound Default is enriched in place, even when inactive. Only create a
profile when neither exists. A UID profile displays its nickname or UID.
Binding changes the collection key while retaining the provider profileId,
settings, and any sections outside the incoming coverage. Use
`importAccountProfile` for writes and `accountLabel` for display. The shared
rules live in `src/domain/game-account/profilePolicy.ts`. After editing the
policy or its contract test, run `node scripts/sync-profile-policy.mjs` here
and validate both repositories. Each site builds offline from its own copy.
Changing accounts and reconnecting do not require another review. The visible
account does not determine the destination of an identified capture.

Unidentified captures always write to an unbound Default profile, creating it
when absent; the viewed account never determines their destination. If a legacy
or manually identified Default already carries a UID, its account moves to a
separate UID profile before a new anonymous Default is created. Its provider
profileId, settings identity and active selection are preserved. The unpublished
device-local preference v1 is consolidated to enabled/port; hydration drops its
old fallbackProfileId without changing the saved enabled choice or port. These
preferences remain outside workspace backups and cloud snapshots, so restoring
game data cannot enable automatic writes.

Workspace v6 preserves every account profile and its selected active account.
Legacy v1–v5 workspaces retain their account and local settings under Default;
reviewed manual imports can bind it without discarding quests, achievements or
other stored profiles. A matching UID profile always wins.

Capture exports marked `generator.itemIdentity=account-instance-v1` must contain
a UID and unique opaque 64-character item IDs. These account-scoped identities
survive upgrades and let partial updates replace the same instance. Legacy/OCR
scan-order IDs remain untrusted. Continuous imports downgrade all inventory
coverage to unknown: structural baseline detection does not prove every owned
item was received. Missing records never delete richer local inventory. Stable
capture identities still update an upgraded item in place without confirmation.
The live-only optional `generator.deletedInstanceIds` extension carries
cumulative `relics` and `lightCones` arrays of these opaque IDs for confirmed
removals observed since login. It requires the same exact GOODScanner v4
account-instance contract and matching UID. Each family is unique, bounded to
50,000 entries, and disjoint from the current exported instances. Invalid
metadata rejects the snapshot before writing. After UID routing, only matching
capture identities are removed before the normal partial merge; missing legacy
or manually imported items remain. Repeated lists and missed polling revisions
are safe, and deleting the final captured item leaves an empty inventory.
Legacy unstable identities can retain older entries rather than guessing an
upgrade or deletion. Normal file imports keep their declared coverage and can
reconcile a fresh inventory. Quest and achievement progress absent from the
live inventory feed is preserved. Unsupported packet changes can still require
a fresh login baseline.
