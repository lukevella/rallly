import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";

import { useParticipants } from "@/features/poll/client";

const ListNames = ({ participantIds }: { participantIds: string[] }) => {
  const { participants } = useParticipants();

  const participantNameById = participants.reduce<Record<string, string>>(
    (acc, curr) => {
      acc[curr.id] = curr.name;
      return acc;
    },
    {},
  );
  return (
    <ul>
      {participantIds.map((participantId) => (
        <li key={participantId}>{participantNameById[participantId]}</li>
      ))}
    </ul>
  );
};
export const VoteSummaryProgressBar = (props: {
  total: number;
  yes: string[];
  ifNeedBe: string[];
  no: string[];
  /**
   * When false the tentative segment is dropped. A poll that turned the option
   * off after tentative votes were cast still has them, so the segment is kept
   * whenever there are any to show.
   */
  showTentative?: boolean;
}) => {
  const showTentative =
    props.showTentative !== false || props.ifNeedBe.length > 0;

  return (
    <div className="flex h-1.5 grow gap-0.5">
      {props.yes.length > 0 ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                className="h-full rounded-sm bg-green-500 opacity-75 hover:opacity-100"
                style={{
                  width: `${(props.yes.length / props.total) * 100}%`,
                }}
              />
            }
          />
          <TooltipContent side="bottom">
            <ListNames participantIds={props.yes} />
          </TooltipContent>
        </Tooltip>
      ) : null}
      {showTentative && props.ifNeedBe.length > 0 ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                className="h-full rounded-sm bg-amber-400 opacity-75 hover:opacity-100"
                style={{
                  width: `${(props.ifNeedBe.length / props.total) * 100}%`,
                }}
              />
            }
          />
          <TooltipContent side="bottom">
            <ListNames participantIds={props.ifNeedBe} />
          </TooltipContent>
        </Tooltip>
      ) : null}
      {props.no.length > 0 ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <div
                className="h-full rounded-sm bg-gray-500 opacity-75 hover:opacity-100"
                style={{
                  width: `${(props.no.length / props.total) * 100}%`,
                }}
              />
            }
          />
          <TooltipContent side="bottom">
            <ListNames participantIds={props.no} />
          </TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
};
