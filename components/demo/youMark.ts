// 「（あなた）」の付け方（第7周 T5）。画面に依らない部分（単体テスト：tests/unit/you-mark.test.ts）。
// デモの 2 人の表示名は役割の名前だけ（営業・PM／役員・会長。migration 0031）。
// 「（あなた）」は表示名に入れず、画面の側で、いまログインしている人にだけ付ける
// （前は 2 人とも表示名に付いていて、営業の視点でも「PM（あなた）」と出た）。

/** いまログインしている人の名前に「（あなた）」を付ける。名前にもう「あなた」が入っていれば付けない（「あなた（デモ）」） */
export function withYou(name: string, isMe: boolean): string {
  if (!isMe || name.includes("あなた")) return name;
  return `${name}（あなた）`;
}
