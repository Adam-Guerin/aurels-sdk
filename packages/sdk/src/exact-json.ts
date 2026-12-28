/** Refuse values that JSON would silently change before authorization. */
export function snapshotJson<T>(value: T, omitUndefinedProperties = false): T {
  const ancestors = new WeakSet<object>();
  function copy(input: unknown, depth: number): unknown {
    if (input === null || typeof input === "string" || typeof input === "boolean") return input;
    if (typeof input === "number" && Number.isFinite(input)) return input;
    if (!input || typeof input !== "object" || depth > 64 || ancestors.has(input)) {
      throw new Error("Action must be losslessly JSON-serializable");
    }
    ancestors.add(input);
    try {
      if (Array.isArray(input)) {
        if (Reflect.ownKeys(input).some((key) => key !== "length" && (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= input.length))) {
          throw new Error("Action contains a non-JSON array property");
        }
        return Array.from({ length: input.length }, (_, index) => {
          const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
          if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new Error("Action contains a sparse or accessor array");
          return copy(descriptor.value, depth + 1);
        });
      }
      const prototype = Object.getPrototypeOf(input);
      if (prototype !== Object.prototype && prototype !== null) throw new Error("Action contains a non-JSON object");
      const result: Record<string, unknown> = Object.create(null);
      for (const key of Reflect.ownKeys(input)) {
        if (typeof key !== "string") throw new Error("Action contains a non-JSON key");
        if (key === "__proto__") throw new Error("Action contains an unsupported JSON key");
        const descriptor = Object.getOwnPropertyDescriptor(input, key);
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) throw new Error("Action contains a non-JSON property");
        if (omitUndefinedProperties && descriptor.value === undefined) continue;
        result[key] = copy(descriptor.value, depth + 1);
      }
      return result;
    } finally { ancestors.delete(input); }
  }
  const serialized = JSON.stringify(copy(value, 0));
  if (new TextEncoder().encode(serialized).length > 1024 * 1024) throw new Error("Action exceeds the maximum JSON payload size");
  return JSON.parse(serialized) as T;
}

export function freezeJson<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freezeJson);
    Object.freeze(value);
  }
  return value;
}
