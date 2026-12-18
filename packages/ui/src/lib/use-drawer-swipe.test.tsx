import { type ReactElement, useRef } from "react";
import { act, create } from "react-test-renderer";
import { beforeEach, expect, test, vi } from "vitest";
import { drawerPanelStyle, useDrawerSwipe } from "./use-drawer-swipe.ts";

type Listener = (event: Event) => void;

function installDom(reducedMotion: boolean) {
    const listeners = new Map<string, Set<Listener>>();
    const add = (type: string, listener: Listener) => {
        let set = listeners.get(type);
        if (!set) {
            set = new Set();
            listeners.set(type, set);
        }
        set.add(listener);
    };
    const remove = (type: string, listener: Listener) => {
        listeners.get(type)?.delete(listener);
    };
    vi.stubGlobal("document", {
        addEventListener: add,
        removeEventListener: remove,
    });
    vi.stubGlobal("window", {
        matchMedia: (query: string) => ({
            matches: query.includes("reduce")
                ? reducedMotion
                : query.includes("max-width"),
            addEventListener() {},
            removeEventListener() {},
        }),
        innerWidth: 400,
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    return {
        dispatch(type: string, event: object) {
            for (const listener of [...(listeners.get(type) ?? [])]) {
                listener(event as Event);
            }
        },
    };
}

function pointer(overrides: Record<string, unknown> = {}) {
    return {
        pointerId: 1,
        pointerType: "touch",
        clientX: 8,
        clientY: 30,
        timeStamp: 0,
        button: 0,
        isPrimary: true,
        defaultPrevented: false,
        target: null,
        preventDefault() {},
        ...overrides,
    };
}

function Fixture({
    open,
    onOpenChange,
    media,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    media: string | false;
}) {
    const panelRef = useRef<HTMLDivElement>(null);
    const swipe = useDrawerSwipe({
        media,
        open,
        onOpenChange,
        side: "left",
        panelRef,
        size: { width: 200, viewport: 400 },
    });
    const style = swipe.visual
        ? drawerPanelStyle("left", swipe.visual)
        : undefined;
    return (
        <div>
            <div
                data-edge
                onPointerDown={(event) => swipe.onPointerDown(event, "edge")}
            />
            <div
                data-panel
                data-progress={swipe.visual?.progress ?? ""}
                data-tracking={swipe.visual?.tracking ? "yes" : "no"}
                style={style}
                onPointerDown={(event) => swipe.onPointerDown(event, "panel")}
            />
        </div>
    );
}

async function render(element: ReactElement) {
    let renderer: ReturnType<typeof create> | undefined;
    await act(async () => {
        renderer = create(element);
    });
    if (!renderer) throw new Error("renderer missing");
    return renderer;
}

beforeEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

test("dragging from the edge follows the finger, then snaps open", async () => {
    vi.useFakeTimers();
    const dom = installDom(false);
    const onOpenChange = vi.fn();
    const renderer = await render(
        <Fixture
            open={false}
            onOpenChange={onOpenChange}
            media="(max-width: 1023px)"
        />,
    );
    const edge = renderer.root.findByProps({ "data-edge": true });

    await act(async () => {
        edge.props.onPointerDown(pointer());
        dom.dispatch("pointermove", pointer({ clientX: 120, timeStamp: 30 }));
    });
    const panel = renderer.root.findByProps({ "data-panel": true });
    expect(panel.props["data-tracking"]).toBe("yes");
    expect(panel.props.style.transition).toBe("none");
    expect(panel.props.style.transform).toContain("translate3d");
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
        dom.dispatch("pointerup", pointer({ clientX: 120, timeStamp: 200 }));
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(
        renderer.root.findByProps({ "data-panel": true }).props[
            "data-tracking"
        ],
    ).toBe("no");

    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
    });
    expect(onOpenChange).toHaveBeenCalledWith(true);
    await act(async () => renderer.unmount());
});

test("a vertical touch never opens the drawer", async () => {
    const dom = installDom(false);
    const onOpenChange = vi.fn();
    const renderer = await render(
        <Fixture
            open={false}
            onOpenChange={onOpenChange}
            media="(max-width: 1023px)"
        />,
    );
    const edge = renderer.root.findByProps({ "data-edge": true });
    await act(async () => {
        edge.props.onPointerDown(pointer());
        dom.dispatch(
            "pointermove",
            pointer({ clientX: 10, clientY: 90, timeStamp: 20 }),
        );
        dom.dispatch(
            "pointerup",
            pointer({ clientX: 10, clientY: 90, timeStamp: 40 }),
        );
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(
        renderer.root.findByProps({ "data-panel": true }).props[
            "data-tracking"
        ],
    ).toBe("no");
    await act(async () => renderer.unmount());
});

test("mouse and desktop widths do not drag", async () => {
    installDom(false);
    const onOpenChange = vi.fn();
    const desktop = await render(
        <Fixture open={false} onOpenChange={onOpenChange} media={false} />,
    );
    const edge = desktop.root.findByProps({ "data-edge": true });
    await act(async () => {
        edge.props.onPointerDown(pointer({ clientX: 160 }));
    });
    expect(onOpenChange).not.toHaveBeenCalled();

    const mouse = await render(
        <Fixture
            open={false}
            onOpenChange={onOpenChange}
            media="(max-width: 1023px)"
        />,
    );
    await act(async () => {
        mouse.root
            .findByProps({ "data-edge": true })
            .props.onPointerDown(
                pointer({ pointerType: "mouse", clientX: 160 }),
            );
    });
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => {
        desktop.unmount();
        mouse.unmount();
    });
});

test("reduced motion snaps without waiting out the slide", async () => {
    const dom = installDom(true);
    const onOpenChange = vi.fn();
    const renderer = await render(
        <Fixture
            open={false}
            onOpenChange={onOpenChange}
            media="(max-width: 1023px)"
        />,
    );
    await act(async () => {
        renderer.root
            .findByProps({ "data-edge": true })
            .props.onPointerDown(pointer());
        dom.dispatch("pointermove", pointer({ clientX: 140, timeStamp: 40 }));
        dom.dispatch("pointerup", pointer({ clientX: 140, timeStamp: 80 }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(
        renderer.root.findByProps({ "data-panel": true }).props[
            "data-progress"
        ],
    ).toBe("");
    await act(async () => renderer.unmount());
});

test("swiping the open panel closed notifies the button state", async () => {
    const dom = installDom(true);
    const onOpenChange = vi.fn();
    const renderer = await render(
        <Fixture
            open
            onOpenChange={onOpenChange}
            media="(max-width: 1023px)"
        />,
    );
    await act(async () => {
        renderer.root
            .findByProps({ "data-panel": true })
            .props.onPointerDown(pointer({ clientX: 180, clientY: 40 }));
        dom.dispatch(
            "pointermove",
            pointer({ clientX: 20, clientY: 44, timeStamp: 30 }),
        );
        dom.dispatch(
            "pointerup",
            pointer({ clientX: 20, clientY: 44, timeStamp: 60 }),
        );
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await act(async () => renderer.unmount());
});
