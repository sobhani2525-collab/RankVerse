"use client";

import { useEffect, useState } from "react";
import { authFetch } from "@/lib/api";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import SearchBox from "@/components/SearchBox";
import UserMenu from "@/components/UserMenu";
import NotificationBell from "@/components/NotificationBell";
import { GRAPH_SECTION_ID, scrollToGraph } from "@/lib/graph-focus";

const NAV_LINKS = [
  { href: "/#universe", label: "گراف سینما", match: null },
  { href: "/rankings", label: "فیلم‌ها", match: null },
  { href: "/rankings?type=tv_series", label: "سریال‌ها", match: null },
  { href: "/people", label: "هنرمندان", match: "/people" },
  { href: "/lists", label: "فهرست‌ها", match: "/lists" },
  { href: "/battles", label: "نبرد فیلم‌ها", match: "/battles", accent: true },
];

export default function Header() {
  const { user, token, isAuthenticated, loading, logout } = useAuth();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    setUnread(0);
    if (!token || !isAuthenticated) return;
    let latest = 0;
    const poll = () => {
      if (document.hidden) return;
      const request = ++latest;
      authFetch<number>("/mail/unread", token)
        .then(n => { if (request === latest) setUnread(n); })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 15000);
    window.addEventListener("mail-read", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      latest++;
      window.clearInterval(timer);
      window.removeEventListener("mail-read", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [token, isAuthenticated]);
  const { openLoginModal } = useAuthGate();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Close the mobile menu on navigation and on Escape.
  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  // "/battles" also prefixes "/battles/daily", which has its own link.
  const isActive = (match: string | null) =>
    !!match && !!pathname?.startsWith(match) && (match !== "/battles" || !pathname.startsWith("/battles/daily"));

  // On the home page the "گراف سینما" link glides to the explorer instead of jumping.
  function onNavClick(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    if (href !== `/#${GRAPH_SECTION_ID}` || pathname !== "/" || !document.getElementById(GRAPH_SECTION_ID)) return;
    e.preventDefault();
    scrollToGraph();
  }

  return (
    <header className="relative z-40 border-b border-border bg-surface px-4 py-3 sm:px-6 sm:py-[16.5px]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-3 sm:gap-x-4 md:flex-nowrap">
        <Link href="/" aria-label="سینماگزین" className="shrink-0">
          <Image
            src="/header-logo.png"
            alt="سینماگزین"
            width={2172}
            height={724}
            sizes="(min-width: 768px) 144px, 132px"
            priority
            className="h-11 w-auto md:h-12"
          />
        </Link>

        <nav aria-label="ناوبری اصلی" className="hidden shrink-0 items-center gap-1 md:flex">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.label}
              href={l.href}
              onClick={(e) => onNavClick(e, l.href)}
              aria-current={isActive(l.match) ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm transition ${
                l.accent
                  ? `font-bold text-violet-light hover:bg-violet-light/10 ${isActive(l.match) ? "bg-violet-light/15" : "bg-violet-light/5"}`
                  : isActive(l.match) ? "bg-gold/10 text-gold" : "text-muted hover:text-ink"
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {/* Below md the box is hidden until the magnifier is tapped, then drops to its own full-width row. */}
        <SearchBox
          className={`order-last w-full min-w-0 md:order-none md:block md:w-auto md:flex-1 ${searchOpen ? "" : "hidden"}`}
        />

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen((o) => !o)}
            aria-expanded={searchOpen}
            aria-label={searchOpen ? "بستن جستجو" : "جستجو"}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border text-ink transition hover:border-gold/40 md:hidden ${searchOpen ? "border-gold/40" : "border-border"}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? "بستن منو" : "باز کردن منو"}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border text-ink transition hover:border-gold/40 md:hidden"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>

          <div className="flex h-9 items-center gap-2">
            {!loading && isAuthenticated && <NotificationBell unreadMail={unread} />}
            {!loading &&
              (isAuthenticated && user ? (
                <UserMenu unread={unread} username={user.username} avatarKey={user.avatar_key} onLogout={logout} />
              ) : (
                // The login modal links to /register, so one button covers both.
                <button onClick={openLoginModal} className="btn-primary whitespace-nowrap text-sm hover:opacity-90">
                  <span className="md:hidden">ورود</span>
                  <span className="hidden md:inline">ورود / ثبت‌نام</span>
                </button>
              ))}
          </div>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="mobile-nav"
          aria-label="ناوبری اصلی"
          className="absolute inset-x-0 top-full border-b border-border bg-surface px-4 py-3 shadow-2xl shadow-black/50 md:hidden"
        >
          <ul className="flex flex-col">
            {NAV_LINKS.map((l) => (
              <li key={l.label}>
                <Link
                  href={l.href}
                  onClick={(e) => {
                    setMenuOpen(false);
                    onNavClick(e, l.href);
                  }}
                  aria-current={isActive(l.match) ? "page" : undefined}
                  className={`block rounded-lg px-3 py-3 text-base transition ${
                    l.accent
                      ? "bg-violet-light/5 font-bold text-violet-light"
                      : isActive(l.match) ? "bg-gold/10 text-gold" : "text-ink hover:bg-surface2"
                  }`}
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
