import type { TFunction } from "i18next";
import type { DemoSpacing, DemoVote } from "./demo-data";

// The demo renders one of these presets. The audience pages (/for/*) show a
// poll that looks like one their reader would actually run, so the screenshot
// argues the case before the copy does.
//
// A preset shows a location or a video call, never both, as most real polls
// do: showing both makes the hybrid case look like the norm.
export type DemoPreset = {
  title: string;
  description: string;
  organizer: string;
  spacing: DemoSpacing;
  participants: { name: string; votes: DemoVote[] }[];
} & (
  | { location: string; conferencing?: never }
  | { conferencing: DemoConferencingProvider; location?: never }
);

// Limited to the providers most visitors recognize at a glance.
export type DemoConferencingProvider = "meet" | "teams" | "zoom";

export type DemoPresetName =
  | "default"
  | "assistants"
  | "committee"
  | "sportsClub"
  | "thesisDefense"
  | "legal"
  | "iepMeeting";

// The space each poll sits in, named as the organization that would run it.
// Proper nouns, so they stay untranslated.
export const demoSpaceNames: Record<DemoPresetName, string> = {
  default: "Brightwater Foundation",
  assistants: "Halden Logistics",
  committee: "Ashford Community Trust",
  sportsClub: "Riverside Rovers FC",
  thesisDefense: "Westbrook University",
  legal: "Mercer Lowe LLP",
  iepMeeting: "Maplewood Elementary",
};

