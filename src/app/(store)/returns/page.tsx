import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "Returns and Refunds" };
export default function Page() { return <StaticPage title="Returns and Refunds" intro="If an item arrives damaged, faulty or different from what you ordered, contact us within 7 days of delivery." sections={[["How to return", "Message us with your order number and photos of the issue. We will confirm the return steps before you send anything back."], ["Refunds", "Approved refunds are issued to the original payment method where possible, or arranged with you for cash-on-delivery orders."]]} />; }
