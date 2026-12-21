import assert from "node:assert/strict";
import test from "node:test";
import { Application, CanvasTextMetrics } from "pixi.js";
import { BehaviorTreeCanvas } from "../src/index.js";

// Keep real Pixi scene objects; only replace browser/GPU services.
function replaceGlobal(t, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
}

test("destroy completes mounted viewer cleanup and can be called twice", async (t) => {
  replaceGlobal(t, "window", new EventTarget());
  const disconnect = t.mock.fn();
  replaceGlobal(t, "ResizeObserver", class {
    observe() {}
    disconnect = disconnect;
  });
  const canvas = new EventTarget();
  const removeCanvas = t.mock.fn();
  const removeAnimation = t.mock.fn();
  t.mock.method(Application.prototype, "init", async function () {
    this.renderer = { canvas, screen: { width: 800, height: 600 } };
    this.ticker = { add() {}, remove: removeAnimation };
  });
  const destroyApp = t.mock.method(Application.prototype, "destroy", function (rendererOptions, sceneOptions) {
    this.stage.destroy(sceneOptions);
    if (rendererOptions.removeView) removeCanvas();
  });
  const viewer = new BehaviorTreeCanvas({ target: { appendChild() {} } });
  await viewer.mount();

  assert.doesNotThrow(() => viewer.destroy());
  assert.equal(viewer.app, null);
  assert.equal(destroyApp.mock.callCount(), 1);
  assert.equal(removeCanvas.mock.callCount(), 1);
  assert.equal(disconnect.mock.callCount(), 1);
  assert.equal(removeAnimation.mock.callCount(), 1);

  assert.doesNotThrow(() => viewer.destroy());
  assert.equal(destroyApp.mock.callCount(), 1);
  assert.equal(disconnect.mock.callCount(), 1);
});


test("manual resize renders the existing scene once and preserves its viewport", async (t) => {
  replaceGlobal(t, "window", new EventTarget());
  const observe = t.mock.fn();
  replaceGlobal(t, "ResizeObserver", class {
    observe = observe;
    disconnect() {}
  });
  const canvas = new EventTarget();
  const screen = { width: 800, height: 600 };
  const resize = t.mock.fn((width, height) => {
    screen.width = width;
    screen.height = height;
  });
  const render = t.mock.fn();
  const addOnce = t.mock.fn();
  const remove = t.mock.fn();
  t.mock.method(Application.prototype, "init", async function () {
    this.renderer = { canvas, screen, resize, render };
    this.ticker = { started: false, add() {}, addOnce, remove };
  });
  t.mock.method(Application.prototype, "destroy", function (_, sceneOptions) {
    this.stage.destroy(sceneOptions);
  });

  const viewer = new BehaviorTreeCanvas({target: {appendChild() {}}, resizeTo: false});
  await viewer.mount();
  const viewport = {center: {x: 100, y: -50}, scale: 1.2};
  viewer.setViewport(viewport);
  assert.equal(viewer.resize(1000, 700), true);
  assert.deepEqual(viewer.getViewport(), viewport);
  assert.equal(resize.mock.callCount(), 1);
  assert.equal(render.mock.callCount(), 1);
  assert.equal(observe.mock.callCount(), 0);

  viewer.resize(1000, 700);
  assert.equal(resize.mock.callCount(), 1);
  assert.equal(render.mock.callCount(), 1);

  viewer.app.ticker.started = true;
  viewer.resize(1020, 700);
  viewer.resize(1040, 720);
  assert.equal(addOnce.mock.callCount(), 1);
  assert.equal(resize.mock.callCount(), 1);
  const [beforeRender] = addOnce.mock.calls[0].arguments;
  beforeRender();
  assert.equal(resize.mock.callCount(), 2);
  assert.deepEqual(resize.mock.calls[1].arguments, [1040, 720]);
  assert.deepEqual(viewer.getViewport(), viewport);
  assert.equal(render.mock.callCount(), 1);
  viewer.app.render();
  assert.equal(render.mock.callCount(), 2);

  viewer.resize(1080, 720);
  viewer.destroy();
  assert.ok(remove.mock.calls.some(call => call.arguments[0] === beforeRender));
});

