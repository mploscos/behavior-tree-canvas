import { Container, Graphics, Rectangle, Text } from "pixi.js";
import { toColor } from "./theme.js";

/** @typedef {{x:number,y:number}} Point */
/** @typedef {{left:number,right:number,top:number,bottom:number}} Box */

const height = 18;
const compactWidth = 19;
const padding = 3;
const terminalGap = 13;

// References live in screen coordinates. Reserve room for their compact marker.
export const portReferenceFitPadding = {
    x: terminalGap + compactWidth + padding,
    y: height / 2 + padding
};

/**
 * A presentation-only link from a real port to its external label.
 * Geometry is in screen pixels so links can stay legible in the overview.
 *
 * @param {string} label
 * @param {boolean} read
 * @param {Record<string, any>} theme
 * @param {(event:import('pixi.js').FederatedPointerEvent)=>void} onTap
 */
export function createPortReference(label, read, theme, onTap) {
    const {fontFamily, textResolution, portLabel, portReference} = theme.nodeView;
    const ink = toColor(read ? portReference.read : portReference.write, 0);
    const background = toColor(portLabel.background, 0);
    const stroke = toColor(portLabel.stroke, 0);
    const line = new Graphics({eventMode: "none"});
    const terminal = new Container({eventMode: "static", cursor: "pointer", interactiveChildren: false});
    const face = new Graphics();
    const tooltip = new Graphics({eventMode: "none"});
    const operation = new Text({text: read ? "R" : "W", resolution: textResolution,
        style: {fontFamily, fontSize: 10, fontWeight: "700", fill: ink}});
    const name = new Text({text: label, eventMode: "none", resolution: textResolution,
        style: {fontFamily, fontSize: 11, fontWeight: portLabel.fontWeight, fill: toColor(portLabel.fill, 0)}});
    operation.anchor.set(0.5);
    operation.position.set(compactWidth / 2, height / 2);
    name.anchor.set(0, 0.5);

    const fullWidth = Math.ceil(compactWidth + 9 + name.width);
    const hit = new Rectangle(-padding, -padding, compactWidth + padding * 2, height + padding * 2);
    terminal.hitArea = hit;
    terminal.addChild(face, operation);
    // All references share a layer, so later links cannot cover a badge or tooltip.
    terminal.zIndex = 1;
    tooltip.zIndex = 2;
    terminal.on("pointerdown", event => event.stopPropagation());
    terminal.on("pointertap", event => {
        event.stopPropagation();
        onTap(event);
    });

    let faceWidth = 0;
    let hovered = false;
    /** @type {Box} */
    let screenBounds;

    function paintFace() {
        face.clear();
        face.roundRect(0, 0, faceWidth, height, 4);
        face.fill({color: background});
        face.stroke({color: hovered ? ink : stroke, width: 1});
    }

    function showLabel() {
        tooltip.clear();
        const compact = faceWidth === compactWidth;
        name.visible = terminal.visible && (!compact || hovered);
        if (!name.visible) return;
        name.scale.set(1);
        if (!compact) {
            name.position.set(terminal.x + compactWidth + 2, terminal.y + height / 2);
            return;
        }
        const inset = 6;
        const maxWidth = screenBounds.right - screenBounds.left;
        const width = Math.min(maxWidth, Math.ceil(name.width) + inset * 2);
        name.scale.set(Math.min(1, (width - inset * 2) / name.width));
        const x = Math.max(screenBounds.left, Math.min(terminal.x, screenBounds.right - width));
        const top = terminal.y - height - padding;
        const y = top >= screenBounds.top ? top : terminal.y + height + padding;
        tooltip.roundRect(x, y, width, height, 4);
        tooltip.fill({color: background});
        tooltip.stroke({color: ink, width: 1});
        name.position.set(x + inset, y + height / 2);
    }

    terminal.on("pointerenter", () => { hovered = true; paintFace(); showLabel(); });
    terminal.on("pointerleave", () => { hovered = false; paintFace(); showLabel(); });

    return {
        displayObjects: [line, terminal, tooltip, name],
        /** @param {Point} pin @param {Box} body @param {Box[]} obstacles @param {Box} screen @param {number} zoom @param {boolean} compact */
        place(pin, body, obstacles, screen, zoom, compact = false) {
            screenBounds = screen;
            const side = read ? -1 : 1;
            const widths = !compact && zoom >= 0.75 ? [fullWidth, compactWidth] : [compactWidth];
            const placement = findPlacement(pin, body, obstacles, screen, side, widths);
            terminal.visible = Boolean(placement);
            line.clear();
            if (!placement) {
                hovered = false;
                showLabel();
                if (pin.x >= screen.left && pin.x <= screen.right && pin.y >= screen.top && pin.y <= screen.bottom) {
                    line.circle(pin.x, pin.y, 4.5);
                    line.stroke({color: ink, width: 1.25});
                }
                return;
            }
            const {box, points, width} = placement;
            obstacles.push(box);
            terminal.position.set(box.left + padding, box.top + padding);
            if (width !== faceWidth) {
                faceWidth = width;
                name.zIndex = width === fullWidth ? terminal.zIndex : tooltip.zIndex + 1;
                hit.width = width + padding * 2;
                paintFace();
            }

            showLabel();
            line.moveTo(pin.x, pin.y);
            for (const point of points) line.lineTo(point.x, point.y);
            const end = points.at(-1);
            const destination = read ? pin : end;
            const previous = read ? points[0] : points.length === 1 ? pin : points.at(-2);
            const dx = Math.sign(destination.x - previous.x);
            const dy = Math.sign(destination.y - previous.y);
            const tipX = destination.x - dx * (read ? 4 : 0);
            const tipY = destination.y - dy * (read ? 4 : 0);
            line.moveTo(tipX - dx * 4 + dy * 2.5, tipY - dy * 4 - dx * 2.5);
            line.lineTo(tipX, tipY);
            line.lineTo(tipX - dx * 4 - dy * 2.5, tipY - dy * 4 + dx * 2.5);
            line.stroke({color: ink, width: 1.4, alpha: 0.9, cap: "round", join: "round"});
        }
    };
}

