export const REGIONS = [
  "karakalpakstan", "andijan", "bukhara", "fergana", "jizzakh", "khorezm", "namangan",
  "navoi", "kashkadarya", "samarkand", "sirdarya", "surkhandarya", "tashkent_region", "tashkent_city",
] as const;
export type Region = (typeof REGIONS)[number];
