import type { EmailAddress } from "../env";

/** Parse "Ada Lovelace <ada@example.com>" or "ada@example.com". */
export function parseAddress(input: string): string | EmailAddress {
  const m = input.trim().match(/^(.*?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>$/);
  if (!m) return input.trim();
  const name = m[1]!.trim().replace(/^"(.*)"$/, "$1");
  return name ? { name, email: m[2]! } : m[2]!;
}

export const addressEmail = (input: string): string => {
  const a = parseAddress(input);
  return typeof a === "string" ? a : a.email;
};

export const domainOf = (input: string): string => addressEmail(input).split("@")[1]?.toLowerCase() ?? "";
