const oauthApp = (name: "GOOGLE" | "MICROSOFT") => {
  const id = process.env[`${name}_CLIENT_ID`];
  const secret = process.env[`${name}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
};

export const env = {
  get appUrl() { return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, ""); },
  get databasePath() { return process.env.DATABASE_PATH ?? "./data/daymark.db"; },
  get allowSignup() { return process.env.ALLOW_SIGNUP === "true"; },
  get allowPrivateUrls() { return process.env.ALLOW_PRIVATE_URLS === "true"; },
  get smtpUrl() { return process.env.SMTP_URL || null; },
  get mailFrom() { return process.env.MAIL_FROM ?? "Daymark <daymark@localhost>"; },
  get google() { return oauthApp("GOOGLE"); },
  get microsoft() { return oauthApp("MICROSOFT"); },
  get secretKey() { return process.env.SECRET_KEY || null; },
  get videoBaseUrl() { return (process.env.VIDEO_BASE_URL ?? "https://meet.jit.si").replace(/\/+$/, ""); },
};
