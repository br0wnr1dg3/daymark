const digits = (currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export const formatMoney = (minor: number, currency: string, locale = "en") =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(minor / 10 ** digits(currency));
export const toMinor = (amount: number, currency: string) => Math.round(amount * 10 ** digits(currency));
export const fromMinor = (minor: number, currency: string) => minor / 10 ** digits(currency);
