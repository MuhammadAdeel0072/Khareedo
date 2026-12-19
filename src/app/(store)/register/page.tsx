// Registration page (FR-02).
import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/register-form";
import { Skeleton } from "@/components/ui/skeleton";
import { isGoogleEnabled } from "@/lib/auth";
import { signedInDestination } from "@/lib/auth-client";
import { getSessionUser } from "@/lib/auth-guard";

export const metadata: Metadata = { title: "Create Account" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, user] = await Promise.all([searchParams, getSessionUser()]);
  if (user) redirect(signedInDestination(params.callbackUrl));
  return (
    <div className="container-khd flex justify-center py-12">
      <Suspense fallback={<Skeleton className="h-96 w-full max-w-md rounded-2xl" />}>
        <RegisterForm googleEnabled={isGoogleEnabled()} />
      </Suspense>
    </div>
  );
}
