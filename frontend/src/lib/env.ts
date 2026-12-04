/** True in the static GitHub Pages build, where the game engine runs inside the browser. */
export const IS_DEMO = import.meta.env.VITE_DEMO === "1";

/** Site root with the deploy base (e.g. `/online-tas-kagit-makas/` on Pages), always ending in `/`. */
export const BASE_PATH = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
