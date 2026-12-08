// components/tour/tourSteps.ts（使い方の案内の歩みと進み方）の単体テスト
// 第7周 T5：本筋の 1 周（2 人の流れは 7 歩、1 人の流れは 5 歩）

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PAIR_STEPS,
  stepCounter,
  SOLO_STEPS,
  TOUR_STORAGE_KEY,
  afterMergeDestination,
  applyTourEvent,
  bubbleBody,
  chooseFlow,
  closeLabel,
  dockCenterX,
  elsewhereText,
  endsAfterReturn,
  fillRoles,
  finishAction,
  isShowingPlaced,
  RETURN_MEMBER_LABEL,
  isFinishStep,
  isProjectTopPath,
  labelFromText,
  nextHint,
  nextTourState,
  parseTourState,
  placeBubbleNear,
  projectIdFromPath,
  restartDestination,
  sampleKindAt,
  scrollDeltaFor,
  scrollForRoom,
  shouldAutoStart,
  stepBodySource,
  stepsOf,
  topBelowNotice,
  type TourEvent,
  type TourFlow,
  type TourState,
} from "@/components/tour/tourSteps";
import {
  DEFAULT_TOUR_SAMPLE,
  TOUR_SAMPLES,
  bazaarDate,
  ptaDueDate,
  salesDueDate,
  formatJapaneseDate,
  tourSampleFor,
} from "@/components/tour/tourSamples";
import { parseDueText } from "@/lib/ai/draft";
import { toWords } from "@/lib/words";

const P = "/projects/c0000000-0000-4000-8000-000000000001";
const SALES = { member: "営業", owner: "PM" };

test("2 人の流れは 7 歩、1 人の流れは 5 歩。どちらも最後だけ見せるだけで、ほかは実際の操作で進む", () => {
  assert.equal(PAIR_STEPS.length, 7);
  assert.equal(SOLO_STEPS.length, 5);
  for (const flow of ["pair", "solo"] as TourFlow[]) {
    const steps = stepsOf(flow);
    steps.forEach((step, i) => {
      const last = i === steps.length - 1;
      assert.equal(step.advance.kind === "finish", last);
      assert.equal(isFinishStep(flow, i), last);
      assert.equal(closeLabel(flow, i), last ? "閉じる" : "飛ばす");
      if (!last) assert.equal(step.advance.kind, "event");
    });
  }
  assert.ok(TOUR_STORAGE_KEY.startsWith("branchchat:"));
});

test("2 人の流れは本筋の順：始める → 話す → 下書き → 出す → 切り替える → 反映する → 一覧に載る", () => {
  assert.deepEqual(
    PAIR_STEPS.map((s) => s.id),
    ["start", "talk", "draft", "open", "switch", "merge", "placed"],
  );
  const events = PAIR_STEPS.map((s) => (s.advance.kind === "event" ? s.advance.event : s.advance.kind));
  assert.deepEqual(events, [
    "branch-created",
    "message-sent",
    "draft-created",
    "request-opened",
    "switched-owner",
    "request-merged",
    "finish",
  ]);
  assert.deepEqual(
    PAIR_STEPS.map((s) => s.target),
    ["new-branch", "composer", "draft-button", "open-request", "perspective-switch", "merge-request", "just-placed"],
  );
  // 1 歩目は、いちばん上の 1 行の案内の「新しい話し合い」を先に指し、欄が開いたら欄を指す
  assert.equal(PAIR_STEPS[0].prefer, '[data-tour="new-branch-top"]');
  assert.equal(PAIR_STEPS[0].alt?.selector, '[data-tour="branch-form"]');
  assert.equal(PAIR_STEPS[0].scrollFallback, true);
});

test("1 人の流れは自分で出して自分で反映する（確かめてもらう・切り替えの歩みは無い）", () => {
  assert.deepEqual(
    SOLO_STEPS.map((s) => s.id),
    ["start", "talk", "draft", "merge", "placed"],
  );
  const waits = SOLO_STEPS.map((s) => (s.advance.kind === "event" ? s.advance.event : null));
  assert.ok(!waits.includes("request-opened"));
  assert.ok(!waits.includes("switched-owner"));
});

test("流れの選び方：デモで切り替えができるときだけ 2 人の流れ", () => {
  assert.equal(chooseFlow(true, true), "pair");
  assert.equal(chooseFlow(true, false), "solo");
  assert.equal(chooseFlow(false, true), "solo");
  assert.equal(chooseFlow(false, false), "solo");
});

