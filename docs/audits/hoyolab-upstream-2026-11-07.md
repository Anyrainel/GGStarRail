# HoYoLAB / 米游社 upstream audit — 2026-11-07

The current contract is also recorded in `docs/account-imports.md`. No authenticated request
was made: source parity and mocked request/response behavior were checked;
successful import with a real account remains unverified.

## Sources and findings

The primary request contract is the current first-party **web** client. Its
embedded-app DS2 contract is a separate branch and must not be combined with
web DS1 salts or headers.

| Region | Stable discovery entry point | Main bundle discovered on this audit |
| --- | --- | --- |
| Global | <https://act.hoyolab.com/app/community-game-records-sea/rpg/index.html> | <https://act.hoyolab.com/app/community-game-records-sea/rpg/pc_44dfa654.js> |
| CN | <https://webstatic.mihoyo.com/app/community-game-records/rpg/index.html> | <https://webstatic.mihoyo.com/app/community-game-records/rpg/bundle_2c187fbbb83fb1307968.js> |

SHA-256 of the downloaded, unmodified main bundle bytes:

- Global: `645efe845c0fcd107b72ade333800eacd4655810102607706e5bbb15818b81a4`.
- CN: `002e409f05d63877964a3388110fbd5eca809e12afde95a0b4cce6b2875c1f66`.

Both web clients still use GET `hkrpg/api/avatar/info` with `role_id`, the
UID-derived `server`, and `need_wiki=true`. The host, region-specific DS1 salts,
Global `1.5.0` / CN `2.3.0` app versions and client type `5` still match the
implementation. The current CN page/tool version is **v4.6.0**, replacing the
local v4.5.0 in both `x-rpc-page` and the deliberately spelled
`x-rpc-tool_verison` header.

