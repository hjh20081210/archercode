/** 视觉模型选择：第一个配置了 Key 的 OpenAI 兼容 / Anthropic 提供方 */
import { listProvidersRaw } from "./models.js";

export interface VisionProvider {
  kind: "openai" | "anthropic";
  baseUrl: string;
  apiKey?: string;
  model: string;
  label: string;
}

export function visionProvider(): VisionProvider | null {
  for (const p of listProvidersRaw()) {
    if (p.apiKey && p.type === "anthropic") {
      return { kind: "anthropic", baseUrl: p.baseUrl || "https://api.anthropic.com", apiKey: p.apiKey, model: p.model, label: p.name };
    }
    if (p.apiKey && p.type === "openai-compatible") {
      return { kind: "openai", baseUrl: p.baseUrl || "https://api.openai.com/v1", apiKey: p.apiKey, model: p.model, label: p.name };
    }
  }
  return null;
}

/** 生图模型：第一个配置了 Key 的 OpenAI 兼容提供方（/images/generations） */
export function imageProvider(): { baseUrl: string; apiKey: string; model: string; label: string } | null {
  for (const p of listProvidersRaw()) {
    if (p.apiKey && p.type === "openai-compatible") {
      return { baseUrl: (p.baseUrl || "https://api.openai.com/v1").replace(/\/$/, ""), apiKey: p.apiKey, model: p.model, label: p.name };
    }
  }
  return null;
}