// Votes are indexed against the flattened option list — four Thursdays, two
// slots each — so every participant needs exactly eight, or the scores and the
// winning-column highlight fall out of alignment.
//
// Every preset holds to the same invariant: column five is a "yes" from
// everyone, and no other column ties it.
//
// It has to be column five, not the last one. The floating "You" card overlaps
// the right of the table at every breakpoint, so columns seven and eight are
// never visible — a winner parked there leaves the reader looking at a demo
// with no answer in it. Five sits comfortably inside the visible range.
//
// The highlight lights up every column matching the top score, so a tie would
// highlight several at once and lose the "here is your answer" read. Note the
// score counts "ifNeedBe" as available, so breaking a tie needs a hard "no",
// not an "ifNeedBe".
//
// Presets are built with literal t() calls rather than looked up by key: the
// extractor works by static analysis and removeUnusedKeys is on, so a dynamic
// key would be silently dropped from the locale files.
export function getDemoPreset(
  t: TFunction<"home">,
  preset: DemoPresetName,
): DemoPreset {
  if (preset === "assistants") {
    return {
      title: t("heroDemoAssistantsTitle", {
        ns: "home",
        defaultValue: "Interview panel: Head of Finance",
      }),
      description: t("heroDemoAssistantsDescription", {
        ns: "home",
        defaultValue:
          "Please mark every slot you could make this week. The candidate is flying in on Monday, so I'd like to confirm as early as I can.",
      }),
      organizer: t("heroDemoAssistantsOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      location: t("heroDemoAssistantsRoom", {
        ns: "home",
        defaultValue: "Meeting room 3",
      }),
      spacing: "consecutive",
      participants: assistantsParticipants,
    };
  }

  if (preset === "committee") {
    return {
      title: t("heroDemoCommitteeTitle", {
        ns: "home",
        defaultValue: "Finance committee: Q1 meeting",
      }),
      description: t("heroDemoCommitteeDescription", {
        ns: "home",
        defaultValue:
          "Please mark every date you could attend. We need a majority of members present to be quorate, so do fill this in even if only one date works.",
      }),
      organizer: t("heroDemoCommitteeOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      conferencing: "teams",
      spacing: "weekly",
      participants: committeeParticipants,
    };
  }

  if (preset === "sportsClub") {
    return {
      title: t("heroDemoSportsClubTitle", {
        ns: "home",
        defaultValue: "Pre-season training sessions",
      }),
      description: t("heroDemoSportsClubDescription", {
        ns: "home",
        defaultValue:
          "Pick every session you can make so we know which nights we have the numbers for. Parents, please fill this in for your child.",
      }),
      organizer: t("heroDemoSportsClubOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      location: t("heroDemoSportsClubLocation", {
        ns: "home",
        defaultValue: "Riverside playing fields",
      }),
      spacing: "weekly",
      participants: sportsClubParticipants,
    };
  }

  if (preset === "thesisDefense") {
    return {
      title: t("heroDemoThesisDefenseTitle", {
        ns: "home",
        defaultValue: "Thesis defense: examiner availability",
      }),
      description: t("heroDemoThesisDefenseDescription", {
        ns: "home",
        defaultValue:
          "Please mark the slots you could chair or examine. Times are shown in your own time zone, so there is no need to convert anything.",
      }),
      organizer: t("heroDemoThesisDefenseOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      conferencing: "zoom",
      spacing: "consecutive",
      participants: thesisDefenseParticipants,
    };
  }

  if (preset === "legal") {
    return {
      title: t("heroDemoLegalTitle", {
        ns: "home",
        defaultValue: "Mediation: scheduling conference",
      }),
      description: t("heroDemoLegalDescription", {
        ns: "home",
        defaultValue:
          "Please mark every slot counsel and your client could attend. These are half-day sessions. We will confirm once both sides have responded.",
      }),
      organizer: t("heroDemoLegalOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      conferencing: "zoom",
      spacing: "weekly",
      participants: legalParticipants,
    };
  }

  if (preset === "iepMeeting") {
    return {
      title: t("heroDemoIepMeetingTitle", {
        ns: "home",
        defaultValue: "Annual IEP review for J.M.",
      }),
      description: t("heroDemoIepMeetingDescription", {
        ns: "home",
        defaultValue:
          "Please mark every time you could attend. Parents, if none of these work for you, let me know and I will offer more times.",
      }),
      organizer: t("heroDemoIepMeetingOrganizer", {
        ns: "home",
        defaultValue: "Organized by Sofia Almeida",
      }),
      location: t("heroDemoIepMeetingLocation", {
        ns: "home",
        defaultValue: "Conference room, main office",
      }),
      spacing: "consecutive",
      participants: iepMeetingParticipants,
    };
  }

  return {
    title: t("heroDemoTitle", {
      ns: "home",
      defaultValue: "Q3 Board Meeting",
    }),
    description: t("heroDemoDescription", {
      ns: "home",
      defaultValue:
        "Please pick every time you could attend. We'll go with the one that works for everyone.",
    }),
    organizer: t("heroDemoOrganizer", {
      ns: "home",
      defaultValue: "Organized by Sofia Almeida",
    }),
    conferencing: "meet",
    spacing: "weekly",
    participants: defaultParticipants,
  };
}

// Participant names are sample data and stay untranslated.
const defaultParticipants: DemoPreset["participants"] = [
  {
    name: "Margaret Ellis",
    votes: ["ifNeedBe", "yes", "no", "yes", "yes", "yes", "no", "no"],
  },
  {
    name: "Claire Fontaine",
    votes: ["yes", "yes", "yes", "no", "yes", "yes", "no", "yes"],
  },
  {
    name: "Tom Becker",
    votes: ["yes", "yes", "yes", "yes", "yes", "no", "ifNeedBe", "yes"],
  },
  {
    name: "Grace Okafor",
    votes: ["no", "no", "no", "yes", "yes", "no", "no", "yes"],
  },
];

// An interview panel: four colleagues plus the candidate, who is the one
// external in the room and the reason the poll gets shared as a link. The
// candidate's availability is the tightest, which is what leaves a single slot
// that works for everyone.
const assistantsParticipants: DemoPreset["participants"] = [
  {
    name: "Daniel Whitfield",
    votes: ["no", "ifNeedBe", "no", "no", "yes", "yes", "ifNeedBe", "yes"],
  },
  {
    name: "Amara Osei",
    votes: ["ifNeedBe", "no", "yes", "yes", "yes", "ifNeedBe", "no", "yes"],
  },
  {
    name: "Henrik Lindqvist",
    votes: ["no", "yes", "ifNeedBe", "no", "yes", "yes", "no", "yes"],
  },
  {
    name: "Claire Fontaine",
    votes: ["yes", "no", "no", "ifNeedBe", "yes", "no", "yes", "no"],
  },
  {
    name: "Jordan Reyes",
    votes: ["no", "no", "no", "yes", "yes", "no", "ifNeedBe", "yes"],
  },
];

// A standing committee, where the question is quorum rather than a full house:
// the scattered columns around it are the ones that fall short, and only one
// date clears it comfortably.
const committeeParticipants: DemoPreset["participants"] = [
  {
    name: "Margaret Ellis",
    votes: ["yes", "no", "ifNeedBe", "no", "yes", "no", "yes", "yes"],
  },
  {
    name: "Raymond Osborne",
    votes: ["no", "yes", "no", "yes", "yes", "ifNeedBe", "no", "yes"],
  },
  {
    name: "Fiona Ashworth",
    votes: ["ifNeedBe", "no", "yes", "no", "yes", "yes", "no", "yes"],
  },
  {
    name: "Nathaniel Boakye",
    votes: ["no", "yes", "no", "ifNeedBe", "yes", "no", "yes", "no"],
  },
  {
    name: "Helen Vasquez",
    votes: ["yes", "no", "no", "yes", "yes", "no", "no", "yes"],
  },
];

// A squad: more people than any other preset, which is the point. Weeknight
// availability is patchy and no single early column gets everyone, so the last
// session is the one worth booking the pitch for.
const sportsClubParticipants: DemoPreset["participants"] = [
  {
    name: "Callum Docherty",
    votes: ["yes", "no", "yes", "no", "yes", "yes", "no", "yes"],
  },
  {
    name: "Ines Ferreira",
    votes: ["no", "yes", "no", "yes", "yes", "no", "ifNeedBe", "yes"],
  },
  {
    name: "Marcus Thorne",
    votes: ["ifNeedBe", "yes", "no", "no", "yes", "yes", "no", "no"],
  },
  {
    name: "Aisha Rahman",
    votes: ["no", "no", "yes", "yes", "yes", "ifNeedBe", "yes", "yes"],
  },
  {
    name: "Tobias Lindgren",
    votes: ["yes", "no", "ifNeedBe", "no", "yes", "yes", "yes", "yes"],
  },
  {
    name: "Erin Kavanagh",
    votes: ["no", "ifNeedBe", "yes", "yes", "yes", "no", "no", "yes"],
  },
];

// A defense panel: the smallest group here, and the hardest to align, because
// every member is required and one examiner is external. Nearly every column
// has a hard "no" in it, which is what makes the single clear slot land.
const thesisDefenseParticipants: DemoPreset["participants"] = [
  {
    name: "Ingrid Halvorsen",
    votes: ["no", "yes", "no", "ifNeedBe", "yes", "yes", "no", "no"],
  },
  {
    name: "Samuel Adeyemi",
    votes: ["ifNeedBe", "no", "yes", "no", "yes", "no", "ifNeedBe", "yes"],
  },
  {
    name: "Béatrice Rousseau",
    votes: ["no", "no", "ifNeedBe", "yes", "yes", "no", "yes", "yes"],
  },
  {
    name: "Wei Zhang",
    votes: ["yes", "ifNeedBe", "no", "no", "yes", "no", "no", "yes"],
  },
];

// Two sides plus a neutral: counsel for each party, a client who has to take
// the day off, and the mediator whose diary is the tightest. Everyone is
// required, so the columns where one side is free and the other is not are
// exactly the ones that go nowhere.
const legalParticipants: DemoPreset["participants"] = [
  {
    name: "Katherine Brennan",
    votes: ["yes", "no", "ifNeedBe", "no", "yes", "no", "yes", "yes"],
  },
  {
    name: "Julian Okonkwo",
    votes: ["no", "yes", "yes", "no", "yes", "ifNeedBe", "no", "yes"],
  },
  {
    name: "Rosa Delgado",
    votes: ["ifNeedBe", "yes", "no", "yes", "yes", "no", "yes", "yes"],
  },
  {
    name: "Peter Lindholm",
    votes: ["no", "no", "yes", "ifNeedBe", "yes", "no", "no", "no"],
  },
  {
    name: "Miriam Hassan",
    votes: ["no", "ifNeedBe", "no", "yes", "yes", "yes", "ifNeedBe", "yes"],
  },
];

// An IEP team: a parent who can only make times around work, plus the teacher,
// related service providers and the district representative. The parent's
// column of "no"s is what rules out most of the week, which is the scheduling
// problem the page is about. The title uses initials, as the page advises.
const iepMeetingParticipants: DemoPreset["participants"] = [
  {
    name: "Laura Mendoza",
    votes: ["no", "no", "yes", "no", "yes", "no", "ifNeedBe", "no"],
  },
  {
    name: "David Chen",
    votes: ["yes", "no", "no", "yes", "yes", "yes", "no", "yes"],
  },
  {
    name: "Priya Natarajan",
    votes: ["ifNeedBe", "yes", "no", "yes", "yes", "no", "yes", "yes"],
  },
  {
    name: "Marcus Holloway",
    votes: ["no", "yes", "yes", "no", "yes", "yes", "no", "ifNeedBe"],
  },
  {
    name: "Angela Brooks",
    votes: ["yes", "ifNeedBe", "yes", "ifNeedBe", "yes", "no", "yes", "no"],
  },
];
