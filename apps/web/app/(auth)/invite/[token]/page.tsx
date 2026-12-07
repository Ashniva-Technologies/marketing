"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ROLE_INFO, registerSchema, type MeResponse, type Role } from "@ashniva/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MailX } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { EmptyState } from "@/components/app/states";
import { AuthAlert, AuthHeading } from "@/components/auth/auth-ui";
import { FormField } from "@/components/form-field";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { applyServerErrors } from "@/lib/forms";
import { qk } from "@/lib/queries";

interface InviteInfo {
  email: string;
  orgName: string;
  role: Role;
  invitedBy: string | null;
  hasAccount: boolean;
}

const newAccountSchema = registerSchema.pick({ name: true, password: true });
type NewAccount = z.infer<typeof newAccountSchema>;

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<InviteInfo>(`/auth/invitations/${token}`),
    retry: false,
  });

  const form = useForm<NewAccount>({ resolver: zodResolver(newAccountSchema), defaultValues: { name: "", password: "" } });
  const { errors, isSubmitting } = form.formState;
  const [accepting, setAccepting] = useState(false);

  async function accept(values?: NewAccount) {
    try {
      const me = await api<MeResponse>("/auth/invitations/accept", { method: "POST", body: { token, ...values } });
      queryClient.setQueryData(qk.me, me);
      router.replace("/app");
    } catch (err) {
      applyServerErrors(err, form.setError, ["name", "password"]);
    }
  }

  if (invite.isPending) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading invitation" className="space-y-4">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="mt-6 h-12 w-full rounded-lg" />
      </div>
    );
  }

  if (invite.isError) {
    return (
      <EmptyState
        icon={MailX}
        title="This invitation isn't valid"
        description={`${errorMessage(invite.error)} It may have expired or already been used. Ask your admin to send a new one.`}
        action={
          <Button asChild variant="outline">
            <Link href="/login">Go to sign in</Link>
          </Button>
        }
      />
    );
  }

  const info = invite.data;
  return (
    <>
      <AuthHeading title={<>Join {info.orgName}</>}>
        {info.invitedBy ? `${info.invitedBy} invited` : "You've been invited"}{" "}
        <span className="font-semibold text-foreground">{info.email}</span> to join as{" "}
        <span className="font-semibold text-foreground">{ROLE_INFO[info.role].label}</span>.
      </AuthHeading>

      {errors.root && (
        <AuthAlert className="mb-5">
          {errors.root.message}{" "}
          {info.hasAccount && (
            <Link href={`/login?next=/invite/${token}`} className="font-semibold underline underline-offset-2">
              Sign in
            </Link>
          )}
        </AuthAlert>
      )}

      {info.hasAccount ? (
        <Button
          size="lg"
          className="w-full"
          loading={accepting}
          onClick={async () => {
            setAccepting(true);
            await accept();
            setAccepting(false);
          }}
        >
          Accept invitation
        </Button>
      ) : (
        <form onSubmit={form.handleSubmit(accept)} className="space-y-4" noValidate>
          <FormField id="email" label="Email">
            <Input id="email" value={info.email} disabled className="h-11" />
          </FormField>
          <FormField id="name" label="Full name" error={errors.name}>
            <Input id="name" autoComplete="name" autoFocus className="h-11" {...form.register("name")} />
          </FormField>
          <FormField id="password" label="Create a password" error={errors.password} hint="At least 8 characters, with a letter and a number.">
            <PasswordInput id="password" autoComplete="new-password" className="h-11" {...form.register("password")} />
          </FormField>
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Create account &amp; join
          </Button>
        </form>
      )}
    </>
  );
}
