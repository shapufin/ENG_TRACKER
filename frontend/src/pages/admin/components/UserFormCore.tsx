import React from "react";
import { DatePicker } from "@/components/ui/DatePicker";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { ModalSection } from "@/components/ui/ModalSection";
import { TeamMultiSelect } from "@/components/admin/TeamMultiSelect";
import { TechMultiSelect } from "@/components/admin/TechMultiSelect";
import { InfoCallout } from "@/components/ui/InfoCallout";
import { SwitchField } from "@/components/common/forms/SwitchField";
import { FormInputField, FormRoleCheckboxes, FormTLSelect } from "./userFormFields";
import type { Tech, Team } from "@/types";

interface UserFormCoreForm {
  phone: string;
  teams: number[];
  techs: number[];
  /** Grade held per Tech, keyed by tech id. */
  tech_levels?: Record<number, number | null>;
  albanian_tl: string;
  italian_tl: string;
  is_hr_user: boolean;
  is_italian_tl_role: boolean;
  is_albanian_tl_role: boolean;
  is_cr_admin?: boolean;
  is_hbpr?: boolean;
  is_project_manager?: boolean;
  mfa_required?: boolean;
  hire_date?: string;
}

interface UserFormCoreProps {
  form: UserFormCoreForm;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  updateField: (key: string, value: any) => void;
  prefix: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  teamsData: any[];
  techsData: Tech[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  albanianTLs: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  italianTLs: any[];
  showHireDate?: boolean;
  /** Edit only: the per-person two-factor requirement (create_user does not take it). */
  showMfa?: boolean;
}

export const UserFormCore: React.FC<UserFormCoreProps> = ({
  form,
  updateField,
  prefix,
  teamsData,
  techsData,
  albanianTLs,
  italianTLs,
  showHireDate,
  showMfa,
}) => {
  const teams = (teamsData || []) as unknown as Team[];
  const hbprMode = Boolean(form.is_hbpr);
  // Roles the HBPR switch hides but the form state still holds — they are
  // force-revoked by the roles payload on save, so warn while any is on.
  const hiddenRevocations = [
    form.is_italian_tl_role && "Manager",
    form.is_albanian_tl_role && "Line Manager",
    form.is_cr_admin && "CR Admin",
    form.is_project_manager && "Project Manager",
  ].filter(Boolean) as string[];
  return (
    <>
      <ModalSection title="Assignment" columns={2}>
        <FormInputField
          label="Phone"
          value={form.phone}
          onChange={(v) => updateField("phone", v)}
        />
        {showHireDate && (
          <div className="space-y-2">
            <Label>Hire Date</Label>
            <DatePicker
              value={form.hire_date || ""}
              onChange={(v) => updateField("hire_date", v)}
              placeholder="DD/MM/YYYY"
            />
          </div>
        )}
        <div className="space-y-2">
          <Label>Employment type</Label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked disabled aria-label="Full-time, 40 hours per week" />
            Full-time (40 h/week)
          </label>
        </div>
        {!hbprMode && (
          <>
            <div className="space-y-2">
              <Label>Teams</Label>
              <TeamMultiSelect
                teams={teams}
                value={form.teams}
                onChange={(ids) => updateField("teams", ids)}
                placeholder="No team"
              />
            </div>
            <div className="space-y-2">
              <Label>Tech</Label>
              <TechMultiSelect
                techs={techsData}
                value={form.techs}
                onChange={(ids) => updateField("techs", ids)}
                levelByTech={form.tech_levels ?? {}}
                onLevelChange={(techId, levelId) =>
                  updateField("tech_levels", { ...(form.tech_levels ?? {}), [techId]: levelId })
                }
                placeholder="No Tech"
              />
            </div>
            <FormTLSelect
              label="Line Manager"
              value={form.albanian_tl}
              onChange={(v) => updateField("albanian_tl", v)}
              tls={albanianTLs}
            />
            <FormTLSelect
              label="Manager"
              value={form.italian_tl}
              onChange={(v) => updateField("italian_tl", v)}
              tls={italianTLs}
            />
          </>
        )}
      </ModalSection>
      <ModalSection title="Roles" columns={1}>
        {hbprMode && hiddenRevocations.length > 0 && (
          <InfoCallout
            tone="warning"
            role="status"
            className="text-xs"
            label={`Saving with HBPR checked will revoke: ${hiddenRevocations.join(", ")}. Open HBPR assignments or users still reporting to them may block the save — end those first.`}
          />
        )}
        <FormRoleCheckboxes
          is_hr_user={form.is_hr_user}
          is_italian_tl_role={form.is_italian_tl_role}
          is_albanian_tl_role={form.is_albanian_tl_role}
          is_cr_admin={form.is_cr_admin}
          is_hbpr={form.is_hbpr}
          is_project_manager={form.is_project_manager}
          hbprOnly={hbprMode}
          prefix={prefix}
          onChange={(key, value) => updateField(key, value)}
        />
      </ModalSection>
      {showMfa && (
        <ModalSection title="Security" columns={1}>
          <SwitchField
            id={`${prefix}_mfa_required`}
            label="Require two-factor authentication"
            description="This person must set up an authenticator app and use it to sign in. Applies even when the company-wide requirement is off."
            checked={Boolean(form.mfa_required)}
            onCheckedChange={(v) => updateField("mfa_required", v)}
          />
        </ModalSection>
      )}
    </>
  );
};
