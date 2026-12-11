import type { Metadata } from "next";

export const metadata: Metadata = { title: { absolute: "Your feedback" }, robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function FeedbackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
