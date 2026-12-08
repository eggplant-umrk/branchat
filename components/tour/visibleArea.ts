// キーボードが出ているときの、画面の「見えている所」の計算（単体テスト：tests/unit/tour-visible-area.test.ts）。
// キーボードが出ても window.innerHeight と position:fixed の基準は変わらず、visualViewport だけが小さくなる
// （画面の下に固定した吹き出しがキーボードの後ろに隠れていた）。
// キーボードが出ていないときは null を返し、呼ぶ側は今までどおりの置き方をする。

import { placeBubbleNear, type Box, type BubblePlace, type BubbleSide } from "./tourSteps";

/** 見えている所の上の端と下の端（固定の部品と同じ、レイアウトの画面の座標。px） */
export type VisibleArea = { top: number; bottom: number };

/** これより小さい差は、キーボードではない（横のスクロールの棒・端数など） */
const KEYBOARD_MIN = 50;

/**
 * キーボードが出ているときの、見えている所（出ていなければ null）。
 * 指で拡大しただけでも visualViewport は小さくなるので、拡大の分（scale）を戻した高さで、キーボードかどうかを決める
 */
export function keyboardVisibleArea(
  innerHeight: number,
  vv: { offsetTop: number; height: number; scale: number } | null | undefined,
): VisibleArea | null {
  if (!vv) return null;
  const bottom = vv.offsetTop + vv.height;
  if (bottom >= innerHeight || innerHeight - vv.height * vv.scale < KEYBOARD_MIN) return null;
  return { top: vv.offsetTop, bottom };
}

/**
 * 画面の下に固定する吹き出しの、キーボードが出ているときの置き方（下の端を、見えている所の下の端に合わせる）。
 * 出ていなければ undefined（今までの bottom のまま）
 */
export function aboveKeyboardStyle(area: VisibleArea | null, margin: number) {
  if (!area) return undefined;
  return {
    top: area.bottom - margin,
    bottom: "auto",
    transform: "translateY(-100%)",
    maxHeight: Math.max(0, area.bottom - area.top - margin * 2),
    overflowY: "auto",
  } as const;
}

/**
 * 吹き出しの置き場所。キーボードが出ているときは、見えている所の中で探す（出ていなければ placeBubbleNear のまま）。
 * 見えている所の上下に入らず指す先（書いている入力欄）に重なるときは、重ねずに、出ていないときと同じ場所に置く
 */
export function placeBubbleVisible(
  target: Box,
  bubble: { height: number },
  viewport: { width: number; height: number },
  options: { narrow: boolean; sides?: BubbleSide[] },
  area: VisibleArea | null,
): BubblePlace {
  const whole = placeBubbleNear(target, bubble, viewport, options);
  if (!area) return whole;
  const place = placeBubbleNear(
    { ...target, top: target.top - area.top },
    bubble,
    { width: viewport.width, height: area.bottom - area.top },
    options,
  );
  const top = place.top + area.top;
  const overlapping =
    place.offscreen === null &&
    ((place.side === "bottom" && top < target.top + target.height) ||
      (place.side === "top" && top + bubble.height > target.top));
  return overlapping ? whole : { ...place, top };
}
