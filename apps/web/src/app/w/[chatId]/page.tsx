import { ResearchStudio } from "@/components/ResearchStudio";

export default async function WorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ chatId: string }>;
  searchParams: Promise<{ prompt?: string; model?: string; playbook?: string }>;
}) {
  const { chatId } = await params;
  const sp = await searchParams;
  const initialPrompt = typeof sp.prompt === "string" && sp.prompt.trim() ? sp.prompt : null;
  const initialModel = typeof sp.model === "string" && sp.model.trim() ? sp.model.trim() : "";
  const initialPlaybook = typeof sp.playbook === "string" && sp.playbook.trim() ? sp.playbook.trim() : null;

  return (
    <ResearchStudio
      chatId={chatId}
      initialPrompt={initialPrompt}
      initialModel={initialModel}
      initialPlaybook={initialPlaybook}
    />
  );
}
