/**
 * Single source of truth for the brand. Change values here only.
 * Never hardcode the name in components or translation files: translations use
 * the {{brand}} / {{tagline}} tokens, which are injected in src/i18n/request.ts.
 */
export const brand = {
  name: "Ziyora",
  tagline: "Learn. Practice. Shine.",
  domain: "ziyora.uz",
  contact: {
    phone: "+998 00 000 00 00",
    email: "hello@ziyora.uz",
    telegram: "https://t.me/ziyora",
    address: {
      uz: "Baxmal tumani, Jizzax viloyati, Oʻzbekiston",
      ru: "Бахмальский район, Джизакская область, Узбекистан",
      en: "Baxmal district, Jizzax region, Uzbekistan",
    },
  },
} as const;

export type Brand = typeof brand;
