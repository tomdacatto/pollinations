import { describe, expect, test } from "vitest";
import {
    beginDrawerGesture,
    canBeginDrawerGesture,
    chainHasHorizontalOverflow,
    DRAWER_EDGE_PX,
    DRAWER_FLICK_PX_PER_MS,
    DRAWER_OPEN_RATIO,
    type DrawerPoint,
    dragProgress,
    endDrawerGesture,
    lockAxis,
    moveDrawerGesture,
    settleDrawerOpen,
    skipsDrawerSwipe,
} from "./drawer-gesture.ts";

const WIDTH = 200;
const VIEWPORT = 400;

function point(overrides: Partial<DrawerPoint> = {}): DrawerPoint {
    return {
        pointerId: 1,
        pointerType: "touch",
        x: 8,
        y: 40,
        t: 0,
        button: 0,
        primary: true,
        ...overrides,
    };
}

function closedInput(
    overrides: Partial<Parameters<typeof canBeginDrawerGesture>[0]> = {},
) {
    return {
        enabled: true,
        open: false,
        side: "left" as const,
        origin: "edge" as const,
        x: 8,
        viewport: VIEWPORT,
        pointerType: "touch",
        button: 0,
        primary: true,
        blocked: false,
        width: WIDTH,
        ...overrides,
    };
}

describe("drawer swipe gesture", () => {
    test("opens once a slow drag passes the distance threshold", () => {
        const below = dragProgress(
            "left",
            false,
            WIDTH * DRAWER_OPEN_RATIO - 1,
            WIDTH,
        );
        const at = dragProgress(
            "left",
            false,
            WIDTH * DRAWER_OPEN_RATIO,
            WIDTH,
        );
        expect(settleDrawerOpen("left", below, 0)).toBe(false);
        expect(settleDrawerOpen("left", at, 0)).toBe(true);
    });

    test("a flick snaps open before the distance threshold", () => {
        const progress = dragProgress("left", false, 16, WIDTH);
        expect(progress).toBeLessThan(DRAWER_OPEN_RATIO);
        expect(settleDrawerOpen("left", progress, DRAWER_FLICK_PX_PER_MS)).toBe(
            true,
        );
        expect(
            settleDrawerOpen("left", progress, DRAWER_FLICK_PX_PER_MS - 0.01),
        ).toBe(false);
    });

    test("a flick snaps a mostly-open drawer closed", () => {
        const progress = dragProgress("left", true, -12, WIDTH);
        expect(progress).toBeGreaterThan(DRAWER_OPEN_RATIO);
        expect(
            settleDrawerOpen("left", progress, -DRAWER_FLICK_PX_PER_MS),
        ).toBe(false);
    });

    test("a slow close swipe commits only past the threshold", () => {
        const started = beginDrawerGesture(point({ x: 180, y: 80 }), {
            ...closedInput(),
            open: true,
            origin: "panel",
        });
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 180 - WIDTH * 0.7, y: 82, t: 200 }),
        );
        const ended = endDrawerGesture(moved.gesture, "up");
        expect(ended.commit).toBe(false);
        expect(ended.suppressClick).toBe(true);
    });

    test("a short close swipe leaves the drawer open", () => {
        const started = beginDrawerGesture(point({ x: 180 }), {
            ...closedInput(),
            open: true,
            origin: "panel",
        });
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 170, y: 40, t: 200 }),
        );
        expect(endDrawerGesture(moved.gesture, "up").commit).toBeNull();
    });

    test("ignores a vertical move and does not claim the touch", () => {
        const started = beginDrawerGesture(point(), closedInput());
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 12, y: 80, t: 30 }),
        );
        expect(lockAxis(4, 40)).toBe("vertical");
        expect(moved.gesture.phase).toBe("ignored");
        expect(moved.preventScroll).toBe(false);
        expect(moved.track).toBe(false);
        expect(endDrawerGesture(moved.gesture, "up").commit).toBeNull();
    });

    test("stays pending until the finger leaves the slop", () => {
        const started = beginDrawerGesture(point(), closedInput());
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 12, y: 44, t: 16 }),
        );
        expect(moved.gesture.phase).toBe("pending");
        expect(moved.preventScroll).toBe(false);
        expect(moved.track).toBe(true);
    });

    test("does not start on desktop, with a mouse, or outside the edge", () => {
        expect(canBeginDrawerGesture(closedInput({ enabled: false }))).toBe(
            false,
        );
        expect(
            canBeginDrawerGesture(closedInput({ pointerType: "mouse" })),
        ).toBe(false);
        expect(
            canBeginDrawerGesture(closedInput({ x: DRAWER_EDGE_PX + 8 })),
        ).toBe(false);
        expect(canBeginDrawerGesture(closedInput({ button: 2 }))).toBe(false);
        expect(canBeginDrawerGesture(closedInput({ primary: false }))).toBe(
            false,
        );
    });

    test("a closed drawer ignores a swipe away from the screen", () => {
        const started = beginDrawerGesture(point({ x: 16 }), closedInput());
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 0, y: 16, t: 20 }),
        );
        expect(moved.gesture.phase).toBe("ignored");
        expect(moved.preventScroll).toBe(false);
    });

    test("opens a right-edge drawer by dragging left", () => {
        const started = beginDrawerGesture(
            point({ x: VIEWPORT - 4 }),
            closedInput({ side: "right", x: VIEWPORT - 4 }),
        );
        expect(started.track).toBe(true);
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: VIEWPORT - 4 - WIDTH * 0.5, y: 42, t: 180 }),
        );
        expect(moved.progress).toBeGreaterThan(DRAWER_OPEN_RATIO);
        expect(endDrawerGesture(moved.gesture, "up").commit).toBe(true);
    });

    test("a cancelled drag does not change the drawer", () => {
        const started = beginDrawerGesture(point(), closedInput());
        const moved = moveDrawerGesture(
            started.gesture,
            point({ x: 8 + WIDTH, y: 40, t: 40 }),
        );
        const ended = endDrawerGesture(moved.gesture, "cancel");
        expect(ended.commit).toBeNull();
        expect(ended.suppressClick).toBe(false);
    });

    test("skips text controls and horizontal scrollers", () => {
        expect(skipsDrawerSwipe({ tag: "textarea" })).toBe(true);
        expect(skipsDrawerSwipe({ tag: "input", type: "text" })).toBe(true);
        expect(skipsDrawerSwipe({ tag: "input", type: "range" })).toBe(true);
        expect(skipsDrawerSwipe({ tag: "input", type: "checkbox" })).toBe(
            false,
        );
        expect(skipsDrawerSwipe(null)).toBe(false);
        expect(
            canBeginDrawerGesture(
                closedInput({ open: true, origin: "panel", blocked: true }),
            ),
        ).toBe(false);

        const scroller = {
            overflowX: "auto",
            scrollWidth: 800,
            clientWidth: 300,
            parent: {
                overflowX: "hidden",
                scrollWidth: 300,
                clientWidth: 300,
                parent: null,
            },
        };
        expect(chainHasHorizontalOverflow(scroller)).toBe(true);
        expect(
            chainHasHorizontalOverflow({
                overflowX: "auto",
                scrollWidth: 300,
                clientWidth: 300,
                parent: null,
            }),
        ).toBe(false);
    });

    test("a right-drawer flick follows the finger, not screen-right", () => {
        expect(settleDrawerOpen("right", 0.1, -DRAWER_FLICK_PX_PER_MS)).toBe(
            true,
        );
        expect(settleDrawerOpen("right", 0.9, DRAWER_FLICK_PX_PER_MS)).toBe(
            false,
        );
    });
});
