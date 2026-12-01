import { CARD_INFO, cardName, type CardType } from "@jackals/engine";
import { useState } from "react";
import { cn } from "@/lib/utils.ts";

export function CardFace({
  type,
  selected = false,
  compact = false,
  disabled = false,
  onClick,
}: {
  type: CardType;
  selected?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const info = CARD_INFO[type];
  const [failedType, setFailedType] = useState<CardType | null>(null);
  const useFull = failedType !== type;
  const src = useFull ? `/cards/full/${type}.webp` : `/cards/placeholder/${type}.svg`;
  const body = (
    <>
      <img src={src} alt="" className={useFull ? "full-face" : undefined} onError={() => setFailedType(type)} />
      {useFull ? null : <span className="title">{cardName(type)}</span>}
    </>
  );
  const className = cn("play-card", useFull && "full-face", compact && "mini", selected && "selected");
  if (!onClick) {
    return (
      <div className={className} style={{ ["--card" as string]: info.color }} aria-label={cardName(type)}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={className}
      style={{ ["--card" as string]: info.color }}
      aria-pressed={selected}
      aria-label={cardName(type)}
      disabled={disabled}
      onClick={onClick}
    >
      {body}
    </button>
  );
}
