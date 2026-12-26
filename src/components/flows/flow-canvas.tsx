'use client';

/**
 * Canvas / mind-map view of a flow. Editable, in parity with the
 * list view for everything except the trigger / header / fallback
 * panels (those are list-only — they don't fit visually inside a
 * node graph and the user can switch to List for them).
 *
 * What this view does:
 *   - Renders every flow_node as a draggable tile, pan + zoom +
 *     minimap. Drag positions persist via the editor context
 *     (writing on dragStop, not every frame).
 *   - Renders edges between nodes, labeled per slot (button title,
 *     "true" / "false", list row title) so a branching flow reads
 *     as a real decision tree.
 *   - Click a node → side-sheet opens with the same per-node form
 *     the list view uses, plus "Set as entry" / "Delete".
 *   - Drag from a source handle on one node to a target handle on
 *     another → wires that slot's `next_node_key`. Per-slot handles
 *     for multi-outgoing types (condition, send_buttons, send_list)
 *     so the user picks which branch they're wiring.
 *   - Backspace / Delete on a selected node → removes it AND clears
 *     every inbound `next_node_key` reference (no dangling arrows).
 *   - Delete on a selected edge → clears just that slot.
 *   - "+ Add node" floating button drops a new node at the visible
 *     viewport center.
 *   - Runs dagre auto-layout once on mount for flows whose
 *     `position_x` / `position_y` are all zero (pre-canvas flows
 *     and brand-new flows) — otherwise everything would pile at
 *     the origin.
 *
 * The toggle in `flow-editor-shell.tsx` swaps this in for
 * `<FlowBuilder>` on the same page. Both views share the same
 * `BuilderState` via `useFlowEditor()` — toggling never resets
 * unsaved edits, and a drag here updates the same nodes array the
 * list view reads.
 */

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyNodeChanges,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Node as RfNode,
  type Edge as RfEdge,
  type NodeChange,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Maximize, Minus, Plus, Trash2, WandSparkles, X } from 'lucide-react';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  applyEdgeConnection,
  deriveCanvasEdges,
} from '@/lib/flows/edges';
import { autoLayout, shouldAutoLayout } from '@/lib/flows/layout';
import {
  NODE_META,
  channelNodeTypes,
  groupNodeTypesByCategory,
  nodeColors,
  type BuilderNode,
  type NodeType,
} from './shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useFlowEditor } from './flow-editor-state';
import { FlowNodeCard, NODE_WIDTH, estimateNodeHeight, type NodeData } from './flow-node-card';
import { FIRST_STEP, FIRST_STEP_HEIGHT, FirstStepCard, type FirstStepData } from './first-step';
import { TriggerSidePanel } from './trigger-side-panel';
import { NodeConfigForm, useUserTags } from './forms/node-config-form';

// dagre needs a height before the browser has measured the card.
const NODE_HEIGHT = 170;
const LAYOUT = { direction: 'LR', rankSep: 90, nodeSep: 50 } as const;
// Below this everything fits on screen and a map only takes up room.
const MINIMAP_FROM = 9;
const PANEL_WIDTH = 360;

const NODE_TYPES = { flow: FlowNodeCard, first: FirstStepCard };

// ============================================================
// Root canvas
// ============================================================

/**
 * Outer wrapper provides the React-Flow context to the inner body,
 * so `useReactFlow()` works from anywhere in `FlowCanvasInner`
 * (notably, the pan-to-flash effect). The split is required because
 * useReactFlow() must be called inside a ReactFlowProvider.
 */
export function FlowCanvas() {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner />
    </ReactFlowProvider>
  );
}

