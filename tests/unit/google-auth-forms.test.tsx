// @vitest-environment jsdom
// "Continue with Google" on the login and register forms.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ signIn: vi.fn(), params: new URLSearchParams() }));
vi.mock("next-auth/react", () => ({ signIn: mocks.signIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => mocks.params,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...props }, children),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";

const ORIGIN = "http://localhost:3000";
const forms = {
  login: (googleEnabled = true) => (
    <LoginForm googleEnabled={googleEnabled} whatsappNumber="923001234567" siteOrigin={ORIGIN} />
  ),
  register: (googleEnabled = true) => <RegisterForm googleEnabled={googleEnabled} />,
};
const googleButton = () => screen.queryByRole("button", { name: /continue with google/i }) as HTMLButtonElement | null;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.params = new URLSearchParams();
});

describe.each(["login", "register"] as const)("%s form", (form) => {
  it("shows the button only when Google is configured, and always the password form", () => {
    render(forms[form](true));
    expect(googleButton()).not.toBeNull();
    cleanup();
    render(forms[form](false));
    expect(googleButton()).toBeNull();
    expect(screen.getByLabelText("Password")).toBeTruthy();
  });

  it("starts Google sign-in with the requested local destination", async () => {
    mocks.params = new URLSearchParams({ callbackUrl: "/checkout" });
    mocks.signIn.mockResolvedValue(undefined);
    render(forms[form]());
    fireEvent.click(googleButton()!);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledWith("google", { callbackUrl: "/checkout" }));
  });

  it("is usable again when the browser restores the page after Back", async () => {
    mocks.signIn.mockResolvedValue(undefined);
    render(forms[form]());
    fireEvent.click(googleButton()!);
    await waitFor(() => expect(googleButton()!.disabled).toBe(true));
    act(() => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    });
    expect(googleButton()!.disabled).toBe(false);
  });

  it("recovers with a message when sign-in cannot start", async () => {
    mocks.signIn.mockRejectedValue(new Error("network"));
    render(forms[form]());
    fireEvent.click(googleButton()!);
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not start google sign-in/i);
    expect(googleButton()!.disabled).toBe(false);
  });
});

describe("login form after a provider error", () => {
  it.each([
    ["OAuthAccountNotLinked", /already uses this email/i],
    ["GoogleEmailNotVerified", /did not confirm this email/i],
    ["GoogleSignInFailed", /could not be completed/i],
    ["OAuthCallback", /cancelled or could not be completed/i],
  ])("explains %s", (error, message) => {
    mocks.params = new URLSearchParams({ error });
    render(forms.login());
    expect(screen.getByRole("alert").textContent).toMatch(message);
  });

  // NextAuth hands the login page an absolute callbackUrl on this origin.
  it("keeps the destination NextAuth passes back, but not a foreign one", () => {
    const registerHref = () => screen.getByRole("link", { name: /create an account/i }).getAttribute("href");
    mocks.params = new URLSearchParams({ error: "OAuthCallback", callbackUrl: `${ORIGIN}/checkout` });
    render(forms.login());
    expect(registerHref()).toBe("/register?callbackUrl=%2Fcheckout");
    cleanup();
    mocks.params = new URLSearchParams({ callbackUrl: "https://attacker.example/checkout" });
    render(forms.login());
    expect(registerHref()).toBe("/register?callbackUrl=%2Faccount");
  });
});
