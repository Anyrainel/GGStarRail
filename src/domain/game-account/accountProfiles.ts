import { applyAccountImport } from "@/domain/game-account/merge";
import type { AccountSnapshot } from "@/domain/game-account/schemas";
import {
  type CapturedInventoryDeletions,
  removeCapturedInventory,
} from "./capturedInventory";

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

function profileForUid(
  profiles: Record<string, AccountSnapshot>,
  uid: string
): string | undefined {
  return Object.keys(profiles).find((id) => profiles[id]?.uid === uid);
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
    if (!stored.uid || !state.account.uid || stored.uid === state.account.uid) {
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
  const id = state.account.uid
    ? (profileForUid(profiles, state.account.uid) ??
      availableProfileId(profiles, `uid:${state.account.uid}`))
    : availableProfileId(profiles, DEFAULT_ACCOUNT_PROFILE_ID);
  return {
    account: state.account,
    accountProfiles: { ...profiles, [id]: state.account },
    activeAccountProfileId: id,
  };
}

export function updateAccountProfile(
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

/** Manual replacement retains other accounts instead of overwriting them. */
export function replaceActiveAccountProfile(
  state: AccountProfileState,
  account: AccountSnapshot
): AccountProfileState {
  const current = synchronizeAccountProfiles(state);
  const active = current.activeAccountProfileId;
  const matching = account.uid
    ? profileForUid(current.accountProfiles, account.uid)
    : undefined;
  const defaultAccount =
    active === DEFAULT_ACCOUNT_PROFILE_ID
      ? storedProfile(current.accountProfiles, DEFAULT_ACCOUNT_PROFILE_ID)
      : undefined;
  const bindDefault =
    account.uid && !matching && defaultAccount && !defaultAccount.uid;
  const target =
    matching ??
    (bindDefault ? DEFAULT_ACCOUNT_PROFILE_ID : !account.uid ? active : null) ??
    availableProfileId(
      current.accountProfiles,
      account.uid ? `uid:${account.uid}` : DEFAULT_ACCOUNT_PROFILE_ID
    );
  const previous = storedProfile(current.accountProfiles, target);
  return updateAccountProfile(
    current,
    target,
    bindDefault
      ? applyAccountImport(defaultAccount, account, "merge")
      : previous && previous.profileId !== account.profileId
        ? { ...account, profileId: previous.profileId }
        : account,
    true
  );
}

export function routeCapturedAccount(
  state: AccountProfileState,
  incoming: AccountSnapshot,
  fallbackProfileId: string | null,
  deletions?: CapturedInventoryDeletions
): { state: AccountProfileState; profileId: string } {
  if (deletions && (!incoming.uid || deletions.uid !== incoming.uid)) {
    throw new Error("CAPTURE_DELETION_UID_MISMATCH");
  }
  const current = synchronizeAccountProfiles(state);
  const profiles = current.accountProfiles;
  let profileId: string;
  if (incoming.uid) {
    const matching = profileForUid(profiles, incoming.uid);
    const unboundDefault = storedProfile(profiles, DEFAULT_ACCOUNT_PROFILE_ID);
    profileId =
      matching ??
      (unboundDefault && !unboundDefault.uid
        ? DEFAULT_ACCOUNT_PROFILE_ID
        : availableProfileId(profiles, `uid:${incoming.uid}`));
  } else {
    if (
      fallbackProfileId !== null &&
      !storedProfile(profiles, fallbackProfileId)
    ) {
      throw new Error("CAPTURE_FALLBACK_PROFILE_MISSING");
    }
    profileId =
      (fallbackProfileId && storedProfile(profiles, fallbackProfileId)
        ? fallbackProfileId
        : current.activeAccountProfileId) ??
      availableProfileId(profiles, DEFAULT_ACCOUNT_PROFILE_ID);
  }
  const previous = storedProfile(profiles, profileId);
  // UID-less capture writes to the chosen account without renaming its identity.
  const source =
    previous && !incoming.uid
      ? {
          ...incoming,
          uid: previous.uid,
          region: previous.region ?? incoming.region,
          nickname: previous.nickname ?? incoming.nickname,
        }
      : incoming;
  const baseline =
    previous && deletions
      ? removeCapturedInventory(previous, deletions)
      : previous;
  const account = applyAccountImport(baseline ?? null, source, "merge");
  return {
    profileId,
    state: updateAccountProfile(current, profileId, account),
  };
}
