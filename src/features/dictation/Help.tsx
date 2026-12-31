import { useState, type ReactNode } from "react";
import { CircleQuestionMark } from "lucide-react";
import { Tooltip } from "radix-ui";

export function Help({
  topic,
  children,
}: {
  topic: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root open={open} onOpenChange={setOpen}>
        <Tooltip.Trigger
          type="button"
          aria-label={`Help for ${topic}`}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-accent hover:text-primary focus-visible:ring-2 focus-visible:ring-ring data-[state=instant-open]:text-primary"
          onClick={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
        >
          <CircleQuestionMark size={16} aria-hidden="true" />
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="top"
            sideOffset={5}
            collisionPadding={12}
            className="z-50 max-w-[min(21rem,calc(100vw-24px))] rounded-xl bg-[#142e2a] px-4 py-3 text-sm leading-relaxed text-white shadow-lg"
          >
            {children}
            <Tooltip.Arrow className="fill-[#142e2a]" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
