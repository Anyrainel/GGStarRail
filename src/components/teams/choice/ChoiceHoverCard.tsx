import { Popover } from "radix-ui";
import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * Hover previews a ranking row; clicking pins its detail until an outside click.
 */
export function ChoiceHoverCard({
  children,
  content,
}: {
  children: ReactElement;
  content: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearTimer() {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );

  function preview() {
    clearTimer();
    timer.current = setTimeout(() => {
      timer.current = null;
      setOpen(true);
    }, 300);
  }

  function leave() {
    clearTimer();
    if (!pinned.current)
      timer.current = setTimeout(() => {
        timer.current = null;
        setOpen(false);
      }, 100);
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        clearTimer();
        pinned.current = false;
        setOpen(next);
      }}
    >
      <Popover.Trigger
        asChild
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") preview();
        }}
        onPointerLeave={leave}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) {
            clearTimer();
            setOpen(true);
          }
        }}
        onClick={(event) => {
          event.preventDefault();
          clearTimer();
          pinned.current = true;
          // A preview is already mounted, so Radix won't run open autofocus again.
          if (open)
            panel.current
              ?.querySelector<HTMLElement>("button:enabled")
              ?.focus();
          setOpen(true);
        }}
      >
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={panel}
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 max-h-[min(40rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md outline-hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          onPointerEnter={clearTimer}
          onPointerLeave={leave}
          onOpenAutoFocus={(event) => {
            if (!pinned.current) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            // Hover dismissal must not return focus and reopen the preview.
            event.preventDefault();
          }}
          data-choice-hover-card
        >
          {open && content}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
