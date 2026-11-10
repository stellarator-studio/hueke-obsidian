import { afterEach, describe, expect, it } from "vitest";
import {
  chooseLanguage,
  locale,
  localeOf,
  monthName,
  setPlatformLanguage,
  t,
} from "../../srcs/i18n";
import { nan } from "../../srcs/i18n/nan";
import { aligned } from "../../srcs/i18n/script";

afterEach(() => {
  setPlatformLanguage("en");
  chooseLanguage("en");
});

describe("localeOf", () => {
  it("uses Spanish, Taigi or Hakka by the code's language, English otherwise", () => {
    expect(localeOf("es")).toBe("es");
    expect(localeOf("es-MX")).toBe("es");
    expect(localeOf("nan-TW")).toBe("nan");
    expect(localeOf("hak_TW")).toBe("hak");
    expect(localeOf("nan-Latn-TW")).toBe("nan-Latn");
    expect(localeOf("hak-Latn")).toBe("hak");
    expect(localeOf("es-Latn")).toBe("es");
    expect(localeOf("en")).toBe("en");
    expect(localeOf("zh-TW")).toBe("en");
    expect(localeOf("zh")).toBe("en");
    expect(localeOf("ja")).toBe("en");
    expect(localeOf("")).toBe("en");
  });
});

describe("chooseLanguage", () => {
  it("follows the platform's language on auto, and a chosen one otherwise", () => {
    setPlatformLanguage("es-ES");
    chooseLanguage("auto");
    expect(locale()).toBe("es");
    chooseLanguage("hak");
    expect(locale()).toBe("hak");
    setPlatformLanguage("zh-TW");
    chooseLanguage("auto");
    expect(locale()).toBe("en");
  });
});

describe("t", () => {
  it("fills placeholders in the current locale", () => {
    expect(t("status.problems", { errors: 2, warnings: 1 })).toBe("Hueke: 2 errors, 1 warnings");
    chooseLanguage("es");
    expect(t("status.problems", { errors: 2, warnings: 1 })).toBe("Hueke: 2 errores, 1 avisos");
    chooseLanguage("nan");
    expect(t("calendar.month", { year: "2026", month: "11" })).toBe("2026 年 11 月");
    chooseLanguage("nan-Latn");
    expect(t("calendar.month", { year: "2026", month: "11" })).toBe("2026 nî 11 gue̍h");
  });
});

describe("monthName", () => {
  it("names months in the current locale; Taigi and Hakka in Han characters as Taiwan writes them", () => {
    expect(monthName(11)).toBe("Nov");
    chooseLanguage("es");
    expect(monthName(11)).toBe("nov");
    chooseLanguage("hak");
    expect(monthName(11)).toBe("11月");
    chooseLanguage("nan-Latn");
    expect(monthName(11)).toBe("11 gue̍h");
  });
});

describe("Taigi", () => {
  it("writes each message in Han characters and in romanization, syllable by syllable", () => {
    const misaligned = Object.entries(nan).filter(([, w]) => aligned(w) === undefined);
    expect(misaligned).toEqual([]);
  });

  it("pairs each Han character with its syllable", () => {
    expect(
      aligned({
        hani: "揣著 {count} 本 Hueke 數簿。",
        latn: "Tshuē-tio̍h {count} pún Hueke siàu-phōo.",
      }),
    ).toEqual([
      ["揣", "Tshuē"],
      ["著", "tio̍h"],
      ["{count}", "{count}"],
      ["本", "pún"],
      ["Hueke", "Hueke"],
      ["數", "siàu"],
      ["簿", "phōo"],
    ]);
    expect(aligned({ hani: "共金額藏起來", latn: "Kā kim-gia̍h tshàng--khí-lâi" })).toHaveLength(6);
    expect(aligned({ hani: "揣無數簿", latn: "Tshuē-bô siàu" })).toBeUndefined();
    expect(aligned({ hani: "{count} 項", latn: "{n} hāng" })).toBeUndefined();
    expect(aligned({ hani: "揣無", latn: "揣無" })).toBeUndefined();
    expect(aligned({ hani: "本 Hueke", latn: "Hueke pún" })).toBeUndefined();
  });
});
