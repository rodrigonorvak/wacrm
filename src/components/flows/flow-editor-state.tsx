"use client";

/**
 * Single source of truth for the flow editor's state.
 *
 * Both views (list and canvas) read and mutate the same `BuilderState`
 * via `useFlowEditor()`. The provider mounts once inside
 * `FlowEditorShell`, so toggling views never resets unsaved edits.
 *
 * What lives here:
 *   - `BuilderState` shape (header fields, trigger config, nodes).
 *   - Dirty / saving / activating flags so the header save button
 *     and the beforeunload guard share the same source.
 *   - All mutations: name / description / trigger / fallback,
 *     addNode / updateNode / updateNodeConfig / updateNodePosition /
 *     removeNode, setEntryNodeId.
 *   - Side effects: save (PUT), setStatus (POST /activate),
 *     deleteFlow (DELETE then router.push).
 *   - Validation issues + the canActivate boolean.
 *
 * What does NOT live here:
 *   - List-view UI state (expanded card set, scroll refs,
 *     flash-on-jump) — those are list-only and stay in
 *     `flow-builder.tsx`.
 *   - Canvas-view UI state (selected node id, side-sheet open) —
 *     those are canvas-only and stay in `flow-canvas.tsx`.
 *
 * `removeNode` does NOT auto-clean inbound edges. The list-view's
 * NodeKeySelect dropdowns and the validator both surface dangling
 * `next_node_key` references; that visibility is enough for v1. PR 2b
 * (canvas delete via keyboard) will revisit if the canvas adds an
 * implicit-delete affordance that's easier to trip accidentally.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  validateFlowForActivation,
  type ValidationIssue,
} from "@/lib/flows/validate";
import { useTranslations } from "next-intl";
import { flowTriggers, triggerColumns, type FlowTrigger } from "@/lib/flows/triggers";
import { applyEdgeConnection, outgoingSlots, unlinkNodeReferences } from "@/lib/flows/edges";
import type { FlowNodeRow, FlowRow } from "@/lib/flows/types";
import { useContactOptions, type ContactOptions } from "./contact-options";
import { useLinkClicks } from "./link-clicks";
import { aiStepOf, newRandomizer, noteOf, randomizerOf } from "@/lib/flows/logic";
import { newBlock, newId, withFreshIds } from "@/lib/flows/message";
import { flowsHref, NODE_META, slugify, type BuilderNode, type NodeType } from "./shared";
import { confirmAction } from "@/components/ui/confirm-dialog";

// ============================================================
// State shape
// ============================================================

export interface BuilderState {
  name: string;
  description: string;
  triggers: FlowTrigger[];
  entry_node_id: string | null;
  status: FlowRow["status"];
  nodes: BuilderNode[];
}

export interface FlowEditorContextValue {
  /** Immutable post-load envelope: id, created_at, fallback_policy, etc. */
  flow: FlowRow;

  // Authored state
  state: BuilderState;
  /**
   * Dirty-tracking React setState. Flips `dirty` on every call. Used
   * by the list view's existing subcomponents (Header, TriggerPanel,
   * EntryPicker) which mutate multiple fields atomically — granular
   * setters below would force them to fan out the update.
   */
  setState: (
    updaterOrValue:
      | BuilderState
      | ((prev: BuilderState) => BuilderState),
  ) => void;
  dirty: boolean;
  /** The flow is live and the draft differs from what customers get. */
  needsPublish: boolean;
  saving: boolean;
  activating: boolean;
  issues: ValidationIssue[];
  canActivate: boolean;

  // Node mutations. addNode returns the generated key so the caller
  // (a NodeCard "Add" button or canvas "+" button) can scroll to /
  // focus / open the new node.
  addNode: (type: NodeType) => string;
  updateNode: (key: string, patch: Partial<BuilderNode>) => void;
  updateNodeConfig: (key: string, patch: Record<string, unknown>) => void;
  updateNodePosition: (key: string, x: number, y: number) => void;
  updateNodePositions: (
    positions: Record<string, { x: number; y: number }>,
  ) => void;
  removeNode: (key: string) => void;
  /** Copies a step beside the original, with its exits left unconnected. */
  duplicateNode: (key: string) => void;

  // Actions
  /** Resolves to false when nothing was saved. */
  save: () => Promise<boolean>;
  /** The last automatic save was refused and nothing changed since. */
  saveFailed: boolean;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Changes on undo/redo; fields with their own draft text reset on it. */
  historyKey: number;
  setStatus: (status: BuilderState["status"]) => Promise<void>;
  deleteFlow: () => Promise<void>;

  /**
   * Transient "look here" signal. Set when the validation panel's
   * issue is clicked — both views subscribe: list scrolls the row
   * into view and flashes its border, canvas pans the viewport to
   * the node and flashes its card. Auto-clears after 1600ms so the
   * flash is a one-shot.
   *
   * Lives in context (not local view state) so the panel can be
   * rendered ONCE in the shell and trigger flashes in whichever
   * view is currently mounted, without per-view plumbing.
   */
  flashKey: string | null;
  requestFlash: (key: string) => void;

  /** The triggers panel of the board, opened from the "Quando…" card. */
  triggerView: TriggerView;
  openTriggers: (view: TriggerView) => void;

  /** Tags and custom fields to choose from. */
  contactOptions: ContactOptions;
  /** Clicks on the buttons that open a site, by button. */
  linkClicks: Map<string, number>;
}

