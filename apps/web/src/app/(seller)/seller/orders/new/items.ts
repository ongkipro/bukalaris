/** A pasted phone number without what people and chat apps put between the digits, invisible marks included; anything else stays and is refused by the service. */
export const cleanPhone = (raw: string) => raw.replace(/[\s().\u002d\u2010-\u2015\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, "");

/** The chosen items as they stand in the address and in the forms: `i<variant id>=<quantity>`. Anything else is not an item; a quantity of 0 takes it out. */
export const itemsOf = (params: Record<string, unknown>): { variantId: number; quantity: number }[] =>
  Object.entries(params).flatMap(([key, value]) => {
    const id = /^i(\d{1,15})$/.exec(key)?.[1];
    const quantity = typeof value === "string" && /^\d{1,2}$/.test(value) ? Number(value) : 0;
    return id && quantity > 0 ? [{ variantId: Number(id), quantity }] : [];
  });
