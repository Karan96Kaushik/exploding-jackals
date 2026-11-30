import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils.ts";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  title,
}: {
  className?: string;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/40" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 max-h-[85dvh] w-[min(32rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-3xl border-[3px] border-ink bg-paper p-5 shadow-[8px_8px_0_#24180f]",
          className,
        )}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <DialogPrimitive.Title className="display text-2xl">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Close className="rounded-full border-2 border-ink p-1" aria-label="Close">
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
