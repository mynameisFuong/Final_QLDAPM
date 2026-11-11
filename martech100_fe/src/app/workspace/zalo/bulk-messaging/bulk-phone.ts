export function normalizePhone(input: string): string | null {
  const compact = input.trim().replace(/[\s().-]/g, "");
  let local = compact;
  if (/^\+84\d+$/.test(compact)) local = `0${compact.slice(3)}`;
  else if (/^84\d+$/.test(compact)) local = `0${compact.slice(2)}`;
  return /^0(?:3|5|7|8|9)\d{8}$/.test(local) ? `+84${local.slice(1)}` : null;
}

export function phoneCellText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    const digits = String(value);
    return /^[35789]\d{8}$/.test(digits) ? `0${digits}` : digits;
  }
  return value === null || value === undefined ? "" : String(value);
}
