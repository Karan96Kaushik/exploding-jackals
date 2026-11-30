export function OriginNote({ className = "" }: { className?: string }) {
  return (
    <p className={`text-center text-sm leading-relaxed text-ink/70 ${className}`}>
      At a pub quiz night, Karan named the pub quiz team “Kitten and the Jackal”… and then,{" "}
      <s className="line-through">Kitten and the Ananya</s>.
    </p>
  );
}
