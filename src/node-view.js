import { Container, Graphics, Rectangle, Text } from "pixi.js";
import { drawExecutionPort, drawNodeBackground, drawPort } from "./drawing.js";
import { nodePropertyHeight, nodePropertyRowHeight, nodeVisualHeight, portY } from "./geometry.js";
import { DEFAULT_BEHAVIOR_TREE_THEME, normalizeCategory, normalizeStatus, toColor } from "./theme.js";

/**
 * @import {
 *   BehaviorTreeNode,
 *   BehaviorTreeNodeType,
 *   NormalizedBehaviorTreePort
 * } from './core.js'
 */

/**
 * @param {{
 *   node:BehaviorTreeNode,
 *   reference?:import('./core.js').BehaviorTreeReference,
 *   onOpenReference?:()=>void,
 *   type:BehaviorTreeNodeType,
 *   ports?:{inputs:NormalizedBehaviorTreePort[], outputs:NormalizedBehaviorTreePort[]},
 *   selectedNodeId:string,
 *   selectedNodeIds?:Set<string>,
 *   theme?:Record<string, any>,
 *   readonly:boolean,
 *   compact?:boolean,
 *   properties?:import("./core.js").BehaviorTreeNodeProperty[],
 *   nodeWidth:number,
 *   nodeHeight:number,
 *   canHaveChildren:boolean,
 *   canReceiveParent:boolean,
 *   childCapacity?:{count:number,max:number,hasCapacity:boolean,label:string},
 *   childOrder?:number|null,
 *   onReorderPointerDown?:(event:any) => void,
 *   validationSeverity?:'error'|'warning'|'',
 *   onNodePointerDown:(event:any,node:BehaviorTreeNode) => void,
 *   onNodeTap:(event:any,node:BehaviorTreeNode) => void,
 *   onPortPointerDown:(event:any,port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOver:(port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOut:(port:NormalizedBehaviorTreePort) => void,
 *   onExecutionPortPointerDown:(event:any,node:BehaviorTreeNode,kind:'parent'|'child') => void
 * }} options
 */
