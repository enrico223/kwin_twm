const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const scriptPath = path.join(__dirname, "..", "contents", "code", "main.js");
const scriptSource = fs.readFileSync(scriptPath, "utf8");
let nextWindowId = 1;

class Signal {
    constructor() {
        this.callbacks = [];
    }

    connect(callback) {
        this.callbacks.push(callback);
    }

    emit(...args) {
        for (const callback of [...this.callbacks]) {
            callback(...args);
        }
    }
}

function rect(x, y, width, height) {
    return { x, y, width, height };
}

function copyRect(value) {
    return rect(value.x, value.y, value.width, value.height);
}

function rectOf(window) {
    return copyRect(window.frameGeometry);
}

function assertRect(window, expected) {
    assert.deepEqual(rectOf(window), expected);
}

function makeOutput(name, geometry) {
    return {
        name,
        geometry,
        geometryChanged: new Signal(),
        changed: new Signal()
    };
}

function makeDesktop(number) {
    return {
        id: `desktop-${number}`,
        x11DesktopNumber: number
    };
}

function makeWindow(spec, defaultOutput, defaultDesktop) {
    return {
        internalId: spec.id || nextWindowId++,
        managed: spec.managed === undefined ? true : spec.managed,
        deleted: Boolean(spec.deleted),
        normalWindow: spec.normalWindow === undefined ? true : spec.normalWindow,
        dialog: Boolean(spec.dialog),
        popupWindow: Boolean(spec.popupWindow),
        dropdownMenu: Boolean(spec.dropdownMenu),
        popupMenu: Boolean(spec.popupMenu),
        tooltip: Boolean(spec.tooltip),
        comboBox: Boolean(spec.comboBox),
        menu: Boolean(spec.menu),
        appletPopup: Boolean(spec.appletPopup),
        transient: Boolean(spec.transient),
        modal: Boolean(spec.modal),
        resourceClass: spec.resourceClass || "org.example.app",
        resourceName: spec.resourceName || "app",
        desktopFileName: spec.desktopFileName || "org.example.app.desktop",
        caption: spec.caption || "Window",
        windowRole: spec.windowRole || "",
        output: spec.output === undefined ? defaultOutput : spec.output,
        desktops: spec.desktops === undefined ? [defaultDesktop] : spec.desktops,
        onAllDesktops: Boolean(spec.onAllDesktops),
        activities: spec.activities || [],
        fullScreen: Boolean(spec.fullScreen),
        minimized: Boolean(spec.minimized),
        maximizeMode: spec.maximizeMode || 0,
        resizeable: spec.resizeable === undefined ? true : spec.resizeable,
        move: false,
        resize: false,
        tile: spec.tile || null,
        frameGeometry: copyRect(spec.frameGeometry || rect(20, 20, 640, 480)),
        outputChanged: new Signal(),
        desktopsChanged: new Signal(),
        activitiesChanged: new Signal(),
        minimizedChanged: new Signal(),
        fullScreenChanged: new Signal(),
        maximizedChanged: new Signal(),
        captionChanged: new Signal(),
        windowClassChanged: new Signal(),
        interactiveMoveResizeFinished: new Signal(),
        tileChanged: new Signal()
    };
}

function createHarness(options = {}) {
    const screens = options.screens || [makeOutput("DP-1", rect(0, 0, 1200, 800))];
    const desktops = options.desktops || [makeDesktop(1)];
    for (const screen of screens) {
        screen.currentDesktop = desktops[0];
    }
    const workspace = {
        screens,
        desktops,
        stackingOrder: [],
        activeWindow: null,
        currentDesktop: desktops[0],
        currentActivity: options.currentActivity || "activity-1",
        windowAdded: new Signal(),
        windowRemoved: new Signal(),
        currentDesktopChanged: new Signal(),
        desktopsChanged: new Signal(),
        currentActivityChanged: new Signal(),
        virtualScreenGeometryChanged: new Signal(),
        screensChanged: new Signal(),
        currentDesktopForScreen(screen) {
            return screen.currentDesktop;
        },
        clientArea(option, screen) {
            assert.equal(option, "MaximizeArea");
            return copyRect(screen.geometry);
        }
    };
    const initialWindows = (options.initialWindows || []).map(spec =>
        makeWindow(spec, screens[0], desktops[0])
    );
    workspace.stackingOrder.push(...initialWindows);

    const shortcuts = {};
    const context = {
        workspace,
        KWin: { MaximizeArea: "MaximizeArea" },
        print() {},
        registerShortcut(title, text, keySequence, callback) {
            shortcuts[keySequence] = callback;
            return true;
        }
    };
    vm.createContext(context);
    const configuredSource = options.rules
        ? scriptSource.replace("var WINDOW_RULES = [];", `var WINDOW_RULES = ${options.rules};`)
        : scriptSource;
    vm.runInContext(configuredSource, context, { filename: scriptPath });

    function addWindow(spec = {}) {
        const window = makeWindow(spec, spec.output || screens[0], spec.desktop || desktops[0]);
        workspace.stackingOrder.push(window);
        workspace.windowAdded.emit(window);
        return window;
    }

    function removeWindow(window) {
        const index = workspace.stackingOrder.indexOf(window);
        if (index !== -1) {
            workspace.stackingOrder.splice(index, 1);
        }
        workspace.windowRemoved.emit(window);
    }

    function activate(window) {
        workspace.activeWindow = window;
    }

    function switchDesktop(screen, desktop) {
        const previous = screen.currentDesktop;
        screen.currentDesktop = desktop;
        workspace.currentDesktop = desktop;
        workspace.currentDesktopChanged.emit(previous, desktop, screen);
    }

    return {
        context,
        workspace,
        screens,
        desktops,
        shortcuts,
        initialWindows,
        addWindow,
        removeWindow,
        activate,
        switchDesktop
    };
}