function FlowCanvasInner() {
  const t = useTranslations('Flows.builder');
  const {
    state,
    setState,
    updateNodeConfig,
    updateNodePosition,
    updateNodePositions,
    removeNode,
    flashKey,
    addNode,
    triggerView,
    openTriggers,
    issues,
  } = useFlowEditor();
  const reactFlow = useReactFlow();
  const builderNodes = state.nodes;
  const entryNodeId = state.entry_node_id;

  // Side-panel state — which node's form is open. Canvas-only UI; the
  // list view's analogue is the per-card expanded set in
  // flow-builder.tsx.
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null);
  const selectedNode = useMemo(
    () =>
      selectedNodeKey
        ? (builderNodes.find((n) => n.node_key === selectedNodeKey) ?? null)
        : null,
    [selectedNodeKey, builderNodes]
  );

  const autoLayoutPositions = useMemo(() => {
    const canvasEdges = deriveCanvasEdges(builderNodes);

    return shouldAutoLayout(builderNodes)
      ? autoLayout(
          builderNodes.map((n) => ({
            id: n.node_key,
            width: NODE_WIDTH,
            height: estimateNodeHeight(n),
          })),
          canvasEdges.map((e) => ({ source: e.source, target: e.target })),
          LAYOUT
        )
      : null;
  }, [builderNodes]);

  // If dagre had to place an all-zero flow, persist the generated
  // positions into editor state once. Otherwise the next drag would
  // save only the dragged node and every other node would fall back
  // to (0,0), which feels like nodes teleporting around the canvas.
  const persistedAutoLayoutRef = useRef(false);
  useEffect(() => {
    if (!autoLayoutPositions || persistedAutoLayoutRef.current) return;
    persistedAutoLayoutRef.current = true;
    updateNodePositions(
      Object.fromEntries(
        [...autoLayoutPositions].map(([key, pos]) => [key, pos])
      )
    );
  }, [autoLayoutPositions, updateNodePositions]);

  const tags = useUserTags();

  const derivedRfNodes = useMemo(() => {
    const edges = deriveCanvasEdges(builderNodes);
    const nodes: RfNode<NodeData>[] = builderNodes.map((n) => {
      const fallback = autoLayoutPositions?.get(n.node_key);
      return {
        id: n.node_key,
        type: 'flow',
        deletable: !(n.node_type === 'start' && n.node_key === entryNodeId),
        position: {
          x: fallback?.x ?? n.position_x ?? 0,
          y: fallback?.y ?? n.position_y ?? 0,
        },
        data: {
          node: n,
          isEntry: n.node_key === entryNodeId,
          isFlashed: n.node_key === flashKey,
          connected: edges.filter((e) => e.source === n.node_key).map((e) => e.sourceHandle ?? ''),
          tagName: tags.find((tag) => tag.id === n.config.tag_id)?.name ?? null,
        },
      };
    });

    return nodes;
  }, [builderNodes, entryNodeId, flashKey, autoLayoutPositions, tags]);

  const [rfNodes, setRfNodes] = useState<RfNode<NodeData>[]>(derivedRfNodes);

  useEffect(() => {
    // Typing in the side panel rebuilds the nodes; keep what React Flow
    // knows about each one (selection, measured size).
    setRfNodes((current) => {
      const known = new Map(current.map((n) => [n.id, n]));
      return derivedRfNodes.map((n) => ({
        ...n,
        selected: known.get(n.id)?.selected,
        measured: known.get(n.id)?.measured,
      }));
    });
  }, [derivedRfNodes]);

  const rfEdges = useMemo(() => {
    const canvasEdges = deriveCanvasEdges(builderNodes);

    // sourceHandle is now wired up — the FlowNodeCard renders a Handle
    // per slot whose id matches the scheme in edges.ts, so React-Flow
    // can hang the arrow off the right place on each card.
    const rfEdges: RfEdge[] = canvasEdges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle,
      // Exits are named on the card, so the line stays clean.
      style: { stroke: 'var(--flow-line)', strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--flow-line)', width: 16, height: 16 },
    }));

    return rfEdges;
  }, [builderNodes]);

  // An unconnected "Quando…" offers its first step right on the board.
  const start = builderNodes.find((n) => n.node_type === 'start' && n.node_key === entryNodeId);
  const startLeadsTo = builderNodes.find((n) => n.node_key === start?.config.next_node_key);
  const startCard = rfNodes.find((n) => n.id === start?.node_key);
  const firstAt = startCard && { x: startCard.position.x + NODE_WIDTH + 110, y: startCard.position.y };
  const pickFirstStep = (type: NodeType) => {
    if (!start || !firstAt) return;
    const key = addNode(type);
    updateNodePosition(key, firstAt.x, firstAt.y);
    updateNodeConfig(start.node_key, { next_node_key: key });
    openTriggers(null);
    setSelectedNodeKey(key);
  };
  const offerFirst = Boolean(start && firstAt && !startLeadsTo && builderNodes.length === 1);
  const boardNodes: RfNode[] = offerFirst
    ? [...rfNodes, {
        id: FIRST_STEP, type: 'first', position: firstAt!, draggable: false, selectable: false, deletable: false,
        // Not in the state React Flow writes sizes to, so it comes with one.
        measured: { width: NODE_WIDTH, height: FIRST_STEP_HEIGHT },
        data: { onPick: pickFirstStep } satisfies FirstStepData,
      }]
    : rfNodes;
  const boardEdges: RfEdge[] = offerFirst
    ? [...rfEdges, {
        id: FIRST_STEP, source: start!.node_key, sourceHandle: 'next', target: FIRST_STEP, deletable: false, selectable: false,
        style: { stroke: 'var(--flow-line)', strokeWidth: 2 },
      }]
    : rfEdges;

  const openStep = (key: string) => {
    openTriggers(null);
    setSelectedNodeKey(key);
  };

  const handleNodesChange = useCallback(
    (changes: NodeChange<RfNode<NodeData>>[]) => {
      setRfNodes((nodes) => applyNodeChanges(changes, nodes));
    },
    []
  );

  // Drag-to-position: React-Flow tracks the visual drag internally and
  // fires this once on release. We write the final coordinate back to
  // the editor context (which flips `dirty`); save then ships the new
  // positions in the existing PUT /api/flows/[id] body (the route
  // already destructures position_x / position_y per migration 010).
  // Writing only on dragStop (not on every position-change tick during
  // the drag) keeps state updates cheap on long drags.
  const handleNodeDragStop = useCallback<OnNodeDrag<RfNode<NodeData>>>(
    (_event, node) => {
      updateNodePosition(node.id, node.position.x, node.position.y);
    },
    [updateNodePosition]
  );

  // Pan to the flashed node when the validator panel requests one.
  // Animate over 400ms; landing zoom is whatever the user already has
  // (don't force a zoom reset — that would be jarring mid-edit).
  useEffect(() => {
    if (!flashKey) return;
    const node = builderNodes.find((n) => n.node_key === flashKey);
    if (!node) return;
    const x = (node.position_x ?? 0) + NODE_WIDTH / 2;
    const y = (node.position_y ?? 0) + NODE_HEIGHT / 2;
    reactFlow.setCenter(x, y, {
      zoom: reactFlow.getZoom(),
      duration: 400,
    });
  }, [flashKey, builderNodes, reactFlow]);

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: RfNode<NodeData>) => {
      if (node.id === FIRST_STEP) return;
      const isStart = node.data.node.node_type === 'start' && node.data.isEntry;
      setSelectedNodeKey(isStart ? null : node.id);
      if (!isStart) openTriggers(null);
      // Its own buttons open a trigger or the window to add one.
      else if (!(_event.target as HTMLElement).closest('button')) openTriggers('list');
      // Slide the canvas when the panel would open on top of the card.
      const root = document.querySelector('.react-flow')?.getBoundingClientRect();
      if (!root) return;
      const left = reactFlow.flowToScreenPosition(node.position).x - root.left;
      const hidden = PANEL_WIDTH + 32 - left;
      if (hidden <= 0 || root.width < PANEL_WIDTH * 2) return;
      const view = reactFlow.getViewport();
      void reactFlow.setViewport({ ...view, x: view.x + hidden }, { duration: 250 });
    },
    [reactFlow, openTriggers]
  );

  // Drag-to-connect: React-Flow fires onConnect when the user drops a
  // handle drag onto a target handle. We look up the source node,
  // compute the right config patch via applyEdgeConnection (matches
  // the same slot scheme as deriveCanvasEdges), and dispatch via
  // updateNodeConfig. The resulting state change re-derives edges on
  // the next render — no need to maintain a separate edge list.
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target ||
        !connection.sourceHandle
      ) {
        return;
      }
      const sourceNode = builderNodes.find(
        (n) => n.node_key === connection.source
      );
      if (!sourceNode) return;
      // Self-loops are a footgun (a button whose target is its own
      // node = infinite reprompt). Reject silently — the user can
      // still wire one via the per-node dropdown if they really want.
      if (connection.source === connection.target) return;
      const patch = applyEdgeConnection(
        sourceNode,
        connection.sourceHandle,
        connection.target
      );
      if (patch) updateNodeConfig(connection.source, patch);
    },
    [builderNodes, updateNodeConfig]
  );

  // Keyboard delete (Backspace / Delete) + drag-to-trash. React-Flow
  // fires this with the set of deleted-node objects; we route each
  // through the editor context's removeNode (which now also unlinks
  // inbound references so no dangling arrows survive). Closing the
  // side panel on delete keeps the UI honest if the user deleted the
  // node currently being edited.
  const handleNodesDelete = useCallback(
    (deleted: RfNode<NodeData>[]) => {
      for (const n of deleted) {
        removeNode(n.id);
        if (selectedNodeKey === n.id) setSelectedNodeKey(null);
      }
    },
    [removeNode, selectedNodeKey]
  );

  // Edge delete: clear the source node's slot rather than removing
  // anything. Edges are derived from configs, so the only way to
  // "delete" one is to null out its underlying next_node_key.
  const handleEdgesDelete = useCallback(
    (deleted: RfEdge[]) => {
      for (const e of deleted) {
        if (!e.sourceHandle) continue;
        const sourceNode = builderNodes.find((n) => n.node_key === e.source);
        if (!sourceNode) continue;
        const patch = applyEdgeConnection(sourceNode, e.sourceHandle, '');
        if (patch) updateNodeConfig(e.source, patch);
      }
    },
    [builderNodes, updateNodeConfig]
  );

  // Wrapped mutators that target the currently-selected node — pass to
  // the form so each keystroke goes through the editor context (which
  // flips `dirty` and feeds the validator).
  const onSelectedUpdateConfig = useCallback(
    (patch: Record<string, unknown>) => {
      if (selectedNodeKey) updateNodeConfig(selectedNodeKey, patch);
    },
    [selectedNodeKey, updateNodeConfig]
  );

  const handleDeleteSelected = useCallback(() => {
    if (!selectedNodeKey) return;
    removeNode(selectedNodeKey);
    setSelectedNodeKey(null);
  }, [selectedNodeKey, removeNode]);

  const handleSetEntry = useCallback(() => {
    if (!selectedNodeKey) return;
    setState((s) => ({ ...s, entry_node_id: selectedNodeKey }));
  }, [selectedNodeKey, setState]);

  const handleArrange = useCallback(() => {
    const positions = autoLayout(
      builderNodes.map((n) => ({
        id: n.node_key,
        width: NODE_WIDTH,
        height: reactFlow.getNode(n.node_key)?.measured?.height ?? estimateNodeHeight(n),
      })),
      deriveCanvasEdges(builderNodes).map((e) => ({ source: e.source, target: e.target })),
      LAYOUT
    );
    setState((s) => ({
      ...s,
      nodes: s.nodes.map((n) => {
        const at = positions.get(n.node_key);
        return at ? { ...n, position_x: Math.round(at.x), position_y: Math.round(at.y) } : n;
      }),
    }));
    requestAnimationFrame(() => void reactFlow.fitView({ padding: 0.2, maxZoom: 1, duration: 300 }));
  }, [builderNodes, reactFlow, setState]);

  const panelOpen = triggerView !== null || selectedNode !== null;

  if (rfNodes.length === 0) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-3 text-sm">
        <p>{t('noNodesYet')}</p>
        <CanvasAddNodeButton t={t} />
      </div>
    );
  }

  return (
    <>
      <div className="h-full w-full overflow-hidden">
        <ReactFlow
          nodes={boardNodes as RfNode<NodeData>[]}
          edges={boardEdges}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
          onNodesChange={handleNodesChange}
          onNodeDragStop={handleNodeDragStop}
          onNodeClick={handleNodeClick}
          onPaneClick={() => {
            setSelectedNodeKey(null);
            openTriggers(null);
          }}
          onConnect={handleConnect}
          onNodesDelete={handleNodesDelete}
          onEdgesDelete={handleEdgesDelete}
          // Default is "Backspace" only — accept both so Mac users
          // hitting Delete (Fn+Backspace) get the same behavior.
          deleteKeyCode={['Backspace', 'Delete']}
          nodesConnectable={true}
          edgesFocusable={true}
          elementsSelectable={true}
          // Lower default min/max zoom than the lib's defaults; the
          // tiles already truncate their summary at a reasonable
          // size, so we don't need to zoom past 1.5x.
          minZoom={0.2}
          maxZoom={1.5}
        >
          {!panelOpen && (
            <Panel position="top-center" className="!m-0">
              <p className="text-muted-foreground rounded-b-md bg-[var(--flow-tabs)]/60 px-4 py-1.5 text-[13px]">Toque no passo para editar</p>
            </Panel>
          )}
          {builderNodes.length >= MINIMAP_FROM && (
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => nodeColors((n.data as NodeData).node.node_type).solid}
              nodeStrokeWidth={0}
              nodeBorderRadius={12}
              maskColor="color-mix(in oklch, var(--background) 70%, transparent)"
              className="!bg-[var(--flow-card)] !rounded-2xl"
            />
          )}
          <Panel position="top-right" className="!m-4">
            <CanvasAddNodeButton t={t} />
          </Panel>
          <Panel position="top-right" className="!m-4 !mt-24 flex flex-col gap-2">
            <ToolButton label={t('arrange')} onClick={handleArrange}>
              <WandSparkles />
            </ToolButton>
            <ToolButton label={t('zoomIn')} onClick={() => void reactFlow.zoomIn({ duration: 200 })}>
              <Plus />
            </ToolButton>
            <ToolButton label={t('zoomOut')} onClick={() => void reactFlow.zoomOut({ duration: 200 })}>
              <Minus />
            </ToolButton>
            <ToolButton
              label={t('fitView')}
              onClick={() => void reactFlow.fitView({ padding: 0.2, maxZoom: 1, duration: 300 })}
            >
              <Maximize />
            </ToolButton>
          </Panel>
        </ReactFlow>
      </div>

      <TriggerSidePanel issues={issues.filter((i) => i.scope === 'trigger')} next={startLeadsTo} onOpenStep={openStep} />
      <NodePanel
        key={selectedNodeKey}
        node={selectedNode}
        isEntry={selectedNode?.node_key === entryNodeId}
        allNodes={builderNodes}
        onClose={() => setSelectedNodeKey(null)}
        onUpdateConfig={onSelectedUpdateConfig}
        onDelete={handleDeleteSelected}
        onSetEntry={handleSetEntry}
        t={t}
      />
    </>
  );
}

function ToolButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="text-foreground flex size-10 bg-[var(--flow-card)] hover:brightness-95 items-center justify-center self-end rounded-md border-input border transition-colors [&_svg]:size-[18px]"
    >
      {children}
    </button>
  );
}

// ============================================================
// Side panel — docked over the canvas without dimming it, so the card
// being edited stays in view. Mounts the shared NodeConfigForm, so edits
// here behave identically to the list view's per-card editor.
// ============================================================

function NodePanel({
  node,
  isEntry,
  allNodes,
  onClose,
  onUpdateConfig,
  onDelete,
  onSetEntry,
  t,
}: {
  node: BuilderNode | null;
  isEntry: boolean;
  allNodes: BuilderNode[];
  onClose: () => void;
  onUpdateConfig: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
  onSetEntry: () => void;
  t: ReturnType<typeof useTranslations>;
}) {
  if (!node) return null;
  return (
    <aside
      aria-label={t(`nodes.${node.node_type}.label`)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) onClose();
      }}
      className="absolute inset-y-0 bg-[var(--flow-card)] left-0 z-10 flex w-full max-w-[360px] flex-col shadow-[8px_0_28px_rgb(15_23_42_/_10%)]"
    >
      <header className="flex items-start gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">
            {t(`nodes.${node.node_type}.label`)}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-[13px]">
            {t(`nodes.${node.node_type}.blurb`)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('closePanel')}
          className="text-muted-foreground hover:bg-muted -mt-1 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full"
        >
          <X className="size-[18px]" />
        </button>
      </header>

      <div className="@container flex flex-1 flex-col gap-4 overflow-y-auto px-5 pt-1 pb-4 [&_[data-slot=select-trigger]]:w-full">
        <NodeConfigForm
          node={node}
          allNodes={allNodes}
          showAdvanced={false}
          onUpdateConfig={onUpdateConfig}
        />
      </div>

      <footer className="flex items-center justify-between px-3 py-3">
        {!isEntry ? (
          <Button variant="ghost" size="sm" onClick={onSetEntry}>
            {t('setAsEntry')}
          </Button>
        ) : (
          <span />
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="text-[var(--flow-no)] hover:bg-destructive/10 hover:text-[var(--flow-no)]"
        >
          <Trash2 className="size-4" />
          {t('deleteNode')}
        </Button>
      </footer>
    </aside>
  );
}

