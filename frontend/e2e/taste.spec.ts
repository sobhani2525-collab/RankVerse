import { expect, test } from "@playwright/test";
import { API_URL, registerViaApi, signInWith, uniqueUser } from "./helpers";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const titles = ["E2E Taste Alpha", "E2E Taste Bravo", "E2E Taste Charlie"];

test("a new viewer chooses three favorites and immediately receives suggestions", async ({ page, request }) => {
  await signInWith(page, await registerViaApi(request, uniqueUser("starter")));
  await page.goto("/profile#my-taste");
  const card = page.locator("#my-taste");
  await card.getByRole("button", { name: /۳ فیلم یا سریال محبوبت/ }).click();
  for (const title of titles) {
    await card.getByRole("searchbox").fill(title);
    await card.getByRole("button", { name: new RegExp(title, "i") }).click();
  }
  await card.getByRole("button", { name: "دیدن پیشنهادها" }).click();
  await expect(card.getByRole("link", { name: "E2E Taste Delta" })).toBeVisible();
  const reasonLinks = card.getByRole("link", { name: /آثار شبیه E2E Taste/ });
  await expect(reasonLinks).toHaveCount(2);
  const linksBefore = await reasonLinks.evaluateAll(links => links.map(link => link.getAttribute("href")));
  expect(new Set(linksBefore).size).toBe(2);
  await page.reload();
  await expect(reasonLinks).toHaveCount(2);
  expect(await reasonLinks.evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(linksBefore);
  await page.goto("/");
  const homeReasons = page.locator("#taste-picks").getByRole("link", { name: /آثار شبیه E2E Taste/ });
  await expect(homeReasons).toHaveCount(2);
  expect(await homeReasons.evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(linksBefore);
});

test("an existing viewer can undo a mark, and a new mark survives reload", async ({ page, request }) => {
  const tokens = await registerViaApi(request, uniqueUser("tastefeedback"));
  const headers = { Authorization: `Bearer ${tokens.access}` };
  const ids = await Promise.all(titles.map(async (title) => {
    const response = await request.get(`${API_URL}/search`, { params: { q: title, scope: "screen" } });
    const { data } = await response.json();
    return data.find((item: { title: string }) => item.title === title).id as string;
  }));
  const starter = await request.put(`${API_URL}/users/me/taste-starter`, { headers, data: { entity_ids: ids } });
  expect(starter.ok()).toBeTruthy();
  await signInWith(page, tokens);
  await page.goto("/");
  const band = page.locator("#taste-picks");
  const title = band.getByRole("link", { name: "E2E Taste Delta" });
  const feedback = band.getByRole("button", { name: "بازخورد برای E2E Taste Delta" });
  await feedback.click();
  await band.getByRole("button", { name: "قبلاً دیدم" }).click();
  await expect(title).toHaveCount(0);
  await band.getByRole("button", { name: "برگرداندن" }).click();
  await expect(title).toBeVisible();
  await feedback.click();
  await band.getByRole("button", { name: "به سلیقه‌م نمی‌خوره" }).click();
  await expect(title).toHaveCount(0);
  await page.reload();
  await expect(band.getByRole("link", { name: "E2E Taste Echo" })).toBeVisible();
  await expect(title).toHaveCount(0);
});
