export const zones = () => [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];
