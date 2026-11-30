import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog.tsx";
import { OriginNote } from "./OriginNote.tsx";

export function AboutDialog() {
  return (
    <Dialog>
      <DialogTrigger className="text-sm font-extrabold underline decoration-tawny decoration-2 underline-offset-4">
        About
      </DialogTrigger>
      <DialogContent title="About">
        <OriginNote className="text-left text-base text-ink" />
        <p className="mt-4 text-sm leading-relaxed text-ink/75">
          The cards on the table are the Exploding Kittens base game, under their real names. Placeholder art sits in
          for the licensed drawings.
        </p>
      </DialogContent>
    </Dialog>
  );
}
