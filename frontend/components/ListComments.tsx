"use client";
import { useEffect, useRef, useState } from "react";
import { authFetch, commentPath } from "@/lib/api";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import { addEntityComment, addListComment, deleteEntityComment, deleteListComment } from "@/lib/api";
import { ListComment } from "@/lib/types";
import { toFaDigits } from "@/lib/format-number";
import { SectionHeading } from "@/components/list-detail/ui";

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("fa-IR");
}

export default function ListComments({
  slug,
  entityId,
  initialComments,
  tone,
  ownerUsername,
  heading,
}: {
  tone?: string;
  /** Section heading; defaults to COMMENTS / "نظرها". The count is appended to `fa`. */
  heading?: { en: string; fa: string };
  /** A list's owner may delete anyone's comment on it. */
  ownerUsername?: string | null;
  /** A list's slug... */
  slug?: string;
  /** ...or the id of an entity (person page) whose comments these are. */
  entityId?: string;
  initialComments: ListComment[];
}) {
  const { getToken, user } = useAuth();
  const { requireAuth } = useAuthGate();
  const [comments, setComments] = useState(initialComments);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [reply, setReply] = useState<ListComment | null>(null);
  const [liking, setLiking] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const path = commentPath(entityId, slug);
  const viewer = user?.id;
  const token = viewer ? getToken() : null;

  useEffect(() => {
    let active = true;
    setComments(prev => prev.map(c => ({ ...c, liked: false })));
    if (token) {
      authFetch<ListComment[]>(path, token).then(rows => {
        if (!active) return;
        const byId = new Map(rows.map(c => [c.id, c]));
        setComments(prev => prev.map(c => byId.get(c.id) ?? c));
      }).catch(() => { /* Keep public counts if the viewer request fails. */ });
    }
    return () => { active = false; };
  }, [path, token, viewer]);

  async function toggleLike(c: ListComment) {
    const access = getToken();
    if (!access || liking) return;
    setLiking(c.id);
    setError(null);
    try {
      const result = await authFetch<{ liked: boolean; like_count: number }>(
        `${path}/${c.id}/like?liked=${!c.liked}`, access, { method: "PUT" }
      );
      setComments(prev => prev.map(row => row.id === c.id ? { ...row, ...result } : row));
    } catch {
      setError("ثبت لایک ممکن نشد");
    } finally {
      setLiking(null);
    }
  }

  const byId = new Map(comments.map(c => [c.id, c]));
  const children = new Map<string, ListComment[]>();
  for (const c of comments) {
    const key = c.parent_comment_id && byId.has(c.parent_comment_id) ? c.parent_comment_id : "";
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(c);
  }
  const ordered: ListComment[] = [];
  const stack = [...(children.get("") ?? [])].reverse();
  while (stack.length) {
    const c = stack.pop()!;
    ordered.push(c);
    stack.push(...[...(children.get(c.id) ?? [])].reverse());
  }
  const parent = reply && byId.get(reply.id);

  async function postComment() {
    const token = getToken();
    if (!token || !body.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = { body: body.trim(), parent_comment_id: parent?.id };
      const comment = entityId ? await addEntityComment(token, entityId, payload) : await addListComment(token, slug ?? "", payload);
      setComments((prev) => [...prev, { ...comment, username: user?.username ?? comment.username }]);
      setBody("");
      setReply(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا در ارسال نظر");
    } finally {
      setSubmitting(false);
    }
  }

  async function removeComment(id: string) {
    const token = getToken();
    if (!token || deleting) return;
    if (!window.confirm("این نظر و پاسخ‌های آن حذف شوند؟")) return;
    setDeleting(id);
    setError(null);
    try {
      if (entityId) await deleteEntityComment(token, entityId, id);
      else await deleteListComment(token, slug ?? "", id);
      // Replies under a deleted list comment are removed with it.
      setComments((prev) => {
        const gone = new Set([id]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const c of prev) {
            if (c.parent_comment_id && gone.has(c.parent_comment_id) && !gone.has(c.id)) {
              gone.add(c.id);
              grew = true;
            }
          }
        }
        return prev.filter((c) => !gone.has(c.id));
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "حذف نظر ممکن نشد");
    } finally {
      setDeleting(null);
    }
  }

  const canDelete = (c: ListComment) =>
    !!user && (c.user_id === user.id || (!!ownerUsername && user.username === ownerUsername));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    requireAuth(postComment);
  }

  return (
    <section id="comments" aria-label="نظرها" className="flex scroll-mt-24 flex-col gap-4">
      <SectionHeading en={heading?.en ?? "COMMENTS"} fa={`${heading?.fa ?? "نظرها"} · ${toFaDigits(comments.length)}`} tone={tone} />

      <form onSubmit={handleSubmit} className="mb-6 flex flex-col gap-2">
        {parent && (
          <div className="flex items-center gap-3 text-sm text-muted">
            <span className="truncate">پاسخ به @{parent.username ?? "کاربر"} · {parent.body}</span>
            <button type="button" className="shrink-0 text-teal" onClick={() => setReply(null)}>لغو پاسخ</button>
          </div>
        )}
        <textarea
          ref={input}
          disabled={submitting}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="نظر خود را بنویسید..."
          rows={3}
          aria-label="نظر تو"
          className="w-full resize-none rounded-xl border border-border bg-surface px-3.5 py-3 text-sm text-ink outline-none focus:border-gold/50"
        />
        {error && <p className="text-sm text-gold">{error}</p>}
        <button
          type="submit"
          disabled={submitting || !body.trim()}
          className="h-11 self-start rounded-xl border border-border bg-surface px-5 text-sm font-bold text-ink transition hover:border-gold/50 disabled:opacity-50"
        >
          {submitting ? "در حال ارسال..." : parent ? "ارسال پاسخ" : "ارسال نظر"}
        </button>
      </form>

      {comments.length === 0 ? (
        <p className="text-sm text-muted">هنوز نظری ثبت نشده. اولین نفر باشید!</p>
      ) : (
        <div className="flex flex-col gap-3.5">
          {ordered.map((c) => (
            <div key={c.id} id={`comment-${c.id}`} className={`scroll-mt-24 border-b border-border-soft pb-3.5 ${c.parent_comment_id ? "ms-5 border-s-2 border-s-teal/30 ps-3 sm:ms-10" : ""}`}>
              <div className="mb-1 flex items-center justify-between">
                {c.username ? (
                  <Link href={`/profile/${encodeURIComponent(c.username)}`} className="text-sm font-medium text-teal hover:underline">
                    @{c.username}
                  </Link>
                ) : (
                  <span className="text-sm font-medium text-teal">@کاربر</span>
                )}
                <span className="flex items-center gap-3">
                  {canDelete(c) && (
                    <button
                      type="button"
                      onClick={() => void removeComment(c.id)}
                      disabled={deleting === c.id}
                      aria-label="حذف این نظر"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 px-2.5 py-1 text-xs font-medium text-red-300 transition hover:bg-red-400/10 hover:text-red-200 disabled:opacity-50"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
                      </svg>
                      {deleting === c.id ? "در حال حذف…" : "حذف نظر"}
                    </button>
                  )}
                  <span className="num text-xs text-muted">{formatDate(c.created_at)}</span>
                </span>
              </div>
              {c.parent_comment_id && (
                <a href={`#comment-${c.parent_comment_id}`} className="text-xs text-muted hover:text-teal">
                  در پاسخ به @{byId.get(c.parent_comment_id)?.username ?? "کاربر"}
                </a>
              )}
              <p className="whitespace-pre-line break-words text-sm leading-[1.8] text-ink-dim">{c.body}</p>
              <div className="mt-1 flex items-center gap-5 text-xs text-muted">
                <button type="button" aria-pressed={!!c.liked} aria-label={c.liked ? "برداشتن لایک" : "لایک"}
                  disabled={!!liking} onClick={() => requireAuth(() => toggleLike(c))}
                  className="flex items-center gap-1.5 py-2 hover:text-rose-400 aria-pressed:text-rose-400">
                  <span aria-hidden="true" className="text-lg">{c.liked ? "♥" : "♡"}</span>
                  {toFaDigits(c.like_count ?? 0)}
                </button>
                <button type="button" disabled={submitting} className="py-2 hover:text-teal"
                  onClick={() => requireAuth(() => { setReply(c); input.current?.focus(); })}>
                  پاسخ
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
