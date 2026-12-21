"use client";
import Link from "next/link";
import Mailbox from "@/components/Mailbox";
import { useAuth } from "@/lib/auth-context";

export default function Page() {
  const { token, loading, user } = useAuth();
  if (loading) return null;
  return token ? (
    <Mailbox key={user?.id} token={token} />
  ) : (
    <Link className="btn-primary m-8" href="/login">
      برای مشاهده پیام‌ها وارد شوید
    </Link>
  );
}
