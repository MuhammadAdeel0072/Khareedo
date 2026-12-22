import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "Frequently Asked Questions" };
export default function Page() { return <StaticPage title="Frequently Asked Questions" intro="Answers to common questions about ordering from Khareedo." sections={[["How do I order?", "Add products to your cart, sign in, choose delivery and payment, then review and place your order."], ["Do you offer cash on delivery?", "Yes, Cash on Delivery is available at checkout, along with online payment options shown there."], ["How do I track my order?", "Sign in and open My Orders to see your order status."]]} />; }
