import assert from "node:assert/strict";
import test from "node:test";
import { BehaviorTreeCanvas } from "../src/index.js";

test("serializes and loads tree copies without sharing references", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [{ id: "root", type: "Sequence", params: { value: 1 } }]
    }
  });

  const snapshot = viewer.getTree();
  snapshot.nodes[0].params.value = 9;
  assert.equal(viewer.getTree().nodes[0].params.value, 1);

  const json = viewer.toJSON(0);
  assert.equal(JSON.parse(json).rootId, "root");

  const loaded = viewer.loadJSON('{"rootId":"next","nodes":[{"id":"next","type":"Action"}]}');
  assert.equal(loaded.rootId, "next");
  assert.equal(viewer.getTree().nodes[0].id, "next");
});

test("replacing a tree discards positions cached for matching node ids", () => {
  const positioned = {
    rootId: "root",
    nodes: [
      { id: "root", children: ["child"], position: { x: 0, y: 0 } },
      { id: "child", position: { x: 10000, y: 0 } }
    ]
  };
  const unpositioned = {
    rootId: "root",
    nodes: [{ id: "root", children: ["child"] }, { id: "child" }]
  };
  const fresh = new BehaviorTreeCanvas({ target: {}, tree: unpositioned });
  fresh.render();
  fresh.app = { screen: { width: 1000, height: 800 } };
  let expectedScale = 0;
  fresh.on("viewportchange", event => { expectedScale = event.scale; });
  fresh.fit();

  for (const method of ["setTree", "loadTree"]) {
    const viewer = new BehaviorTreeCanvas({ target: {}, tree: positioned });
    viewer.render();
    viewer[method](unpositioned);
    viewer.app = { screen: { width: 1000, height: 800 } };
    let scale = 0;
    viewer.on("viewportchange", event => { scale = event.scale; });
    viewer.fit();
    assert.equal(scale, expectedScale, method);
  }
});

test("activates a selected reference node through the public API", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: { rootId: "root", nodes: [
      { id: "root", children: ["sub"] },
      { id: "sub", category: "subtree", reference: { path: "trees/child.tree" } }
    ] }
  });
  const events = [];
  viewer.on("nodeactivate", event => events.push(event));
  viewer.render();

  viewer.activateNode("sub");

  assert.deepEqual(viewer.getSelectedNodeIds(), ["sub"]);
  assert.equal(events[0].node.reference.path, "trees/child.tree");
  assert.throws(() => viewer.activateNode("missing"), /Unknown node/);
});

test("presents a reference without changing the saved tree", () => {
  const tree = { rootId: "sub", nodes: [
    { id: "sub", type: "Call", params: { selector: "child" }, position: { x: 30, y: 80 } }
  ] };
  const reference = { dynamic: true, source: "Blackboard · childTree", openable: false };
  const viewer = new BehaviorTreeCanvas({
    target: {}, tree, presentTree: () => ({ nodeReferences: new Map([["sub", reference]]) })
  });
  let activation;
  viewer.on("nodeactivate", event => { activation = event; });
  viewer.render();
  viewer.activateNode("sub");
  assert.deepEqual(activation.reference, reference);
  assert.deepEqual(viewer.getTree(), tree);
});

test("changes or clears the execution root without removing nodes and restores it through history", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [{ id: "root", children: ["child"] }, { id: "child" }, { id: "branch" }, { id: "value", type: "Value" }],
      nodeTypes: { Value: { category: "operation" } }
    }
  });
  const events = [];
  viewer.on("treechange", ({ tree, reason }) => events.push([reason, tree.rootId]));
  assert.equal(viewer.setRoot("child"), false);
  assert.equal(viewer.setRoot("value"), false);
  assert.equal(viewer.canUndo(), false);
  assert.equal(viewer.setRoot("branch"), true);
  assert.equal(viewer.setRoot(null), true);
  assert.equal(viewer.getTree().nodes.length, 4);
  assert.equal(viewer.linkChild("child", "branch"), true);
  assert.equal(viewer.undo(), true);
  assert.equal(viewer.undo(), true);
  assert.equal(viewer.getTree().rootId, "branch");
  assert.equal(viewer.redo(), true);
  assert.equal(viewer.getTree().rootId, null);
  assert.deepEqual(events, [
    ["set-root", "branch"], ["set-root", null], ["link-child", null],
    ["undo", null], ["undo", "branch"], ["redo", null]
  ]);
});