const FULL = rect(8, 8, 1184, 784);
const MASTER = rect(8, 8, 651, 784);
const STACK = rect(667, 8, 525, 784);
const STACK_TOP = rect(667, 8, 525, 388);
const STACK_BOTTOM = rect(667, 404, 525, 388);

test("existing windows are tiled in stacking order", () => {
    const harness = createHarness({ initialWindows: [{ id: "one" }, { id: "two" }] });
    assertRect(harness.initialWindows[0], MASTER);
    assertRect(harness.initialWindows[1], STACK);
});

test("one window fills the work area and later windows join the stack", () => {
    const harness = createHarness();
    const first = harness.addWindow({ id: "one" });
    assertRect(first, FULL);

    const second = harness.addWindow({ id: "two" });
    assertRect(first, MASTER);
    assertRect(second, STACK);

    const third = harness.addWindow({ id: "three" });
    assertRect(first, MASTER);
    assertRect(second, STACK_TOP);
    assertRect(third, STACK_BOTTOM);
});

test("dialog and popup properties keep windows floating", () => {
    const properties = [
        "dialog",
        "popupWindow",
        "dropdownMenu",
        "popupMenu",
        "tooltip",
        "comboBox",
        "menu",
        "appletPopup",
        "transient",
        "modal"
    ];
    for (const property of properties) {
        const harness = createHarness();
        const normal = harness.addWindow();
        const original = rect(30, 40, 500, 300);
        const special = harness.addWindow({ [property]: true, frameGeometry: original });
        assertRect(special, original);
        assertRect(normal, FULL);
    }
});

test("non-normal and non-resizable windows are not tiled", () => {
    const harness = createHarness();
    const normal = harness.addWindow();
    const nonNormalGeometry = rect(10, 20, 300, 200);
    const nonNormal = harness.addWindow({
        normalWindow: false,
        frameGeometry: nonNormalGeometry
    });
    const fixedGeometry = rect(40, 50, 400, 250);
    const fixed = harness.addWindow({ resizeable: false, frameGeometry: fixedGeometry });

    assertRect(nonNormal, nonNormalGeometry);
    assertRect(fixed, fixedGeometry);
    assertRect(normal, FULL);
});

test("first matching custom rule controls floating", () => {
    const harness = createHarness({
        rules: `[
            { resourceClass: "firefox", caption: /Picture-in-Picture/i, float: true },
            { resourceClass: "firefox", float: false },
            { resourceClass: "org.example.float", float: true }
        ]`
    });
    const base = harness.addWindow({ resourceClass: "base" });
    const pipGeometry = rect(100, 100, 480, 320);
    const pip = harness.addWindow({
        resourceClass: "firefox",
        caption: "Picture-in-Picture",
        frameGeometry: pipGeometry
    });
    assertRect(pip, pipGeometry);
    assertRect(base, FULL);

    const main = harness.addWindow({ resourceClass: "firefox", caption: "Main" });
    assertRect(base, MASTER);
    assertRect(main, STACK);

    const floatingGeometry = rect(20, 30, 600, 400);
    const floating = harness.addWindow({
        resourceClass: "Org.Example.Float",
        frameGeometry: floatingGeometry
    });
    assertRect(floating, floatingGeometry);
    assertRect(base, MASTER);
    assertRect(main, STACK);
});

