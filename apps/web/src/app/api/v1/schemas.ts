import * as z from "zod";
import { pollConferencingSchema } from "@/features/conferencing/schema";
import { CONTACT_GROUP_MAX_CONTACTS } from "@/features/contact/group/constants";
import { contactGroupNameSchema } from "@/features/contact/group/schema";
import {
  contactEmailSchema,
  contactNameSchema,
} from "@/features/contact/schema";
import { MAX_POLL_TITLE_LENGTH } from "@/features/poll/constants";
import { resultsVisibilitySchema } from "@/features/poll/schema";
import {
  hasTzOffset,
  MAX_SLOT_GENERATION_DAYS,
} from "@/lib/datetime/slot-generator";
import { timezoneSchema } from "@/lib/utils/timezone-schema";

// Webhook event payloads are documented alongside the API, but the feature
// owns them: the dispatcher builds exactly these shapes.
export {
  pollClosedEventSchema,
  pollCreatedEventSchema,
  pollDeletedEventSchema,
  pollParticipantCreatedEventSchema,
  pollParticipantDeletedEventSchema,
  pollParticipantUpdatedEventSchema,
  pollReopenedEventSchema,
  pollScheduledEventSchema,
  pollUpdatedEventSchema,
  webhookEventSchema,
  webhookEventTypeSchema,
} from "@/features/webhook/schema";

export const dateSchema = z.iso.date().meta({
  description: "Date in YYYY-MM-DD format",
  example: "2027-03-01",
});

