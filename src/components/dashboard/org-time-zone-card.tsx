import { useMemo } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { isValidTimeZone } from "@/convex/lib/timeZone";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { supportedTimeZones } from "@/lib/format";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const timeZoneSchema = z.object({
  timeZone: z.string().refine(isValidTimeZone, "Choose a valid time zone"),
});

/** Every IANA zone, keeping the saved one selectable when the runtime omits it. */
function timeZoneOptions(current: string) {
  const zones = supportedTimeZones();

  return (zones.includes(current) ? zones : [current, ...zones]).map((zone) => ({
    value: zone,
    label: zone,
  }));
}

export function OrgTimeZoneCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateTimeZone);
  const options = useMemo(() => timeZoneOptions(org.timeZone), [org.timeZone]);

  const form = useAppForm({
    defaultValues: { timeZone: org.timeZone },
    validators: { onSubmit: timeZoneSchema },
    onSubmit: async ({ value }) => {
      try {
        await update({ timeZone: value.timeZone });
        resetIfUnedited(form, value, { timeZone: value.timeZone });
        toast.success("Time zone saved");
      } catch (err) {
        toastError(err, "Could not save the time zone");
      }
    },
  });

  useSyncedForm(form, org.timeZone, org._id, () => ({ timeZone: org.timeZone }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Time zone</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="timeZone">
                {(field) => (
                  <field.NativeSelectField
                    id="time-zone"
                    label="Organisation time zone"
                    description="Sets when 'today' changes for upcoming events, and how scheduled and sent times are shown."
                    options={options}
                    disabled={!isAdmin}
                  />
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            {isAdmin ? (
              <form.SubmitButton pendingLabel="Saving…" requireDirty requireNonEmpty={["timeZone"]}>
                Save time zone
              </form.SubmitButton>
            ) : (
              <Text variant="muted">Only admins can edit organisation settings.</Text>
            )}
          </CardFooter>
        </form.AppForm>
      </form>
    </Card>
  );
}
