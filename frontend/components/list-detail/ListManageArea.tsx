"use client";
import { getListBySlug } from "@/lib/api";
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useAuthGate } from "@/contexts/AuthGateContext";
import ListItemsManager from "@/components/ListItemsManager";
import { useListViewer } from "./ListViewerContext";
import ConstellationSpine from "./ConstellationSpine";
import AddItemNode from "./AddItemNode";
import { SectionHeading } from "./ui";
import { PlusIcon } from "./icons";

/**
 * The "NODES" section: the constellation spine with the add-item node at
 * its end, and -- for viewers who can edit -- the existing
 * ListItemsManager (reorder/remove) in place of the spine. Leaving edit
 * mode refreshes the page so the spine's edges are recomputed.
 */
export default function ListManageArea() {
  const { token } = useAuth();
  const { requireAuth } = useAuthGate();
  const { slug, detail, following, refresh, setItemsDetail } = useListViewer();
  const [managing, setManaging] = useState(false);
  const [adding, setAdding] = useState(false);

  // Only the list's creator manages (reorders/removes) items; contributors
  // can still add.
  const canManage = detail.is_owner;
  const canAddAuthed =
    detail.is_owner ||
    detail.contribution_mode === "anyone" ||
    (detail.contribution_mode === "followers_only" && following);
  // A logged-out visitor's follower status is unknown until they log in, so
  // don't pre-validate it -- show the button for anything but owner_only and
  // let the backend's permission check surface the real answer post-login.
  const capacity = detail.item_limit ?? 150;
  const count = Math.max(detail.item_count ?? 0, detail.items.length);
  const canAdd = token ? canAddAuthed : detail.contribution_mode !== "owner_only";
  const showAdd = canAdd && count < capacity;
  // An item still being saved has no real id yet to reorder or remove.
  const savingItem = detail.items.some((i) => i.id.startsWith("temp-"));

  const [preparing, setPreparing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  async function prepareEditor(force = false) {
    if (!force && detail.items.length >= (detail.item_count ?? 0)) return true;
    setPreparing(true);
    setLoadError(false);
    try {
      const full = await getListBySlug(slug, token);
      setItemsDetail({ ...full, item_count: full.items.length });
      return true;
    } catch {
      setLoadError(true);
      return false;
    } finally {
      setPreparing(false);
    }
  }

  async function toggleManaging() {
    if (!managing && !(await prepareEditor())) return;
    if (managing) refresh();
    setManaging((v) => !v);
  }

  function openAdd() {
    requireAuth(async () => {
      if (!(await prepareEditor(managing))) return;
      setManaging(false);
      setAdding(true);
    });
  }

  const toolButton = "flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-bold transition";

  return (
    <section aria-labelledby="list-nodes-heading" className="flex flex-col">
      <div className="mb-6 border-b border-border-soft pb-5 lg:mb-9 lg:pb-7" id="list-nodes-heading">
        {canAdd && (
          <p className="mb-3 text-sm text-muted" role="status">
            {count.toLocaleString("fa-IR")} آیتم از سقف {capacity.toLocaleString("fa-IR")}
            {count >= capacity && " · ظرفیت تکمیل است. آیتم‌های فعلی حفظ می‌شوند."}
          </p>
        )}
        {loadError && <p role="alert">دریافت فهرست ناموفق بود. دوباره تلاش کنید.</p>}
        <SectionHeading
          en="NODES"
          fa="آیتم‌های فهرست"
          aside={
            (canManage || showAdd) && (
              <div className="flex gap-2">
                {canManage && detail.items.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleManaging}
                    disabled={savingItem || preparing}
                    aria-pressed={managing}
                    className={`${toolButton} border-border font-normal text-muted hover:border-teal/40 hover:text-teal disabled:opacity-50`}
                  >
                    {managing ? "پایان ویرایش" : "مدیریت آیتم‌ها"}
                  </button>
                )}
                {showAdd && (
                  <button
                    type="button"
                    onClick={openAdd}
                    disabled={preparing}
                    className={`${toolButton} border-dashed border-[#4CC9A6] bg-[rgba(76,201,166,0.08)] text-[#4CC9A6] hover:bg-[rgba(76,201,166,0.14)]`}
                  >
                    <PlusIcon size={16} />
                    افزودن آیتم
                  </button>
                )}
              </div>
            )
          }
        />
      </div>

      {managing ? (
        <ListItemsManager
          key={detail.items.map((i) => i.id).join(",")}
          slug={slug}
          listType={detail.list_type}
          isRanked={detail.is_ranked}
          isOwner={detail.is_owner}
          initialItems={detail.items}
        />
      ) : (
        <ConstellationSpine
          addSlot={(showAdd || savingItem) && <AddItemNode open={adding} onOpen={openAdd} onClose={() => setAdding(false)} />}
        />
      )}
    </section>
  );
}
