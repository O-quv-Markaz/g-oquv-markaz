import { getRequestConfig } from "next-intl/server";
import { brand } from "@/config/brand";
import { routing } from "./routing";

/** Replace {{brand}} / {{tagline}} tokens in every message string. */
function inject<T>(node: T): T {
  if (typeof node === "string") {
    return node
      .replaceAll("{{brand}}", brand.name)
      .replaceAll("{{tagline}}", brand.tagline)
      .replaceAll("{{domain}}", brand.domain) as T;
  }
  if (Array.isArray(node)) return node.map(inject) as T; // keep arrays as arrays (e.g. the poster steps)
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => [k, inject(v)]),
    ) as T;
  }
  return node;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = routing.locales.includes(requested as never)
    ? (requested as string)
    : routing.defaultLocale;
  const messages = (await import(`../../messages/${locale}.json`)).default;
  return { locale, messages: inject(messages) };
});
