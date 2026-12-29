import "server-only";

import type { UpdateCheckResponse } from "./schema";

export function isInitialAdmin(email: string) {
  return (
    process.env.INITIAL_ADMIN_EMAIL &&
    email.toLowerCase() === process.env.INITIAL_ADMIN_EMAIL.toLowerCase()
  );
}

function normalizeVersion(version: string) {
  return version.replace(/^v/, "").split(/[-+]/)[0];
}

export function getMajorVersion(version: string) {
  const normalized = normalizeVersion(version);
  if (!/^\d+(\.\d+){0,2}$/.test(normalized)) return null;
  return Number(normalized.split(".")[0]);
}

// Compares release numbers only — prerelease/build suffixes are ignored, so
// "4.2.0-beta.1" is not outdated relative to "4.2.0". Callers that must not
// cross majors need to guard with getMajorVersion themselves.
export function isOutdated(current: string, latest: string) {
  const a = normalizeVersion(current)
    .split(".")
    .map((n) => Number(n) || 0);
  const b = normalizeVersion(latest)
    .split(".")
    .map((n) => Number(n) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ai = a[i] ?? 0;
    const bi = b[i] ?? 0;
    if (ai !== bi) return ai < bi;
  }
  return false;
}

/** What the update check's answer means for an instance on `version`. */
export function resolveUpdateStatus({
  version,
  response: { latest, url, publishedAt, security, advisories, newMajor },
}: {
  version: string;
  response: UpdateCheckResponse;
}) {
  const currentMajor = getMajorVersion(version);

  // The endpoint scopes `latest` to our own major. Guard anyway: a release
  // from another major must never surface as a pullable update, and this
  // code is frozen in fleet binaries.
  const withinMajor =
    latest &&
    url &&
    publishedAt &&
    currentMajor !== null &&
    getMajorVersion(latest) === currentMajor &&
    isOutdated(version, latest)
      ? {
          status: "update-available" as const,
          latest,
          url,
          publishedAt,
          // Only meaningful alongside a pullable update; never let the
          // flag alone raise an alarm
          security: security === true,
          advisories: security === true ? (advisories ?? []) : [],
        }
      : { status: "up-to-date" as const };

  const newMajorVersion = newMajor ? getMajorVersion(newMajor.version) : null;

  return {
    ...withinMajor,
    newMajor:
      newMajor &&
      currentMajor !== null &&
      newMajorVersion !== null &&
      newMajorVersion > currentMajor
        ? {
            major: newMajorVersion,
            migrationGuideUrl: newMajor.migrationGuideUrl,
            security: newMajor.security === true,
            advisories:
              newMajor.security === true ? (newMajor.advisories ?? []) : [],
          }
        : null,
  };
}

export type UpdateStatus = ReturnType<typeof resolveUpdateStatus>;
