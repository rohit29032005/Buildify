import "server-only";
import type { Account, Profile, User } from "next-auth";
import type { AdapterAccount } from "next-auth/adapters";
import type { Account as StoredAccount } from "@prisma/client";
import { db } from "@/lib/db";

const linkRequired = "/auth/sign-in?error=OAuthAccountNotLinked";
const linkConflict = "/auth/sign-in?error=AccountLinkConflict";
const linkExpired = "/auth/sign-in?error=AccountLinkExpired";

export function accountData(account: Account | AdapterAccount) {
  return {
    type: account.type, provider: account.provider, providerAccountId: account.providerAccountId,
    refreshToken: account.refresh_token, accessToken: account.access_token,
    expiresAt: account.expires_at, tokenType: account.token_type, scope: account.scope,
    idToken: account.id_token,
    sessionState: typeof account.session_state === "string" ? account.session_state : undefined,
  };
}

export function adapterAccount(account: StoredAccount): AdapterAccount {
  if (account.type !== "oauth" && account.type !== "oidc") throw new Error("Unsupported account type.");
  return {
    userId: account.userId, type: account.type, provider: account.provider,
    providerAccountId: account.providerAccountId,
    access_token: account.accessToken ?? undefined, refresh_token: account.refreshToken ?? undefined,
    expires_at: account.expiresAt ?? undefined, token_type: account.tokenType?.toLowerCase() as Lowercase<string> | undefined,
    scope: account.scope ?? undefined, id_token: account.idToken ?? undefined,
    session_state: account.sessionState ?? undefined,
  };
}

export function isIdentityRace(error: unknown) {
  return !!error && typeof error === "object" && "code" in error &&
    (error.code === "P2002" || error.code === "P2034");
}

export async function linkAccountToUser(account: Account | AdapterAccount, userId: string, sessionVersion?: number) {
  const ownerWhere = {
    id: userId,
    AND: [
      { OR: [{ disabled: false }, { disabled: null }, { disabled: { isSet: false } }] },
      ...(sessionVersion === undefined ? [] : [sessionVersion === 0
        ? { OR: [{ sessionVersion: 0 }, { sessionVersion: null }, { sessionVersion: { isSet: false } }] }
        : { sessionVersion }]),
    ],
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // Updating the owner and creating the identity in the same nested write
      // makes suspension/revocation contend on the owner document as well.
      const updated = await db.user.update({
        where: ownerWhere,
        data: { updatedAt: new Date(), accounts: { create: accountData(account) } },
        select: { accounts: { where: { provider: account.provider, providerAccountId: account.providerAccountId } } },
      });
      return updated.accounts[0];
    } catch (error) {
      if (!isIdentityRace(error)) throw error;
      const existing = await db.account.findUnique({
        where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } },
      });
      if (existing?.userId === userId && await db.user.findUnique({ where: ownerWhere, select: { id: true } })) return existing;
      if (existing) throw new Error("This provider account is already linked.");
      if (attempt === 2) throw new Error("Account linking is busy. Please try again.");
    }
  }
  throw new Error("Account linking could not be completed.");
}

interface SignInContext {
  user: User;
  account: Account | null;
  profile?: Profile;
  sessionUserId?: string;
  sessionVersion?: number;
  existingOnly?: boolean;
  // An existing cookie must be valid; a missing cookie is distinct from an invalid one.
  linkIntent: { userId: string; sessionVersion: number } | null | undefined;
}

export async function authorizeOAuthSignIn({ user, account, profile, sessionUserId, sessionVersion = 0, linkIntent, existingOnly }: SignInContext): Promise<boolean | string> {
  if (!account || !["google", "github"].includes(account.provider) || !account.providerAccountId) return false;
  if (linkIntent === null) return linkExpired;
  if (linkIntent && (linkIntent.userId !== sessionUserId || linkIntent.sessionVersion !== sessionVersion)) return false;
  const identity = { provider: account.provider, providerAccountId: account.providerAccountId };
  const linked = await db.account.findUnique({
    where: { provider_providerAccountId: identity }, include: { user: true },
  });
  if (linked) {
    if (linked.user.disabled === true) return false;
    if (sessionUserId && linked.userId !== sessionUserId) return linkConflict;
    return true;
  }

  const other = account.provider === "github" ? "google" : "github";
  if (existingOnly) return `${linkRequired}&provider=${other}&retry=1`;
  if (!user.email || profile?.email_verified !== true) return false;
  const existingEmail = await db.user.findUnique({
    where: { email: user.email },
    select: { id: true, accounts: { select: { provider: true }, take: 2 } },
  });

  if (sessionUserId) {
    if (!linkIntent) return "/auth/sign-in?error=AccountLinkRequired";
    if (existingEmail && existingEmail.id !== sessionUserId) return linkConflict;
    const owner = await db.user.findUnique({ where: { id: sessionUserId }, select: { id: true, disabled: true, sessionVersion: true } });
    if (!owner || owner.disabled === true || (owner.sessionVersion ?? 0) !== sessionVersion) return false;
    await linkAccountToUser(account, owner.id, sessionVersion);
    return true;
  }

  if (linkIntent) return linkRequired;
  if (existingEmail) {
    // Only suggest the alternate provider when it is the original sign-in
    // method. The URL is a UI hint, never evidence of account ownership.
    return existingEmail.accounts.length === 1 && existingEmail.accounts[0].provider === other
      ? `${linkRequired}&provider=${account.provider}` : linkRequired;
  }

  // The initial user and identity are one nested write. A race may only reuse
  // the same provider identity; matching email alone never grants access.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await db.user.create({
        data: { email: user.email, name: user.name, image: user.image, accounts: { create: accountData(account) } },
      });
      return true;
    } catch (error) {
      if (!isIdentityRace(error)) throw error;
      const winner = await db.account.findUnique({ where: { provider_providerAccountId: identity }, include: { user: true } });
      if (winner) return winner.user.disabled !== true;
      const emailOwner = await db.user.findUnique({ where: { email: user.email }, select: { id: true } });
      if (emailOwner) return linkRequired;
      if (attempt === 2) throw new Error("Sign-in is busy. Please try again.");
    }
  }
  return false;
}
