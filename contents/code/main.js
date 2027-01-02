var MASTER_FACTOR = 0.55;
var GAP_SIZE = 4;
var WINDOW_RULES = [];

var FLOATING_PROPERTIES = [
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

var RULE_PROPERTIES = [
    "resourceClass",
    "resourceName",
    "desktopFileName",
    "caption",
    "windowRole"
];

var records = [];
var connectedOutputs = [];
var applyingGeometry = false;

function connectSignal(signal, callback) {
    if (signal && signal.connect) {
        signal.connect(callback);
    }
}

function sameWindow(first, second) {
    if (first === second) {
        return true;
    }
    if (!first || !second) {
        return false;
    }
    if (first.internalId !== undefined && second.internalId !== undefined) {
        return String(first.internalId) === String(second.internalId);
    }
    return false;
}

function sameOutput(first, second) {
    if (first === second) {
        return true;
    }
    if (!first || !second) {
        return false;
    }
    if (first.name && second.name) {
        return first.name === second.name;
    }
    return false;
}

function sameDesktop(first, second) {
    if (first === second) {
        return true;
    }
    if (!first || !second) {
        return false;
    }
    if (first.id !== undefined && second.id !== undefined) {
        return String(first.id) === String(second.id);
    }
    return first.x11DesktopNumber === second.x11DesktopNumber;
}

function findRecord(window) {
    for (var i = 0; i < records.length; ++i) {
        if (sameWindow(records[i].window, window)) {
            return records[i];
        }
    }
    return null;
}

function matchesValue(actual, expected) {
    var value = actual === undefined || actual === null ? "" : String(actual);
    if (expected instanceof RegExp) {
        expected.lastIndex = 0;
        return expected.test(value);
    }
    return value.toLowerCase().indexOf(String(expected).toLowerCase()) !== -1;
}

function matchingRule(window) {
    for (var i = 0; i < WINDOW_RULES.length; ++i) {
        var rule = WINDOW_RULES[i];
        var hasCriterion = false;
        var matches = true;
        for (var j = 0; j < RULE_PROPERTIES.length; ++j) {
            var property = RULE_PROPERTIES[j];
            if (rule[property] === undefined) {
                continue;
            }
            hasCriterion = true;
            if (!matchesValue(window[property], rule[property])) {
                matches = false;
                break;
            }
        }
        if (hasCriterion && matches) {
            return rule;
        }
    }
    return null;
}

function hasFloatingProperty(window) {
    for (var i = 0; i < FLOATING_PROPERTIES.length; ++i) {
        if (window[FLOATING_PROPERTIES[i]]) {
            return true;
        }
    }
    return false;
}

function isRestored(window) {
    return !window.fullScreen && !window.minimized && !window.maximizeMode;
}

function shouldTile(record) {
    var window = record.window;
    if (window.managed === false || window.deleted || !window.normalWindow) {
        return false;
    }
    if (!isRestored(window)) {
        return false;
    }
    if (record.manualFloating !== null) {
        return !record.manualFloating;
    }
    if (hasFloatingProperty(window) || window.resizeable === false) {
        return false;
    }
    var rule = matchingRule(window);
    return rule ? rule.float === false : true;
}

function windowOnDesktop(window, desktop) {
    if (window.onAllDesktops) {
        return true;
    }
    var desktops = window.desktops || [];
    if (desktops.length === 0) {
        return true;
    }
    for (var i = 0; i < desktops.length; ++i) {
        if (sameDesktop(desktops[i], desktop)) {
            return true;
        }
    }
    return false;
}

function windowOnCurrentActivity(window) {
    var activities = window.activities || [];
    if (activities.length === 0) {
        return true;
    }
    for (var i = 0; i < activities.length; ++i) {
        if (String(activities[i]) === String(workspace.currentActivity)) {
            return true;
        }
    }
    return false;
}

function buildGroups() {
    var groups = [];
    var screens = workspace.screens || [];
    var desktops = workspace.desktops || [];
    for (var screenIndex = 0; screenIndex < screens.length; ++screenIndex) {
        var screen = screens[screenIndex];
        var desktop = typeof workspace.currentDesktopForScreen === "function"
            ? workspace.currentDesktopForScreen(screen)
            : workspace.currentDesktop;
        if (!desktop && desktops.length > 0) {
            desktop = desktops[0];
        }
        if (!desktop) {
            continue;
        }
        var members = [];
        for (var recordIndex = 0; recordIndex < records.length; ++recordIndex) {
            var record = records[recordIndex];
            var window = record.window;
            if (!sameOutput(window.output, screen)) {
                continue;
            }
            if (!windowOnDesktop(window, desktop) || !windowOnCurrentActivity(window)) {
                continue;
            }
            if (shouldTile(record)) {
                members.push(record);
            }
        }
        if (members.length > 0) {
            groups.push({
                screen: screen,
                desktop: desktop,
                members: members
            });
        }
    }
    return groups;
}

function sameRect(first, second) {
    if (!first || !second) {
        return false;
    }
    return Math.abs(first.x - second.x) < 0.5 &&
        Math.abs(first.y - second.y) < 0.5 &&
        Math.abs(first.width - second.width) < 0.5 &&
        Math.abs(first.height - second.height) < 0.5;
}

function detachNativeTile(window) {
    if (window.tile) {
        window.tile = null;
    }
}

function applyGeometry(window, geometry) {
    detachNativeTile(window);
    if (sameRect(window.frameGeometry, geometry)) {
        return;
    }
    window.frameGeometry = {
        x: geometry.x,
        y: geometry.y,
        width: geometry.width,
        height: geometry.height
    };
}

function usableArea(screen, desktop) {
    var area = workspace.clientArea(KWin.MaximizeArea, screen, desktop);
    return {
        x: area.x + GAP_SIZE,
        y: area.y + GAP_SIZE,
        width: Math.max(1, area.width - 2 * GAP_SIZE),
        height: Math.max(1, area.height - 2 * GAP_SIZE)
    };
}

function layoutGroup(group) {
    var area = usableArea(group.screen, group.desktop);
    var members = group.members;
    if (members.length === 1) {
        applyGeometry(members[0].window, area);
        return;
    }

    var masterWidth = Math.round(area.width * MASTER_FACTOR);
    masterWidth = Math.max(1, Math.min(masterWidth, area.width - GAP_SIZE - 1));
    applyGeometry(members[0].window, {
        x: area.x,
        y: area.y,
        width: masterWidth,
        height: area.height
    });

    var stack = members.slice(1);
    var stackX = area.x + masterWidth + GAP_SIZE;
    var stackWidth = Math.max(1, area.x + area.width - stackX);
    var stackHeight = Math.max(1, (area.height - GAP_SIZE * (stack.length - 1)) / stack.length);
    for (var i = 0; i < stack.length; ++i) {
        var y = area.y + i * (stackHeight + GAP_SIZE);
        var height = i === stack.length - 1 ? area.y + area.height - y : stackHeight;
        applyGeometry(stack[i].window, {
            x: stackX,
            y: y,
            width: stackWidth,
            height: Math.max(1, height)
        });
    }
}

function retileAll() {
    if (applyingGeometry) {
        return;
    }
    var groups = buildGroups();
    applyingGeometry = true;
    try {
        for (var i = 0; i < groups.length; ++i) {
            layoutGroup(groups[i]);
        }
    } finally {
        applyingGeometry = false;
    }
}

function handleTopologyChanged(record) {
    if (record.window.move || record.window.resize) {
        return;
    }
    retileAll();
}

function handleTileChanged(record) {
    var window = record.window;
    if (!window.tile || !shouldTile(record) || applyingGeometry) {
        return;
    }
    applyingGeometry = true;
    try {
        detachNativeTile(window);
    } finally {
        applyingGeometry = false;
    }
    retileAll();
}

function connectWindow(record) {
    var window = record.window;
    connectSignal(window.outputChanged, function () {
        handleTopologyChanged(record);
    });
    connectSignal(window.desktopsChanged, retileAll);
    connectSignal(window.activitiesChanged, retileAll);
    connectSignal(window.minimizedChanged, retileAll);
    connectSignal(window.fullScreenChanged, retileAll);
    connectSignal(window.maximizedChanged, retileAll);
    connectSignal(window.captionChanged, retileAll);
    connectSignal(window.windowClassChanged, retileAll);
    connectSignal(window.interactiveMoveResizeFinished, function () {
        if (shouldTile(record)) {
            retileAll();
        }
    });
    connectSignal(window.tileChanged, function () {
        handleTileChanged(record);
    });
}

function addWindow(window, retile) {
    if (!window || window.managed === false || window.deleted || findRecord(window)) {
        return;
    }
    var record = {
        window: window,
        manualFloating: null
    };
    records.push(record);
    connectWindow(record);
    if (retile !== false) {
        retileAll();
    }
}

function removeWindow(window) {
    for (var i = 0; i < records.length; ++i) {
        if (sameWindow(records[i].window, window)) {
            records.splice(i, 1);
            retileAll();
            return;
        }
    }
}

function promoteActiveWindow() {
    var record = findRecord(workspace.activeWindow);
    if (!record || !shouldTile(record)) {
        return;
    }
    for (var i = 0; i < records.length; ++i) {
        if (records[i] === record) {
            records.splice(i, 1);
            records.unshift(record);
            break;
        }
    }
    retileAll();
}

function toggleActiveFloating() {
    var record = findRecord(workspace.activeWindow);
    if (!record || !record.window.normalWindow) {
        return;
    }
    record.manualFloating = shouldTile(record);
    retileAll();
}

function connectOutputs() {
    var screens = workspace.screens || [];
    for (var i = 0; i < screens.length; ++i) {
        var screen = screens[i];
        if (connectedOutputs.indexOf(screen) !== -1) {
            continue;
        }
        connectedOutputs.push(screen);
        connectSignal(screen.geometryChanged, retileAll);
        connectSignal(screen.changed, retileAll);
    }
}

connectSignal(workspace.windowAdded, function (window) {
    addWindow(window, true);
});
connectSignal(workspace.windowRemoved, removeWindow);
connectSignal(workspace.currentDesktopChanged, retileAll);
connectSignal(workspace.desktopsChanged, retileAll);
connectSignal(workspace.currentActivityChanged, retileAll);
connectSignal(workspace.virtualScreenGeometryChanged, retileAll);
connectSignal(workspace.screensChanged, function () {
    connectOutputs();
    retileAll();
});

connectOutputs();

var initialWindows = workspace.stackingOrder || [];
for (var i = 0; i < initialWindows.length; ++i) {
    addWindow(initialWindows[i], false);
}
retileAll();

if (typeof registerShortcut === "function") {
    registerShortcut(
        "Master Tiling: Promote active window",
        "Promote the active window to the master pane",
        "Meta+Shift+M",
        promoteActiveWindow
    );
    registerShortcut(
        "Master Tiling: Toggle floating",
        "Toggle the active window between tiled and floating",
        "Meta+Shift+F",
        toggleActiveFloating
    );
}
