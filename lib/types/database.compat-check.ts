// 手書きの型（database.ts）と、本物の DB から生成した型（database.generated.ts、`npm run db:types`）が
// 食い違っていないかを、型チェック（tsc）で確かめるためのファイル。実行はしない。
// 食い違いがあると `npm run typecheck` が、どの表・どの列かを名前つきでエラーにする。

import type { Database as Generated } from "./database.generated";
import type { Database as Handwritten } from "./database";

type G = Generated["public"];
type H = Handwritten["public"];

type MustBeNever<T extends never> = T;
type Missing<A, B> = Exclude<keyof A, keyof B>;

// 表の名前
export type TablesOnlyInGenerated = MustBeNever<Missing<G["Tables"], H["Tables"]>>;
export type TablesOnlyInHandwritten = MustBeNever<Missing<H["Tables"], G["Tables"]>>;

// 列の名前（表ごと）。食い違うと、エラーに表と列の名前が出る
type ColumnDiff = {
  [K in keyof G["Tables"] & keyof H["Tables"]]: {
    onlyInGenerated: Missing<G["Tables"][K]["Row"], H["Tables"][K]["Row"]>;
    onlyInHandwritten: Missing<H["Tables"][K]["Row"], G["Tables"][K]["Row"]>;
  };
};
type NoColumnDiff = { [K in keyof ColumnDiff]: { onlyInGenerated: never; onlyInHandwritten: never } };
export const columnDiff: NoColumnDiff = null as unknown as ColumnDiff;

// 列の型（生成の Row が手書きの Row として使えるか）
export type RowsAssignable = {
  [K in keyof G["Tables"] & keyof H["Tables"]]: G["Tables"][K]["Row"] extends H["Tables"][K]["Row"] ? true : K;
};
export const rowsAssignable: { [K in keyof RowsAssignable]: true } = null as unknown as RowsAssignable;

// RPC の名前
export type FunctionsOnlyInGenerated = MustBeNever<Missing<G["Functions"], H["Functions"]>>;
export type FunctionsOnlyInHandwritten = MustBeNever<Missing<H["Functions"], G["Functions"]>>;

// 列挙の名前
export type EnumsOnlyInGenerated = MustBeNever<Missing<G["Enums"], H["Enums"]>>;
export type EnumsOnlyInHandwritten = MustBeNever<Missing<H["Enums"], G["Enums"]>>;
