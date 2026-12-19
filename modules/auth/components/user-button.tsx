"use client";
import { useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Github, LogOut, User, Chrome } from "lucide-react";
import { useCurrentUser } from "../hooks/use-current-user";
import { linkGoogleAccount, linkGitHubAccount, revokeAllSessions } from "../actions/account";
import { avatarSource } from "@/lib/avatar-source";

export default function UserButton() {
  const user = useCurrentUser();
  const [busy, setBusy] = useState(false);
  const link = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch { toast.error("The account could not be linked. Please try again."); }
    finally { setBusy(false); }
  };
  const logoutEverywhere = async () => {
    if (!window.confirm("Sign out on all devices, including this one?")) return;
    setBusy(true);
    try { await revokeAllSessions(); await signOut({ callbackUrl: "/auth/sign-in" }); }
    catch { toast.error("Sessions could not be signed out. Please try again."); setBusy(false); }
  };
  if (!user?.id) return <Link href="/auth/sign-in" className="text-sm underline">Sign in</Link>;
  return <DropdownMenu>
    <DropdownMenuTrigger aria-label="Account menu">
      <Avatar><AvatarImage src={avatarSource(user.image)} alt={user.name ?? "User"} />
        <AvatarFallback className="bg-red-500"><User className="text-white" /></AvatarFallback>
      </Avatar>
    </DropdownMenuTrigger>
    <DropdownMenuContent className="mr-4">
      <DropdownMenuItem disabled>{user?.email}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild><Link href="/settings">Account settings</Link></DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={busy} onSelect={() => void link(linkGoogleAccount)}><Chrome className="mr-2 h-4 w-4" />Link Google account</DropdownMenuItem>
      <DropdownMenuItem disabled={busy} onSelect={() => void link(linkGitHubAccount)}><Github className="mr-2 h-4 w-4" />Link GitHub account</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={busy} onSelect={() => void signOut({ callbackUrl: "/auth/sign-in" })}><LogOut className="mr-2 h-4 w-4" />Log out</DropdownMenuItem>
      <DropdownMenuItem disabled={busy} onSelect={() => void logoutEverywhere()}>Sign out on all devices</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
