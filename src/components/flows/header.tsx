"use client";

/**
 * The editor's single top bar. Only what is used all the time stays in
 * view; everything else lives in the "more" menu.
 */

import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Check,
  ChevronRight,
  EllipsisVertical,
  GitFork,
  History,
  List,
  Loader2,
  PauseCircle,
  Redo2,
  TextCursorInput,
  Trash2,
  Undo2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import type { View } from "./flow-editor-shell";
import { useFlowEditor, type BuilderState } from "./flow-editor-state";
import { flowsHref } from "./shared";

const STATUS_DOT: Record<BuilderState["status"], string> = {
  draft: "#d97706",
  active: "#0b9b76",
  archived: "#94a3b8",
};

export function EditorHeader({
  view,
  onViewChange,
}: {
  view: View;
  /** Absent on the phone, where only the list fits. */
  onViewChange?: (view: View) => void;
}) {
  const router = useRouter();
  const t = useTranslations("Flows.header");
  const {
    flow,
    state,
    setState,
    needsPublish,
    activating,
    setStatus,
    deleteFlow,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useFlowEditor();
  const [describing, setDescribing] = useState(false);
  const live = state.status === "active";
  const upToDate = live && !needsPublish;
  const openRuns = () => router.push(`/flows/${flow.id}/runs`);

  return (
    <header className="z-20 flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-3 max-lg:rounded-t-3xl lg:px-5">
      <Link
        href={flowsHref(flow.channel)}
        className="shrink-0 text-sm text-muted-foreground transition-colors hover:text-foreground max-lg:hidden"
      >
        {t("flows")}
      </Link>
      <ChevronRight className="size-4 shrink-0 text-primary max-lg:hidden" aria-hidden />
      <input
        value={state.name}
        onChange={(e) => setState((s) => ({ ...s, name: e.target.value }))}
        placeholder={t("namePlaceholder")}
        spellCheck={false}
        aria-label={t("nameLabel")}
        className="field-sizing-content min-w-16 max-w-80 shrink truncate rounded-lg bg-transparent px-1.5 py-1 text-sm font-semibold text-foreground outline-none transition-colors hover:bg-muted focus:bg-muted max-sm:max-w-36"
      />
      <span className="ml-1 inline-flex shrink-0 items-center gap-1.5 text-[13px] text-muted-foreground">
        <i
          aria-hidden
          className="size-2 rounded-full"
          style={{ backgroundColor: STATUS_DOT[state.status] }}
        />
        <span className="max-sm:sr-only">
          {t(live ? "statusActive" : state.status === "draft" ? "statusDraft" : "statusArchived")}
        </span>
      </span>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <SaveState />
        <IconButton label={t("undo")} onClick={undo} disabled={!canUndo} className="max-sm:hidden">
          <Undo2 />
        </IconButton>
        <IconButton label={t("redo")} onClick={redo} disabled={!canRedo} className="max-sm:hidden">
          <Redo2 />
        </IconButton>
        <Button variant="outline" size="sm" onClick={openRuns} className="ml-1 max-md:hidden">
          {t("runs")}
        </Button>
        <Button
          size="sm"
          onClick={() => void setStatus("active")}
          disabled={activating || upToDate}
          title={live && needsPublish ? t("unpublishedHint") : undefined}
          className="ml-1 min-w-24"
        >
          {activating && <Loader2 className="size-4 animate-spin" />}
          {t(upToDate ? "published" : "publish")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("more")}
            className="flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted"
          >
            <EllipsisVertical className="size-[18px]" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {onViewChange && (
              <DropdownMenuItem
                onClick={() => onViewChange(view === "canvas" ? "list" : "canvas")}
                className="gap-2.5 py-2"
              >
                {view === "canvas" ? <List className="size-4" /> : <GitFork className="size-4" />}
                {t(view === "canvas" ? "viewList" : "viewCanvas")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={openRuns} className="gap-2.5 py-2 md:hidden">
              <History className="size-4" />
              {t("runs")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDescribing(true)} className="gap-2.5 py-2">
              <TextCursorInput className="size-4" />
              {t("descriptionLabel")}
            </DropdownMenuItem>
            {live && (
              <DropdownMenuItem
                onClick={() => void setStatus("draft")}
                disabled={activating}
                className="gap-2.5 py-2"
              >
                <PauseCircle className="size-4" />
                {t("pause")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => void deleteFlow()}
              className="gap-2.5 py-2 text-[var(--flow-no)] focus:text-[var(--flow-no)]"
            >
              <Trash2 className="size-4" />
              {t("delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ThemeToggle className="size-9 border-0 bg-transparent shadow-none hover:bg-muted max-lg:hidden" />
      </div>

      <Dialog open={describing} onOpenChange={setDescribing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("descriptionLabel")}</DialogTitle>
            <DialogDescription>{t("descriptionHint")}</DialogDescription>
          </DialogHeader>
          <Textarea
            value={state.description}
            onChange={(e) => setState((s) => ({ ...s, description: e.target.value }))}
            aria-label={t("descriptionLabel")}
            rows={4}
          />
        </DialogContent>
      </Dialog>
    </header>
  );
}

function SaveState() {
  const t = useTranslations("Flows.header");
  const { dirty, saveFailed, save, state } = useFlowEditor();
  if (saveFailed) {
    return (
      <button
        type="button"
        onClick={() => void save()}
        className="px-2 text-[13px] font-medium text-[var(--flow-no)] hover:underline"
      >
        {t("retrySave")}
      </button>
    );
  }
  return (
    <span
      aria-live="polite"
      className="flex items-center gap-1.5 px-2 text-[13px] text-muted-foreground max-sm:hidden"
    >
      {!dirty && <Check className="size-4" aria-hidden />}
      {t(!dirty ? "allSaved" : state.name.trim() ? "saving" : "nameRequired")}
    </span>
  );
}

function IconButton({
  label,
  className,
  children,
  ...props
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "flex size-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-[18px]",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
