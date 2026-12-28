import { Tooltip, TooltipContent, TooltipTrigger } from "@rallly/ui/tooltip";
import Linkify from "linkify-react";
import type * as React from "react";

// A plain <a>, not <Link>: the href is written by users, and the router must
// never prefetch or handle it.
export const truncateLink = (href: string, text: string, key: number) => {
  const textWithoutProtocol = text.replace(/^https?:\/\//i, "");
  const beginningOfPath = textWithoutProtocol.indexOf("/");
  let finalText = textWithoutProtocol;
  if (beginningOfPath !== -1) {
    finalText = textWithoutProtocol.substring(0, beginningOfPath + 15);
  }

  if (finalText.length === textWithoutProtocol.length) {
    return (
      <a
        className="text-link"
        key={key}
        target="_blank"
        href={href}
        rel="nofollow noreferrer noopener"
      >
        {finalText}
      </a>
    );
  } else {
    finalText += "…";
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              className="text-link"
              target="_blank"
              href={href}
              rel="nofollow noreferrer noopener"
            >
              {finalText}
            </a>
          }
        />
        <TooltipContent className="max-w-md break-all text-xs">
          {href}
        </TooltipContent>
      </Tooltip>
    );
  }
};

const TruncatedLinkify = ({ children }: { children: React.ReactNode }) => {
  return (
    <Linkify
      options={{
        render: ({ attributes, content }) => {
          return truncateLink(
            attributes.href,
            content,
            attributes.key as number,
          );
        },
      }}
    >
      {children}
    </Linkify>
  );
};

export default TruncatedLinkify;
