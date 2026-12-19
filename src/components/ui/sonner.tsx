"use client"

import { Toaster as Sonner, ToasterProps } from "sonner"

// The store is light-only, so the theme is fixed. On phones toasts sit above the
// bottom navigation / purchase bar instead of covering its buttons.
const Toaster = ({ ...props }: ToasterProps) => (
  <Sonner
    theme="light"
    className="toaster group"
    mobileOffset={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom))" }}
    style={
      {
        "--normal-bg": "var(--popover)",
        "--normal-text": "var(--popover-foreground)",
        "--normal-border": "var(--border)",
      } as React.CSSProperties
    }
    {...props}
  />
)

export { Toaster }