test("inserts a referenced child before a step and undoes the entire insertion", () => {
  const tree = { rootId: "root", nodes: [
    { id: "root", type: "Sequence", explicitChildSlots: true, children: [{ nodeId: "first", slot: 0 }, { nodeId: "existing", slot: 1 }] },
    { id: "first", type: "Action" },
    { id: "existing", type: "Action" }
  ] };
  const viewer = new BehaviorTreeCanvas({
    target: {}, tree, nodeTypes: { Reference: { category: "subtree", maxChildren: 0 } }
  });
  viewer.render();
  const positions = viewer.getNodePositions();
  const reference = { path: "published/child.tree" };
  assert.ok(viewer.createChildNode("root", { id: "new", type: "Reference", reference }, 1, { insert: true }));
  assert.deepEqual(viewer.getTree().nodes[0].children,
    [{ nodeId: "first", slot: 0 }, { nodeId: "new", slot: 1 }, { nodeId: "existing", slot: 2 }]);
  assert.deepEqual(viewer.getTree().nodes[3].reference, reference);
  assert.deepEqual(viewer.getNodePositions().get("new"), positions.get("existing"));
  assert.ok(viewer.getNodePositions().get("existing").x > positions.get("existing").x);
  assert.ok(viewer.undo());
  assert.deepEqual(viewer.getTree(), tree);
  assert.deepEqual(viewer.getNodePositions(), positions);
  assert.equal(viewer.canUndo(), false);
});

test("keeps occupied bounded branch slots and creates a root in one edit", () => {
  const nodeTypes = { Branches: { category: "composite", maxChildren: 3 }, Reference: { category: "subtree" } };
  const root = { id: "branches", type: "Branches", explicitChildSlots: true, children: [{ nodeId: "child", slot: 2 }] };
  const viewer = new BehaviorTreeCanvas({ target: {}, nodeTypes,
    tree: { rootId: root.id, nodes: [root, { id: "child", type: "Action" }] }
  });
  const reference = { id: "reference", type: "Reference" };
  assert.equal(viewer.createChildNode(root.id, reference, 2, { insert: true }), null);
  assert.equal(viewer.canUndo(), false);
  assert.ok(viewer.createChildNode(root.id, reference, 0));
  assert.deepEqual(viewer.getTree().nodes[0].children, [{ nodeId: "reference", slot: 0 }, { nodeId: "child", slot: 2 }]);

  const tree = { rootId: null, nodes: [] };
  const empty = new BehaviorTreeCanvas({ target: {}, nodeTypes, tree });
  assert.ok(empty.createNode(reference, { asRoot: true }));
  assert.equal(empty.getTree().rootId, reference.id);
  assert.ok(empty.undo());
  assert.deepEqual(empty.getTree(), tree);
  assert.equal(empty.canUndo(), false);
});

test("arranging records the resulting positions and allows undo", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [
        { id: "root", children: ["child"], position: { x: 10, y: 30 } },
        { id: "child", position: { x: 1500, y: 900 } }
      ]
    }
  });
  viewer.render();
  const before = viewer.getNodePositions();
  const events = [];
  viewer.on("treechange", ({ reason }) => events.push(reason));
  viewer.arrange();
  const arranged = viewer.getNodePositions();
  assert.notDeepEqual(arranged, before);
  assert.deepEqual(viewer.getTree().nodes[1].position, arranged.get("child"));
  viewer.arrange();
  assert.deepEqual(events, ["arrange"]);
  assert.equal(viewer.undo(), true);
  assert.deepEqual(viewer.getNodePositions(), before);
  assert.equal(viewer.redo(), true);
  assert.deepEqual(viewer.getNodePositions(), arranged);
});

test("converts viewport client coordinates to the canvas layout coordinates", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: { rootId: "root", nodes: [{ id: "root", position: { x: 75, y: 30 } }] }
  });
  viewer.render();
  viewer.app = {
    screen: { width: 800, height: 600 },
    canvas: { getBoundingClientRect: () => ({ left: 140, top: 100 }) }
  };
  viewer.fit();
  assert.deepEqual(viewer.screenToWorld({ x: 540, y: 400 }), { x: 75, y: 30 });
});

