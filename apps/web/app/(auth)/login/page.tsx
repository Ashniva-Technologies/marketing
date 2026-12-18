"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput, type MeResponse } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useForm } from "react-hook-form";
import { AuthAlert, AuthHeading } from "@/components/auth/auth-ui";
import { FormField } from "@/components/form-field";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/forms";
import { qk } from "@/lib/queries";

export default function LoginPage() {
  return (
    <>
      <AuthHeading title="Welcome back">Sign in to manage your campaigns.</AuthHeading>
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="mt-7 text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/signup" className="font-semibold text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

/** Only allow same-site relative redirects. */
const safeNext = (next: string | null) => {
  if (!next?.startsWith("/")) return "/app";
  // Resolve it the way the browser will: "/\\evil.example" looks relative but leaves the site.
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : "/app";
};

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const sessionExpired = params.get("error") === "session";

  // Already signed in (open tab, bookmark, back button): skip the form. A plain fetch so a 401 can't bounce us anywhere.
  useEffect(() => {
    if (sessionExpired) return;
    let cancelled = false;
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => {
        if (r.ok && !cancelled) router.replace(safeNext(params.get("next")));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [router, params, sessionExpired]);

  const form = useForm<LoginInput>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const me = await api<MeResponse>("/auth/login", { method: "POST", body: values });
      queryClient.setQueryData(qk.me, me);
      router.replace(safeNext(params.get("next")));
    } catch (err) {
      applyServerErrors(err, form.setError, ["email", "password"]);
    }
  });

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {(errors.root || sessionExpired) && (
        <AuthAlert>{errors.root?.message ?? "Your session ended. Please sign in again."}</AuthAlert>
      )}
      <FormField id="email" label="Work email" error={errors.email}>
        <Input id="email" type="email" autoComplete="email" placeholder="you@company.com" autoFocus className="h-11" {...form.register("email")} />
      </FormField>
      {/* The link comes after the field, so Tab goes email → password → show/hide → forgot password. */}
      <div className="grid gap-1.5">
        <FormField id="password" label="Password" error={errors.password}>
          <PasswordInput id="password" autoComplete="current-password" className="h-11" {...form.register("password")} />
        </FormField>
        <Link href="/forgot-password" className="justify-self-end text-[0.8125rem] font-semibold text-primary underline-offset-4 hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
        Sign in
      </Button>
    </form>
  );
}