/** The id of the trigger being set up, the window to add one, or the list. */
export type TriggerView = (string & {}) | "pick" | "list" | null;

// ============================================================
// Helpers — node_key generation + per-type default configs
// ============================================================

export function uniqueNodeKey(base: string, existing: BuilderNode[]): string {
  if (!existing.some((n) => n.node_key === base)) return base;
  let i = 2;
  while (existing.some((n) => n.node_key === `${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}

export function defaultConfigFor(type: NodeType): Record<string, unknown> {
  switch (type) {
    case "start":
      return { next_node_key: "" };
    case "message":
      return { blocks: [newBlock("text")], quick_replies: [], next_node_key: "" };
    case "send_message":
      return { text: "", next_node_key: "" };
    case "send_buttons":
      return {
        text: "",
        buttons: [{ reply_id: "yes", title: "Sim", next_node_key: "" }],
      };
    case "send_list":
      return {
        text: "",
        button_label: "Ver opções",
        sections: [
          {
            title: "",
            rows: [
              { reply_id: "row_1", title: "Opção 1", next_node_key: "" },
            ],
          },
        ],
      };
    case "send_media":
      return {
        media_type: "image",
        media_url: "",
        caption: "",
        filename: "",
        next_node_key: "",
      };
    case "collect_input":
      return {
        prompt_text: "",
        var_key: "answer",
        next_node_key: "",
      };
    case "condition":
      return { match: "all", conditions: [], true_next: "", false_next: "" };
    case "actions":
      return { actions: [], next_node_key: "" };
    case "randomizer":
      return { ...newRandomizer() };
    case "start_flow":
      return { flow_id: "" };
    case "ai":
      return { ...aiStepOf({}) };
    case "note":
      return { ...noteOf({}) };
    case "set_tag":
      return { mode: "add", tag_id: "", next_node_key: "" };
    case "wait":
      return { amount: 1, unit: "hours", next_node_key: "" };
    case "handoff":
      return { note: "" };
    case "end":
      return {};
  }
}

export function applyNodePositions(
  nodes: BuilderNode[],
  positions: Record<string, { x: number; y: number }>,
): BuilderNode[] {
  return nodes.map((n) => {
    const next = positions[n.node_key];
    return next
      ? {
          ...n,
          position_x: Math.round(next.x),
          position_y: Math.round(next.y),
        }
      : n;
  });
}

// ============================================================
// Context
// ============================================================

const AUTOSAVE_MS = 1200;
const HISTORY_LIMIT = 50;
const HISTORY_GROUP_MS = 700;

const FlowEditorCtx = createContext<FlowEditorContextValue | null>(null);

export function useFlowEditor(): FlowEditorContextValue {
  const ctx = useContext(FlowEditorCtx);
  if (!ctx) {
    throw new Error(
      "useFlowEditor must be called inside <FlowEditorProvider>",
    );
  }
  return ctx;
}

// ============================================================
// Provider
// ============================================================

interface ProviderProps {
  initialFlow: FlowRow;
  initialNodes: FlowNodeRow[];
  children: ReactNode;
}

export function FlowEditorProvider({
  initialFlow,
  initialNodes,
  children,
}: ProviderProps) {
  const router = useRouter();
  const t = useTranslations("Flows.editorState");
  const contactOptions = useContactOptions(initialFlow.account_id);
  const linkClicks = useLinkClicks(initialFlow.id);

  const [state, setStateRaw] = useState<BuilderState>(() => ({
    name: initialFlow.name,
    description: initialFlow.description ?? "",
    triggers: flowTriggers(initialFlow),
    entry_node_id: initialFlow.entry_node_id,
    status: initialFlow.status,
    nodes: initialNodes.map((n) => ({
      node_key: n.node_key,
      node_type: n.node_type as NodeType,
      config: n.config as Record<string, unknown>,
      position_x: n.position_x,
      position_y: n.position_y,
    })),
  }));

  const [saving, setSaving] = useState(false);
  const [activating, setActivating] = useState(false);
  // dirty flips on user edits; status-only updates (after the activate
  // API succeeds) use setStateRaw so they don't falsely re-flag the
  // form as dirty.
  const [dirty, setDirty] = useState(false);
  const [draftAhead, setDraftAhead] = useState(
    initialFlow.has_unpublished_changes ?? false,
  );

  // The latest state, readable outside a render: saves and undo work on it.
  const stateRef = useRef(state);
  /** Changes without marking the flow as edited (status, first layout). */
  const applyState = useCallback((update: React.SetStateAction<BuilderState>) => {
    const next =
      typeof update === "function" ? update(stateRef.current) : update;
    stateRef.current = next;
    setStateRaw(next);
  }, []);

  // ---- Undo / redo ----
  const history = useRef<{ past: BuilderState[]; future: BuilderState[]; at: number }>({
    past: [],
    future: [],
    at: 0,
  });
  const [historySize, setHistorySize] = useState({ past: 0, future: 0 });
  const [historyKey, setHistoryKey] = useState(0);
  const syncHistory = useCallback(() => {
    setHistorySize({
      past: history.current.past.length,
      future: history.current.future.length,
    });
  }, []);

  // Counts edits, so a save knows whether something changed meanwhile.
  const revision = useRef(0);
  const markEdited = useCallback(() => {
    revision.current += 1;
    setDirty(true);
  }, []);

  const setState = useCallback<React.Dispatch<React.SetStateAction<BuilderState>>>(
    (update) => {
      const before = stateRef.current;
      applyState(update);
      if (stateRef.current === before) return;
      const h = history.current;
      const now = Date.now();
      // Quick successive edits (typing) undo as one step.
      if (now - h.at > HISTORY_GROUP_MS) {
        h.past = [...h.past.slice(1 - HISTORY_LIMIT), before];
      }
      h.at = now;
      h.future = [];
      syncHistory();
      markEdited();
    },
    [applyState, markEdited, syncHistory],
  );

  const travel = useCallback(
    (from: "past" | "future", to: "past" | "future") => {
      const h = history.current;
      const target = h[from].at(-1);
      if (!target) return;
      h[from] = h[from].slice(0, -1);
      h[to] = [...h[to], stateRef.current];
      h.at = 0;
      // Being live or paused is not an edit, so it is never undone.
      applyState((current) => ({ ...target, status: current.status }));
      setHistoryKey((k) => k + 1);
      syncHistory();
      markEdited();
    },
    [applyState, markEdited, syncHistory],
  );
  const undo = useCallback(() => travel("past", "future"), [travel]);
  const redo = useCallback(() => travel("future", "past"), [travel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const el = e.target as HTMLElement | null;
      // Text fields keep their own undo.
      if (el?.closest("input, textarea, [contenteditable=true]")) return;
      const key = e.key.toLowerCase();
      if (key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // Cross-view "look here" signal (see FlowEditorContextValue docs).
  // Tracked via a ref alongside state so a rapid second click on a
  // different issue cancels the previous timeout instead of letting
  // the first flash linger past the new one.
  const [triggerView, openTriggers] = useState<TriggerView>(null);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const flashTimeoutRef = useRef<number | null>(null);
  const requestFlash = useCallback((key: string) => {
    if (flashTimeoutRef.current !== null) {
      window.clearTimeout(flashTimeoutRef.current);
    }
    setFlashKey(key);
    flashTimeoutRef.current = window.setTimeout(() => {
      setFlashKey(null);
      flashTimeoutRef.current = null;
    }, 1600);
  }, []);
  useEffect(
    () => () => {
      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
      }
    },
    [],
  );

  // Browser-level reload / tab-close / external-link guard. SPA
  // navigation (sidebar links, back button) isn't covered — Next 16
  // routes through the App Router and beforeunload doesn't fire on
  // client-side route changes. That's a follow-up; this catches the
  // accidental refresh / closed-window class of data loss.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Modern browsers ignore the return value but require something
      // truthy to actually show the native prompt.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  // ---- Validation ----
  const issues = useMemo<ValidationIssue[]>(
    () =>
      validateFlowForActivation(
        {
          name: state.name,
          channel: initialFlow.channel,
          ...triggerColumns(state.triggers),
          entry_node_id: state.entry_node_id,
        },
        state.nodes,
      ),
    [state, initialFlow.channel],
  );
  const canActivate = useMemo(
    () => issues.every((i) => i.severity !== "error"),
    [issues],
  );

  // ---- Save (PUT) ----
  // One at a time and in order, so an older draft never lands last.
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const deleted = useRef(false);
  const [failedRevision, setFailedRevision] = useState<number | null>(null);
  const saveNow = useCallback(async (): Promise<boolean> => {
    if (deleted.current) return false;
    const sent = revision.current;
    const draft = stateRef.current;
    setSaving(true);
    try {
      const res = await fetch(`/api/flows/${initialFlow.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name,
          description: draft.description || null,
          triggers: draft.triggers,
          entry_node_id: draft.entry_node_id,
          nodes: draft.nodes,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Não foi possível salvar: ${res.status}`);
      }
      setDraftAhead(true);
      setFailedRevision(null);
      if (revision.current === sent) setDirty(false);
      return true;
    } catch (err) {
      setFailedRevision(sent);
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar");
      return false;
    } finally {
      setSaving(false);
    }
  }, [initialFlow.id]);
  const save = useCallback((): Promise<boolean> => {
    const result = saveQueue.current.then(saveNow);
    saveQueue.current = result;
    return result;
  }, [saveNow]);

  // Saves on its own shortly after the last edit. A draft the server
  // refused waits for the next edit or a click on "Tentar de novo".
  useEffect(() => {
    if (!dirty || saving || activating || !state.name.trim()) return;
    if (failedRevision === revision.current) return;
    const timer = window.setTimeout(() => void save(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [state, dirty, saving, activating, failedRevision, save]);

  // Leaving through the menu right after an edit must not lose it.
  const pending = useRef(false);
  useEffect(() => {
    pending.current = dirty;
  }, [dirty]);
  useEffect(
    () => () => {
      if (pending.current && stateRef.current.name.trim()) void save();
    },
    [save],
  );

  // ---- Activate / Pause / Archive ----
  const setStatus = useCallback(
    async (next: BuilderState["status"]) => {
      if (next === "active" && !canActivate) {
        toast.error(t("fixIssues"));
        return;
      }
      setActivating(true);
      try {
        // Always save first so the activation validator sees the
        // latest state — the user shouldn't have to remember "save
        // then activate".
        // A failed save must not publish the previous draft.
        if (next === "active" && !(await save())) return;
        const res = await fetch(`/api/flows/${initialFlow.id}/activate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        });
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.error ?? `Não foi possível mudar o status: ${res.status}`);
        }
        const wasActive = state.status === "active";
        const { flow: published } = (await res.json()) as { flow: FlowRow | null };
        // Activating dates the "next post" triggers.
        const since = new Map(
          (next === "active" ? published?.triggers ?? [] : [])
            .filter(({ config }) => config.posts === "next")
            .map(({ id, config }) => [id, { since: config.since, media: config.media }]),
        );
        applyState((s) => ({
          ...s,
          status: next,
          triggers: s.triggers.map((trigger) =>
            since.has(trigger.id) && trigger.config.posts === "next"
              ? { ...trigger, config: { ...trigger.config, ...since.get(trigger.id) } }
              : trigger),
        }));
        if (next === "active") setDraftAhead(false);
        toast.success(
          next === "active"
            ? t(wasActive ? "changesPublished" : "statusActivated")
            : next === "archived"
              ? t("statusArchived")
              : t("statusDraft")
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Não foi possível mudar o status";
        toast.error(msg);
      } finally {
        setActivating(false);
      }
    },
    [applyState, canActivate, save, initialFlow.id, state.status, t],
  );

  // ---- Delete ----
  const deleteFlow = useCallback(async () => {
    const yes = await confirmAction(
      `Excluir "${state.name}"? As execuções em andamento param na hora. Esta ação não pode ser desfeita.`,
    );
    if (!yes) return;
    try {
      const res = await fetch(`/api/flows/${initialFlow.id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`Não foi possível excluir: ${res.status}`);
      deleted.current = true;
      router.push(flowsHref(initialFlow.channel));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Não foi possível excluir";
      toast.error(msg);
    }
  }, [initialFlow.id, initialFlow.channel, router, state.name]);

  // ---- Node mutations ----
  const updateNode = useCallback(
    (key: string, patch: Partial<BuilderNode>) => {
      setState((s) => ({
        ...s,
        nodes: s.nodes.map((n) =>
          n.node_key === key ? { ...n, ...patch } : n,
        ),
      }));
    },
    [setState],
  );

  const updateNodeConfig = useCallback(
    (key: string, configPatch: Record<string, unknown>) => {
      setState((s) => ({
        ...s,
        nodes: s.nodes.map((n) =>
          n.node_key === key
            ? { ...n, config: { ...n.config, ...configPatch } }
            : n,
        ),
      }));
    },
    [setState],
  );

  const updateNodePosition = useCallback(
    (key: string, x: number, y: number) => {
      setState((s) => ({
        ...s,
        nodes: s.nodes.map((n) =>
          n.node_key === key
            ? { ...n, position_x: Math.round(x), position_y: Math.round(y) }
            : n,
        ),
      }));
    },
    [setState],
  );

  const updateNodePositions = useCallback(
    (positions: Record<string, { x: number; y: number }>) => {
      // Initial Dagre layout hydration should not dirty the editor:
      // opening a legacy all-zero flow must not enable Save or arm
      // beforeunload before the user actually edits anything.
      applyState((s) => ({
        ...s,
        nodes: applyNodePositions(s.nodes, positions),
      }));
    },
    [applyState],
  );

  const addNode = useCallback(
    (type: NodeType): string => {
      const meta = NODE_META[type];
      const base = slugify(meta.label, type);
      let createdKey = base;
      setState((s) => {
        const node_key = uniqueNodeKey(base, s.nodes);
        createdKey = node_key;
        const next: BuilderNode = {
          node_key,
          node_type: type,
          config: defaultConfigFor(type),
        };
        return {
          ...s,
          nodes: [...s.nodes, next],
          // If this is the first node and it's a start, pick it as
          // the entry automatically. Saves a click.
          entry_node_id:
            s.entry_node_id ??
            (type === "start" ? node_key : s.entry_node_id ?? null),
        };
      });
      return createdKey;
    },
    [setState],
  );

  const removeNode = useCallback(
    (key: string) => {
      // Auto-unlink inbound references so canvas / list deletes don't
      // leave dangling arrows behind that the validator would flag.
      // Cleared refs become "" (the "no target picked" sentinel the
      // builder forms already use).
      setState((s) => ({
        ...s,
        nodes: unlinkNodeReferences(
          s.nodes.filter((n) => n.node_key !== key),
          key,
        ),
        entry_node_id: s.entry_node_id === key ? null : s.entry_node_id,
      }));
    },
    [setState],
  );

  const duplicateNode = useCallback(
    (key: string) => {
      setState((s) => {
        const source = s.nodes.find((n) => n.node_key === key);
        if (!source || source.node_type === "start") return s;
        let copy: BuilderNode = {
          ...source,
          node_key: uniqueNodeKey(key.replace(/_\d+$/, ""), s.nodes),
          config: structuredClone(source.config),
          position_x: (source.position_x ?? 0) + 40,
          position_y: (source.position_y ?? 0) + 60,
        };
        for (const slot of outgoingSlots(copy)) {
          const patch = applyEdgeConnection(copy, slot.id, "");
          if (patch) copy = { ...copy, config: { ...copy.config, ...patch } };
        }
        if (copy.node_type === "randomizer") {
          const { paths } = randomizerOf(copy.config);
          copy = { ...copy, config: { ...copy.config, paths: paths.map((path) => ({ ...path, id: newId() })) } };
        }
        if (copy.node_type === "message") copy = { ...copy, config: withFreshIds(copy.config) };
        return { ...s, nodes: [...s.nodes, copy] };
      });
    },
    [setState],
  );

  const needsPublish = state.status === "active" && (dirty || draftAhead);

  const value = useMemo<FlowEditorContextValue>(
    () => ({
      flow: initialFlow,
      state,
      setState,
      dirty,
      needsPublish,
      saving,
      activating,
      issues,
      canActivate,
      addNode,
      updateNode,
      updateNodeConfig,
      updateNodePosition,
      updateNodePositions,
      removeNode,
      duplicateNode,
      save,
      saveFailed: dirty && !saving && failedRevision !== null,
      undo,
      redo,
      canUndo: historySize.past > 0,
      canRedo: historySize.future > 0,
      historyKey,
      setStatus,
      deleteFlow,
      flashKey,
      requestFlash,
      triggerView,
      openTriggers,
      contactOptions,
      linkClicks,
    }),
    [
      contactOptions,
      linkClicks,
      initialFlow,
      state,
      setState,
      dirty,
      needsPublish,
      saving,
      activating,
      issues,
      canActivate,
      addNode,
      updateNode,
      updateNodeConfig,
      updateNodePosition,
      updateNodePositions,
      removeNode,
      duplicateNode,
      save,
      failedRevision,
      undo,
      redo,
      historySize,
      historyKey,
      setStatus,
      deleteFlow,
      flashKey,
      requestFlash,
      triggerView,
    ],
  );

  return <FlowEditorCtx.Provider value={value}>{children}</FlowEditorCtx.Provider>;
}
