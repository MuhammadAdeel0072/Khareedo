// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const signIn = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ signIn }));
// A hash target keeps jsdom on the same document.
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("callbackUrl=/%23done") }));

import { LoginForm } from "@/components/auth/login-form";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

async function submit(result: { ok: boolean; error?: string }) {
  signIn.mockResolvedValue(result);
  render(<LoginForm googleEnabled={false} whatsappNumber="923001234567" />);
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "a@example.invalid" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Sign In" })); });
  return screen.getByRole<HTMLButtonElement>("button", { name: "Sign In" });
}

describe("login form", () => {
  it("stays busy after success while the next page loads", async () => {
    const button = await submit({ ok: true });
    expect(window.location.hash).toBe("#done");
    expect(button.disabled).toBe(true);
  });
  it("can be used again after a wrong password", async () => {
    const button = await submit({ ok: false, error: "CredentialsSignin" });
    expect(screen.getByRole("alert").textContent).toContain("Incorrect email or password");
    expect(button.disabled).toBe(false);
  });
});
