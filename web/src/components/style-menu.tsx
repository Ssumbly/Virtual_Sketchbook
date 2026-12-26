"use client";

import { useRef } from "react";
import { chooseCover, type Cover, COVERS, useCover } from "@/lib/covers";

const DETAILS: Record<Cover["id"], React.ReactNode> = {
  moleskine: <span className="absolute inset-y-0 right-1.5 w-1 bg-black" />,
  "brown-leather": <span className="absolute inset-1 rounded-sm border border-dashed border-[#dcb98a]" />,
  "maroon-leather": <span className="absolute inset-1 border border-[#e0b964]" />,
};

export default function StyleMenu({ onChoose }: { onChoose: () => void }) {
  const cover = useCover();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        popoverTarget="style-menu"
        className="pointer-events-auto rounded-full px-2 py-2.5 sm:px-5 font-medium hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Style
      </button>
      <div
        ref={menu}
        id="style-menu"
        popover="auto"
        className="pointer-events-auto fixed inset-auto top-20 right-5 m-0 rounded-2xl bg-[#f6efdf] p-2 text-[#17211c] shadow-xl"
      >
        <fieldset>
          <legend className="px-3 pt-2 pb-1 text-sm">Sketchbook style</legend>
          {COVERS.map((option) => (
            <label
              key={option.id}
              className="flex cursor-pointer items-center gap-4 rounded-xl px-3 py-2 hover:bg-black/5 has-checked:bg-black/10 has-checked:font-medium has-focus-visible:outline-2"
            >
              <input
                type="radio"
                name="cover"
                className="sr-only"
                checked={option.id === cover.id}
                onChange={() => {
                  chooseCover(option);
                  onChoose();
                }}
                // A click has settled on one; arrow keys may still be looking through them.
                onClick={(event) => event.detail > 0 && menu.current?.hidePopover()}
              />
              <span
                aria-hidden
                className="relative h-14 w-10.5 shrink-0 rounded-r-md rounded-l-xs shadow-md"
                style={{ background: `linear-gradient(90deg, #0006, transparent 14%), ${option.color}` }}
              >
                {DETAILS[option.id]}
              </span>
              <span className="pr-6 whitespace-nowrap">{option.name}</span>
            </label>
          ))}
        </fieldset>
      </div>
    </>
  );
}
