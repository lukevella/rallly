"use client";
import Cookies from "js-cookie";
import { useTranslation } from "react-i18next";
import {
  LOCALE_COOKIE_NAME,
  LOCALE_COOKIE_OPTIONS,
} from "@/lib/locale/constants";

export function useLocale() {
  const { i18n } = useTranslation();

  return {
    locale: i18n.language,
  };
}

// Set the locale cookie from the client so it lands synchronously, before the
// router refresh reads it. Writing it server-side in the same request as
// better-auth's updateUser would collide with its session cookie and drop it.
export function setLocaleCookie(locale: string) {
  Cookies.set(LOCALE_COOKIE_NAME, locale, LOCALE_COOKIE_OPTIONS);
}
