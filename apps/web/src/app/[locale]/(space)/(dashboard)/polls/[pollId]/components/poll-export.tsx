"use client";

import { Button } from "@rallly/ui/button";
import { DownloadIcon } from "lucide-react";
import { useCsvExporter } from "@/features/poll/components/manage-poll/use-csv-exporter";
import { Trans } from "@/i18n/client";
import { PollSectionHeader } from "./poll-section";

/** Every response as a spreadsheet, for working with outside Rallly. */
export function PollExport() {
  const { exportToCsv } = useCsvExporter();
  return (
    <section aria-labelledby="poll-export">
      <PollSectionHeader
        id="poll-export"
        title={<Trans i18nKey="pollExportHeading" defaults="Export" />}
        description={
          <Trans
            i18nKey="pollExportDescription"
            defaults="Download every response as a CSV file to open in a spreadsheet."
          />
        }
        action={
          <Button onClick={exportToCsv}>
            <DownloadIcon data-icon="inline-start" aria-hidden="true" />
            <Trans i18nKey="exportToCsv" defaults="Export to CSV" />
          </Button>
        }
      />
    </section>
  );
}
