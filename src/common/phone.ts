/** 10 to 12 digits, with an optional leading + and spaces or hyphens. */
export function isPhoneNumber(value: string): boolean {
  const text = value.trim();
  const digits = text.replace(/\D/g, "").length;
  return /^\+?[\d -]+$/.test(text) && digits >= 10 && digits <= 12;
}
