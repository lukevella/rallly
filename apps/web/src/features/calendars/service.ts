import "server-only";

import { GoogleCalendarService } from "@/features/calendars/google/service";
import type { CredentialsInfo } from "@/features/credentials/data";
import { createGoogleAuth } from "@/features/credentials/google/service";

export const createCalendarService = async ({
  provider,
  credential,
}: {
  provider: string;
  credential: CredentialsInfo;
}) => {
  switch (provider) {
    case "google":
      return new GoogleCalendarService({
        auth: await createGoogleAuth(credential),
      });
    default:
      throw new Error(`Unsupported provider: ${provider}`);
  }
};