test("fit includes persistent port captions and data curves independently of current zoom", async (t) => {
    replaceGlobal(t, "window", new EventTarget());
    t.mock.method(CanvasTextMetrics, "measureText", (text, style) => ({
        width: String(text).length * 7,
        height: Number(style.fontSize)
    }));
    const screen = {width: 720, height: 480};
    t.mock.method(Application.prototype, "init", async function () {
        this.renderer = {canvas: new EventTarget(), screen};
        this.ticker = {add() {}, remove() {}};
    });
    t.mock.method(Application.prototype, "destroy", function (_, sceneOptions) {
        this.stage.destroy(sceneOptions);
    });
    const tree = {nodes: [
        {id: "target", position: {x: -200, y: 80}, ports: {inputs: [
            {id: "input", label: "A long input caption describing the expected value", dataType: "string"}
        ]}},
        {id: "source", position: {x: 200, y: -80}, ports: {outputs: [
            {id: "output", label: "A long output caption describing the resulting value", dataType: "string"}
        ]}}
    ], edges: [{fromNodeId: "source", fromPortId: "output", toNodeId: "target", toPortId: "input", kind: "data"}]};
    const viewer = new BehaviorTreeCanvas({target: {appendChild() {}}, resizeTo: false, tree});
    await viewer.mount();
    const positions = viewer.getNodePositions();
    viewer.setViewport({center: {x: 600, y: 400}, scale: 2});
    viewer.fit();
    const detailed = viewer.getViewport();
    const viewport = viewer.app.stage.children.find(child => child.getChildByLabel("nodes"));
    const check = (bounds, x = 0, y = 0) => {
        const {scale, center} = detailed;
        const left = screen.width / 2 + (bounds.minX + x - center.x) * scale;
        const right = screen.width / 2 + (bounds.maxX + x - center.x) * scale;
        const top = screen.height / 2 + (bounds.minY + y - center.y) * scale;
        const bottom = screen.height / 2 + (bounds.maxY + y - center.y) * scale;
        assert.ok(left >= 19 && right <= screen.width - 19, `horizontal clipping: ${left}, ${right}`);
        assert.ok(top >= 19 && bottom <= screen.height - 19, `vertical clipping: ${top}, ${bottom}`);
    };
    for (const node of viewport.getChildByLabel("nodes").children) {
        check(node.getLocalBounds(), node.x, node.y);
    }
    check(viewport.getChildByLabel("data-edges").getLocalBounds());
    viewer.setViewport({center: {x: -300, y: 120}, scale: 0.4});
    viewer.fit();
    assert.deepEqual(viewer.getViewport(), detailed);
    viewer.setCompact(true);
    viewer.fit();
    assert.ok(viewer.getViewport().scale > detailed.scale);
    viewer.setShowDataFlow(false);
    viewer.fit();
    assert.ok(viewer.getViewport().scale > detailed.scale);
    assert.deepEqual(viewer.getNodePositions(), positions);
    assert.deepEqual(viewer.getTree(), tree);
    assert.equal(viewer.canUndo(), false);

    viewer.reorderChildren = true;
    viewer.setTree({rootId: "root", nodes: [
        {id: "root", children: ["first", "second"], position: {x: 0, y: 180}},
        {id: "first", position: {x: -120, y: -120}},
        {id: "second", position: {x: 120, y: -120}}
    ]});
    viewer.fit();
    const reordered = viewer.getViewport();
    const children = viewport.getChildByLabel("nodes").children;
    assert.equal(children.filter(node => node.getChildByLabel("reorder-grip")).length, 2);
    for (const node of children) {
        const grip = node.getChildByLabel("reorder-grip");
        if (!grip) continue;
        const top = screen.height / 2 + (node.y + grip.y + grip.hitArea.top * grip.scale.y - reordered.center.y) * reordered.scale;
        assert.ok(top >= 0, "reorder grip is clipped");
    }
    viewer.destroy();
});

test("property summaries preserve authored positions and compact presentation restores the base size", async (t) => {
    replaceGlobal(t, "window", new EventTarget());
    t.mock.method(CanvasTextMetrics, "measureText", (text, style) => ({
        width: String(text).length * 7,
        height: Number(style.fontSize)
    }));
    t.mock.method(Application.prototype, "init", async function () {
        this.renderer = {canvas: new EventTarget(), screen: {width: 800, height: 600}};
        this.ticker = {add() {}, remove() {}};
    });
    t.mock.method(Application.prototype, "destroy", function (_, sceneOptions) {
        this.stage.destroy(sceneOptions);
    });
    const tree = {rootId: "root", nodes: [
        {id: "root", position: {x: 0, y: -150}, children: ["step"]},
        {id: "step", position: {x: 0, y: 120}}
    ]};
    const summaries = new Map([["step", [
        {label: "Duration", value: "500 ms"},
        {label: "Message", value: "A substantially longer string to fit into the card"}
    ]]]);
    const viewer = new BehaviorTreeCanvas({
        target: {appendChild() {}}, resizeTo: false, tree,
        presentTree: () => ({nodeProperties: summaries})
    });
    await viewer.mount();
    const positions = viewer.getNodePositions();
    const viewport = viewer.app.stage.children.find(child => child.getChildByLabel("nodes"));
    const step = () => viewport.getChildByLabel("nodes").children.find(node => node.y === 120);
    const properties = () => step().getChildByLabel("node-properties");
    assert.ok(properties().children.some(child => child.text === "500 ms"));
    assert.ok(properties().children.some(child => child.text?.endsWith("…")));
    const bounds = step().getChildByLabel("node-background").getLocalBounds();
    assert.ok(bounds.height > 66);
    viewer.setCompact(true);
    assert.equal(properties(), null);
    assert.ok(step().getChildByLabel("node-background").getLocalBounds().height < bounds.height);
    viewer.setCompact(false);
    assert.ok(properties());
    summaries.clear();
    viewer.render();
    assert.equal(properties(), null);
    assert.ok(step().getChildByLabel("node-background").getLocalBounds().height < bounds.height);
    assert.deepEqual(viewer.getNodePositions(), positions);
    assert.deepEqual(viewer.getTree(), tree);
    assert.equal(viewer.canUndo(), false);
    viewer.destroy();
});
