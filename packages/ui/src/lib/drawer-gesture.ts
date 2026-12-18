/** Screen-edge width that can start a swipe. Small so the browser back-swipe keeps the rest of the screen. */
export const DRAWER_EDGE_PX = 20;
/** Movement before a touch is treated as horizontal (drawer) or vertical (scroll). */
export const DRAWER_AXIS_SLOP_PX = 10;
/** Fraction of the drawer width that snaps it open when the finger is slow. */
export const DRAWER_OPEN_RATIO = 0.35;
/** Flick faster than this (px/ms) snaps open or closed ahead of the distance. */
export const DRAWER_FLICK_PX_PER_MS = 0.45;
/** Matches the drawer CSS transition. Reduced motion skips the wait. */
export const DRAWER_SNAP_MS = 420;

export type DrawerSide = "left" | "right";
export type DrawerOrigin = "edge" | "panel";

export type DrawerPoint = {
    pointerId: number;
    pointerType: string;
    x: number;
    y: number;
    t: number;
    button: number;
    primary: boolean;
};

export type DrawerGesture =
    | { phase: "idle" }
    | {
          phase: "pending" | "dragging" | "ignored";
          pointerId: number;
          startX: number;
          startY: number;
          lastX: number;
          lastT: number;
          vx: number;
          fromOpen: boolean;
          side: DrawerSide;
          width: number;
      };

export type DrawerGestureUpdate = {
    gesture: DrawerGesture;
    /** Finger progress while dragging, otherwise null so CSS owns the panel. */
    progress: number | null;
    tracking: boolean;
    /** True once the gesture is a horizontal drawer drag. */
    preventScroll: boolean;
    /** Keep listening until the finger lifts. */
    track: boolean;
    /** New open state when it differs from the state the gesture started in. */
    commit: boolean | null;
    suppressClick: boolean;
};

const idleUpdate = (gesture: DrawerGesture): DrawerGestureUpdate => ({
    gesture,
    progress: null,
    tracking: false,
    preventScroll: false,
    track: false,
    commit: null,
    suppressClick: false,
});

export function inDrawerEdge(
    side: DrawerSide,
    x: number,
    viewport: number,
    edge = DRAWER_EDGE_PX,
): boolean {
    if (viewport <= edge) return false;
    if (side === "left") return x >= 0 && x <= edge;
    return x >= viewport - edge && x <= viewport;
}

/** Positive when the finger moves the drawer toward open. */
export function towardOpenDelta(side: DrawerSide, dx: number): number {
    return side === "left" ? dx : -dx;
}

export function dragProgress(
    side: DrawerSide,
    fromOpen: boolean,
    dx: number,
    width: number,
): number {
    if (width <= 0) return fromOpen ? 1 : 0;
    const next = (fromOpen ? 1 : 0) + towardOpenDelta(side, dx) / width;
    return Math.min(1, Math.max(0, next));
}

export function settleDrawerOpen(
    side: DrawerSide,
    progress: number,
    vx: number,
): boolean {
    const towardOpen = side === "left" ? vx : -vx;
    if (towardOpen >= DRAWER_FLICK_PX_PER_MS) return true;
    if (towardOpen <= -DRAWER_FLICK_PX_PER_MS) return false;
    return progress >= DRAWER_OPEN_RATIO;
}

export function drawerTranslateX(
    side: DrawerSide,
    progress: number,
    width: number,
): number {
    return side === "left" ? (progress - 1) * width : (1 - progress) * width;
}

/** Shared drawer cap: `min(20rem, 86vw)`, used until the panel is measured. */
export function estimateDrawerWidth(viewport: number): number {
    return Math.min(320, Math.max(0, viewport) * 0.86);
}

export function lockAxis(
    dx: number,
    dy: number,
): "pending" | "horizontal" | "vertical" {
    if (
        Math.abs(dx) < DRAWER_AXIS_SLOP_PX &&
        Math.abs(dy) < DRAWER_AXIS_SLOP_PX
    )
        return "pending";
    return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}

const TEXT_INPUT = new Set([
    "text",
    "search",
    "email",
    "url",
    "tel",
    "password",
    "number",
    "",
]);

/** Text fields and range sliders keep their own horizontal gesture. */
export function skipsDrawerSwipe(
    control: { tag: string; type?: string } | null,
): boolean {
    if (!control) return false;
    const tag = control.tag.toLowerCase();
    if (tag === "textarea" || tag === "select") return true;
    if (tag !== "input") return true;
    const type = control.type ?? "text";
    return type === "range" || TEXT_INPUT.has(type);
}

const HORIZONTAL_OVERFLOW = new Set(["auto", "scroll", "overlay"]);

export type OverflowNode = {
    overflowX: string;
    scrollWidth: number;
    clientWidth: number;
    parent: OverflowNode | null;
};

