// @vitest-environment jsdom
// Search, filters and sorting while the previous page load is still running.
// On a slow deployment these looked dead: a ticked box stayed unticked, a
// second filter erased the first, and the Search button was disabled.
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TestRouter, finishNavigation, pushed, resetRouter } from "../helpers/slow-router";

vi.mock("next/navigation", async () => (await import("../helpers/slow-router")).navigationMock);
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
// Radix Select needs these; jsdom does not implement them.
Element.prototype.scrollIntoView = () => {};
Element.prototype.hasPointerCapture = () => false;

import { ListingNavigationProvider, ListingResults } from "@/components/products/listing-navigation";
import { ProductFilters } from "@/components/products/product-filters";
import { ProductSort } from "@/components/products/product-sort";
import { SearchBar } from "@/components/layout/search-bar";

beforeEach(resetRouter);
afterEach(cleanup);

async function renderListing(url: string) {
  await act(async () => {
    render(
      <TestRouter initial={url}>
        <SearchBar />
        <ListingNavigationProvider>
          <ProductFilters
            categories={[{ name: "Shoes", slug: "shoes", productCount: 3 }]}
            brands={["Acme"]}
            maxPrice={45000}
            totalResults={5}
          />
          <ProductSort />
          <ListingResults><p>results</p></ListingResults>
        </ListingNavigationProvider>
      </TestRouter>,
    );
  });
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const box = (name: RegExp) => screen.getByRole("checkbox", { name });
const ticked = (name: RegExp) => box(name).getAttribute("aria-checked") === "true";
const maxThumb = () => screen.getAllByRole("slider")[1];

async function chooseSort(label: string) {
  await act(async () => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Sort products" }), { key: "Enter" });
  });
  await act(async () => { fireEvent.keyDown(screen.getByRole("option", { name: label }), { key: "Enter" }); });
}

describe("filters on a slow connection", () => {
  it("ticks the box immediately, before the server answers", async () => {
    await renderListing("/products");
    await click(box(/shoes/i));
    expect(ticked(/shoes/i)).toBe(true);
    await finishNavigation();
    expect(ticked(/shoes/i)).toBe(true);
  });

  it("keeps the first filter when a second is chosen before the first loads", async () => {
    await renderListing("/products?q=red&sort=newest&page=3");
    await click(box(/shoes/i));
    await click(box(/in stock only/i));
    expect(pushed.at(-1)).toBe("/products?q=red&sort=newest&category=shoes&instock=1");
  });

  it("keeps a pending filter when the sort order changes", async () => {
    await renderListing("/products?q=red");
    await click(box(/acme/i));
    await chooseSort("Price: Low to High");
    expect(pushed.at(-1)).toBe("/products?q=red&brand=Acme&sort=price-asc");
    expect(screen.getByRole("combobox", { name: "Sort products" }).textContent).toContain("Price: Low to High");
  });

  it("marks the old results as busy until the new ones arrive", async () => {
    await renderListing("/products");
    const region = screen.getByText("results").parentElement!;
    expect(region.getAttribute("aria-busy")).toBe("false");
    await click(box(/shoes/i));
    expect(region.getAttribute("aria-busy")).toBe("true");
    await finishNavigation();
    expect(region.getAttribute("aria-busy")).toBe("false");
  });

  it("removes a filter without leaving a trailing question mark", async () => {
    await renderListing("/products?category=shoes");
    await click(box(/shoes/i));
    expect(pushed).toEqual(["/products"]);
  });
});

describe("price and clear", () => {
  it("applies the chosen price without losing the search or sort", async () => {
    await renderListing("/products?q=red&sort=rating");
    await act(async () => { maxThumb().focus(); fireEvent.keyDown(maxThumb(), { key: "ArrowLeft" }); });
    await click(screen.getByRole("button", { name: "Apply Price" }));
    expect(pushed).toEqual(["/products?q=red&sort=rating&max=44500"]);
  });

  it("clears every filter, resets the slider, and keeps the search and sort", async () => {
    await renderListing("/products?q=red&sort=rating&category=shoes&brand=Acme&min=500&max=9000&instock=1&page=2");
    expect(maxThumb().getAttribute("aria-valuenow")).toBe("9000");
    await click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(pushed).toEqual(["/products?q=red&sort=rating"]);
    await finishNavigation();
    expect(maxThumb().getAttribute("aria-valuenow")).toBe("45000");
    expect(screen.queryByRole("button", { name: "Clear all filters" })).toBeNull();
  });
});

describe("sort", () => {
  it("falls back to Featured for an unknown value in the URL", async () => {
    await renderListing("/products?sort=nonsense");
    expect(screen.getByRole("combobox", { name: "Sort products" }).textContent).toContain("Featured");
  });
});

describe("search box", () => {
  const input = () => screen.getByLabelText<HTMLInputElement>("Search products");
  const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Search" });

  it("searches with the button, also while an earlier search is loading", async () => {
    await renderListing("/products");
    fireEvent.change(input(), { target: { value: "bag" } });
    await act(async () => { fireEvent.submit(input().form!); });
    expect(button().disabled).toBe(false);
    fireEvent.change(input(), { target: { value: " smart watch " } });
    await click(button());
    expect(pushed).toEqual(["/products?q=bag", "/products?q=smart%20watch"]);
  });

  it("shows the query from the URL", async () => {
    await renderListing("/products?q=smart+watch");
    expect(input().value).toBe("smart watch");
  });

  it("still works as a plain form before JavaScript has loaded", async () => {
    await renderListing("/products");
    expect(input().form!.getAttribute("action")).toBe("/products");
    expect(input().name).toBe("q");
  });
});