/** @param {Point} pin @param {Box} body @param {Box[]} obstacles @param {Box} screen @param {number} side @param {number[]} widths */
function findPlacement(pin, body, obstacles, screen, side, widths) {
    const laneStep = height + padding * 2;
    const firstAbove = body.top - laneStep / 2 - 3;
    const firstBelow = body.bottom + laneStep / 2 + 3;
    const aboveFirst = pin.y - body.top <= body.bottom - pin.y;
    const lanes = [pin.y];
    for (let step = 0; step < 4; step += 1) {
        const above = firstAbove - step * laneStep;
        const below = firstBelow + step * laneStep;
        lanes.push(...(aboveFirst ? [above, below] : [below, above]));
    }

    for (const y of lanes) {
        for (const width of widths) {
            const near = pin.x + side * terminalGap;
            // Keep the terminal on the port side when possible. A spare lane
            // above or below the node also lets it fit near a viewport boundary.
            for (const terminalSide of y === pin.y ? [side] : [side, -side]) {
                const end = terminalSide === side ? near : pin.x;
                const left = terminalSide === 1 ? end : end - width;
                const box = {left: left - padding, right: left + width + padding,
                    top: y - laneStep / 2, bottom: y + laneStep / 2};
                if (box.left < screen.left || box.right > screen.right || box.top < screen.top || box.bottom > screen.bottom ||
                    obstacles.some(other => box.left < other.right && box.right > other.left &&
                        box.top < other.bottom && box.bottom > other.top)) continue;
                if (y === pin.y) {
                    const points = [{x: end, y}];
                    if (clearPath(pin, points, obstacles)) return {box, points, width};
                    continue;
                }
                for (const spine of [pin.x + side * 6, pin.x]) {
                    /** @type {Point[]} */
                    const points = [];
                    if (spine !== pin.x) points.push({x: spine, y: pin.y});
                    points.push({x: spine, y});
                    if (spine !== end) points.push({x: end, y});
                    if (clearPath(pin, points, obstacles)) return {box, points, width};
                }
            }
        }
    }
}

/** @param {Point} start @param {Point[]} points @param {Box[]} obstacles */
function clearPath(start, points, obstacles) {
    for (const end of points) {
        const minX = Math.min(start.x, end.x);
        const maxX = Math.max(start.x, end.x);
        const minY = Math.min(start.y, end.y);
        const maxY = Math.max(start.y, end.y);
        // Direct neighbours can share this lane along their projected edge.
        const tolerance = 0.01;
        if (obstacles.some(box => minX < box.right - tolerance && maxX > box.left + tolerance &&
            minY < box.bottom - tolerance && maxY > box.top + tolerance)) return false;
        start = end;
    }
    return true;
}
