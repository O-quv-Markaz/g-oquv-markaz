import { getRequestConfig } from "next-intl/server";
import { getCenterProfile } from "@/lib/center-profile";
import { routing } from "./routing";

/** Replace {{brand}} / {{tagline}} tokens in every message string. */
function inject<T>(node: T, b: { name: string; tagline: string; domain: string }): T {
  if (typeof node === "string") {
    return node
      .replaceAll("{{brand}}", b.name)
      .replaceAll("{{tagline}}", b.tagline)
      .replaceAll("{{domain}}", b.domain) as T;
  }
  if (Array.isArray(node)) return node.map((x) => inject(x, b)) as T; // keep arrays as arrays (e.g. the poster steps)
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => [k, inject(v, b)]),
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
  const center = await getCenterProfile(); // the editable name / tagline replace the {{brand}} tokens
  return { locale, messages: inject(messages, center) };
});
