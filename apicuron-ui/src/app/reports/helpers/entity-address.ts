/**
 * Whether anyone can open an entity address, as the resource declares it ("open" is COAR open
 * access, "restricted" COAR restricted access). Absent from responses that do not compute it.
 */
export type EntityAccess = "open" | "restricted";

/** The address without its protocol and "www.", easier to read in a list or a page. */
export function readableAddress(address: string): string {
  return address.replace(/^[a-z][a-z0-9+.-]*:\/\/(www\.)?/i, "");
}

/** Whether the address can be opened in a browser, so it can be shown as a link. */
export function isWebAddress(address: string): boolean {
  return /^https?:\/\//i.test(address);
}

/** Whether the resource restricts access to the address, so it must never be shown as a link. */
export function isRestrictedAccess(access?: EntityAccess): boolean {
  return access === "restricted";
}
