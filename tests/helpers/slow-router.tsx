// A next/navigation stand-in whose navigations stay pending until finish() is
// called, the way router.push behaves against a slow server. The default
// "push: vi.fn()" mock completes instantly, which hides every bug that only
// shows while a page is loading.
import React, { createContext, use, useContext, useLayoutEffect, useState } from "react";
import { act } from "@testing-library/react";

const Location = createContext("/products");
let setLocation: (next: Promise<string>) => void = () => {};
let resolvePending: (() => void) | null = null;

export const pushed: string[] = [];

export function TestRouter({ initial, children }: { initial: string; children: React.ReactNode }) {
  const [location, set] = useState<string | Promise<string>>(initial);
  useLayoutEffect(() => { setLocation = set; }, []);
  return <Location.Provider value={typeof location === "string" ? location : use(location)}>{children}</Location.Provider>;
}

export function resetRouter() {
  pushed.length = 0;
  resolvePending = null;
}

/** Let the latest navigation complete. */
export async function finishNavigation() {
  await act(async () => resolvePending?.());
}

const router = {
  push(url: string) {
    pushed.push(url);
    setLocation(new Promise((resolve) => { resolvePending = () => resolve(url); }));
  },
};

export const navigationMock = {
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(useContext(Location).split("?")[1] ?? ""),
  usePathname: () => useContext(Location).split("?")[0],
};