export function createNodeView(options) {
    const { node, type, ports, selectedNodeId, readonly, nodeWidth, nodeHeight, reference = node.reference } = options;
    const canOpen = reference && (reference.openable ?? !reference.dynamic);
    const theme = options.theme || DEFAULT_BEHAVIOR_TREE_THEME;
    const viewTheme = theme.nodeView;
    const view = new Container();
    const bg = new Graphics({label: "node-background"});
    const category = normalizeCategory(node.category || type.category);
    const status = normalizeStatus(node.status);
    const accent = toColor(type.color, theme.categoryColor[category]);
    const properties = options.properties || [];
    const height = nodeVisualHeight(nodeHeight, ports, options.compact ? 0 : properties.length);
    const propertyHeight = options.compact ? 0 : nodePropertyHeight(properties.length);
    const headerHeight = height - propertyHeight;
    const headerCenter = -propertyHeight / 2;
    const selected = options.selectedNodeIds?.has(node.id) || node.id === selectedNodeId;

    if (reference) {
        const backing = new Graphics();
        backing.roundRect(-(nodeWidth / 2) + 6, -(height / 2) - 6, nodeWidth, height, theme.drawing.node.radius);
        backing.fill({ color: toColor(theme.drawing.node.fill, 0), alpha: theme.drawing.node.fillAlpha });
        backing.stroke({ width: 1.5, color: accent, alpha: 0.65 });
        view.addChild(backing);
    }

    drawNodeBackground(bg, {
        width: nodeWidth,
        height,
        accent,
        statusColor: theme.statusColor[status],
        selected,
        disabled: status === "disabled",
        validationSeverity: options.validationSeverity
    }, theme.drawing);
    view.addChild(bg);

    const title = reference?.label || (reference?.dynamic ? "Dynamic path" :
        String(node.label || node.name || node.id).replace(/([a-z\d])([A-Z])/g, "$1 $2"));
    const subtitle = reference ? reference.source || (reference.dynamic ? "Dynamic path" : "Referenced tree") :
        String(type.label || node.type || category);
    const repeatedSubtitle = title.replaceAll(" ", "").toLowerCase() === subtitle.toLowerCase();
    const label = new Text({
        label: "node-title",
        text: title,
        style: {
            fontFamily: viewTheme.fontFamily,
            fontSize: viewTheme.label.fontSize,
            fill: toColor(viewTheme.label.fill, 0),
            fontWeight: viewTheme.label.fontWeight,
            align: viewTheme.label.align,
            wordWrap: true,
            breakWords: true,
            wordWrapWidth: nodeWidth - viewTheme.label.wordWrapPadding - (reference ? canOpen ? 56 : 24 : 0),
            lineHeight: viewTheme.label.lineHeight,
            letterSpacing: viewTheme.label.letterSpacing
        }
    });
    label.anchor.set(0.5, 0.5);
    label.resolution = viewTheme.textResolution;

    const typeLabel = new Text({
        text: reference?.source ? subtitle : subtitle.toUpperCase(),
        style: {
            fontFamily: viewTheme.fontFamily,
            fontSize: viewTheme.typeLabel.fontSize,
            fill: toColor(viewTheme.typeLabel.fill, 0),
            fontWeight: viewTheme.typeLabel.fontWeight,
            align: viewTheme.typeLabel.align,
            wordWrap: true,
            breakWords: true,
            wordWrapWidth: nodeWidth - viewTheme.label.wordWrapPadding - (reference ? 22 : 0),
            letterSpacing: viewTheme.typeLabel.letterSpacing
        }
    });
    typeLabel.anchor.set(0.5, 0.5);
    const showSubtitle = !options.compact && !repeatedSubtitle;
    typeLabel.visible = showSubtitle;
    typeLabel.alpha = viewTheme.typeLabel.alpha;
    typeLabel.resolution = viewTheme.textResolution;
    const contentHeight = label.height + (showSubtitle ? typeLabel.height + 4 : 0);
    const textScale = Math.min(1, (headerHeight - 12) / contentHeight);
    label.scale.set(textScale);
    typeLabel.scale.set(textScale);
    if (!showSubtitle) label.y = headerCenter;
    else {
        const centerY = headerCenter + (viewTheme.label.y + viewTheme.typeLabel.y) / 2;
        label.y = centerY - (typeLabel.height + 4) / 2;
        typeLabel.y = centerY + (label.height + 4) / 2;
    }
    if (reference) {
        label.x = canOpen ? -6 : 10;
        typeLabel.x = 10;
        const symbol = new Graphics();
        symbol.position.set(-(nodeWidth / 2) + 30, headerCenter);
        symbol.roundRect(-2, -8, 11, 12, 2);
        symbol.stroke({ width: 1.5, color: accent });
        symbol.roundRect(-8, -3, 11, 12, 2);
        symbol.fill({ color: toColor(theme.drawing.node.fill, 0) });
        symbol.stroke({ width: 1.5, color: accent });
        view.addChild(symbol);
    }

    /** @type {Map<string, {x:number,y:number,direction:'input'|'output',dataType:string,nodeId:string,portId:string,fullId:string}>} */
    const portAnchors = new Map();
    /** @type {Map<string, Graphics>} */
    const portViews = new Map();
    /** @type {Map<string, Container>} */
    const portLabelViews = new Map();
    /** @type {Map<string, {x:number,y:number,kind:'parent'|'child',nodeId:string,state?:'normal'|'available'|'full'}>} */
    const executionAnchors = new Map();
    /** @type {Map<string, Graphics>} */
    const executionViews = new Map();

    view.addChild(label, typeLabel);
    if (propertyHeight) addNodeProperties(view, properties, nodeWidth, height, propertyHeight, viewTheme);
    if (canOpen && options.onOpenReference) {
        addNodeBadge(view, {
            text: "Open", x: nodeWidth / 2 - 9, y: headerCenter - 7, anchorX: 1,
            fill: toColor(viewTheme.portLabel.background, 0), stroke: accent,
            textFill: toColor(viewTheme.portLabel.fill, 0), alpha: 1, onTap: options.onOpenReference
        }, theme);
    }
    addExecutionPorts(view, {
        node,
        height,
        readonly,
        canHaveChildren: options.canHaveChildren,
        canReceiveParent: options.canReceiveParent,
        childCapacity: options.childCapacity,
        theme,
        executionAnchors,
        executionViews,
        onExecutionPortPointerDown: options.onExecutionPortPointerDown
    });
    addPorts(view, {
        nodeId: node.id,
        ports,
        height,
        nodeWidth,
        readonly,
        theme,
        portAnchors,
        portViews,
        portLabelViews,
        onPortPointerDown: options.onPortPointerDown,
        onPortPointerOver: options.onPortPointerOver,
        onPortPointerOut: options.onPortPointerOut
    });
    const reorderGrip = options.onReorderPointerDown ? createReorderGrip({
        order: options.childOrder,
        left: -nodeWidth / 2,
        top: -height / 2,
        theme,
        onPointerDown: options.onReorderPointerDown
    }) : undefined;
    if (reorderGrip) view.addChild(reorderGrip.view);
    addNodeIndicators(view, {
        height,
        nodeWidth,
        childCapacity: options.childCapacity,
        childOrder: reorderGrip ? null : options.childOrder,
        theme
    });

    view.eventMode = "static";
    view.cursor = readonly ? "pointer" : "grab";
    const body = new Rectangle(
        -(nodeWidth / 2) - viewTheme.hitArea.horizontalPadding,
        -(height / 2),
        nodeWidth + (viewTheme.hitArea.horizontalPadding * 2),
        height
    );
    view.hitArea = reorderGrip ? {
        contains: (x, y) => body.contains(x, y) || reorderGrip.contains(x, y)
    } : body;
    view.on("pointerdown", event => options.onNodePointerDown(event, node));
    view.on("pointertap", event => options.onNodeTap(event, node));
    view.on("pointerover", () => { view.alpha = viewTheme.hoverAlpha; });
    view.on("pointerout", () => { view.alpha = viewTheme.normalAlpha; });

    return { view, height, portAnchors, portViews, portLabelViews, executionAnchors, executionViews, reorderGrip };
}

