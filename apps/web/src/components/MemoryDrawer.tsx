"use client";

import { useCallback, useEffect, useState } from "react";
import { Brain, Check, Loader2, Pin, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";

export interface WorkspaceMemoryView {
  profile: string;
  stylePreferences: string;
  trustedDomains: string[];
  avoidDomains: string[];
  pinnedFacts: Array<{
    id: string;
    text: string;
    sourceTitle?: string;
    pinnedAtIso: string;
  }>;
  updatedAtIso: string;
}

export function MemoryDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const [profile, setProfile] = useState("");
  const [stylePreferences, setStylePreferences] = useState("");
  const [trustedText, setTrustedText] = useState("");
  const [avoidText, setAvoidText] = useState("");
  const [pinnedFacts, setPinnedFacts] = useState<WorkspaceMemoryView["pinnedFacts"]>([]);
  const [newFact, setNewFact] = useState("");

  const loadMemory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/memory", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { memory?: WorkspaceMemoryView | null };
      if (json.memory) {
        setProfile(json.memory.profile ?? "");
        setStylePreferences(json.memory.stylePreferences ?? "");
        setTrustedText((json.memory.trustedDomains ?? []).join(", "));
        setAvoidText((json.memory.avoidDomains ?? []).join(", "));
        setPinnedFacts(json.memory.pinnedFacts ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadMemory();
  }, [open, loadMemory]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/memory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "update",
          profile,
          stylePreferences,
          trustedDomains: trustedText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          avoidDomains: avoidText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      if (res.ok) {
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 1800);
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePinFact = async () => {
    const clean = newFact.trim();
    if (!clean) return;
    setNewFact("");
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "pin", text: clean, sourceTitle: "Manual Note" }),
    });
    if (res.ok) {
      const json = (await res.json()) as { memory?: WorkspaceMemoryView };
      if (json.memory) setPinnedFacts(json.memory.pinnedFacts);
    }
  };

  const handleUnpin = async (id: string) => {
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "unpin", id }),
    });
    if (res.ok) {
      const json = (await res.json()) as { memory?: WorkspaceMemoryView };
      if (json.memory) setPinnedFacts(json.memory.pinnedFacts);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>
            <Brain className="h-4 w-4 text-purple-300" />
            Workspace Memory
          </SheetTitle>
          <SheetDescription className="mono text-[11px]">
            Persistent memory injected into every mission · stored in S3 (0 DBs)
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 spin-slow" />
              Loading memory blocks from S3…
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  User Profile &amp; Role
                </label>
                <Textarea
                  rows={2}
                  value={profile}
                  onChange={(e) => setProfile(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Research Style &amp; Output Preferences
                </label>
                <Textarea
                  rows={2}
                  value={stylePreferences}
                  onChange={(e) => setStylePreferences(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Trusted Domains
                  </label>
                  <Input
                    value={trustedText}
                    onChange={(e) => setTrustedText(e.target.value)}
                    className="mono text-xs"
                    placeholder="slatedb.io, github.com"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Avoid Domains
                  </label>
                  <Input
                    value={avoidText}
                    onChange={(e) => setAvoidText(e.target.value)}
                    className="mono text-xs"
                    placeholder="seo-spam.example"
                  />
                </div>
              </div>

              <div>
                <Button onClick={() => void handleSave()} disabled={saving}>
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 spin-slow" />
                  ) : savedNotice ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {savedNotice ? "Saved to S3" : "Save Memory Profile"}
                </Button>
              </div>

              <Separator />

              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <Pin className="h-3 w-3 text-purple-300" />
                  Pinned Takeaways ({pinnedFacts.length})
                </div>

                <div className="flex gap-2">
                  <Input
                    value={newFact}
                    onChange={(e) => setNewFact(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handlePinFact();
                      }
                    }}
                    placeholder="Pin a durable fact or team constraint…"
                  />
                  <Button variant="outline" onClick={() => void handlePinFact()}>
                    <Plus className="h-3.5 w-3.5" /> Pin
                  </Button>
                </div>

                <div className="flex flex-col gap-2">
                  {pinnedFacts.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-white/[0.08] bg-card p-3"
                    >
                      <div className="text-[12.5px] leading-relaxed text-foreground/90">
                        <div>{f.text}</div>
                        {f.sourceTitle && (
                          <div className="mono mt-1 text-[10.5px] text-muted-foreground">
                            from: {f.sourceTitle}
                          </div>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void handleUnpin(f.id)}
                        aria-label="Remove pinned fact"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  {pinnedFacts.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      No pinned takeaways yet. Pin conclusions from any Brief or add one above.
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