test("画面の言葉に git の用語を出さない", () => {
  const words = /ブランチ|マージ|main|コミット|リポジトリ|プルリクエスト/i;
  for (const step of [...PAIR_STEPS, ...SOLO_STEPS]) {
    const texts = [
      step.title,
      step.body,
      step.bodyFallback ?? "",
      step.bodyNarrow ?? "",
      step.alt?.body ?? "",
      step.bodyAs?.member?.body ?? "",
      step.bodyAs?.owner?.body ?? "",
      step.elsewhere,
      ...(step.elsewhereOn ?? []).map((e) => e.text),
    ];
    for (const text of texts) assert.doesNotMatch(text, words);
  }
});

test("役割の名前を入れる：英字の名前の前後には半角の空白", () => {
  assert.equal(fillRoles("{owner}に切り替える", SALES), "PM に切り替える");
  assert.equal(fillRoles("右上の「{owner}」を押す", SALES), "右上の「PM」を押す");
  assert.equal(fillRoles("まず{member}として", SALES), "まず営業として");
  assert.equal(fillRoles("{member}が出した", { member: "役員", owner: "会長" }), "役員が出した");
  // 全部の文から {member}・{owner} が消える
  for (const step of PAIR_STEPS) {
    assert.doesNotMatch(fillRoles(`${step.title}${step.body}${step.elsewhere}`, SALES), /\{(member|owner)\}/);
  }
});

test("本文の選び方：もう一つの指す先・狭い画面・いまの視点", () => {
  const start = PAIR_STEPS[0];
  assert.equal(stepBodySource(start, { narrow: false, perspective: "member", alt: false }), start.body);
  assert.equal(stepBodySource(start, { narrow: false, perspective: "member", alt: true }), start.alt!.body);
  assert.match(start.alt!.body, /見本の題名を入れておきました/);
  assert.match(start.alt!.body, /「話し合いを始める」/);
  const sw = PAIR_STEPS[4];
  assert.match(fillRoles(stepBodySource(sw, { narrow: false, perspective: "member", alt: false }), SALES), /右上の「PM」を押す/);
  // 狭い画面では切り替えは上の帯の真ん中あたりにあるので「上の」（第8周：2 つ並びにそろえた）
  const swNarrow = fillRoles(stepBodySource(sw, { narrow: true, perspective: "member", alt: false }), SALES);
  assert.match(swNarrow, /上の「PM」を押す/);
  assert.doesNotMatch(swNarrow, /右上|⇄/);
  const last = PAIR_STEPS[6];
  const asOwner = fillRoles(stepBodySource(last, { narrow: false, perspective: "owner", alt: false }), SALES);
  assert.match(asOwner, /決まったことの一覧に「いま載った」の札付きで載りました/);
  // 第8周 G1：文の中で押させるのは吹き出しのボタン「営業に戻る」（ボタンの文字と同じ）。狭い画面でも同じ文
  assert.match(asOwner, /下の「営業に戻る」を押して/);
  assert.equal(fillRoles(RETURN_MEMBER_LABEL, SALES), "営業に戻る");
  assert.ok(asOwner.includes(`「${fillRoles(RETURN_MEMBER_LABEL, SALES)}」`));
  const lastNarrow = fillRoles(stepBodySource(last, { narrow: true, perspective: "owner", alt: false }), SALES);
  assert.equal(lastNarrow, asOwner);
  assert.doesNotMatch(lastNarrow, /右上|⇄/);
  const asMember = fillRoles(stepBodySource(last, { narrow: true, perspective: "member", alt: false }), SALES);
  assert.match(asMember, /^営業に戻りました/);
  assert.match(asMember, /営業の一覧にも同じ項目が載っています/);
  assert.match(asMember, /「閉じる」で終わります/);
  // 第8周：2 人で 1 周した締め（通った 4 段を振り返る）
  assert.match(asMember, /2 人で 1 周です：話し合いを分けて話す → 営業が反映のお願いを出す → PM が確かめて反映 → 決まったことの一覧に載る/);
});

test("最後の歩みの主ボタン：2 人の流れで反映する側なら「{member}に戻る」、出す側・1 人の流れは「閉じる」（第8周 G1）", () => {
  assert.equal(finishAction("pair", 6, "owner"), "return-member");
  assert.equal(finishAction("pair", 6, "member"), "close");
  assert.equal(finishAction("pair", 6, null), "close");
  assert.equal(finishAction("solo", 4, null), "close");
  // 最後の歩みでなければ無い
  assert.equal(finishAction("pair", 5, "owner"), null);
  assert.equal(finishAction("solo", 3, null), null);
  // 役員 ⇄ 会長の場面でも
  assert.equal(fillRoles(RETURN_MEMBER_LABEL, { member: "役員", owner: "会長" }), "役員に戻る");
});

