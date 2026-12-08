// 写し：docs/architecture/StackDiagram.tsx（2026-11-28 の main）。元が変わったら写し直す。この写しは直接直さない
// StackDiagram.tsx — branchat の仕組みの図（docs/architecture/stack-diagram.html と同じ中身・同じ座標）
// React 以外の依存なし。props は theme（"light" | "dark"、省略で明るい版）だけ。
// 字体は埋め込んでいない。"Geist" と "JetBrains Mono" を読み込むと HTML 版と同じ見た目になる。
// ロゴ：svgl（Next.js・Supabase・PostgreSQL・Gemini・Claude）、Lucide（AI の印）。ロゴは各社の商標。
/* eslint-disable @next/next/no-img-element -- ロゴは埋め込みの data URI で、最適化の対象にならない */
import type { CSSProperties, ReactNode } from "react";

const ICONS = {
  browser: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjM2Q0NjYwIiBzdHJva2Utd2lkdGg9IjEuNiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIj48cmVjdCB4PSIyLjUiIHk9IjQiIHdpZHRoPSIxOSIgaGVpZ2h0PSIxMyIgcng9IjEuNSIvPjxwYXRoIGQ9Ik04IDIxaDhNMTIgMTd2NCIvPjwvc3ZnPgo=",
  nextjs: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxODAgMTgwIj48bWFzayBoZWlnaHQ9IjE4MCIgaWQ9IjpyODptYXNrMF80MDhfMTM0IiBtYXNrVW5pdHM9InVzZXJTcGFjZU9uVXNlIiB3aWR0aD0iMTgwIiB4PSIwIiB5PSIwIiBzdHlsZT0ibWFzay10eXBlOiBhbHBoYTsiPjxjaXJjbGUgY3g9IjkwIiBjeT0iOTAiIGZpbGw9ImJsYWNrIiByPSI5MCI+PC9jaXJjbGU+PC9tYXNrPjxnIG1hc2s9InVybCgjOnI4Om1hc2swXzQwOF8xMzQpIj48Y2lyY2xlIGN4PSI5MCIgY3k9IjkwIiBkYXRhLWNpcmNsZT0idHJ1ZSIgZmlsbD0iYmxhY2siIHI9IjkwIj48L2NpcmNsZT48cGF0aCBkPSJNMTQ5LjUwOCAxNTcuNTJMNjkuMTQyIDU0SDU0VjEyNS45N0g2Ni4xMTM2VjY5LjM4MzZMMTM5Ljk5OSAxNjQuODQ1QzE0My4zMzMgMTYyLjYxNCAxNDYuNTA5IDE2MC4xNjUgMTQ5LjUwOCAxNTcuNTJaIiBmaWxsPSJ1cmwoIzpyODpwYWludDBfbGluZWFyXzQwOF8xMzQpIj48L3BhdGg+PHJlY3QgZmlsbD0idXJsKCM6cjg6cGFpbnQxX2xpbmVhcl80MDhfMTM0KSIgaGVpZ2h0PSI3MiIgd2lkdGg9IjEyIiB4PSIxMTUiIHk9IjU0Ij48L3JlY3Q+PC9nPjxkZWZzPjxsaW5lYXJHcmFkaWVudCBncmFkaWVudFVuaXRzPSJ1c2VyU3BhY2VPblVzZSIgaWQ9IjpyODpwYWludDBfbGluZWFyXzQwOF8xMzQiIHgxPSIxMDkiIHgyPSIxNDQuNSIgeTE9IjExNi41IiB5Mj0iMTYwLjUiPjxzdG9wIHN0b3AtY29sb3I9IndoaXRlIj48L3N0b3A+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSJ3aGl0ZSIgc3RvcC1vcGFjaXR5PSIwIj48L3N0b3A+PC9saW5lYXJHcmFkaWVudD48bGluZWFyR3JhZGllbnQgZ3JhZGllbnRVbml0cz0idXNlclNwYWNlT25Vc2UiIGlkPSI6cjg6cGFpbnQxX2xpbmVhcl80MDhfMTM0IiB4MT0iMTIxIiB4Mj0iMTIwLjc5OSIgeTE9IjU0IiB5Mj0iMTA2Ljg3NSI+PHN0b3Agc3RvcC1jb2xvcj0id2hpdGUiPjwvc3RvcD48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IndoaXRlIiBzdG9wLW9wYWNpdHk9IjAiPjwvc3RvcD48L2xpbmVhckdyYWRpZW50PjwvZGVmcz48L3N2Zz4=",
  postgresql: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHhtbDpzcGFjZT0icHJlc2VydmUiIHZpZXdCb3g9IjAgMCA0MzIuMDcxIDQ0NS4zODMiPjxnIHN0eWxlPSJmaWxsLXJ1bGU6bm9uemVybztjbGlwLXJ1bGU6bm9uemVybztmaWxsOm5vbmU7c3Ryb2tlOiNmZmY7c3Ryb2tlLXdpZHRoOjEyLjQ2NTE7c3Ryb2tlLWxpbmVjYXA6cm91bmQ7c3Ryb2tlLWxpbmVqb2luOnJvdW5kO3N0cm9rZS1taXRlcmxpbWl0OjQiPjxwYXRoIGQ9Ik0zMjMuMjA1IDMyNC4yMjdjMi44MzMtMjMuNjAxIDEuOTg0LTI3LjA2MiAxOS41NjMtMjMuMjM5bDQuNDYzLjM5MmMxMy41MTcuNjE1IDMxLjE5OS0yLjE3NCA0MS41ODctNyAyMi4zNjItMTAuMzc2IDM1LjYyMi0yNy43IDEzLjU3Mi0yMy4xNDgtNTAuMjk3IDEwLjM3Ni01My43NTUtNi42NTUtNTMuNzU1LTYuNjU1IDUzLjExMS03OC44MDMgNzUuMzEzLTE3OC44MzYgNTYuMTQ5LTIwMy4zMjItNTIuMjctNjYuNzg5LTE0Mi43NDgtMzUuMjA2LTE0NC4yNjItMzQuMzg2bC0uNDgyLjA4OWMtOS45MzgtMi4wNjItMjEuMDYtMy4yOTQtMzMuNTU0LTMuNDk2LTIyLjc2MS0uMzc0LTQwLjAzMiA1Ljk2Ny01My4xMzMgMTUuOTA0IDAgMC0xNjEuNDA4LTY2LjQ5OC0xNTMuODk5IDgzLjYyOCAxLjU5NyAzMS45MzYgNDUuNzc3IDI0MS42NTUgOTguNDcgMTc4LjMxIDE5LjI1OS0yMy4xNjMgMzcuODcxLTQyLjc0OCAzNy44NzEtNDIuNzQ4IDkuMjQyIDYuMTQgMjAuMzA3IDkuMjcyIDMxLjkxMiA4LjE0N2wuODk3LS43NjVjLS4yODEgMi44NzYtLjE1NyA1LjY4OS4zNTkgOS4wMTktMTMuNTcyIDE1LjE2Ny05LjU4NCAxNy44My0zNi43MjMgMjMuNDE2LTI3LjQ1NyA1LjY1OS0xMS4zMjYgMTUuNzM0LS43OTcgMTguMzY3IDEyLjc2OCAzLjE5MyA0Mi4zMDUgNy43MTYgNjIuMjY4LTIwLjIyNGwtLjc5NSAzLjE4OGM1LjMyNSA0LjI2IDQuOTY1IDMwLjYxOSA1LjcyIDQ5LjQ1Mi43NTYgMTguODM0IDIuMDE3IDM2LjQwOSA1Ljg1NiA0Ni43NzEgMy44MzkgMTAuMzYgOC4zNjkgMzcuMDUgNDQuMDM2IDI5LjQwNiAyOS44MDktNi4zODggNTIuNi0xNS41ODIgNTQuNjc3LTEwMS4xMDciIHN0eWxlPSJmaWxsOiMwMDA7c3Ryb2tlOiMwMDA7c3Ryb2tlLXdpZHRoOjM3LjM5NTM7c3Ryb2tlLWxpbmVjYXA6YnV0dDtzdHJva2UtbGluZWpvaW46bWl0ZXIiLz48cGF0aCBzdHJva2U9Im5vbmUiIGQ9Ik00MDIuMzk1IDI3MS4yM2MtNTAuMzAyIDEwLjM3Ni01My43Ni02LjY1NS01My43Ni02LjY1NSA1My4xMTEtNzguODA4IDc1LjMxMy0xNzguODQzIDU2LjE1My0yMDMuMzI2LTUyLjI3LTY2Ljc4NS0xNDIuNzUyLTM1LjItMTQ0LjI2Mi0zNC4zOGwtLjQ4Ni4wODdjLTkuOTM4LTIuMDYzLTIxLjA2LTMuMjkyLTMzLjU2LTMuNDk2LTIyLjc2MS0uMzczLTQwLjAyNiA1Ljk2Ny01My4xMjcgMTUuOTAyIDAgMC0xNjEuNDExLTY2LjQ5NS0xNTMuOTA0IDgzLjYzIDEuNTk3IDMxLjkzOCA0NS43NzYgMjQxLjY1NyA5OC40NzEgMTc4LjMxMiAxOS4yNi0yMy4xNjMgMzcuODY5LTQyLjc0OCAzNy44NjktNDIuNzQ4IDkuMjQzIDYuMTQgMjAuMzA4IDkuMjcyIDMxLjkwOCA4LjE0N2wuOTAxLS43NjVjLS4yOCAyLjg3Ni0uMTUyIDUuNjg5LjM2MSA5LjAxOS0xMy41NzUgMTUuMTY3LTkuNTg2IDE3LjgzLTM2LjcyMyAyMy40MTYtMjcuNDU5IDUuNjU5LTExLjMyOCAxNS43MzQtLjc5NiAxOC4zNjcgMTIuNzY4IDMuMTkzIDQyLjMwNyA3LjcxNiA2Mi4yNjYtMjAuMjI0bC0uNzk2IDMuMTg4YzUuMzE5IDQuMjYgOS4wNTQgMjcuNzExIDguNDI4IDQ4Ljk2OS0uNjI2IDIxLjI1OS0xLjA0NCAzNS44NTQgMy4xNDcgNDcuMjU0IDQuMTkxIDExLjQgOC4zNjggMzcuMDUgNDQuMDQyIDI5LjQwNiAyOS44MDktNi4zODggNDUuMjU2LTIyLjk0MiA0Ny40MDUtNTAuNTU1IDEuNTI1LTE5LjYzMSA0Ljk3Ni0xNi43MjkgNS4xOTQtMzQuMjhsMi43NjgtOC4zMDljMy4xOTItMjYuNjExLjUwNy0zNS4xOTYgMTguODcyLTMxLjIwM2w0LjQ2My4zOTJjMTMuNTE3LjYxNSAzMS4yMDgtMi4xNzQgNDEuNTkxLTcgMjIuMzU4LTEwLjM3NiAzNS42MTgtMjcuNyAxMy41NzMtMjMuMTQ4eiIgc3R5bGU9ImZpbGw6IzMzNjc5MTtzdHJva2U6bm9uZSIvPjxwYXRoIGQ9Ik0yMTUuODY2IDI4Ni40ODRjLTEuMzg1IDQ5LjUxNi4zNDggOTkuMzc3IDUuMTkzIDExMS40OTUgNC44NDggMTIuMTE4IDE1LjIyMyAzNS42ODggNTAuOSAyOC4wNDUgMjkuODA2LTYuMzkgNDAuNjUxLTE4Ljc1NiA0NS4zNTctNDYuMDUxIDMuNDY2LTIwLjA4MiAxMC4xNDgtNzUuODU0IDExLjAwNS04Ny4yODFNMTczLjEwNCAzOC4yNTZTMTEuNTgzLTI3Ljc2IDE5LjA5MiAxMjIuMzY1YzEuNTk3IDMxLjkzOCA0NS43NzkgMjQxLjY2NCA5OC40NzMgMTc4LjMxNiAxOS4yNTYtMjMuMTY2IDM2LjY3MS00MS4zMzUgMzYuNjcxLTQxLjMzNU0yNjAuMzQ5IDI2LjIwN2MtNS41OTEgMS43NTMgODkuODQ4LTM0Ljg4OSAxNDQuMDg3IDM0LjQxNyAxOS4xNTkgMjQuNDg0LTMuMDQzIDEyNC41MTktNTYuMTUzIDIwMy4zMjkiLz48cGF0aCBkPSJNMzQ4LjI4MiAyNjMuOTUzczMuNDYxIDE3LjAzNiA1My43NjQgNi42NTNjMjIuMDQtNC41NTIgOC43NzYgMTIuNzc0LTEzLjU3NyAyMy4xNTUtMTguMzQ1IDguNTE0LTU5LjQ3NCAxMC42OTYtNjAuMTQ2LTEuMDY5LTEuNzI5LTMwLjM1NSAyMS42NDctMjEuMTMzIDE5Ljk2LTI4LjczOS0xLjUyNS02Ljg1LTExLjk3OS0xMy41NzMtMTguODk0LTMwLjMzOC02LjAzNy0xNC42MzMtODIuNzk2LTEyNi44NDkgMjEuMjg3LTExMC4xODMgMy44MTMtLjc4OS0yNy4xNDYtOTkuMDAyLTEyNC41NTMtMTAwLjU5OS05Ny4zODUtMS41OTctOTQuMTkgMTE5Ljc2Mi05NC4xOSAxMTkuNzYyIiBzdHlsZT0ic3Ryb2tlLWxpbmVqb2luOmJldmVsIi8+PHBhdGggZD0iTTE4OC42MDQgMjc0LjMzNGMtMTMuNTc3IDE1LjE2Ni05LjU4NCAxNy44MjktMzYuNzIzIDIzLjQxNy0yNy40NTkgNS42Ni0xMS4zMjYgMTUuNzMzLS43OTcgMTguMzY1IDEyLjc2OCAzLjE5NSA0Mi4zMDcgNy43MTggNjIuMjY2LTIwLjIyOSA2LjA3OC04LjUwOS0uMDM2LTIyLjA4Ni04LjM4NS0yNS41NDctNC4wMzQtMS42NzEtOS40MjgtMy43NjUtMTYuMzYxIDMuOTk0eiIvPjxwYXRoIGQ9Ik0xODcuNzE1IDI3NC4wNjljLTEuMzY4LTguOTE3IDIuOTMtMTkuNTI4IDcuNTM2LTMxLjk0MiA2LjkyMi0xOC42MjYgMjIuODkzLTM3LjI1NSAxMC4xMTctOTYuMzM5LTkuNTIzLTQ0LjAyOS03My4zOTYtOS4xNjMtNzMuNDM2LTMuMTkzLS4wMzkgNS45NjggMi44ODkgMzAuMjYtMS4wNjcgNTguNTQ4LTUuMTYyIDM2LjkxMyAyMy40ODggNjguMTMyIDU2LjQ3OSA2NC45MzgiLz48cGF0aCBkPSJNMTcyLjUxNyAxNDEuN2MtLjI4OCAyLjAzOSAzLjczMyA3LjQ4IDguOTc2IDguMjA3IDUuMjM0LjczIDkuNzE0LTMuNTIyIDkuOTk4LTUuNTU5LjI4NC0yLjAzOS0zLjczMi00LjI4NS04Ljk3Ny01LjAxNS01LjIzNy0uNzMxLTkuNzE5LjMzMy05Ljk5NiAyLjM2N3oiIHN0eWxlPSJmaWxsOiNmZmY7c3Ryb2tlLXdpZHRoOjQuMTU1O3N0cm9rZS1saW5lY2FwOmJ1dHQ7c3Ryb2tlLWxpbmVqb2luOm1pdGVyIi8+PHBhdGggZD0iTTMzMS45NDEgMTM3LjU0M2MuMjg0IDIuMDM5LTMuNzMyIDcuNDgtOC45NzYgOC4yMDctNS4yMzguNzMtOS43MTgtMy41MjItMTAuMDA1LTUuNTU5LS4yNzctMi4wMzkgMy43NC00LjI4NSA4Ljk3OS01LjAxNSA1LjIzOS0uNzMgOS43MTguMzMzIDEwLjAwMiAyLjM2OHoiIHN0eWxlPSJmaWxsOiNmZmY7c3Ryb2tlLXdpZHRoOjIuMDc3NTtzdHJva2UtbGluZWNhcDpidXR0O3N0cm9rZS1saW5lam9pbjptaXRlciIvPjxwYXRoIGQ9Ik0zNTAuNjc2IDEyMy40MzJjLjg2MyAxNS45OTQtMy40NDUgMjYuODg4LTMuOTg4IDQzLjkxNC0uODA0IDI0Ljc0OCAxMS43OTkgNTMuMDc0LTcuMTkxIDgxLjQzNSIvPjwvZz48L3N2Zz4=",
  supabase: "data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIwIDAgMTA5IDExMyIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPHBhdGggZD0iTTYzLjcwNzYgMTEwLjI4NEM2MC44NDgxIDExMy44ODUgNTUuMDUwMiAxMTEuOTEyIDU0Ljk4MTMgMTA3LjMxNEw1My45NzM4IDQwLjA2MjdMOTkuMTkzNSA0MC4wNjI3QzEwNy4zODQgNDAuMDYyNyAxMTEuOTUyIDQ5LjUyMjggMTA2Ljg1OSA1NS45Mzc0TDYzLjcwNzYgMTEwLjI4NFoiIGZpbGw9InVybCgjcGFpbnQwX2xpbmVhcikiLz4KPHBhdGggZD0iTTYzLjcwNzYgMTEwLjI4NEM2MC44NDgxIDExMy44ODUgNTUuMDUwMiAxMTEuOTEyIDU0Ljk4MTMgMTA3LjMxNEw1My45NzM4IDQwLjA2MjdMOTkuMTkzNSA0MC4wNjI3QzEwNy4zODQgNDAuMDYyNyAxMTEuOTUyIDQ5LjUyMjggMTA2Ljg1OSA1NS45Mzc0TDYzLjcwNzYgMTEwLjI4NFoiIGZpbGw9InVybCgjcGFpbnQxX2xpbmVhcikiIGZpbGwtb3BhY2l0eT0iMC4yIi8+CjxwYXRoIGQ9Ik00NS4zMTcgMi4wNzEwM0M0OC4xNzY1IC0xLjUzMDM3IDUzLjk3NDUgMC40NDI5MzcgNTQuMDQzNCA1LjA0MUw1NC40ODQ5IDcyLjI5MjJIOS44MzExM0MxLjY0MDM4IDcyLjI5MjIgLTIuOTI3NzUgNjIuODMyMSAyLjE2NTUgNTYuNDE3NUw0NS4zMTcgMi4wNzEwM1oiIGZpbGw9IiMzRUNGOEUiLz4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0icGFpbnQwX2xpbmVhciIgeDE9IjUzLjk3MzgiIHkxPSI1NC45NzQiIHgyPSI5NC4xNjM1IiB5Mj0iNzEuODI5NSIgZ3JhZGllbnRVbml0cz0idXNlclNwYWNlT25Vc2UiPgo8c3RvcCBzdG9wLWNvbG9yPSIjMjQ5MzYxIi8+CjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzNFQ0Y4RSIvPgo8L2xpbmVhckdyYWRpZW50Pgo8bGluZWFyR3JhZGllbnQgaWQ9InBhaW50MV9saW5lYXIiIHgxPSIzNi4xNTU4IiB5MT0iMzAuNTc4IiB4Mj0iNTQuNDg0NCIgeTI9IjY1LjA4MDYiIGdyYWRpZW50VW5pdHM9InVzZXJTcGFjZU9uVXNlIj4KPHN0b3AvPgo8c3RvcCBvZmZzZXQ9IjEiIHN0b3Atb3BhY2l0eT0iMCIvPgo8L2xpbmVhckdyYWRpZW50Pgo8L2RlZnM+Cjwvc3ZnPgo=",
  gemini: "data:image/svg+xml;base64,PHN2ZyB2aWV3Qm94PSIwIDAgMjk2IDI5OCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiB3aWR0aD0iMjk2IiBoZWlnaHQ9IjI5OCIgZmlsbD0ibm9uZSI+PG1hc2sgaWQ9ImEiIHdpZHRoPSIyOTYiIGhlaWdodD0iMjk4IiB4PSIwIiB5PSIwIiBtYXNrVW5pdHM9InVzZXJTcGFjZU9uVXNlIiBzdHlsZT0ibWFzay10eXBlOmFscGhhIj48cGF0aCBmaWxsPSIjMzE4NkZGIiBkPSJNMTQxLjIwMSA0Ljg4NmMyLjI4Mi02LjE3IDExLjA0Mi02LjA3MSAxMy4xODQuMTQ4bDUuOTg1IDE3LjM3YTE4NC4wMDQgMTg0LjAwNCAwIDAgMCAxMTEuMjU3IDExMy4wNDlsMTkuMzA0IDYuOTk3YzYuMTQzIDIuMjI3IDYuMTU2IDEwLjkxLjAyIDEzLjE1NWwtMTkuMzUgNy4wODJhMTg0LjAwMSAxODQuMDAxIDAgMCAwLTEwOS40OTUgMTA5LjM4NWwtNy41NzMgMjAuNjI5Yy0yLjI0MSA2LjEwNS0xMC44NjkgNi4xMjEtMTMuMTMzLjAyNWwtNy45MDgtMjEuMjk2YTE4NCAxODQgMCAwIDAtMTA5LjAyLTEwOC42NThsLTE5LjY5OC03LjIzOWMtNi4xMDItMi4yNDMtNi4xMTgtMTAuODY3LS4wMjUtMTMuMTMybDIwLjA4My03LjQ2N0ExODMuOTk4IDE4My45OTggMCAwIDAgMTMzLjI5MSAyNi4yOGw3LjkxLTIxLjM5NFoiLz48L21hc2s+PGcgbWFzaz0idXJsKCNhKSI+PGcgZmlsdGVyPSJ1cmwoI2IpIj48ZWxsaXBzZSBjeD0iMTYzIiBjeT0iMTQ5IiBmaWxsPSIjMzY4OUZGIiByeD0iMTk2IiByeT0iMTU5Ii8+PC9nPjxnIGZpbHRlcj0idXJsKCNjKSI+PGVsbGlwc2UgY3g9IjMzLjUiIGN5PSIxNDIuNSIgZmlsbD0iI0Y2QzAxMyIgcng9IjY4LjUiIHJ5PSI3Mi41Ii8+PC9nPjxnIGZpbHRlcj0idXJsKCNkKSI+PGVsbGlwc2UgY3g9IjE5LjUiIGN5PSIxNDguNSIgZmlsbD0iI0Y2QzAxMyIgcng9IjY4LjUiIHJ5PSI3Mi41Ii8+PC9nPjxnIGZpbHRlcj0idXJsKCNlKSI+PHBhdGggZmlsbD0iI0ZBNDM0MCIgZD0iTTE5NCAxMC41QzE3MiA4Mi41IDY1LjUgMTM0LjMzMyAyMi41IDEzNUwxNDQtNjZsNTAgNzYuNVoiLz48L2c+PGcgZmlsdGVyPSJ1cmwoI2YpIj48cGF0aCBmaWxsPSIjRkE0MzQwIiBkPSJNMTkwLjUtMTIuNUMxNjguNSA1OS41IDYyIDExMS4zMzMgMTkgMTEyTDE0MC41LTg5bDUwIDc2LjVaIi8+PC9nPjxnIGZpbHRlcj0idXJsKCNnKSI+PHBhdGggZmlsbD0iIzE0QkI2OSIgZD0iTTE5NC41IDI3OS41QzE3Mi41IDIwNy41IDY2IDE1NS42NjcgMjMgMTU1bDEyMS41IDIwMSA1MC03Ni41WiIvPjwvZz48ZyBmaWx0ZXI9InVybCgjaCkiPjxwYXRoIGZpbGw9IiMxNEJCNjkiIGQ9Ik0xOTYuNSAzMjAuNUMxNzQuNSAyNDguNSA2OCAxOTYuNjY3IDI1IDE5NmwxMjEuNSAyMDEgNTAtNzYuNVoiLz48L2c+PC9nPjxkZWZzPjxmaWx0ZXIgaWQ9ImIiIHdpZHRoPSI0NjQiIGhlaWdodD0iMzkwIiB4PSItNjkiIHk9Ii00NiIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiPjxmZUZsb29kIGZsb29kLW9wYWNpdHk9IjAiIHJlc3VsdD0iQmFja2dyb3VuZEltYWdlRml4Ii8+PGZlQmxlbmQgaW49IlNvdXJjZUdyYXBoaWMiIGluMj0iQmFja2dyb3VuZEltYWdlRml4IiByZXN1bHQ9InNoYXBlIi8+PGZlR2F1c3NpYW5CbHVyIHJlc3VsdD0iZWZmZWN0MV9mb3JlZ3JvdW5kQmx1cl82OV8xNzk5OCIgc3RkRGV2aWF0aW9uPSIxOCIvPjwvZmlsdGVyPjxmaWx0ZXIgaWQ9ImMiIHdpZHRoPSIyNjUiIGhlaWdodD0iMjczIiB4PSItOTkiIHk9IjYiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIj48ZmVGbG9vZCBmbG9vZC1vcGFjaXR5PSIwIiByZXN1bHQ9IkJhY2tncm91bmRJbWFnZUZpeCIvPjxmZUJsZW5kIGluPSJTb3VyY2VHcmFwaGljIiBpbjI9IkJhY2tncm91bmRJbWFnZUZpeCIgcmVzdWx0PSJzaGFwZSIvPjxmZUdhdXNzaWFuQmx1ciByZXN1bHQ9ImVmZmVjdDFfZm9yZWdyb3VuZEJsdXJfNjlfMTc5OTgiIHN0ZERldmlhdGlvbj0iMzIiLz48L2ZpbHRlcj48ZmlsdGVyIGlkPSJkIiB3aWR0aD0iMjY1IiBoZWlnaHQ9IjI3MyIgeD0iLTExMyIgeT0iMTIiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIj48ZmVGbG9vZCBmbG9vZC1vcGFjaXR5PSIwIiByZXN1bHQ9IkJhY2tncm91bmRJbWFnZUZpeCIvPjxmZUJsZW5kIGluPSJTb3VyY2VHcmFwaGljIiBpbjI9IkJhY2tncm91bmRJbWFnZUZpeCIgcmVzdWx0PSJzaGFwZSIvPjxmZUdhdXNzaWFuQmx1ciByZXN1bHQ9ImVmZmVjdDFfZm9yZWdyb3VuZEJsdXJfNjlfMTc5OTgiIHN0ZERldmlhdGlvbj0iMzIiLz48L2ZpbHRlcj48ZmlsdGVyIGlkPSJlIiB3aWR0aD0iMjk5LjUiIGhlaWdodD0iMzI5IiB4PSItNDEuNSIgeT0iLTEzMCIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiPjxmZUZsb29kIGZsb29kLW9wYWNpdHk9IjAiIHJlc3VsdD0iQmFja2dyb3VuZEltYWdlRml4Ii8+PGZlQmxlbmQgaW49IlNvdXJjZUdyYXBoaWMiIGluMj0iQmFja2dyb3VuZEltYWdlRml4IiByZXN1bHQ9InNoYXBlIi8+PGZlR2F1c3NpYW5CbHVyIHJlc3VsdD0iZWZmZWN0MV9mb3JlZ3JvdW5kQmx1cl82OV8xNzk5OCIgc3RkRGV2aWF0aW9uPSIzMiIvPjwvZmlsdGVyPjxmaWx0ZXIgaWQ9ImYiIHdpZHRoPSIyOTkuNSIgaGVpZ2h0PSIzMjkiIHg9Ii00NSIgeT0iLTE1MyIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiPjxmZUZsb29kIGZsb29kLW9wYWNpdHk9IjAiIHJlc3VsdD0iQmFja2dyb3VuZEltYWdlRml4Ii8+PGZlQmxlbmQgaW49IlNvdXJjZUdyYXBoaWMiIGluMj0iQmFja2dyb3VuZEltYWdlRml4IiByZXN1bHQ9InNoYXBlIi8+PGZlR2F1c3NpYW5CbHVyIHJlc3VsdD0iZWZmZWN0MV9mb3JlZ3JvdW5kQmx1cl82OV8xNzk5OCIgc3RkRGV2aWF0aW9uPSIzMiIvPjwvZmlsdGVyPjxmaWx0ZXIgaWQ9ImciIHdpZHRoPSIyOTkuNSIgaGVpZ2h0PSIzMjkiIHg9Ii00MSIgeT0iOTEiIGNvbG9yLWludGVycG9sYXRpb24tZmlsdGVycz0ic1JHQiIgZmlsdGVyVW5pdHM9InVzZXJTcGFjZU9uVXNlIj48ZmVGbG9vZCBmbG9vZC1vcGFjaXR5PSIwIiByZXN1bHQ9IkJhY2tncm91bmRJbWFnZUZpeCIvPjxmZUJsZW5kIGluPSJTb3VyY2VHcmFwaGljIiBpbjI9IkJhY2tncm91bmRJbWFnZUZpeCIgcmVzdWx0PSJzaGFwZSIvPjxmZUdhdXNzaWFuQmx1ciByZXN1bHQ9ImVmZmVjdDFfZm9yZWdyb3VuZEJsdXJfNjlfMTc5OTgiIHN0ZERldmlhdGlvbj0iMzIiLz48L2ZpbHRlcj48ZmlsdGVyIGlkPSJoIiB3aWR0aD0iMjk5LjUiIGhlaWdodD0iMzI5IiB4PSItMzkiIHk9IjEzMiIgY29sb3ItaW50ZXJwb2xhdGlvbi1maWx0ZXJzPSJzUkdCIiBmaWx0ZXJVbml0cz0idXNlclNwYWNlT25Vc2UiPjxmZUZsb29kIGZsb29kLW9wYWNpdHk9IjAiIHJlc3VsdD0iQmFja2dyb3VuZEltYWdlRml4Ii8+PGZlQmxlbmQgaW49IlNvdXJjZUdyYXBoaWMiIGluMj0iQmFja2dyb3VuZEltYWdlRml4IiByZXN1bHQ9InNoYXBlIi8+PGZlR2F1c3NpYW5CbHVyIHJlc3VsdD0iZWZmZWN0MV9mb3JlZ3JvdW5kQmx1cl82OV8xNzk5OCIgc3RkRGV2aWF0aW9uPSIzMiIvPjwvZmlsdGVyPjwvZGVmcz48L3N2Zz4=",
  claude: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNTYiIGhlaWdodD0iMjU3IiBwcmVzZXJ2ZUFzcGVjdFJhdGlvPSJ4TWlkWU1pZCIgdmlld0JveD0iMCAwIDI1NiAyNTciPjxwYXRoIGZpbGw9IiNEOTc3NTciIGQ9Im01MC4yMjggMTcwLjMyMSA1MC4zNTctMjguMjU3Ljg0My0yLjQ2My0uODQzLTEuMzYxaC0yLjQ2MmwtOC40MjYtLjUxOC0yOC43NzUtLjc3OC0yNC45NTItMS4wMzctMjQuMTc1LTEuMjk2LTYuMDkyLTEuMjk3TDAgMTI1Ljc5NmwuNTgzLTMuNzU5IDUuMTItMy40MzQgNy4zMjQuNjQ4IDE2LjIwMiAxLjEwMSAyNC4zMDQgMS42ODUgMTcuNjI5IDEuMDM3IDI2LjExOCAyLjcyMmg0LjE0OGwuNTgzLTEuNjg1LTEuNDI2LTEuMDM3LTEuMTAxLTEuMDM3LTI1LjE0Ny0xNy4wNDUtMjcuMjItMTguMDE3LTE0LjI1OC0xMC4zNy03LjcxMy01LjI1LTMuODg4LTQuOTI1LTEuNjg1LTEwLjc1OCA3LTcuNzEzIDkuMzk3LjY0OSAyLjM5OC42NDggOS41MjcgNy4zMjMgMjAuMzUgMTUuNzVMOTQuODE3IDkxLjlsMy44ODkgMy4yNCAxLjU1NS0xLjEwMi4xOTUtLjc3Ny0xLjc1LTIuOTE3LTE0LjQ1My0yNi4xMTgtMTUuNDI1LTI2LjU3Mi02Ljg3LTExLjAxOC0xLjgxNC02LjYxYy0uNjQ4LTIuNzIzLTEuMTAyLTQuOTkxLTEuMTAyLTcuNzc4bDcuOTcyLTEwLjgyM0w3MS40MiAwIDgyLjA1IDEuNDI2bDQuNDcyIDMuODg4IDYuNjEgMTUuMTAxIDEwLjY5NCAyMy43ODYgMTYuNTkxIDMyLjM0IDQuODYxIDkuNTkyIDIuNTkyIDguODc5Ljk3MyAyLjcyMmgxLjY4NXYtMS41NTZsMS4zNi0xOC4yMTEgMi41MjgtMjIuMzYgMi40NjMtMjguNzc2Ljg0My04LjEgNC4wMTgtOS43MjIgNy45NzEtNS4yNSA2LjIyMiAyLjk4MSA1LjEyIDcuMzI0LS43MTMgNC43My0zLjA0NiAxOS43NjgtNS45NjIgMzAuOTgtMy44ODkgMjAuNzM5aDIuMjY4bDIuNTkzLTIuNTkzIDEwLjQ5OS0xMy45MzQgMTcuNjI4LTIyLjAzNiA3Ljc3OC04Ljc0OSA5LjA3My05LjY1NyA1LjgzMy00LjYwMWgxMS4wMThsOC4xIDEyLjA1NS0zLjYyOCAxMi40NDMtMTEuMzQyIDE0LjM4OC05LjM5OCAxMi4xODQtMTMuNDggMTguMTQ3LTguNDI2IDE0LjUxOC43NzggMS4xNjYgMi4wMS0uMTk0IDMwLjQ2LTYuNDgxIDE2LjQ2Mi0yLjk4MiAxOS42MzctMy4zNyA4Ljg4IDQuMTQ4Ljk3MSA0LjIxMy0zLjUgOC42Mi0yMC45OTggNS4xODQtMjQuNjI4IDQuOTI2LTM2LjY4MiA4LjY4NS0uNDU0LjMyNC41MTkuNjQ4IDE2LjUyNiAxLjU1NSA3LjA2NS4zODloMTcuMzA0bDMyLjIxIDIuMzk4IDguNDI2IDUuNTc0IDUuMDU1IDYuODA1LS44NDMgNS4xODQtMTIuOTYyIDYuNjExLTE3LjQ5OC00LjE0OC00MC44My05LjcyMS0xNC0zLjVoLTEuOTQ0djEuMTY3bDExLjY2NiAxMS40MDYgMjEuMzg3IDE5LjMxNCAyNi43NjcgMjQuODg3IDEuMzYgNi4xNTctMy40MzQgNC44Ni0zLjYzLS41MTgtMjMuNTI2LTE3LjY5My05LjA3My03Ljk3Mi0yMC41NDUtMTcuMzA0aC0xLjM2djEuODE0bDQuNzMgNi45MzUgMjUuMDE3IDM3LjU5IDEuMjk2IDExLjUzNi0xLjgxNCAzLjc2LTYuNDgxIDIuMjY4LTcuMTMtMS4yOTctMTQuNjQ3LTIwLjU0NC0xNS4xLTIzLjEzOC0xMi4xODUtMjAuNzM5LTEuNDkuODQzLTcuMTk0IDc3LjQ0OC0zLjM3IDMuOTUzLTcuNzc4IDIuOTgxLTYuNDgtNC45MjUtMy40MzYtNy45NzIgMy40MzUtMTUuNzQ5IDQuMTQ4LTIwLjU0NCAzLjM3LTE2LjMzMyAzLjA0Ni0yMC4yODUgMS44MTUtNi43NC0uMTMtLjQ1NC0xLjQ5LjE5NC0xNS4yOTUgMjAuOTk5LTIzLjI2NyAzMS40MzMtMTguNDA2IDE5LjcwMi00LjQwNyAxLjc1LTcuNjQ4LTMuOTU0LjcxMy03LjA2NCA0LjI3Ny02LjI4NiAyNS40Ny0zMi40MDUgMTUuMzYtMjAuMDkyIDkuOTE3LTExLjYtLjA2NS0xLjY4NmgtLjU4M0w0NC4wNyAxOTguMTI1bC0xMi4wNTUgMS41NTUtNS4xODUtNC44Ni42NDgtNy45NzIgMi40NjMtMi41OTMgMjAuMzUtMTMuOTk5LS4wNjQuMDY1WiIvPjwvc3ZnPg==",
  ai: "data:image/svg+xml;base64,PCEtLSBAbGljZW5zZSBsdWNpZGUtc3RhdGljIHYxLjgyLjAgLSBJU0MgLS0+CjxzdmcKICBjbGFzcz0ibHVjaWRlIGx1Y2lkZS1zcGFya2xlcyIKICB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciCiAgd2lkdGg9IjI0IgogIGhlaWdodD0iMjQiCiAgdmlld0JveD0iMCAwIDI0IDI0IgogIGZpbGw9Im5vbmUiCiAgc3Ryb2tlPSIjM2Q0NjYwIgogIHN0cm9rZS13aWR0aD0iMS43IgogIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIKICBzdHJva2UtbGluZWpvaW49InJvdW5kIgo+CiAgPHBhdGggZD0iTTExLjAxNyAyLjgxNGExIDEgMCAwIDEgMS45NjYgMGwxLjA1MSA1LjU1OGEyIDIgMCAwIDAgMS41OTQgMS41OTRsNS41NTggMS4wNTFhMSAxIDAgMCAxIDAgMS45NjZsLTUuNTU4IDEuMDUxYTIgMiAwIDAgMC0xLjU5NCAxLjU5NGwtMS4wNTEgNS41NThhMSAxIDAgMCAxLTEuOTY2IDBsLTEuMDUxLTUuNTU4YTIgMiAwIDAgMC0xLjU5NC0xLjU5NGwtNS41NTgtMS4wNTFhMSAxIDAgMCAxIDAtMS45NjZsNS41NTgtMS4wNTFhMiAyIDAgMCAwIDEuNTk0LTEuNTk0eiIgLz4KICA8cGF0aCBkPSJNMjAgMnY0IiAvPgogIDxwYXRoIGQ9Ik0yMiA0aC00IiAvPgogIDxjaXJjbGUgY3g9IjQiIGN5PSIyMCIgcj0iMiIgLz4KPC9zdmc+Cg==",
} as const;