/**
 * @param {Container} view
 * @param {import("./core.js").BehaviorTreeNodeProperty[]} properties
 * @param {number} width
 * @param {number} height
 * @param {number} propertyHeight
 * @param {Record<string, any>} theme
 */
function addNodeProperties(view, properties, width, height, propertyHeight, theme) {
    const inset = 13;
    const availableWidth = width - 2 * inset;
    const top = height / 2 - propertyHeight;
    const content = new Container({label: "node-properties", eventMode: "none"});
    const line = new Graphics();
    line.moveTo(-width / 2 + inset, top);
    line.lineTo(width / 2 - inset, top);
    line.stroke({width: 1, color: toColor(theme.portLabel.stroke, 0), alpha: 0.8});
    content.addChild(line);
    for (const [index, property] of properties.entries()) {
        const y = top + 8 + (index + 0.5) * nodePropertyRowHeight;
        const label = new Text({text: property.label, style: {
            fontFamily: theme.fontFamily, fontSize: theme.portLabel.fontSize,
            fill: toColor(theme.typeLabel.fill, 0)
        }, resolution: theme.textResolution});
        const value = new Text({text: property.value, style: {
            fontFamily: theme.fontFamily, fontSize: theme.portLabel.fontSize,
            fill: toColor(theme.label.fill, 0), fontWeight: theme.portLabel.fontWeight
        }, resolution: theme.textResolution});
        label.anchor.set(0, 0.5);
        value.anchor.set(1, 0.5);
        label.position.set(-width / 2 + inset, y);
        value.position.set(width / 2 - inset, y);
        fitPropertyText(label, availableWidth * 0.46 - 3);
        fitPropertyText(value, availableWidth * 0.54 - 3);
        content.addChild(label, value);
    }
    view.addChild(content);
}

/** @param {Text} text @param {number} width */
function fitPropertyText(text, width) {
    text.text = text.text.replace(/\s+/g, " ");
    if (text.width <= width) return;
    const characters = Array.from(text.text);
    let low = 0;
    let high = characters.length;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        text.text = characters.slice(0, middle).join("") + "…";
        if (text.width <= width) low = middle;
        else high = middle - 1;
    }
    text.text = characters.slice(0, low).join("") + "…";
}

/**
 * @param {Container} view
 * @param {{
 *   nodeId:string,
 *   ports?:{inputs:NormalizedBehaviorTreePort[], outputs:NormalizedBehaviorTreePort[]},
 *   height:number,
 *   nodeWidth:number,
 *   readonly:boolean,
 *   portAnchors:Map<string, {x:number,y:number,direction:'input'|'output',dataType:string,nodeId:string,portId:string,fullId:string}>,
 *   portViews:Map<string, Graphics>,
 *   portLabelViews:Map<string, Container>,
 *   onPortPointerDown:(event:any,port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOver:(port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOut:(port:NormalizedBehaviorTreePort) => void
 * }} options
 */
