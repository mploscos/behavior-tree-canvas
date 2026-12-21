import { Application, Bounds, Container, Graphics, Rectangle, Text, UPDATE_PRIORITY } from "pixi.js";
import { canConnect, canLinkChild, canReparentChild, firstFreeChildSlot, normalizeBehaviorTree, suggestNodeTypesForChild,
    suggestNodeTypesForPort, usesExplicitChildSlots, validateBehaviorTree } from "./core.js";
import { drawExecutionPort, drawNodeBackground, drawPort } from "./drawing.js";
import { clamp, nodeVisualHeight, pointerClient } from "./geometry.js";
import { layoutBehaviorTree, positionsAreCoincident, reorderBranchPositions } from "./layout.js";
import { createNodeView } from "./node-view.js";
import { createPortReference, portReferenceFitPadding } from "./port-reference.js";
import { areSameDataType, createBehaviorTreeTheme, normalizeCategory, normalizeStatus, portColor, toColor } from "./theme.js";

/**
 * @import {
 *   BehaviorTreeModel,
 *   BehaviorTreeNode,
 *   BehaviorTreeNodeType,
 *   BehaviorTreePoint,
 *   BehaviorTreeEdge,
 *   NormalizedBehaviorTreePort,
 *   BehaviorTreeNodeTypeSuggestion,
 *   BehaviorTreeChildNodeTypeSuggestion,
 *   NormalizedBehaviorTree
 * } from './core.js'
 */

/**
 * @typedef {{center:BehaviorTreePoint,scale:number}} BehaviorTreeViewport
 * @typedef {{
 *   target:HTMLElement,
 *   tree?:BehaviorTreeModel,
 *   nodeTypes?:Record<string, BehaviorTreeNodeType>,
 *   width?:number,
 *   height?:number,
 *   background?:number|string,
 *   backgroundAlpha?:number,
 *   resizeTo?:HTMLElement|Window|false,
 *   readonly?:boolean,
 *   reorderChildren?:boolean,
 *   showGrid?:boolean,
 *   showDataFlow?:boolean,
 *   compact?:boolean,
 *   nodeWidth?:number,
 *   nodeHeight?:number,
 *   horizontalGap?:number,
 *   verticalGap?:number,
 *   minZoom?:number,
 *   maxZoom?:number,
 *   historyLimit?:number,
 *   initialViewport?:BehaviorTreeViewport|null,
 *   initialPositions?:Map<string,BehaviorTreePoint>|null,
 *   presentTree?:((tree:BehaviorTreeModel)=>{hiddenNodes?:Set<string>,hiddenPorts?:Set<string>,portLabels?:Map<string,string>,nodeReferences?:Map<string,import("./core.js").BehaviorTreeReference>,nodeProperties?:Map<string,import("./core.js").BehaviorTreeNodeProperty[]>})|null,
 *   theme?:Record<string, any>
 * }} BehaviorTreeCanvasOptions
 * @typedef {{kind:'data', id:string, edge:BehaviorTreeEdge}} BehaviorTreeSelectedDataEdge
 * @typedef {{
 *   selectionchange:{nodeId:string,node:BehaviorTreeNode|null,nodeIds?:string[],nodes?:BehaviorTreeNode[],edgeId?:string,edge?:BehaviorTreeEdge|null},
 *   nodeclick:{nodeId:string,node:BehaviorTreeNode},
 *   nodeactivate:{nodeId:string,node:BehaviorTreeNode,reference?:import("./core.js").BehaviorTreeReference},
 *   edgeclick:{edgeId:string,edge:BehaviorTreeEdge},
 *   nodedrag:{nodeId:string,position:BehaviorTreePoint},
 *   nodesdrag:{nodeIds:string[],positions:Record<string, BehaviorTreePoint>},
 *   connectionstart:{port:NormalizedBehaviorTreePort,suggestions:BehaviorTreeNodeTypeSuggestion[]},
 *   connectionpreview:{port:NormalizedBehaviorTreePort,target:NormalizedBehaviorTreePort|null,ok:boolean,reason?:string},
 *   connectionrequest:{port:NormalizedBehaviorTreePort,world:BehaviorTreePoint,portWorld:BehaviorTreePoint,screen:BehaviorTreePoint,suggestions:BehaviorTreeNodeTypeSuggestion[]},
 *   portlabelclick:{port:NormalizedBehaviorTreePort,screen:BehaviorTreePoint,modified:boolean},
 *   portconnect:{edge:BehaviorTreeEdge,from:NormalizedBehaviorTreePort,to:NormalizedBehaviorTreePort,tree:BehaviorTreeModel},
 *   childconnectionstart:{nodeId:string,node:BehaviorTreeNode,portKind:'parent'|'child',suggestions:BehaviorTreeChildNodeTypeSuggestion[]},
 *   childconnectionrequest:{nodeId:string,node:BehaviorTreeNode,portKind:'parent'|'child',parentId?:string,childId?:string,world:BehaviorTreePoint,portWorld:BehaviorTreePoint,screen:BehaviorTreePoint,suggestions:BehaviorTreeChildNodeTypeSuggestion[]},
 *   childconnect:{edge:BehaviorTreeEdge,parentId:string,childId:string,tree:BehaviorTreeModel,reparent:boolean,previousParentId?:string},
 *   childconnectioncancel:{nodeId:string,node:BehaviorTreeNode|null,portKind:'parent'|'child'},
 *   nodechange:{nodeId:string,node:BehaviorTreeNode,previousNode:BehaviorTreeNode,tree:BehaviorTreeModel},
 *   edgedelete:{edgeId:string,edge:BehaviorTreeEdge,tree:BehaviorTreeModel},
 *   nodedelete:{nodeId:string,node:BehaviorTreeNode|null,tree:BehaviorTreeModel},
 *   treechange:{tree:BehaviorTreeModel,reason:string},
 *   historychange:{canUndo:boolean,canRedo:boolean},
 *   connectioncancel:{port:NormalizedBehaviorTreePort},
 *   viewportchange:{x:number,y:number,scale:number},
 *   diagnostics:{diagnostics:import('./core.js').BehaviorTreeDiagnostic[]}
 * }} BehaviorTreeCanvasEvents
 * @typedef {{tree:BehaviorTreeModel, positions:Map<string, BehaviorTreePoint>}} HistorySnapshot
 * @typedef {{kind:"child-reorder", pointerId?:number, parentId:string, nodeId:string, startClientX:number, startClientY:number, started:boolean, slot:number}} ChildReorderDrag
 */

export class BehaviorTreeCanvas {
    /**
     * @param {BehaviorTreeCanvasOptions} options
     */
    constructor(options) {
        if (!options || typeof options !== "object") throw new TypeError("BehaviorTreeCanvas requires an options object");
        if (!options.target || typeof options.target !== "object") throw new TypeError("BehaviorTreeCanvas requires a target HTMLElement");
        if (Object.prototype.hasOwnProperty.call(options, "tree")) assertTreeModel(options.tree, "tree");
        if (Object.prototype.hasOwnProperty.call(options, "nodeTypes")) assertPlainObject(options.nodeTypes, "nodeTypes");
        if (Object.prototype.hasOwnProperty.call(options, "theme") && options.theme !== undefined) assertPlainObject(options.theme, "theme");
        if (Object.prototype.hasOwnProperty.call(options, "readonly")) assertBoolean(options.readonly, "readonly");
        if (Object.prototype.hasOwnProperty.call(options, "reorderChildren")) assertBoolean(options.reorderChildren, "reorderChildren");
        if (Object.prototype.hasOwnProperty.call(options, "showGrid")) assertBoolean(options.showGrid, "showGrid");
        if (Object.hasOwn(options, "showDataFlow")) assertBoolean(options.showDataFlow, "showDataFlow");
        if (Object.hasOwn(options, "compact")) assertBoolean(options.compact, "compact");
        const width = options.width ?? 960;
        const height = options.height ?? 640;
        const nodeWidth = options.nodeWidth ?? 184;
        const nodeHeight = options.nodeHeight ?? 66;
        const horizontalGap = options.horizontalGap ?? 54;
        const verticalGap = options.verticalGap ?? 86;
        const minZoom = options.minZoom ?? 0.2;
        const maxZoom = options.maxZoom ?? 2.4;
        const historyLimit = options.historyLimit ?? 80;
        assertPositiveNumber(width, "width");
        assertPositiveNumber(height, "height");
        assertPositiveNumber(nodeWidth, "nodeWidth");
        assertPositiveNumber(nodeHeight, "nodeHeight");
        assertPositiveNumber(horizontalGap, "horizontalGap");
        assertPositiveNumber(verticalGap, "verticalGap");
        assertPositiveNumber(minZoom, "minZoom");
        assertPositiveNumber(maxZoom, "maxZoom");
        assertPositiveInteger(historyLimit, "historyLimit");
        if (maxZoom < minZoom) throw new RangeError("maxZoom must be greater than or equal to minZoom");
        this.target = options.target;
        this.tree = options.tree ? cloneTree(options.tree) : { rootId: "", nodes: [] };
        this.nodeTypes = options.nodeTypes ?? {};
        this.theme = createBehaviorTreeTheme(options.theme);
        this.width = width;
        this.height = height;
        this.background = options.background ?? toColor(this.theme.canvas.background, 0);
        this.backgroundAlpha = options.backgroundAlpha ?? this.theme.canvas.backgroundAlpha;
        this.resizeTo = options.resizeTo === false ? false : (options.resizeTo ?? options.target);
        this.readonly = options.readonly === true;
        this.reorderChildren = options.reorderChildren === true;
        this.showGrid = options.showGrid !== false;
        this.showDataFlow = options.showDataFlow !== false;
        this.compact = options.compact === true;
        this.nodeWidth = nodeWidth;
        this.nodeHeight = nodeHeight;
        this.horizontalGap = horizontalGap;
        this.verticalGap = verticalGap;
        this.minZoom = minZoom;
        this.maxZoom = maxZoom;
        this.historyLimit = historyLimit;
        this.presentTree = options.presentTree;
        this.#initialViewport = options.initialViewport;
        this.#nodePositions = new Map(options.initialPositions);
    }