export const timeSchema = z.iso.time({ precision: -1 }).meta({
  description: "Time in HH:mm (24-hour) format",
  example: "09:30",
});

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
type Weekday = (typeof WEEKDAYS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

const daySpan = (startDate: string, endDate: string) =>
  (Date.parse(endDate) - Date.parse(startDate)) / DAY_MS;

// A calendar date has the same weekday in every zone, so no zone is needed.
const rangeIncludesWeekday = (
  startDate: string,
  endDate: string,
  days: ReadonlyArray<Weekday>,
) => {
  const wanted = new Set(days.map((day) => WEEKDAYS.indexOf(day)));
  const start = Date.parse(startDate);
  const span = daySpan(startDate, endDate);
  for (let offset = 0; offset <= Math.min(span, 6); offset++) {
    // getUTCDay: 0 = Sunday; WEEKDAYS starts on Monday.
    const weekday = (new Date(start + offset * DAY_MS).getUTCDay() + 6) % 7;
    if (wanted.has(weekday)) return true;
  }
  return false;
};

const minutesOfDay = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const durationSchema = z.number().int().min(15).max(1440);

export const slotGeneratorSchema = z
  .strictObject({
    startDate: dateSchema.meta({
      description: "First day of the range to generate slots on, inclusive.",
      example: "2027-03-01",
    }),
    endDate: dateSchema.meta({
      description:
        "Last day of the range, inclusive. The range must span fewer than 366 days.",
      example: "2027-03-05",
    }),
    days: z
      .array(z.enum(WEEKDAYS))
      .min(1)
      .default([...WEEKDAYS])
      .meta({
        description:
          "Days of the week to generate slots on. Days in the range that are not listed are skipped. Defaults to every day.",
        example: ["mon", "tue", "wed", "thu", "fri"],
      }),
    from: timeSchema.meta({
      description:
        "Earliest slot start on each day, as a wall clock time in `timeZone`.",
      example: "09:00",
    }),
    to: timeSchema.meta({
      description:
        "End of the daily window, as a wall clock time in `timeZone`. A slot is only generated if it ends at or before this time.",
      example: "17:00",
    }),
    interval: durationSchema.optional().meta({
      description:
        "Minutes between consecutive slot starts. Defaults to `duration`, which produces back to back slots.",
      example: 60,
    }),
  })
  // Reject over-long ranges up front rather than silently truncating at the
  // generator's MAX_SLOT_GENERATION_DAYS cap.
  .refine(
    (data) => {
      const span = daySpan(data.startDate, data.endDate);
      return span >= 0 && span < MAX_SLOT_GENERATION_DAYS;
    },
    {
      message: `The date range must span fewer than ${MAX_SLOT_GENERATION_DAYS} days, with endDate on or after startDate.`,
      path: ["endDate"],
    },
  )
  .refine((data) => minutesOfDay(data.to) > minutesOfDay(data.from), {
    message: "Must be later than `from`. Windows cannot cross midnight.",
    path: ["to"],
  })
  .refine(
    (data) =>
      daySpan(data.startDate, data.endDate) < 0 ||
      rangeIncludesWeekday(data.startDate, data.endDate, data.days),
    {
      message: "None of the listed days fall between startDate and endDate.",
      path: ["days"],
    },
  )
  .meta({
    id: "SlotGenerator",
    title: "Slot generator",
    description:
      "Expands into one slot of `duration` minutes every `interval` minutes between `from` and `to`, on each listed day of the week between `startDate` and `endDate`. Slots that would not end by `to` are not generated.",
  });

const dateOptionInputSchema = z
  .strictObject({
    date: dateSchema.meta({
      description: "Calendar day to offer, as a floating `YYYY-MM-DD` date.",
      example: "2027-03-01",
    }),
  })
  .meta({
    id: "DateOptionInput",
    title: "Date option",
    description: "One all-day option. The same shape `DateOption` returns.",
  });

const timeOptionInputSchema = z
  .strictObject({
    startTime: z.iso.datetime({ local: true, offset: true }).meta({
      description:
        "ISO datetime start time. A string without an offset is wall clock time in `timeZone` (`2027-03-01T09:00:00` with `timeZone: Europe/London` means 09:00 in London) and requires `timeZone`. A string with an offset or `Z` is an absolute instant.",
      example: "2027-03-01T09:00:00",
    }),
    duration: durationSchema.optional().meta({
      description:
        "Length of this slot in minutes. Defaults to the poll's `duration`.",
      example: 30,
    }),
  })
  .meta({
    id: "TimeOptionInput",
    title: "Time option",
    description: "One time slot. The same shape `TimeOption` returns.",
  });

const pollSettingsFields = {
  title: z
    .string()
    .trim()
    .min(1)
    .max(MAX_POLL_TITLE_LENGTH)
    .meta({ example: "Team sync" }),
  description: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .meta({ example: "Pick a time that works for everyone" }),
  location: z.string().trim().max(255).optional().meta({
    description: "Where the event takes place, as free text.",
    example: "Conference Room A",
  }),
  conferencing: pollConferencingSchema.optional().meta({
    description:
      "The video call for the event. `meet`, `zoom`, `teams` and `webex` need the organizer to have connected that account in their Conferencing settings; the meeting link is created when the poll is scheduled. `custom` names any call, with an optional link participants join with.",
    examples: [
      { provider: "zoom" },
      {
        provider: "custom",
        label: "Microsoft Teams",
        uri: "https://teams.microsoft.com/l/meetup-join/abc",
      },
    ],
  }),
  requireEmail: z.boolean().optional().meta({
    description: "Require participants to provide their email address",
    example: true,
  }),
  hideParticipants: z.boolean().optional().meta({
    description:
      "Hide the participant list, so participants can't see who else is taking part. Always true when `resultsVisibility` is `never`.",
    example: false,
  }),
  resultsVisibility: resultsVisibilitySchema.optional().meta({
    description:
      "When participants can see how many votes each option has: `always`, `afterResponse` (once they have responded themselves) or `never`. With `never`, participants see only their own response, not how many others there are, the participant list is hidden and comments are disabled. Defaults to `always`.",
    example: "afterResponse",
  }),
  hideScores: z.boolean().optional().meta({
    description:
      "Use `resultsVisibility` instead. `true` is the same as `afterResponse` and `false` the same as `always`. Ignored when `resultsVisibility` is sent.",
    deprecated: true,
    example: false,
  }),
  disableComments: z.boolean().optional().meta({
    description:
      "Disable the comments section. Defaults to true: new polls have comments disabled unless this is set to false. Always true when the participant list is hidden.",
    example: false,
  }),
  allowTentativeVotes: z.boolean().optional().meta({
    description:
      'Allow participants to answer "if need be" as well as yes and no. Defaults to true.',
    example: true,
  }),
  organizer: z
    .strictObject({
      email: z.email().meta({
        description: "Email address of the organizer",
        example: "organizer@example.com",
      }),
    })
    .optional()
    .meta({
      description:
        "Organizer of the poll. Defaults to the space owner if not provided. The organizer must be a member of the space.",
    }),
};

// Strict so a misspelt or unsupported field fails loudly instead of being
// silently ignored.
const createDatePollInputSchema = z
  .strictObject({
    title: pollSettingsFields.title,
    kind: z.literal("date").meta({
      description: "Participants vote on whole days.",
    }),
    description: pollSettingsFields.description,
    location: pollSettingsFields.location,
    conferencing: pollSettingsFields.conferencing,
    requireEmail: pollSettingsFields.requireEmail,
    hideParticipants: pollSettingsFields.hideParticipants,
    resultsVisibility: pollSettingsFields.resultsVisibility,
    hideScores: pollSettingsFields.hideScores,
    disableComments: pollSettingsFields.disableComments,
    allowTentativeVotes: pollSettingsFields.allowTentativeVotes,
    organizer: pollSettingsFields.organizer,
    options: z.array(dateOptionInputSchema).min(1).meta({
      description:
        "Calendar days to offer. Dates are floating calendar days with no timezone, so never convert them through one. Duplicates are removed.",
    }),
  })
  .meta({ id: "CreateDatePollInput", title: "Date poll" });

const createTimePollInputSchema = z
  .strictObject({
    title: pollSettingsFields.title,
    kind: z.literal("time").meta({
      description: "Participants vote on time slots.",
    }),
    description: pollSettingsFields.description,
    location: pollSettingsFields.location,
    conferencing: pollSettingsFields.conferencing,
    requireEmail: pollSettingsFields.requireEmail,
    hideParticipants: pollSettingsFields.hideParticipants,
    resultsVisibility: pollSettingsFields.resultsVisibility,
    hideScores: pollSettingsFields.hideScores,
    disableComments: pollSettingsFields.disableComments,
    allowTentativeVotes: pollSettingsFields.allowTentativeVotes,
    organizer: pollSettingsFields.organizer,
    timeZone: timezoneSchema.optional().meta({
      description:
        "IANA time zone the times are written in. Datetime strings without an offset and generator windows are read in this zone. Required when any `startTime` has no offset or `generators` is set.",
      example: "Europe/London",
    }),
    displayTimeZone: timezoneSchema.nullable().optional().meta({
      description:
        "IANA time zone participants see the times in. Omit it, or send `null`, to show every participant the times in their own time zone.",
      example: "Europe/London",
    }),
    duration: durationSchema.optional().meta({
      description:
        "Default slot length in minutes. Required when `generators` is set or an option omits its own `duration`.",
      example: 30,
    }),
    options: z.array(timeOptionInputSchema).min(1).optional().meta({
      description:
        "Explicit slots. Provide `options`, `generators` or both. Duplicates are removed.",
    }),
    generators: z.array(slotGeneratorSchema).min(1).optional().meta({
      description:
        "Slot generators. Each expands into recurring slots from a schedule and the result is appended to `options`.",
    }),
  })
  // These rules do not survive JSON Schema conversion; the field
  // descriptions state them instead.
  .superRefine((data, ctx) => {
    if (data.timeZone === undefined) {
      data.options?.forEach((option, index) => {
        if (!hasTzOffset(option.startTime)) {
          ctx.addIssue({
            code: "custom",
            path: ["options", index, "startTime"],
            message:
              "Has no offset. Send a `timeZone` to read it in, or add an offset such as `Z` or `+01:00`.",
          });
        }
      });
      if (data.generators) {
        ctx.addIssue({
          code: "custom",
          path: ["timeZone"],
          message:
            "Required when `generators` is set, because the daily window is wall clock time in `timeZone`.",
        });
      }
    }
    if (!data.options && !data.generators) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "Provide `options`, `generators` or both.",
      });
    }
    if (data.duration === undefined) {
      data.options?.forEach((option, index) => {
        if (option.duration === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["options", index, "duration"],
            message: "Required when the poll has no default `duration`.",
          });
        }
      });
      if (data.generators) {
        ctx.addIssue({
          code: "custom",
          path: ["duration"],
          message: "Required when `generators` is set.",
        });
      }
      return;
    }
    const { duration } = data;
    data.generators?.forEach((generator, index) => {
      const window = minutesOfDay(generator.to) - minutesOfDay(generator.from);
      if (window > 0 && window < duration) {
        ctx.addIssue({
          code: "custom",
          path: ["generators", index, "to"],
          message: `The window from ${generator.from} to ${generator.to} is shorter than the ${duration} minute duration.`,
        });
      }
    });
  })
  .meta({ id: "CreateTimePollInput", title: "Time poll" });

