// A failure inside the Google sign-in callback must not reach the browser:
// NextAuth v4 copies the message of a thrown error into the redirect URL.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findAccount: vi.fn(),
  captureError: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: { oAuthAccount: { findUnique: mocks.findAccount } } }));
vi.mock("@/lib/error-monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/error-monitoring")>()),
  captureError: mocks.captureError,
}));

import { authOptions } from "@/lib/auth";

describe("Google sign-in callback failures", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports a database failure and returns a generic error code", async () => {
    const failure = new Error("Can't reach database server at db.internal:5432");
    mocks.findAccount.mockRejectedValue(failure);
    const result = await authOptions.callbacks!.signIn!({
      user: { id: "g-1", email: "customer@example.com" },
      account: { provider: "google", providerAccountId: "g-1", type: "oauth" },
      profile: { email_verified: true },
    } as unknown as Parameters<NonNullable<NonNullable<typeof authOptions.callbacks>["signIn"]>>[0]);
    expect(result).toBe("/api/auth/signin?error=GoogleSignInFailed");
    expect(mocks.captureError).toHaveBeenCalledWith(failure, { operation: "google-sign-in" });
  });

  it("leaves the password provider alone", async () => {
    const result = await authOptions.callbacks!.signIn!({
      user: { id: "u-1" },
      account: { provider: "credentials", providerAccountId: "u-1", type: "credentials" },
    } as unknown as Parameters<NonNullable<NonNullable<typeof authOptions.callbacks>["signIn"]>>[0]);
    expect(result).toBe(true);
    expect(mocks.findAccount).not.toHaveBeenCalled();
  });
});
