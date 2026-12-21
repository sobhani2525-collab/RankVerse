"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { authFetch } from "@/lib/api";
import Link from "next/link";
import Mailbox from "@/components/Mailbox";
import { useAuth } from "@/lib/auth-context";

export default function Page() {
  return <Suspense><Messages /></Suspense>;
}

function DirectedMail({ token, to }: { token: string; to: string }) {
  const [peer, setPeer] = useState<{id: string; name: string}>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    authFetch<{id: string; name: string}>("/mail/lookup?username=" + encodeURIComponent(to), token)
      .then(result => { if (live) setPeer(result); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [token, to]);
  if (peer) return <Mailbox initialPeer={peer} token={token} />;
  return <div className="p-8 text-center">{error || "در حال باز کردن گفت‌وگو…"}
    {error && <Link className="btn-secondary mx-3" href="/messages">پیام‌های من</Link>}
  </div>;
}

function Messages() {
  const { token, loading, user } = useAuth();
  const to = useSearchParams().get("to");
  if (loading) return null;
  if (token && to) return <DirectedMail key={user?.id + ":" + to} token={token} to={to} />;
  return token ? (
    <Mailbox key={user?.id} token={token} />
  ) : (
    <Link className="btn-primary m-8" href={to ? "/login?to=" + encodeURIComponent(to) : "/login"}>
      برای مشاهده پیام‌ها وارد شوید
    </Link>
  );
}
