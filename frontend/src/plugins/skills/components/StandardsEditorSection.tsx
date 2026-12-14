import { useId, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormField } from "@/components/ui/FormField";
import { GlassCard } from "@/components/ui/GlassCard";
import { SearchableCombobox } from "@/components/ui/SearchableCombobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { extractApiErrorMessage } from "@/lib/apiFormError";
import {
  currentBusinessDateISO,
  formatDateDDMMYYYY,
  formatDateTime,
} from "@/lib/date-format-utils";
import {
  useBindStandardCategory,
  usePublishStandard,
  useStandardRevisions,
  useStandardsActiveSkills,
  useStandardsCategories,
  useStandardsFields,
} from "../hooks/useSkillsQueries";
import type {
  SkillField,
  SkillLevelLabels,
  StandardRequirement,
  StandardRevision,
} from "../types/skills";
import { PROFICIENCY_LEVELS, resolveLevelLabel } from "../utils/proficiencyLevels";

const MAX_REQUIREMENTS = 250;

function followingDate(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function pickerOption(row: { id: number; name: string; code: string }) {
  return { value: String(row.id), label: row.name, description: row.code };
}

function PickerLabel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {children}
    </div>
  );
}

function LoadError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <p role="alert" className="text-sm">
      {label}{" "}
      <Button size="sm" variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </p>
  );
}

