"use client";

import { subject } from "@casl/ability";
import { Alert, AlertDescription } from "@rallly/ui/alert";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldTitle,
} from "@rallly/ui/field";
import { EyeIcon, LogOutIcon, TrashIcon } from "lucide-react";
import {
  PageSection,
  PageSectionContent,
  PageSectionDescription,
  PageSectionGroup,
  PageSectionHeader,
  PageSectionTitle,
} from "@/components/page-layout";
import { SettingIcon } from "@/components/setting-icon";
import {
  SettingsPage,
  SettingsPageContent,
  SettingsPageDescription,
  SettingsPageHeader,
  SettingsPageTitle,
} from "@/components/settings-layout";
import { useInstancePolicy } from "@/features/instance-policy/client";
import { useSpace } from "@/features/space/client";
import { useAuthedUser } from "@/features/user/client";
import { Trans } from "@/i18n/client";
import { CollaborationSection } from "./components/collaboration-section";
import { CustomBrandingSection } from "./components/custom-branding-section";
import { DeleteSpaceButton } from "./components/delete-space-button";
import { DetailsSection } from "./components/details-section";
import { LeaveSpaceButton } from "./components/leave-space-button";

export function GeneralSettingsPageClient() {
  const { data: space, getMemberAbility } = useSpace();
  const user = useAuthedUser();
  const { spacesAlwaysShared } = useInstancePolicy();
  const ability = getMemberAbility();
  const isAdmin = space.role === "admin";
  const canDeleteSpace = ability.can("delete", subject("Space", { ...space }));
  const isOwner = space.ownerId === user.id;

  return (
    <SettingsPage>
      <SettingsPageHeader>
        <SettingsPageTitle>
          <Trans i18nKey="general" defaults="General" />
        </SettingsPageTitle>
        <SettingsPageDescription>
          <Trans
            i18nKey="generalDescription"
            defaults="Change the settings of your current space"
          />
        </SettingsPageDescription>
      </SettingsPageHeader>
      <SettingsPageContent>
        <PageSectionGroup>
          {!isAdmin ? (
            <Alert variant="note">
              <EyeIcon />
              <AlertDescription>
                <Trans
                  i18nKey="generalSettingsAdminRoleRequired"
                  defaults="You need to be an admin to make changes to this space."
                />
              </AlertDescription>
            </Alert>
          ) : null}
          <DetailsSection disabled={!isAdmin} />
          <CustomBrandingSection disabled={!isAdmin} />
          {!spacesAlwaysShared ? (
            <CollaborationSection disabled={!isAdmin} />
          ) : null}
          {!isOwner || canDeleteSpace ? (
            <PageSection variant="card">
              <PageSectionHeader>
                <PageSectionTitle>
                  <Trans i18nKey="dangerZone" defaults="Danger zone" />
                </PageSectionTitle>
                <PageSectionDescription>
                  <Trans
                    i18nKey="spaceDangerZoneDescription"
                    defaults="Actions that cannot be undone"
                  />
                </PageSectionDescription>
              </PageSectionHeader>
              <PageSectionContent>
                <FieldGroup variant="divided">
                  {!isOwner ? (
                    <Field orientation="responsive">
                      <SettingIcon>
                        <LogOutIcon />
                      </SettingIcon>
                      <FieldContent>
                        <FieldTitle>
                          <Trans i18nKey="leaveSpace" defaults="Leave space" />
                        </FieldTitle>
                        <FieldDescription>
                          <Trans
                            i18nKey="leaveSpaceSettingHint"
                            defaults="Remove yourself from this space and lose access to its polls."
                          />
                        </FieldDescription>
                      </FieldContent>
                      <LeaveSpaceButton
                        shared={space.shared}
                        spaceName={space.name}
                        spaceId={space.id}
                      />
                    </Field>
                  ) : null}
                  {canDeleteSpace ? (
                    <Field orientation="responsive">
                      <SettingIcon>
                        <TrashIcon />
                      </SettingIcon>
                      <FieldContent>
                        <FieldTitle>
                          <Trans
                            i18nKey="deleteSpace"
                            defaults="Delete space"
                          />
                        </FieldTitle>
                        <FieldDescription>
                          <Trans
                            i18nKey="deleteSpaceSettingHint"
                            defaults="Permanently delete this space and everything in it."
                          />
                        </FieldDescription>
                      </FieldContent>
                      <DeleteSpaceButton spaceName={space.name} />
                    </Field>
                  ) : null}
                </FieldGroup>
              </PageSectionContent>
            </PageSection>
          ) : null}
        </PageSectionGroup>
      </SettingsPageContent>
    </SettingsPage>
  );
}