test("吹き出しの本文：押す物の名前を画面の文字と同じに「」で囲む。読めなければ名前を出さない文", () => {
  const start = PAIR_STEPS[0];
  assert.match(start.body, /^branchat は、/);
  assert.match(bubbleBody(start, "新しい話し合い"), /「新しい話し合い」を押します/);
  assert.doesNotMatch(bubbleBody(start, null), /\{label\}/);
  assert.match(bubbleBody(PAIR_STEPS[2], "決まったことの下書きを作る"), /「決まったことの下書きを作る」を押します/);
  assert.match(
    fillRoles(bubbleBody(PAIR_STEPS[3], "確かめてもらう"), SALES),
    /「確かめてもらう」を押します。営業は反映できないので、PM に確かめてもらいます/,
  );
  const merge = fillRoles(bubbleBody(PAIR_STEPS[5], "反映する"), SALES);
  assert.match(merge, /^営業が出した反映のお願いです/);
  assert.match(merge, /「反映する」/);
  assert.match(merge, /「OK」/);
  assert.match(bubbleBody(PAIR_STEPS[1], null), /「送信」を押して/);
  assert.match(SOLO_STEPS[4].body, /「閉じる」で終わります/);
  assert.match(SOLO_STEPS[4].body, /決まったことの一覧に「いま載った」の札付きで載りました/);
  assert.match(SOLO_STEPS[4].body, /「変わった記録」で見られます/);
  assert.equal(labelFromText("止まっている 見積もりの話\n11/27 10:00"), "見積もりの話");
  assert.equal(labelFromText("  \n反映する"), "反映する");
  assert.equal(labelFromText(""), null);
  assert.equal(labelFromText("あ".repeat(41)), null);
});

test("覚えていた値を読む（壊れた値・範囲外は覚えていないとみなす。流れが無ければ 1 人の流れ）", () => {
  assert.equal(parseTourState(null), null);
  assert.equal(parseTourState("{"), null);
  assert.equal(parseTourState(JSON.stringify({ status: "active", step: 99, flow: "pair" })), null);
  assert.equal(parseTourState(JSON.stringify({ status: "active", step: 1.5 })), null);
  assert.equal(parseTourState(JSON.stringify({ status: "active", step: 6 })), null);
  assert.deepEqual(parseTourState(JSON.stringify({ status: "active", step: 6, flow: "pair" })), {
    status: "active",
    step: 6,
    flow: "pair",
  });
  assert.deepEqual(parseTourState(JSON.stringify({ status: "active", step: 2 })), { status: "active", step: 2, flow: "solo" });
  assert.deepEqual(parseTourState(JSON.stringify({ status: "skipped" })), { status: "skipped" });
  assert.deepEqual(parseTourState(JSON.stringify({ status: "done" })), { status: "done" });
});

test("自動で始めるのは、デモの人がプロジェクトの画面を初めて開いたときだけ", () => {
  assert.equal(shouldAutoStart(null, true, P), true);
  assert.equal(shouldAutoStart(null, false, P), false);
  assert.equal(shouldAutoStart(null, true, `${P}/branches/x`), false);
  assert.equal(shouldAutoStart(null, true, "/projects"), false);
  assert.equal(shouldAutoStart({ status: "skipped" }, true, P), false);
  assert.equal(shouldAutoStart({ status: "done" }, true, P), false);
});

test("2 人の流れを合図で最後まで進められ、待っていない合図では進まない", () => {
  let state: TourState | null = { status: "active", step: 0, flow: "pair" };
  const order: TourEvent[] = ["branch-created", "message-sent", "draft-created", "request-opened", "switched-owner", "request-merged"];
  for (const [i, event] of order.entries()) {
    const wrong = order.find((e) => e !== event)!;
    assert.equal(applyTourEvent(state, wrong), state);
    state = applyTourEvent(state, event);
    assert.deepEqual(state, { status: "active", step: i + 1, flow: "pair" });
  }
  // 最後の歩み（一覧に載った項目）は合図では終わらず、「閉じる」で終わる
  assert.equal(applyTourEvent(state, "switched-member"), state);
  assert.deepEqual(nextTourState(state!), { status: "done" });
  assert.deepEqual(applyTourEvent({ status: "skipped" }, "draft-created"), { status: "skipped" });
  assert.equal(applyTourEvent(null, "draft-created"), null);
});

test("1 人の流れ：下書きのあとは反映すると最後の歩み", () => {
  const at3: TourState = { status: "active", step: 3, flow: "solo" };
  assert.equal(applyTourEvent(at3, "request-opened"), at3);
  assert.deepEqual(applyTourEvent(at3, "request-merged"), { status: "active", step: 4, flow: "solo" });
});

