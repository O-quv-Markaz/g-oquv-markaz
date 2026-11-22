"use client";

import { Download, Eye } from "lucide-react";
import { useTranslations } from "next-intl";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox } from "@/components/admin/common";
import { TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { CONTENT_LANGUAGES, CONTENT_LEVELS, MATERIAL_CATEGORIES, MATERIAL_SKILLS, MATERIAL_TYPES } from "@/lib/learn-core";
import { MaterialCover, formatSize } from "./bits";

export interface LibraryRow { id: string; title: string; description: string; type: string; category: string; skill: string; level: string | null; language: string; sizeBytes: number; coverPath: string | null; viewCount: number }

/** Student library: search, filters, sorting and cards with a cover (or a generated 3D icon), size and type. */
export function LibraryView({ rows, total, page, pages, filtered }: { rows: LibraryRow[]; total: number; page: number; pages: number; filtered: boolean }) {
  const t = useTranslations("lrn");
  const tl = useTranslations("lrn.lib");
  const opts = (key: string, list: readonly string[], ns: string) => [{ value: "", label: `${tl(key as never)}: ${t("any")}` }, ...list.map((v) => ({ value: v, label: t(`${ns}.${v}` as never) }))];
  return (
    <>
      <PageHeader title={tl("title")} subtitle={tl("subtitle")} />
      <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="library-filters">
        <SearchBox placeholder={tl("search")} />
        <FilterSelect param="category" label={tl("category")} options={opts("category", MATERIAL_CATEGORIES, "cat")} />
        <FilterSelect param="skill" label={tl("skill")} options={opts("skill", MATERIAL_SKILLS, "skill")} />
        <FilterSelect param="level" label={tl("level")} options={[{ value: "", label: `${tl("level")}: ${t("any")}` }, ...CONTENT_LEVELS.map((l) => ({ value: l, label: l }))]} />
        <FilterSelect param="language" label={tl("language")} options={opts("language", CONTENT_LANGUAGES, "lang")} />
        <FilterSelect param="type" label={tl("type")} options={opts("type", MATERIAL_TYPES, "type")} />
        <FilterSelect param="sort" label={tl("sort")} options={[{ value: "", label: tl("newest") }, { value: "views", label: tl("views") }]} />
        <ClearFilters />
      </div>
      {rows.length === 0 ? <EmptyState title={filtered ? tl("noMatch") : tl("empty")} text={filtered ? undefined : tl("emptyText")} mood="happy" /> : (
        <>
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="library-grid">
            {rows.map((m) => (
              <li key={m.id}>
                <Link href={`/library/${m.id}`} className="block h-full" data-testid="material-card">
                  <TiltCard className="card flex h-full flex-col overflow-hidden">
                    <div className="h-36"><MaterialCover type={m.type} coverPath={m.coverPath} /></div>
                    <div className="flex flex-1 flex-col gap-2 p-4">
                      <h2 className="line-clamp-2 text-lg font-bold leading-snug">{m.title}</h2>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                        <span data-grow className="rounded-full bg-primary/15 px-2.5 py-0.5 text-primary">{t(`type.${m.type}` as never)}</span>
                        {m.level && <span data-grow className="rounded-full bg-mint/20 px-2.5 py-0.5 text-[#058a68] dark:text-mint">{m.level}</span>}
                        <span data-grow className="rounded-full bg-sun/30 px-2.5 py-0.5 text-[#8a6100] dark:text-sun">{t(`skill.${m.skill}` as never)}</span>
                      </div>
                      <p className="mt-auto flex items-center gap-3 pt-1 text-sm text-muted">{m.sizeBytes > 0 && <span className="flex items-center gap-1"><Download className="h-3.5 w-3.5" />{formatSize(t as never, m.sizeBytes)}</span>}<span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{m.viewCount}</span></p>
                    </div>
                  </TiltCard>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={pages} total={total} />
        </>
      )}
    </>
  );
}
