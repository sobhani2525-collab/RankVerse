import { ShortLinksManager } from "./ShortLinksManager";

export default function ShortLinksPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold text-ink">لینک کوتاه و UTM</h1>
      <p className="mt-2 text-sm text-muted">لینک اختصاصی سینماگُزین برای شبکه‌های اجتماعی و اندازه‌گیری کمپین‌ها در GA4.</p>
      <ShortLinksManager />
    </div>
  );
}