export const createPollInputSchema = z
  .discriminatedUnion(
    "kind",
    [createDatePollInputSchema, createTimePollInputSchema],
    {
      error: 'kind must be "date" or "time"',
    },
  )
  .meta({
    id: "CreatePollInput",
    description:
      "`kind` chooses what participants vote on: whole days (`date`) or time slots (`time`). The request mirrors the poll the API returns: the same settings, and `options` in the same shape as the response.",
    discriminator: {
      propertyName: "kind",
      mapping: {
        date: "#/components/schemas/CreateDatePollInput",
        time: "#/components/schemas/CreateTimePollInput",
      },
    },
  });

const addedTimeOptionInputSchema = z
  .strictObject({
    startTime: z.iso.datetime({ local: true, offset: true }).meta({
      description:
        "ISO datetime start time. A string without an offset is wall clock time in the poll's `timeZone`. A string with an offset or `Z` is an absolute instant, which a poll with `floating: true` does not accept.",
      example: "2027-03-01T09:00:00",
    }),
    duration: durationSchema.meta({
      description: "Length of this slot in minutes.",
      example: 30,
    }),
  })
  .meta({ id: "AddedTimeOptionInput", title: "Time option" });

export const updatePollInputSchema = z
  .strictObject({
    title: pollSettingsFields.title.optional(),
    description: pollSettingsFields.description.unwrap().nullable().optional(),
    location: pollSettingsFields.location.unwrap().nullable().optional().meta({
      description:
        "Where the event takes place, as free text. `null` removes it.",
      example: "Conference Room A",
    }),
    conferencing: pollConferencingSchema
      .nullable()
      .optional()
      .meta({
        description:
          "The video call for the event, as in `POST /polls`. `null` removes it.",
        example: { provider: "zoom" },
      }),
    displayTimeZone: timezoneSchema.nullable().optional().meta({
      description:
        "IANA time zone participants see the times in, or `null` to show every participant the times in their own time zone. Only for `time` polls with a `timeZone`. The options stay at the same instants.",
      example: "Europe/London",
    }),
    requireEmail: pollSettingsFields.requireEmail,
    hideParticipants: pollSettingsFields.hideParticipants,
    resultsVisibility: z.optional(resultsVisibilitySchema).meta({
      description:
        "When participants can see how many votes each option has: `always`, `afterResponse` (once they have responded themselves) or `never`. `never` also hides the participant list and disables comments; both stay that way when you later change it, until you change them too.",
      example: "afterResponse",
    }),
    disableComments: z.boolean().optional().meta({
      description:
        "Disable the comments section. Always true when the participant list is hidden.",
      example: false,
    }),
    allowTentativeVotes: z.boolean().optional().meta({
      description:
        'Allow participants to answer "if need be" as well as yes and no. Cannot be turned off once a participant has answered "if need be".',
      example: true,
    }),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Send at least one field to change",
  })
  .meta({ id: "UpdatePollInput", minProperties: 1 });

