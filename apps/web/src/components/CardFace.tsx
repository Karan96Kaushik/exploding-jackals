import { artFile, CARD_INFO, cardName, type CardType } from "@jackals/engine";
import { useState } from "react";
import { cn } from "@/lib/utils.ts";

export function CardFace({
  id,
  type,
  selected = false,
  compact = false,
  disabled = false,
  motion,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  id?: string;
  type: CardType;
  selected?: boolean;
  compact?: boolean;
  disabled?: boolean;
  motion?: string;
  onClick?: () => void;
  onPointerDown?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel?: (event: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  const info = CARD_INFO[type];
  const key = `${id ?? ""}:${type}`;
  const [miss, setMiss] = useState<{ key: string; step: number } | null>(null);
  const step = miss?.key === key ? miss.step : 0;
  const variantName = artFile({ id, type });
  const alias = `${type}.webp`;
  const useVariant = step === 0 && variantName !== alias;
  const useFull = step < 2;
  const src = useFull ? `/cards/full/${useVariant ? variantName : alias}` : `/cards/placeholder/${type}.svg`;
  const body = (
    <>
      <img
        src={src}
        alt=""
        className={useFull ? "full-face" : undefined}
        onError={() => setMiss({ key, step: useVariant ? 1 : 2 })}
      />
      {useFull ? null : <span className="title">{cardName(type)}</span>}
    </>
  );
  const className = cn("play-card", useFull && "full-face", compact && "mini", selected && "selected", motion);
  if (!onClick) {
    return (
      <div className={className} data-card={id} style={{ ["--card" as string]: info.color }} aria-label={cardName(type)}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={className}
      data-card={id}
      style={{ ["--card" as string]: info.color }}
      aria-pressed={selected}
      aria-label={cardName(type)}
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {body}
    </button>
  );
}
