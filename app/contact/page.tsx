import type { Metadata } from "next";
import Link from "next/link";
import { StaticPage } from "@/components/site/StaticPage";

export const metadata: Metadata = {
  title: "問い合わせ | branchat",
  description: "branchat への問い合わせ先",
};

// 問い合わせの窓口は Google フォーム（12/5 に持ち主が用意した）。ほかの連絡先（メールアドレスなど）はここに書かない
const CONTACT_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSctmI0t8mxcxZdC0aOI1Afz6WZmYoxvzGHsInG5I8crgrPevg/viewform";

export default function ContactPage() {
  return (
    <StaticPage title="問い合わせ">
      <p>
        お問い合わせ（データの削除のご依頼、不具合のご報告、ご意見）は、
        <a
          href={CONTACT_FORM_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="contact-form-link"
          className="text-indigo-600 hover:underline"
        >
          こちらのフォーム
          <span className="sr-only">（Google フォームを新しいタブで開きます）</span>
        </a>
        からお送りください。
      </p>
      <p className="text-slate-500">branchat は個人が開発・公開している試作のサービスです。</p>
      <p>
        <Link href="/" prefetch={false} className="text-indigo-600 hover:underline">
          トップへ戻る
        </Link>
      </p>
    </StaticPage>
  );
}