function addPorts(view, options) {
    if (!options.ports) return;
    addPortGroup(view, { ...options, ports: options.ports.inputs, direction: "input" });
    addPortGroup(view, { ...options, ports: options.ports.outputs, direction: "output" });
}

/**
 * @param {Container} view
 * @param {{
 *   node:BehaviorTreeNode,
 *   height:number,
 *   readonly:boolean,
 *   canHaveChildren:boolean,
 *   canReceiveParent:boolean,
 *   childCapacity?:{count:number,max:number,hasCapacity:boolean,label:string},
 *   theme:Record<string, any>,
 *   executionAnchors:Map<string, {x:number,y:number,kind:'parent'|'child',nodeId:string,state?:'normal'|'available'|'full'}>,
 *   executionViews:Map<string, Graphics>,
 *   onExecutionPortPointerDown:(event:any,node:BehaviorTreeNode,kind:'parent'|'child') => void
 * }} options
 */
function addExecutionPorts(view, options) {
    if (options.canReceiveParent) addExecutionPort(view, options, "parent", 0, -(options.height / 2));
    if (options.canHaveChildren) {
        const childState = options.childCapacity?.hasCapacity === false ? "full" : "available";
        addExecutionPort(view, options, "child", 0, options.height / 2, childState);
    }
}

/**
 * @param {Container} view
 * @param {{
 *   node:BehaviorTreeNode,
 *   readonly:boolean,
 *   theme:Record<string, any>,
 *   executionAnchors:Map<string, {x:number,y:number,kind:'parent'|'child',nodeId:string,state?:'normal'|'available'|'full'}>,
 *   executionViews:Map<string, Graphics>,
 *   onExecutionPortPointerDown:(event:any,node:BehaviorTreeNode,kind:'parent'|'child') => void
 * }} options
 * @param {'parent'|'child'} kind
 * @param {number} x
 * @param {number} y
 * @param {'normal'|'available'|'full'} [state]
 */
function addExecutionPort(view, options, kind, x, y, state = "normal") {
    const key = `${options.node.id}:${kind}`;
    const g = new Graphics();
    drawExecutionPort(g, kind, state, options.theme.drawing);
    g.x = x;
    g.y = y;
    g.eventMode = "static";
    g.cursor = options.readonly || state === "full" ? "default" : "crosshair";
    g.hitArea = centeredHitArea(options.theme.nodeView.executionPortHitArea);
    g.on("pointerdown", event => options.onExecutionPortPointerDown(event, options.node, kind));
    view.addChild(g);
    options.executionAnchors.set(key, { x, y, kind, nodeId: options.node.id, state });
    options.executionViews.set(key, g);
}

/**
 * @param {Container} view
 * @param {{
 *   nodeId:string,
 *   ports:NormalizedBehaviorTreePort[],
 *   direction:'input'|'output',
 *   height:number,
 *   nodeWidth:number,
 *   theme:Record<string, any>,
 *   readonly:boolean,
 *   portAnchors:Map<string, {x:number,y:number,direction:'input'|'output',dataType:string,nodeId:string,portId:string,fullId:string}>,
 *   portViews:Map<string, Graphics>,
 *   portLabelViews:Map<string, Container>,
 *   onPortPointerDown:(event:any,port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOver:(port:NormalizedBehaviorTreePort) => void,
 *   onPortPointerOut:(port:NormalizedBehaviorTreePort) => void
 * }} options
 */
function addPortGroup(view, options) {
    const viewTheme = options.theme.nodeView;
    const { nodeId, ports, direction, height, nodeWidth } = options;
    if (!ports.length) return;
    const x = direction === "input" ? -(nodeWidth / 2) : (nodeWidth / 2);
    const labelAnchor = direction === "input" ? 1 : 0;
    const labelX = direction === "input" ? x - viewTheme.portLabel.gap : x + viewTheme.portLabel.gap;

    for (let index = 0; index < ports.length; index += 1) {
        const port = ports[index];
        const y = portY(index, ports.length, height);
        const g = new Graphics();
        drawPort(g, port, "normal", options.theme.drawing);
        g.x = x;
        g.y = y;
        g.eventMode = "static";
        g.cursor = options.readonly ? "default" : "crosshair";
        g.hitArea = centeredHitArea(viewTheme.dataPortHitArea);
        g.on("pointerdown", event => options.onPortPointerDown(event, port));
        g.on("pointerover", () => options.onPortPointerOver(port));
        g.on("pointerout", () => options.onPortPointerOut(port));
        view.addChild(g);
        options.portAnchors.set(port.fullId, { x, y, direction, dataType: port.dataType, nodeId, portId: port.id, fullId: port.fullId });
        options.portAnchors.set(`${nodeId}:${port.id}`, { x, y, direction, dataType: port.dataType, nodeId, portId: port.id, fullId: port.fullId });
        options.portViews.set(port.fullId, g);

        options.portLabelViews.set(port.fullId, addPortLabel(view, { port, direction, labelAnchor, labelX, y, theme: options.theme }));
    }
}

