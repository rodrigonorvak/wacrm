"use client";

/**
 * Validation panel — surfaces every error and warning from
 * `validateFlowForActivation`. Lives once at the bottom of the
 * editor shell so it's visible in both views (canvas + list).
 *
 * Node-scoped issues are clickable: tapping one calls
 * `requestFlash(node_key)` on the editor context. List view's
 * useEffect on `flashKey` expands + scrolls + flashes the row;
 * canvas view's useEffect pans the viewport + flashes the card.
 * Both views read the same flashKey so the panel doesn't need
 * per-view plumbing.
 *
 * Trigger-scoped issues are NOT clickable from canvas — trigger
 * config is a list-only panel (it's a flat form, not a graph
 * concept). User can switch to List to address them.
 */

import { useState } from "react";
import { ChevronUp, CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ValidationIssue } from "@/lib/flows/validate";
import { useFlowEditor } from "./flow-editor-state";
import { useNodeTitle } from "./node-text";

export function ValidationPanel() {
  const { issues, requestFlash } = useFlowEditor();
  const t = useTranslations("Flows.validation");
  const [open, setOpen] = useState(false);

  // Nothing wrong, nothing to say.
  if (issues.length === 0) return null;
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return (
    <section className="absolute bottom-4 left-1/2 z-20 w-max max-w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 rounded-2xl transition-[margin] duration-300 ease-in-out motion-reduce:transition-none lg:[.panel-open~&]:ml-[200px] bg-[var(--flow-card)] shadow-[0_6px_24px_rgb(15_23_42_/_16%)]">
      {open && (
        <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto px-2 pt-2">
          {issues.map((i, ix) => (
            <IssueLine key={ix} issue={i} onJump={requestFlash} t={t} />
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-center gap-2 px-4 py-2.5 text-[13px] font-medium"
      >
        <CircleAlert
          className={cn(
            "size-4",
            errors.length > 0 ? "text-[var(--flow-no)]" : "text-[var(--flow-warn)]",
          )}
        />
        {t("summary", { errorCount: errors.length, warningCount: warnings.length })}
        <ChevronUp className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
    </section>
  );
}

/**
 * Exported so the per-node card (list view) and the trigger panel
 * can render the same "icon + node key chip + message" formatting
 * for their own per-row issue lists without re-implementing the
 * tone / icon / accessibility logic.
 */
export function IssueLine({
  issue,
  onJump,
  t,
}: {
  issue: ValidationIssue;
  onJump?: (key: string) => void;
  t?: ReturnType<typeof useTranslations>;
}) {
  const tone =
    issue.severity === "error" ? "text-[var(--flow-no)]" : "text-[var(--flow-warn)]";
  const iconTone =
    issue.severity === "error" ? "text-[var(--flow-no)]" : "text-[var(--flow-warn)]";
  const body = (
    <>
      <CircleAlert className={cn("mt-0.5 size-3.5 shrink-0", iconTone)} />
      <span className="min-w-0 flex-1">
        {issue.node_key && (
          <IssueNode nodeKey={issue.node_key} />
        )}
        {issue.message}
      </span>
    </>
  );

  // Only node-scoped issues can jump; trigger-scoped issues have no
  // destination (the trigger panel is list-only and already at the
  // top of that view).
  if (issue.node_key && onJump) {
    return (
      <button
        type="button"
        onClick={() => onJump(issue.node_key!)}
        className={cn(
          "flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-[13px] transition-colors hover:bg-muted/60",
          tone,
        )}
        aria-label={t ? t("jumpToNode") : "Ir para a etapa"}
      >
        {body}
      </button>
    );
  }
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md px-2 py-1 text-[13px]",
        tone,
      )}
    >
      {body}
    </div>
  );
}

function IssueNode({ nodeKey }: { nodeKey: string }) {
  const { state } = useFlowEditor();
  const title = useNodeTitle();
  const node = state.nodes.find((n) => n.node_key === nodeKey);
  return node ? <strong className="mr-1 font-semibold">{title(node)}.</strong> : null;
}