type IconName = keyof typeof ICONS;

const LIGHT = {
  paper: "oklch(98.5% 0.004 250)",
  paper2: "oklch(96.5% 0.005 252)",
  rule: "oklch(93% 0.007 255)",
  rule2: "oklch(83% 0.011 255)",
  muted: "oklch(56% 0.013 255)",
  neutral: "oklch(46% 0.015 255)",
  ink2: "oklch(34% 0.018 257)",
  ink: "oklch(24% 0.020 258)",
  accent: "oklch(58% 0.20 256)",
  g1: "oklch(66% 0.15 155)",
  g1Ink: "oklch(48% 0.13 155)",
  g1Tint: "oklch(96.5% 0.02 155 / .5)",
  accentSoft: "oklch(58% 0.20 256 / .45)",
  accentTint: "oklch(97% 0.012 256 / .5)",
  veil: "oklch(98.5% 0.004 250 / .78)",
};

const DARK: typeof LIGHT = {
  paper: "oklch(18% 0.012 255)",
  paper2: "oklch(22% 0.014 255)",
  rule: "oklch(24% 0.013 255)",
  rule2: "oklch(38% 0.018 255)",
  muted: "oklch(65% 0.014 255)",
  neutral: "oklch(72% 0.012 255)",
  ink2: "oklch(85% 0.010 255)",
  ink: "oklch(94% 0.008 255)",
  accent: "oklch(70% 0.16 256)",
  g1: "oklch(68% 0.13 155)",
  g1Ink: "oklch(80% 0.12 155)",
  g1Tint: "oklch(26% 0.035 155 / .40)",
  accentSoft: "oklch(70% 0.16 256 / .5)",
  accentTint: "oklch(28% 0.045 256 / .35)",
  veil: "oklch(18% 0.012 255 / .78)",
};

