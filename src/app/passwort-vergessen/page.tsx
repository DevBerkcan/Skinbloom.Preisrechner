import type { Metadata } from "next";
import { AuthCard } from "@/components/account/AuthCard";
import ForgotPasswordForm from "@/components/account/ForgotPasswordForm";

export const metadata: Metadata = { title: "Passwort vergessen", robots: { index: false, follow: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Passwort vergessen">
      <ForgotPasswordForm />
    </AuthCard>
  );
}
