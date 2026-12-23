import { toFaDigits } from "@/lib/format-number";
import type { RankingType } from "@/lib/ranking-options";

export const moods = { family: "آرام و دلنشین", mystery: "معمایی و درگیرکننده", comedy: "خنده‌دار", action: "پرهیجان" };
export const imdbMinimums = [6, 7, 8, 9];
export const runtimeLimits = (kind?: RankingType | "") =>
  kind === "movie" ? [60, 90, 120] : kind === "tv_series" ? [30, 60, 90] : [30, 60, 90, 120];

export const periods = {
  all: "فرقی نداره",
  recent: "تازه‌ها",
  modern: "نسبتاً جدید",
  older: "قدیمی‌تر",
  classic: "کلاسیک",
};
export type Period = keyof typeof periods;

export function yearRange(period: Period) {
  const year = new Date().getFullYear();
  switch (period) {
    case "recent": return { year_from: year - 3, year_to: year };
    case "modern": return { year_from: year - 10, year_to: year - 4 };
    case "older": return { year_from: year - 25, year_to: year - 11 };
    case "classic": return { year_to: year - 26 };
    case "all": return {};
  }
}

export function periodLabel(period: Period) {
  const { year_from, year_to } = yearRange(period);
  if (!year_to) return periods[period];
  const years = year_from ? `${year_from} تا ${year_to}` : `${year_to} و قبل‌تر`;
  return `${periods[period]} (${toFaDigits(years)})`;
}