test("transfers a viewport between surfaces of different sizes", async () => {
  const tree = { rootId: "root", nodes: [{ id: "root" }] };
  const makeViewer = (width, height) => {
    const viewer = new BehaviorTreeCanvas({ target: {}, tree });
    viewer.render();
    viewer.app = { screen: { width, height }, canvas: { getBoundingClientRect: () => ({ left: 10, top: 20 }) } };
    return viewer;
  };
  const preview = makeViewer(800, 600);
  const editor = makeViewer(460, 710);
  const viewport = { center: { x: 120, y: -70 }, scale: 1.25 };
  preview.setViewport(viewport);
  editor.setViewport(preview.getViewport());
  await Promise.resolve();
  assert.deepEqual(editor.getViewport(), viewport);
  assert.deepEqual(editor.screenToWorld({ x: 240, y: 375 }), viewport.center);
  const positions = new Map([["root", { x: 330, y: 205 }]]);
  const layout = new BehaviorTreeCanvas({ target: {}, tree });
  layout.loadTree(tree, { positions });
  assert.deepEqual(layout.getNodePositions(), positions);
  assert.deepEqual(layout.getTree(), tree);
  assert.throws(() => editor.setViewport({ center: { x: 0, y: 0 }, scale: 0 }), /viewport.scale/);
});

test("public APIs reject invalid input instead of applying silent defaults", () => {
  assert.throws(() => new BehaviorTreeCanvas(), /options/);
  assert.throws(() => new BehaviorTreeCanvas({ target: {}, tree: null }), /tree/);
  assert.throws(() => new BehaviorTreeCanvas({ target: {}, minZoom: 0 }), /minZoom/);
  assert.throws(() => new BehaviorTreeCanvas({ target: {}, minZoom: 3, maxZoom: 2 }), /maxZoom/);

  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: { rootId: "root", nodes: [{ id: "root" }] }
  });

  assert.throws(() => viewer.setTree(null), /tree/);
  assert.throws(() => viewer.setNodeTypes(null), /nodeTypes/);
  assert.throws(() => viewer.setTheme(null), /theme/);
  assert.throws(() => viewer.setExecutionFlow({ nodeIds: "root" }), /nodeIds/);
});

test("tracks and deletes multiple selected nodes", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [
        { id: "root", children: ["a", "b"] },
        { id: "a" },
        { id: "b" }
      ]
    }
  });

  viewer.selectNodes(["a", "b"]);
  assert.deepEqual(viewer.getSelectedNodeIds(), ["a", "b"]);
  assert.equal(viewer.selectedNodeId, "b");

  assert.equal(viewer.deleteSelection(), true);
  assert.deepEqual(viewer.getTree().nodes.map(node => node.id), ["root"]);
  assert.deepEqual(viewer.getSelectedNodeIds(), []);
});

test("deletes single selected nodes and selected edges", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodeTypes: {
        Target: { ports: { inputs: [{ id: "value", dataType: "number" }] } },
        Source: { ports: { outputs: [{ id: "value", dataType: "number" }] } }
      },
      nodes: [
        { id: "root", type: "Target", children: ["leaf"] },
        { id: "leaf" },
        { id: "source", type: "Source" }
      ],
      edges: [
        { kind: "data", fromNodeId: "source", fromPortId: "value", toNodeId: "root", toPortId: "value" }
      ]
    }
  });

  viewer.selectNode("leaf");
  assert.equal(viewer.deleteSelection(), true);
  assert.deepEqual(viewer.getTree().nodes.map(node => node.id), ["root", "source"]);

  viewer.selectDataEdge("data:source.value->root.value");
  assert.equal(viewer.deleteSelection(), true);
  assert.deepEqual(viewer.getTree().edges, []);
});

