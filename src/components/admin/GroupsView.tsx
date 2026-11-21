"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { Stagger, Item } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { GroupView } from "@/lib/queries";
import { LEVELS } from "@/lib/validation-admin";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, SearchBox, useUrlFilters } from "./common";
import { GroupCard } from "./GroupCard";

export function GroupsView({ groups, teachers, isAdmin, filtered }: { groups: GroupView[]; teachers: { id: string; fullName: string }[]; isAdmin: boolean; filtered: boolean }) {
  const t = useTranslations("admin.groupsPage");
  const ts = useTranslations("status");
  const { pending } = useUrlFilters();
  const add = <Link href="/admin/groups/new" data-testid="add-group"><Button type="button"><Plus className="h-5 w-5" />{t("add")}</Button></Link>;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={add} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("search")} />
        {isAdmin && <FilterSelect param="teacher" label={t("allTeachers")} options={[{ value: "", label: t("allTeachers") }, ...teachers.map((x) => ({ value: x.id, label: x.fullName }))]} />}
        <FilterSelect param="level" label={t("allLevels")} options={[{ value: "", label: t("allLevels") }, ...LEVELS.map((l) => ({ value: l, label: l }))]} />
        <FilterSelect param="status" label={t("allStatuses")} options={[{ value: "", label: t("allStatuses") }, { value: "ACTIVE", label: ts("ACTIVE") }, { value: "PLANNED", label: ts("PLANNED") }, { value: "ARCHIVED", label: t("onlyArchived") }]} />
        <ClearFilters />
      </div>
      <div className={pending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {groups.length === 0 ? (
          <EmptyState title={filtered ? t("noMatch") : t("emptyTitle")} text={filtered ? undefined : isAdmin ? t("emptyText") : t("emptyTeacher")} action={filtered ? undefined : add} />
        ) : (
          <Stagger gap={0.05} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {groups.map((g) => <Item key={g.id}><GroupCard g={g} /></Item>)}
          </Stagger>
        )}
      </div>
    </>
  );
}
