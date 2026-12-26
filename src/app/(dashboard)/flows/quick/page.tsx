"use client";

import { useSearchParams } from "next/navigation";
import { QuickBuilder } from "@/components/flows/quick-builder";
import { QUICK_STARTS } from "@/lib/flows/quick";

/** Instagram automation made in a single form, with the phone beside it. */
export default function QuickFlowPage() {
  const params = useSearchParams();
  const start = QUICK_STARTS.find((id) => id === params.get("inicio")) ?? "instagram_comment";
  const preset = params.get("modelo") === "link" ? "link" : "follow";
  return <QuickBuilder key={`${start}-${preset}`} start={start} preset={preset} />;
}