test("creates, links, reparents and reorders execution children", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodeTypes: {
        Sequence: { category: "composite", maxChildren: null },
        Action: { category: "action", maxChildren: 0 }
      },
      nodes: [
        { id: "root", type: "Sequence", children: ["left"] },
        { id: "left", type: "Sequence" },
        { id: "right", type: "Sequence" }
      ]
    }
  });

  const created = viewer.createChildNode("left", { id: "leaf", type: "Action", position: { x: 10, y: 20 } });
  assert.equal(created?.id, "leaf");
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "left").children, ["leaf"]);
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "leaf").position, { x: 10, y: 20 });

  assert.equal(viewer.reparentChild("right", "leaf"), true);
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "left").children, []);
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "right").children, ["leaf"]);

  assert.equal(viewer.linkChild("root", "right"), true);
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "root").children, ["left", "right"]);
  assert.equal(viewer.moveChildRelative("root", "right", -1), true);
  assert.deepEqual(viewer.getTree().nodes.find(node => node.id === "root").children, ["right", "left"]);
});

test("reordering by sibling slot moves the branch and restores its layout on undo and redo", () => {
  const tree = { rootId: "root", nodes: [
    { id: "root", children: ["first", "branch", "last"], position: { x: 0, y: 0 } },
    { id: "first", position: { x: -250, y: 120 } },
    { id: "branch", children: ["detail"], position: { x: 0, y: 95 } },
    { id: "detail", position: { x: 10, y: 230 } },
    { id: "last", position: { x: 250, y: 80 } },
    { id: "data", category: "operation", position: { x: 360, y: 10 } }
  ] };
  const viewer = new BehaviorTreeCanvas({ target: {}, reorderChildren: true, tree });
  viewer.render();
  const before = viewer.getNodePositions();
  const initialOrder = viewer.getTree().nodes[0].children;
  assert.equal(viewer.moveChild("root", "branch", 1), false);
  assert.equal(viewer.canUndo(), false);
  assert.equal(viewer.moveChild("root", "branch", 0), true);
  const after = viewer.getNodePositions();
  assert.deepEqual(viewer.getTree().nodes[0].children, ["branch", "first", "last"]);
  assert.deepEqual(viewer.getSelectedNodeIds(), ["branch"]);
  assert.deepEqual(after.get("branch"), before.get("first"));
  assert.deepEqual(after.get("first"), before.get("branch"));
  assert.deepEqual(after.get("detail"), { x: -240, y: 255 });
  for (const id of ["root", "last", "data"]) assert.deepEqual(after.get(id), before.get(id));
  assert.equal(viewer.undo(), true);
  assert.deepEqual(viewer.getTree().nodes[0].children, initialOrder);
  assert.deepEqual(viewer.getNodePositions(), before);
  assert.equal(viewer.canUndo(), false);
  assert.equal(viewer.redo(), true);
  assert.deepEqual(viewer.getNodePositions(), after);
});

test("fills and reorders sparse execution slots without displacing their holes", () => {
  const tree = { rootId: "root", nodeTypes: {
    Sequence: { category: "composite", maxChildren: 5 },
    Action: { category: "action", maxChildren: 0 }
  }, nodes: [
    { id: "root", type: "Sequence", children: [{ nodeId: "last", slot: 4 }, { nodeId: "first", slot: 0 }] },
    { id: "first", type: "Action" }, { id: "last", type: "Action" }, { id: "extra", type: "Action" }
  ] };
  const viewer = new BehaviorTreeCanvas({ target: {}, reorderChildren: true, tree });
  const children = () => viewer.getTree().nodes[0].children;
  assert.equal(viewer.moveChild("root", "last", 0), true);
  assert.deepEqual(children(), [{ nodeId: "last", slot: 0 }, { nodeId: "first", slot: 4 }]);
  assert.equal(viewer.undo(), true);
  assert.deepEqual(children(), tree.nodes[0].children);
  assert.equal(viewer.redo(), true);
  assert.equal(viewer.linkChild("root", "extra", 4), false);
  assert.equal(viewer.linkChild("root", "extra", 5), false);
  assert.equal(viewer.linkChild("root", "extra"), true);
  assert.equal(viewer.createChildNode("root", { id: "third", type: "Action" }, 1), null);
  assert.ok(viewer.createChildNode("root", { id: "third", type: "Action" }, 3));
  assert.deepEqual(children(), [
    { nodeId: "last", slot: 0 }, { nodeId: "extra", slot: 1 },
    { nodeId: "third", slot: 3 }, { nodeId: "first", slot: 4 }
  ]);
});