    /**
     * Create the Pixi application and render the current tree.
     * @returns {Promise<this>}
     */
    async mount() {
        if (this.app) return this;
        this.app = new Application();
        const target = this.resizeTo;
        const width = target === window ? window.innerWidth : target ? target.clientWidth : this.width;
        const height = target === window ? window.innerHeight : target ? target.clientHeight : this.height;
        await this.app.init({
            width: width > 0 ? width : this.width,
            height: height > 0 ? height : this.height,
            antialias: true,
            autoDensity: true,
            resolution: window.devicePixelRatio || 1,
            background: this.background,
            backgroundAlpha: this.backgroundAlpha
        });
        this.app.canvas.tabIndex = 0;
        this.target.appendChild(this.app.canvas);
        this.app.stage.sortableChildren = true;
        this.app.stage.hitArea = this.app.screen;
        this.#setupScene();
        this.#bindInput();
        this.#bindAnimations();
        if (this.#initialViewport) this.setViewport(this.#initialViewport);
        this.render();
        if (this.resizeTo === window) {
            window.addEventListener("resize", this.#resizeToTarget);
        } else if (this.resizeTo) {
            this.#resizeObserver = new ResizeObserver(this.#resizeToTarget);
            this.#resizeObserver.observe(this.resizeTo);
        }
        this.#resizeToTarget();
        return this;
    }

    destroy() {
        this.#cancelChildReorder();
        this.#unbindInput();
        this.#unbindAnimations();
        if (this.app) {
            window.removeEventListener("resize", this.#resizeToTarget);
            if (this.#pendingResize) this.app.ticker?.remove(this.#applyResize);
        }
        this.#pendingResize = null;
        this.#resizeObserver?.disconnect();
        this.#resizeObserver = null;
        this.#clearScene();
        this.#listeners.clear();
        this.app?.destroy({ removeView: true }, { children: true, texture: false, textureSource: false, context: true });
        this.app = null;
    }

    /**
     * @template {keyof BehaviorTreeCanvasEvents} K
     * @param {K} eventName
     * @param {(event:BehaviorTreeCanvasEvents[K]) => void} handler
     * @returns {() => void}
     */
    on(eventName, handler) {
        const key = String(eventName);
        const list = this.#listeners.get(key) || new Set();
        list.add(/** @type {any} */ (handler));
        this.#listeners.set(key, list);
        return () => this.off(eventName, handler);
    }

    /**
     * @template {keyof BehaviorTreeCanvasEvents} K
     * @param {K} eventName
     * @param {(event:BehaviorTreeCanvasEvents[K]) => void} handler
     */
    off(eventName, handler) {
        this.#listeners.get(String(eventName))?.delete(/** @type {any} */ (handler));
    }

    /** @param {BehaviorTreeModel} tree */
    setTree(tree) {
        assertTreeModel(tree, "tree");
        this.#cancelChildReorder();
        this.tree = cloneTree(tree);
        this.#nodePositions.clear();
        this.#lastTapNodeId = "";
        this.#undoStack = [];
        this.#redoStack = [];
        this.selectedNodeId = "";
        this.selectedEdgeId = "";
        this.#selectedNodeIds.clear();
        this.#emitHistoryChange();
        this.render();
    }

    /** @returns {BehaviorTreeModel} */
    getTree() {
        return cloneTree(this.tree);
    }

    /** Return a copy of the current positions in canvas coordinates. */
    getNodePositions() {
        return new Map([...this.#positions].map(([id, point]) => [id, { ...point }]));
    }

    /** Return the world point at the center of the canvas and its zoom. @returns {BehaviorTreeViewport|null} */
    getViewport() {
        if (!this.app) return null;
        const {width, height} = this.app.screen;
        return {center: this.#screenToWorld(width / 2, height / 2), scale: this.#viewport.scale.x};
    }

    /** Center the canvas on a world point at the specified zoom. @param {BehaviorTreeViewport} viewport */
    setViewport(viewport) {
        assertPlainObject(viewport, "viewport");
        const {center, scale: requested} = viewport;
        assertPlainObject(center, "viewport.center");
        if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) throw new TypeError("viewport.center coordinates must be finite");
        assertPositiveNumber(requested, "viewport.scale");
        if (!this.app) return;
        const {width, height} = this.app.screen;
        const scale = clamp(requested, this.minZoom, this.maxZoom);
        this.#hasFitted = true;
        this.#setViewportScale(scale);
        this.#viewport.position.set(width / 2 - center.x * scale, height / 2 - center.y * scale);
        this.#emitViewportChange();
    }

    /** Convert a viewport point in CSS pixels to canvas coordinates. @param {BehaviorTreePoint} point */
    screenToWorld({ x, y }) {
        return this.#clientToWorld(x, y);
    }

    /** Preview insertion at a parent or before an existing step, without editing the tree.
     * @param {string} typeId @param {BehaviorTreePoint} screen
     * @returns {import('./core.js').BehaviorTreeInsertion|null} */
    previewInsertion(typeId, screen) {
        if (this.readonly || !this.app || !this.#normalized?.nodeTypes[typeId]) return null;
        const world = this.screenToWorld(screen);
        if (!this.#normalized.nodes.length && normalizeCategory(this.#normalized.nodeTypes[typeId].category) !== "operation") {
            this.#drawStepPreview(world, this.nodeHeight, "Set as root");
            return {parentId: null, position: world};
        }
        const target = this.#insertionTarget(world, typeId);
        if (!target) {
            this.clearInsertionPreview();
            return null;
        }
        const {parent, beforeId, slot} = target;
        const markerId = beforeId || parent.id;
        const label = (beforeId ? "Insert as step " : "Add as step ") + (slot + 1);
        this.#drawStepPreview(this.#positions.get(markerId), this.#nodeHeightForNodeId(markerId), label);
        const position = beforeId ? this.#positions.get(beforeId) : this.#insertionPosition(parent.id);
        return {parentId: parent.id, slot, insert: Boolean(beforeId), position};
    }

    /** Clear the external drag preview. */
    clearInsertionPreview() {
        if (!this.#childReorderLabel.visible) return;
        this.#childReorderPreview.clear();
        this.#childReorderLabel.visible = false;
    }

    /** @param {number} [space] */
    toJSON(space = 2) {
        return JSON.stringify(this.getTree(), null, space);
    }

    /**
     * @param {BehaviorTreeModel} tree
     * @param {{recordHistory?:boolean, clearHistory?:boolean, reason?:string, positions?:Map<string,BehaviorTreePoint>}} [options]
     */
    loadTree(tree, options = {}) {
        assertTreeModel(tree, "tree");
        assertPlainObject(options, "options");
        this.#cancelChildReorder();
        if (options.recordHistory) this.#recordHistory();
        this.tree = cloneTree(tree);
        this.#nodePositions = new Map(options.positions);
        this.#lastTapNodeId = "";
        this.selectedNodeId = "";
        this.selectedEdgeId = "";
        this.#selectedNodeIds.clear();
        if (options.clearHistory !== false && !options.recordHistory) {
            this.#undoStack = [];
            this.#redoStack = [];
        }
        this.render();
        this.#emit("treechange", { tree: this.tree, reason: options.reason ?? "load-tree" });
        this.#emitSelectionChange();
        this.#emitHistoryChange();
        return this.getTree();
    }

    /**
     * @param {string | BehaviorTreeModel} input
     * @param {{recordHistory?:boolean, clearHistory?:boolean, reason?:string}} [options]
     */
    loadJSON(input, options = {}) {
        const tree = typeof input === "string" ? JSON.parse(input) : input;
        return this.loadTree(tree, { reason: "load-json", ...options });
    }

    /**
     * @param {(tree:BehaviorTreeModel) => void} mutator
     * @param {string} [reason]
     */
    editTree(mutator, reason = "edit") {
        this.#recordHistory();
        mutator(this.tree);
        this.selectedEdgeId = "";
        this.render();
        this.#emit("treechange", { tree: this.tree, reason });
        this.#emitHistoryChange();
    }

    undo() {
        const snapshot = this.#undoStack.pop();
        if (!snapshot) return false;
        this.#redoStack.push(this.#historySnapshot());
        this.#restoreHistory(snapshot, "undo");
        return true;
    }

    redo() {
        const snapshot = this.#redoStack.pop();
        if (!snapshot) return false;
        this.#undoStack.push(this.#historySnapshot());
        this.#restoreHistory(snapshot, "redo");
        return true;
    }

    /** @param {HistorySnapshot} snapshot @param {"undo"|"redo"} reason */
    #restoreHistory(snapshot, reason) {
        this.#cancelChildReorder();
        this.tree = snapshot.tree;
        this.#nodePositions = snapshot.positions;
        this.selectedNodeId = "";
        this.selectedEdgeId = "";
        this.#selectedNodeIds.clear();
        this.render();
        this.#emit("treechange", { tree: this.tree, reason });
        this.#emitSelectionChange();
        this.#emitHistoryChange();
    }

    canUndo() {
        return this.#undoStack.length > 0;
    }

    canRedo() {
        return this.#redoStack.length > 0;
    }

    clearHistory() {
        this.#undoStack = [];
        this.#redoStack = [];
        this.#emitHistoryChange();
    }

    /**
     * @param {{nodeIds?:string[],edgeIds?:string[]} | string[]} flow
     */
    setExecutionFlow(flow = {}) {
        if (!Array.isArray(flow)) assertPlainObject(flow, "flow");
        const edgeIds = Array.isArray(flow) ? flow : (flow.edgeIds ?? []);
        const nodeIds = Array.isArray(flow) ? [] : (flow.nodeIds ?? []);
        assertArray(edgeIds, "flow.edgeIds");
        assertArray(nodeIds, "flow.nodeIds");
        this.#executionFlowEdgeIds = new Set(edgeIds.map(id => String(id || "")).filter(Boolean));
        this.#executionFlowNodeIds = new Set(nodeIds.map(id => String(id || "")).filter(Boolean));
        this.#redrawEdges();
    }

    clearExecutionFlow() {
        if (!this.#executionFlowEdgeIds.size && !this.#executionFlowNodeIds.size) return;
        this.#executionFlowEdgeIds.clear();
        this.#executionFlowNodeIds.clear();
        this.#redrawEdges();
    }

    /** @param {Record<string, BehaviorTreeNodeType>} nodeTypes */
    setNodeTypes(nodeTypes) {
        assertPlainObject(nodeTypes, "nodeTypes");
        this.nodeTypes = nodeTypes;
        this.render();
    }

    /** @param {boolean} visible */
    setShowDataFlow(visible) {
        assertBoolean(visible, "showDataFlow");
        if (this.showDataFlow === visible) return;
        this.showDataFlow = visible;
        if (visible && this.app) this.#placePortReferences();
        this.#syncPortLabels();
        if (!visible && this.selectedEdgeId && !isChildEdgeId(this.selectedEdgeId)) {
            this.#clearSelection();
        }
    }

    /** @param {boolean} compact */
    setCompact(compact) {
        assertBoolean(compact, "compact");
        if (this.compact === compact) return;
        this.compact = compact;
        this.render();
    }

    /** @param {Record<string, any>} theme */
    setTheme(theme) {
        assertPlainObject(theme, "theme");
        this.theme = createBehaviorTreeTheme(theme);
        this.background = toColor(this.theme.canvas.background, 0);
        this.backgroundAlpha = this.theme.canvas.backgroundAlpha;
        try {
            if (this.app?.renderer?.background) {
                this.app.renderer.background.color = this.background;
                this.app.renderer.background.alpha = this.backgroundAlpha;
            }
        } catch {
            // Pixi renderers differ in how they expose background mutation.
        }
        this.render();
    }

    /** @param {string} nodeId */
    selectNode(nodeId) {
        const id = String(nodeId || "");
        this.#setSelectedNodeIds(id ? [id] : []);
    }

    /** Activate a node as a double tap would. @param {string} nodeId */
    activateNode(nodeId) {
        const node = this.#normalized?.nodesById.get(nodeId);
        if (!node) throw new RangeError(`Unknown node: ${nodeId}`);
        if (this.selectedNodeId !== nodeId) this.selectNode(nodeId);
        this.#emit("nodeactivate", { nodeId, node, reference: this.#referenceFor(node) });
    }

    /** @param {string[]} nodeIds */
    selectNodes(nodeIds) {
        this.#setSelectedNodeIds(nodeIds);
    }

    /** @returns {string[]} */
    getSelectedNodeIds() {
        return [...this.#selectedNodeIds];
    }

    /** @param {string} nodeId */
    toggleNodeSelection(nodeId) {
        const id = String(nodeId || "");
        if (!id) return;
        const next = new Set(this.#selectedNodeIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        this.#setSelectedNodeIds([...next], id);
    }

    /** @param {string} edgeId */
    selectDataEdge(edgeId) {
        if (!this.showDataFlow) return;
        this.selectedEdgeId = String(edgeId || "");
        this.selectedNodeId = "";
        this.#selectedNodeIds.clear();
        this.#applySelection();
        this.#redrawEdges();
        this.#emitSelectionChange();
    }

    /** @param {string} edgeId */
    selectChildEdge(edgeId) {
        this.selectedEdgeId = String(edgeId || "");
        this.selectedNodeId = "";
        this.#selectedNodeIds.clear();
        this.#applySelection();
        this.#redrawEdges();
        this.#emitSelectionChange();
    }

    deleteSelection() {
        if (this.#selectedNodeIds.size) return this.deleteNodes([...this.#selectedNodeIds]);
        if (this.selectedEdgeId) {
            if (isChildEdgeId(this.selectedEdgeId)) return this.removeChildEdge(this.selectedEdgeId);
            return this.removeDataEdge(this.selectedEdgeId);
        }
        if (this.selectedNodeId) return this.deleteNode(this.selectedNodeId);
        return false;
    }

    cancelConnection() {
        const drag = this.#drag;
        if (!drag || (drag.kind !== "connect" && drag.kind !== "child-link")) return false;
        this.#drag = null;
        this.#compatiblePortIds.clear();
        this.#compatibleExecutionPortIds.clear();
        this.#clearConnectionPreview();
        this.#applyPortHighlights("", "");
        this.#applyExecutionPortHighlights("", "");
        this.#unbindWindowDrag();
        if (drag.kind === "connect") this.#emit("connectioncancel", { port: drag.port });
        else this.#emit("childconnectioncancel", {
            nodeId: drag.nodeId,
            node: this.#normalized?.nodesById.get(drag.nodeId) || null,
            portKind: drag.portKind
        });
        return true;
    }

    /** @param {string[]} nodeIds */
    deleteNodes(nodeIds) {
        const ids = [...new Set((nodeIds || []).map(id => String(id || "")).filter(Boolean))];
        if (!ids.length) return false;
        const nodes = ids.map(id => this.#normalized?.nodesById.get(id) || findTreeNode(this.tree, id)).filter(Boolean);
        if (!nodes.length) return false;
        const normalized = this.#normalized || normalizeBehaviorTree(this.tree, this.nodeTypes);
        this.#recordHistory();
        let changed = false;
        for (const id of ids) {
            if (!findTreeNode(this.tree, id)) continue;
            if (removeTreeNode(this.tree, normalized, id)) {
                this.#nodePositions.delete(id);
                this.#positions.delete(id);
                changed = true;
            }
        }
        if (!changed) return false;
        this.#clearSelectedNodes();
        this.selectedEdgeId = "";
        this.render();
        this.#emit("treechange", { tree: this.tree, reason: "delete-nodes" });
        this.#emitSelectionChange();
        return true;
    }

    /** @param {string} edgeId */
    removeDataEdge(edgeId) {
        const key = String(edgeId || "");
        const edges = Array.isArray(this.tree.edges) ? this.tree.edges : [];
        const index = edges.findIndex(edge => String(edge.kind || "") === "data" && dataEdgeId(edge) === key);
        if (index < 0) return false;
        this.#recordHistory();
        const [edge] = edges.splice(index, 1);
        if (this.selectedEdgeId === key) this.selectedEdgeId = "";
        this.render();
        this.#emit("edgedelete", { edgeId: key, edge, tree: this.tree });
        this.#emit("treechange", { tree: this.tree, reason: "delete-edge" });
        this.#emitSelectionChange();
        return true;
    }

    /** @param {string} edgeId */
    removeChildEdge(edgeId) {
        const key = String(edgeId || "");
        const parsed = parseChildEdgeId(key);
        if (!parsed) return false;
        const edge = this.#findTreeChildEdge(key);
        if (!edge) return false;
        this.#recordHistory();
        if (!removeTreeChildLink(this.tree, this.#normalized, parsed.parentId, parsed.childId)) return false;
        if (this.selectedEdgeId === key) this.selectedEdgeId = "";
        this.render();
        this.#emit("edgedelete", { edgeId: key, edge, tree: this.tree });
        this.#emit("treechange", { tree: this.tree, reason: "delete-child-edge" });
        this.#emitSelectionChange();
        return true;
    }

    /** @param {string} nodeId */
    deleteNode(nodeId) {
        const id = String(nodeId || "");
        const node = this.#normalized?.nodesById.get(id) || findTreeNode(this.tree, id);
        if (!node) return false;
        this.#recordHistory();
        if (!removeTreeNode(this.tree, this.#normalized || normalizeBehaviorTree(this.tree, this.nodeTypes), id)) return false;
        this.#nodePositions.delete(id);
        this.#positions.delete(id);
        this.#selectedNodeIds.delete(id);
        if (this.selectedNodeId === id) this.selectedNodeId = "";
        this.selectedEdgeId = "";
        this.render();
        this.#emit("nodedelete", { nodeId: id, node, tree: this.tree });
        this.#emit("treechange", { tree: this.tree, reason: "delete-node" });
        this.#emitSelectionChange();
        return true;
    }

    /**
     * @param {string} nodeId
     * @param {Partial<BehaviorTreeNode>} patch
     */
    updateNode(nodeId, patch) {
        const id = String(nodeId || "");
        const node = findTreeNode(this.tree, id);
        if (!node || !patch || typeof patch !== "object") return null;
        const previousNode = cloneTree(node);
        const next = { ...patch, id };
        delete next.children;
        this.#recordHistory();
        Object.assign(node, next);
        if (Object.hasOwn(patch, "position")) {
            if (node.position) this.#nodePositions.set(id, { ...node.position });
            else this.#nodePositions.delete(id);
        }
        this.selectedNodeId = id;
        this.selectedEdgeId = "";
        this.#selectedNodeIds = new Set([id]);
        this.render();
        const changedNode = this.#normalized?.nodesById.get(id) || node;
        this.#emit("nodechange", { nodeId: id, node: changedNode, previousNode, tree: this.tree });
        this.#emit("treechange", { tree: this.tree, reason: "update-node" });
        this.#emitSelectionChange();
        return changedNode;
    }

    /**
     * @param {string} nodeId
     * @param {Record<string, any>} paramsPatch
     */
    updateNodeParams(nodeId, paramsPatch) {
        const id = String(nodeId || "");
        const node = findTreeNode(this.tree, id);
        if (!node || !paramsPatch || typeof paramsPatch !== "object") return null;
        return this.updateNode(id, { params: { ...(node.params || {}), ...paramsPatch } });
    }

    /** @param {BehaviorTreeNode} node @param {{asRoot?:boolean}} [options] */
    createNode(node, {asRoot = false} = {}) {
        const nextNode = normalizeCreatedNode(node);
        if (this.readonly || !nextNode.id || findTreeNode(this.tree, nextNode.id)) return null;
        if (asRoot && (Object.keys(this.tree.nodes || {}).length ||
            normalizeCategory(nextNode.category || this.nodeTypes[nextNode.type]?.category) === "operation")) return null;
        this.#recordHistory();
        if (!addTreeNode(this.tree, nextNode)) return null;
        if (asRoot) this.tree.rootId = nextNode.id;
        this.selectedNodeId = nextNode.id;
        this.selectedEdgeId = "";
        this.#selectedNodeIds = new Set([nextNode.id]);
        if (nextNode.position) this.#nodePositions.set(nextNode.id, { ...nextNode.position });
        this.render();
        this.#emit("treechange", { tree: this.tree, reason: "create-node" });
        this.#emitSelectionChange();
        return nextNode;
    }

    /** Set the execution root, or remove it while keeping its node. @param {string | null} nodeId */
    setRoot(nodeId) {
        if (this.readonly || nodeId === this.tree.rootId) return false;
        if (nodeId !== null) {
            const normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
            const node = normalized.nodesById.get(nodeId);
            if (!node || normalized.parentById.has(nodeId) ||
                normalizeCategory(node.category || normalized.nodeTypes[node.type]?.category) === "operation") return false;
        }
        this.editTree(tree => { tree.rootId = nodeId; }, "set-root");
        return true;
    }

    /**
     * @param {string} parentId
     * @param {BehaviorTreeNode} node
     * @param {number} [slot]
     * @param {{insert?:boolean}} [options] Allow inserting before an occupied slot of an unbounded list.
     */
    createChildNode(parentId, node, slot, {insert = false} = {}) {
        if (this.readonly) return null;
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const parent = this.#normalized.nodesById.get(String(parentId || ""));
        if (!parent || !this.#canInsertType(parent, node.type)) return null;
        const ordered = insert && this.#nodeChildCapacity(parent)?.max === Infinity;
        const assignedSlot = ordered && Number.isInteger(slot) && slot >= 0 ? slot : this.#childLinkSlot(parent, slot);
        if (assignedSlot === null) return null;
        const nextNode = normalizeCreatedNode(node);
        if (!nextNode.id || findTreeNode(this.tree, nextNode.id)) return null;
        this.#recordHistory();
        if (!addTreeNode(this.tree, nextNode)) return null;
        addTreeChildLink(this.tree, this.#normalized, parent.id, nextNode.id, assignedSlot, ordered);
        this.selectedNodeId = nextNode.id;
        this.selectedEdgeId = "";
        this.#selectedNodeIds = new Set([nextNode.id]);
        if (nextNode.position) this.#nodePositions.set(nextNode.id, { ...nextNode.position });
        if (ordered) this.#positionInsertedChild(parent, nextNode.id, assignedSlot);
        this.render();
        const edge = this.#findTreeChildEdge(childEdgeId(parent.id, nextNode.id)) || {
            id: childEdgeId(parent.id, nextNode.id),
            kind: "child",
            parentId: parent.id,
            childId: nextNode.id,
            fromNodeId: parent.id,
            toNodeId: nextNode.id
        };
        this.#emit("childconnect", { edge, parentId: parent.id, childId: nextNode.id, tree: this.tree, reparent: false });
        this.#emit("treechange", { tree: this.tree, reason: "create-child-node" });
        this.#emitSelectionChange();
        return nextNode;
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     * @param {number} [slot]
     */
    linkChild(parentId, childId, slot) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const check = canLinkChild(this.#normalized, parentId, childId);
        if (!check.ok) return false;
        const assignedSlot = this.#childLinkSlot(check.parent, slot);
        if (assignedSlot === null) return false;
        this.#recordHistory();
        addTreeChildLink(this.tree, this.#normalized, String(parentId), String(childId), assignedSlot);
        this.selectedNodeId = String(childId);
        this.selectedEdgeId = "";
        this.#selectedNodeIds = new Set([String(childId)]);
        this.render();
        const edge = this.#findTreeChildEdge(childEdgeId(String(parentId), String(childId))) || {
            id: childEdgeId(String(parentId), String(childId)),
            kind: "child",
            parentId: String(parentId),
            childId: String(childId),
            fromNodeId: String(parentId),
            toNodeId: String(childId)
        };
        this.#emit("childconnect", { edge, parentId: String(parentId), childId: String(childId), tree: this.tree, reparent: false });
        this.#emit("treechange", { tree: this.tree, reason: "link-child" });
        this.#emitSelectionChange();
        return true;
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     * @param {number} [slot]
     */
    reparentChild(parentId, childId, slot) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const check = canReparentChild(this.#normalized, parentId, childId);
        if (!check.ok || !check.previousParentId) return false;
        const assignedSlot = this.#childLinkSlot(check.parent, slot);
        if (assignedSlot === null) return false;
        this.#recordHistory();
        removeTreeChildLink(this.tree, this.#normalized, check.previousParentId, String(childId));
        addTreeChildLink(this.tree, this.#normalized, String(parentId), String(childId), assignedSlot);
        const edgeId = childEdgeId(String(parentId), String(childId));
        this.selectedNodeId = "";
        this.selectedEdgeId = edgeId;
        this.#selectedNodeIds.clear();
        this.render();
        const edge = this.#findTreeChildEdge(edgeId) || {
            id: edgeId,
            kind: "child",
            parentId: String(parentId),
            childId: String(childId),
            fromNodeId: String(parentId),
            toNodeId: String(childId)
        };
        this.#emit("childconnect", { edge, parentId: String(parentId), childId: String(childId), tree: this.tree, reparent: true, previousParentId: check.previousParentId });
        this.#emit("treechange", { tree: this.tree, reason: "reparent-child" });
        this.#emitSelectionChange();
        return true;
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     */
    unlinkChild(parentId, childId) {
        return this.removeChildEdge(childEdgeId(String(parentId || ""), String(childId || "")));
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     * @param {number} slot
     */
    moveChild(parentId, childId, slot) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const parent = String(parentId || "");
        const child = String(childId || "");
        const order = this.#normalized.childrenById.get(parent) || [];
        const currentIndex = order.indexOf(child);
        if (currentIndex < 0) return false;
        const targetIndex = clampChildSlot(slot, order.length);
        if (targetIndex === currentIndex) return false;
        this.#recordHistory();
        const reordered = moveTreeChild(this.tree, this.#normalized, parent, child, targetIndex, order);
        if (!reordered) return false;
        if (this.reorderChildren) {
            this.#nodePositions = reorderBranchPositions(this.#positions, this.#normalized.childrenById, order, reordered);
        }
        this.selectedNodeId = this.reorderChildren ? child : "";
        this.selectedEdgeId = this.reorderChildren ? "" : childEdgeId(parent, child);
        this.#selectedNodeIds.clear();
        if (this.selectedNodeId) this.#selectedNodeIds.add(this.selectedNodeId);
        this.render();
        this.#emit("treechange", { tree: this.tree, reason: "move-child" });
        this.#emitSelectionChange();
        return true;
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     * @param {number} delta
     */
    moveChildRelative(parentId, childId, delta) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const order = this.#normalized.childrenById.get(String(parentId || "")) || [];
        const index = order.indexOf(String(childId || ""));
        if (index < 0) return false;
        return this.moveChild(parentId, childId, index + Number(delta || 0));
    }

    /**
     * @param {string | {nodeId?:string, portId?:string, id?:string}} from
     * @param {string | {nodeId?:string, portId?:string, id?:string}} to
     */
    canConnect(from, to) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        return canConnect(this.#normalized, from, to);
    }

    /** @param {string | {nodeId?:string, portId?:string, id?:string}} target */
    suggestNodeTypesForPort(target) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        return suggestNodeTypesForPort(this.#normalized, target);
    }

    /** @param {string} parentId */
    suggestNodeTypesForChild(parentId) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        return suggestNodeTypesForChild(this.#normalized, parentId);
    }

    /**
     * @param {string | {nodeId?:string, portId?:string, id?:string}} a
     * @param {string | {nodeId?:string, portId?:string, id?:string}} b
     * @returns {BehaviorTreeEdge | null}
     */
    connectPorts(a, b) {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const source = this.#resolvePort(a);
        const target = this.#resolvePort(b);
        if (!source || !target) return null;
        const connection = this.#connectionForPorts(source, target);
        if (!connection.ok || !connection.from || !connection.to) return null;
        if (!this.#hasDataEdge(connection.from, connection.to)) this.#recordHistory();
        const edge = this.#appendDataEdge(connection.from, connection.to);
        this.render();
        this.#emit("portconnect", { edge, from: connection.from, to: connection.to, tree: this.tree });
        this.#emit("treechange", { tree: this.tree, reason: "connect-ports" });
        return edge;
    }

    render() {
        if (this.readonly || !this.reorderChildren) this.#cancelChildReorder();
        this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        this.#diagnostics = validateBehaviorTree(this.#normalized);
        this.#diagnosticsByNodeId = diagnosticsByNodeId(this.#diagnostics);
        const {hiddenNodes = new Set(), hiddenPorts = new Set(), portLabels = new Map(), nodeReferences = new Map(), nodeProperties = new Map()} =
            this.presentTree?.(this.tree) || {};
        this.#hiddenPorts = hiddenPorts;
        this.#nodeReferences = nodeReferences;
        this.#nodeProperties = nodeProperties;
        const recoverLayout = positionsAreCoincident(this.#normalized.nodes.map(node => node.position));
        this.#positions = layoutBehaviorTree(this.#normalized, {
            nodeWidth: this.nodeWidth,
            nodeHeight: this.nodeHeight,
            horizontalGap: this.horizontalGap,
            verticalGap: this.verticalGap,
            preservePositions: !this.#forceArrange,
            preferExistingPositions: this.reorderChildren,
            center: this.#forceArrange ? true : undefined,
            existingPositions: this.#nodePositions,
            nodeProperties: this.#nodeProperties
        });

        if (recoverLayout) this.#storePositions(this.#positions.keys());
        for (const [nodeId, point] of this.#positions) {
            if (recoverLayout || !this.#nodePositions.has(nodeId)) this.#nodePositions.set(nodeId, { ...point });
        }
        for (const id of hiddenNodes) this.#positions.delete(id);
        const previousSelection = this.#selectedNodeIds.size;
        for (const id of hiddenNodes) this.#selectedNodeIds.delete(id);
        if (hiddenNodes.has(this.selectedNodeId)) this.selectedNodeId = [...this.#selectedNodeIds].at(-1) || "";
        const edge = this.selectedEdgeId && (isChildEdgeId(this.selectedEdgeId) ?
            this.#findTreeChildEdge(this.selectedEdgeId) : this.#findTreeDataEdge(this.selectedEdgeId));
        const hiddenEdge = edge && ((!this.showDataFlow && !isChildEdgeId(this.selectedEdgeId)) || hiddenNodes.has(edge.fromNodeId) || hiddenNodes.has(edge.toNodeId) ||
            hiddenPorts.has(`${edge.fromNodeId}:${edge.fromPortId}`) || hiddenPorts.has(`${edge.toNodeId}:${edge.toPortId}`));
        if (hiddenEdge) this.selectedEdgeId = "";
        const selectionChanged = previousSelection !== this.#selectedNodeIds.size || Boolean(hiddenEdge);

        if (!this.app) {
            if (selectionChanged) this.#emitSelectionChange();
            this.#emit("diagnostics", { diagnostics: [...this.#diagnostics] });
            return;
        }

        this.#edgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#dataEdgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#nodeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#entranceAnimations.clear();
        this.#runningNodeBackgrounds.clear();
        this.#runningEdgeViews.clear();
        this.#flowEdgeViews.clear();
        this.#nodeViews.clear();
        this.#resizeReorderGrips.length = 0;
        this.#portAnchors.clear();
        this.#portViews.clear();
        this.#portLabelViews.clear();
        this.#hoveredPortId = "";
        this.#executionAnchors.clear();
        this.#executionPortViews.clear();
        this.#drawGrid();
        this.#drawEdges();
        this.#drawNodes();
        this.#drawDataEdges();
        this.#drawPortReferences(portLabels);
        this.#syncPortLabels();
        this.#applySelection();
        if (selectionChanged) this.#emitSelectionChange();
        this.#knownNodeIds = new Set(this.#normalized.nodes.map(node => node.id));
        this.#hasRenderedScene = true;

        if (!this.#hasFitted && this.#positions.size) {
            queueMicrotask(() => { if (!this.#hasFitted) this.fit(); });
        }
        this.#emit("diagnostics", { diagnostics: [...this.#diagnostics] });
    }

    /** Recompute the automatic layout and forget positions moved in this view. */
    arrange() {
        const previous = this.readonly ? null : this.#historySnapshot();
        this.#nodePositions.clear();
        this.#hasFitted = false;
        this.#forceArrange = true;
        this.render();
        this.#forceArrange = false;
        if (!previous || samePositions(previous.positions, this.#positionSnapshot())) return;
        this.#recordHistory(previous);
        this.#storePositions(this.#positions.keys());
        this.#emit("treechange", { tree: this.tree, reason: "arrange" });
    }

    fit() {
        if (!this.app || !this.#positions.size) return;
        const bounds = this.#treeBounds();
        const screen = this.app.screen;
        const hasReferences = this.showDataFlow && this.#portReferences.size > 0;
        const paddingX = Math.max(20, hasReferences ? portReferenceFitPadding.x + 4 : 0);
        const grip = this.theme.nodeView.badge.childOrder.grip;
        const gripPadding = this.#resizeReorderGrips.length ? grip.height + 2 * grip.hitPadding + 7 : 0;
        const paddingY = Math.max(20, hasReferences ? portReferenceFitPadding.y + 4 : 0, gripPadding);
        const scaleX = Math.max(1, screen.width - 2 * paddingX) / Math.max(1, bounds.width);
        const scaleY = Math.max(1, screen.height - 2 * paddingY) / Math.max(1, bounds.height);
        this.setViewport({center: {x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2},
            scale: Math.max(this.minZoom, Math.min(scaleX, scaleY))});
    }

    #setupScene() {
        if (!this.app) return;
        this.#viewport.sortableChildren = true;
        this.#gridLayer.label = "grid";
        this.#gridLayer.zIndex = 0;
        this.#edgeLayer.label = "edges";
        this.#edgeLayer.zIndex = 10;
        this.#nodeLayer.label = "nodes";
        this.#nodeLayer.zIndex = 20;
        this.#dataEdgeLayer.zIndex = 11;
        this.#dataEdgeLayer.visible = this.showDataFlow;
        this.#overlayLayer.label = "overlay";
        this.#overlayLayer.zIndex = 30;
        this.#overlayLayer.addChild(this.#selectionBox);
        this.#overlayLayer.addChild(this.#connectionPreview);
        this.#overlayLayer.addChild(this.#childReorderPreview, this.#childReorderLabel);
        this.#viewport.addChild(this.#gridLayer, this.#edgeLayer, this.#dataEdgeLayer, this.#nodeLayer, this.#overlayLayer);
        this.#childReorderGhostLabel.visible = true;
        this.#childReorderGhost.addChild(this.#childReorderGhostBackground, this.#childReorderGhostLabel);
        this.#portTooltip.addChild(this.#portTooltipBackground, this.#portTooltipText);
        this.app.stage.addChild(this.#viewport, this.#portReferenceLayer, this.#childReorderGhost, this.#portTooltip);
    }

    #clearScene() {
        this.#gridLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#edgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#dataEdgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#nodeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#overlayLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#clearPortReferences();
        this.#portReferenceLayer.removeFromParent();
        this.#viewport.removeFromParent();
        this.#nodeViews.clear();
        this.#resizeReorderGrips.length = 0;
        this.#portViews.clear();
        this.#portAnchors.clear();
        this.#portLabelViews.clear();
        this.#connectedPortIds.clear();
        this.#hoveredPortId = "";
        this.#portTooltip.visible = false;
        this.#executionPortViews.clear();
        this.#executionAnchors.clear();
        this.#compatiblePortIds.clear();
        this.#compatibleExecutionPortIds.clear();
        this.#diagnostics = [];
        this.#diagnosticsByNodeId.clear();
        this.#normalized = null;
    }

    #drawGrid() {
        const theme = this.theme.canvas.grid;
        this.#gridLayer.clear();
        if (!this.showGrid) return;
        const span = theme.span;
        const minor = theme.minorStep;
        const major = minor * theme.majorEvery;
        for (let x = -span; x <= span; x += minor) {
            const isMajor = x % major === 0;
            this.#gridLayer.moveTo(x, -span);
            this.#gridLayer.lineTo(x, span);
            this.#gridLayer.stroke({
                width: isMajor ? theme.majorWidth : theme.minorWidth,
                color: toColor(isMajor ? theme.majorColor : theme.minorColor, 0),
                alpha: isMajor ? theme.majorAlpha : theme.minorAlpha
            });
        }
        for (let y = -span; y <= span; y += minor) {
            const isMajor = y % major === 0;
            this.#gridLayer.moveTo(-span, y);
            this.#gridLayer.lineTo(span, y);
            this.#gridLayer.stroke({
                width: isMajor ? theme.majorWidth : theme.minorWidth,
                color: toColor(isMajor ? theme.majorColor : theme.minorColor, 0),
                alpha: isMajor ? theme.majorAlpha : theme.minorAlpha
            });
        }
    }

    #drawEdges() {
        if (!this.#normalized) return;
        for (const [parentId, children] of this.#normalized.childrenById) {
            for (const childId of children) this.#drawEdge(parentId, childId);
        }
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     */
    #drawEdge(parentId, childId) {
        const theme = this.theme.canvas.childEdge;
        const parent = this.#positions.get(parentId);
        const child = this.#positions.get(childId);
        if (!parent || !child) return;
        const childNode = this.#normalized?.nodesById.get(childId);
        const status = normalizeStatus(childNode?.status);
        const color = status === "idle" ? toColor(theme.idleColor, 0) : toColor(this.theme.statusColor[status], 0);
        const edge = new Graphics();
        const edgeId = childEdgeId(parentId, childId);
        const selected = edgeId === this.selectedEdgeId;
        const y1 = parent.y + (this.#nodeHeightForNodeId(parentId) / 2);
        const y2 = child.y - (this.#nodeHeightForNodeId(childId) / 2);
        const midY = y1 + ((y2 - y1) * 0.5);
        const path = {
            x1: parent.x,
            y1,
            c1x: parent.x,
            c1y: midY,
            c2x: child.x,
            c2y: midY,
            x2: child.x,
            y2
        };
        const flowing = this.#isExecutionFlowEdge(parentId, childId, status);
        edge.moveTo(parent.x, y1);
        edge.bezierCurveTo(parent.x, midY, child.x, midY, child.x, y2);
        edge.stroke({
            width: selected ? theme.selectedHitWidth : theme.hitWidth,
            color: toColor(theme.hitColor, 0),
            alpha: theme.hitAlpha
        });
        edge.moveTo(parent.x, y1);
        edge.bezierCurveTo(parent.x, midY, child.x, midY, child.x, y2);
        edge.stroke({
            width: selected ? theme.selectedWidth : status === "running" ? theme.runningWidth : theme.width,
            color: selected ? toColor(theme.selectedColor, 0) : color,
            alpha: selected ? theme.selectedAlpha : status === "idle" ? theme.idleAlpha : theme.alpha
        });
        if ((status === "running" || flowing) && !selected) this.#runningEdgeViews.add(edge);
        edge.eventMode = "static";
        edge.cursor = this.readonly ? "default" : "pointer";
        edge.on("pointertap", event => this.#handleChildEdgeTap(event, parentId, childId));
        this.#edgeLayer.addChild(edge);
        if (flowing && !selected) this.#drawExecutionFlowEdge(path, color);
    }

    #drawDataEdges() {
        const theme = this.theme.canvas.dataEdge;
        if (!this.#normalized) return;
        this.#connectedPortIds.clear();
        for (const edge of this.#normalized.dataEdges) {
            const from = this.#portAnchors.get(`${edge.fromNodeId}:${edge.fromPortId}`);
            const to = this.#portAnchors.get(`${edge.toNodeId}:${edge.toPortId}`);
            if (!from || !to) continue;
            const fromNode = this.#positions.get(edge.fromNodeId);
            const toNode = this.#positions.get(edge.toNodeId);
            if (!fromNode || !toNode) continue;
            this.#connectedPortIds.add(`${edge.fromNodeId}:${edge.fromPortId}`);
            this.#connectedPortIds.add(`${edge.toNodeId}:${edge.toPortId}`);

            const x1 = fromNode.x + from.x;
            const y1 = fromNode.y + from.y;
            const x2 = toNode.x + to.x;
            const y2 = toNode.y + to.y;
            const dx = Math.max(theme.curveMinDx, Math.abs(x2 - x1) * theme.curveFactor);
            const edgeId = dataEdgeId(edge);
            const selected = edgeId === this.selectedEdgeId;
            const link = new Graphics();
            link.moveTo(x1, y1);
            link.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
            link.stroke({
                width: selected ? theme.selectedHitWidth : theme.hitWidth,
                color: toColor(theme.hitColor, 0),
                alpha: theme.hitAlpha
            });
            link.moveTo(x1, y1);
            link.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
            link.stroke({
                width: selected ? theme.selectedWidth : theme.width,
                color: selected ? toColor(theme.selectedColor, 0) : areSameDataType(from.dataType, to.dataType) ? toColor(theme.compatibleColor, 0) : toColor(theme.incompatibleColor, 0),
                alpha: selected ? theme.selectedAlpha : theme.alpha
            });
            link.circle(x2, y2, theme.endpointRadius);
            link.fill({
                color: selected ? toColor(theme.selectedColor, 0) : toColor(portColor(to.dataType), 0),
                alpha: selected ? theme.selectedAlpha : theme.endpointAlpha
            });
            link.eventMode = "static";
            link.cursor = this.readonly ? "default" : "pointer";
            link.on("pointertap", event => this.#handleDataEdgeTap(event, edge));
            this.#dataEdgeLayer.addChild(link);
        }
    }

    /**
     * @param {{x1:number,y1:number,c1x:number,c1y:number,c2x:number,c2y:number,x2:number,y2:number}} path
     * @param {number} fallbackColor
     */
    #drawExecutionFlowEdge(path, fallbackColor) {
        const animation = this.theme.canvas.animation || {};
        if (!animation.enabled || !animation.executionFlow) return;
        const view = new Graphics();
        view.eventMode = "none";
        this.#edgeLayer.addChild(view);
        this.#flowEdgeViews.add({
            view,
            path,
            color: toColor(animation.flowColor, fallbackColor),
            alpha: Number(animation.flowAlpha ?? 0.92),
            radius: Number(animation.flowParticleRadius ?? 3.2)
        });
    }

    #drawNodes() {
        if (!this.#normalized) return;
        for (const node of this.#normalized.nodes) {
            const point = this.#positions.get(node.id);
            if (!point) continue;
            const parentId = this.#normalized.parentById.get(node.id);
            const siblings = parentId && this.#normalized.childrenById.get(parentId);
            const ports = this.#visiblePorts(node.id);
            const created = createNodeView({
                node,
                type: this.#nodeType(node),
                reference: this.#referenceFor(node),
                onOpenReference: () => {
                    this.#focusCanvas();
                    this.activateNode(node.id);
                },
                ports,
                selectedNodeId: this.selectedNodeId,
                selectedNodeIds: this.#selectedNodeIds,
                readonly: this.readonly,
                compact: this.compact,
                properties: this.#nodeProperties.get(node.id),
                nodeWidth: this.nodeWidth,
                nodeHeight: this.nodeHeight,
                canHaveChildren: this.#canNodeHaveChildren(node),
                canReceiveParent: this.#canNodeReceiveParent(node),
                childCapacity: this.#nodeChildCapacity(node),
                childOrder: siblings ? siblings.indexOf(node.id) + 1 : null,
                onReorderPointerDown: this.reorderChildren && !this.readonly && siblings?.length > 1 ?
                    event => this.#handleChildReorderDown(event, node, parentId) : undefined,
                validationSeverity: this.#diagnosticsByNodeId.get(node.id) || "",
                theme: this.theme,
                onNodePointerDown: (event, targetNode) => this.#handleNodePointerDown(event, targetNode),
                onNodeTap: (event, targetNode) => this.#handleNodeTap(event, targetNode),
                onPortPointerDown: (event, port) => this.#handlePortPointerDown(event, port),
                onPortPointerOver: port => {
                    this.#hoveredPortId = port.fullId;
                    this.#syncPortLabels();
                },
                onPortPointerOut: port => {
                    if (this.#hoveredPortId !== port.fullId) return;
                    this.#hoveredPortId = "";
                    this.#syncPortLabels();
                },
                onExecutionPortPointerDown: (event, targetNode, kind) => this.#handleExecutionPortPointerDown(event, targetNode, kind)
            });
            const view = created.view;
            if (created.reorderGrip) {
                created.reorderGrip.setZoom(this.#viewport.scale.x);
                this.#resizeReorderGrips.push(created.reorderGrip.setZoom);
            }
            view.position.set(point.x, point.y);
            this.#prepareNodeAnimation(node, view);
            this.#nodeViews.set(node.id, view);
            for (const [portId, anchor] of created.portAnchors) this.#portAnchors.set(portId, anchor);
            for (const [portId, portView] of created.portViews) this.#portViews.set(portId, portView);
            for (const [portId, labelView] of created.portLabelViews) this.#portLabelViews.set(portId, labelView);
            for (const [portId, anchor] of created.executionAnchors) this.#executionAnchors.set(portId, anchor);
            for (const [portId, portView] of created.executionViews) this.#executionPortViews.set(portId, portView);
            this.#nodeLayer.addChild(view);
        }
    }

    #clearPortReferences() {
        this.#portReferenceLayer.removeChildren().forEach(child => child.destroy({children: true, context: true}));
        this.#portReferences.clear();
    }

    /** @param {Map<string, string>} labels */
    #drawPortReferences(labels) {
        this.#clearPortReferences();
        for (const [id, label] of labels) {
            const port = this.#normalized.portsById.get(id);
            if (!label || !port || !this.#portAnchors.has(port.fullId)) continue;
            const reference = createPortReference(label, port.direction === "input", this.theme, event => {
                const {clientX: x, clientY: y} = pointerClient(event, this.app.canvas);
                if (event.button === 0) this.#emit("portlabelclick", {port, screen: {x, y}, modified: event.shiftKey});
            });
            this.#portReferences.set(port.fullId, reference);
            this.#portReferenceLayer.addChild(...reference.displayObjects);
        }
        this.#placePortReferences();
    }

    #placePortReferences() {
        if (!this.showDataFlow || !this.#portReferences.size) return;
        const {x: offsetX, y: offsetY, scale: {x: zoom}} = this.#viewport;
        const {width, height} = this.app.screen;
        const screen = {left: 4, right: width - 4, top: 4, bottom: height - 4};
        const bodies = new Map();
        const obstacles = [];
        for (const [id, view] of this.#nodeViews) {
            const scale = view.scale.x * zoom;
            const x = view.x * zoom + offsetX;
            const y = view.y * zoom + offsetY;
            const halfWidth = this.nodeWidth * scale / 2;
            const halfHeight = this.#nodeHeightForNodeId(id) * scale / 2;
            const body = {left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight};
            bodies.set(id, body);
            obstacles.push(body);
            const grip = view.getChildByLabel("reorder-grip");
            if (grip) {
                const bounds = /** @type {Rectangle} */ (grip.hitArea);
                const gripX = x + grip.x * scale;
                const gripY = y + grip.y * scale;
                const gripScale = grip.scale.x * scale;
                obstacles.push({left: gripX + bounds.left * gripScale, right: gripX + bounds.right * gripScale,
                    top: gripY + bounds.top * gripScale, bottom: gripY + bounds.bottom * gripScale});
            }
        }
        for (const [portId, reference] of this.#portReferences) {
            const anchor = this.#portAnchors.get(portId);
            const view = this.#nodeViews.get(anchor.nodeId);
            const body = bodies.get(anchor.nodeId);
            reference.place({
                x: anchor.direction === "input" ? body.left : body.right,
                y: (view.y + anchor.y * view.scale.y) * zoom + offsetY
            }, body, obstacles, screen, zoom, this.compact);
        }
    }

    #applySelection() {
        if (!this.#normalized) return;
        for (const [nodeId, view] of this.#nodeViews) {
            const node = this.#normalized.nodesById.get(nodeId);
            const bg = view.getChildByLabel("node-background");
            if (!(bg instanceof Graphics) || !node) continue;
            const type = this.#nodeType(node);
            const category = normalizeCategory(node.category || type.category);
            const status = normalizeStatus(node.status);
            drawNodeBackground(bg, {
                width: this.nodeWidth,
                height: this.#nodeVisualHeight(node),
                accent: toColor(type.color, this.theme.categoryColor[category]),
                statusColor: this.theme.statusColor[status],
                selected: this.#selectedNodeIds.has(nodeId) || nodeId === this.selectedNodeId,
                disabled: status === "disabled",
                validationSeverity: this.#diagnosticsByNodeId.get(nodeId) || ""
            }, this.theme.drawing);
        }
    }

    /** @param {string[]} nodeIds @param {string} [primaryNodeId] */
    #setSelectedNodeIds(nodeIds, primaryNodeId = "") {
        if (!this.#normalized) this.#normalized = normalizeBehaviorTree(this.tree, this.nodeTypes);
        const ids = [...new Set((nodeIds || []).map(id => String(id || "")).filter(id => this.#normalized?.nodesById.has(id) || findTreeNode(this.tree, id)))];
        this.#selectedNodeIds = new Set(ids);
        this.selectedNodeId = primaryNodeId && this.#selectedNodeIds.has(primaryNodeId) ? primaryNodeId : (ids[ids.length - 1] || "");
        this.selectedEdgeId = "";
        this.#applySelection();
        this.#redrawEdges();
        this.#emitSelectionChange();
    }

    #clearSelectedNodes() {
        this.#selectedNodeIds.clear();
        this.selectedNodeId = "";
    }

    #clearSelection() {
        this.#clearSelectedNodes();
        this.selectedEdgeId = "";
        this.#applySelection();
        this.#redrawEdges();
        this.#emitSelectionChange();
    }

    #emitSelectionChange() {
        const nodeIds = [...this.#selectedNodeIds];
        const nodes = nodeIds.map(id => this.#normalized?.nodesById.get(id) || findTreeNode(this.tree, id)).filter(Boolean);
        const node = this.selectedNodeId ? (this.#normalized?.nodesById.get(this.selectedNodeId) || findTreeNode(this.tree, this.selectedNodeId)) : null;
        const edge = this.selectedEdgeId ? (isChildEdgeId(this.selectedEdgeId) ? this.#findTreeChildEdge(this.selectedEdgeId) : this.#findTreeDataEdge(this.selectedEdgeId)) : null;
        this.#emit("selectionchange", {
            nodeId: this.selectedNodeId,
            node,
            nodeIds,
            nodes,
            edgeId: this.selectedEdgeId,
            edge
        });
    }

    /** @param {BehaviorTreeNode} node */
    #selectNode(node) {
        if (this.selectedNodeId === node.id && this.#selectedNodeIds.size === 1) return;
        this.#setSelectedNodeIds([node.id], node.id);
    }

    /**
     * @param {any} event
     * @param {BehaviorTreeEdge} edge
     */
    #handleDataEdgeTap(event, edge) {
        event.stopPropagation?.();
        this.#focusCanvas();
        const edgeId = dataEdgeId(edge);
        this.selectedNodeId = "";
        this.selectedEdgeId = edgeId;
        this.#selectedNodeIds.clear();
        this.#applySelection();
        this.#redrawEdges();
        this.#emit("edgeclick", { edgeId, edge });
        this.#emitSelectionChange();
    }

    /**
     * @param {any} event
     * @param {string} parentId
     * @param {string} childId
     */
    #handleChildEdgeTap(event, parentId, childId) {
        event.stopPropagation?.();
        this.#focusCanvas();
        const edgeId = childEdgeId(parentId, childId);
        const edge = this.#findTreeChildEdge(edgeId);
        if (!edge) return;
        this.selectedNodeId = "";
        this.selectedEdgeId = edgeId;
        this.#selectedNodeIds.clear();
        this.#applySelection();
        this.#redrawEdges();
        this.#emit("edgeclick", { edgeId, edge });
        this.#emitSelectionChange();
    }

    /**
     * @param {any} event
     * @param {NormalizedBehaviorTreePort} port
     */
    #handlePortPointerDown(event, port) {
        event.stopPropagation?.();
        this.#focusCanvas();
        if (this.readonly || !this.app || !this.#normalized) return;
        const pointer = pointerClient(event, this.app.canvas);
        const world = this.#clientToWorld(pointer.clientX, pointer.clientY);
        const anchor = this.#worldPortAnchor(port.fullId);
        const suggestions = suggestNodeTypesForPort(this.#normalized, port.fullId);
        this.#drag = {
            kind: "connect",
            pointerId: pointer.pointerId,
            port,
            startWorldX: anchor?.x ?? world.x,
            startWorldY: anchor?.y ?? world.y,
            currentWorldX: world.x,
            currentWorldY: world.y,
            hoverPortId: ""
        };
        this.#compatiblePortIds = this.#compatiblePortsFor(port);
        this.#hoveredPortId = "";
        this.#applyPortHighlights(port.fullId, "");
        this.#drawConnectionPreview();
        this.#emit("connectionstart", { port, suggestions });
        this.#bindWindowDrag();
    }

    /**
     * @param {any} event
     * @param {BehaviorTreeNode} node
     * @param {'parent'|'child'} kind
     */
    #handleExecutionPortPointerDown(event, node, kind) {
        event.stopPropagation?.();
        this.#focusCanvas();
        if (this.readonly || !this.app || !this.#normalized) return;
        if (kind === "child" && this.#nodeChildCapacity(node)?.hasCapacity === false) return;
        const pointer = pointerClient(event, this.app.canvas);
        const world = this.#clientToWorld(pointer.clientX, pointer.clientY);
        const key = `${node.id}:${kind}`;
        const anchor = this.#worldExecutionAnchor(key);
        this.#drag = {
            kind: "child-link",
            pointerId: pointer.pointerId,
            nodeId: node.id,
            portKind: kind,
            startWorldX: anchor?.x ?? world.x,
            startWorldY: anchor?.y ?? world.y,
            currentWorldX: world.x,
            currentWorldY: world.y,
            hoverPortId: ""
        };
        this.#compatibleExecutionPortIds = this.#compatibleExecutionPortsFor(node.id, kind);
        this.#applyExecutionPortHighlights(key, "");
        this.#drawConnectionPreview();
        this.#emit("childconnectionstart", {
            nodeId: node.id,
            node,
            portKind: kind,
            suggestions: kind === "child" ? suggestNodeTypesForChild(this.#normalized, node.id) : []
        });
        this.#bindWindowDrag();
    }

    /**
     * @param {any} event
     * @param {BehaviorTreeNode} node
     */
    #handleNodePointerDown(event, node) {
        event.stopPropagation?.();
        this.#focusCanvas();
        const modifier = hasSelectionModifier(event);
        if (modifier) {
            this.toggleNodeSelection(node.id);
            return;
        }
        if (!this.#selectedNodeIds.has(node.id)) this.#selectNode(node);
        if (this.readonly || !this.app) return;
        const pointer = pointerClient(event, this.app.canvas);
        const world = this.#clientToWorld(pointer.clientX, pointer.clientY);
        const nodeIds = this.#selectedNodeIds.has(node.id) ? [...this.#selectedNodeIds] : [node.id];
        const startPositions = new Map();
        for (const nodeId of nodeIds) startPositions.set(nodeId, this.#positions.get(nodeId) || { x: 0, y: 0 });
        const current = startPositions.get(node.id) || { x: 0, y: 0 };
        this.#drag = {
            kind: "node",
            nodeId: node.id,
            nodeIds,
            startPositions,
            pointerId: pointer.pointerId,
            startClientX: pointer.clientX,
            startClientY: pointer.clientY,
            startWorldX: world.x,
            startWorldY: world.y,
            startX: current.x,
            startY: current.y
        };
        this.#bindWindowDrag();
    }

    /** @param {any} event @param {BehaviorTreeNode} node @param {string} parentId */
    #handleChildReorderDown(event, node, parentId) {
        event.stopPropagation();
        if (event.button !== 0 || !this.app || this.#drag) return;
        this.#focusCanvas();
        const { clientX, clientY, pointerId } = pointerClient(event, this.app.canvas);
        this.#drag = { kind: "child-reorder", parentId, nodeId: node.id, pointerId,
            startClientX: clientX, startClientY: clientY, started: false, slot: -1 };
        const order = this.#normalized.childrenById.get(parentId).indexOf(node.id) + 1;
        const title = /** @type {Text} */ (this.#nodeViews.get(node.id).getChildByLabel("node-title"));
        this.#prepareChildReorderGhost(title.text, order);
        this.#bindWindowDrag();
        this.#selectNode(node);
    }

    /** @param {ChildReorderDrag} drag @param {PointerEvent} event */
    #childReorderPoint(drag, event) {
        const rect = this.app.canvas.getBoundingClientRect();
        const { clientX, clientY } = event;
        if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
        if (!drag.started && Math.hypot(clientX - drag.startClientX, clientY - drag.startClientY) < 4) return null;
        drag.started = true;
        return {x: clientX - rect.left, y: clientY - rect.top};
    }

    /** @param {ChildReorderDrag} drag @param {BehaviorTreePoint|null} screen */
    #childReorderSlot(drag, screen) {
        if (!screen) return -1;
        const siblings = this.#normalized?.childrenById.get(drag.parentId);
        if (!siblings?.includes(drag.nodeId)) return -1;
        const point = this.#screenToWorld(screen.x, screen.y);
        const scale = this.#viewport.scale.x;
        const halfWidth = this.nodeWidth / 2 + Math.min(this.horizontalGap / 2, 20 / scale);
        let closest = Infinity;
        let slot = -1;
        for (const [index, id] of siblings.entries()) {
            const anchor = this.#positions.get(id);
            if (!anchor) continue;
            const dx = (point.x - anchor.x) / halfWidth;
            const dy = (point.y - anchor.y) / (this.#nodeHeightForNodeId(id) / 2 + 12 / scale);
            const distance = dx * dx + dy * dy;
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || distance >= closest) continue;
            slot = id === drag.nodeId ? -1 : index;
            closest = distance;
        }
        return slot;
    }

    /** @param {string} name @param {number} order */
    #prepareChildReorderGhost(name, order) {
        const {selectionBox} = this.theme.canvas;
        const {nodeView} = this.theme;
        const label = this.#childReorderGhostLabel;
        label.text = `${order}  ·  ${name.length > 36 ? name.slice(0, 35) + "…" : name}`;
        label.style.fontFamily = nodeView.fontFamily;
        label.style.fill = toColor(nodeView.label.fill, 0);
        const background = this.#childReorderGhostBackground.clear();
        background.roundRect(0, 0, label.width + 20, label.height + 12, 6);
        background.fill({color: toColor(this.theme.drawing.node.fill, 0), alpha: 0.94});
        background.stroke({color: toColor(selectionBox.stroke, 0), width: 1.5});
        label.position.set(10 + label.width / 2, 6 + label.height / 2);
    }

    /** @param {BehaviorTreePoint|null} screen */
    #placeChildReorderGhost(screen) {
        const ghost = this.#childReorderGhost;
        ghost.visible = Boolean(screen);
        if (!screen) return;
        const {width, height} = this.app.screen;
        const card = this.#childReorderGhostBackground;
        const x = screen.x + 14 + card.width <= width ? screen.x + 14 : screen.x - 14 - card.width;
        const y = screen.y + 16 + card.height <= height ? screen.y + 16 : screen.y - 16 - card.height;
        ghost.position.set(clamp(x, 0, Math.max(0, width - card.width)), clamp(y, 0, Math.max(0, height - card.height)));
    }

    /** @param {ChildReorderDrag} drag */
    #drawChildReorderPreview(drag) {
        if (drag.slot < 0) {
            this.clearInsertionPreview();
            return;
        }
        const targetId = this.#normalized.childrenById.get(drag.parentId)[drag.slot];
        this.#drawStepPreview(this.#positions.get(targetId), this.#nodeHeightForNodeId(drag.nodeId), "Move to step " + (drag.slot + 1));
    }

    /** @param {BehaviorTreePoint} point @param {number} nodeHeight @param {string} text */
    #drawStepPreview(point, nodeHeight, text) {
        const preview = this.#childReorderPreview.clear();
        const label = this.#childReorderLabel;
        label.visible = true;
        const pixel = 1 / this.#viewport.scale.x;
        const theme = this.theme.canvas.selectionBox;
        const accent = toColor(theme.stroke, 0);
        const top = point.y - nodeHeight / 2 - 4 * pixel;
        const width = this.nodeWidth + 8 * pixel;
        const height = nodeHeight + 8 * pixel;
        preview.roundRect(point.x - width / 2, top, width, height, this.theme.drawing.node.radius);
        preview.fill({ color: toColor(theme.fill, 0), alpha: 0.22 });
        preview.stroke({ color: accent, width: 3 * pixel });

        label.text = text;
        label.style.fontFamily = this.theme.nodeView.fontFamily;
        label.style.fill = accent;
        label.scale.set(pixel);
        label.position.set(point.x, top);
        const labelWidth = label.width + 14 * pixel;
        const labelHeight = label.height + 8 * pixel;
        preview.roundRect(point.x - labelWidth / 2, top - labelHeight / 2, labelWidth, labelHeight, 5 * pixel);
        preview.fill({ color: toColor(this.theme.drawing.node.fill, 0) });
        preview.stroke({ color: accent, width: pixel });
    }

    #cancelChildReorder() {
        if (this.#drag?.kind !== "child-reorder") return;
        this.#drag = null;
        this.#childReorderGhost.visible = false;
        this.clearInsertionPreview();
        this.#unbindWindowDrag();
    }

    /**
     * @param {any} event
     * @param {BehaviorTreeNode} node
     */
    #handleNodeTap(event, node) {
        event.stopPropagation?.();
        if (this.#drag?.kind === "node" && this.#drag.moved) {
            this.#suppressNodeTapUntil = performance.now() + 250;
            return;
        }
        if (performance.now() <= this.#suppressNodeTapUntil) return;
        if (hasSelectionModifier(event)) return;
        this.#selectNode(node);
        this.#emit("nodeclick", { nodeId: node.id, node });
        const now = performance.now();
        if (this.#lastTapNodeId === node.id && now - this.#lastTapAt < 350) {
            this.#lastTapNodeId = "";
            this.activateNode(node.id);
        } else {
            this.#lastTapNodeId = node.id;
            this.#lastTapAt = now;
        }
    }

    /** @param {any} event */
    #handleStagePointerDown = (event) => {
        if (!this.app) return;
        this.#focusCanvas();
        const pointer = pointerClient(event, this.app.canvas);
        const world = this.#clientToWorld(pointer.clientX, pointer.clientY);
        if (hasSelectionModifier(event)) {
            this.selectedEdgeId = "";
            this.#drag = {
                kind: "marquee",
                pointerId: pointer.pointerId,
                startWorldX: world.x,
                startWorldY: world.y,
                currentWorldX: world.x,
                currentWorldY: world.y,
                baseSelection: new Set(this.#selectedNodeIds)
            };
            this.#drawSelectionBox();
            this.#bindWindowDrag();
            return;
        }
        if (this.selectedNodeId || this.selectedEdgeId || this.#selectedNodeIds.size) {
            this.#clearSelection();
        }
        this.#drag = {
            kind: "pan",
            pointerId: pointer.pointerId,
            startClientX: pointer.clientX,
            startClientY: pointer.clientY,
            startX: this.#viewport.x,
            startY: this.#viewport.y
        };
        this.#bindWindowDrag();
    };

    /** @param {WheelEvent} event */
    #handleWheel = (event) => {
        if (!this.app) return;
        event.preventDefault();
        const rect = this.app.canvas.getBoundingClientRect();
        const screenX = event.clientX - rect.left;
        const screenY = event.clientY - rect.top;
        const before = this.#screenToWorld(screenX, screenY);
        const nextScale = clamp(this.#viewport.scale.x * Math.exp(-event.deltaY * 0.001), this.minZoom, this.maxZoom);
        this.#setViewportScale(nextScale);
        this.#viewport.position.set(screenX - (before.x * nextScale), screenY - (before.y * nextScale));
        this.#emitViewportChange();
    };

    /** @param {PointerEvent} event */
    #handleWindowPointerMove = (event) => {
        const drag = this.#drag;
        if (!drag || (drag.pointerId != null && event.pointerId !== drag.pointerId)) return;
        if (drag.kind === "child-reorder") {
            const point = this.#childReorderPoint(drag, event);
            this.#placeChildReorderGhost(point);
            const slot = this.#childReorderSlot(drag, point);
            if (slot !== drag.slot) {
                drag.slot = slot;
                this.#drawChildReorderPreview(drag);
            }
            return;
        }
        if (drag.kind === "pan") {
            this.#viewport.position.set(
                drag.startX + (event.clientX - drag.startClientX),
                drag.startY + (event.clientY - drag.startClientY)
            );
            this.#emitViewportChange();
            return;
        }

        if (drag.kind === "connect") {
            const world = this.#clientToWorld(event.clientX, event.clientY);
            const target = this.#findPortAtWorld(world, drag.port.fullId);
            drag.currentWorldX = world.x;
            drag.currentWorldY = world.y;
            drag.hoverPortId = target?.fullId || "";
            this.#applyPortHighlights(drag.port.fullId, drag.hoverPortId);
            this.#drawConnectionPreview();
            const check = target ? this.#connectionForPorts(drag.port, target) : { ok: false };
            this.#emit("connectionpreview", { port: drag.port, target, ok: check.ok, reason: check.reason });
            return;
        }

        if (drag.kind === "child-link") {
            const world = this.#clientToWorld(event.clientX, event.clientY);
            const target = this.#findExecutionPortAtWorld(world, `${drag.nodeId}:${drag.portKind}`);
            drag.currentWorldX = world.x;
            drag.currentWorldY = world.y;
            drag.hoverPortId = target?.key || "";
            this.#applyExecutionPortHighlights(`${drag.nodeId}:${drag.portKind}`, drag.hoverPortId);
            this.#drawConnectionPreview();
            return;
        }

        if (drag.kind === "marquee") {
            const world = this.#clientToWorld(event.clientX, event.clientY);
            drag.currentWorldX = world.x;
            drag.currentWorldY = world.y;
            const ids = new Set(drag.baseSelection || []);
            for (const nodeId of this.#nodeIdsInRect(drag.startWorldX, drag.startWorldY, drag.currentWorldX, drag.currentWorldY)) ids.add(nodeId);
            this.#selectedNodeIds = ids;
            this.selectedNodeId = [...ids].at(-1) || "";
            this.selectedEdgeId = "";
            this.#applySelection();
            this.#drawSelectionBox();
            return;
        }

        if (!drag.moved && Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) <= 3) return;
        drag.moved = true;
        const world = this.#clientToWorld(event.clientX, event.clientY);
        const delta = {
            x: world.x - drag.startWorldX,
            y: world.y - drag.startWorldY
        };
        const draggedPositions = {};
        for (const nodeId of drag.nodeIds || [drag.nodeId]) {
            const start = drag.startPositions?.get(nodeId) || { x: drag.startX, y: drag.startY };
            const point = { x: start.x + delta.x, y: start.y + delta.y };
            this.#positions.set(nodeId, point);
            this.#nodePositions.set(nodeId, point);
            this.#nodeViews.get(nodeId)?.position.set(point.x, point.y);
            draggedPositions[nodeId] = point;
            this.#emit("nodedrag", { nodeId, position: point });
        }
        this.#redrawEdges();
        this.#placePortReferences();
        if ((drag.nodeIds || []).length > 1) this.#emit("nodesdrag", { nodeIds: drag.nodeIds, positions: draggedPositions });
    };

    /** @param {PointerEvent} event */
    #handleWindowPointerUp = (event) => {
        const drag = this.#drag;
        if (drag?.pointerId != null && event.pointerId !== drag.pointerId) return;
        if (drag?.kind === "child-reorder") {
            const point = event.type === "pointerup" ? this.#childReorderPoint(drag, event) : null;
            const slot = this.#childReorderSlot(drag, point);
            this.#cancelChildReorder();
            if (slot >= 0) this.moveChild(drag.parentId, drag.nodeId, slot);
            return;
        }
        if (drag?.kind === "connect") {
            this.#finishConnectionDrag(event, drag);
            return;
        }
        if (drag?.kind === "child-link") {
            this.#finishChildLinkDrag(event, drag);
            return;
        }
        if (drag?.kind === "marquee") {
            this.#selectionBox.clear();
            this.#drag = null;
            this.#unbindWindowDrag();
            this.#emitSelectionChange();
            return;
        }
        this.#drag = null;
        this.#unbindWindowDrag();
        if (drag?.kind === "node" && drag.moved) {
            this.#suppressNodeTapUntil = performance.now() + 250;
            const before = this.#historySnapshot();
            for (const [id, point] of drag.startPositions) before.positions.set(id, point);
            if (event.type === "pointercancel" || this.readonly) {
                this.#nodePositions = before.positions;
                this.render();
                return;
            }
            if (samePositions(before.positions, this.#positionSnapshot())) return;
            this.#recordHistory(before);
            this.#storePositions(drag.nodeIds);
            this.#emit("treechange", { tree: this.tree, reason: "move-node" });
        }
    };

    /** @param {BehaviorTreeNode} node */
    #referenceFor(node) {
        return this.#nodeReferences.get(node.id) || node.reference;
    }

    /** @param {KeyboardEvent} event */
    #handleCanvasKey = event => {
        if (event.key !== "Enter" || event.repeat || this.#drag || this.#selectedNodeIds.size !== 1) return;
        const node = this.#normalized.nodesById.get(this.selectedNodeId);
        const reference = this.#referenceFor(node);
        if (!reference || !(reference.openable ?? !reference.dynamic)) return;
        event.preventDefault();
        this.activateNode(node.id);
    };

    #bindInput() {
        if (!this.app) return;
        this.app.stage.eventMode = "static";
        this.app.stage.on("pointerdown", this.#handleStagePointerDown);
        this.app.canvas.addEventListener("wheel", this.#handleWheel, { passive: false });
        this.app.canvas.addEventListener("keydown", this.#handleCanvasKey);
    }

    #unbindInput() {
        this.#unbindWindowDrag();
        this.app?.stage?.off?.("pointerdown", this.#handleStagePointerDown);
        this.app?.canvas?.removeEventListener?.("wheel", this.#handleWheel);
        this.app?.canvas?.removeEventListener?.("keydown", this.#handleCanvasKey);
    }

    #bindAnimations() {
        this.app?.ticker?.add?.(this.#tickAnimations);
    }

    #unbindAnimations() {
        this.app?.ticker?.remove?.(this.#tickAnimations);
    }

    /**
     * @param {string} parentId
     * @param {string} childId
     * @param {string} status
     */
    #isExecutionFlowEdge(parentId, childId, status) {
        const explicitFlow = this.#executionFlowEdgeIds.size > 0 || this.#executionFlowNodeIds.size > 0;
        if (this.#executionFlowEdgeIds.has(childEdgeId(parentId, childId))) return true;
        if (this.#executionFlowNodeIds.has(childId)) return true;
        return !explicitFlow && status === "running";
    }

    /** @param {BehaviorTreeNode} node @param {Container} view */
    #prepareNodeAnimation(node, view) {
        const animation = this.theme.canvas.animation || {};
        const status = normalizeStatus(node.status);
        const bg = view.getChildByLabel("node-background");
        if (bg instanceof Graphics && status === "running") this.#runningNodeBackgrounds.set(node.id, bg);
        if (!animation.enabled) return;
        const shouldEnter = animation.enterOnMount || this.#hasRenderedScene;
        if (!shouldEnter || this.#knownNodeIds.has(node.id)) return;
        const scale = Number(animation.enterScale ?? 0.96);
        view.alpha = 0;
        view.scale.set(scale);
        this.#entranceAnimations.set(node.id, {
            view,
            elapsedMs: 0,
            durationMs: Math.max(1, Number(animation.enterDurationMs ?? 160)),
            startScale: scale
        });
    }

    #tickAnimations = (ticker) => {
        const animation = this.theme.canvas.animation || {};
        if (!animation.enabled) return;
        const deltaMS = Number(ticker?.deltaMS ?? 16.67);

        const entering = this.#entranceAnimations.size;
        for (const [nodeId, item] of this.#entranceAnimations) {
            item.elapsedMs += deltaMS;
            const progress = clamp(item.elapsedMs / item.durationMs, 0, 1);
            const eased = 1 - ((1 - progress) ** 3);
            item.view.alpha = eased;
            item.view.scale.set(item.startScale + ((1 - item.startScale) * eased));
            if (progress >= 1) {
                item.view.alpha = 1;
                item.view.scale.set(1);
                this.#entranceAnimations.delete(nodeId);
            }
        }

        if (entering) this.#placePortReferences();
        this.#animationTimeMs += deltaMS;
        if (animation.runningPulse) {
            const duration = Math.max(1, Number(animation.pulseDurationMs ?? 1100));
            const wave = (Math.sin((this.#animationTimeMs / duration) * Math.PI * 2) + 1) / 2;
            const nodeAlpha = lerp(Number(animation.runningNodeMinAlpha ?? 0.9), Number(animation.runningNodeMaxAlpha ?? 1), wave);
            const edgeAlpha = lerp(Number(animation.runningEdgeMinAlpha ?? 0.78), Number(animation.runningEdgeMaxAlpha ?? 1), wave);
            for (const bg of this.#runningNodeBackgrounds.values()) bg.alpha = nodeAlpha;
            for (const edge of this.#runningEdgeViews) edge.alpha = edgeAlpha;
        }

        if (!animation.executionFlow) return;
        const flowDuration = Math.max(1, Number(animation.flowDurationMs ?? 900));
        const flowPhase = (this.#animationTimeMs % flowDuration) / flowDuration;
        const trailSteps = Math.max(1, Math.trunc(Number(animation.flowTrailSteps ?? 7)));
        const trailLength = Math.max(0, Math.min(0.95, Number(animation.flowTrailLength ?? 0.2)));
        for (const item of this.#flowEdgeViews) {
            item.view.clear();
            for (let index = trailSteps - 1; index >= 0; index -= 1) {
                const trailOffset = trailSteps <= 1 ? 0 : (trailLength * (index / (trailSteps - 1)));
                const t = (flowPhase - trailOffset + 1) % 1;
                const point = cubicBezierPoint(item.path, t);
                const alpha = item.alpha * (1 - (index / (trailSteps + 1)));
                const radius = item.radius * (1 - (index / ((trailSteps + 1) * 1.8)));
                item.view.circle(point.x, point.y, radius);
                item.view.fill({ color: item.color, alpha });
            }
        }
    };

    #focusCanvas() {
        this.app?.canvas?.focus?.({ preventScroll: true });
    }

    #bindWindowDrag() {
        window.addEventListener("pointermove", this.#handleWindowPointerMove);
        window.addEventListener("pointerup", this.#handleWindowPointerUp);
        window.addEventListener("pointercancel", this.#handleWindowPointerUp);
        window.addEventListener("keydown", this.#handleDragKey);
    }

    #unbindWindowDrag() {
        window.removeEventListener("pointermove", this.#handleWindowPointerMove);
        window.removeEventListener("pointerup", this.#handleWindowPointerUp);
        window.removeEventListener("pointercancel", this.#handleWindowPointerUp);
        window.removeEventListener("keydown", this.#handleDragKey);
    }

    /** @param {KeyboardEvent} event */
    #handleDragKey = event => {
        if (event.key !== "Escape" || this.#drag?.kind !== "child-reorder") return;
        event.preventDefault();
        this.#cancelChildReorder();
    };

    #redrawEdges() {
        this.#edgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#dataEdgeLayer.removeChildren().forEach(child => child.destroy({ children: true }));
        this.#runningEdgeViews.clear();
        this.#flowEdgeViews.clear();
        this.#drawEdges();
        this.#drawDataEdges();
        this.#drawConnectionPreview();
    }

    /**
     * @param {PointerEvent} event
     * @param {{kind:"connect", pointerId?:number, port:NormalizedBehaviorTreePort, startWorldX:number, startWorldY:number, currentWorldX:number, currentWorldY:number, hoverPortId:string}} drag
     */
    #finishConnectionDrag(event, drag) {
        if (!this.app || !this.#normalized) return;
        const world = this.#clientToWorld(event.clientX, event.clientY);
        const screen = { x: event.clientX, y: event.clientY };
        const target = this.#findPortAtWorld(world, drag.port.fullId);
        const connection = target ? this.#connectionForPorts(drag.port, target) : { ok: false };

        this.#drag = null;
        this.#compatiblePortIds.clear();
        this.#clearConnectionPreview();
        this.#applyPortHighlights("", "");
        this.#unbindWindowDrag();

        if (connection.ok && connection.from && connection.to) {
            if (!this.#hasDataEdge(connection.from, connection.to)) this.#recordHistory();
            const edge = this.#appendDataEdge(connection.from, connection.to);
            this.render();
            this.#emit("portconnect", { edge, from: connection.from, to: connection.to, tree: this.tree });
            this.#emit("treechange", { tree: this.tree, reason: "connect-ports" });
            return;
        }

        if (!target) {
            const portWorld = this.#worldPortAnchor(drag.port.fullId) || { x: drag.startWorldX, y: drag.startWorldY };
            this.#emit("connectionrequest", {
                port: drag.port,
                world,
                portWorld,
                screen,
                suggestions: suggestNodeTypesForPort(this.#normalized, drag.port.fullId)
            });
            return;
        }

        this.#emit("connectioncancel", { port: drag.port });
    }

    /**
     * @param {PointerEvent} event
     * @param {{kind:"child-link", pointerId?:number, nodeId:string, portKind:'parent'|'child', startWorldX:number, startWorldY:number, currentWorldX:number, currentWorldY:number, hoverPortId:string}} drag
     */
    #finishChildLinkDrag(event, drag) {
        if (!this.app || !this.#normalized) return;
        const world = this.#clientToWorld(event.clientX, event.clientY);
        const target = this.#findExecutionPortAtWorld(world, `${drag.nodeId}:${drag.portKind}`);
        const sourceKey = `${drag.nodeId}:${drag.portKind}`;
        const check = target ? this.#childConnectionForExecutionPorts(sourceKey, target.key) : { ok: false };

        this.#drag = null;
        this.#compatibleExecutionPortIds.clear();
        this.#clearConnectionPreview();
        this.#applyExecutionPortHighlights("", "");
        this.#unbindWindowDrag();

        if (check.ok && check.parentId && check.childId) {
            if (check.reparent) this.reparentChild(check.parentId, check.childId);
            else this.linkChild(check.parentId, check.childId);
            return;
        }

        if (!target && drag.portKind === "child") {
            const node = this.#normalized.nodesById.get(drag.nodeId);
            const portWorld = this.#worldExecutionAnchor(sourceKey) || { x: drag.startWorldX, y: drag.startWorldY };
            if (!node) return;
            this.#emit("childconnectionrequest", {
                nodeId: drag.nodeId,
                node,
                portKind: drag.portKind,
                parentId: drag.nodeId,
                world,
                portWorld,
                screen: { x: event.clientX, y: event.clientY },
                suggestions: suggestNodeTypesForChild(this.#normalized, drag.nodeId)
            });
        }
    }

    #drawConnectionPreview() {
        const theme = this.theme.canvas.connectionPreview;
        this.#connectionPreview.clear();
        const drag = this.#drag;
        if (!drag || (drag.kind !== "connect" && drag.kind !== "child-link")) return;
        const isChildLink = drag.kind === "child-link";
        const sourceKey = isChildLink ? `${drag.nodeId}:${drag.portKind}` : drag.port.fullId;
        const start = isChildLink ? this.#worldExecutionAnchor(sourceKey) || { x: drag.startWorldX, y: drag.startWorldY } : this.#worldPortAnchor(sourceKey) || { x: drag.startWorldX, y: drag.startWorldY };
        const end = drag.hoverPortId
            ? (isChildLink ? this.#worldExecutionAnchor(drag.hoverPortId) : this.#worldPortAnchor(drag.hoverPortId))
            : { x: drag.currentWorldX, y: drag.currentWorldY };
        if (!end) return;
        const target = drag.hoverPortId ? (isChildLink ? this.#executionAnchors.get(drag.hoverPortId) : this.#resolvePort(drag.hoverPortId)) : null;
        const check = isChildLink
            ? (target ? this.#childConnectionForExecutionPorts(sourceKey, drag.hoverPortId) : { ok: false })
            : (target ? this.#connectionForPorts(drag.port, /** @type {NormalizedBehaviorTreePort} */ (target)) : { ok: false });
        const color = target ? (check.ok ? toColor(theme.validColor, 0) : toColor(theme.invalidColor, 0)) : toColor(theme.emptyColor, 0);
        const dx = Math.max(theme.curveMinDx, Math.abs(end.x - start.x) * theme.curveFactor);
        this.#connectionPreview.moveTo(start.x, start.y);
        this.#connectionPreview.bezierCurveTo(start.x + dx, start.y, end.x - dx, end.y, end.x, end.y);
        this.#connectionPreview.stroke({ width: theme.width, color, alpha: target ? theme.targetAlpha : theme.emptyAlpha });
    }

    #clearConnectionPreview() {
        this.#connectionPreview.clear();
    }

    #drawSelectionBox() {
        this.#selectionBox.clear();
        const drag = this.#drag;
        if (!drag || drag.kind !== "marquee") return;
        const theme = this.theme.canvas.selectionBox;
        const x = Math.min(drag.startWorldX, drag.currentWorldX);
        const y = Math.min(drag.startWorldY, drag.currentWorldY);
        const width = Math.abs(drag.currentWorldX - drag.startWorldX);
        const height = Math.abs(drag.currentWorldY - drag.startWorldY);
        this.#selectionBox.rect(x, y, width, height);
        this.#selectionBox.fill({ color: toColor(theme.fill, 0), alpha: theme.fillAlpha });
        this.#selectionBox.stroke({ width: theme.strokeWidth / Math.max(0.25, this.#viewport.scale.x || 1), color: toColor(theme.stroke, 0), alpha: theme.strokeAlpha });
    }

    /**
     * @param {number} x1
     * @param {number} y1
     * @param {number} x2
     * @param {number} y2
     */
    #nodeIdsInRect(x1, y1, x2, y2) {
        const left = Math.min(x1, x2);
        const right = Math.max(x1, x2);
        const top = Math.min(y1, y2);
        const bottom = Math.max(y1, y2);
        const ids = [];
        for (const [nodeId, point] of this.#positions) {
            const halfWidth = this.nodeWidth / 2;
            const halfHeight = this.#nodeHeightForNodeId(nodeId) / 2;
            const nodeLeft = point.x - halfWidth;
            const nodeRight = point.x + halfWidth;
            const nodeTop = point.y - halfHeight;
            const nodeBottom = point.y + halfHeight;
            if (nodeRight >= left && nodeLeft <= right && nodeBottom >= top && nodeTop <= bottom) ids.push(nodeId);
        }
        return ids;
    }

    /**
     * Resize the drawing buffer just before the next render, preserving the world center and zoom.
     * Pass null to fit the tree to the new size.
     * @param {number} width @param {number} height @param {BehaviorTreeViewport|null} [viewport]
     * @returns {boolean} Whether a mounted drawing buffer was available.
     */
    resize(width, height, viewport) {
        assertPositiveNumber(width, "width");
        assertPositiveNumber(height, "height");
        const app = this.app;
        if (!app?.renderer) return false;
        width = Math.round(width);
        height = Math.round(height);
        if (width === 0 || height === 0) return false;
        const previous = this.#pendingResize;
        if (!previous && viewport === undefined && width === app.screen.width && height === app.screen.height) return true;

        this.#pendingResize = {width, height, viewport: viewport === undefined ? previous?.viewport : viewport};
        if (app.ticker.started) {
            // Pixi renders at LOW priority; resize the buffer before that render.
            if (!previous) app.ticker.addOnce(this.#applyResize, undefined, UPDATE_PRIORITY.HIGH);
        } else {
            if (previous) app.ticker.remove(this.#applyResize);
            if (this.#applyResize()) app.render();
        }
        return true;
    }

    #applyResize = () => {
        const app = this.app;
        const request = this.#pendingResize;
        this.#pendingResize = null;
        if (!app || !request) return false;
        const {width, height, viewport} = request;
        const changed = app.screen.width !== width || app.screen.height !== height;
        if (!changed && viewport === undefined) return false;

        const camera = viewport === undefined ? (this.#hasFitted ? this.getViewport() : null) : viewport;
        if (changed) {
            app.renderer.resize(width, height);
            app.stage.hitArea = app.screen;
        }
        if (camera) this.setViewport(camera);
        else this.fit();
        return true;
    };

    #resizeToTarget = () => {
        if (!this.resizeTo) return;
        const width = this.resizeTo === window ? window.innerWidth : this.resizeTo.clientWidth;
        const height = this.resizeTo === window ? window.innerHeight : this.resizeTo.clientHeight;
        if (width > 0 && height > 0) this.resize(width, height);
    };

    /**
     * @param {number} clientX
     * @param {number} clientY
     * @returns {BehaviorTreePoint}
     */
    #clientToWorld(clientX, clientY) {
        if (!this.app) return { x: 0, y: 0 };
        const rect = this.app.canvas.getBoundingClientRect();
        return this.#screenToWorld(clientX - rect.left, clientY - rect.top);
    }

    /**
     * @param {number} screenX
     * @param {number} screenY
     * @returns {BehaviorTreePoint}
     */
    #screenToWorld(screenX, screenY) {
        const scale = this.#viewport.scale.x || 1;
        return {
            x: (screenX - this.#viewport.x) / scale,
            y: (screenY - this.#viewport.y) / scale
        };
    }

    /** @param {number} scale */
    #setViewportScale(scale) {
        if (scale === this.#viewport.scale.x) return;
        this.#viewport.scale.set(scale);
        for (const resize of this.#resizeReorderGrips) resize(scale);
    }

    #emitViewportChange() {
        this.#placePortReferences();
        this.#positionPortTooltip();
        this.#emit("viewportchange", {
            x: this.#viewport.x,
            y: this.#viewport.y,
            scale: this.#viewport.scale.x
        });
    }

    #treeBounds() {
        const bounds = new Bounds();
        const halfWidth = this.nodeWidth / 2;
        for (const [nodeId, point] of this.#positions) {
            const halfHeight = this.#nodeHeightForNodeId(nodeId) / 2;
            bounds.addFrame(point.x - halfWidth, point.y - halfHeight, point.x + halfWidth, point.y + halfHeight);
        }
        // Measure the persistent labels in node coordinates, independently of
        // the current zoom, hover state and entrance animations.
        for (const [portId, label] of this.#portLabelViews) {
            if (!this.#hasPersistentPortLabel(portId)) continue;
            const point = this.#positions.get(this.#portAnchors.get(portId).nodeId);
            const local = label.getLocalBounds();
            bounds.addFrame(point.x + local.minX, point.y + local.minY, point.x + local.maxX, point.y + local.maxY);
        }
        if (this.showDataFlow && this.#dataEdgeLayer.children.length) {
            bounds.addBounds(this.#dataEdgeLayer.getLocalBounds());
        }
        return bounds;
    }

    /** @param {BehaviorTreeNode} node */
    #nodeType(node) {
        return this.#normalized?.nodeTypes[node.type || ""] || {};
    }

    /** @param {BehaviorTreeNode} parent @param {string} typeId */
    #canInsertType(parent, typeId) {
        return suggestNodeTypesForChild(this.#normalized, parent.id).some(item => item.typeId === typeId);
    }

    /** @param {BehaviorTreePoint} point @param {string} typeId */
    #insertionTarget(point, typeId) {
        const {nodesById, parentById, childrenById} = this.#normalized;
        const port = this.#findExecutionPortAtWorld(point, "");
        if (port?.kind === "parent") {
            const beforeParent = nodesById.get(parentById.get(port.nodeId));
            if (!beforeParent || this.#nodeChildCapacity(beforeParent)?.max !== Infinity || !this.#canInsertType(beforeParent, typeId)) return null;
            const slot = usesExplicitChildSlots(beforeParent) ? childSlots(this.#normalized, beforeParent.id).get(port.nodeId) :
                childrenById.get(beforeParent.id).indexOf(port.nodeId);
            return {parent: beforeParent, beforeId: port.nodeId, slot};
        }
        const parent = port?.kind === "child" ? nodesById.get(port.nodeId) : nodesById.get(this.#nodeAtInsertionPoint(point));
        if (!parent || !this.#canInsertType(parent, typeId)) return null;
        const capacity = this.#nodeChildCapacity(parent);
        const slot = !usesExplicitChildSlots(parent) ? childrenById.get(parent.id).length :
            capacity.max === Infinity ? Math.max(-1, ...childSlots(this.#normalized, parent.id).values()) + 1 : this.#childLinkSlot(parent);
        return slot === null ? null : {parent, beforeId: "", slot};
    }

    /** @param {BehaviorTreePoint} point */
    #nodeAtInsertionPoint(point) {
        let nearest = Infinity;
        let result = "";
        for (const [id, position] of this.#positions) {
            const dx = (point.x - position.x) / (this.nodeWidth / 2);
            const dy = (point.y - position.y) / (this.#nodeHeightForNodeId(id) / 2);
            const distance = dx * dx + dy * dy;
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1 && distance < nearest) {
                nearest = distance;
                result = id;
            }
        }
        return result;
    }

    /** @param {BehaviorTreeNode} parent @param {string} childId @param {number} slot */
    #positionInsertedChild(parent, childId, slot) {
        const siblings = this.#normalized.childrenById.get(parent.id);
        const slots = usesExplicitChildSlots(parent) ? childSlots(this.#normalized, parent.id) : null;
        const index = slots ? siblings.findIndex(id => slots.get(id) >= slot) : slot;
        if (index < 0 || !this.#positions.has(siblings[index])) return;
        const positions = new Map(this.#positions);
        positions.set(childId, this.#insertionPosition(parent.id));
        const order = [...siblings];
        order.splice(index, 0, childId);
        const moved = reorderBranchPositions(positions, this.#normalized.childrenById, [...siblings, childId], order);
        for (const [id, point] of moved) {
            if (point === positions.get(id)) continue;
            const node = findTreeNode(this.tree, id);
            node.position = point;
            this.#nodePositions.set(id, point);
        }
    }

    /** @param {string} parentId */
    #insertionPosition(parentId) {
        const neighbor = this.#positions.get(this.#normalized.childrenById.get(parentId).at(-1));
        const gap = this.nodeWidth + this.horizontalGap;
        const anchor = neighbor || this.#positions.get(parentId);
        const point = neighbor ? {x: anchor.x + gap, y: anchor.y} :
            {x: anchor.x, y: anchor.y + (this.#nodeHeightForNodeId(parentId) + this.nodeHeight) / 2 + this.verticalGap};
        const occupied = [...this.#positions].filter(([id, other]) =>
            Math.abs(other.y - point.y) < (this.#nodeHeightForNodeId(id) + this.nodeHeight) / 2);
        while (occupied.some(([, other]) => Math.abs(other.x - point.x) < this.nodeWidth)) point.x += gap;
        return point;
    }

    /** @param {BehaviorTreeNode} node */
    #canNodeHaveChildren(node) {
        const type = this.#nodeType(node);
        if (String(node.category || type.category || "").toLowerCase() === "operation") return false;
        const max = type.maxChildren == null ? Number.POSITIVE_INFINITY : Number(type.maxChildren);
        return max !== 0;
    }

    /** @param {BehaviorTreeNode} node */
    #nodeChildCapacity(node) {
        if (!this.#canNodeHaveChildren(node)) return null;
        const type = this.#nodeType(node);
        const rawMax = type.maxChildren == null ? Number.POSITIVE_INFINITY : Number(type.maxChildren);
        const max = Number.isFinite(rawMax) ? Math.max(0, rawMax) : Number.POSITIVE_INFINITY;
        const count = (this.#normalized?.childrenById.get(node.id) || []).length;
        const hasCapacity = !Number.isFinite(max) || count < max;
        let label = "";
        if (Number.isFinite(max)) label = `${count}/${max}`;
        else if (count > 0) label = `${count}+`;
        else label = "0+";
        return { count, max, hasCapacity, label };
    }

    /** @param {BehaviorTreeNode} parent @param {number | undefined} requested */
    #childLinkSlot(parent, requested) {
        if (!usesExplicitChildSlots(parent)) return requested;
        const occupied = new Set(childSlots(this.#normalized, parent.id).values());
        const slot = requested === undefined ? firstFreeChildSlot(occupied) : requested;
        const capacity = this.#nodeChildCapacity(parent);
        return capacity && Number.isInteger(slot) && slot >= 0 && slot < capacity.max && !occupied.has(slot) ? slot : null;
    }

    /** @param {BehaviorTreeNode} node */
    #canNodeReceiveParent(node) {
        const type = this.#nodeType(node);
        if (String(node.category || type.category || "").toLowerCase() === "operation") return false;
        return node.id !== this.#normalized?.rootId;
    }

    /** @param {string} nodeId */
    #nodeHeightForNodeId(nodeId) {
        const node = this.#normalized?.nodesById.get(nodeId);
        return node ? this.#nodeVisualHeight(node) : this.nodeHeight;
    }

    /** @param {string} nodeId */
    #visiblePorts(nodeId) {
        const ports = this.#normalized?.portsByNodeId.get(nodeId);
        if (!ports || !this.#hiddenPorts.size) return ports;
        const visible = port => !this.#hiddenPorts.has(port.fullId);
        return {inputs: ports.inputs.filter(visible), outputs: ports.outputs.filter(visible)};
    }

    /** @param {BehaviorTreeNode} node */
    #nodeVisualHeight(node) {
        const ports = this.#visiblePorts(node.id);
        return nodeVisualHeight(this.nodeHeight, ports, this.compact ? 0 : this.#nodeProperties.get(node.id)?.length || 0);
    }

    /**
     * @param {string | {nodeId?:string, portId?:string, id?:string}} ref
     * @returns {NormalizedBehaviorTreePort | null}
     */
    #resolvePort(ref) {
        if (!this.#normalized) return null;
        if (typeof ref === "string") return this.#normalized.portsById.get(ref) || this.#normalized.portsById.get(ref.replace(".", ":")) || null;
        if (ref && typeof ref === "object") {
            if (ref.id && this.#normalized.portsById.has(ref.id)) return this.#normalized.portsById.get(ref.id) || null;
            const nodeId = String(ref.nodeId || "");
            const portId = String(ref.portId || ref.id || "");
            if (nodeId && portId) return this.#normalized.portsById.get(`${nodeId}:${portId}`) || null;
        }
        return null;
    }

    /**
     * @param {NormalizedBehaviorTreePort} a
     * @param {NormalizedBehaviorTreePort} b
     */
    #connectionForPorts(a, b) {
        if (!this.#normalized) return { ok: false, reason: "tree is not normalized" };
        if (a.fullId === b.fullId) return { ok: false, reason: "same port" };
        const from = a.direction === "output" ? a : b;
        const to = a.direction === "output" ? b : a;
        return canConnect(this.#normalized, from.fullId, to.fullId);
    }

    /** @param {NormalizedBehaviorTreePort} source */
    #compatiblePortsFor(source) {
        const result = new Set();
        if (!this.#normalized) return result;
        const seen = new Set();
        for (const port of this.#normalized.portsById.values()) {
            if (seen.has(port.fullId)) continue;
            seen.add(port.fullId);
            if (this.#connectionForPorts(source, port).ok) result.add(port.fullId);
        }
        return result;
    }

    /**
     * @param {NormalizedBehaviorTreePort} from
     * @param {NormalizedBehaviorTreePort} to
     * @returns {BehaviorTreeEdge}
     */
    #appendDataEdge(from, to) {
        const edges = Array.isArray(this.tree.edges) ? this.tree.edges : [];
        this.tree.edges = edges;
        const existing = edges.find(edge =>
            String(edge.kind || "") === "data" &&
            edge.fromNodeId === from.nodeId &&
            edge.fromPortId === from.id &&
            edge.toNodeId === to.nodeId &&
            edge.toPortId === to.id
        );
        if (existing) return existing;
        const edge = {
            id: `data:${from.nodeId}.${from.id}->${to.nodeId}.${to.id}`,
            kind: "data",
            fromNodeId: from.nodeId,
            fromPortId: from.id,
            toNodeId: to.nodeId,
            toPortId: to.id
        };
        edges.push(edge);
        return edge;
    }

    /**
     * @param {NormalizedBehaviorTreePort} from
     * @param {NormalizedBehaviorTreePort} to
     */
    #hasDataEdge(from, to) {
        const edges = Array.isArray(this.tree.edges) ? this.tree.edges : [];
        return edges.some(edge =>
            String(edge.kind || "") === "data" &&
            edge.fromNodeId === from.nodeId &&
            edge.fromPortId === from.id &&
            edge.toNodeId === to.nodeId &&
            edge.toPortId === to.id
        );
    }

    /** @param {string} edgeId */
    #findTreeDataEdge(edgeId) {
        const key = String(edgeId || "");
        return (this.tree.edges || []).find(edge => String(edge.kind || "") === "data" && dataEdgeId(edge) === key) || null;
    }

    /** @param {string} edgeId */
    #findTreeChildEdge(edgeId) {
        const parsed = parseChildEdgeId(edgeId);
        if (!parsed) return null;
        const explicit = (this.tree.edges || []).find(edge =>
            String(edge.kind || "child") === "child" &&
            String(edge.parentId ?? edge.fromNodeId ?? edge.from ?? "") === parsed.parentId &&
            String(edge.childId ?? edge.toNodeId ?? edge.to ?? "") === parsed.childId
        );
        if (explicit) return explicit;
        const edge = this.#normalized?.childEdges.find(link => link.fromNodeId === parsed.parentId && link.toNodeId === parsed.childId);
        if (!edge) return null;
        return {
            id: edgeId,
            kind: "child",
            parentId: parsed.parentId,
            childId: parsed.childId,
            fromNodeId: parsed.parentId,
            toNodeId: parsed.childId,
            ...(edge.slot === undefined ? {} : { slot: edge.slot })
        };
    }

    /**
     * @param {string} portId
     * @returns {BehaviorTreePoint | null}
     */
    #worldPortAnchor(portId) {
        const anchor = this.#portAnchors.get(portId);
        if (!anchor) return null;
        const nodePosition = this.#positions.get(anchor.nodeId);
        if (!nodePosition) return null;
        return { x: nodePosition.x + anchor.x, y: nodePosition.y + anchor.y };
    }

    /**
     * @param {string} key
     * @returns {BehaviorTreePoint | null}
     */
    #worldExecutionAnchor(key) {
        const anchor = this.#executionAnchors.get(key);
        if (!anchor) return null;
        const nodePosition = this.#positions.get(anchor.nodeId);
        if (!nodePosition) return null;
        return { x: nodePosition.x + anchor.x, y: nodePosition.y + anchor.y };
    }

    /**
     * @param {BehaviorTreePoint} world
     * @param {string} excludePortId
     * @returns {NormalizedBehaviorTreePort | null}
     */
    #findPortAtWorld(world, excludePortId) {
        if (!this.#normalized) return null;
        const tolerance = 14 / Math.max(0.25, this.#viewport.scale.x || 1);
        let best = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        const seen = new Set();
        for (const [portId, anchor] of this.#portAnchors) {
            if (seen.has(anchor.fullId) || anchor.fullId === excludePortId) continue;
            seen.add(anchor.fullId);
            const nodePosition = this.#positions.get(anchor.nodeId);
            if (!nodePosition) continue;
            const dx = (nodePosition.x + anchor.x) - world.x;
            const dy = (nodePosition.y + anchor.y) - world.y;
            const distance = Math.hypot(dx, dy);
            if (distance <= tolerance && distance < bestDistance) {
                bestDistance = distance;
                best = this.#normalized.portsById.get(portId) || this.#normalized.portsById.get(anchor.fullId) || null;
            }
        }
        return best;
    }

    /**
     * @param {BehaviorTreePoint} world
     * @param {string} excludeKey
     * @returns {{key:string,nodeId:string,kind:'parent'|'child'} | null}
     */
    #findExecutionPortAtWorld(world, excludeKey) {
        const tolerance = 14 / Math.max(0.25, this.#viewport.scale.x || 1);
        let best = null;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const [key, anchor] of this.#executionAnchors) {
            if (key === excludeKey) continue;
            const nodePosition = this.#positions.get(anchor.nodeId);
            if (!nodePosition) continue;
            const dx = (nodePosition.x + anchor.x) - world.x;
            const dy = (nodePosition.y + anchor.y) - world.y;
            const distance = Math.hypot(dx, dy);
            if (distance <= tolerance && distance < bestDistance) {
                bestDistance = distance;
                best = { key, nodeId: anchor.nodeId, kind: anchor.kind };
            }
        }
        return best;
    }

    /**
     * @param {string} sourcePortId
     * @param {string} hoverPortId
     */
    #applyPortHighlights(sourcePortId, hoverPortId) {
        if (!this.#normalized) return;
        for (const [portId, view] of this.#portViews) {
            const port = this.#normalized.portsById.get(portId);
            if (!port) continue;
            let state = "normal";
            if (port.fullId === sourcePortId) state = "source";
            else if (port.fullId === hoverPortId) state = this.#compatiblePortIds.has(port.fullId) ? "hover" : "invalid";
            else if (this.#compatiblePortIds.has(port.fullId)) state = "compatible";
            drawPort(view, port, /** @type {any} */ (state), this.theme.drawing);
        }
        this.#syncPortLabels();
    }

    #syncPortLabels() {
        const drag = this.#drag;
        const source = drag && drag.kind === "connect" ? drag.port.fullId : "";
        this.#dataEdgeLayer.visible = this.showDataFlow;
        this.#portReferenceLayer.visible = this.showDataFlow && !source;
        for (const [portId, label] of this.#portLabelViews) {
            label.visible = source
                ? portId === source || this.#compatiblePortIds.has(portId)
                : this.#hasPersistentPortLabel(portId) && portId !== this.#hoveredPortId;
        }
        this.#updatePortTooltip();
    }

    /** @param {string} portId */
    #hasPersistentPortLabel(portId) {
        return this.showDataFlow && !this.compact && !this.#portReferences.has(portId) &&
            this.#connectedPortIds.has(portId);
    }

    #updatePortTooltip() {
        const port = this.#normalized?.portsById.get(this.#hoveredPortId);
        this.#portTooltip.visible = Boolean(port) && !this.#drag;
        if (!this.#portTooltip.visible) return;
        const theme = this.theme.nodeView;
        const style = theme.portLabel;
        const label = String(port.label || port.name || port.id);
        const description = port.dataTypeLabel + (port.unit ? ` · ${port.unit}` : "");
        this.#portTooltipText.text = `${label}\n${description}`;
        this.#portTooltipText.style = {
            fontFamily: theme.fontFamily,
            fontSize: 13,
            fill: toColor(style.fill, 0),
            wordWrap: true,
            breakWords: true,
            wordWrapWidth: Math.max(40, Math.min(300, this.app.screen.width - 24))
        };
        this.#portTooltipText.position.set(8, 6);
        this.#portTooltipBackground.clear();
        this.#portTooltipBackground.roundRect(0, 0, this.#portTooltipText.width + 16,
            this.#portTooltipText.height + 12, style.radius);
        this.#portTooltipBackground.fill({color: toColor(style.background, 0), alpha: 1});
        this.#portTooltipBackground.stroke({width: 1, color: toColor(portColor(port.dataType), 0)});
        this.#positionPortTooltip();
    }

    #positionPortTooltip() {
        if (!this.#portTooltip.visible) return;
        const anchor = this.#portAnchors.get(this.#hoveredPortId);
        const node = anchor && this.#nodeViews.get(anchor.nodeId);
        if (!node) {
            this.#portTooltip.visible = false;
            return;
        }
        const {x: offsetX, y: offsetY, scale: {x: zoom}} = this.#viewport;
        const x = offsetX + (node.x + anchor.x * node.scale.x) * zoom;
        const y = offsetY + (node.y + anchor.y * node.scale.y) * zoom;
        const width = this.#portTooltipText.width + 16;
        const height = this.#portTooltipText.height + 12;
        const desiredX = anchor.direction === "input" ? x - width - 12 : x + 12;
        this.#portTooltip.position.set(
            clamp(desiredX, 4, Math.max(4, this.app.screen.width - width - 4)),
            clamp(y - height - 8, 4, Math.max(4, this.app.screen.height - height - 4))
        );
    }

    /**
     * @param {string} sourceKey
     * @param {string} hoverKey
     */
    #applyExecutionPortHighlights(sourceKey, hoverKey) {
        for (const [key, view] of this.#executionPortViews) {
            const anchor = this.#executionAnchors.get(key);
            if (!anchor) continue;
            let state = anchor.state || "normal";
            if (key === sourceKey) state = "source";
            else if (key === hoverKey) state = this.#compatibleExecutionPortIds.has(key) ? "hover" : "invalid";
            else if (this.#compatibleExecutionPortIds.has(key)) state = "compatible";
            drawExecutionPort(view, anchor.kind, /** @type {any} */ (state), this.theme.drawing);
        }
    }

    /**
     * @param {string} nodeId
     * @param {'parent'|'child'} kind
     */
    #compatibleExecutionPortsFor(nodeId, kind) {
        const result = new Set();
        for (const [key, anchor] of this.#executionAnchors) {
            if (anchor.nodeId === nodeId || anchor.kind === kind) continue;
            if (this.#childConnectionForExecutionPorts(`${nodeId}:${kind}`, key).ok) result.add(key);
        }
        return result;
    }

    /**
     * @param {string} sourceKey
     * @param {string} targetKey
     * @returns {{ok:boolean,reason?:string,parentId?:string,childId?:string,reparent?:boolean}}
     */
    #childConnectionForExecutionPorts(sourceKey, targetKey) {
        if (!this.#normalized) return { ok: false, reason: "tree is not normalized" };
        const source = this.#executionAnchors.get(sourceKey);
        const target = this.#executionAnchors.get(targetKey);
        if (!source || !target) return { ok: false, reason: "missing execution port" };
        if (source.kind === target.kind) return { ok: false, reason: "execution ports have same direction" };
        const parentId = source.kind === "child" ? source.nodeId : target.nodeId;
        const childId = source.kind === "child" ? target.nodeId : source.nodeId;
        const existingParent = this.#normalized.parentById.get(childId);
        const check = existingParent && existingParent !== parentId
            ? canReparentChild(this.#normalized, parentId, childId)
            : canLinkChild(this.#normalized, parentId, childId);
        return check.ok ? { ok: true, parentId, childId, reparent: existingParent && existingParent !== parentId } : { ok: false, reason: check.reason, parentId, childId };
    }

    /**
     * @template {keyof BehaviorTreeCanvasEvents} K
     * @param {K} eventName
     * @param {BehaviorTreeCanvasEvents[K]} detail
     */
    #emit(eventName, detail) {
        for (const handler of this.#listeners.get(String(eventName)) || []) handler(detail);
    }

    /** @param {Iterable<string>} ids */
    #storePositions(ids) {
        for (const id of ids) {
            const node = findTreeNode(this.tree, id);
            if (!node) continue;
            node.position = { ...this.#positions.get(id) };
            const normalized = this.#normalized.nodesById.get(id);
            if (normalized) normalized.position = node.position;
        }
    }

    /** @param {HistorySnapshot} [snapshot] */
    #recordHistory(snapshot = this.#historySnapshot()) {
        this.#undoStack.push(snapshot);
        if (this.#undoStack.length > this.historyLimit) this.#undoStack.shift();
        this.#redoStack = [];
        this.#emitHistoryChange();
    }

    /** @returns {HistorySnapshot} */
    #historySnapshot() {
        return { tree: cloneTree(this.tree), positions: this.#positionSnapshot() };
    }

    #positionSnapshot() {
        return new Map([...this.#nodePositions, ...this.#positions].map(([id, point]) => [id, {...point}]));
    }

    #emitHistoryChange() {
        this.#emit("historychange", { canUndo: this.canUndo(), canRedo: this.canRedo() });
    }

    /** @type {HTMLElement} */
    target;
    /** @type {Application | null} */
    app = null;
    /** @type {BehaviorTreeModel} */
    tree;
    /** @type {Record<string, BehaviorTreeNodeType>} */
    nodeTypes;
    /** @type {Record<string, any>} */
    theme;
    width;
    height;
    background;
    backgroundAlpha;
    /** @type {HTMLElement|Window|false} */
    resizeTo;
    readonly;
    reorderChildren;
    showGrid;
    showDataFlow;
    compact;
    nodeWidth;
    nodeHeight;
    horizontalGap;
    verticalGap;
    minZoom;
    maxZoom;
    historyLimit;
    selectedNodeId = "";
    selectedEdgeId = "";
    /** @type {Set<string>} */
    #selectedNodeIds = new Set();
    #suppressNodeTapUntil = 0;

    /** @type {Container} */
    #viewport = new Container();
    /** @type {Graphics} */
    #gridLayer = new Graphics();
    /** @type {Container} */
    #edgeLayer = new Container();
    #dataEdgeLayer = new Container({label: "data-edges"});
    /** @type {Container} */
    #nodeLayer = new Container();
    #portTooltip = new Container({label: "port-tooltip", eventMode: "none", visible: false});
    #portTooltipBackground = new Graphics();
    #portTooltipText = new Text({text: ""});
    #portReferenceLayer = new Container({label: "port-references", sortableChildren: true});
    /** @type {Map<string, ReturnType<typeof createPortReference>>} */
    #portReferences = new Map();
    /** @type {Container} */
    #overlayLayer = new Container();
    /** @type {Graphics} */
    #connectionPreview = new Graphics();
    /** @type {Graphics} */
    #selectionBox = new Graphics();
    #childReorderPreview = new Graphics();
    #childReorderLabel = createStepLabel();
    #childReorderGhost = new Container({label: "child-reorder-ghost", eventMode: "none", visible: false});
    #childReorderGhostBackground = new Graphics();
    #childReorderGhostLabel = createStepLabel();
    /** @type {Map<string, Container>} */
    #nodeViews = new Map();
    /** @type {Array<(scale:number) => void>} */
    #resizeReorderGrips = [];
    /** @type {Set<string>} */
    #knownNodeIds = new Set();
    #hasRenderedScene = false;
    #animationTimeMs = 0;
    /** @type {Map<string, {view:Container,elapsedMs:number,durationMs:number,startScale:number}>} */
    #entranceAnimations = new Map();
    /** @type {Map<string, Graphics>} */
    #runningNodeBackgrounds = new Map();
    /** @type {Set<Graphics>} */
    #runningEdgeViews = new Set();
    /** @type {Set<{view:Graphics,path:{x1:number,y1:number,c1x:number,c1y:number,c2x:number,c2y:number,x2:number,y2:number},color:number,alpha:number,radius:number}>} */
    #flowEdgeViews = new Set();
    /** @type {Set<string>} */
    #executionFlowNodeIds = new Set();
    /** @type {Set<string>} */
    #executionFlowEdgeIds = new Set();
    /** @type {Map<string, Graphics>} */
    #portViews = new Map();
    /** @type {Map<string, import('pixi.js').Container>} */
    #portLabelViews = new Map();
    /** @type {Set<string>} */
    #connectedPortIds = new Set();
    #hoveredPortId = "";
    #lastTapNodeId = "";
    #lastTapAt = 0;
    /** @type {Map<string, {x:number,y:number,direction:'input'|'output',dataType:string,nodeId:string,portId:string,fullId:string}>} */
    #portAnchors = new Map();
    /** @type {Map<string, Graphics>} */
    #executionPortViews = new Map();
    /** @type {Map<string, {x:number,y:number,kind:'parent'|'child',nodeId:string,state?:'normal'|'available'|'full'}>} */
    #executionAnchors = new Map();
    /** @type {Map<string, BehaviorTreePoint>} */
    #positions = new Map();
    /** @type {Map<string, BehaviorTreePoint>} */
    #nodePositions = new Map();
    /** @type {NormalizedBehaviorTree | null} */
    #normalized = null;
    #hiddenPorts = new Set();
    #nodeReferences = new Map();
    /** @type {Map<string, import("./core.js").BehaviorTreeNodeProperty[]>} */
    #nodeProperties = new Map();
    /** @type {import('./core.js').BehaviorTreeDiagnostic[]} */
    #diagnostics = [];
    /** @type {Map<string, 'error'|'warning'>} */
    #diagnosticsByNodeId = new Map();
    /** @type {ResizeObserver | null} */
    #resizeObserver = null;
    /** @type {{width:number,height:number,viewport:BehaviorTreeViewport|null|undefined}|null} */
    #pendingResize = null;
    /** @type {Map<string, Set<(event:any) => void>>} */
    #listeners = new Map();
    /** @type {Set<string>} */
    #compatiblePortIds = new Set();
    /** @type {Set<string>} */
    #compatibleExecutionPortIds = new Set();
    /** @type {HistorySnapshot[]} */
    #undoStack = [];
    /** @type {HistorySnapshot[]} */
    #redoStack = [];
    /** @type {null | (ChildReorderDrag | {kind:"pan", pointerId?:number, startClientX:number, startClientY:number, startX:number, startY:number} | {kind:"node", nodeId:string, nodeIds:string[], startPositions:Map<string, BehaviorTreePoint>, pointerId?:number, startClientX:number, startClientY:number, startWorldX:number, startWorldY:number, startX:number, startY:number, moved?:boolean} | {kind:"connect", pointerId?:number, port:NormalizedBehaviorTreePort, startWorldX:number, startWorldY:number, currentWorldX:number, currentWorldY:number, hoverPortId:string} | {kind:"child-link", pointerId?:number, nodeId:string, portKind:'parent'|'child', startWorldX:number, startWorldY:number, currentWorldX:number, currentWorldY:number, hoverPortId:string} | {kind:"marquee", pointerId?:number, startWorldX:number, startWorldY:number, currentWorldX:number, currentWorldY:number, baseSelection:Set<string>})} */
    #drag = null;
    /** @type {BehaviorTreeViewport|null|undefined} */
    #initialViewport;
    #hasFitted = false;
    #forceArrange = false;
}

function createStepLabel() {
    const text = new Text({ text: "", style: { fontSize: 13, fontWeight: "700" } });
    text.anchor.set(0.5);
    text.visible = false;
    return text;
}

/** @param {Pick<BehaviorTreeEdge, 'id'|'fromNodeId'|'fromPortId'|'toNodeId'|'toPortId'>} edge */
function dataEdgeId(edge) {
    const from = edge.fromNodeId && edge.fromPortId ? `${edge.fromNodeId}.${edge.fromPortId}` : String(edge.from || "");
    const to = edge.toNodeId && edge.toPortId ? `${edge.toNodeId}.${edge.toPortId}` : String(edge.to || "");
    return String(edge.id || `data:${from}->${to}`);
}

/**
 * @param {string} parentId
 * @param {string} childId
 */
function childEdgeId(parentId, childId) {
    return `child:${parentId}->${childId}`;
}

/** @param {string} edgeId */
function isChildEdgeId(edgeId) {
    return String(edgeId || "").startsWith("child:");
}

/** @param {any} event */
function hasSelectionModifier(event) {
    const source = event?.nativeEvent || event?.originalEvent || event;
    return source?.shiftKey === true || source?.ctrlKey === true || source?.metaKey === true;
}

/** @param {string} edgeId */
function parseChildEdgeId(edgeId) {
    const match = String(edgeId || "").match(/^child:(.+)->(.+)$/);
    if (!match) return null;
    return { parentId: match[1], childId: match[2] };
}

/**
 * @param {number} slot
 * @param {number} childCount
 */
function clampChildSlot(slot, childCount) {
    if (!Number.isFinite(slot)) return childCount - 1;
    return Math.max(0, Math.min(childCount - 1, Math.trunc(slot)));
}

function lerp(a, b, t) {
    return a + ((b - a) * t);
}

function cubicBezierPoint(path, t) {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    return {
        x: (mt2 * mt * path.x1) + (3 * mt2 * t * path.c1x) + (3 * mt * t2 * path.c2x) + (t2 * t * path.x2),
        y: (mt2 * mt * path.y1) + (3 * mt2 * t * path.c1y) + (3 * mt * t2 * path.c2y) + (t2 * t * path.y2)
    };
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {string} nodeId
 * @returns {BehaviorTreeNode | null}
 */
function findTreeNode(tree, nodeId) {
    if (Array.isArray(tree.nodes)) return tree.nodes.find(node => node.id === nodeId) || null;
    if (tree.nodes && typeof tree.nodes === "object") return /** @type {BehaviorTreeNode | null} */ (tree.nodes[nodeId] || null);
    return null;
}

/** @param {BehaviorTreeNode} node */
function normalizeCreatedNode(node) {
    return {
        ...(node && typeof node === "object" ? node : {}),
        id: String(node?.id || "")
    };
}

/** @param {Map<string, BehaviorTreePoint>} before @param {Map<string, BehaviorTreePoint>} after */
function samePositions(before, after) {
    if (before.size !== after.size) return false;
    for (const [id, point] of before) {
        const next = after.get(id);
        if (!next || point.x !== next.x || point.y !== next.y) return false;
    }
    return true;
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {BehaviorTreeNode} node
 */
function addTreeNode(tree, node) {
    if (!node.id || findTreeNode(tree, node.id)) return false;
    if (Array.isArray(tree.nodes)) {
        tree.nodes.push(node);
        return true;
    }
    if (tree.nodes && typeof tree.nodes === "object") {
        tree.nodes[node.id] = node;
        return true;
    }
    tree.nodes = [node];
    return true;
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {NormalizedBehaviorTree} normalized
 * @param {string} nodeId
 */
function removeTreeNode(tree, normalized, nodeId) {
    let removed = false;
    if (Array.isArray(tree.nodes)) {
        const before = tree.nodes.length;
        tree.nodes = tree.nodes.filter(node => node.id !== nodeId);
        removed = tree.nodes.length !== before;
        for (const node of tree.nodes) cleanupNodeLinks(node, normalized, nodeId);
    } else if (tree.nodes && typeof tree.nodes === "object" && tree.nodes[nodeId]) {
        delete tree.nodes[nodeId];
        removed = true;
        for (const node of Object.values(tree.nodes)) cleanupNodeLinks(node, normalized, nodeId);
    }

    if (!removed) return false;
    if (tree.rootId === nodeId) tree.rootId = null;
    if (Array.isArray(tree.edges)) tree.edges = tree.edges.filter(edge => !edgeReferencesNode(edge, nodeId));
    return true;
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {NormalizedBehaviorTree} normalized
 * @param {string} parentId
 * @param {string} childId
 * @param {number | undefined} slot
 * @param {boolean} [insert]
 */
function addTreeChildLink(tree, normalized, parentId, childId, slot, insert = false) {
    const parent = findTreeNode(tree, parentId);
    const child = findTreeNode(tree, childId);
    if (!parent || !child) return;
    const children = Array.isArray(parent.children) ? parent.children : [];
    if (usesExplicitChildSlots(parent)) {
        const slots = childSlots(normalized, parentId);
        if (insert) {
            for (const [id, position] of slots) if (position >= slot) slots.set(id, position + 1);
            syncChildEdgeSlots(tree, parentId, slots);
        }
        slots.set(childId, slot);
        parent.children = positionedChildRefs(children, slots);
    } else {
        if (Number.isInteger(slot) && slot >= 0 && slot < children.length) children.splice(slot, 0, childId);
        else children.push(childId);
        parent.children = children;
    }
    delete child.parentId;
    if (Array.isArray(tree.edges)) {
        tree.edges = tree.edges.filter(edge =>
            String(edge.kind || "child") !== "child" ||
            !(
                String(edge.parentId ?? edge.fromNodeId ?? edge.from ?? "") === parentId &&
                String(edge.childId ?? edge.toNodeId ?? edge.to ?? "") === childId
            )
        );
    }
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {NormalizedBehaviorTree | null} normalized
 * @param {string} parentId
 * @param {string} childId
 */
function removeTreeChildLink(tree, normalized, parentId, childId) {
    const parent = findTreeNode(tree, parentId);
    const child = findTreeNode(tree, childId);
    let changed = parent ? removeChildReference(parent, normalized, childId) : false;
    if (child?.parentId === parentId) {
        delete child.parentId;
        changed = true;
    }
    if (Array.isArray(tree.edges)) {
        const before = tree.edges.length;
        tree.edges = tree.edges.filter(edge =>
            String(edge.kind || "child") !== "child" ||
            !(
                String(edge.parentId ?? edge.fromNodeId ?? edge.from ?? "") === parentId &&
                String(edge.childId ?? edge.toNodeId ?? edge.to ?? "") === childId
            )
        );
        changed = tree.edges.length !== before || changed;
    }
    return changed;
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {NormalizedBehaviorTree} normalized
 * @param {string} parentId
 * @param {string} childId
 * @param {number} slot
 * @param {string[]} currentOrder
 */
function moveTreeChild(tree, normalized, parentId, childId, slot, currentOrder) {
    const parent = findTreeNode(tree, parentId);
    if (!parent) return false;
    const without = currentOrder.filter(id => id !== childId);
    if (without.length === currentOrder.length) return false;
    const insertAt = Math.max(0, Math.min(without.length, Math.trunc(slot)));
    const nextOrder = [...without.slice(0, insertAt), childId, ...without.slice(insertAt)];
    if (nextOrder.every((id, index) => id === currentOrder[index])) return false;

    const children = Array.isArray(parent.children) ? parent.children : [];
    const explicit = usesExplicitChildSlots(parent);
    const previousSlots = explicit ? childSlots(normalized, parentId) : null;
    const slotByChild = new Map(nextOrder.map((id, index) => [id, previousSlots?.get(currentOrder[index]) ?? index]));
    if (explicit) {
        parent.children = positionedChildRefs(children, slotByChild);
    } else {
        const refsById = new Map(children.map(ref => [childRefId(ref), ref]));
        parent.children = nextOrder.map(id => refsById.get(id) || id);
    }
    syncChildEdgeSlots(tree, parentId, slotByChild);
    return nextOrder;
}

/**
 * @param {BehaviorTreeModel} tree
 * @param {string} parentId
 * @param {Map<string, number>} slotByChildId
 */
function syncChildEdgeSlots(tree, parentId, slotByChildId) {
    if (!Array.isArray(tree.edges)) return;
    for (const edge of tree.edges) {
        if (String(edge.kind || "child") !== "child") continue;
        const edgeParentId = String(edge.parentId ?? edge.fromNodeId ?? edge.from ?? "");
        const edgeChildId = String(edge.childId ?? edge.toNodeId ?? edge.to ?? "");
        if (edgeParentId !== parentId || !slotByChildId.has(edgeChildId)) continue;
        edge.slot = slotByChildId.get(edgeChildId);
        edge.index = edge.slot;
    }
}

/**
 * @param {BehaviorTreeNode} node
 * @param {NormalizedBehaviorTree} normalized
 * @param {string} deletedNodeId
 */
function cleanupNodeLinks(node, normalized, deletedNodeId) {
    if (node.parentId === deletedNodeId) delete node.parentId;
    removeChildReference(node, normalized, deletedNodeId);
}

/** @param {BehaviorTreeNode} node @param {NormalizedBehaviorTree | null} normalized @param {string} childId */
function removeChildReference(node, normalized, childId) {
    if (!Array.isArray(node.children)) return false;
    const remaining = node.children.filter(ref => childRefId(ref) !== childId);
    if (remaining.length === node.children.length) return false;
    if (usesExplicitChildSlots(node) && normalized) {
        const slots = childSlots(normalized, node.id);
        node.explicitChildSlots = true;
        node.children = remaining.map(ref => {
            const id = childRefId(ref);
            return slots.has(id) ? positionedChildRef(ref, id, slots.get(id)) : ref;
        });
    } else node.children = remaining;
    return true;
}

/** @param {NormalizedBehaviorTree} normalized @param {string} parentId */
function childSlots(normalized, parentId) {
    /** @type {Map<string, number>} */
    const slots = new Map();
    for (const edge of normalized.childEdges) {
        if (edge.fromNodeId === parentId && edge.slot !== undefined) slots.set(edge.toNodeId, edge.slot);
    }
    return slots;
}

/** @param {import('./core.js').BehaviorTreeChildRef[]} refs @param {Map<string, number>} slots */
function positionedChildRefs(refs, slots) {
    const existing = new Map(refs.map(ref => [childRefId(ref), ref]));
    return [...slots].sort(([, left], [, right]) => left - right)
        .map(([id, slot]) => positionedChildRef(existing.get(id), id, slot));
}

/** @param {import('./core.js').BehaviorTreeChildRef | undefined} ref @param {string} id @param {number} slot */
function positionedChildRef(ref, id, slot) {
    if (!ref || typeof ref !== "object") return { nodeId: id, slot };
    const next = { ...ref, slot };
    if (Object.hasOwn(next, "index")) next.index = slot;
    return next;
}

/**
 * @param {import('./core.js').BehaviorTreeChildRef} child
 */
function childRefId(child) {
    if (child && typeof child === "object") return String(child.nodeId ?? child.id ?? "");
    return String(child ?? "");
}

/**
 * @param {BehaviorTreeEdge} edge
 * @param {string} nodeId
 */
function edgeReferencesNode(edge, nodeId) {
    if (edge.fromNodeId === nodeId || edge.toNodeId === nodeId) return true;
    if (edge.parentId === nodeId || edge.childId === nodeId) return true;
    if (edge.from === nodeId || edge.to === nodeId) return true;
    if (String(edge.from || "").split(/[.:]/)[0] === nodeId) return true;
    if (String(edge.to || "").split(/[.:]/)[0] === nodeId) return true;
    return false;
}

/** @param {import('./core.js').BehaviorTreeDiagnostic[]} diagnostics */
function diagnosticsByNodeId(diagnostics) {
    const result = new Map();
    for (const diagnostic of diagnostics) {
        if (!diagnostic.nodeId) continue;
        const current = result.get(diagnostic.nodeId);
        if (current === "error") continue;
        result.set(diagnostic.nodeId, diagnostic.severity === "error" ? "error" : current || "warning");
    }
    return result;
}

/** @param {BehaviorTreeModel} tree */
function cloneTree(tree) {
    if (typeof structuredClone === "function") return structuredClone(tree);
    return JSON.parse(JSON.stringify(tree));
}

function assertTreeModel(value, name) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError(`${name} must be a behavior tree model object`);
    }
    if (value.nodes !== undefined && !Array.isArray(value.nodes) && (typeof value.nodes !== "object" || value.nodes === null)) {
        throw new TypeError(`${name}.nodes must be an array or object map`);
    }
    if (value.edges !== undefined && !Array.isArray(value.edges)) {
        throw new TypeError(`${name}.edges must be an array`);
    }
    if (value.nodeTypes !== undefined) assertPlainObject(value.nodeTypes, `${name}.nodeTypes`);
}

function assertPlainObject(value, name) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError(`${name} must be an object`);
    }
}

function assertArray(value, name) {
    if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
}

function assertBoolean(value, name) {
    if (typeof value !== "boolean") throw new TypeError(`${name} must be a boolean`);
}

function assertPositiveNumber(value, name) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new TypeError(`${name} must be a positive number`);
    }
}

function assertPositiveInteger(value, name) {
    if (!Number.isInteger(value) || value <= 0) {
        throw new TypeError(`${name} must be a positive integer`);
    }
}
