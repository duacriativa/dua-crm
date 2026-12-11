"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Bot, botsApi } from "@/components/bots/bot-api";
import { BotEditor } from "@/components/bots/bot-editor";
import { draftBot } from "@/components/bots/bot-templates";

/**
 * Editor de um bot: /dashboard/bots/editor?id=… para um bot salvo,
 * ?novo=1 para começar do zero ou ?novo=<modelo> para partir de um modelo pronto (só vira bot ao salvar).
 */
function EditorPage() {
  const params = useSearchParams();
  const id = params.get("id");
  const novo = params.get("novo");
  const [bot, setBot] = useState<Bot | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      if (!id) {
        const draft = await draftBot(novo === "1" ? null : novo);
        setBot(draft);
        return draft;
      }
      const found = (await botsApi.list()).find((b) => b.id === id) ?? null;
      if (!found) setError("Bot não encontrado.");
      setBot(found);
      return found;
    } catch (e: any) {
      setError(e.message);
      return null;
    }
  }, [id, novo]);

  useEffect(() => { load(); }, [load]);

  if (!bot) {
    return (
      <div className="fixed inset-0 z-40 bg-gray-50 flex items-center justify-center text-sm text-gray-500">
        {error || <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      </div>
    );
  }
  return <BotEditor key={bot.id || `novo-${novo}`} bot={bot} onSaved={load} />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <EditorPage />
    </Suspense>
  );
}
