// proxy（lib/supabase/proxy.ts）の振り分けの単体テスト

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isApiPath, shouldRedirectToLogin } from "@/lib/supabase/proxy";

describe("ログイン画面への振り分け", () => {
  test("未ログインで画面を開くとログインへ回す", () => {
    assert.equal(shouldRedirectToLogin("/projects", false), true);
  });

  test("最初の画面（/）とデモの入口（/demo）は、未ログインでも開ける", () => {
    assert.equal(shouldRedirectToLogin("/", false), false);
    assert.equal(shouldRedirectToLogin("/demo", false), false);
    assert.equal(shouldRedirectToLogin("/demos", false), true);
  });

  test("利用規約・プライバシーポリシー・問い合わせは、未ログインでも開ける", () => {
    assert.equal(shouldRedirectToLogin("/terms", false), false);
    assert.equal(shouldRedirectToLogin("/privacy", false), false);
    assert.equal(shouldRedirectToLogin("/contact", false), false);
    assert.equal(shouldRedirectToLogin("/termsx", false), true);
  });

  test("未ログインでも /api/ はリダイレクトしない（Route Handler が 401 を返す）", () => {
    assert.equal(shouldRedirectToLogin("/api/ai/merge-draft", false), false);
    assert.equal(shouldRedirectToLogin("/api/ai/meeting-candidates", false), false);
    assert.equal(shouldRedirectToLogin("/api", false), false);
  });

  test("/api で始まるだけの画面のパスは API と見なさない", () => {
    assert.equal(isApiPath("/apis"), false);
    assert.equal(shouldRedirectToLogin("/apixyz", false), true);
  });

  test("ログイン画面とログイン済みはそのまま", () => {
    assert.equal(shouldRedirectToLogin("/login", false), false);
    assert.equal(shouldRedirectToLogin("/projects", true), false);
  });
});
