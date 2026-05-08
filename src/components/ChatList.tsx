import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "./AppShell";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Lock } from "lucide-react";

type ChatRow = {
  id: string;
  other: Profile;
  last?: { created_at: string };
};

export function ChatList({
  me, activeChat, onSelect, refreshKey,
}: {
  me: Profile;
  activeChat: string | null;
  onSelect: (id: string) => void;
  refreshKey: number;
}) {
  const [chats, setChats] = useState<ChatRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data: mems } = await supabase
      .from("chat_members")
      .select("chat_id")
      .eq("user_id", me.id);
    const ids = (mems ?? []).map((m) => m.chat_id);
    if (ids.length === 0) { setChats([]); setLoading(false); return; }

    const { data: allMembers } = await supabase
      .from("chat_members")
      .select("chat_id, user_id")
      .in("chat_id", ids);

    const otherIds = Array.from(new Set((allMembers ?? []).filter((m) => m.user_id !== me.id).map((m) => m.user_id)));
    const { data: profs } = await supabase
      .from("profiles").select("*").in("id", otherIds.length ? otherIds : ["00000000-0000-0000-0000-000000000000"]);
    const profMap = new Map((profs ?? []).map((p) => [p.id, p as Profile]));

    const rows: ChatRow[] = ids.map((cid) => {
      const otherId = (allMembers ?? []).find((m) => m.chat_id === cid && m.user_id !== me.id)?.user_id;
      const other = otherId ? profMap.get(otherId) : undefined;
      return {
        id: cid,
        other: other ?? { id: "?", display_name: "Unknown", avatar_url: null, public_key: null },
      };
    });
    setChats(rows);
    setLoading(false);
  };

  useEffect(() => { load(); }, [me.id, refreshKey]);

  // Realtime: any new message refreshes order
  useEffect(() => {
    const ch = supabase
      .channel("chat-list")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => load())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_members", filter: `user_id=eq.${me.id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [me.id]);

  if (loading) return <div className="p-4 text-sm text-muted-foreground">Loading chats…</div>;
  if (chats.length === 0) return (
    <div className="p-6 text-center text-sm text-muted-foreground">
      No chats yet. Add a friend by their ID to start chatting.
    </div>
  );

  return (
    <div className="overflow-y-auto scrollbar-thin h-full">
      {chats.map((c) => (
        <button
          key={c.id}
          onClick={() => onSelect(c.id)}
          className={`w-full text-left p-3 flex items-center gap-3 hover:bg-accent/40 transition-colors ${activeChat === c.id ? "bg-accent/60" : ""}`}
        >
          <Avatar className="w-12 h-12">
            <AvatarFallback className="bg-secondary text-secondary-foreground font-semibold">
              {c.other.display_name.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="font-medium truncate">{c.other.display_name}</div>
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <Lock className="w-3 h-3" /> Encrypted chat
            </div>
          </div>
        </button>
      ))}
    </div>
  );
}
