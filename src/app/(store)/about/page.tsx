import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "About Khareedo" };
export default function Page() { return <StaticPage title="About Khareedo" intro="Khareedo brings everyday essentials, watches, accessories and more to customers across Pakistan, with cash on delivery and easy ordering." sections={[["What we do", "We list original products with clear prices, stock information and order tracking for signed-in customers."], ["Our promise", "If something is wrong with your order, contact us and we will work with you to put it right."]]} />; }
