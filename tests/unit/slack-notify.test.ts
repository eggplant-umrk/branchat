// Slack への知らせ（lib/slack/notify.ts・lib/slack/handler.ts・components/merge/notifySlack.ts）の単体テスト。
// fetch は偽物（実際に Slack へは送らない）。Webhook の URL も作り物。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { handleSlackNotify, type SlackMergeRequestInfo, type SlackNotifyDeps } from "@/lib/slack/handler";
import { buildSlackMessage, escapeSlack, postToSlack, readSlackWebhookUrl } from "@/lib/slack/notify";
import { notifySlack } from "@/components/merge/notifySlack";

const FAKE_URL = "https://hooks.example.test/services/T000/B000/xxxx";
const MR_ID = "a1a1a1a1-0000-4000-8000-000000000001";
const USER_ID = "d1d1d1d1-0000-4000-8000-000000000001";
const NOW = Date.parse("2026-11-29T12:00:00Z");

function fakeFetch(respond: () => Promise<Response> | Response = () => new Response("ok")) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return respond();
  }) as typeof fetch;
  return { impl, calls };
}

function info(over: Partial<SlackMergeRequestInfo> = {}): SlackMergeRequestInfo {
  return {
    id: MR_ID,
    status: "open",
    openedAt: new Date(NOW - 60_000).toISOString(),
    mergedAt: null,
    mergedBy: null,
    branchId: "b2b2b2b2-0000-4000-8000-000000000001",
    branchTitle: "A 社の値引き",
    projectId: "c3c3c3c3-0000-4000-8000-000000000001",
    projectName: "A 社の案件",
    isDemo: false,
    items: [{ op: "add", title: "値引きは 5% まで" }],
    ...over,
  };
}

function deps(over: Partial<SlackNotifyDeps> = {}, fetchImpl?: typeof fetch): SlackNotifyDeps {
  return {
    webhookUrl: FAKE_URL,
    getUser: async () => ({ id: USER_ID, displayName: "田中" }),
    load: async () => info(),
    origin: "https://branchat.lolipop-now.app",
    fetchImpl,
    now: () => NOW,
    sentKeys: new Set(),
    ...over,
  };
}

function req(body: unknown): Request {
  return new Request("http://localhost/api/slack/notify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("送る中身を作る", () => {
  test("確かめ待ち：プロジェクト・話し合い・出した人・項目・リンク", () => {
    const { text } = buildSlackMessage({
      event: "opened",
      projectName: "A 社の案件",
      branchTitle: "A 社の値引き",
      actorName: "田中",
      items: [
        { op: "add", title: "値引きは 5% まで" },
        { op: "update", title: "納期" },
      ],
      link: "https://branchat.lolipop-now.app/projects/p/branches/b/merge",
    });
    assert.equal(
      text,
      [
        "【A 社の案件】確かめ待ちの反映のお願いが出ました",
        "話し合い：A 社の値引き",
        "出した人：田中",
        "項目：2 件",
        "・足す：値引きは 5% まで",
        "・変える：納期",
        "<https://branchat.lolipop-now.app/projects/p/branches/b/merge|反映のお願いを開く>",
      ].join("\n"),
    );
  });

  test("反映した：見出しと「反映した人」", () => {
    const { text } = buildSlackMessage({
      event: "merged",
      projectName: "P",
      branchTitle: "B",
      actorName: "鈴木",
      items: [{ op: "close", title: "古い決まり" }],
      link: "https://x.test/l",
    });
    assert.match(text, /^【P】決まったことに反映しました/);
    assert.match(text, /反映した人：鈴木/);
    assert.match(text, /・終える：古い決まり/);
    assert.match(text, /\|反映のお願いを見る>$/);
  });

  test("項目が多いときは 5 件と「ほか N 件」", () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ op: "add" as const, title: `項目${i + 1}` }));
    const { text } = buildSlackMessage({
      event: "opened",
      projectName: "P",
      branchTitle: "B",
      actorName: "田中",
      items,
      link: "https://x.test/l",
    });
    assert.match(text, /項目：8 件/);
    assert.match(text, /・足す：項目5\n/);
    assert.doesNotMatch(text, /項目6/);
    assert.match(text, /ほか 3 件/);
  });

  test("題名の < > & は置き換え、改行はつぶす（リンクの書き方を混ぜられない）", () => {
    assert.equal(escapeSlack("<!channel> & <https://evil|x>"), "&lt;!channel&gt; &amp; &lt;https://evil|x&gt;");
    const { text } = buildSlackMessage({
      event: "opened",
      projectName: "P",
      branchTitle: "一行目\n<!here>",
      actorName: "田中",
      items: [],
      link: "https://x.test/l",
    });
    assert.match(text, /話し合い：一行目 &lt;!here&gt;/);
    assert.doesNotMatch(text, /<!here>/);
  });

  test("メールアドレスの欄は無い（表示名だけ）", () => {
    const { text } = buildSlackMessage({
      event: "opened",
      projectName: "P",
      branchTitle: "B",
      actorName: "",
      items: [],
      link: "https://x.test/l",
    });
    assert.match(text, /出した人：メンバー/);
  });
});

