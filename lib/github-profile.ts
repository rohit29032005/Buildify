import type { GitHubProfile } from "next-auth/providers/github";

export interface VerifiedGitHubProfile extends GitHubProfile {
  email_verified: boolean;
}

// GitHub's public profile email does not include verification evidence.
export async function getVerifiedGitHubProfile(accessToken: unknown): Promise<VerifiedGitHubProfile> {
  if (typeof accessToken !== "string" || !accessToken) throw new Error("GitHub authentication failed.");
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "VibeCode-Editor",
  };
  const responses = await Promise.all([
    fetch("https://api.github.com/user", { headers, signal: AbortSignal.timeout(10_000) }),
    fetch("https://api.github.com/user/emails", { headers, signal: AbortSignal.timeout(10_000) }),
  ]);
  if (responses.some((response) => !response.ok)) throw new Error("GitHub email verification is unavailable.");
  const profile: GitHubProfile = await responses[0].json();
  const emails: unknown = await responses[1].json();
  if (!profile || typeof profile.id !== "number" || !Array.isArray(emails)) throw new Error("GitHub returned an invalid profile.");
  const verified = emails.filter((entry): entry is { email: string; primary: boolean; verified: true } =>
    !!entry && typeof entry === "object" && entry.verified === true && typeof entry.email === "string" && entry.email.length > 0);
  const email = verified.find((entry) => entry.primary)?.email ?? verified[0]?.email;
  if (!email) throw new Error("A verified GitHub email is required.");
  return { ...profile, email, email_verified: true };
}
