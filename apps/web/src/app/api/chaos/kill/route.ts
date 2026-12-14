import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  checkNodesHealth,
  fetchCairnResilient,
  getCairnConfig,
  getChaosState,
  rowsToObjects,
  runCairnSql,
  type KillEvent,
} from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

interface ClusterRange {
  range: number;
  leader: string;
  term: number;
}

export async function POST(req: Request) {
  let body: { chatId?: string } = {};
  try {
    body = (await req.json()) as { chatId?: string };
  } catch {
    // optional body
  }

  const cfg = getCairnConfig();
  const chaos = getChaosState();
  const nowMs = Date.now();
  const elapsedSec = Math.floor((nowMs - chaos.lastKillAtMs) / 1000);

  if (elapsedSec < cfg.chaosCooldownSec) {
    return Response.json(
      {
        error: `Chaos kill switch is in cooldown (${cfg.chaosCooldownSec - elapsedSec}s remaining).`,
        cooldownRemainingSec: cfg.chaosCooldownSec - elapsedSec,
      },
      { status: 429 },
    );
  }

  // Pre-flight guard #1: require >= 2 healthy nodes before allowing a real SIGKILL
  const nodes = await checkNodesHealth();
  const healthyNodes = nodes.filter((n) => n.healthy);
  if (healthyNodes.length < 2) {
    return Response.json(
      {
        error: `Refused SIGKILL: only ${healthyNodes.length}/${nodes.length} Cairnflow nodes are healthy (minimum 2 required).`,
        nodes,
      },
      { status: 409 },
    );
  }

  // Pre-flight guard #2: look up exact active range leader for this chatId
  const clusterRes = await fetchCairnResilient("/cluster", { role: "admin", timeoutMs: 4000 });
  if (!clusterRes.response.ok) {
    return Response.json({ error: "Could not read /cluster topology" }, { status: 502 });
  }
  const clusterData = (await clusterRes.response.json()) as { ranges?: ClusterRange[] };
  const ranges = clusterData.ranges ?? [];

  let targetRange = ranges[0] ?? { range: 0, leader: "node-a", term: 1 };
  if (body.chatId && /^[a-zA-Z0-9_-]{3,80}$/.test(body.chatId)) {
    try {
      const invRes = await runCairnSql(
        `SELECT range FROM sys_invocation WHERE service = 'ResearchChat' AND handler = 'send' AND key = $1 ORDER BY created_at DESC LIMIT 1`,
        [body.chatId],
        3000,
      );
      const rows = rowsToObjects(invRes);
      const rNum = rows[0]?.range;
      if (typeof rNum === "number") {
        const matched = ranges.find((r) => r.range === rNum);
        if (matched) targetRange = matched;
      }
    } catch {
      // fall back to range 0 leader
    }
  }

  const targetNodeId = targetRange.leader === "node-b" ? "node-b" : "node-a";
  const containerName = `cairnflow-${targetNodeId}`;
  const autoRestartAfterSec = 9;

  if (cfg.chaosMode !== "docker") {
    return Response.json(
      { error: `Unsupported CHAOS_MODE='${cfg.chaosMode}' in local runtime` },
      { status: 501 },
    );
  }

  // Execute GENUINE SIGKILL against the live range leader container
  try {
    await execFileAsync("docker", ["kill", "-s", "KILL", containerName], { timeout: 5000 });
  } catch (err) {
    return Response.json(
      {
        error: `Failed to send SIGKILL to ${containerName}: ${err instanceof Error ? err.message : String(err)}`,
      },
      { status: 500 },
    );
  }

  const event: KillEvent = {
    killedNode: targetNodeId,
    containerName,
    range: targetRange.range,
    oldTerm: targetRange.term,
    killedAtMs: nowMs,
    autoRestartAfterSec,
    chatId: body.chatId,
  };

  chaos.lastKillAtMs = nowMs;
  chaos.lastKillEvent = event;
  chaos.totalKills += 1;

  // Automatically bring the stateless container back after 9 seconds (0 disk recovery)
  setTimeout(() => {
    execFile("docker", ["start", containerName], { timeout: 10_000 }, (err) => {
      if (err) {
        console.error(`[chaos] Failed to restart ${containerName}:`, err.message);
      } else {
        console.log(`[chaos] Stateless node ${containerName} restarted cleanly.`);
      }
    });
  }, autoRestartAfterSec * 1000);

  return Response.json({
    ok: true,
    ...event,
    totalKills: chaos.totalKills,
  });
}