describe("Webhook の URL", () => {
  test("空・https でないものは「無い」", () => {
    assert.equal(readSlackWebhookUrl(undefined), null);
    assert.equal(readSlackWebhookUrl(""), null);
    assert.equal(readSlackWebhookUrl("  "), null);
    assert.equal(readSlackWebhookUrl("http://hooks.example.test/x"), null);
    assert.equal(readSlackWebhookUrl("こわれた"), null);
    assert.equal(readSlackWebhookUrl(FAKE_URL), FAKE_URL);
  });

  test("URL が無いと送らない（fetch を呼ばない）", async () => {
    const f = fakeFetch();
    assert.equal(await postToSlack(null, { text: "x" }, f.impl), false);
    assert.equal(f.calls.length, 0);
  });

  test("送るときは JSON の text を POST する", async () => {
    const f = fakeFetch();
    assert.equal(await postToSlack(FAKE_URL, { text: "こんにちは" }, f.impl), true);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].init?.method, "POST");
    assert.deepEqual(JSON.parse(String(f.calls[0].init?.body)), { text: "こんにちは" });
  });

  test("送るのに失敗しても例外を投げず false。記録に URL を出さない", async () => {
    const logged: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void logged.push(a.map(String).join(" "));
    try {
      const thrown = fakeFetch(() => Promise.reject(new TypeError("network")));
      assert.equal(await postToSlack(FAKE_URL, { text: "x" }, thrown.impl), false);
      const bad = fakeFetch(() => new Response("no", { status: 500 }));
      assert.equal(await postToSlack(FAKE_URL, { text: "x" }, bad.impl), false);
    } finally {
      console.error = orig;
    }
    assert.equal(logged.length, 2);
    for (const line of logged) assert.ok(!line.includes("hooks.example.test"));
  });
});

