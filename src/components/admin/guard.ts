import { redirect } from "@/i18n/navigation";
import { can, type Action, type Resource } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";

/** Page-loader guard: a failed permission check shows the friendly 403 page. */
export function requireCan(user: CurrentUser, action: Action, locale: string, res: Resource = {}) {
  if (!can(user, action, res)) redirect({ href: "/403", locale });
}
