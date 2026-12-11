"use client";

import { useParams } from "next/navigation";
import { Suspense } from "react";
import { FeedbackLinkPage } from "@/components/feedback/feedback-survey";

/** The survey link on an agency's portal domain (/feedback/<token> is rewritten here). No sign-in. */
export default function PortalFeedbackPage() {
  const { token } = useParams<{ token: string }>();
  return (
    <Suspense>
      <FeedbackLinkPage token={token} />
    </Suspense>
  );
}