type Tokens = typeof LIGHT;

const JP = '"Hiragino Sans", "Yu Gothic UI", "Noto Sans CJK JP", "Noto Sans JP"';
const FONT_DISPLAY = `"Geist", ${JP}, ui-sans-serif, system-ui, sans-serif`;
const FONT_MONO = `"JetBrains Mono", ${JP}, ui-monospace, "SF Mono", Menlo, monospace`;

const W = 1000;
const H = 620;

function Group(props: {
  t: Tokens;
  kind: "deploy" | "supabase" | "ai";
  left: number;
  top: number;
  width: number;
  height: number;
  children: ReactNode;
}) {
  const { t, kind } = props;
  const look: Record<typeof kind, { box: CSSProperties; label: string }> = {
    deploy: { box: { border: `1.5px solid ${t.accentSoft}`, background: t.accentTint }, label: t.accent },
    supabase: { box: { border: `1.5px solid ${t.g1}`, background: t.g1Tint }, label: t.g1Ink },
    ai: { box: { border: `1.5px dashed ${t.rule2}`, background: t.paper2 }, label: t.ink2 },
  };
  return (
    <div
      style={{
        position: "absolute",
        left: props.left,
        top: props.top,
        width: props.width,
        height: props.height,
        borderRadius: 12,
        ...look[kind].box,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 12,
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontFamily: FONT_DISPLAY,
          fontSize: 12,
          fontWeight: 600,
          color: look[kind].label,
          whiteSpace: "nowrap",
        }}
      >
        {props.children}
      </div>
    </div>
  );
}

