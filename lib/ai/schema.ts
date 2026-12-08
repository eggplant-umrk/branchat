// JsonSchema（lib/ai/types.ts のサブセット）の検査と、各 provider の形への変換。

import type { JsonSchema } from "./types";

/**
 * 値が schema に合うか調べる。合えば null、合わなければ最初に見つけた食い違いの場所を返す。
 * 余分なプロパティは許す（落とすのは呼ぶ側の検査で行う）。
 */
export function validateJson(schema: JsonSchema, value: unknown, path = "$"): string | null {
  if (value === null) {
    return schema.nullable ? null : `${path} が null です`;
  }

  switch (schema.type) {
    case "string":
      if (typeof value !== "string") return `${path} が文字列ではありません`;
      if (schema.enum && !schema.enum.includes(value)) return `${path} が決められた値ではありません`;
      return null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return `${path} が数ではありません`;
      return null;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) return `${path} が整数ではありません`;
      return null;
    case "boolean":
      if (typeof value !== "boolean") return `${path} が真偽値ではありません`;
      return null;
    case "array": {
      if (!Array.isArray(value)) return `${path} が配列ではありません`;
      if (!schema.items) return null;
      for (let i = 0; i < value.length; i++) {
        const error = validateJson(schema.items, value[i], `${path}[${i}]`);
        if (error) return error;
      }
      return null;
    }
    case "object": {
      if (typeof value !== "object" || Array.isArray(value)) return `${path} がオブジェクトではありません`;
      const record = value as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (!(key in record) || record[key] === undefined) return `${path}.${key} がありません`;
      }
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (record[key] === undefined) continue;
        const error = validateJson(child, record[key], `${path}.${key}`);
        if (error) return error;
      }
      return null;
    }
  }
}

/**
 * Gemini の responseSchema（OpenAPI の Schema オブジェクト）に変換する。
 * type は大文字（STRING / OBJECT など）。プロパティの順番は propertyOrdering で固定する。
 */
export function toGeminiSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type.toUpperCase() };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = [...schema.enum];
  if (schema.nullable) out.nullable = true;
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (schema.properties) {
    const properties: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(schema.properties)) properties[key] = toGeminiSchema(child);
    out.properties = properties;
    out.propertyOrdering = Object.keys(schema.properties);
  }
  if (schema.required && schema.required.length > 0) out.required = [...schema.required];
  return out;
}

/**
 * Claude の構造化出力（output_config.format の json_schema）に変換する。
 * object には必ず additionalProperties: false を付ける（Claude の決まり）。null を許すときは anyOf で表す。
 */
export function toClaudeSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = { type: schema.type };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = [...schema.enum];
  if (schema.items) out.items = toClaudeSchema(schema.items);
  if (schema.type === "object") {
    const properties: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(schema.properties ?? {})) properties[key] = toClaudeSchema(child);
    out.properties = properties;
    out.required = [...(schema.required ?? [])];
    out.additionalProperties = false;
  }
  if (schema.nullable) return { anyOf: [out, { type: "null" }] };
  return out;
}