// ============================================================
// Floating add-node button — bottom-right of the canvas. Mirrors
// the list view's AddNodeButton (same dropdown menu, same NodeType
// list, same icons via NODE_META) but drops the new node into the
// center of the visible viewport rather than appending to a list.
// ============================================================

const ADD_NODE_TYPES: NodeType[] = [
  'start',
  'send_buttons',
  'send_list',
  'send_message',
  'send_media',
  'collect_input',
  'condition',
  'set_tag',
  'wait',
  'handoff',
  'end',
];

function CanvasAddNodeButton({ t }: { t: ReturnType<typeof useTranslations> }) {
  const reactFlow = useReactFlow();
  const { addNode, updateNodePosition, flow } = useFlowEditor();

  const handleAdd = (type: NodeType) => {
    const key = addNode(type);
    // Place the new node at the visible canvas center. The Panel's
    // own DOM lives inside ReactFlow so we can climb up to find the
    // .react-flow root and read its bounding rect. If we can't find
    // it (test envs, etc.), addNode's default (0, 0) is the fallback
    // and the user can drag the node into view.
    const root = document.querySelector('.react-flow') as HTMLElement | null;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const center = reactFlow.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    // NODE_WIDTH / NODE_HEIGHT are the dagre layout defaults; offset
    // so the card sits visually centered rather than top-left at the
    // viewport center.
    updateNodePosition(
      key,
      center.x - NODE_WIDTH / 2,
      center.y - NODE_HEIGHT / 2
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="bg-primary text-primary-foreground hover:bg-primary-hover flex size-14 items-center justify-center rounded-full shadow-[0_8px_20px_rgb(225_0_115_/_30%)] transition-colors"
        aria-label={t('addNode')}
      >
        <Plus className="size-6" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[260px] p-1.5"
      >
        {groupNodeTypesByCategory(channelNodeTypes(ADD_NODE_TYPES, flow.channel)).map((group, i) => (
          // DropdownMenuGroup (base-ui Menu.Group) is REQUIRED: the
          // DropdownMenuLabel below is base-ui's Menu.GroupLabel, which
          // throws at render without a Menu.Group ancestor. A plain <div>
          // here crashed the page when this menu opened (issue #336).
          <Fragment key={group.id}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-muted-foreground px-2 py-1.5 text-xs font-medium">
                {t(`categories.${group.id}`)}
              </DropdownMenuLabel>
              {group.types.map((t_type) => {
                const Icon = NODE_META[t_type].icon;
                return (
                  <DropdownMenuItem
                    key={t_type}
                    onClick={() => handleAdd(t_type)}
                    className="gap-3 py-2.5 text-sm"
                  >
                    <Icon className="size-[18px]" style={{ color: nodeColors(t_type).solid }} />
                    {t(`nodes.${t_type}.label`)}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