export const addPollOptionsInputSchema = z
  .strictObject({
    options: z
      .array(
        z.union([dateOptionInputSchema, addedTimeOptionInputSchema], {
          error:
            "Send `{ date }` for a date poll, or `{ startTime, duration }` for a time poll.",
        }),
      )
      .min(1)
      .meta({
        description:
          "Options to add, in the shape of the poll's `kind`. An option the poll already has is skipped.",
        example: [{ startTime: "2027-03-03T14:00:00", duration: 60 }],
      }),
  })
  .meta({ id: "AddPollOptionsInput" });

export const errorResponseSchema = z
  .object({
    error: z.object({
      code: z.string().meta({
        description:
          "Machine-readable error code. The full list is in the API description.",
        example: "VALIDATION_ERROR",
      }),
      message: z.string().meta({
        description:
          "Human-readable explanation. For `VALIDATION_ERROR` it names each offending field, e.g. `title: Invalid input: expected string, received undefined; dates.0: Invalid ISO date`.",
        example: "title: Invalid input: expected string, received undefined",
      }),
    }),
  })
  .meta({ id: "ErrorResponse" });

export const deletePollSuccessResponseSchema = z
  .object({
    data: z.object({
      id: z.string().meta({ example: "Xk3pQ9vLm2Ab" }),
      deleted: z.literal(true).meta({ example: true }),
    }),
  })
  .meta({ id: "DeletePollResponse" });

export const deletePollOptionSuccessResponseSchema = z
  .object({
    data: z.object({
      id: z.string().meta({ example: "cm5h8x2k40000q9l4f7e2d3an" }),
      deleted: z.literal(true).meta({ example: true }),
    }),
  })
  .meta({ id: "DeletePollOptionResponse" });

export const pollStatusSchema = z
  .enum(["open", "closed", "scheduled", "canceled"])
  .meta({ id: "PollStatus" });

export const pollKindSchema = z.enum(["date", "time"]).meta({
  id: "PollKind",
  description:
    "Whether the poll offers calendar dates (`date`) or time slots (`time`). Determines which option shape the poll uses: every option in a `date` poll has a `date`, every option in a `time` poll has a `startTime` and `duration`.",
  example: "time",
});

export const dateOptionSchema = z
  .object({
    id: z.string().meta({ example: "cm5h8x2k40000q9l4f7e2d3an" }),
    date: z.iso.date().meta({
      description:
        "Calendar date in YYYY-MM-DD format. All-day options are floating dates with no time component and no timezone.",
      example: "2025-01-15",
    }),
  })
  .meta({
    id: "DateOption",
    description: "An all-day option. Only present in polls with `kind: date`.",
  });

export const timeOptionSchema = z
  .object({
    id: z.string().meta({ example: "cm5h8x2k40000q9l4f7e2d3an" }),
    startTime: z.iso.datetime().meta({
      description: "Start of the slot as an ISO 8601 instant in UTC.",
      example: "2025-01-15T09:00:00.000Z",
    }),
    duration: z.int().positive().meta({
      description: "Duration in minutes.",
      example: 30,
    }),
  })
  .meta({
    id: "TimeOption",
    description: "A time slot. Only present in polls with `kind: time`.",
  });

export const pollOptionSchema = z
  .union([dateOptionSchema, timeOptionSchema])
  .meta({
    id: "PollOption",
    description:
      "A poll option. The shape follows the poll's `kind`: a `DateOption` for `date` polls, a `TimeOption` for `time` polls.",
  });

export const pollOrganizerSchema = z
  .object({
    id: z.string().meta({ example: "cm3f7d1qa0000t2k9c6b8h4jr" }),
    name: z.string().meta({ example: "John Doe" }),
    email: z.email().meta({ example: "organizer@example.com" }),
    image: z.string().nullable().meta({
      example: "https://cdn.rallly.co/avatars/cm3f7d1qa0000t2k9c6b8h4jr.jpg",
    }),
  })
  .meta({ id: "PollOrganizer" });