test("反映したあとに移る画面：いつもプロジェクトの画面（案内の最後の歩みも一覧で見せる。第8周 G1）", () => {
  assert.equal(afterMergeDestination("p1"), "/projects/p1");
});

test("一覧の「いま載った」を残すのは、案内の最後の歩みの間だけ（第8周 G1）", () => {
  assert.equal(isShowingPlaced({ status: "active", step: 6, flow: "pair" }), true);
  assert.equal(isShowingPlaced({ status: "active", step: 4, flow: "solo" }), true);
  assert.equal(isShowingPlaced({ status: "active", step: 5, flow: "pair" }), false);
  assert.equal(isShowingPlaced({ status: "done" }), false);
  assert.equal(isShowingPlaced({ status: "skipped" }), false);
  assert.equal(isShowingPlaced(null), false);
});

test("見本の文を入れる歩み：題名は「始める」、発言は「話す」のときだけ。場面ごとの見本がある", () => {
  assert.equal(sampleKindAt({ status: "active", step: 0, flow: "pair" }), "title");
  assert.equal(sampleKindAt({ status: "active", step: 1, flow: "solo" }), "message");
  assert.equal(sampleKindAt({ status: "active", step: 2, flow: "pair" }), null);
  assert.equal(sampleKindAt({ status: "skipped" }), null);
  assert.equal(sampleKindAt(null), null);
  for (const sample of [...Object.values(TOUR_SAMPLES), DEFAULT_TOUR_SAMPLE]) {
    assert.ok(sample.title.length > 0 && sample.title.length <= 40);
    // AI が決まったことを下書きにできる中身（決めたこと）
    assert.match(sample.message, /決めました|^決定：/);
  }
  // 場面の見本は「決定：」「やること：」の 2 行（第9周 K1）。期限は月日と曜日で、相対の言い方を使わない
  for (const sample of Object.values(TOUR_SAMPLES)) {
    assert.match(sample.message, /^決定：[^\n]+\nやること：[^\n]+\d+ 月 \d+ 日（[日月火水木金土]）までに[^\n]+$/);
    assert.doesNotMatch(sample.message, /来週|今週|今日|明日/);
  }
  assert.deepEqual(tourSampleFor("pta"), TOUR_SAMPLES.pta);
  assert.equal(tourSampleFor(null), DEFAULT_TOUR_SAMPLE);
});

test("見本の文はデモのプロジェクトにそろい、日付は見本を出す日より先（第8周）", () => {
  // 営業：デモのプロジェクトは「A 社への新サービスの提案」。B 社などほかの会社の名前は出さない
  const sales = tourSampleFor("sales");
  assert.match(sales.title, /A 社/);
  assert.match(sales.message, /A 社/);
  assert.doesNotMatch(sales.title + sales.message, /B 社/);

  // 営業（第8周 F12）：決まったことは「決定：」の行（第9周 K1）、期限は月日と曜日で「〜までに」（AI の下書きで決定と期限が出るように）。
  // 「今週の金曜」は日曜に見ると過ぎた日に読まれたので使わない。11/29（日）に見ると 12/4（金）
  const nov29sales = tourSampleFor("sales", new Date(2026, 10, 29));
  assert.match(nov29sales.message, /^決定：.*3 部構成にします。\n/);
  assert.match(nov29sales.message, /営業が 12 月 4 日（金）までに作ります/);
  assert.doesNotMatch(nov29sales.message, /今週/);
  assert.equal(parseDueText("12 月 4 日（金）まで", "2026-11-29"), "2026-12-04");
  for (let i = 0; i < 400; i += 1) {
    const today = new Date(2026, 0, 1 + i);
    const d = salesDueDate(today);
    const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    assert.ok(days >= 3 && days <= 9, `${today.toDateString()}：${days} 日後`);
    assert.equal(d.getDay(), 5);
    assert.ok(tourSampleFor("sales", today).message.includes(`${formatJapaneseDate(d)}までに`));
  }

  // PTA：11/29 に見ても、12 月の先の土曜日になる（前は「11 月 15 日」で過ぎた日だった）
  const nov29 = new Date(2026, 10, 29);
  const pta = tourSampleFor("pta", nov29);
  assert.match(pta.message, /12 月 19 日（土）に体育館/);
  // 11/29（日）に見ると、期限は 12/7（月）
  assert.match(pta.message, /役員が 12 月 7 日（月）までに配ります/);
  assert.doesNotMatch(pta.title + pta.message, /秋/);
  assert.equal(bazaarDate(nov29).getDay(), 6);

  // どの日に見ても、14 日以上先・20 日以内の土曜日。年をまたいでも月日と曜日がそろう
  for (let i = 0; i < 400; i += 1) {
    const today = new Date(2026, 0, 1 + i);
    const d = bazaarDate(today);
    const days = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    assert.ok(days >= 14 && days <= 20, `${today.toDateString()}：${days} 日後`);
    assert.equal(d.getDay(), 6);
    assert.ok(tourSampleFor("pta", today).message.includes(formatJapaneseDate(d)));
    const due = ptaDueDate(today);
    const dueDays = Math.round((due.getTime() - today.getTime()) / 86_400_000);
    assert.ok(dueDays >= 3 && dueDays <= 9, `${today.toDateString()}：${dueDays} 日後`);
    assert.equal(due.getDay(), 1);
    assert.ok(due < d);
    assert.ok(tourSampleFor("pta", today).message.includes(`${formatJapaneseDate(due)}までに`));
  }
  assert.equal(formatJapaneseDate(new Date(2027, 0, 2)), "1 月 2 日（土）");
});

