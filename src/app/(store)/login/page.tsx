// Login page (FR-02/03).
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";
import { isGoogleEnabled } from "@/lib/auth";
import { signedInDestination } from "@/lib/auth-client";
import { getSessionUser } from "@/lib/auth-guard";
import { requestOrigin } from "@/lib/request-origin";
import { siteOrigin } from "@/lib/site-url";
import { isTrustedProxyConfigured } from "@/lib/trusted-proxy";
import { getCachedSettings } from "@/services/settings.service";

export const metadata: Metadata = { title: "Sign In" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, user] = await Promise.all([searchParams, getSessionUser()]);
  // NextAuth returns an absolute callbackUrl on the host being visited, and a
  // Vercel deployment answers on more hosts than the configured one.
  const origin = (isTrustedProxyConfigured() ? requestOrigin(await headers()) : null) ?? siteOrigin();
  if (user) redirect(signedInDestination(params.callbackUrl, origin));
  const settings = await getCachedSettings();
  return (
    <div className="container-khd flex justify-center py-12">
      <Suspense fallback={<Skeleton className="h-96 w-full max-w-md rounded-2xl" />}>
        <LoginForm
          googleEnabled={isGoogleEnabled()}
          whatsappNumber={settings.whatsapp_number}
          siteOrigin={origin}
        />
      </Suspense>
    </div>
  );
}