function LabelIcon({ icon, plate, dark }: { icon: IconName; plate?: boolean; dark: boolean }) {
  // 暗い版では、黒い線の印に白い下地を敷く（色は変えない）
  const onPlate = plate && dark;
  return (
    <img
      src={ICONS[icon]}
      alt=""
      style={
        onPlate
          ? { width: 18, height: 18, background: "#fff", borderRadius: 3, padding: 2 }
          : { width: 14, height: 14 }
      }
    />
  );
}

function Node(props: { t: Tokens; cx: number; top: number; icon: IconName; name: string; role: string }) {
  const { t } = props;
  const span: CSSProperties = { background: t.veil, padding: "0 4px", borderRadius: 3 };
  return (
    <div style={{ position: "absolute", left: props.cx - 66, top: props.top, width: 132, textAlign: "center" }}>
      <div
        style={{
          width: 60,
          height: 60,
          margin: "0 auto",
          borderRadius: 12,
          background: "#fff",
          border: `1px solid ${t.rule2}`,
          display: "grid",
          placeItems: "center",
          boxShadow: "0 1px 2px oklch(24% 0.02 258 / 0.05)",
        }}
      >
        <img src={ICONS[props.icon]} alt="" style={{ width: 34, height: 34, objectFit: "contain" }} />
      </div>
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 13, marginTop: 8, color: t.ink }}>
        <span style={span}>{props.name}</span>
      </div>
      <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, marginTop: 2, color: t.muted, letterSpacing: "0.04em" }}>
        <span style={span}>{props.role}</span>
      </div>
    </div>
  );
}