test("案内を終えた人にだけ「次は」の文を出し、視点の切り替えがある場面は視点の名前で言う（第9周 K1）", () => {
  const sales = { member: "営業", owner: "PM" };
  const pta = { member: "役員", owner: "会長" };
  for (const state of [null, { status: "skipped" }, { status: "active", step: 0, flow: "pair" }] as (TourState | null)[]) {
    assert.equal(nextHint(state, "member", sales), null);
  }
  const done: TourState = { status: "done" };
  assert.match(nextHint(done, "member", sales)!, /「あなたの番」.*もう一方の視点（PM）に切り替えて.*発言し、営業に戻ると.*「新しい発言」の印/);
  assert.match(nextHint(done, "owner", sales)!, /もう一方の視点（営業）に切り替えて.*PM に戻ると/);
  assert.match(nextHint(done, "member", pta)!, /もう一方の視点（会長）に切り替えて.*役員に戻ると/);
  // 切り替えの無い開発者の場面
  assert.equal(nextHint(done, null, sales), "話し合いを増やして、決まったことを 1 つずつ足していきましょう。");
  assert.match(toWords(nextHint(done, null, sales)!, "engineer"), /^ブランチを増やして、main を/);
});

test("画面の下に固定する吹き出しは、広い画面では決まったことの列の真ん中に置く（第9周 K1）", () => {
  // 幅 1280：決まったことの列は 24〜749、右の列は 773 から。幅 340 の吹き出しは列の内側に収まる
  const x = dockCenterX({ left: 24, width: 725 }, 1280);
  assert.ok(x - 170 >= 24 && x + 170 <= 749);
  // 列が無い画面・隠れている列・狭い画面は画面の真ん中
  assert.equal(dockCenterX(null, 1280), 640);
  assert.equal(dockCenterX({ left: 0, width: 0 }, 1280), 640);
  assert.equal(dockCenterX({ left: 16, width: 343 }, 375), 187.5);
});

test("指す部品が無いときの一言は画面に合わせ、出ていないボタンを指示しない", () => {
  const draft = PAIR_STEPS[2];
  const branch = `${P}/branches/b1`;
  const withOpen = elsewhereText(draft, branch, (sel) => sel === '[data-open-request="true"]');
  assert.match(withOpen, /確かめ待ちの反映のお願いがあります/);
  assert.match(withOpen, /「反映のお願いを開く」/);
  assert.equal(elsewhereText(draft, branch, () => false), draft.elsewhere);
  // 出す歩み：反映のお願いの画面で、もう確かめ待ちなら PM に切り替える案内
  const open = PAIR_STEPS[3];
  const merge = `${branch}/merge`;
  assert.match(fillRoles(elsewhereText(open, merge, (sel) => sel === '[data-request-status="open"]'), SALES), /「PM」にすると/);
  assert.match(
    fillRoles(elsewhereText(open, merge, (sel) => sel === '[data-request-status="draft"]'), SALES),
    /「営業」にしてから「確かめてもらう」/,
  );
  assert.match(elsewhereText(open, merge, () => false), /いま出せる下書きがありません/);
  // 反映する歩み：営業のままなら PM に切り替える案内
  assert.match(
    fillRoles(elsewhereText(PAIR_STEPS[5], merge, (sel) => sel === '[data-request-status="open"]'), SALES),
    /「PM」にすると、確かめて反映できます/,
  );
  // 話す歩み：プロジェクトの画面なら、始めた話し合いを開く
  assert.match(elsewhereText(PAIR_STEPS[1], P), /始めた話し合いを開く/);
  // 最後の歩みはプロジェクトの画面へのリンクを出す。プロジェクトの画面で札が読めなければ一覧と変わった記録の場所を言う
  assert.equal(PAIR_STEPS[6].linkTo, "project");
  assert.equal(SOLO_STEPS[4].linkTo, "project");
  assert.match(elsewhereText(PAIR_STEPS[6], P), /「決まったこと」の一覧に載っています/);
  assert.match(elsewhereText(PAIR_STEPS[6], `${P}/items/i1`), /プロジェクトの画面の「決まったこと」の一覧/);
  assert.equal(PAIR_STEPS[0].linkTo, "project");
});

