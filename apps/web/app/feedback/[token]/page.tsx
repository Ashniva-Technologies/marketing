"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { FeedbackLinkPage } from "@/components/feedback/feedback-survey";

/** The feedback (NPS) survey from the agency's email (no sign-in). */
export default function FeedbackPage() {
  const { token } = useParams<{ token: string }>();
  return (
    <Suspense>
      <FeedbackLinkPage token={token} />
    </Suspense>
  );
}
