import { Trans } from "react-i18next/TransWithoutContext";
import { loadViewerTimeZone } from "@/features/space/loaders";
import { getTranslation } from "@/i18n/server";
import { formatDateTime } from "@/lib/datetime/format";

// Rendered on the server in the viewer's device zone so the line takes its
// space from the first paint. The page is request bound (session reads), so
// reading "now" here is safe.
export async function TodayDate({ className }: { className?: string }) {
  const [{ t, i18n }, timeZone] = await Promise.all([
    getTranslation(),
    loadViewerTimeZone(),
  ]);

  return (
    <p className={className}>
      <Trans
        t={t}
        i18n={i18n}
        ns="app"
        i18nKey="homeTodayIs"
        defaults="Today is {date}"
        values={{
          date: formatDateTime(new Date(), {
            preset: "dateFull",
            locale: i18n.language,
            timeZone,
          }),
        }}
      />
    </p>
  );
}