test("URL からプロジェクトを読む", () => {
  assert.equal(projectIdFromPath(`${P}/branches/b/merge`), "c0000000-0000-4000-8000-000000000001");
  assert.equal(projectIdFromPath("/projects"), null);
  assert.equal(isProjectTopPath(P), true);
  assert.equal(isProjectTopPath(`${P}/items/i`), false);
});

type B = { top: number; left: number; width: number; height: number };
const gapBetween = (a: B, b: B) => {
  const dx = Math.max(0, b.left - (a.left + a.width), a.left - (b.left + b.width));
  const dy = Math.max(0, b.top - (a.top + a.height), a.top - (b.top + b.height));
  return Math.max(dx, dy);
};
const overlaps = (a: B, b: B) =>
  !(b.left + b.width <= a.left || a.left + a.width <= b.left || b.top + b.height <= a.top || a.top + a.height <= b.top);

test("吹き出しは指す先のすぐ横（24px 以内）に置き、指す先と重ならない", () => {
  const vp = { width: 1280, height: 800 };
  const h = 150;
  // 左上のボタン：下に出す（画面の下に固定しない）
  const btn = { top: 70, left: 16, width: 200, height: 36 };
  const p = placeBubbleNear(btn, { height: h }, vp, { narrow: false });
  assert.equal(p.side, "bottom");
  const box = { top: p.top, left: p.left, width: p.width, height: h };
  assert.ok(gapBetween(btn, box) <= 24);
  assert.equal(overlaps(btn, box), false);
  assert.ok(p.left >= 16);
  // 矢印は指す先の真ん中を指す（吹き出しの中に収める）
  assert.ok(p.arrow >= 16 && p.arrow <= p.width - 16);
  // 下端のボタン：上に出す
  const low = { top: 720, left: 600, width: 120, height: 40 };
  const q = placeBubbleNear(low, { height: h }, vp, { narrow: false });
  assert.equal(q.side, "top");
  assert.equal(q.top, 720 - 12 - h);
  // 右・左の順を指定した歩み：右に入れば右
  const item = { top: 300, left: 24, width: 700, height: 60 };
  const r = placeBubbleNear(item, { height: h }, vp, { narrow: false, sides: ["right", "left", "bottom", "top"] });
  assert.equal(r.side, "right");
  assert.equal(r.left, 24 + 700 + 12);
  assert.ok(r.top <= 300 + 30 && r.top + h >= 300 + 30);
  // 右に入らなければ左
  const rightItem = { top: 300, left: 600, width: 660, height: 60 };
  assert.equal(placeBubbleNear(rightItem, { height: h }, vp, { narrow: false, sides: ["right", "left"] }).side, "left");
});

test("幅 375 では指す先の真上か真下に出し、はみ出さない", () => {
  const vp = { width: 375, height: 740 };
  const h = 170;
  const right = { top: 120, left: 300, width: 60, height: 36 };
  const p = placeBubbleNear(right, { height: h }, vp, { narrow: true, sides: ["right", "left", "bottom", "top"] });
  assert.equal(p.side, "bottom");
  assert.ok(p.left >= 16 && p.left + p.width <= 375 - 16);
  assert.ok(p.arrow >= 16 && p.arrow <= p.width - 16);
  const low = { top: 600, left: 16, width: 343, height: 60 };
  const q = placeBubbleNear(low, { height: h }, vp, { narrow: true });
  assert.equal(q.side, "top");
  assert.equal(q.top + h + 12, 600);
});


test("指す先が画面の外へ出たら offscreen を付ける。画面より大きい指す先は画面の中に収める", () => {
  const vp = { width: 375, height: 740 };
  const above = placeBubbleNear({ top: -200, left: 200, width: 100, height: 40 }, { height: 150 }, vp, { narrow: true });
  assert.equal(above.offscreen, "above");
  const below = placeBubbleNear({ top: 900, left: 200, width: 100, height: 40 }, { height: 150 }, vp, { narrow: true });
  assert.equal(below.offscreen, "below");
  // 少しでも見えていれば、いつもどおり横に付ける
  assert.equal(placeBubbleNear({ top: -20, left: 200, width: 100, height: 40 }, { height: 150 }, vp, { narrow: true }).offscreen, null);
  const tall = placeBubbleNear({ top: 0, left: 0, width: 375, height: 740 }, { height: 150 }, vp, { narrow: true });
  assert.ok(tall.top >= 16 && tall.top + 150 <= 740 - 16);
});