const pollSchema = z
  .object({
    id: z.string().meta({ example: "Xk3pQ9vLm2Ab" }),
    title: z.string().meta({ example: "Team sync" }),
    description: z.string().nullable().meta({
      example: "Pick a time that works for everyone",
    }),
    location: z.string().nullable().meta({ example: "Conference Room A" }),
    conferencing: pollConferencingSchema.nullable().meta({
      description:
        "The video call set on the poll, or `null`. A `meet`, `zoom`, `teams` or `webex` entry names the provider only and never carries a link here, even after the poll is scheduled: scheduling creates the meeting on the scheduled event, and Rallly emails the link to the organizer and the participants it notifies. A `custom` entry carries the organizer's label and, when given, the link.",
      example: { provider: "zoom" },
    }),
    timeZone: z.string().nullable().meta({
      description:
        'The time zone the poll\'s times were entered in. "UTC" for polls created from start times with an offset and no time zone. Null for date polls and legacy polls with floating times.',
      example: "Europe/London",
    }),
    displayTimeZone: z.string().nullable().meta({
      description:
        "IANA time zone participants see the times in, or `null` when each participant sees the times in their own time zone. Always `null` for `date` polls.",
      example: "Europe/London",
    }),
    floating: z.boolean().meta({
      description:
        "True for a legacy time poll whose times have no time zone: each `startTime` is a wall clock time written as UTC, so read its clock time without converting it. New polls are never floating.",
      example: false,
    }),
    status: pollStatusSchema,
    kind: pollKindSchema,
    createdAt: z.iso.datetime().meta({ example: "2025-01-10T12:00:00.000Z" }),
    updatedAt: z.iso.datetime().meta({
      description:
        "When the poll was last modified. Changes when the poll's details, settings or status change.",
      example: "2025-01-12T08:30:00.000Z",
    }),
    organizer: pollOrganizerSchema.nullable().meta({
      description:
        "The space member the poll belongs to. `null` when the organizer's account no longer exists.",
    }),
    requireEmail: z.boolean().meta({
      description: "Whether participants must provide their email address",
      example: false,
    }),
    hideParticipants: z.boolean().meta({
      description:
        "Whether the participant list is hidden, so participants can't see who else is taking part",
      example: false,
    }),
    resultsVisibility: resultsVisibilitySchema.meta({
      description:
        "When participants can see how many votes each option has: `always`, `afterResponse` (once they have responded themselves) or `never`",
      example: "always",
    }),
    hideScores: z.boolean().meta({
      description:
        "Use `resultsVisibility` instead. `true` when it is `afterResponse` or `never`.",
      deprecated: true,
      example: false,
    }),
    disableComments: z.boolean().meta({
      description: "Whether the comments section is disabled",
      example: true,
    }),
    allowTentativeVotes: z.boolean().meta({
      description:
        'Whether participants may cast the tentative "if need be" vote',
      example: true,
    }),
    participantCount: z.int().nonnegative().meta({
      description: "Number of participants who have responded to the poll",
      example: 3,
    }),
    options: z.array(pollOptionSchema),
    adminUrl: z
      .string()
      .meta({ example: "https://app.rallly.co/polls/Xk3pQ9vLm2Ab" }),
    inviteUrl: z
      .string()
      .meta({ example: "https://rallly.co/invite/Xk3pQ9vLm2Ab" }),
  })
  .meta({ id: "Poll" });

export const pollResponseSchema = z
  .object({
    data: pollSchema,
  })
  .meta({ id: "PollResponse" });

export const listPollsQuerySchema = z.object({
  status: pollStatusSchema.optional().meta({
    description: "Filter polls by status. Omit to include all statuses.",
    example: "open",
  }),
  cursor: z.string().optional().meta({
    description:
      "Cursor for pagination. Pass the `nextCursor` value from the previous response to fetch the next page.",
    example: "Xk3pQ9vLm2Ab",
  }),
  limit: z.coerce.number().int().min(1).max(100).default(20).meta({
    description: "Number of polls to return per page (1-100).",
    example: 20,
  }),
});

export const listPollsSuccessResponseSchema = z
  .object({
    data: z.array(pollSchema),
    nextCursor: z.string().nullable().meta({
      description:
        "Cursor to fetch the next page. `null` when there are no more results.",
      example: "Xk3pQ9vLm2Ab",
    }),
  })
  .meta({ id: "ListPollsResponse" });

// Open enum: the response schema accepts any string so a vote type added
// later never fails serialization. The built-in set is documented, not enforced.
export const voteTypeSchema = z.string().meta({
  id: "VoteType",
  description:
    "A participant's answer for an option. The built-in types are `yes` (available), `ifNeedBe` (available if needed) and `no` (unavailable). New types may be added without a version change, so treat unknown values as a vote of an unfamiliar type rather than an error.",
  example: "yes",
});

export const voteCountSchema = z
  .object({
    type: voteTypeSchema,
    count: z.int().nonnegative().meta({
      description: "Number of participants who gave this answer.",
      example: 3,
    }),
  })
  .meta({ id: "VoteCount" });

const optionResultFields = {
  votes: z.array(voteCountSchema).meta({
    description:
      "One entry per vote type the poll offers, in display order, always present with `count: 0` when nobody chose it.",
  }),
  score: z.int().nonnegative().meta({
    description:
      "Opaque ranking value: higher is better. Only comparable between options in the same response. The formula is not part of the contract and may change; do not decode it into vote counts, compare it across polls or threshold on it. Use `votes` for counts.",
    example: 5004,
  }),
  isTopChoice: z.boolean().meta({
    description:
      "Whether this option has the highest `score` in the poll. Several options share the flag when they tie. Always `false` when nobody has voted.",
    example: true,
  }),
};

export const dateOptionResultSchema = dateOptionSchema
  .extend(optionResultFields)
  .meta({
    id: "DateOptionResult",
    description:
      "Results for an all-day option. Only present in polls with `kind: date`.",
  });

