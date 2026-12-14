import {
    type CSSProperties,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
    useEffect,
    useRef,
    useState,
} from "react";
import {
    beginDrawerGesture,
    chainHasHorizontalOverflow,
    DRAWER_EDGE_PX,
    DRAWER_SNAP_MS,
    type DrawerGesture,
    type DrawerOrigin,
    type DrawerPoint,
    type DrawerSide,
    drawerTranslateX,
    endDrawerGesture,
    estimateDrawerWidth,
    moveDrawerGesture,
    type OverflowNode,
    skipsDrawerSwipe,
} from "./drawer-gesture.ts";

export { DRAWER_EDGE_PX };

export type DrawerSwipeVisual = {
    progress: number;
    /** False while the CSS transition snaps the panel the rest of the way. */
    tracking: boolean;
    width: number;
};

type UseDrawerSwipeOptions = {
    /** Media query for the mobile layout. False keeps the gesture off. */
    media: string | false;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    side: DrawerSide;
    panelRef: RefObject<HTMLElement | null>;
    /** Fixed measurement for tests. The panel is measured when omitted. */
    size?: { width: number; viewport: number };
};

function useMediaQuery(query: string | false): boolean {
    const [matches, setMatches] = useState(false);
    useEffect(() => {
        if (!query || typeof window === "undefined" || !window.matchMedia)
            return;
        const media = window.matchMedia(query);
        const update = () => setMatches(media.matches);
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, [query]);
    return matches;
}

function prefersReducedMotion(): boolean {
    return (
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
    );
}

function toPoint(event: {
    pointerId: number;
    pointerType: string;
    clientX: number;
    clientY: number;
    timeStamp: number;
    button: number;
    isPrimary?: boolean;
}): DrawerPoint {
    return {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        x: event.clientX,
        y: event.clientY,
        t: event.timeStamp,
        button: event.button,
        primary: event.isPrimary !== false,
    };
}

function controlOf(
    target: EventTarget | null,
): { tag: string; type?: string } | null {
    if (typeof Element !== "function" || !(target instanceof Element))
        return null;
    const control = target.closest(
        "input, textarea, select, [contenteditable='true'], [contenteditable='']",
    );
    if (!control) return null;
    const type = "type" in control ? String(control.type) : undefined;
    return { tag: control.tagName, type };
}

function horizontalScroller(
    target: EventTarget | null,
    panel: HTMLElement | null,
): boolean {
    if (
        typeof Element !== "function" ||
        !(target instanceof Element) ||
        !panel ||
        typeof getComputedStyle !== "function"
    )
        return false;

    const nodes: Element[] = [];
    for (
        let node: Element | null = target;
        node && panel.contains(node);
        node = node.parentElement
    ) {
        nodes.push(node);
        if (node === panel) break;
    }

    let parent: OverflowNode | null = null;
    for (let index = nodes.length - 1; index >= 0; index--) {
        const node = nodes[index];
        if (!node) continue;
        parent = {
            overflowX: getComputedStyle(node).overflowX,
            scrollWidth: node.scrollWidth,
            clientWidth: node.clientWidth,
            parent,
        };
    }
    return chainHasHorizontalOverflow(parent);
}

function readSize(
    panel: HTMLElement | null,
    size: { width: number; viewport: number } | undefined,
): { width: number; viewport: number } {
    if (size) return size;
    const viewport = typeof window === "undefined" ? 0 : window.innerWidth;
    const measured = panel?.getBoundingClientRect().width ?? 0;
    return {
        width: measured > 0 ? measured : estimateDrawerWidth(viewport),
        viewport,
    };
}

export function drawerPanelStyle(
    side: DrawerSide,
    visual: DrawerSwipeVisual,
): CSSProperties {
    return {
        transform: `translate3d(${drawerTranslateX(side, visual.progress, visual.width)}px, 0, 0)`,
        ...(visual.tracking ? { transition: "none" } : null),
    };
}

export function drawerScrimStyle(visual: DrawerSwipeVisual): CSSProperties {
    return {
        opacity: visual.progress,
        ...(visual.tracking ? { transition: "none" } : null),
    };
}

function suppressNextClick(): void {
    const swallow = (click: Event) => {
        click.preventDefault();
        click.stopPropagation();
    };
    document.addEventListener("click", swallow, { capture: true, once: true });
}

/**
 * Drag a mobile drawer from the screen edge. The finger drives `visual`;
 * distance and velocity decide the snap. A false `media` query, or any
 * pointer that is not a touch, leaves the button as the only control.
 */
export function useDrawerSwipe({
    media,
    open,
    onOpenChange,
    side,
    panelRef,
    size,
}: UseDrawerSwipeOptions): {
    mobile: boolean;
    visual: DrawerSwipeVisual | null;
    onPointerDown: (
        event: ReactPointerEvent<Element>,
        origin: DrawerOrigin,
    ) => void;
} {
    const mobile = useMediaQuery(media);
    const [visual, setVisual] = useState<DrawerSwipeVisual | null>(null);
    const gesture = useRef<DrawerGesture>({ phase: "idle" });
    const openRef = useRef(open);
    const onOpenChangeRef = useRef(onOpenChange);
    const sideRef = useRef(side);
    const mobileRef = useRef(mobile);
    const sizeRef = useRef(size);
    const stopListen = useRef<(() => void) | null>(null);
    const snap = useRef(0);
    openRef.current = open;
    onOpenChangeRef.current = onOpenChange;
    sideRef.current = side;
    mobileRef.current = mobile;
    sizeRef.current = size;

    const stop = () => {
        stopListen.current?.();
        stopListen.current = null;
    };

    useEffect(
        () => () => {
            snap.current += 1;
            stop();
        },
        [],
    );

    const release = (
        progress: number,
        width: number,
        commit: boolean | null,
    ) => {
        const generation = ++snap.current;
        if (prefersReducedMotion()) {
            setVisual(null);
            if (commit != null) onOpenChangeRef.current(commit);
            return;
        }
        // Paint the finger position with the CSS transition on, then move
        // to the snap target on the next turn so the transition runs.
        setVisual({ progress, tracking: false, width });
        globalThis.setTimeout(() => {
            if (snap.current !== generation) return;
            const settled = commit ?? openRef.current;
            setVisual({ progress: settled ? 1 : 0, tracking: false, width });
            if (commit != null) onOpenChangeRef.current(commit);
            globalThis.setTimeout(() => {
                if (snap.current !== generation) return;
                setVisual(null);
            }, DRAWER_SNAP_MS);
        }, 0);
    };

    const onPointerDown = (
        event: ReactPointerEvent<Element>,
        origin: DrawerOrigin,
    ) => {
        if (event.defaultPrevented || stopListen.current) return;
        const measured = readSize(panelRef.current, sizeRef.current);
        const blocked =
            origin === "panel" &&
            (skipsDrawerSwipe(controlOf(event.target)) ||
                horizontalScroller(event.target, panelRef.current));
        const started = beginDrawerGesture(toPoint(event), {
            enabled: mobileRef.current,
            open: openRef.current,
            side: sideRef.current,
            origin,
            viewport: measured.viewport,
            blocked,
            width: measured.width,
        });
        if (!started.track || started.gesture.phase !== "pending") return;

        snap.current += 1;
        gesture.current = started.gesture;
        const pointerId = event.pointerId;
        const width = started.gesture.width;

        const onMove = (native: PointerEvent) => {
            if (native.pointerId !== pointerId) return;
            // The panel mounts after the drag starts; follow its real width.
            const live = panelRef.current?.getBoundingClientRect().width ?? 0;
            const current = gesture.current;
            if (live > 0 && current.phase !== "idle") current.width = live;
            const next = moveDrawerGesture(gesture.current, toPoint(native));
            gesture.current = next.gesture;
            if (
                next.tracking &&
                next.progress != null &&
                next.gesture.phase === "dragging"
            ) {
                setVisual({
                    progress: next.progress,
                    tracking: true,
                    width: next.gesture.width,
                });
            }
            if (!next.track) stop();
        };
        const finish = (native: PointerEvent, kind: "up" | "cancel") => {
            if (native.pointerId !== pointerId) return;
            const current = gesture.current;
            const live = panelRef.current?.getBoundingClientRect().width ?? 0;
            if (live > 0 && current.phase === "dragging") current.width = live;
            const dragWidth =
                current.phase === "dragging" ? current.width : width;
            const next = endDrawerGesture(current, kind);
            gesture.current = { phase: "idle" };
            stop();
            if (next.suppressClick) suppressNextClick();
            if (current.phase !== "dragging" || next.progress == null) {
                setVisual(null);
                return;
            }
            release(next.progress, dragWidth, next.commit);
        };
        const onUp = (native: PointerEvent) => finish(native, "up");
        const onCancel = (native: PointerEvent) => finish(native, "cancel");
        const onTouchMove = (native: TouchEvent) => {
            if (gesture.current.phase === "dragging") native.preventDefault();
        };
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onUp);
        document.addEventListener("pointercancel", onCancel);
        document.addEventListener("touchmove", onTouchMove, { passive: false });
        stopListen.current = () => {
            document.removeEventListener("pointermove", onMove);
            document.removeEventListener("pointerup", onUp);
            document.removeEventListener("pointercancel", onCancel);
            document.removeEventListener("touchmove", onTouchMove);
        };
    };

    return { mobile, visual, onPointerDown };
}