describe("POST /api/slack/notify の中身", () => {
  test("確かめ待ちになった反映のお願いを送る（リンクは反映のお願いの画面）", async () => {
    const f = fakeFetch();
    const res = await handleSlackNotify(req({ mergeRequestId: MR_ID, event: "opened" }), deps({}, f.impl));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { sent: true });
    assert.equal(f.calls.length, 1);
    const text = JSON.parse(String(f.calls[0].init?.body)).text as string;
    assert.match(text, /出した人：田中/);
    assert.match(
      text,
      /<https:\/\/branchat\.lolipop-now\.app\/projects\/c3c3c3c3-0000-4000-8000-000000000001\/branches\/b2b2b2b2-0000-4000-8000-000000000001\/merge\|/,
    );
  });

  test("URL が無いと何もしない（DB も読まない・エラーにしない）", async () => {
    const f = fakeFetch();
    let loaded = false;
    const res = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "opened" }),
      deps({ webhookUrl: null, load: async () => ((loaded = true), info()) }, f.impl),
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { sent: false, reason: "not_configured" });
    assert.equal(f.calls.length, 0);
    assert.equal(loaded, false);
  });

  test("デモのプロジェクトは送らない", async () => {
    const f = fakeFetch();
    const res = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "opened" }),
      deps({ load: async () => info({ isDemo: true }) }, f.impl),
    );
    assert.deepEqual(await res.json(), { sent: false, reason: "demo" });
    assert.equal(f.calls.length, 0);
  });

  test("反映した：反映した本人で、いま反映したものだけ送る", async () => {
    const merged = info({ status: "merged", mergedBy: USER_ID, mergedAt: new Date(NOW - 5_000).toISOString() });
    const ok = fakeFetch();
    const r1 = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "merged" }),
      deps({ load: async () => merged }, ok.impl),
    );
    assert.deepEqual(await r1.json(), { sent: true });
    assert.match(JSON.parse(String(ok.calls[0].init?.body)).text, /決まったことに反映しました/);

    // 別の人が呼んでも送らない
    const other = fakeFetch();
    const r2 = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "merged" }),
      deps({ load: async () => ({ ...merged, mergedBy: "ffffffff-0000-4000-8000-000000000001" }) }, other.impl),
    );
    assert.deepEqual(await r2.json(), { sent: false, reason: "not_applicable" });
    // 古い反映（10 分より前）は送らない
    const old = fakeFetch();
    const r3 = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "merged" }),
      deps({ load: async () => ({ ...merged, mergedAt: new Date(NOW - 11 * 60_000).toISOString() }) }, old.impl),
    );
    assert.deepEqual(await r3.json(), { sent: false, reason: "not_applicable" });
    assert.equal(other.calls.length + old.calls.length, 0);
  });

  test("状態が合わないもの（まだ下書き）は送らない", async () => {
    const f = fakeFetch();
    const res = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "opened" }),
      deps({ load: async () => info({ status: "draft", openedAt: null }) }, f.impl),
    );
    assert.deepEqual(await res.json(), { sent: false, reason: "not_applicable" });
    assert.equal(f.calls.length, 0);
  });

  test("同じ知らせは 2 回送らない。送るのに失敗したら、呼び直しで送れる", async () => {
    const sentKeys = new Set<string>();
    const fail = fakeFetch(() => new Response("no", { status: 500 }));
    const orig = console.error;
    console.error = () => {};
    try {
      const r0 = await handleSlackNotify(
        req({ mergeRequestId: MR_ID, event: "opened" }),
        deps({ sentKeys }, fail.impl),
      );
      // 失敗しても 200（呼ぶ側の流れを止めない）
      assert.equal(r0.status, 200);
      assert.deepEqual(await r0.json(), { sent: false, reason: "send_failed" });
    } finally {
      console.error = orig;
    }
    const ok = fakeFetch();
    const r1 = await handleSlackNotify(req({ mergeRequestId: MR_ID, event: "opened" }), deps({ sentKeys }, ok.impl));
    assert.deepEqual(await r1.json(), { sent: true });
    const r2 = await handleSlackNotify(req({ mergeRequestId: MR_ID, event: "opened" }), deps({ sentKeys }, ok.impl));
    assert.deepEqual(await r2.json(), { sent: false, reason: "already_sent" });
    assert.equal(ok.calls.length, 1);
  });

  test("ログインしていない・読めない・形が違う", async () => {
    const f = fakeFetch();
    const r1 = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "opened" }),
      deps({ getUser: async () => null }, f.impl),
    );
    assert.equal(r1.status, 401);
    const r2 = await handleSlackNotify(
      req({ mergeRequestId: MR_ID, event: "opened" }),
      deps({ load: async () => null }, f.impl),
    );
    assert.equal(r2.status, 404);
    const r3 = await handleSlackNotify(req({ mergeRequestId: "x", event: "opened" }), deps({}, f.impl));
    assert.equal(r3.status, 400);
    const r4 = await handleSlackNotify(req({ mergeRequestId: MR_ID, event: "rejected" }), deps({}, f.impl));
    assert.equal(r4.status, 400);
    assert.equal(f.calls.length, 0);
  });
});

describe("画面から頼む（notifySlack）", () => {
  test("/api/slack/notify を呼ぶだけ（Webhook の URL は持たない）", () => {
    const f = fakeFetch();
    notifySlack(MR_ID, "merged", f.impl);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, "/api/slack/notify");
    assert.deepEqual(JSON.parse(String(f.calls[0].init?.body)), { mergeRequestId: MR_ID, event: "merged" });
    assert.equal(f.calls[0].init?.keepalive, true);
  });

  test("送る処理が失敗しても例外が外へ出ない（反映の流れが止まらない）", async () => {
    const rejected = fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    assert.doesNotThrow(() => notifySlack(MR_ID, "opened", rejected.impl));
    const throwing = (() => {
      throw new Error("no fetch");
    }) as unknown as typeof fetch;
    assert.doesNotThrow(() => notifySlack(MR_ID, "opened", throwing));
    // 失敗した Promise があとで「捕まえていない例外」にならないこと
    await new Promise((r) => setTimeout(r, 10));
  });
});
