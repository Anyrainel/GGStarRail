# Security and import boundaries

## Authentication-cookie invariant

HoYoLAB authentication-cookie material is an ephemeral request input, not app
data. It must never enter:

- localStorage, sessionStorage, IndexedDB, or Zustand persistence;
- backup/export envelopes or imported-file diagnostics;
- URLs, analytics, telemetry, console output, or copied error details;
- Worker logs, bindings, environment examples, or provider results.

`EphemeralAuthMaterial` accepts either a transient raw Cookie or an explicit
allowlist of six modern v2 fields. It exposes a single asynchronous consumption
boundary, clears its private value in `finally`, renders as `[REDACTED]`, and
converts provider failures to a bounded safe code. Only allowlisted cookie
names are sent by the Worker. Store and backup layers are forbidden from
importing that module. Regression tests enforce the dependency boundary, scan
for storage/logging calls, and use synthetic one-use material to verify that
failures and serialization do not disclose it.

Global and CN HoYoLAB contracts use separate routes, hosts, fingerprints, and
DS1 configuration. Device identity is required and forwarded for Global only;
CN's ordinary web request uses Cookie credentials without app device headers.
Requests and responses are never logged, Worker responses
are `no-store`, upstream bodies are not echoed on failure, and failed imports
do not mutate the workspace. Authenticated success remains explicitly
unverified without a user-authorized live credential test.

## Website authentication

Website sign-in shares the existing GGArtifact Logto SPA, explicitly requested
for both game sites. Each origin completes its own callback. The SDK
handles OIDC state, PKCE, token exchange and token validation. Its browser
storage adapter namespaces all keys under `ggstarrail:auth:`; transient sign-in
state and the originating route live in sessionStorage. Return navigation is
restricted to the current origin and cannot point back to the callback route.
Website tokens never enter account stores, imports, or exported files. This
is separate from the one-request HoYoLAB credential contract above.

Both sites exchange the Logto ID token at their own /api/auth/session endpoint.
The GGArtifact Worker validates the token and owns session creation, expiry
and revocation. Star Rail uses a host-only Secure, HttpOnly, SameSite=Lax
cookie. The Star Rail Worker forwards only the designated session cookie via
the SITE_API binding. It limits the handshake, logout, feedback and comments
to fixed paths. It exposes no backup routes. Public reads omit credentials.
Authenticated community calls carry the user ID returned by the handshake.
The server rejects writes if the cookie now belongs to a different user.
The game label only selects content. Cooldown remains per authenticated user.
Live sign-in requires deployment
redirect configuration and a real-user check; mocked callback tests do not establish
the tenant's redirect allowlist or production build configuration.

## File imports

Scanner imports validate the versioned outer format and canonical account
snapshot with Zod. GGScanner experimental v1/v2, production v3, and
GGScanner/third-party v4 files use explicit adapters instead of weakening the canonical
schema. Production v3 achievement evidence additionally requires the exact
packet-capture source, a safe revision, complete coverage, normalized status,
sorted unique public IDs, and a match in the generated reference. A recursive
guard rejects credential-shaped field names before parsing. The UI produces a
review draft; only a separate apply action reaches the source-aware account
merge or confirmed replacement, so parse failures cannot mutate the store. A
different UID cannot merge, and an unknown identity requires an explicit user
choice. Partial sources cannot delete a richer scanner inventory; omitted
achievement evidence also preserves existing completion during a merge.

The triage manager export contains public visible Relic identity and observed
state only. Its three privacy literals forbid account identifiers, raw packets,
and server item identifiers. Unknown prior state is preserved as `null`; it is
never defaulted to false evidence. Before an instruction is actionable, the
scanner must bind its matcher to exactly one current visible Relic and verify
that both prior lock and discard states are known, fresh, and unchanged.
Equipped or ambiguously matched pieces remain preview-only. GGStarRail sends
requests only after the user chooses Apply and checks the Star Rail game marker.
The native loopback server allows the exact HSR website origin and local
development origins; the Genshin website cannot submit HSR requests. Account
identifiers and credentials never enter these requests. Verified results alone
may update uniquely matched states in the unchanged submitting account;
pending, failed, ambiguous, and historical results cannot replace inventory.

## Diagnostics

The application error boundary shows a localized recovery hint plus sanitized
technical details. Diagnostic redaction covers cookie/token labels, JWT-shaped
values, and long hex values. Credential-adjacent providers should still throw
bounded error codes so redaction is defense in depth rather than the primary
control.

## Automatic local inventory sync

Enabling continuous sync authorizes hands-off writes: verified UID metadata
routes each snapshot to its matching local profile. A new UID first binds an
unbound Default if available. Nicknames are display labels only. UID-less
captures always use an unbound Default, creating it without modifying the
currently viewed UID account. A previously bound Default retains its data and
settings under a separate UID profile before the anonymous Default is created.
The setting and port remain device-local and are excluded from
workspace backups. Capture session changes reset deduplication, not consent.
Normal manual imports retain their review and UID conflict checks.

The optional `account-instance-v1` scanner contract accepts opaque item IDs only
with account UID, the exact generator marker, a 64-character lowercase hex
shape and uniqueness within each item family. Raw server item identifiers and
credentials remain forbidden. Account UID is routing metadata, not proof of
ownership or website authentication.

Continuous removal observations additionally require the exact HSR-Scanner v4
envelope and `generator.deletedInstanceIds` shape. Only unique lowercase SHA-256
IDs for Relics and Light Cones are accepted, with at most 50,000 per family and
no overlap with present instances. The normalized account UID must agree with
the extension. Deletions apply only to matching account-scoped capture keys in
the UID-routed destination, before the partial merge. These observations are
ephemeral and never enter account snapshots or backups; ordinary file imports
do not apply them. A malformed observation cannot partially mutate an account.

## Contract updates

Use GenshinTools/scripts/sync-site-contracts.mjs to refresh the local feedback,
session and scanner lifecycle contracts. Validate both checkouts. Build and
test commands never require a sibling repository.
