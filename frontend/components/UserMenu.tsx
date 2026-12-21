"use client";

import { useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import Link from "next/link";
import { avatarByKey } from "@/lib/avatars";

// Round avatar (username initial) that opens the signed-in user's menu.
// Closes on outside click, Escape, or choosing an item.
export default function UserMenu({ username, avatarKey, onLogout }: { username: string; avatarKey?: string | null; onLogout: () => void }) {
  const { token } = useAuth();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!token) return;
    let live = true;
    const poll = () => {
      if (!document.hidden) authFetch<number>("/mail/unread", token)
        .then(n => { if (live) setUnread(n); }).catch(() => {});
    };
    poll();
    const timer = setInterval(poll, 30000);
    window.addEventListener("mail-read", poll);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("mail-read", poll);
    };
  }, [token]);
  const preset = avatarByKey(avatarKey);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const itemClass = "block w-full px-4 py-2 text-right text-sm text-ink transition hover:bg-surface2";

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="منوی کاربر"
        style={preset ? { backgroundImage: `linear-gradient(135deg, ${preset.from}, ${preset.to})` } : undefined}
        className={`flex h-9 w-9 items-center justify-center rounded-full border border-gold/40 text-sm font-bold uppercase transition hover:border-gold ${
          preset ? "" : "bg-surface2 text-gold"
        }`}
      >
        {unread > 0 && <span className="absolute -left-1 -top-1 rounded-full bg-gold px-1 text-[10px] text-black">{unread.toLocaleString("fa")}</span>}
        {preset ? preset.glyph : username.charAt(0)}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-30 mt-2 w-48 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-lg"
        >
          <div className="truncate border-b border-border px-4 py-2 text-xs text-muted">{username}</div>
          <Link href="/messages" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            پیام‌های من {unread > 0 && "(" + unread.toLocaleString("fa") + ")"}
          </Link>
          <Link href="/profile" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            پروفایل من
          </Link>
          <Link href="/lists/new" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            ساخت فهرست جدید
          </Link>
          <Link href="/battles/new" role="menuitem" onClick={() => setOpen(false)} className={itemClass}>
            ساخت نبرد جدید
          </Link>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
            className={`${itemClass} border-t border-border text-red-400`}
          >
            خروج
          </button>
        </div>
      )}
    </div>
  );
}