/**
 * @param {Container} view
 * @param {{port:NormalizedBehaviorTreePort,direction:'input'|'output',labelAnchor:number,labelX:number,y:number,theme:Record<string, any>}} options
 */
function addPortLabel(view, options) {
    const viewTheme = options.theme.nodeView;
    const { port, direction, labelAnchor, labelX, y } = options;
    const labelBg = new Graphics();
    const text = new Text({
        text: String(port.label || port.name || port.id),
        style: {
            fontFamily: viewTheme.fontFamily,
            fontSize: viewTheme.portLabel.fontSize,
            fill: toColor(viewTheme.portLabel.fill, 0),
            fontWeight: viewTheme.portLabel.fontWeight,
            align: direction === "input" ? viewTheme.portLabel.inputAlign : viewTheme.portLabel.outputAlign,
            letterSpacing: viewTheme.portLabel.letterSpacing
        }
    });
    text.anchor.set(labelAnchor, 0.5);
    text.x = labelX;
    text.y = y;
    text.resolution = viewTheme.textResolution;
    const padX = viewTheme.portLabel.paddingX;
    const padY = viewTheme.portLabel.paddingY;
    const bgWidth = Math.ceil(text.width + (padX * 2));
    const bgHeight = Math.ceil(text.height + (padY * 2));
    labelBg.roundRect(
        direction === "input" ? labelX - bgWidth + padX : labelX - padX,
        y - (bgHeight / 2),
        bgWidth,
        bgHeight,
        viewTheme.portLabel.radius
    );
    labelBg.fill({ color: toColor(viewTheme.portLabel.background, 0), alpha: viewTheme.portLabel.backgroundAlpha });
    labelBg.stroke({
        width: viewTheme.portLabel.strokeWidth,
        color: toColor(viewTheme.portLabel.stroke, 0),
        alpha: viewTheme.portLabel.strokeAlpha
    });
    const label = new Container();
    label.visible = false;
    label.eventMode = "none";
    label.addChild(labelBg, text);
    view.addChild(label);
    return label;
}

/**
 * @param {Container} view
 * @param {{
 *   height:number,
 *   nodeWidth:number,
 *   childCapacity?:{count:number,max:number,hasCapacity:boolean,label:string},
 *   childOrder?:number|null,
 *   theme:Record<string, any>
 * }} options
 */
function addNodeIndicators(view, options) {
    const { badge } = options.theme.nodeView;
    if (Number.isFinite(options.childOrder)) {
        const order = badge.childOrder;
        addNodeBadge(view, {
            text: String(options.childOrder),
            x: -(options.nodeWidth / 2) + order.xInset,
            y: -(options.height / 2) + order.yInset,
            fill: order.fill,
            stroke: order.stroke,
            textFill: order.textFill,
            alpha: order.alpha
        }, options.theme);
    }

    if (options.childCapacity?.label) {
        const capacity = badge.childCapacity;
        const hasCapacity = options.childCapacity.hasCapacity;
        addNodeBadge(view, {
            text: options.childCapacity.label,
            x: (options.nodeWidth / 2) - capacity.xInset,
            y: (options.height / 2) - capacity.yInset,
            fill: hasCapacity ? capacity.availableFill : capacity.fullFill,
            stroke: hasCapacity ? capacity.availableStroke : capacity.fullStroke,
            textFill: hasCapacity ? capacity.availableTextFill : capacity.fullTextFill,
            alpha: hasCapacity ? capacity.availableAlpha : capacity.fullAlpha,
            anchorX: capacity.anchorX
        }, options.theme);
    }
}

/**
 * @param {Container} view
 * @param {{
 *   text:string,
 *   x:number,
 *   y:number,
 *   fill:number,
 *   stroke:number,
 *   textFill:number,
 *   alpha:number,
 *   anchorX?:number,
 *   onTap?:()=>void
 * }} options
 * @param {Record<string, any>} theme
 */