function CategoryBindings({ field }: { field: SkillField }) {
  const query = useStandardsCategories();
  const bind = useBindStandardCategory();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const category = query.data?.find((item) => String(item.id) === categoryId);
  const bound = category?.tech_id === field.id;

  const changeBinding = () => {
    if (!category) return;
    setMessage("");
    bind.mutate(
      { categoryId: category.id, techId: bound ? null : field.id },
      { onSuccess: () => setMessage(bound ? "Category unbound." : "Category bound.") }
    );
  };

  return (
    <section aria-label="Category bindings" className="border-border space-y-3 border-t pt-4">
      <h3 className="font-medium">Category bindings</h3>
      <p className="text-muted-foreground text-sm">
        {field.categories.length
          ? field.categories
              .map((item) => (item.is_active ? item.name : `${item.name} (inactive)`))
              .join(", ")
          : "No categories bound to this Field."}
      </p>
      {query.isLoading && (
        <p role="status" className="text-sm">
          Loading categories…
        </p>
      )}
      {query.isError && (
        <LoadError label="Could not load categories." onRetry={() => void query.refetch()} />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1">
          <PickerLabel label="Category">
            <SearchableCombobox
              ariaLabel="Category"
              options={(query.data ?? []).map(pickerOption)}
              value={categoryId}
              onChange={(value) => {
                setCategoryId(value);
                setMessage("");
                bind.reset();
              }}
              disabled={bind.isPending || query.isError || !query.data?.length}
            />
          </PickerLabel>
        </div>
        <Button
          size="control"
          variant="outline"
          disabled={!category || bind.isPending || query.isError}
          onClick={changeBinding}
        >
          {bound ? "Unbind category" : "Bind category"}
        </Button>
      </div>
      {category?.tech_id != null && !bound && (
        <p className="text-muted-foreground text-sm">
          This category is already bound to another Field. Binding it here moves it.
        </p>
      )}
      {bind.isError && (
        <p role="alert" className="text-sm">
          {extractApiErrorMessage(bind.error, "Could not update the category binding.")}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}

function RequirementSummary({
  requirement,
  name,
  labels,
}: {
  requirement: StandardRequirement;
  name: string;
  labels: SkillLevelLabels;
}) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1 text-sm">
      <span>{name}</span>
      <span className="flex items-center gap-2">
        <span>
          L{requirement.required_level} {resolveLevelLabel(requirement.required_level, labels)}
        </span>
        {requirement.is_critical && <Badge variant="warning">Critical</Badge>}
      </span>
    </li>
  );
}

function RevisionHistory({
  revisions,
  labels,
  effectiveId,
}: {
  revisions: StandardRevision[];
  labels: SkillLevelLabels;
  effectiveId?: number;
}) {
  return (
    <section aria-label="Revision history" className="border-border space-y-2 border-t pt-4">
      <h3 className="font-medium">Revision history</h3>
      {revisions.length === 0 && (
        <p className="text-muted-foreground text-sm">No published revisions.</p>
      )}
      {revisions.map((revision) => (
        <details key={revision.id} className="border-border border-b py-2">
          <summary className="focus-visible:outline-ring cursor-pointer rounded-xs text-sm focus-visible:outline-2">
            <span className="font-medium">{formatDateDDMMYYYY(revision.effective_from)}</span>{" "}
            {revision.id === effectiveId && <Badge variant="success">Effective</Badge>}{" "}
            {revision.requirements.length === 0 && <Badge variant="neutral">Retirement</Badge>}
          </summary>
          <p className="text-muted-foreground py-2 text-sm">
            Published by {revision.publisher_name ?? "Deleted user"} on{" "}
            {formatDateTime(revision.published_at)}
          </p>
          <ul>
            {revision.requirements.map((row) => (
              <RequirementSummary
                key={row.skill_id}
                requirement={row}
                labels={labels}
                name={
                  row.skill_is_active && row.category_is_active
                    ? row.skill_name
                    : `${row.skill_name} (inactive)`
                }
              />
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}

function GradeStandardEditor({
  field,
  grade,
  labels,
}: {
  field: SkillField;
  grade: SkillField["levels"][number];
  labels: SkillLevelLabels;
}) {
  const history = useStandardRevisions(grade.id);
  const skillsQuery = useStandardsActiveSkills();
  const publish = usePublishStandard();
  const dateId = useId();
  const [requirements, setRequirements] = useState<StandardRequirement[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [retiring, setRetiring] = useState(false);
  const [review, setReview] = useState(false);
  const [published, setPublished] = useState(false);

  const revisions = history.data ?? [];
  const latest = revisions[0];
  const today = currentBusinessDateISO();
  const effective = revisions.find((row) => row.effective_from <= today);
  const earliest = followingDate(
    latest && latest.effective_from > today ? latest.effective_from : today
  );
  const date = effectiveFrom || earliest;
  const categoryIds = new Set(
    field.categories.filter((category) => category.is_active).map((category) => category.id)
  );
  const eligibleSkills = (skillsQuery.data ?? []).filter((skill) =>
    categoryIds.has(skill.category)
  );
  const eligibleById = new Map(eligibleSkills.map((skill) => [skill.id, skill]));
  const historicalNames = new Map(
    revisions.flatMap((revision) =>
      revision.requirements.map((row) => [row.skill_id, row.skill_name])
    )
  );
  const skillName = (id: number) =>
    eligibleById.get(id)?.name ?? historicalNames.get(id) ?? `Skill ${id}`;
  const selectedIds = new Set(requirements.map((requirement) => requirement.skill_id));
  const candidates = eligibleSkills.filter((skill) => !selectedIds.has(skill.id));
  const invalid = requirements.some((row) => !eligibleById.has(row.skill_id));
  const ready =
    !history.isError &&
    !!history.data &&
    date >= earliest &&
    !publish.isPending &&
    (retiring
      ? !!latest?.requirements.length
      : !skillsQuery.isError && requirements.length > 0 && !invalid);

  const updateRequirement = (id: number, change: Partial<StandardRequirement>) =>
    setRequirements((rows) =>
      rows.map((row) => (row.skill_id === id ? { ...row, ...change } : row))
    );

  const confirm = () => {
    if (!ready) return;
    publish.mutate(
      {
        tech_level_id: grade.id,
        effective_from: date,
        requirements: retiring ? [] : requirements,
      },
      {
        onSuccess: () => {
          setReview(false);
          setRequirements([]);
          setEffectiveFrom("");
          setRetiring(false);
          setPublished(true);
        },
        onError: () => setReview(false),
      }
    );
  };

  return (
    <>
      <section aria-label="Draft Standard" className="border-border space-y-4 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">Draft Standard for {grade.name}</h3>
          <Button
            size="sm"
            variant="outline"
            disabled={!latest?.requirements.length || publish.isPending}
            onClick={() => {
              setRetiring(false);
              setPublished(false);
              setRequirements(
                latest.requirements.map(({ skill_id, required_level, is_critical }) => ({
                  skill_id,
                  required_level,
                  is_critical,
                }))
              );
            }}
          >
            Copy latest revision
          </Button>
        </div>
        {skillsQuery.isLoading && (
          <p role="status" className="text-sm">
            Loading skills…
          </p>
        )}
        {skillsQuery.isError && (
          <LoadError
            label="Could not load eligible skills."
            onRetry={() => void skillsQuery.refetch()}
          />
        )}
        {!retiring && (
          <>
            <ul className="divide-border divide-y">
              {requirements.map((row) => (
                <li key={row.skill_id} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 text-sm font-medium">
                    {skillName(row.skill_id)}{" "}
                    {!eligibleById.has(row.skill_id) && (
                      <Badge variant="warning">Unavailable</Badge>
                    )}
                  </span>
                  <Select
                    value={String(row.required_level)}
                    onValueChange={(value) =>
                      updateRequirement(row.skill_id, { required_level: Number(value) })
                    }
                  >
                    <SelectTrigger
                      className="w-auto"
                      aria-label={`Required level for ${skillName(row.skill_id)}`}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROFICIENCY_LEVELS.map(({ level }) => (
                        <SelectItem key={level} value={String(level)}>
                          L{level} {resolveLevelLabel(level, labels)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label className="inline-flex items-center gap-2 text-sm">
                    <Checkbox
                      aria-label={`Critical for ${skillName(row.skill_id)}`}
                      checked={row.is_critical}
                      onCheckedChange={(value) =>
                        updateRequirement(row.skill_id, { is_critical: value === true })
                      }
                    />
                    Critical
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${skillName(row.skill_id)}`}
                    onClick={() =>
                      setRequirements((rows) =>
                        rows.filter((item) => item.skill_id !== row.skill_id)
                      )
                    }
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            {invalid && skillsQuery.data && (
              <p className="text-muted-foreground text-sm">
                Remove unavailable skills before publishing.
              </p>
            )}
            <PickerLabel label="Add skill">
              <SearchableCombobox
                ariaLabel="Add skill"
                options={candidates.map(pickerOption)}
                value={null}
                placeholder={candidates.length ? "Choose a skill" : "No eligible skills available"}
                disabled={!candidates.length || requirements.length >= MAX_REQUIREMENTS}
                onChange={(id) => {
                  if (!id) return;
                  setPublished(false);
                  setRequirements((rows) => [
                    ...rows,
                    { skill_id: Number(id), required_level: 1, is_critical: false },
                  ]);
                }}
              />
            </PickerLabel>
            {requirements.length >= MAX_REQUIREMENTS && (
              <p className="text-muted-foreground text-sm">Maximum 250 requirements reached.</p>
            )}
          </>
        )}
        {!!latest?.requirements.length && (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={retiring}
              onCheckedChange={(value) => {
                setRetiring(value === true);
                setPublished(false);
              }}
            />
            Retire the current Standard
          </label>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <FormField
            id={dateId}
            label="Effective from"
            type="date"
            min={earliest}
            value={date}
            onChange={setEffectiveFrom}
            helper="Business date in Europe/Tirane."
            error={date < earliest ? `Choose ${formatDateDDMMYYYY(earliest)} or later.` : undefined}
          />
          <Button
            size="control"
            disabled={!ready}
            onClick={() => {
              publish.reset();
              setPublished(false);
              setReview(true);
            }}
          >
            Review publication
          </Button>
        </div>
        {publish.isError && (
          <p role="alert" className="text-sm">
            {extractApiErrorMessage(publish.error, "Could not publish the Standard.")}
          </p>
        )}
        {published && (
          <p role="status" className="text-sm">
            Standard revision published.
          </p>
        )}
      </section>
      {history.isLoading && (
        <p role="status" className="text-sm">
          Loading revision history…
        </p>
      )}
      {history.isError && (
        <LoadError
          label="Could not load revision history."
          onRetry={() => void history.refetch()}
        />
      )}
      {history.data && (
        <RevisionHistory revisions={revisions} labels={labels} effectiveId={effective?.id} />
      )}
      {review && (
        <ConfirmDialog
          open={review}
          onOpenChange={(open) => {
            if (!publish.isPending) setReview(open);
          }}
          title={retiring ? "Review Standard retirement" : "Review Standard publication"}
          description={`${field.name} · ${grade.name} · Effective ${formatDateDDMMYYYY(date)}. Published revisions are permanent.`}
          confirmLabel={retiring ? "Publish retirement" : "Publish Standard"}
          isConfirming={publish.isPending}
          confirmDisabled={!ready}
          onConfirm={confirm}
        >
          {retiring ? (
            <p className="text-sm">The Grade will have zero requirements from this date.</p>
          ) : (
            <ul>
              {requirements.map((row) => (
                <RequirementSummary
                  key={row.skill_id}
                  requirement={row}
                  name={skillName(row.skill_id)}
                  labels={labels}
                />
              ))}
            </ul>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

export function StandardsEditorSection({ labels }: { labels: SkillLevelLabels }) {
  const fields = useStandardsFields();
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [gradeId, setGradeId] = useState<string | null>(null);
  const field = fields.data?.find((item) => String(item.id) === fieldId);
  const grade = field?.levels.find((item) => String(item.id) === gradeId);

  return (
    <GlassCard className="space-y-4 p-6">
      <h2 className="text-lg font-semibold">Skills Standards</h2>
      {fields.isLoading && (
        <p role="status" className="text-sm">
          Loading Fields…
        </p>
      )}
      {fields.isError && (
        <LoadError label="Could not load Fields." onRetry={() => void fields.refetch()} />
      )}
      {fields.data?.length === 0 && (
        <p className="text-muted-foreground text-sm">There are no active Fields.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <PickerLabel label="Field">
          <SearchableCombobox
            ariaLabel="Field"
            options={(fields.data ?? []).map(pickerOption)}
            value={fieldId}
            onChange={(id) => {
              setFieldId(id);
              setGradeId(null);
            }}
            disabled={!fields.data?.length}
          />
        </PickerLabel>
        <PickerLabel label="Grade">
          <SearchableCombobox
            ariaLabel="Grade"
            options={(field?.levels ?? []).map(pickerOption)}
            value={gradeId}
            onChange={setGradeId}
            disabled={!field?.levels.length}
            placeholder={field && !field.levels.length ? "No active Grades" : "Choose a Grade"}
          />
        </PickerLabel>
      </div>
      {field && <CategoryBindings key={`field-${field.id}`} field={field} />}
      {field && grade && (
        <GradeStandardEditor
          key={`grade-${grade.id}`}
          field={field}
          grade={grade}
          labels={labels}
        />
      )}
    </GlassCard>
  );
}