test("caption changes reevaluate floating rules", () => {
    const harness = createHarness({ rules: '[{ caption: /^Floating/, float: true }]' });
    const first = harness.addWindow({ id: "one" });
    const second = harness.addWindow({ id: "two", caption: "Main" });
    assertRect(first, MASTER);
    assertRect(second, STACK);

    second.caption = "Floating tools";
    second.captionChanged.emit();
    assertRect(first, FULL);
    assertRect(second, STACK);

    second.caption = "Main";
    second.captionChanged.emit();
    assertRect(first, MASTER);
    assertRect(second, STACK);
});

test("closing the master promotes the next window", () => {
    const harness = createHarness();
    const first = harness.addWindow({ id: "one" });
    const second = harness.addWindow({ id: "two" });
    const third = harness.addWindow({ id: "three" });

    harness.removeWindow(first);
    assertRect(second, MASTER);
    assertRect(third, STACK);
});

test("fullscreen maximized and minimized windows are excluded", () => {
    const states = [
        { property: "fullScreen", value: true, restored: false, signal: "fullScreenChanged" },
        { property: "maximizeMode", value: 3, restored: 0, signal: "maximizedChanged" },
        { property: "minimized", value: true, restored: false, signal: "minimizedChanged" }
    ];
    for (const state of states) {
        const harness = createHarness();
        const first = harness.addWindow({ id: "one" });
        const second = harness.addWindow({ id: "two" });
        const third = harness.addWindow({ id: "three" });
        const original = rectOf(second);

        second[state.property] = state.value;
        second[state.signal].emit();
        assertRect(first, MASTER);
        assertRect(second, original);
        assertRect(third, STACK);

        second[state.property] = state.restored;
        second[state.signal].emit();
        assertRect(first, MASTER);
        assertRect(second, STACK_TOP);
        assertRect(third, STACK_BOTTOM);
    }
});

test("shortcuts promote the active window and toggle manual floating", () => {
    const harness = createHarness();
    const first = harness.addWindow({ id: "one" });
    const second = harness.addWindow({ id: "two" });
    const third = harness.addWindow({ id: "three" });

    harness.activate(third);
    harness.shortcuts["Meta+Shift+M"]();
    assertRect(third, MASTER);
    assertRect(first, STACK_TOP);
    assertRect(second, STACK_BOTTOM);

    harness.activate(second);
    harness.shortcuts["Meta+Shift+F"]();
    assertRect(third, MASTER);
    assertRect(first, STACK);
    assertRect(second, STACK_BOTTOM);

    harness.shortcuts["Meta+Shift+F"]();
    assertRect(third, MASTER);
    assertRect(first, STACK_TOP);
    assertRect(second, STACK_BOTTOM);
});

test("outputs and current desktops have independent layouts", () => {
    const firstScreen = makeOutput("DP-1", rect(0, 0, 1200, 800));
    const secondScreen = makeOutput("HDMI-1", rect(1200, 0, 1000, 700));
    const firstDesktop = makeDesktop(1);
    const secondDesktop = makeDesktop(2);
    const harness = createHarness({
        screens: [firstScreen, secondScreen],
        desktops: [firstDesktop, secondDesktop]
    });

    const first = harness.addWindow({ id: "one", output: firstScreen, desktop: firstDesktop });
    const second = harness.addWindow({ id: "two", output: secondScreen, desktop: firstDesktop });
    const hiddenGeometry = rect(30, 40, 500, 300);
    const third = harness.addWindow({
        id: "three",
        output: firstScreen,
        desktop: secondDesktop,
        frameGeometry: hiddenGeometry
    });
    assertRect(first, FULL);
    assertRect(second, rect(1208, 8, 984, 684));
    assertRect(third, hiddenGeometry);

    const fourth = harness.addWindow({ id: "four", output: firstScreen, desktop: firstDesktop });
    assertRect(first, MASTER);
    assertRect(fourth, STACK);
    assertRect(second, rect(1208, 8, 984, 684));
    assertRect(third, hiddenGeometry);

    harness.switchDesktop(firstScreen, secondDesktop);
    assertRect(third, FULL);
    assertRect(first, MASTER);
    assertRect(fourth, STACK);

    harness.switchDesktop(firstScreen, firstDesktop);
    assertRect(first, MASTER);
    assertRect(fourth, STACK);
    assertRect(third, FULL);
});

test("output geometry changes retile existing windows", () => {
    const harness = createHarness();
    const window = harness.addWindow();
    harness.screens[0].geometry = rect(0, 0, 1000, 700);
    harness.screens[0].geometryChanged.emit();
    assertRect(window, rect(8, 8, 984, 684));
});

test("native tiles are detached even when geometry already matches", () => {
    const harness = createHarness();
    const window = harness.addWindow({ frameGeometry: FULL, tile: {} });
    assert.equal(window.tile, null);
    assertRect(window, FULL);
});
