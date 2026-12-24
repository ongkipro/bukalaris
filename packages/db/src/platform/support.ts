/** C03: how a seller reaches the platform. Two deployment settings; a part that is not set is absent, and then no screen shows it. */
export type SupportContact = { whatsapp?: string; email?: string };

/** Throws on a malformed value (it names the variable, never the value): a production process refuses to start on it (`productionConfigProblems`). */
export function supportContact(env: NodeJS.ProcessEnv = process.env): SupportContact {
  const { SUPPORT_WHATSAPP: whatsapp, SUPPORT_EMAIL: email } = env;
  if (whatsapp && !/^62[0-9]{8,13}$/.test(whatsapp)) throw new Error("SUPPORT_WHATSAPP must be digits only and start with 62");
  if (email && !/^[^\s@?&,;:<>"]+@[^\s@?&,;:<>"]+\.[a-z]{2,63}$/i.test(email)) throw new Error("SUPPORT_EMAIL must be one e-mail address");
  return { ...(whatsapp && { whatsapp }), ...(email && { email }) };
}
