import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");

function readEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

const merged = {
  ...readEnvFile(path.join(ROOT, ".env")),
  ...readEnvFile(path.join(ROOT, ".env.cairn")),
};

function getEnv(key: string, fallback = ""): string {
  return process.env[key] ?? merged[key] ?? fallback;
}

export const config = {
  port: Number(getEnv("AGENT_PORT", "9080")),
  settingsPort: Number(getEnv("AGENT_SETTINGS_PORT", "9081")),
  llmBaseUrl: getEnv("LLM_BASE_URL", "https://api.openai.com/v1"),
  llmApiKey: getEnv("LLM_API_KEY", ""),
  llmModel: getEnv("LLM_MODEL", "gpt-4.1"),
  llmSpecialistModel: getEnv("LLM_SPECIALIST_MODEL", ""),
  tavilyApiKey: getEnv("TAVILY_API_KEY", ""),
  cairnNodeUrl: getEnv("CAIRNFLOW_NODE_A_URL", "http://127.0.0.1:8080"),
  cairnNodeUrls: [
    getEnv("CAIRNFLOW_NODE_A_URL", "http://127.0.0.1:8080"),
    getEnv("CAIRNFLOW_NODE_B_URL", "http://127.0.0.1:8090"),
  ],
  cairnInvokeKey: getEnv("CAIRN_INVOKE_KEY", "") || getEnv("CAIRNFLOW_ADMIN_KEY", ""),
  cairnIdentityKid: getEnv("CAIRN_IDENTITY_KID", ""),
};
