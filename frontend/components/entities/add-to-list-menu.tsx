"use client";
import { encodeListSlug } from "@/lib/list-url";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import { createList, addListItem, getMyLists } from "@/lib/api";
import { PlusIcon } from "@/components/list-detail/icons";

export interface AddToListEntity {
  id: string;
  slug: string;
  entity_type: string;
}

// A row only needs id/slug/title/visibility -- ListSummary (what getMyLists returns)
// satisfies this shape with extra fields we don't use here.
interface MyListRow {
  id: string;
  slug: string;
  title: string;
  visibility: string;
}

/** A 44px checkbox-style row shared by the favorites/watch-later shortcuts
 *  and each of the user's lists -- teal check when active/added. */
function CheckRow({
  label,
  checked,
  disabled = false,
  onClick,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 text-start text-sm text-ink transition hover:bg-surface-2 disabled:cursor-default"
    >
      <span className="min-w-0 break-words py-2">{label}</span>
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-[1.5px] transition ${
          checked ? "border-teal bg-teal/15 text-teal" : "border-border text-transparent"
        }`}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    </button>
  );
}

export default function AddToListMenu({ entity, compact = false }: { entity: AddToListEntity; compact?: boolean }) {
  const router = useRouter();
  const { getToken } = useAuth();
  const { requireAuth } = useAuthGate();


  const [lists, setLists] = useState<MyListRow[] | null>(null);
  const [loadingLists, setLoadingLists] = useState(false);
  const [addedListIds, setAddedListIds] = useState<Set<string>>(new Set());
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  function loadLists() {
    const token = getToken();
    if (!token || lists !== null) return;
    setLoadingLists(true);
    getMyLists(token)
      .then(setLists)
      .catch(() => setLists([]))
      .finally(() => setLoadingLists(false));
  }

  function handleOpen() {
    requireAuth(() => {
      dialogRef.current?.showModal();
      loadLists();
    });
  }

  async function handleAddToList(list: MyListRow) {
    const token = getToken();
    if (!token || addedListIds.has(list.id)) return;

    setAddedListIds((prev) => new Set(prev).add(list.id));
    try {
      await addListItem(token, list.slug, { entity_id: entity.id });
    } catch {
      setAddedListIds((prev) => {
        const next = new Set(prev);
        next.delete(list.id);
        return next;
      });
    }
  }

  // Navigates to the new draft's page on success (instead of just closing
  // the menu) with its details form already open (?edit=1), so the user can
  // write the description and tags right away -- `creating` deliberately
  // stays true through the redirect so the button keeps its loading state
  // and the form can't be resubmitted while the page transitions.
  async function handleCreateList() {
    const token = getToken();
    const title = newTitle.trim();
    if (!token || !title || creating) return;

    setCreating(true);
    setError(null);
    try {
      // Starts as a private draft (published from step 2 once it has enough
      // items), like a list made from the new-list form.
      const result = await createList(token, {
        title,
        entity_type: entity.entity_type,
        visibility: "private",
      });
      await addListItem(token, result.slug, { entity_id: entity.id });
      router.push(`/lists/new/${encodeListSlug(result.slug)}?edit=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا در ساخت فهرست");
      setCreating(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={handleOpen}
        className={compact
          ? "flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-bold text-ink transition hover:border-gold/50 focus-visible:outline-gold"
          : "flex h-11 items-center gap-1.5 rounded-xl bg-ink px-4 text-sm font-extrabold text-bg transition hover:bg-ink/90"}
      >
        <PlusIcon size={16} />
        <span>افزودن به فهرست{compact ? "" : "…"}</span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label="فهرست‌های من"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[min(28rem,92vw)] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/65"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div>
          <div className="flex items-center justify-between border-b border-border-soft px-4 py-2">
            <h2 className="text-base font-bold">فهرست‌های من</h2>
            <button
              type="button"
              aria-label="بستن"
              onClick={() => dialogRef.current?.close()}
              className="grid size-10 place-items-center rounded-full text-2xl text-muted hover:bg-surface-2 hover:text-ink"
            >
              ×
            </button>
          </div>
          <div>
            {loadingLists ? (
              <p className="px-3.5 py-2.5 text-xs text-muted">در حال بارگذاری...</p>
            ) : lists && lists.length > 0 ? (
              <div className="max-h-[45dvh] overflow-y-auto overscroll-contain">
                {lists.map((list) => (
                  <CheckRow
                    key={list.id}
                    label={list.visibility === "private" ? list.title + " (خصوصی)" : list.title}
                    checked={addedListIds.has(list.id)}
                    disabled={addedListIds.has(list.id)}
                    onClick={() => handleAddToList(list)}
                  />
                ))}
              </div>
            ) : (
              <p className="px-3.5 py-2.5 text-xs text-muted">هنوز فهرستی نساخته‌اید</p>
            )}
          </div>

          <div className="border-t border-border-soft p-2.5">
            <div className={`flex gap-1.5 ${compact ? "flex-col" : "items-center"}`}>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleCreateList();
                  }
                }}
                placeholder="+ فهرست جدید"
                disabled={creating}
                className="h-11 w-full min-w-0 rounded-xl border border-border bg-bg px-3 text-sm text-ink placeholder:text-muted outline-none focus:border-teal/50"
              />
              <button
                type="button"
                onClick={handleCreateList}
                disabled={creating || !newTitle.trim()}
                aria-label={creating ? "در حال ساخت فهرست" : "ایجاد فهرست"}
                className="flex h-11 min-w-[64px] shrink-0 items-center justify-center rounded-xl bg-gold px-3.5 text-xs font-bold text-bg transition hover:bg-gold/90 disabled:opacity-50"
              >
                {creating ? (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  "ایجاد"
                )}
              </button>
            </div>
            {error && <p className="mt-1.5 text-[11px] text-gold">{error}</p>}
          </div>
        </div>
      </dialog>
    </div>
  );
}
