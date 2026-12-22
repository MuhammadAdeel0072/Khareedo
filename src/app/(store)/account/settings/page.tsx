import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth-guard";
import { hasPassword } from "@/services/change-password.service";
import { ChangePasswordForm } from "@/components/account/change-password-form";
export const dynamic = "force-dynamic";
export const metadata = { title: "Account Settings" };
export default async function SettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?callbackUrl=/account/settings");
  return <div className="max-w-xl"><h1 className="text-2xl font-extrabold tracking-tight">Account Settings</h1>
  <p className="mb-6 mt-1 text-sm text-muted-foreground">Change your password</p>
  <div className="rounded-xl border p-6"><ChangePasswordForm hasPassword={await hasPassword(user.id)} /></div></div>;
}
