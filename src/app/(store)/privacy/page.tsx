import type { Metadata } from "next";
import { StaticPage } from "@/components/layout/static-page";
export const metadata: Metadata = { title: "Privacy Policy" };
export default function Page() { return <StaticPage title="Privacy Policy" intro="We collect only the information needed to run your account, deliver orders and provide support." sections={[["Information we use", "Account details, delivery addresses, order history and messages you send us."], ["Payments", "Online payments are processed by our payment provider; we do not store your full card details on Khareedo."], ["Your choices", "You can update your profile and addresses in your account, or contact us about your information."]]} />; }
