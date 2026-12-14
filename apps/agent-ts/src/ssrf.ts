import dns from "node:dns/promises";
import net from "node:net";
import { TerminalError } from "@cairnflow/sdk";

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // ULA
  if (normalized.startsWith("fe8") || normalized.startsWith("fe9") || normalized.startsWith("fea") || normalized.startsWith("feb")) {
    return true; // link-local
  }
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const v4Match = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match && isPrivateIpv4(v4Match[1])) return true;
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateIpv4(ip);
  if (ver === 6) return isPrivateIpv6(ip);
  return true;
}

export async function assertSafeHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new TerminalError(`Invalid URL: ${rawUrl}`, 400);
  }

  if (parsed.protocol !== "https:") {
    throw new TerminalError(`Blocked non-HTTPS URL: ${rawUrl}`, 400);
  }
  if (parsed.port && parsed.port !== "443") {
    throw new TerminalError(`Blocked non-443 port in URL: ${rawUrl}`, 400);
  }
  if (parsed.username || parsed.password) {
    throw new TerminalError(`Blocked credentials in URL: ${rawUrl}`, 400);
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new TerminalError(`Blocked private hostname: ${host}`, 400);
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new TerminalError(`Blocked private IP target: ${host}`, 400);
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch (err) {
    throw new TerminalError(
      `DNS lookup failed for ${host}: ${err instanceof Error ? err.message : String(err)}`,
      400,
    );
  }

  if (records.length === 0) {
    throw new TerminalError(`No DNS records found for ${host}`, 400);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new TerminalError(`SSRF guard blocked private address ${rec.address} for ${host}`, 400);
    }
  }

  return parsed;
}