export const timeOptionResultSchema = timeOptionSchema
  .extend(optionResultFields)
  .meta({
    id: "TimeOptionResult",
    description:
      "Results for a time slot. Only present in polls with `kind: time`.",
  });

export const optionResultSchema = z
  .union([dateOptionResultSchema, timeOptionResultSchema])
  .meta({
    id: "OptionResult",
    description:
      "Results for one option. The shape follows the poll's `kind`: a `DateOptionResult` for `date` polls, a `TimeOptionResult` for `time` polls.",
  });

export const getPollResultsSuccessResponseSchema = z
  .object({
    data: z.object({
      pollId: z.string().meta({ example: "Xk3pQ9vLm2Ab" }),
      kind: pollKindSchema,
      status: pollStatusSchema.meta({
        description:
          "Current poll status. Polls close automatically when all options are in the past.",
        example: "open",
      }),
      participantCount: z.int().nonnegative().meta({
        description: "Total number of participants",
        example: 8,
      }),
      options: z.array(optionResultSchema),
      highScore: z.int().nonnegative().meta({
        description:
          "The highest `score` among the options. Opaque like `score`: use it to identify the leading options, not as a measurement.",
        example: 5004,
      }),
    }),
  })
  .meta({ id: "GetPollResultsResponse" });

export const availabilitySpanSchema = z
  .object({
    start: z.iso.datetime().meta({
      description: "Start of the span, inclusive, as a UTC instant.",
      example: "2025-01-15T09:00:00.000Z",
    }),
    end: z.iso.datetime().meta({
      description:
        "End of the span, exclusive, as a UTC instant: a 30 minute slot starting at 09:00 ends at 09:30, and the instant 09:30 is not in it.",
      example: "2025-01-15T09:30:00.000Z",
    }),
    allDay: z.boolean().meta({
      description:
        "True for a whole calendar day. The day is a floating date with no timezone, given as `start` at 00:00:00Z on that date and `end` at 00:00:00Z on the next; read the date from `start` and ignore the time of day.",
      example: false,
    }),
    modifiers: z.array(z.string()).meta({
      description:
        "Qualifiers on the availability. `ifNeedBe` means the participant can make it but would rather not. New modifiers may be added without a version change; one you do not recognise still leaves the span available.",
      example: ["ifNeedBe"],
    }),
  })
  .meta({ id: "AvailabilitySpan" });

export const participantSchema = z
  .object({
    id: z.string().meta({ example: "cm5j2r8wb0003q9l4a1x6p0zt" }),
    name: z.string().meta({ example: "Jane Smith" }),
    email: z.string().nullable().meta({ example: "jane@example.com" }),
    createdAt: z.iso.datetime().meta({ example: "2025-01-10T12:00:00.000Z" }),
    editUrl: z.string().meta({
      description:
        "Link that lets the participant change their response without signing in. It is the same link their confirmation email carried. Anyone holding it can edit the response, so share it only with the participant.",
      example:
        "https://rallly.co/invite/Xk3pQ9vLm2Ab?token=Vb3kQ9xTz2LmN8rYw4HsJ6dFg1PcXe7A",
    }),
    availability: z.array(availabilitySpanSchema).meta({
      description:
        "When the participant is available: one span per option they can make, in start order, not merged. Options they cannot make, or did not answer, are absent. Each span matches an option of the poll by its time.",
    }),
  })
  .meta({ id: "Participant" });

export const getPollParticipantsSuccessResponseSchema = z
  .object({
    data: z.array(participantSchema),
  })
  .meta({ id: "GetPollParticipantsResponse" });

export const getPollParticipantSuccessResponseSchema = z
  .object({
    data: participantSchema,
  })
  .meta({ id: "GetPollParticipantResponse" });

export const createPollInviteInputSchema = z
  .strictObject({
    email: z.string().trim().toLowerCase().pipe(z.email()).meta({
      description:
        "The invitee's email address. Compared case insensitively, so a poll has at most one invite per address.",
      example: "alex@example.com",
    }),
    name: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((value) => value || null)
      .meta({
        description:
          "What to call the invitee. When their personal link is opened, it fills in the name on their response; they can still change it. Blank is treated as no name.",
        example: "Alex Kim",
      }),
  })
  .meta({ id: "CreatePollInviteInput" });

export const pollInviteSchema = z
  .object({
    id: z.string().meta({ example: "cm5h8x2k40002q9l4e5f6a7b8" }),
    pollId: z.string().meta({ example: "Xk3pQ9vLm2Ab" }),
    email: z.string().meta({ example: "alex@example.com" }),
    name: z.string().nullable().meta({ example: "Alex Kim" }),
    inviteUrl: z.string().meta({
      description:
        "The invitee's personal link. A response made through it is tied to this invite and starts with their name and email filled in. Anyone holding it can respond as the invitee, so share it only with them.",
      example: "https://rallly.co/invite/Xk3pQ9vLm2Ab?token=abc123",
    }),
    createdAt: z.iso.datetime().meta({ example: "2025-01-10T12:00:00.000Z" }),
  })
  .meta({ id: "PollInvite" });

export const createPollInviteSuccessResponseSchema = z
  .object({
    data: pollInviteSchema,
  })
  .meta({ id: "CreatePollInviteResponse" });