The CN `avatar/info` caller is the `/rpg/role` route, so the configured hash is
now `#/rpg/role`, replacing the unsupported `#/hsr`. The main bundle maps that
route to [rpg-role_8d514367554a8a9008ed.js](https://webstatic.mihoyo.com/app/community-game-records/rpg/rpg-role_8d514367554a8a9008ed.js)
(SHA-256 `e2d64678f3bc8412a4ec8df58109591b0f40e52370f141c6b45408d74e62ae51`).
Its `init` calls `getRoleDetail`, which the main service maps to `avatar/info`
with `need_wiki=true`. It consumes the whole `avatar_list` and selects the
displayed character locally by the route's `id`; that selection is not a
required extra roster query parameter. The `/rpg/roles` route instead calls
`getRolesList` (`avatar/basic`), so its hash is not used for this importer.

The first-party DS1 helpers generate six characters from
`ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678`. The local helper previously
used all 52 ASCII letters. It now uses the first-party alphabet while retaining
uniform cryptographic random sampling. Both helpers sign epoch seconds and the
nonce with MD5; body and query parameters are not included in web DS1.

CN's ordinary web branch does not send platform, language or device headers.
The Worker now follows that branch, and the UI/provider no longer require CN
device material. Older clients may still send it to the proxy, but it is
discarded. Global retains its device fingerprint and platform/language headers.
This is a transient request-contract change with no persisted schema migration.

To verify the obfuscated DS1 helper without running a whole downloaded app,
parse the discovered vendor bundle with `@babel/parser`, select the module
imported by the main bundle's DS header function, and execute only that module
in an isolated VM with its MD5 dependency stubbed. Fix time and random values
and inspect the text supplied to the stub. In this snapshot the module indexes
were CN `1305` in `vendors_5bedbe1c82ca72fdea27.js` and Global `1651` in
`vendors_e45cf5c2.js`. These indexes are discovery results, not stable IDs.

Maintained library corroboration was checked at these default-branch HEADs:

- [seriaati/genshin.py — 4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff](https://github.com/seriaati/genshin.py/commit/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff):
  [`starrail.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/client/components/chronicle/starrail.py),
  [`characters.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/models/starrail/chronicle/characters.py),
  [`uid.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/utility/uid.py),
  [`ds.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/utility/ds.py),
  [`constants.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/constants.py),
  and [`errors.py`](https://github.com/seriaati/genshin.py/blob/4cf0cdd42af1a70013bc873fdcf4f51ecd5366ff/genshin/errors.py).
- [PaiGramTeam/SIMNet — d58983a546f34fe9a59b812678ce2b67858f0296](https://github.com/PaiGramTeam/SIMNet/commit/d58983a546f34fe9a59b812678ce2b67858f0296):
  [`simnet/utils/ds.py`](https://github.com/PaiGramTeam/SIMNet/blob/d58983a546f34fe9a59b812678ce2b67858f0296/simnet/utils/ds.py).
  Its CN app/browser signing combinations are not interchangeable with the
  first-party HSR web bundle fingerprint.

The current HSR UID prefixes remain `1/2/5/6/7/8/9`, each followed by eight
digits. The Genshin-specific `18` prefix does not apply to HSR. The complete
roster response has equipped Light Cones, Relics and Planar Ornaments, not an
unequipped inventory; no extra roster pagination is used. Canonical conversion,
unknown-item warnings, account identity checks and partial-inventory merge
semantics remain unchanged.

Error classifications now include Geetest `5003` / `1034`, authentication
`10103`, and throttling `-110` / `1028` / `10101` from the maintained library.
`-10001` is an incompatible/malformed request, so it no longer misleadingly
requests a new login. First-party behavior still controls Global `10034`, both
regions' `10035`, and hard risk-block `10041`.

## Weekly recheck

1. Read repository instructions and preserve other pending work. Fetch the
   current default-branch HEADs of both libraries; do not equate an unrelated
   HEAD change with a protocol change.
2. Fetch both stable HTML entry points above afresh. Parse their script `src`
   attributes, resolve relative URLs against the entry point, and download the
   **currently referenced** main/vendor bundles. Never use only the frozen
   bundle URLs or module indexes in this historical report. Record current
   URLs and SHA-256 values. A network or parse failure means unverified, not
   unchanged.
3. Trace web versus embedded-app branches. Compare hosts/routes, HTTP method,
   query/body serialization, `need_wiki`, DS1 algorithm and nonce alphabet,
   salts, app/client/platform/language/device headers, CN page normalization
   and tool version against `worker/importProxy.ts` and `wrangler.jsonc`.
4. Compare the current HSR roster request/models and UID/error tables with
   `src/providers/hoyolab/{ephemeralAuth,schema}.ts`,
   `src/providers/accountNormalization.ts`, and Worker error mapping. Review
   actual used fields rather than unrelated new library features.
5. Preserve intentional local differences: credentials are one-use, allowlisted
   and never persisted; HTTP redirects are rejected; responses are bounded,
   redacted and `no-store`; random sampling is cryptographic; a hard risk block
   is not solved automatically; partial equipped inventory cannot erase richer
   inventory. Do not replace a coherent web fingerprint with library app DS2.
6. Validate a fix with `npm run test:worker`, the HoYoLAB/provider tests, and
   `npm run check`; run `git diff --check` before committing. Report source
   revisions, relevant differences, tests, and any unverified boundary. Do not
   claim authenticated compatibility from fixtures and do not push/deploy
   without an explicit request.

## Validation

Completed targeted validation:

- `npm run check` passed in the isolated `codex/hoyolab-upstream-audit`
  worktree after restoring its checksummed data bundle. The branch is based on
  `ef3d57d`; unrelated concurrent scanner and data changes are excluded.
- `npm run test:worker`: 35 Node Worker tests and 10 real workerd tests passed,
  including the final `#/rpg/role` page binding.
- HoYoLAB security, account-provider and import-panel regression files:
  29 tests passed.
- `npm run test:e2e -- tests/e2e/hoyolab-import.spec.ts`: desktop and mobile
  passed. Screenshots of CN Cookie-only and Global device forms were reviewed;
  both forms and submit controls are reachable without overlap.

The tests cover the CN tool/page fingerprint, the first-party DS1 nonce
alphabet, safe error categories, CN device omission, Global device validation,
and one-use credential clearing. They do not establish live authenticated
success. When a shared workspace is changing, run the complete gate in an
isolated worktree and commit only this audit's scope; do not include unrelated
concurrent work or bypass a failing repository gate.