function addNodeBadge(view, options, theme) {
    const badge = theme.nodeView.badge;
    const text = new Text({
        text: options.text,
        style: {
            fontFamily: theme.nodeView.fontFamily,
            fontSize: badge.fontSize,
            fill: toColor(options.textFill, 0),
            fontWeight: badge.fontWeight,
            align: badge.align,
            letterSpacing: badge.letterSpacing
        }
    });
    text.anchor.set(0.5, 0.5);
    text.resolution = theme.nodeView.textResolution;

    const width = Math.max(badge.minWidth, Math.ceil(text.width + badge.horizontalPadding));
    const height = badge.height;
    const anchorX = options.anchorX ?? 0.5;
    const bg = new Graphics();
    bg.roundRect(-(width * anchorX), -(height / 2), width, height, badge.radius);
    bg.fill({ color: toColor(options.fill, 0), alpha: options.alpha });
    bg.stroke({ width: badge.strokeWidth, color: toColor(options.stroke, 0), alpha: badge.strokeAlpha });
    bg.position.set(options.x, options.y);
    text.position.set(options.x - (width * (anchorX - 0.5)), options.y);
    if (options.onTap) {
        bg.eventMode = "static";
        bg.cursor = "pointer";
        bg.hitArea = new Rectangle(-width * anchorX - 2, -height / 2 - 5, width + 4, height + 10);
        bg.on("pointerdown", event => event.stopPropagation());
        bg.on("pointertap", event => {
            event.stopPropagation();
            options.onTap();
        });
        text.eventMode = "none";
    }
    view.addChild(bg, text);
}

/** @param {{order:number,left:number,top:number,theme:Record<string, any>,onPointerDown:(event:any) => void}} options */
function createReorderGrip({ order, left, top, theme, onPointerDown }) {
    const { fontFamily, textResolution, badge } = theme.nodeView;
    const colors = badge.childOrder;
    const { minWidth, height, fontSize, hitPadding, zoomFloor } = colors.grip;
    const { selectionBox, background } = theme.canvas;
    const view = new Container({ label: "reorder-grip", eventMode: "static", cursor: "grab", interactiveChildren: false });
    const face = new Graphics();
    const number = new Text({ text: String(order), resolution: textResolution,
        style: { fontFamily, fontSize, fontWeight: badge.fontWeight } });
    const width = Math.max(minWidth, Math.ceil(number.width) + 24);
    const hit = new Rectangle(-hitPadding, -hitPadding, width + hitPadding * 2, height + hitPadding * 2);
    number.anchor.set(0.5, 0.5);
    number.position.set((width + 14) / 2, height / 2);
    view.hitArea = hit;
    view.addChild(face, number);

    /** @param {boolean} hovered */
    const paint = hovered => {
        const ink = toColor(hovered ? background : colors.textFill, 0);
        face.clear();
        face.roundRect(0, 0, width, height, badge.radius);
        face.fill({ color: toColor(hovered ? selectionBox.fill : colors.fill, 0) });
        face.stroke({ color: toColor(hovered ? selectionBox.stroke : colors.stroke, 0), width: hovered ? 1.6 : 1 });
        for (const dy of [-4, 0, 4]) {
            face.circle(8, height / 2 + dy, 1.15);
            face.circle(12, height / 2 + dy, 1.15);
        }
        face.fill({ color: ink });
        number.style.fill = ink;
    };
    paint(false);
    view.on("pointerenter", () => paint(true));
    view.on("pointerleave", () => paint(false));
    view.on("pointerdown", onPointerDown);
    view.on("pointertap", event => event.stopPropagation());

    return {
        view,
        /** @param {number} zoom */
        setZoom(zoom) {
            // Screen-sized during editing. Cap the world size in the overview.
            const unit = 1 / Math.max(zoom, zoomFloor);
            view.scale.set(unit);
            view.position.set(left + (hitPadding + 2) * unit, top - (height + hitPadding + 3) * unit);
        },
        /** @param {number} x @param {number} y */
        contains(x, y) {
            return hit.contains((x - view.x) / view.scale.x, (y - view.y) / view.scale.y);
        }
    };
}

/** @param {number} size */
function centeredHitArea(size) {
    return new Rectangle(-(size / 2), -(size / 2), size, size);
}