test("広い画面で右に 300 入らなくても、220 以上あれば細くして右に置く（反映のお願いの画面の右の空き）", () => {
  const vp = { width: 1280, height: 800 };
  // 中身の欄の右端のボタン：右の空きは 1280 - 16 - (1008 + 12) = 244
  const btn = { top: 90, left: 900, width: 108, height: 36 };
  const p = placeBubbleNear(btn, { height: 200 }, vp, { narrow: false, sides: ["right", "bottom"] });
  assert.equal(p.side, "right");
  assert.equal(p.width, 244);
  assert.equal(p.left, 1008 + 12);
  // 220 より狭ければ次の向き
  const tight = { top: 90, left: 940, width: 108, height: 36 };
  assert.equal(placeBubbleNear(tight, { height: 200 }, vp, { narrow: false, sides: ["right", "bottom"] }).side, "bottom");
});

test("画面を動かす量：押す所が画面の真ん中より少し下に来るだけ（真ん中より短く動かす）", () => {
  const vh = 740;
  const t = { top: 1500, height: 50 };
  const d = scrollDeltaFor(t, vh);
  const after = t.top - d;
  assert.ok(after > vh / 2 && after + t.height < vh, `動かしたあとの位置 ${after}`);
  // 真ん中に合わせるより短い
  assert.ok(d < t.top - (vh / 2 - t.height / 2));
  // 画面より上にある：上へ戻す（負）
  assert.ok(scrollDeltaFor({ top: -300, height: 40 }, vh) < 0);
});

test("「使い方を見る」を押したときに移る画面：どこからでも 1 歩目のあるプロジェクトの画面へ", () => {
  const none = { demoProjectId: null, firstProjectHref: null };
  assert.equal(restartDestination(P, none), null);
  assert.equal(restartDestination(`${P}/branches/b1`, none), P);
  assert.equal(restartDestination(`${P}/branches/b1/merge`, none), P);
  assert.equal(restartDestination(`${P}/items/i1`, none), P);
  // 一覧：デモのプロジェクト、無ければ一覧の先頭
  assert.equal(restartDestination("/projects", { demoProjectId: "d1", firstProjectHref: "/projects/x" }), "/projects/d1");
  assert.equal(restartDestination("/projects", { demoProjectId: null, firstProjectHref: "/projects/x" }), "/projects/x");
  assert.equal(restartDestination("/projects", none), null);
});

test("元の視点に戻ったら案内を終える：2 人の流れの最後の歩みで、出す側に戻って、プロジェクトの画面の外へ移ったとき（第8周）", () => {
  const last: TourState = { status: "active", step: 6, flow: "pair" };
  // 戻った直後のプロジェクトの画面では、まだ「戻りました」と「閉じる」を見せる（第8周 G1）
  assert.equal(endsAfterReturn(last, "member", P), false);
  // 閉じずにほかの画面へ移ったら終える（もう一度プロジェクトの画面へ誘わない）
  assert.equal(endsAfterReturn(last, "member", `${P}/history`), true);
  assert.equal(endsAfterReturn(last, "member", `${P}/branches/b1`), true);
  // 反映する側のままなら終えない（戻る前に別の画面を開いた）
  assert.equal(endsAfterReturn(last, "owner", `${P}/history`), false);
  // 最後の歩みでなければ・1 人の流れなら終えない
  assert.equal(endsAfterReturn({ status: "active", step: 5, flow: "pair" }, "member", P), false);
  assert.equal(endsAfterReturn({ status: "active", step: 4, flow: "solo" }, null, P), false);
  assert.equal(endsAfterReturn({ status: "done" }, "member", P), false);
});

test("狭い画面で吹き出しを画面の下に固定するのは、中身を確かめる歩み（反映のお願いを出す・反映する）だけ", () => {
  assert.deepEqual(PAIR_STEPS.filter((s) => s.dockNarrow).map((s) => s.id), ["open", "merge"]);
  assert.deepEqual(SOLO_STEPS.filter((s) => s.dockNarrow).map((s) => s.id), ["merge"]);
});

