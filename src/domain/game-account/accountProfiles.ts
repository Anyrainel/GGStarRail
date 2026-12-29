import {
  type AccountImportMode,
  applyAccountImport,
} from "@/domain/game-account/merge";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import {
  type CapturedInventoryDeletions,
  removeCapturedInventory,
} from "./capturedInventory";
import { planProfile, profileLabel } from "./profilePolicy";

export const DEFAULT_ACCOUNT_PROFILE_ID = "default";

/** Collection keys identify local workspaces, independently of provider IDs. */
export interface AccountProfileState {
  account: AccountSnapshot | null;
  accountProfiles: Record<string, AccountSnapshot>;
  activeAccountProfileId: string | null;
}

export function legacyAccountProfiles(
  account: AccountSnapshot | null
): AccountProfileState {
  return {
    account,
    accountProfiles: account ? { [DEFAULT_ACCOUNT_PROFILE_ID]: account } : {},
    activeAccountProfileId: account ? DEFAULT_ACCOUNT_PROFILE_ID : null,
  };
}

function availableProfileId(
  profiles: Record<string, AccountSnapshot>,
  preferred: string
): string {
  let id = preferred;
  for (let suffix = 2; Object.hasOwn(profiles, id); suffix += 1) {
    id = `${preferred}:${suffix}`;
  }
  return id;
}

export function accountLabel(account: AccountSnapshot, fallback: string) {
  return account.uid
    ? profileLabel({ uid: account.uid, nickname: account.nickname })
    : account.nickname || fallback;
}

function identifiedDestination(
  profiles: Record<string, AccountSnapshot>,
  uid: string
) {
  const candidate = storedProfile(profiles, DEFAULT_ACCOUNT_PROFILE_ID);
  return planProfile(
    Object.keys(profiles).find((id) => profiles[id]?.uid === uid),
    candidate && !candidate.uid ? DEFAULT_ACCOUNT_PROFILE_ID : undefined,
    () => availableProfileId(profiles, `uid:${uid}`)
  );
}

function storedProfile(
  profiles: Record<string, AccountSnapshot>,
  id: string
): AccountSnapshot | undefined {
  return Object.hasOwn(profiles, id) ? profiles[id] : undefined;
}

/** Also reconciles callers which still update the active account projection. */
export function synchronizeAccountProfiles(
  state: AccountProfileState
): AccountProfileState {
  const profiles = state.accountProfiles;
  const active = state.activeAccountProfileId;
  if (!state.account) {
    return {
      account: active ? (storedProfile(profiles, active) ?? null) : null,
      accountProfiles: profiles,
      activeAccountProfileId:
        active && storedProfile(profiles, active) ? active : null,
    };
  }
  const stored = active ? storedProfile(profiles, active) : undefined;
  if (active && stored) {
    if (stored.uid === state.account.uid) {
      return {
        account: state.account,
        accountProfiles:
          stored === state.account
            ? profiles
            : { ...profiles, [active]: state.account },
        activeAccountProfileId: active,
      };
    }
  }
  // Legacy callers can supply only the projection. Identity changes must still
  // go through the same binding and merge rules as a reviewed import.
  return writeProfile(
    {
      account: stored ?? null,
      accountProfiles: profiles,
      activeAccountProfileId: stored ? active : null,
    },
    state.account,
    { source: "manual", mode: "replace" }
  ).state;
}

function updateAccountProfile(
  state: AccountProfileState,
  id: string,
  account: AccountSnapshot,
  activate = false
): AccountProfileState {
  const active =
    activate || state.activeAccountProfileId === null
      ? id
      : state.activeAccountProfileId;
  const accountProfiles = { ...state.accountProfiles, [id]: account };
  return {
    accountProfiles,
    activeAccountProfileId: active,
    account: storedProfile(accountProfiles, active) ?? null,
  };
}

export function selectAccountProfile(
  state: AccountProfileState,
  id: string
): AccountProfileState {
  const current = synchronizeAccountProfiles(state);
  const account = storedProfile(current.accountProfiles, id);
  if (!account) return current;
  return { ...current, activeAccountProfileId: id, account };
}

/** Rekey a binding or free a legacy bound Default for an anonymous scan. */
function promoteDefault(current: AccountProfileState, uid: string) {
  const { [DEFAULT_ACCOUNT_PROFILE_ID]: bound, ...others } =
    current.accountProfiles;
  if (!bound) throw new Error("MISSING_DEFAULT_PROFILE");
  const id = availableProfileId(others, `uid:${uid}`);
  return {
    id,
    state: {
      ...current,
      accountProfiles: { ...others, [id]: bound },
      activeAccountProfileId:
        current.activeAccountProfileId === DEFAULT_ACCOUNT_PROFILE_ID
          ? id
          : current.activeAccountProfileId,
    },
  };
}

type ProfileImport =
  | { source: "manual"; mode: AccountImportMode }
  | { source: "capture"; deletions?: CapturedInventoryDeletions };

/** All inventory imports resolve identity before applying coverage or deletions. */
export function importAccountProfile(
  state: AccountProfileState,
  incoming: AccountSnapshot,
  request: ProfileImport
): { state: AccountProfileState; profileId: string } {
  return writeProfile(synchronizeAccountProfiles(state), incoming, request);
}

function writeProfile(
  current: AccountProfileState,
  incoming: AccountSnapshot,
  request: ProfileImport
): { state: AccountProfileState; profileId: string } {
  const manual = request.source === "manual";
  const deletions = manual ? undefined : request.deletions;
  if (deletions && (!incoming.uid || deletions.uid !== incoming.uid)) {
    throw new Error("CAPTURE_DELETION_UID_MISMATCH");
  }
  const boundUid = current.accountProfiles[DEFAULT_ACCOUNT_PROFILE_ID]?.uid;
  if (!manual && !incoming.uid && boundUid)
    current = promoteDefault(current, boundUid).state;
  const profiles = current.accountProfiles;
  const target = incoming.uid
    ? identifiedDestination(profiles, incoming.uid)
    : undefined;
  const sourceId =
    target?.key ??
    (manual ? current.activeAccountProfileId : null) ??
    DEFAULT_ACCOUNT_PROFILE_ID;
  const previous = storedProfile(profiles, sourceId);
  const baseline =
    previous && deletions
      ? removeCapturedInventory(previous, deletions)
      : previous;
  // A first binding enriches the existing workspace even for a manual file.
  const mode = manual && target?.kind !== "bind" ? request.mode : "merge";
  const account = applyAccountImport(baseline ?? null, incoming, mode);
  // Keep the provider profileId (settings key). Only the collection key moves.
  const destination =
    target?.kind === "bind" && incoming.uid
      ? promoteDefault(current, incoming.uid)
      : { state: current, id: sourceId };
  return {
    profileId: destination.id,
    state: updateAccountProfile(
      destination.state,
      destination.id,
      account,
      manual
    ),
  };
}

export function replaceActiveAccountProfile(
  state: AccountProfileState,
  account: AccountSnapshot
): AccountProfileState {
  return importAccountProfile(state, account, {
    source: "manual",
    mode: "replace",
  }).state;
}
