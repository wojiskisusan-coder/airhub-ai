import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { ChatList } from "./ChatList";
import { ChatView } from "./ChatView";
import { FriendsPanel } from "./FriendsPanel";
import { CallOverlay } from "./CallOverlay";
import { SettingsDialog } from "./SettingsDialog";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { LogOut, MessageCircle, UserPlus, Lock, Copy, ArrowLeft, Settings } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { CallProvider, useCall } from "@/contexts/CallContext";

export type Profile = {
  id: string;
  display_name: string;
  avatar_url: string | null;
  public_key: string | null;
  theme?: string | null;
  status?: string | null;
};

function Inner() {
  const { user, signOut } = useAuth();
  const [me, setMe] = useState<Profile | null>(null);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [tab, setTab] = useState<"chats" | "friends">("chats");
  const [refreshKey, setRefreshKey] = useState(0);
  const { incoming, active } = useCall();

  useEffect(() => {
    if (!user) return;
    supabase.from("profiles").select("*").eq("id", user.id).single()
      .then(({ data }) => setMe(data as Profile));
  }, [user]);

  const isMobile = useMemo(() => typeof window !== "undefined" && window.innerWidth < 768, []);

  if (!user || !me) return <div className="min-h-screen grid place-items-center text-muted-foreground">Loading profile…</div>;

  const copyId = () => { navigator.clipboard.writeText(user.id); toast.success("Your AirHub ID copied"); };

  return (
    <div className="h-screen flex bg-background overflow-hidden">
      {/* Sidebar */}
      <aside className={`${activeChat && isMobile ? "hidden" : "flex"} md:flex w-full md:w-[360px] border-r border-border flex-col bg-card`}>
        <header className="p-4 border-b border-border flex items-center gap-3">
          <Avatar className="w-10 h-10 ring-2 ring-primary/30">
            <AvatarFallback className="gradient-brand text-primary-foreground font-semibold">
              {me.display_name.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate">{me.display_name}</div>
            <button onClick={copyId} className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1">
              <Copy className="w-3 h-3" /> Copy my ID
            </button>
          </div>
          <SettingsDialog me={me} onUpdated={(u) => setMe((prev) => prev ? { ...prev, ...u } : prev)} trigger={<Button size="icon" variant="ghost" title="Settings"><Settings className="w-4 h-4" /></Button>} />
          <Button size="icon" variant="ghost" onClick={signOut} title="Sign out"><LogOut className="w-4 h-4" /></Button>
        </header>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "chats" | "friends")} className="flex-1 flex flex-col min-h-0">
          <TabsList className="m-3 grid grid-cols-2">
            <TabsTrigger value="chats"><MessageCircle className="w-4 h-4 mr-2" />Chats</TabsTrigger>
            <TabsTrigger value="friends"><UserPlus className="w-4 h-4 mr-2" />Friends</TabsTrigger>
          </TabsList>
          <TabsContent value="chats" className="flex-1 min-h-0 m-0">
            <ChatList me={me} activeChat={activeChat} onSelect={setActiveChat} refreshKey={refreshKey} />
          </TabsContent>
          <TabsContent value="friends" className="flex-1 min-h-0 m-0 overflow-y-auto scrollbar-thin">
            <FriendsPanel me={me} onChatCreated={(id) => { setActiveChat(id); setTab("chats"); setRefreshKey((k) => k + 1); }} />
          </TabsContent>
        </Tabs>

        <footer className="p-3 border-t border-border text-[11px] text-muted-foreground flex items-center gap-1.5 justify-center">
          <Lock className="w-3 h-3" /> End-to-end encrypted
        </footer>
      </aside>

      {/* Chat panel */}
      <main className={`${activeChat || !isMobile ? "flex" : "hidden md:flex"} flex-1 min-w-0`}>
        {activeChat ? (
          <ChatView
            key={activeChat}
            chatId={activeChat}
            me={me}
            onBack={() => setActiveChat(null)}
          />
        ) : (
          <div className="flex-1 grid place-items-center text-center p-8">
            <div>
              <div className="w-20 h-20 rounded-3xl gradient-brand mx-auto grid place-items-center mb-4 shadow-xl shadow-primary/20">
                <MessageCircle className="w-10 h-10 text-primary-foreground" />
              </div>
              <h2 className="text-2xl font-bold">Welcome to AirHub</h2>
              <p className="text-muted-foreground mt-2 max-w-sm">Select a chat or add a friend by their ID to start a private conversation.</p>
            </div>
          </div>
        )}
      </main>

      {(incoming || active) && <CallOverlay />}
    </div>
  );
}

export function AppShell() {
  return (
    <CallProvider>
      <Inner />
    </CallProvider>
  );
}

// re-export ArrowLeft so tree-shaking keeps it (used in ChatView)
export { ArrowLeft };