export const pollInviteListItemSchema = pollInviteSchema
  .extend({
    openedAt: z.iso.datetime().nullable().meta({
      description:
        "When the invitee first opened their personal link, or `null` if no open was recorded. Someone who has responded may still have `null` here, so use `participantId` to tell who has responded. Kept when an invite is removed and sent again.",
      example: "2025-01-11T08:15:00.000Z",
    }),
    participantId: z.string().nullable().meta({
      description:
        "The participant created when the invitee responded through their personal link, or `null` while the invite is pending. A response made through the poll's shared link is not matched to an invite, even with the same email address. Returns to `null` if the response is deleted.",
      example: "cm5j2r8wb0003q9l4a1x6p0zt",
    }),
  })
  .meta({ id: "PollInviteListItem" });

export const getPollInvitesSuccessResponseSchema = z
  .object({
    data: z.array(pollInviteListItemSchema),
  })
  .meta({ id: "GetPollInvitesResponse" });

const optionIdField = z.string().min(1).meta({
  description:
    "The option to schedule the poll on. Must be one of the poll's `options`.",
  example: "cm5h8x2k40000q9l4f7e2d3an",
});

const notifyOrganizerField = z.boolean().default(true).meta({
  description:
    "Whether Rallly emails the poll organizer the booked time with a calendar file. Defaults to `true`. Set it to `false` when your own system already tells the organizer. Participant emails follow `notify` either way.",
  example: false,
});

export const schedulePollInputSchema = z
  .union(
    [
      z
        .strictObject({
          optionId: optionIdField,
          notify: z.enum(["none", "all"]).default("none").meta({
            description:
              "`none` (the default) emails nobody. `all` emails every participant with an email address at the moment the poll is scheduled, including anyone who responded after you last fetched the participants.",
            example: "all",
          }),
          notifyOrganizer: notifyOrganizerField,
        })
        .meta({
          id: "SchedulePollNotifyAllOrNoneInput",
          title: "Notify everyone or no one",
        }),
      z
        .strictObject({
          optionId: optionIdField,
          notify: z.literal("selected").meta({
            description:
              "Emails only the participants in `notifyParticipantIds`.",
            example: "selected",
          }),
          notifyParticipantIds: z
            .array(z.string().min(1))
            .min(1)
            .meta({
              description:
                "The participants to email. Every id must be a participant of the poll; participants without an email address are skipped.",
              example: ["cm5h8x2k40001q9l4a1b2c3d4"],
            }),
          notifyOrganizer: notifyOrganizerField,
        })
        .meta({
          id: "SchedulePollNotifySelectedInput",
          title: "Notify selected participants",
        }),
    ],
    {
      // A union failure says only "Invalid input". Report the issues of the
      // shape the request was aiming for, so the message names the field.
      error: (issue) => {
        if (issue.code !== "invalid_union") {
          return undefined;
        }
        const input = issue.input as { notify?: unknown } | null | undefined;
        const branch =
          issue.errors[
            input && typeof input === "object" && input.notify === "selected"
              ? 1
              : 0
          ];
        return branch
          ?.map((i) =>
            i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
          )
          .join("; ");
      },
    },
  )
  .meta({
    id: "SchedulePollInput",
    description:
      '`notify` chooses which participants Rallly emails the chosen time to. `notifyParticipantIds` is required with `notify: "selected"` and not allowed otherwise. `notifyOrganizer` chooses whether the organizer gets their own email.',
  });

export const schedulePollSuccessResponseSchema = z
  .object({
    data: z.object({
      pollId: z.string().meta({ example: "Xk3pQ9vLm2Ab" }),
      optionId: z.string().meta({ example: "cm5h8x2k40000q9l4f7e2d3an" }),
      status: z.literal("scheduled").meta({ example: "scheduled" }),
      notifyParticipantIds: z.array(z.string()).meta({
        description:
          "The participants the request chose to tell, resolved to ids. The `poll.scheduled` webhook carries the same list.",
        example: ["cm5h8x2k40001q9l4a1b2c3d4"],
      }),
    }),
  })
  .meta({ id: "SchedulePollResponse" });

const contactEmailField = contactEmailSchema.meta({
  description:
    "The contact's email address. Compared case insensitively and stored in lowercase. `GET /contacts` never lists two contacts with the same address.",
  example: "alex@example.com",
});

const contactNameField = contactNameSchema.meta({
  description: "The contact's name.",
  example: "Alex Kim",
});

export const createContactInputSchema = z
  .strictObject({ email: contactEmailField, name: contactNameField })
  .meta({ id: "CreateContactInput" });

export const updateContactInputSchema = z
  .strictObject({
    email: contactEmailField.optional(),
    name: contactNameField.optional(),
  })
  .refine(({ email, name }) => email !== undefined || name !== undefined, {
    message: "Send at least one of email and name",
  })
  .meta({ id: "UpdateContactInput", minProperties: 1 });

