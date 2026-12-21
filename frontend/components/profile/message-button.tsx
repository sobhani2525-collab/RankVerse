"use client";

import Link from "next/link";
import { MessageCircleIcon } from "@/components/list-detail/icons";
import { useAuth } from "@/lib/auth-context";

export default function MessageButton({ id, username }: { id: string; username: string }) {
  const { user, loading } = useAuth();
  if (loading || user?.id === id) return null;
  const path = user ? "/messages" : "/login";
  return (
    <Link href={path + "?to=" + encodeURIComponent(username)}
      className="btn-primary mt-4 inline-flex items-center gap-2 text-sm">
      <MessageCircleIcon size={18} />
      ارسال پیام
    </Link>
  );
}