test("keeps slots stable when removing mixed links or moving them to a new parent", () => {
  const viewer = new BehaviorTreeCanvas({ target: {}, tree: { rootId: "root", nodes: [
    { id: "root", children: ["branch", "target"] },
    { id: "branch", children: [{ nodeId: "a", slot: 2 }, "b", "c"] },
    { id: "target", explicitChildSlots: true },
    { id: "a" }, { id: "b" }, { id: "c" }
  ] } });
  viewer.render();
  const children = id => viewer.getTree().nodes.find(node => node.id === id).children;
  assert.equal(viewer.unlinkChild("branch", "b"), true);
  assert.deepEqual(children("branch"), [{ nodeId: "a", slot: 2 }, { nodeId: "c", slot: 1 }]);
  assert.equal(viewer.reparentChild("target", "a", 3), true);
  assert.deepEqual(children("target"), [{ nodeId: "a", slot: 3 }]);
  assert.equal(viewer.reparentChild("target", "c", 3), false);
  assert.deepEqual(children("branch"), [{ nodeId: "c", slot: 1 }]);
  assert.equal(viewer.deleteNode("a"), true);
  assert.equal(viewer.linkChild("target", "b", 4), true);
  assert.deepEqual(children("target"), [{ nodeId: "b", slot: 4 }]);
});

test("connects compatible data ports, prevents duplicates and supports undo", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "target",
      nodeTypes: {
        Target: { ports: { inputs: [{ id: "value", dataType: "number" }] } },
        Source: { category: "operation", ports: { outputs: [{ id: "value", dataType: "number" }] } },
        TextSource: { category: "operation", ports: { outputs: [{ id: "value", dataType: "string" }] } }
      },
      nodes: [
        { id: "target", type: "Target" },
        { id: "source", type: "Source", category: "operation" },
        { id: "text", type: "TextSource", category: "operation" }
      ]
    }
  });

  assert.equal(viewer.canConnect("source:value", "target:value").ok, true);
  assert.equal(viewer.canConnect("text:value", "target:value").ok, false);

  const edge = viewer.connectPorts("source:value", "target:value");
  assert.equal(edge?.kind, "data");
  assert.equal(edge.fromNodeId, "source");
  assert.equal(edge.toNodeId, "target");
  assert.equal(viewer.getTree().edges.length, 1);
  const duplicate = viewer.connectPorts("source:value", "target:value");
  assert.equal(duplicate, null);
  assert.equal(viewer.getTree().edges.length, 1);

  assert.equal(viewer.undo(), true);
  assert.equal(viewer.getTree().edges?.length || 0, 0);
  assert.equal(viewer.redo(), true);
  assert.equal(viewer.getTree().edges.length, 1);
});

test("emits selection and treechange events from headless edit operations", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [{ id: "root", label: "Root" }]
    }
  });
  const events = [];
  viewer.on("selectionchange", event => events.push(["selectionchange", event.nodeId]));
  viewer.on("treechange", event => events.push(["treechange", event.reason]));

  const updated = viewer.updateNode("root", { label: "Updated", children: ["ignored"] });

  assert.equal(updated?.label, "Updated");
  assert.equal(viewer.getTree().nodes[0].children, undefined);
  assert.deepEqual(events, [
    ["treechange", "update-node"],
    ["selectionchange", "root"]
  ]);
});

test("accepts runtime execution flow updates independently from tree data", () => {
  const viewer = new BehaviorTreeCanvas({
    target: {},
    tree: {
      rootId: "root",
      nodes: [
        { id: "root", children: ["child"] },
        { id: "child", status: "running" }
      ]
    }
  });

  const before = viewer.toJSON(0);
  viewer.setExecutionFlow({ nodeIds: ["root", "child"], edgeIds: ["child:root->child"] });
  viewer.clearExecutionFlow();

  assert.equal(viewer.toJSON(0), before);
});

