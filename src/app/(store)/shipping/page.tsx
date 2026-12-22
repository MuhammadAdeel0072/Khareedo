import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "Shipping Information" };
export default function Page() { return <StaticPage title="Shipping Information" intro="We deliver across Pakistan. Delivery options and charges are shown at checkout before you place your order." sections={[["Delivery options", "Standard and express options, where available, are shown with their charges at checkout."], ["Free delivery", "Orders at or above the free-delivery threshold shown in your cart qualify for free standard delivery. Gift wrap does not count toward the threshold."]]} />; }
