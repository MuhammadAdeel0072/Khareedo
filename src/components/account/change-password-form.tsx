"use client";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
export function ChangePasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(""); const [saving, setSaving] = useState(false);
  if (!hasPassword) return <p className="text-sm text-muted-foreground">This account signs in with Google, so there is no Khareedo password to change. Manage your password in your Google account.</p>;
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (next !== confirm) { setError("Passwords do not match."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/account/password", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: current, newPassword: next, confirmPassword: confirm }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) { setError(data.error ?? "Could not change password."); return; }
      toast.success("Password changed. Please sign in again.");
      await signOut({ callbackUrl: "/login" });
    } catch { setError("Network error — please try again."); } finally { setSaving(false); }
  }
  const field = (id: string, label: string, value: string, set: (v: string) => void, auto: string) => (
    <div><Label htmlFor={id}>{label}</Label><Input id={id} type="password" autoComplete={auto} value={value} onChange={(e) => { set(e.target.value); setError(""); }} className="mt-1.5 h-11" required /></div>
  );
  return <form onSubmit={onSubmit} className="space-y-4" noValidate>
    {field("cur", "Current password", current, setCurrent, "current-password")}
    {field("new", "New password (at least 8 characters)", next, setNext, "new-password")}
    {field("conf", "Confirm new password", confirm, setConfirm, "new-password")}
    {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive" role="alert">{error}</p>}
    <Button type="submit" disabled={saving} className="gap-2">{saving && <Loader2 className="h-4 w-4 animate-spin" />}Change Password</Button>
    <p className="text-xs text-muted-foreground">Changing your password signs you out on all devices.</p>
  </form>;
}
