// @vitest-environment jsdom
// Text typed or autofilled before React hydrates the page. With controlled
// inputs it was visible on screen but never reached the app: sign-in sent an
// empty email and password, and the Search button searched for nothing.
import React from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signIn: vi.fn(), push: vi.fn(), fetch: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn: mocks.signIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/products",
}));

import { AdminLoginForm } from "@/components/admin/admin-login-form";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { ResendVerificationForm } from "@/components/auth/resend-verification-form";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { SearchBar } from "@/components/layout/search-bar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let page: HTMLElement;

beforeEach(() => {
  mocks.signIn.mockResolvedValue({ ok: false });
  mocks.fetch.mockResolvedValue(Response.json({ ok: false, error: "no" }, { status: 422 }));
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; vi.clearAllMocks(); vi.unstubAllGlobals(); });

/** Server HTML → customer types → JavaScript arrives → customer submits. */
async function typeThenHydrate(form: React.ReactElement, values: Record<string, string>) {
  page = document.createElement("div");
  document.body.append(page);
  page.innerHTML = renderToString(form);
  for (const [selector, value] of Object.entries(values)) page.querySelector<HTMLInputElement>(selector)!.value = value;
  await act(async () => { root = hydrateRoot(page, form); });
  await act(async () => { page.querySelector("form")!.requestSubmit(); });
  // Still on screen afterwards, so a rejected form can be corrected.
  for (const [selector, value] of Object.entries(values)) expect(page.querySelector<HTMLInputElement>(selector)!.value).toBe(value);
}
const posted = () => JSON.parse(mocks.fetch.mock.calls[0][1].body);

describe("values entered before hydration are submitted", () => {
  it("customer sign-in", async () => {
    await typeThenHydrate(<LoginForm googleEnabled={false} whatsappNumber="923001234567" />, { "#email": "a@example.invalid", "#password": "pw-1" });
    expect(mocks.signIn).toHaveBeenCalledWith("credentials", { email: "a@example.invalid", password: "pw-1", redirect: false });
  });
  it("administrator sign-in", async () => {
    await typeThenHydrate(<AdminLoginForm />, { "#admin-email": "b@example.invalid", "#admin-password": "pw-2" });
    expect(mocks.signIn).toHaveBeenCalledWith("credentials", { email: "b@example.invalid", password: "pw-2", redirect: false });
  });
  it("registration", async () => {
    await typeThenHydrate(<RegisterForm googleEnabled={false} />, { "#name": "Ali", "#reg-email": "c@example.invalid", "#reg-password": "pw-3" });
    expect(posted()).toMatchObject({ name: "Ali", email: "c@example.invalid", password: "pw-3" });
  });
  it("forgot password", async () => {
    await typeThenHydrate(<ForgotPasswordForm />, { "#email": "d@example.invalid" });
    expect(posted()).toEqual({ email: "d@example.invalid" });
  });
  it("reset password", async () => {
    await typeThenHydrate(<ResetPasswordForm token="t" />, { "#password": "pw-4", "#confirmPassword": "pw-4" });
    expect(posted()).toEqual({ token: "t", password: "pw-4" });
  });
  it("resend verification", async () => {
    await typeThenHydrate(<ResendVerificationForm callbackUrl="/account" />, { "#verification-email": "e@example.invalid" });
    expect(posted()).toEqual({ email: "e@example.invalid", callbackUrl: "/account" });
  });
  it("search", async () => {
    await typeThenHydrate(<SearchBar />, { 'input[type="search"]': "watch" });
    expect(mocks.push).toHaveBeenCalledWith("/products?q=watch");
  });
});

it("password fields have no name, so a submit without JavaScript cannot put one in the URL", () => {
  for (const form of [<LoginForm key="l" googleEnabled={false} whatsappNumber="1" />, <RegisterForm key="r" googleEnabled={false} />, <AdminLoginForm key="a" />, <ResetPasswordForm key="p" token="t" />]) {
    expect(renderToString(form)).not.toMatch(/<input[^>]*\sname=/);
  }
});
