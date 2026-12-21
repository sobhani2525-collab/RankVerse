import { expect, test } from "@playwright/test";
import { API_URL, MOVIE_SLUG, MOVIE_TITLE_FA, registerViaApi, signInWith, uniqueUser } from "./helpers";

test.describe("signed-in actions", () => {
  test("rating a movie is saved and is still there after a reload", async ({ page, request }) => {
    const tokens = await registerViaApi(request, uniqueUser("rate"));
    await signInWith(page, tokens);
    await page.goto(`/movies/${MOVIE_SLUG}`);

    const star = page.getByRole("button", { name: "امتیاز 4 از 5" }).first();
    // The session is read on the client; retry the click until it has loaded.
    await expect(async () => {
      await star.click();
      await expect(page.getByText(/امتیاز شما ثبت شد/)).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });

    await page.reload();
    await expect(page.getByRole("button", { name: "امتیاز 4 از 5" }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/امتیاز شما ثبت شد/)).toBeVisible();

    // And the API agrees.
    const mine = await request.get(`${API_URL}/users/me/ratings`, { headers: { Authorization: `Bearer ${tokens.access}` } });
    const ratings = (await mine.json()).data as { movie_slug?: string }[];
    expect(ratings.map((r) => r.movie_slug)).toContain(MOVIE_SLUG);
  });

  test("creating a list privately, editing its items and deleting it", async ({ page, request }) => {
    test.slow();
    const user = { ...uniqueUser("list"), password: crypto.randomUUID() + "Aa1!" };
    const tokens = await registerViaApi(request, user);
    try {
      await signInWith(page, tokens);
      await page.goto("/lists/new");

      const title = `فهرست آزمایشی ${Date.now()}`;
      await page.getByPlaceholder(/مثلاً/).fill(title);
      await page.getByRole("button", { name: "ساخت فهرست خصوصی", exact: true }).click();
      await expect(page).toHaveURL(/\/lists\/new\/.+/);
      await expect(page.getByText(title, { exact: true })).toBeVisible();

      const mine = await request.get(`${API_URL}/users/me/lists`, { headers: { Authorization: `Bearer ${tokens.access}` } });
      const lists = (await mine.json()).data as { title: string; visibility: string }[];
      const created = lists.find((l) => l.title === title);
      expect(created).toBeTruthy();
      expect(created?.visibility).toBe("private");
      await page.getByRole("button", { name: "پایان و بازگشت به فهرست‌های خصوصی" }).click();
      const card = page.locator("#private-lists").getByRole("link").filter({ hasText: title });
      await expect(card).toBeVisible();
      await card.click();
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await button("ویرایش مشخصات").click();
      const renamed = title + " دوم";
      await page.getByPlaceholder("عنوان فهرست").fill(renamed);
      await button("ذخیره").click();
      await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
      await button("افزودن آیتم").click();
      const movie = process.env.E2E_MOVIE_TITLE || MOVIE_TITLE_FA;
      await page.getByLabel("جستجوی عنوان").fill(movie);
      await page.locator("label").filter({ has: page.getByRole("checkbox"), hasText: movie }).first().click();
      await page.getByRole("button", { name: /افزودن ۱ آیتم/ }).click();
      await expect(button("پایان و بازگشت به فهرست‌های خصوصی")).toBeEnabled();
      await page.reload();
      await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
      const slug = new URL(page.url()).pathname.split("/").pop();
      const guest = await request.get(`${API_URL}/lists/${slug}`);
      expect(guest.status()).toBe(404);
      await button("مدیریت آیتم‌ها").click();
      page.once("dialog", dialog => dialog.accept());
      await button("حذف از فهرست").click();
      await expect(button("حذف از فهرست")).toHaveCount(0);
      page.once("dialog", dialog => dialog.accept());
      await button("حذف فهرست خصوصی").click();
      await expect(page).toHaveURL(/\/lists$/);
      const remaining = await request.get(`${API_URL}/users/me/lists`, { headers: { Authorization: `Bearer ${tokens.access}` } });
      expect((await remaining.json()).data).toEqual([]);
    } finally {
      const cleanup = await request.post(`${API_URL}/auth/delete-account`, {
        headers: { Authorization: `Bearer ${tokens.access}` }, data: { password: user.password },
      });
      expect(cleanup.ok()).toBeTruthy();
    }
  });
});
