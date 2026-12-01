import { cn } from "@/lib/utils.ts";

export function OriginNote({ className }: { className?: string }) {
  return (
    <p role="status" className={cn("text-sm leading-relaxed text-ink", className)}>
      At a pub quiz night, Karan named the pub quiz team <s className="line-through">Kitten and the Jackal</s>… and then, “Kitten and the Ananya”.
    </p>
  );
}
