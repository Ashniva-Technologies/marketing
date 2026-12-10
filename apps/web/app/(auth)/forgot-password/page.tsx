"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordSchema, type ForgotPasswordInput } from "@ashniva/shared";
import { ArrowLeft, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { AuthHeading, AuthResult } from "@/components/auth/auth-ui";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/forms";

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api("/auth/forgot-password", { method: "POST", body: values });
      setSentTo(values.email);
    } catch (err) {
      applyServerErrors(err, form.setError, ["email"]);
    }
  });

  if (sentTo) {
    return (
      <AuthResult
        icon={MailCheck}
        title="Check your email"
        action={
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/login">Back to sign in</Link>
          </Button>
        }
      >
        If an account exists for <span className="font-semibold text-foreground">{sentTo}</span>, you&apos;ll receive a
        link to reset your password within a few minutes.
      </AuthResult>
    );
  }

  return (
    <>
      <Link href="/login" className="group mb-7 inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" /> Back to sign in
      </Link>
      <AuthHeading title="Reset your password">Enter your email and we&apos;ll send you a reset link.</AuthHeading>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormField id="email" label="Work email" error={errors.email ?? errors.root}>
          <Input id="email" type="email" autoComplete="email" placeholder="you@company.com" autoFocus className="h-11" {...form.register("email")} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Send reset link
        </Button>
      </form>
    </>
  );
}
