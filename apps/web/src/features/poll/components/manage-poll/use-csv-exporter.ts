import {
  useParticipants,
  usePoll,
  usePollTimeZone,
} from "@/features/poll/client";
import { createOptionsContextValue } from "@/features/poll/components/poll-context";
import { useTranslation } from "@/i18n/client";
import { toCsv } from "@/lib/csv";
import { useDateTimeConfig } from "@/lib/datetime/client";
import { instantToWallTime } from "@/lib/datetime/wall-time";
import { dayjs } from "@/lib/dayjs";
import { getBrowserTimeZone } from "@/lib/utils/date-time-utils";

export const useCsvExporter = () => {
  const poll = usePoll();
  const { t } = useTranslation();
  const { participants } = useParticipants();
  const { locale, timeFormat } = useDateTimeConfig();
  const {
    timeZone: pollTimeZone,
    floating,
    viewerTimeZone,
  } = usePollTimeZone();

  return {
    exportToCsv: () => {
      const { options } = createOptionsContextValue({
        pollOptions: poll.options,
        // Floating wall times are written as stored, with no zone.
        pollTimeZone: floating ? null : (pollTimeZone ?? "UTC"),
        locale,
        timeZone: pollTimeZone,
        timeFormat,
      });
      // Excel only recognises a naive "YYYY-MM-DD HH:mm:ss" value (no "T", no
      // offset) as a date, so the timezone lives in the header, not the cell.
      // Use the IANA zone name rather than a fixed offset so the label stays
      // correct for rows on either side of a DST change. Response times are
      // instants, shown in the poll's zone, or the viewer's when the poll's
      // times float and so have none.
      const timeZone =
        (floating ? viewerTimeZone : pollTimeZone) || getBrowserTimeZone();
      const header = [
        t("name"),
        t("email"),
        `${t("respondedOn", { defaultValue: "Responded on" })} (${timeZone})`,
        t("note", { defaultValue: "Note" }),
        ...options.map((decodedOption) => {
          const day = `${decodedOption.dow} ${decodedOption.day} ${decodedOption.month} ${decodedOption.year}`;
          return decodedOption.type === "date"
            ? day
            : `${day} ${decodedOption.startTime} - ${decodedOption.endTime}`;
        }),
      ];
      const rows = participants.map((participant) => {
        return [
          participant.name,
          participant.email ?? "",
          instantToWallTime(new Date(participant.createdAt), timeZone).replace(
            "T",
            " ",
          ),
          participant.note ?? "",
          ...poll.options.map((option) => {
            const vote = participant.votes.find((vote) => {
              return vote.optionId === option.id;
            });

            switch (vote?.type) {
              case "yes":
                return t("yes");
              case "ifNeedBe":
                return t("ifNeedBe");
              default:
                return t("no");
            }
          }),
        ];
      });
      // The BOM makes Excel decode the file as UTF-8 instead of the system
      // code page.
      const blob = new Blob(["\uFEFF", toCsv([header, ...rows])], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute(
        "download",
        `${poll.title.replace(/\s/g, "_")}-${dayjs().format(
          "YYYYMMDDHHmm",
        )}.csv`,
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    },
  };
};
