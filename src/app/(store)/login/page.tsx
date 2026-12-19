// Login page (FR-02/03).
import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { Skeleton } from "@/components/ui/skeleton";
import { isGoogleEnabled } from "@/lib/auth";
import { signedInDestination } from "@/lib/auth-client";
import { getSessionUser } from "@/lib/auth-guard";
import { siteOrigin } from "@/lib/site-url";
import { getCachedSettings } from "@/services/settings.service";

export const metadata: Metadata = { title: "Sign In" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, user] = await Promise.all([searchParams, getSessionUser()]);
  if (user) redirect(signedInDestination(params.callbackUrl, siteOrigin()));
  const settings = await getCachedSettings();
  return (
    <div className="container-khd flex justify-center py-12">
      <Suspense fallback={<Skeleton className="h-96 w-full max-w-md rounded-2xl" />}>
        <LoginForm
          googleEnabled={isGoogleEnabled()}
          whatsappNumber={settings.whatsapp_number}
          siteOrigin={siteOrigin()}
        />
      </Suspense>
    </div>
  );
}
