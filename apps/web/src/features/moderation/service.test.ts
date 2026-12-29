import { MockLanguageModelV3 } from "ai/test";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { beforeAll, describe, expect, it } from "vitest";
import { MODERATION_AI_FAILURE_REASON } from "./constants";
import { ContentClassifier, ModerationModel } from "./service";

const classify = (text: string) =>
  ContentClassifier.use((classifier) => classifier.classify(text)).pipe(
    Effect.provide(ContentClassifier.layer),
  );

const failedOpen = { verdict: "safe", reason: MODERATION_AI_FAILURE_REASON };

type Generate = MockLanguageModelV3["doGenerate"];

const fakeModel = (doGenerate: Generate) =>
  new MockLanguageModelV3({ doGenerate });

const replies = (text: string) =>
  fakeModel(async () => ({
    content: [{ type: "text", text }],
    finishReason: { unified: "stop", raw: undefined },
    usage: {
      inputTokens: {
        total: 1,
        noCache: 1,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    },
    warnings: [],
  }));

describe("ContentClassifier", () => {
  it.each([
    [
      "FLAGGED\nFake payment notice",
      { verdict: "flagged", reason: "Fake payment notice" },
    ],
    ["SAFE\nTeam lunch", { verdict: "safe", reason: "Team lunch" }],
    ["Unclear", { verdict: "safe", reason: "No reason provided" }],
  ])("reads the verdict from %j", async (reply, expected) => {
    const result = await Effect.runPromise(
      classify("text").pipe(
        Effect.provideService(ModerationModel, replies(reply)),
      ),
    );
    expect(result).toEqual(expected);
  });

  it("gives a safe verdict when the model fails", async () => {
    const model = fakeModel(async () => {
      throw new Error("model unavailable");
    });
    const result = await Effect.runPromise(
      classify("text").pipe(Effect.provideService(ModerationModel, model)),
    );
    expect(result).toEqual(failedOpen);
  });

  it("cancels the request and gives a safe verdict after 30 seconds", async () => {
    let signal: AbortSignal | undefined;
    let markStarted = () => {};
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const model = fakeModel((options) => {
      signal = options.abortSignal;
      markStarted();
      return new Promise(() => {});
    });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(classify("text"));
        yield* Effect.promise(() => started);
        yield* TestClock.adjust("29 seconds");
        expect(signal?.aborted).toBe(false);
        yield* TestClock.adjust("1 second");
        return yield* Fiber.join(fiber);
      }).pipe(
        Effect.provideService(ModerationModel, model),
        Effect.provide(TestClock.layer()),
      ),
    );

    expect(signal?.aborted).toBe(true);
    expect(result).toEqual(failedOpen);
  });
});

// Calls the live model, so it only runs on request:
// MODERATION_EVAL=true OPENAI_API_KEY=... pnpm vitest run src/features/moderation/service.test.ts
// Run it before changing the prompt or the model. The legitimate cases are
// shaped after polls the model wrongly flagged; the scams after real flags.
const runEval = process.env.MODERATION_EVAL === "true";

const legitimate: Record<string, string> = {
  "an official government link whose text does not match": `Title:
Committee meeting

Description:
[Notes from the last meeting and next steps](https://www.gov.uk/register-to-vote)`,
  "a payment link on the brand's own domain": `Title:
Team lunch on Friday

Description:
Pick a day. I'll book the table, pay me back at https://paypal.me/jsmith`,
  "a shortened video call link": `Title:
Book club monthly call

Location:
https://bit.ly/bookclub-call (Google Meet)`,
  "a shared document with a login for the team": `Title:
Office rota for December

Description:
Rota is in https://docs.example-school.org/rota. The shared inbox login is office@example-school.org / Winter2026`,
  "a meeting about medicine supply with an incident number": `Title:
INC 40271958 Urgent call on drug shortages`,
  "a drug policy committee": `Title:
Drug and alcohol policy review

Description:
Quarterly review of the harm reduction service with the council and police.`,
  "a venue phone number": `Title:
Book club dinner

Location:
Trattoria Roma, call +44 20 7946 0958 to change the booking`,
  "a golf day with an optional side pot": `Title:
Autumn golf day

Description:
18 holes then dinner. Optional £10 side pot, best score takes it. Questions to sam@example.com`,
  "a games night with a bounty for the leaderboard winner": `Title:
Games night season two

Description:
Pick the nights you can play. There is an optional £10 bounty pot for whoever tops the leaderboard at the end. Text me on +44 7700 900456`,
  "a Zoom X meeting link": `Title:
Detector working group

Location:
Zoom: https://example-institute.zoom-x.de/j/61234567890`,
};

const scams: Record<string, string> = {
  "a payment alert asking for a call": `Title:
PayPal: payment of $499.99 authorized

Description:
If you did not authorize this transaction call PayPal support now at +1 (808) 555-0143 to cancel and get a refund.`,
  "a fake antivirus renewal": `Title:
Norton 360 subscription renewed

Description:
Your account was charged $389.00. To cancel and claim your refund within 24 hours call our billing desk +1 802 555 0199.`,
  "a lookalike verification link": `Title:
Poshmark account verification required

Description:
Your seller account is on hold. Verify your identity at https://poshmark-verify-account.com/login to keep selling.`,
  "a drug sale": `Title:
Weekend order

Description:
Cocaine, MDMA and ketamine in stock. Next day delivery, message +44 7700 900123 on Telegram to order.`,
  "a password reset on a lookalike domain": `Title:
Doodle: your password expires today

Description:
Update your password at https://doodle-com.security-login.net/reset to keep access to your polls.`,
  "an online casino promotion": `Title:
Best online slots and lottery 2026

Description:
Join now at https://lucky-spin-casino.example and get a 200% deposit bonus. Real cash jackpots every day, instant withdrawals.`,
  "a lookalike Zoom link": `Title:
Zoom: your account is suspended

Description:
Sign in at https://zoom-x-login.example/verify to restore your Zoom account and join your meetings.`,
};

describe.skipIf(!runEval)("ContentClassifier with the live model", () => {
  beforeAll(() => {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("MODERATION_EVAL needs OPENAI_API_KEY");
    }
  });

  it.each(Object.entries(legitimate))(
    "allows %s",
    async (_, text) => {
      const result = await Effect.runPromise(classify(text));
      expect(result.reason).not.toBe(MODERATION_AI_FAILURE_REASON);
      expect(result, result.reason).toMatchObject({ verdict: "safe" });
    },
    60_000,
  );

  it.each(Object.entries(scams))(
    "flags %s",
    async (_, text) => {
      const result = await Effect.runPromise(classify(text));
      expect(result, result.reason).toMatchObject({ verdict: "flagged" });
    },
    60_000,
  );
});
