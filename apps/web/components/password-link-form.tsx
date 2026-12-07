"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { resetPasswordSchema } from "@ashniva/shared";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { AuthAlert, AuthHeading, AuthResult } from "@/components/auth/auth-ui";
import { FormField } from "@/components/form-field";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/forms";

const schema = resetPasswordSchema
  .pick({ password: true })
  .extend({ confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match" });
type Values = z.infer<typeof schema>;

const COPY = {
  reset: {
    title: "Choose a new password",
    button: "Update password",
    doneTitle: "Password updated",
    doneBody: "For your security we signed you out everywhere. Sign in with your new password.",
    missing: "This reset link is missing its token.",
  },
  set: {
    title: "Set your password",
    button: "Set password",
    doneTitle: "You're all set",
    doneBody: "Your password is saved and your email is verified. Sign in to get started.",
    missing: "This link is missing its token.",
  },
};

/**
 * Both emailed password links (forgot password, and the one sent for an admin-created account)
 * post to /auth/reset-password; only the wording differs.
 */
export function PasswordLinkForm({ mode }: { mode: keyof typeof COPY }) {
  return (
    <Suspense>
      <LinkForm mode={mode} />
    </Suspense>
  );
}

function LinkForm({ mode }: { mode: keyof typeof COPY }) {
  const copy = COPY[mode];
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: "", confirm: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ password }) => {
    try {
      await api("/auth/reset-password", { method: "POST", body: { token, password } });
      setDone(true);
    } catch (err) {
      applyServerErrors(err, form.setError, ["password"]);
    }
  });

  if (done) {
    return (
      <AuthResult
        icon={CheckCircle2}
        tone="success"
        title={copy.doneTitle}
        action={
          <Button asChild size="lg" className="w-full">
            <Link href="/login">Sign in</Link>
          </Button>
        }
      >
        {copy.doneBody}
      </AuthResult>
    );
  }

  return (
    <>
      <AuthHeading title={copy.title}>Make it at least 8 characters, with a letter and a number.</AuthHeading>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {(errors.root || !token) && (
          <AuthAlert>
            {errors.root?.message ?? copy.missing}{" "}
            <Link href="/forgot-password" className="font-semibold underline underline-offset-2">
              Request a new link
            </Link>
          </AuthAlert>
        )}
        <FormField id="password" label="New password" error={errors.password}>
          <PasswordInput id="password" autoComplete="new-password" autoFocus className="h-11" {...form.register("password")} />
        </FormField>
        <FormField id="confirm" label="Confirm password" error={errors.confirm}>
          <PasswordInput id="confirm" autoComplete="new-password" className="h-11" {...form.register("confirm")} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} disabled={isSubmitting || !token}>
          {copy.button}
        </Button>
      </form>
    </>
  );
}
