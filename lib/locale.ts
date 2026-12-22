import { headers } from "next/headers";
import { isLocale, type Locale, matchLocale } from "./i18n";

/** The guest's language: ?lang= if given, otherwise what their browser asks for. */
export async function guestLocale(lang?: string): Promise<Locale> {
  return lang && isLocale(lang) ? lang : matchLocale((await headers()).get("accept-language"));
}
