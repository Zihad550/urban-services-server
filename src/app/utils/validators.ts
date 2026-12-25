import AppError from "./AppError";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const assertSafeValue = (value: unknown): void => {
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeValue(item);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (
        FORBIDDEN_KEYS.has(key) ||
        key.startsWith("$") ||
        key.includes(".")
      ) {
        throw new AppError(400, "Invalid request payload");
      }
      assertSafeValue(nested);
    }
  }
};

export const requireString = (value: unknown, fieldName: string): string => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new AppError(400, `Invalid ${fieldName}`);
  }
  return value;
};

export const optionalString = (
  value: unknown,
  fieldName: string,
): string | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new AppError(400, `Invalid ${fieldName}`);
  }
  return value;
};

export const sanitizeBody = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError(400, "Invalid request body");
  }
  assertSafeValue(value);
  return { ...(value as Record<string, unknown>) };
};
