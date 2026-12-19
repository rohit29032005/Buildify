// Public, unmodified 100px PNGs from one Icons8 collection. The landing footer
// carries the visible attribution. Do not put paid download URLs or keys here.
const base = "https://img.icons8.com/3d-fluency/100";

export const brandArtwork = {
  code: `${base}/code.png`,
  idea: `${base}/idea.png`,
  save: `${base}/save.png`,
  rocket: `${base}/rocket.png`,
} as const;

export type BrandArtworkName = keyof typeof brandArtwork;
