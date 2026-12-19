export function avatarSource(value: string | null | undefined) {
  if (!value) return "/logo.svg";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && (url.hostname === "avatars.githubusercontent.com" || url.hostname.endsWith(".googleusercontent.com")) ? value : "/logo.svg";
  } catch { return "/logo.svg"; }
}
