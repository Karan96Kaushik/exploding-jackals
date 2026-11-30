import * as React from "react";
import { cn } from "@/lib/utils.ts";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-11 w-full rounded-2xl border-[3px] border-ink bg-white px-3 text-base shadow-[3px_3px_0_#24180f] outline-none placeholder:text-ink/40 focus:bg-sand/40",
        className,
      )}
      {...props}
    />
  );
}
