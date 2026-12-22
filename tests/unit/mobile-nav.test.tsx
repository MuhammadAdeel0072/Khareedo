// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) =>
    React.createElement("a", { href: typeof href === "string" ? href : "#", ...props }, children),
}));
import { MobileNav } from "@/components/layout/mobile-nav";

afterEach(() => cleanup());

describe("mobile bottom navigation", () => {
  it.each(["/", "/products", "/cart", "/checkout", "/product/test-watch", "/account"])(
    "stays visible on %s",
    (path) => {
      pathname = path;
      render(<MobileNav />);
      expect(screen.getByRole("navigation", { name: "Mobile navigation" })).toBeTruthy();
      for (const label of ["Home", "Shop", "Cart", "Account"]) {
        expect(screen.getByText(label)).toBeTruthy();
      }
    }
  );
});