test("押す所の下に知らせが出たら、真下の吹き出しを知らせの下へずらす（画面からはみ出さず、押す所には重ねない。第9周 Q1）", () => {
  const below = { top: 200, side: "bottom" } as const;
  assert.equal(topBelowNotice(below, 60, 180, 732), 260);
  assert.equal(topBelowNotice(below, 0, 180, 732), 200);
  // 下が足りないときは、入る所まで
  assert.equal(topBelowNotice(below, 60, 180, 420), 240);
  // まったく足りないときは、元の場所のまま（上へずらして押す所に重ねない）
  assert.equal(topBelowNotice(below, 60, 180, 300), 200);
  assert.equal(topBelowNotice({ top: 200, side: "top" }, 60, 180, 732), 200);
  for (const steps of [PAIR_STEPS, SOLO_STEPS]) {
    assert.deepEqual(steps.filter((s) => s.keepClear).map((s) => s.id), ["draft"]);
  }
});

test("反映する歩みの文は、案内中に押せないコメントを勧めない（第9周 Q1）", () => {
  for (const s of [...PAIR_STEPS, ...SOLO_STEPS]) assert.ok(!s.body.includes("コメント"));
});

test("4 歩目の題は押すボタン「確かめてもらう」の名前で始まる。エンジニアモードでも題とボタンがそろう（第8周 F12）", () => {
  const open = PAIR_STEPS.find((s) => s.id === "open");
  assert.ok(open);
  assert.equal(open.title, "確かめてもらう（反映のお願いを出す）");
  assert.equal(toWords(open.title, "engineer"), "レビューに出す（PR を出す）");
  // ボタンの文字（MergeScreen の「確かめてもらう」）もエンジニアモードで同じ言葉になる
  assert.ok(toWords(open.title, "engineer").startsWith(toWords("確かめてもらう", "engineer")));
});

test("1 歩目の 2 画面目（題名の欄が開いたあと）は「使い方 1 / 7（続き）」と出す（第8周 F12）", () => {
  assert.equal(stepCounter(0, 7, false), "使い方 1 / 7");
  assert.equal(stepCounter(0, 7, true), "使い方 1 / 7（続き）");
  assert.equal(stepCounter(3, 5, false), "使い方 4 / 5");
});

test("7 歩目（一覧に載りました）は右・左に置かず、上下に入らなければ画面を動かす（幅 1280 で右の列の文字を隠さない。第8周 H6）", () => {
  for (const steps of [PAIR_STEPS, SOLO_STEPS]) {
    const placed = steps[steps.length - 1];
    assert.equal(placed.id, "placed");
    assert.deepEqual(placed.sides, ["bottom", "top"]);
    assert.equal(placed.makeRoom, true);
  }
  // 幅 1280・高さ 720：決まったことの列（左 24〜749）の真ん中の項目、吹き出しは高い（2 人の流れの最後の文）
  const vp = { width: 1280, height: 720 };
  const item = { top: 324, left: 18, width: 737, height: 72 };
  const h = 330;
  const placedSides = PAIR_STEPS[PAIR_STEPS.length - 1].sides;
  // 前の向きの順（右も入れる）では右に逃げて、右の列（773〜）に重なっていた
  assert.equal(placeBubbleNear(item, { height: h }, vp, { narrow: false, sides: ["bottom", "top", "right", "left"] }).side, "right");
  // 動かす量：下に入るだけ指す先を上へ（正）
  const delta = scrollForRoom(item, { height: h }, vp.height, placedSides);
  assert.equal(delta, 324 + 72 + 12 + h - (720 - 16));
  // 動かしたあとは下に入り、項目の真下（列の内側）で、項目と重ならない
  const moved = { ...item, top: item.top - delta };
  const p = placeBubbleNear(moved, { height: h }, vp, { narrow: false, sides: placedSides });
  assert.equal(p.side, "bottom");
  assert.ok(p.left >= item.left && p.left + p.width <= item.left + item.width);
  assert.ok(p.top + h <= 720 - 16);
  assert.equal(overlaps(moved, { top: p.top, left: p.left, width: p.width, height: h }), false);
});

test("scrollForRoom：もう入るとき・動かしても入らないとき・上下を使わないときは 0、上を先にすると負", () => {
  const vh = 720;
  // もう下に入る
  assert.equal(scrollForRoom({ top: 100, left: 0, width: 300, height: 60 }, { height: 200 }, vh, ["bottom", "top"]), 0);
  // 指す先と吹き出しを縦に並べると画面より高い
  assert.equal(scrollForRoom({ top: 200, left: 0, width: 300, height: 400 }, { height: 300 }, vh, ["bottom", "top"]), 0);
  // 横だけの歩み
  assert.equal(scrollForRoom({ top: 300, left: 0, width: 300, height: 72 }, { height: 330 }, vh, ["right", "left"]), 0);
  // 上を先にすると、指す先を下へ（負）
  const up = scrollForRoom({ top: 300, left: 0, width: 300, height: 72 }, { height: 330 }, vh, ["top", "bottom"]);
  assert.equal(up, 300 - (16 + 12 + 330));
  assert.ok(up < 0);
});
