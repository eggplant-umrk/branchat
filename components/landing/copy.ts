// 最初の画面の説明の文。画面（Landing）と、ページの説明・共有の説明（app/page.tsx・app/layout.tsx の metadata）で
// 同じ文を使い、言葉がずれないようにここだけに置く。
export const HERO_DESCRIPTION_LINES = [
  "話し合いはふつうのチャット。",
  "決まったことだけは Gemini が下書きして一覧に残すので、流れて消えません。",
] as const;

export const HERO_DESCRIPTION = HERO_DESCRIPTION_LINES.join("");
