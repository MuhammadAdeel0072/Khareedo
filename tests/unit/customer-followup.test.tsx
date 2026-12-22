// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/cart", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: any) => React.createElement("a", { href: typeof href === "string" ? href : "#", ...props }, children) }));
vi.mock("next/image", () => ({ default: ({ alt }: any) => React.createElement("img", { alt: alt ?? "" }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { CartView } from "@/components/cart/cart-view";
import { WishlistCountBadge, dispatchWishlistUpdated } from "@/components/products/wishlist-count-badge";
import { isNavActive } from "@/components/layout/nav-link";
import type { CartDetails } from "@/types/cart";

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

const cart: CartDetails = { id: "c1", itemCount: 1, subtotal: 1000, wrappedUnits: 0, removed: [], items: [{ itemId: "i1", productId: "p1", variantId: null, variantLabel: null, name: "Test Watch", slug: "test-watch", price: 1000, comparePrice: null, image: null, quantity: 1, stock: 5, lowStock: false, outOfStock: false, lineTotal: 1000, giftWrap: false }] };
function renderCart() { return render(<CartView initialCart={cart} whatsappNumber="0300" storeName="Khareedo" freeDeliveryThreshold={5000} giftWrapEnabled={false} giftWrapCharge={0} />); }

describe("cart remove confirmation dialog", () => {
  it("Remove opens in-app dialog; cancel keeps item, confirm removes", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, cart: { ...cart, items: [], itemCount: 0, subtotal: 0 } }) }));
    vi.stubGlobal("fetch", fetchMock);
    renderCart();
    fireEvent.click(screen.getByRole("button", { name: /Remove Test Watch/ }));
    expect(await screen.findByText("Remove item from cart?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep item" }));
    await waitFor(() => expect(screen.queryByText("Remove item from cart?")).toBeNull());
    expect(screen.getByText("Test Watch")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Remove Test Watch/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.getByText("Your cart is empty")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith("/api/cart", expect.objectContaining({ method: "DELETE" }));
  });
  it("minus at quantity 1 opens the same dialog", async () => {
    vi.stubGlobal("fetch", vi.fn());
    renderCart();
    fireEvent.click(screen.getByRole("button", { name: "Decrease quantity" }));
    expect(await screen.findByText("Remove item from cart?")).toBeTruthy();
  });
});

describe("wishlist badge live updates", () => {
  it("shows/hides on wishlist:updated events without reload", () => {
    render(<WishlistCountBadge initialCount={0} />);
    expect(screen.queryByLabelText(/wishlist items/)).toBeNull();
    act(() => dispatchWishlistUpdated(1));
    expect(screen.getByLabelText("1 wishlist items")).toBeTruthy();
    act(() => dispatchWishlistUpdated(0));
    expect(screen.queryByLabelText(/wishlist items/)).toBeNull();
    act(() => dispatchWishlistUpdated(undefined, 2));
    expect(screen.getByLabelText("2 wishlist items")).toBeTruthy();
  });
});

describe("nav active logic", () => {
  it("Shop All only without category; category link only on exact match", () => {
    expect(isNavActive("/products", "/products", null)).toBe(true);
    expect(isNavActive("/products", "/products", "perfumes")).toBe(false);
    expect(isNavActive("/products?category=perfumes", "/products", "perfumes")).toBe(true);
    expect(isNavActive("/products?category=watches", "/products", "perfumes")).toBe(false);
    expect(isNavActive("/", "/", null)).toBe(true);
    expect(isNavActive("/", "/products", null)).toBe(false);
  });
});