export const contactSchema = z
  .object({
    id: z.string().meta({ example: "cm5h8x2k40003q9l4c1d2e3f4" }),
    email: z.string().meta({ example: "alex@example.com" }),
    name: z.string().meta({ example: "Alex Kim" }),
    groups: z
      .array(
        z.object({
          id: z.string().meta({ example: "cm5h8x2k40004q9l4g5h6j7k8" }),
          name: z.string().meta({ example: "Committee" }),
        }),
      )
      .meta({ description: "The groups the contact is in, sorted by name." }),
    createdAt: z.iso.datetime().meta({ example: "2027-01-10T12:00:00.000Z" }),
    updatedAt: z.iso.datetime().meta({
      description:
        "When the contact's name or email last changed. Joining or leaving a group does not change it.",
      example: "2027-01-10T12:00:00.000Z",
    }),
  })
  .meta({ id: "Contact" });

export const contactResponseSchema = z
  .object({ data: contactSchema })
  .meta({ id: "ContactResponse" });

export const listContactsQuerySchema = z.object({
  email: contactEmailSchema.optional().meta({
    description:
      "Only return the contact with this exact address, ignoring case. URL-encode it: an unencoded `+` is read as a space.",
    example: "alex@example.com",
  }),
  groupId: z.string().min(1).optional().meta({
    description:
      "Only return contacts in this group. An unknown group matches no one.",
    example: "cm5h8x2k40004q9l4g5h6j7k8",
  }),
  cursor: z.string().optional().meta({
    description:
      "Cursor for pagination. Pass the `nextCursor` value from the previous response to fetch the next page.",
    example: "cm5h8x2k40003q9l4c1d2e3f4",
  }),
  limit: z.coerce.number().int().min(1).max(100).default(20).meta({
    description: "Number of contacts to return per page (1-100).",
    example: 20,
  }),
});

export const listContactsSuccessResponseSchema = z
  .object({
    data: z.array(contactSchema),
    nextCursor: z.string().nullable().meta({
      description:
        "Cursor to fetch the next page. `null` when there are no more results.",
      example: "cm5h8x2k40003q9l4c1d2e3f4",
    }),
  })
  .meta({ id: "ListContactsResponse" });

export const deleteContactSuccessResponseSchema = z
  .object({
    data: z.object({
      id: z.string().meta({ example: "cm5h8x2k40003q9l4c1d2e3f4" }),
      deleted: z.literal(true).meta({ example: true }),
    }),
  })
  .meta({ id: "DeleteContactResponse" });

const contactGroupInputSchema = z.strictObject({
  name: contactGroupNameSchema.meta({
    description:
      "The group's name. Compared case insensitively: two groups cannot have the same name.",
    example: "Committee",
  }),
});

export const createContactGroupInputSchema = contactGroupInputSchema.meta({
  id: "CreateContactGroupInput",
});

export const updateContactGroupInputSchema = contactGroupInputSchema.meta({
  id: "UpdateContactGroupInput",
});

export const addContactsToGroupInputSchema = z
  .strictObject({
    contactIds: z
      .array(z.string().min(1))
      .min(1)
      .max(CONTACT_GROUP_MAX_CONTACTS)
      .meta({
        description:
          "The contacts to add. Those already in the group stay in it.",
        example: ["cm5h8x2k40003q9l4c1d2e3f4"],
      }),
  })
  .meta({ id: "AddContactsToGroupInput" });

export const contactGroupSchema = z
  .object({
    id: z.string().meta({ example: "cm5h8x2k40004q9l4g5h6j7k8" }),
    name: z.string().meta({ example: "Committee" }),
    contactCount: z
      .number()
      .int()
      .meta({
        description: `How many contacts are in the group, at most ${CONTACT_GROUP_MAX_CONTACTS}.`,
        example: 12,
      }),
    createdAt: z.iso.datetime().meta({ example: "2027-01-10T12:00:00.000Z" }),
    updatedAt: z.iso.datetime().meta({
      description:
        "When the group's name last changed. Adding or removing contacts does not change it.",
      example: "2027-01-10T12:00:00.000Z",
    }),
  })
  .meta({ id: "ContactGroup" });

export const contactGroupResponseSchema = z
  .object({ data: contactGroupSchema })
  .meta({ id: "ContactGroupResponse" });

export const listContactGroupsQuerySchema = z.object({
  cursor: z.string().optional().meta({
    description:
      "Cursor for pagination. Pass the `nextCursor` value from the previous response to fetch the next page.",
    example: "cm5h8x2k40004q9l4g5h6j7k8",
  }),
  limit: z.coerce.number().int().min(1).max(100).default(20).meta({
    description: "Number of groups to return per page (1-100).",
    example: 20,
  }),
});

export const listContactGroupsSuccessResponseSchema = z
  .object({
    data: z.array(contactGroupSchema),
    nextCursor: z.string().nullable().meta({
      description:
        "Cursor to fetch the next page. `null` when there are no more results.",
      example: "cm5h8x2k40004q9l4g5h6j7k8",
    }),
  })
  .meta({ id: "ListContactGroupsResponse" });

export const deleteContactGroupSuccessResponseSchema = z
  .object({
    data: z.object({
      id: z.string().meta({ example: "cm5h8x2k40004q9l4g5h6j7k8" }),
      deleted: z.literal(true).meta({ example: true }),
    }),
  })
  .meta({ id: "DeleteContactGroupResponse" });
