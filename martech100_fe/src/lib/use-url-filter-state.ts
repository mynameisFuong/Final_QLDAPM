"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

type Codec<T> = {
  read(params: URLSearchParams, key: string): T | undefined;
  write(params: URLSearchParams, key: string, value: T): void;
};

export const textFilterCodec: Codec<string> = {
  read: (params, key) => params.get(key) ?? undefined,
  write: (params, key, value) => { params.delete(key); if (value) params.set(key, value); },
};

export const nullableTextFilterCodec: Codec<string | null> = {
  read: (params, key) => params.get(key) || undefined,
  write: (params, key, value) => { params.delete(key); if (value) params.set(key, value); },
};

export function choiceFilterCodec<T extends string>(allowed: readonly T[]): Codec<T> {
  return {
    read: (params, key) => {
      const value = params.get(key);
      return value && allowed.includes(value as T) ? value as T : undefined;
    },
    write: (params, key, value) => { params.delete(key); if (value) params.set(key, value); },
  };
}

export const listFilterCodec: Codec<string[]> = {
  read: (params, key) => params.has(key) ? params.getAll(key).filter(Boolean) : undefined,
  write: (params, key, values) => { params.delete(key); for (const value of values) params.append(key, value); },
};

export const setFilterCodec: Codec<Set<string>> = {
  read: (params, key) => params.has(key) ? new Set(params.getAll(key).filter(Boolean)) : undefined,
  write: (params, key, values) => { params.delete(key); for (const value of values) params.append(key, value); },
};

export const positiveNumberFilterCodec: Codec<number> = {
  read: (params, key) => {
    const raw = params.get(key);
    if (!raw) return undefined;
    const value = Number(raw);
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  },
  write: (params, key, value) => { params.delete(key); if (value > 1) params.set(key, String(value)); },
};

export const booleanFilterCodec: Codec<boolean> = {
  read: (params, key) => params.has(key) ? params.get(key) === "1" : undefined,
  write: (params, key, value) => { params.delete(key); if (value) params.set(key, "1"); },
};

export function jsonFilterCodec<T>(): Codec<T> {
  return {
    read(params, key) {
      const raw = params.get(key);
      if (!raw) return undefined;
      try { return JSON.parse(raw) as T; } catch { return undefined; }
    },
    write(params, key, value) {
      params.delete(key);
      if (value !== null && value !== undefined) params.set(key, JSON.stringify(value));
    },
  };
}

export function flatFilterCodec<T extends { [K in keyof T]: string }>(defaults: T): Codec<T> {
  const fields = Object.keys(defaults) as (keyof T & string)[];
  return {
    read(params, prefix) {
      if (!fields.some((field) => params.has(`${prefix}.${field}`))) return undefined;
      const result = { ...defaults };
      for (const field of fields) result[field] = (params.get(`${prefix}.${field}`) ?? defaults[field]) as T[typeof field];
      return result;
    },
    write(params, prefix, value) {
      for (const field of fields) {
        const key = `${prefix}.${field}`;
        params.delete(key);
        if (value[field] !== defaults[field]) params.set(key, value[field]);
      }
    },
  };
}

/** Keeps a page's filter in its own query parameter while preserving every other parameter. */
export function useUrlFilterState<T>(
  key: string,
  initialValue: T,
  codec: Codec<T>,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initialValue);
  const defaultValue = useRef(initialValue);
  const skipFirstWrite = useRef(true);

  useEffect(() => {
    const restore = () => {
      const parsed = codec.read(new URLSearchParams(window.location.search), key);
      setValue(parsed === undefined ? defaultValue.current : parsed);
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [codec, key]);

  useEffect(() => {
    if (skipFirstWrite.current) { skipFirstWrite.current = false; return; }
    const current = new URLSearchParams(window.location.search);
    const next = new URLSearchParams(current);
    codec.write(next, key, value);
    if (next.toString() !== current.toString()) {
      window.history.replaceState(null, "", `${window.location.pathname}?${next}${window.location.hash}`);
    }
  }, [codec, key, value]);

  return [value, setValue];
}
