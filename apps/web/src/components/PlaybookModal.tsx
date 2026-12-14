"use client";

import { useState } from "react";
import { BookMarked, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export interface ResearchPlaybookView {
  id: string;
  name: string;
  category: string;
  description: string;
  promptTemplate: string;
  instructions: string;
  matrixColumns: string[];
  deliverables: Array<"brief" | "matrix" | "slides">;
  builtIn: boolean;
}

export function PlaybookModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (playbook: ResearchPlaybookView) => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Custom");
  const [description, setDescription] = useState("");
  const [promptTemplate, setPromptTemplate] = useState("");
  const [instructions, setInstructions] = useState("");
  const [columnsText, setColumnsText] = useState("Architecture, Latency, Pricing, Risks");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !promptTemplate.trim()) {
      setError("Please fill in both Playbook Name and Prompt Template.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/playbooks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          category: category.trim() || "Custom",
          description: description.trim() || "Reusable research playbook.",
          promptTemplate: promptTemplate.trim(),
          instructions: instructions.trim() || "Be factual, structured, and cite primary docs.",
          matrixColumns: columnsText
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean)
            .slice(0, 6),
          deliverables: ["brief", "matrix", "slides"],
        }),
      });
      if (!res.ok) throw new Error(`Save failed (HTTP ${res.status})`);
      const json = (await res.json()) as { playbook?: ResearchPlaybookView };
      if (json.playbook) onSaved(json.playbook);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save playbook");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(560px,95vw)]">
        <DialogHeader>
          <DialogTitle>
            <BookMarked className="h-4 w-4 text-primary" />
            New Research Playbook
          </DialogTitle>
          <DialogDescription>
            Save a reusable research template and analyst checklist to S3 (0 DBs).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5 p-5">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1.5">
              <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Playbook Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Security & Compliance Audit"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Category
              </label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Security"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Short Description
            </label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What makes this research workflow reusable?"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Prompt Template
            </label>
            <Textarea
              rows={2}
              value={promptTemplate}
              onChange={(e) => setPromptTemplate(e.target.value)}
              placeholder="Audit [Vendor A] vs [Vendor B] on SOC2, encryption at rest, multi-tenant isolation, and incident history."
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Analyst Instructions
            </label>
            <Textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Prioritize primary trust centers, CVE history, and concrete compliance gaps."
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Preferred Matrix Columns (comma-separated)
            </label>
            <Input
              value={columnsText}
              onChange={(e) => setColumnsText(e.target.value)}
              className="mono text-xs"
            />
          </div>

          {error && <p className="text-xs text-red-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 spin-slow" /> : <Save className="h-3.5 w-3.5" />}
              Save Playbook
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
