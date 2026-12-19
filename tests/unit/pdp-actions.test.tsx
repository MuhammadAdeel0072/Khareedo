// @vitest-environment jsdom
// Add to Cart and Buy Now must be reachable on a phone at every scroll position.
// The bar used to appear only after the whole product section had scrolled away,
// which put both buttons next to "You may also like".
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PdpActions } from "@/components/products/pdp-actions";

let report: (visible: boolean) => void;
beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        report = (isIntersecting) => act(() => callback([{ isIntersecting }]));
      }
      observe() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bar = () => document.querySelector<HTMLElement>("[data-purchase-bar]");

describe("product page purchase actions", () => {
  it("shows the bottom bar first, and hides it only while the panel's buttons are in view", () => {
    render(<PdpActions productId="p1" stock={5} price={1000} />);
    expect(within(bar()!).getByRole("button", { name: /add to cart/i })).toBeTruthy();
    expect(within(bar()!).getByRole("button", { name: /buy now/i })).toBeTruthy();
    report(true);
    expect(bar()).toBeNull();
    expect(screen.getAllByRole("button", { name: /add to cart/i })).toHaveLength(1);
    report(false);
    expect(bar()).not.toBeNull();
  });

  it("keeps the in-flow panel on every screen size, with the bar for small ones only", () => {
    render(<PdpActions productId="p1" stock={5} price={1000} />);
    const inFlow = screen.getAllByRole("button", { name: /buy now/i }).find((button) => !bar()!.contains(button))!;
    for (let node: HTMLElement | null = inFlow; node; node = node.parentElement) {
      expect(node.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    }
    expect(bar()!.className).toContain("lg:hidden");
  });

  it("keeps the bar in step with the chosen quantity", () => {
    render(<PdpActions productId="p1" stock={5} price={1000} />);
    fireEvent.click(screen.getByRole("button", { name: /increase/i }));
    expect(bar()!.textContent).toContain("Qty 2");
    expect(bar()!.textContent).toContain("2,000");
  });

  it("offers no Buy Now when the product is out of stock", () => {
    render(<PdpActions productId="p1" stock={0} price={1000} />);
    expect(screen.queryByRole("button", { name: /buy now/i })).toBeNull();
    expect(bar()!.textContent).toContain("Unavailable");
  });
});
