import { Dialog as ArkDialog } from "@ark-ui/react/dialog";
import { Portal } from "@ark-ui/react/portal";
import type { FC, ReactNode } from "react";
import { useRef } from "react";
import { cn } from "../lib/cn.ts";
import {
    DRAWER_EDGE_PX,
    drawerPanelStyle,
    drawerScrimStyle,
    useDrawerSwipe,
} from "../lib/use-drawer-swipe.ts";

export type DrawerProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    ariaLabel: string;
    children: ReactNode;
    side?: "left" | "right";
    contentClassName?: string;
    /**
     * Edge-swipe the drawer while this media query matches (touch only).
     * Omit it and the drawer stays button-controlled.
     */
    swipe?: string;
};

const SNAP =
    "polli:duration-[420ms] polli:ease-[cubic-bezier(0.22,1,0.36,1)] polli:motion-reduce:transition-none";

/** Accessible side drawer for mobile navigation and compact tools. */
export const Drawer: FC<DrawerProps> = ({
    open,
    onOpenChange,
    ariaLabel,
    children,
    side = "left",
    contentClassName,
    swipe,
}) => {
    const contentRef = useRef<HTMLDivElement>(null);
    const gesture = useDrawerSwipe({
        media: swipe ?? false,
        open,
        onOpenChange,
        side,
        panelRef: contentRef,
    });
    // Stay mounted while a snap animation still holds the panel.
    const presented = open || gesture.visual != null;

    return (
        <>
            {gesture.mobile && !presented && (
                <Portal>
                    <div
                        aria-hidden="true"
                        className={cn(
                            "polli:fixed polli:inset-y-0 polli:z-20 polli:touch-pan-y",
                            side === "right" ? "polli:right-0" : "polli:left-0",
                        )}
                        style={{ width: DRAWER_EDGE_PX }}
                        onPointerDown={(event) =>
                            gesture.onPointerDown(event, "edge")
                        }
                    />
                </Portal>
            )}
            <ArkDialog.Root
                open={presented}
                initialFocusEl={() => contentRef.current}
                onOpenChange={(details) => onOpenChange(details.open)}
            >
                <Portal>
                    <ArkDialog.Backdrop
                        className={cn(
                            "polli:fixed polli:inset-0 polli:z-[100] polli:bg-[#000]/40 polli:backdrop-blur-sm",
                            swipe && `polli:transition-opacity ${SNAP}`,
                        )}
                        style={
                            gesture.visual
                                ? drawerScrimStyle(gesture.visual)
                                : undefined
                        }
                    />
                    <ArkDialog.Positioner className="polli:pointer-events-none polli:fixed polli:inset-0 polli:z-[110] polli:h-dvh polli:overflow-hidden">
                        <ArkDialog.Content
                            ref={contentRef}
                            aria-label={ariaLabel}
                            onPointerDown={(event) =>
                                gesture.onPointerDown(event, "panel")
                            }
                            style={
                                gesture.visual
                                    ? drawerPanelStyle(side, gesture.visual)
                                    : undefined
                            }
                            className={cn(
                                "polli:pointer-events-auto polli:flex polli:h-dvh polli:w-[min(20rem,86vw)] polli:flex-col polli:overflow-hidden polli:border-theme-text-strong/10 polli:bg-app-bg polli:outline-none",
                                side === "right"
                                    ? "polli:ml-auto polli:border-l"
                                    : "polli:border-r",
                                swipe && `polli:transition-transform ${SNAP}`,
                                contentClassName,
                            )}
                        >
                            {children}
                        </ArkDialog.Content>
                    </ArkDialog.Positioner>
                </Portal>
            </ArkDialog.Root>
        </>
    );
};