test("hiding a selected node keeps it undoable and out of keyboard deletion", () => {
    const viewer = new BehaviorTreeCanvas({
        target: {},
        tree: {rootId: "root", nodes: [{id: "root"}, {id: "reader", position: {x: 340, y: 120}}]}
    });
    viewer.render();
    viewer.selectNode("reader");
    viewer.presentTree = () => ({hiddenNodes: new Set(["reader"])});
    viewer.render();
    assert.deepEqual(viewer.getSelectedNodeIds(), []);
    assert.equal(viewer.deleteSelection(), false);
    assert.deepEqual([...viewer.getNodePositions().keys()], ["root"]);
    viewer.updateNode("root", {label: "Edited"});
    assert.equal(viewer.undo(), true);
    viewer.presentTree = undefined;
    viewer.render();
    assert.deepEqual(viewer.getNodePositions().get("reader"), {x: 340, y: 120});
    assert.equal(viewer.getTree().nodes.length, 2);
});

test("view preferences do not change the tree, layout, selection or history", () => {
    const tree = {rootId: "root", nodes: [{id: "root", children: ["step"]}, {id: "step"}]};
    const viewer = new BehaviorTreeCanvas({target: {}, tree});
    viewer.render();
    viewer.selectNode("step");
    const positions = viewer.getNodePositions();
    viewer.setCompact(true);
    viewer.setShowDataFlow(false);
    assert.equal(viewer.compact, true);
    assert.equal(viewer.showDataFlow, false);
    assert.deepEqual(viewer.getTree(), tree);
    assert.deepEqual(viewer.getNodePositions(), positions);
    assert.equal(viewer.selectedNodeId, "step");
    assert.equal(viewer.canUndo(), false);
    assert.throws(() => viewer.setCompact("true"), TypeError);
});

test("hidden data edges cannot be selected for deletion", () => {
    const tree = {nodes: [
        {id: "a", ports: {outputs: [{id: "value", dataType: "string"}]}},
        {id: "b", ports: {inputs: [{id: "value", dataType: "string"}]}}
    ]};
    const viewer = new BehaviorTreeCanvas({target: {}, tree, showDataFlow: false});
    const edge = viewer.connectPorts("a:value", "b:value");
    assert.ok(edge);
    viewer.selectDataEdge(edge.id);
    assert.equal(viewer.selectedEdgeId, "");
    assert.equal(viewer.deleteSelection(), false);
    viewer.setShowDataFlow(true);
    viewer.selectDataEdge(edge.id);
    assert.equal(viewer.selectedEdgeId, edge.id);
    viewer.setShowDataFlow(false);
    assert.equal(viewer.selectedEdgeId, "");
    assert.equal(viewer.getTree().edges.length, 1);
});

test("recovers collapsed imported coordinates once and preserves them through editing and presentation", () => {
    const source = {rootId: "root", nodes: [
        {id: "root", children: ["step"]},
        {id: "step"},
        {id: "value", category: "operation"}
    ].map(node => ({...node, position: {x: 0, y: 0}}))};
    const viewer = new BehaviorTreeCanvas({target: {}, tree: source});
    let changes = 0;
    viewer.on("treechange", () => { changes += 1; });
    viewer.render();
    const positions = viewer.getNodePositions();
    assert.equal(new Set([...positions.values()].map(point => point.x + "," + point.y)).size, 3);
    assert.equal(changes, 0);
    assert.equal(viewer.canUndo(), false);
    assert.ok(source.nodes.every(node => node.position.x === 0 && node.position.y === 0));
    viewer.on("nodeactivate", ({node}) => {
        assert.deepEqual(node.position, positions.get(node.id));
    });
    viewer.activateNode("step");
    viewer.setCompact(true);
    viewer.setShowDataFlow(false);
    assert.deepEqual(viewer.getNodePositions(), positions);
    viewer.updateNode("step", {label: "Renamed"});
    assert.deepEqual(viewer.getNodePositions(), positions);
    viewer.createNode({id: "new", position: {x: 900, y: 100}});
    for (const [id, point] of positions) assert.deepEqual(viewer.getNodePositions().get(id), point);
    viewer.undo();
    assert.deepEqual(viewer.getNodePositions(), positions);
    viewer.undo();
    assert.deepEqual(viewer.getNodePositions(), positions);
    viewer.loadTree(source, {positions});
    assert.deepEqual(viewer.getNodePositions(), positions);
    assert.deepEqual(viewer.getTree().nodes.map(node => node.position), source.nodes.map(node => positions.get(node.id)));
});