export function chainHasHorizontalOverflow(node: OverflowNode | null): boolean {
    for (let current = node; current; current = current.parent) {
        if (
            HORIZONTAL_OVERFLOW.has(current.overflowX) &&
            current.scrollWidth > current.clientWidth + 1
        )
            return true;
    }
    return false;
}

export function canBeginDrawerGesture(input: {
    enabled: boolean;
    open: boolean;
    side: DrawerSide;
    origin: DrawerOrigin;
    x: number;
    viewport: number;
    pointerType: string;
    button: number;
    primary: boolean;
    blocked: boolean;
    width: number;
}): boolean {
    if (!input.enabled || !input.primary || input.blocked) return false;
    if (input.pointerType !== "touch" || input.button !== 0) return false;
    if (input.width <= 0 || input.viewport <= DRAWER_EDGE_PX) return false;
    if (input.open) return input.origin === "panel";
    return (
        input.origin === "edge" &&
        inDrawerEdge(input.side, input.x, input.viewport)
    );
}

function velocity(
    previous: number,
    lastX: number,
    lastT: number,
    x: number,
    t: number,
): number {
    const dt = t - lastT;
    if (dt <= 0) return previous;
    // A pause means the finger stopped; don't reuse an old flick.
    if (dt >= 80) return 0;
    return (x - lastX) / dt;
}

function draggingUpdate(
    gesture: Exclude<DrawerGesture, { phase: "idle" }> & { phase: "dragging" },
): DrawerGestureUpdate {
    const dx = gesture.lastX - gesture.startX;
    return {
        gesture,
        progress: dragProgress(
            gesture.side,
            gesture.fromOpen,
            dx,
            gesture.width,
        ),
        tracking: true,
        preventScroll: true,
        track: true,
        commit: null,
        suppressClick: false,
    };
}

export function beginDrawerGesture(
    point: DrawerPoint,
    input: {
        enabled: boolean;
        open: boolean;
        side: DrawerSide;
        origin: DrawerOrigin;
        viewport: number;
        blocked: boolean;
        width: number;
    },
): DrawerGestureUpdate {
    if (
        !canBeginDrawerGesture({
            ...input,
            x: point.x,
            pointerType: point.pointerType,
            button: point.button,
            primary: point.primary,
        })
    )
        return idleUpdate({ phase: "idle" });

    return {
        gesture: {
            phase: "pending",
            pointerId: point.pointerId,
            startX: point.x,
            startY: point.y,
            lastX: point.x,
            lastT: point.t,
            vx: 0,
            fromOpen: input.open,
            side: input.side,
            width: input.width,
        },
        progress: null,
        tracking: false,
        preventScroll: false,
        track: true,
        commit: null,
        suppressClick: false,
    };
}

export function moveDrawerGesture(
    gesture: DrawerGesture,
    point: DrawerPoint,
): DrawerGestureUpdate {
    if (gesture.phase === "idle" || gesture.phase === "ignored")
        return idleUpdate(gesture);
    if (point.pointerId !== gesture.pointerId) return idleUpdate(gesture);

    const dx = point.x - gesture.startX;
    const dy = point.y - gesture.startY;
    const vx = velocity(
        gesture.vx,
        gesture.lastX,
        gesture.lastT,
        point.x,
        point.t,
    );
    const moved = {
        ...gesture,
        lastX: point.x,
        lastT: point.t,
        vx,
    };

    if (gesture.phase === "pending") {
        const axis = lockAxis(dx, dy);
        if (axis === "pending")
            return {
                gesture: moved,
                progress: null,
                tracking: false,
                preventScroll: false,
                track: true,
                commit: null,
                suppressClick: false,
            };
        if (axis === "vertical")
            return idleUpdate({ ...moved, phase: "ignored" });
        // A closed drawer only follows a finger moving it into the screen.
        if (!gesture.fromOpen && towardOpenDelta(gesture.side, dx) <= 0)
            return idleUpdate({ ...moved, phase: "ignored" });
        return draggingUpdate({ ...moved, phase: "dragging" });
    }

    return draggingUpdate({ ...moved, phase: "dragging" });
}

export function endDrawerGesture(
    gesture: DrawerGesture,
    kind: "up" | "cancel",
): DrawerGestureUpdate {
    if (gesture.phase !== "dragging" || kind === "cancel")
        return idleUpdate({ phase: "idle" });

    const dx = gesture.lastX - gesture.startX;
    const progress = dragProgress(
        gesture.side,
        gesture.fromOpen,
        dx,
        gesture.width,
    );
    const settled = settleDrawerOpen(gesture.side, progress, gesture.vx);
    return {
        gesture: { phase: "idle" },
        progress,
        tracking: false,
        preventScroll: false,
        track: false,
        commit: settled === gesture.fromOpen ? null : settled,
        suppressClick: true,
    };
}
