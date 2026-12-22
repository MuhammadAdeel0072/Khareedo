// @vitest-environment jsdom
// Admin debug 2026-12-23 regressions: product Edit must open prefilled in
// Edit mode (not "Add Product" with only the name), every order status
// change confirms first, legacy payment values get human labels, expired
// offers read Expired, and outbox errors never print env var names.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src?: string | null; alt?: string }) =>
    React.createElement("img", { src: src ?? "", alt: alt ?? "" }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) =>
    React.createElement("a", { href, ...props }, children),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { ProductsManager, type AdminProductRow } from "@/components/admin/products-manager";
import { AdminOrderView, type AdminOrderDetail } from "@/components/admin/admin-order-view";
import {
  offerWindowStatus,
  paymentLabel,
  paymentReviewReasonLabel,
  PAYMENT_REVIEW_REASONS,
  sanitizeOutboxError,
} from "@/lib/constants";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row: AdminProductRow = {
  id: "prod-1",
  name: "Luxury Leather Handbag",
  slug: "luxury-leather-handbag",
  price: 8500,
  comparePrice: 10000,
  brand: "Khareedo",
  rating: 0,
  reviewCount: 0,
  image: null,
  stock: 7,
  isFeatured: true,
  status: "PUBLISHED",
  createdAt: "2026-12-01T00:00:00.000Z",
  categoryName: "Bags",
  categorySlug: "bags",
  categoryId: "cat-bags",
};

describe("product Edit prefill", () => {
  it("opens in Edit mode with row values before the detail fetch lands", () => {
    // Detail fetch never resolves: the dialog must still be a prefilled
    // Edit form, with saving blocked until details arrive.
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(
      <ProductsManager
        items={[row]}
        total={1}
        pages={1}
        page={1}
        categories={[{ id: "cat-bags", name: "Bags" }]}
      />,
    );
    fireEvent.click(screen.getByLabelText("Edit Luxury Leather Handbag"));
    expect(screen.getByText("Edit Product")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Add Product" })).toBeNull();
    expect((screen.getByLabelText("Product name *") as HTMLInputElement).value).toBe(
      "Luxury Leather Handbag",
    );
    expect((screen.getByLabelText("Category *") as HTMLSelectElement).value).toBe("cat-bags");
    const save = screen.getByRole("button", { name: /loading details/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });
});

const order: AdminOrderDetail = {
  id: "order-1",
  reference: "KH-TEST-1",
  status: "PENDING",
  paymentMethod: "BANK_TRANSFER",
  paymentStatus: "UNPAID",
  customerName: "Test",
  customerEmail: "test@example.com",
  customerPhone: "03001234567",
  isGuest: false,
  shipFullName: "Test",
  shipPhone: "03001234567",
  shipLine1: "1 Street",
  shipLine2: null,
  shipCity: "Lahore",
  shipProvince: "Punjab",
  shipPostalCode: null,
  subtotal: 1000,
  discountTotal: 0,
  deliveryFee: 200,
  deliveryMethod: "STANDARD",
  giftWrapCharge: 0,
  giftWrapSelected: false,
  giftWrapMessage: null,
  couponCode: null,
  total: 1200,
  notes: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  carrier: null,
  trackingNumber: null,
  statusHistory: [],
  items: [],
  userEmail: "test@example.com",
  payments: [],
};

describe("order status confirmation + payment labels", () => {
  it("asks before confirming and shows Bank Transfer · Unpaid", () => {
    const fetchMock = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminOrderView order={order} />);
    expect(screen.getByText(/Bank Transfer · Unpaid/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirmed" }));
    expect(screen.getByText("Move order to Confirmed?")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("labels and offer status", () => {
  it("paymentLabel humanises legacy and unknown values", () => {
    expect(paymentLabel("BANK_TRANSFER")).toBe("Bank Transfer");
    expect(paymentLabel("UNPAID")).toBe("Unpaid");
    expect(paymentLabel("COD")).toBe("Cash on Delivery (COD)");
    expect(paymentLabel(null)).toBe("Not recorded");
    expect(paymentLabel("SOME_NEW_METHOD")).toBe("Some New Method");
  });

  it("offerWindowStatus reports Expired/Scheduled/Inactive", () => {
    const now = new Date("2026-12-23T00:00:00Z");
    expect(offerWindowStatus(true, null, "2026-12-01T00:00:00Z", now)).toBe("Expired");
    expect(offerWindowStatus(true, "2027-01-01T00:00:00Z", null, now)).toBe("Scheduled");
    expect(offerWindowStatus(false, null, null, now)).toBe("Inactive");
    expect(offerWindowStatus(true, null, "2027-01-01T00:00:00Z", now)).toBe("Active");
  });

  it("sanitizeOutboxError hides env var names", () => {
    expect(sanitizeOutboxError("SMTP_HOST is not configured")).not.toContain("SMTP_HOST");
    expect(sanitizeOutboxError(null)).toBe("—");
  });

  it("sanitizeOutboxError collapses a missing-config list to one clean message", () => {
    const raw =
      "Email not configured: RESEND_API_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, " +
      "SMTP_PASS, EMAIL_FROM, EMAIL_FROM_NAME are missing";
    const out = sanitizeOutboxError(raw);
    expect(out).toBe(
      "Email is not configured on the server. Check the deployment email settings, then retry."
    );
    expect(out).not.toMatch(/[A-Z][A-Z0-9]+(_[A-Z0-9]+)+/);
  });

  it("paymentReviewReasonLabel humanises known and unknown codes", () => {
    expect(paymentReviewReasonLabel("PROVIDER_FINALITY_NOT_CONFIRMED")).toBe(
      "Provider has not confirmed the final outcome"
    );
    expect(PAYMENT_REVIEW_REASONS).toContain("PROVIDER_FINALITY_NOT_CONFIRMED");
    expect(paymentReviewReasonLabel("SOME_NEW_CODE")).toBe("Some New Code");
    expect(paymentReviewReasonLabel(null)).toBe("—");
  });
});
