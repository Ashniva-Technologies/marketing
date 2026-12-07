"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { registerSchema, type MeResponse, type RegisterInput } from "@ashniva/shared";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { AuthAlert, AuthHeading } from "@/components/auth/auth-ui";
import { FormField } from "@/components/form-field";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/forms";
import { qk } from "@/lib/queries";

export default function SignupPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", password: "", companyName: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const me = await api<MeResponse>("/auth/register", { method: "POST", body: values });
      queryClient.setQueryData(qk.me, me);
      const ws = me.orgs[0]?.workspaces[0];
      router.replace(ws ? `/w/${ws.id}/overview?welcome=1` : "/app");
    } catch (err) {
      applyServerErrors(err, form.setError, ["name", "email", "password", "companyName"]);
    }
  });

  return (
    <>
      <AuthHeading title="Create your account">
        Choose a plan after you sign up. The workspace stays read-only until then.
      </AuthHeading>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {errors.root && (
          <AuthAlert>{errors.root.message}</AuthAlert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="name" label="Full name" error={errors.name}>
            <Input id="name" autoComplete="name" placeholder="Priya Sharma" autoFocus className="h-11" {...form.register("name")} />
          </FormField>
          <FormField id="companyName" label="Company" error={errors.companyName}>
            <Input id="companyName" autoComplete="organization" placeholder="Acme Media" className="h-11" {...form.register("companyName")} />
          </FormField>
        </div>
        <FormField id="email" label="Work email" error={errors.email}>
          <Input id="email" type="email" autoComplete="email" placeholder="you@company.com" className="h-11" {...form.register("email")} />
        </FormField>
        <FormField id="password" label="Password" error={errors.password} hint="At least 8 characters, with a letter and a number.">
          <PasswordInput id="password" autoComplete="new-password" className="h-11" {...form.register("password")} />
        </FormField>
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          Create account
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          By creating an account you agree to our{" "}
          <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
            Privacy Policy
          </Link>
          .
        </p>
      </form>
      <p className="mt-7 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
