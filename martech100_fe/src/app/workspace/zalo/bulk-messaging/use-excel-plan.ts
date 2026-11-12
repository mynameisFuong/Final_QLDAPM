"use client";

import { useCallback, useRef, useState } from "react";
import { readWorkbook } from "./excel-client";
import { planFromSheet, type SheetPlan } from "./excel-plan";

export type PlanState =
  | { status: "idle" }
  | { status: "reading"; file: File }
  | { status: "ready"; file: File; plan: SheetPlan }
  | { status: "error"; file: File; message: string };

export function useExcelPlan() {
  const [state, setState] = useState<PlanState>({ status: "idle" });
  const token = useRef(0);

  const choose = useCallback(async (file: File) => {
    const current = ++token.current;
    setState({ status: "reading", file });
    try {
      const plan = planFromSheet(await readWorkbook(file));
      if (token.current === current) setState({ status: "ready", file, plan });
    } catch {
      if (token.current === current)
        setState({ status: "error", file, message: "Không đọc được tệp Excel." });
    }
  }, []);

  const clear = useCallback(() => {
    token.current++;
    setState({ status: "idle" });
  }, []);

  return { state, choose, clear };
}
