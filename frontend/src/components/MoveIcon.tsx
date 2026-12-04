import type { ReactNode } from "react";
import { Move } from "../types";

// Drawn as objects, matching the Turkish names: a stone, a sheet, a pair of scissors.
// The lines wobble on purpose: they should look drawn with a pen in a notebook.
const PATHS: Record<Move, ReactNode> = {
  rock: (
    <>
      <path d="M19 61c2-10 5-21 8-29 7-5 15-10 23-13 9 2 18 4 26 8 4 8 7 17 9 25-4 8-8 16-12 23-11 2-23 4-34 6-7-6-13-13-20-20z" />
      <path d="M28 34c6 5 11 11 17 16 10-8 21-16 31-23M45 50c-1 10-3 21-4 31M45 50c13 1 27 1 40 2" />
    </>
  ),
  paper: (
    <>
      <path d="M27 13c12 0 24-1 35 0 5 5 11 10 16 16 1 20 0 40 1 59-17 1-35 0-52 1 0-25 1-50 0-76z" />
      <path d="M62 13c0 5 1 11 0 16 5 0 11 1 16 0M37 46c10 0 21 1 31 0M37 58c10 1 21 0 31 1M37 70c7 0 14 1 21 0" />
    </>
  ),
  scissors: (
    <>
      <path d="M18 74c0-7 6-13 13-12 7 1 11 7 10 13-1 7-8 11-14 10-5-1-9-6-9-11zM59 75c0-7 6-12 13-12 6 1 11 6 10 13-1 6-7 10-13 9-6-1-10-5-10-10z" />
      <path d="M37 64c12-17 23-34 35-51M63 64C51 47 40 30 28 13" />
    </>
  )
};

export function MoveIcon({ move, size = 48 }: { move: Move; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="move-icon"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={3.5}
      viewBox="0 0 100 100"
      width={size}
    >
      {PATHS[move]}
    </svg>
  );
}
