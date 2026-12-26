"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { SimilarUser, getSimilarUsers, toggleUserFollow } from "@/lib/api";
import { avatarByKey } from "@/lib/avatars";
import { toFaDigits } from "@/lib/format-number";
import { withFollowing } from "@/lib/follow-toggle";

export default function SimilarTasters() {
  const { isAuthenticated, loading: authLoading, getToken } = useAuth();
  const [users, setUsers] = useState<SimilarUser[] | null>(null);
  const [followingPending, setFollowingPending] = useState<string | null>(null);
  const [followError, setFollowError] = useState(false);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    getSimilarUsers(token)
      .then((u) => !cancelled && setUsers(u))
      .catch(() => !cancelled && setUsers([]));
    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, getToken]);

  async function toggle(user: SimilarUser) {
    const token = getToken();
    if (!token || followingPending) return;
    const next = !user.following;
    setFollowingPending(user.id);
    setFollowError(false);
    setUsers((list) => (list ? withFollowing(list, user.id, next) : list)); // optimistic
    try {
      const res = await toggleUserFollow(token, user.id);
      setUsers((list) => (list ? withFollowing(list, user.id, res.following) : list));
    } catch {
      setUsers((list) => (list ? withFollowing(list, user.id, !next) : list));
      setFollowError(true);
    } finally {
      setFollowingPending(null);
    }
  }

  if (!isAuthenticated || !users || users.length === 0) return null;
  return (
    <section className="mt-5 rounded-2xl border border-border-soft bg-surface px-4 py-4 sm:p-6" aria-labelledby="similar-tasters-title">
      <h2 id="similar-tasters-title" className="mb-3 text-base font-bold text-ink">هم‌سلیقه‌های تو</h2>
      <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
        {users.map((u) => {
          const av = avatarByKey(u.avatar_key);
          const profileHref = `/profile/${encodeURIComponent(u.username)}`;
          const name = u.display_name || u.username;
          return (
            <li key={u.id} className="flex w-36 shrink-0 snap-start flex-col items-center rounded-xl bg-surface2 p-3 text-center">
              <div className="relative">
                <Link
                  href={profileHref}
                  aria-label={`پروفایل ${name}`}
                  className="flex h-14 w-14 items-center justify-center rounded-full text-xl"
                  style={{ background: av ? `linear-gradient(135deg, ${av.from}, ${av.to})` : "#2a2f5c" }}
                >
                  {av ? av.glyph : u.username.charAt(0).toUpperCase()}
                </Link>
                <button
                  type="button"
                  onClick={() => toggle(u)}
                  disabled={followingPending !== null}
                  aria-pressed={u.following}
                  aria-label={u.following ? `لغو دنبال‌کردن ${u.username}` : `دنبال‌کردن ${u.username}`}
                  className={`absolute -bottom-1 -end-1 flex h-7 w-7 items-center justify-center rounded-full border border-bg text-sm font-bold focus-visible:outline-gold ${
                    u.following ? "bg-teal text-bg" : "bg-violet-soft text-bg"
                  }`}
                >
                  {u.following ? "✓" : "+"}
                </button>
              </div>
              <span dir="auto" className="mt-2 w-full truncate text-sm font-semibold text-ink">{name}</span>
              <span className="mt-1 text-xs leading-5 text-muted">{toFaDigits(u.match_percent)}٪ توافق روی {toFaDigits(u.common_count)} اثر</span>
              <Link href={`${profileHref}#public-lists`} className="inline-flex min-h-11 items-center text-xs text-teal hover:underline" aria-label={`فهرست‌های عمومی ${name}`}>
                فهرست‌های عمومی
              </Link>
            </li>
          );
        })}
      </ul>
      {followError && <p role="alert" className="text-xs text-muted">وضعیت دنبال‌کردن تغییر نکرد. دوباره تلاش کن.</p>}
    </section>
  );
}
