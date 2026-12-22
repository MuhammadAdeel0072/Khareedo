"use client";

// Login form — credentials + Google (FR-02/03, BR-03).
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldValue } from "@/lib/form-values";
import { WhatsAppIcon } from "@/components/layout/whatsapp-icon";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { safeCallbackUrl } from "@/lib/auth-client";
import { buildWhatsAppUrl } from "@/lib/whatsapp-messages";

export function LoginForm({
  googleEnabled,
  whatsappNumber,
  siteOrigin,
}: {
  googleEnabled: boolean;
  whatsappNumber: string;
  siteOrigin?: string;
}) {
  const params = useSearchParams();
  const callbackUrl = safeCallbackUrl(params.get("callbackUrl"), "/account", siteOrigin);
  const checkoutRequired = params.get("reason") === "checkout";
  const providerError = params.get("error");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const providerErrorMessage =
    providerError === "TooManyLoginAttempts"
      ? "Too many sign-in attempts. Please try again in a few minutes."
      : providerError === "OAuthAccountNotLinked"
        ? "An account already uses this email. Sign in with email and password; Google accounts are not linked automatically."
        : providerError === "GoogleEmailNotVerified"
          ? "Google did not confirm this email address. Try another sign-in method."
          : providerError
            ? "Google sign-in was cancelled or could not be completed. Please try again."
            : null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = fieldValue(e.currentTarget, "email");
    const password = fieldValue(e.currentTarget, "password");
    setError(null);
    setLoading(true);
    let signedIn = false;
    try {
      const res = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });
      if (!res?.ok) {
        // NextAuth surfaces a thrown authorize error as res.error; the
        // login limiter throws "TooManyLoginAttempts" when the failed-login
        // budget is exhausted (see src/lib/login-rate-limit.ts).
        setError(
          res?.error === "TooManyLoginAttempts"
            ? "Too many sign-in attempts. Please try again in a few minutes."
            : "Incorrect email or password. Please try again."
        );
        return;
      }
      // Stays busy on success: the next page can take a moment to load, and a
      // ready-looking form invites a second sign-in.
      signedIn = true;
      toast.success("Welcome back!");
      window.location.href = callbackUrl;
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      if (!signedIn) setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md">
      <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Welcome back</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Sign in to your Khareedo account
        </p>
        {checkoutRequired && (
          <p className="mt-4 rounded-lg border border-primary/20 bg-brand-50 px-3 py-2 text-sm text-foreground">
            Sign in is required to place your order. Your cart will be kept, and you can continue checkout after signing in.
          </p>
        )}

        <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
          <div>
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              type="email"
              placeholder="you@example.com"
              autoComplete="email"
              required
              className="mt-1.5 h-11"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/forgot-password" className="text-sm font-medium text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              autoComplete="current-password"
              required
              className="mt-1.5 h-11"
            />
          </div>

          {(error || providerErrorMessage) && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive" role="alert">
              {error ?? providerErrorMessage}
            </p>
          )}

          <Button type="submit" size="lg" className="h-11 w-full gap-2" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            Sign In
          </Button>
        </form>

        {googleEnabled && (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>
            <GoogleSignInButton
              callbackUrl={callbackUrl}
              className="h-11 w-full gap-2"
              disabled={loading}
              onStart={() => {
                setError(null);
                setLoading(true);
              }}
              onError={(message) => {
                setError(message);
                setLoading(false);
              }}
              onRestore={() => setLoading(false)}
            />
          </div>
        )}

        <p className="mt-6 text-center text-sm text-muted-foreground">
          New to Khareedo?{" "}
          <Link href={`/register?callbackUrl=${encodeURIComponent(callbackUrl)}`} className="font-bold text-primary hover:underline">
            Create an account
          </Link>
        </p>
      </div>

      <p className="mt-4 text-center text-xs text-muted-foreground">
        Need assistance? Message us on{" "}
        <a
          href={buildWhatsAppUrl(whatsappNumber, "")}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-medium text-whatsapp-dark hover:underline"
        >
          <WhatsAppIcon className="h-3 w-3" /> WhatsApp
        </a>
      </p>
    </div>
  );
}