export default function StackDiagram({ theme = "light" }: { theme?: "light" | "dark" }) {
  const dark = theme === "dark";
  const t = dark ? DARK : LIGHT;

  const main = { stroke: t.accent, strokeWidth: 1.6, fill: "none" };
  const sub = { stroke: t.neutral, strokeWidth: 1.4, fill: "none" };
  const label = (accent: boolean): CSSProperties => ({
    fontFamily: FONT_MONO,
    fontSize: 10.5,
    letterSpacing: "0.04em",
    fill: accent ? t.accent : t.neutral,
    paintOrder: "stroke",
    stroke: t.paper,
    strokeWidth: 4,
    strokeLinejoin: "round",
  });

  return (
    <div style={{ overflowX: "auto", border: `1px solid ${t.rule2}`, borderRadius: 10 }}>
      <div
        lang="ja"
        style={{
          position: "relative",
          width: W,
          height: H,
          background: t.paper,
          backgroundImage: `linear-gradient(${t.rule} 1px, transparent 1px), linear-gradient(90deg, ${t.rule} 1px, transparent 1px)`,
          backgroundSize: "24px 24px",
          backgroundPosition: "-1px -1px",
          color: t.ink,
        }}
      >
        {/* グループ */}
        <Group t={t} kind="deploy" left={250} top={110} width={180} height={210}>
          ロリポップ！デプロイナウ
        </Group>
        <Group t={t} kind="supabase" left={570} top={110} width={360} height={370}>
          <LabelIcon icon="supabase" dark={dark} />
          Supabase
        </Group>
        <Group t={t} kind="ai" left={170} top={380} width={340} height={210}>
          <LabelIcon icon="ai" plate dark={dark} />
          AI
        </Group>

        {/* 線 */}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, width: W, height: H, pointerEvents: "none" }}
        >
          <defs>
            <marker
              id="sd-ar"
              viewBox="0 0 10 10"
              refX={8}
              refY={5}
              markerWidth={6.5}
              markerHeight={6.5}
              orient="auto-start-reverse"
            >
              <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
            </marker>
          </defs>
          <path {...main} d="M136 200 H304" markerEnd="url(#sd-ar)" />
          <text style={label(true)} x={220} y={192} textAnchor="middle">画面と操作</text>
          <path {...main} d="M376 190 H624" markerEnd="url(#sd-ar)" />
          <text style={label(true)} x={500} y={182} textAnchor="middle">データの読み書き</text>
          <path {...sub} d="M376 218 H480 V360 H624" markerEnd="url(#sd-ar)" />
          <text style={label(false)} x={490} y={292}>ログイン確認</text>
          <path {...sub} d="M696 200 H804" markerEnd="url(#sd-ar)" />
          <text style={label(false)} x={750} y={192} textAnchor="middle">変更</text>
          <path {...main} d="M840 164 V70 H100 V164" markerEnd="url(#sd-ar)" />
          <text style={label(true)} x={470} y={62} textAnchor="middle">チャットの即時反映</text>
          <path {...main} d="M340 276 V410 H260 V434" markerEnd="url(#sd-ar)" />
          <text style={label(true)} x={350} y={352}>決まったことの下書き</text>
          <path {...sub} strokeDasharray="4 5" d="M340 410 H420 V434" markerEnd="url(#sd-ar)" />
          <text style={label(false)} x={380} y={402} textAnchor="middle">使えないとき</text>
        </svg>

        {/* 部品 */}
        <Node t={t} cx={100} top={170} icon="browser" name="ブラウザ" role="利用者" />
        <Node t={t} cx={340} top={170} icon="nextjs" name="Next.js" role="画面と API" />
        <Node t={t} cx={660} top={170} icon="postgresql" name="PostgreSQL" role="データ" />
        <Node t={t} cx={840} top={170} icon="supabase" name="Supabase Realtime" role="即時反映" />
        <Node t={t} cx={660} top={330} icon="supabase" name="Supabase Auth" role="ログイン" />
        <Node t={t} cx={260} top={440} icon="gemini" name="Gemini" role="主（ふだん）" />
        <Node t={t} cx={420} top={440} icon="claude" name="Claude" role="予備" />
      </div>
    </div>
  );
}
