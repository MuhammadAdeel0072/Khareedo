import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "Terms of Service" };
export default function Page() { return <StaticPage title="Terms of Service" intro="By using Khareedo you agree to these terms. Please read them before placing an order." sections={[["Orders", "An order is confirmed after checkout. We may contact you to verify order details before dispatch."], ["Prices and availability", "Prices and stock are shown on product pages and confirmed at checkout. If an item becomes unavailable, we will contact you about alternatives or cancellation."], ["Accounts", "You are responsible for keeping your account password secure and for activity under your account."]]} />; }
