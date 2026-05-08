import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "./AppShell";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Check, X, UserPlus, Send, Ban, MessageCircle, Clock, ShieldOff } from "lucide-react";
import { toast } from "sonner";

type Req = {
  id: string;
  from_user: string;
  to_user: string;
  status: "pending" | "accepted" | "rejected" | "blocked";
  profile?: Profile;
};

export function FriendsPanel({
  me,
  onChatCreated,
}: {
  me: Profile;
  onChatCreated: (chatId: string) => void;
}) {
  const [targetId, setTargetId] = useState("");
  const [requests, setRequests] = useState<Req[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase
      .from("friend_requests")
      .select("*")
      .or(`from_user.eq.${me.id},to_user.eq.${me.id}`)
      .order("created_at", { ascending: false });
    const all = (data ?? []) as Req[];
    const otherIds = Array.from(
      new Set(all.map((r) => (r.from_user === me.id ? r.to_user : r.from_user))),
    );
    if (otherIds.length === 0) {
      setRequests([]);
      return;
    }
    const { data: profs } = await supabase.from("profiles").select("*").in("id", otherIds);
    const map = new Map((profs ?? []).map((p) => [p.id, p as Profile]));
    setRequests(
      all.map((r) => ({ ...r, profile: map.get(r.from_user === me.id ? r.to_user : r.from_user) })),
    );
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel("friends")
      .on("postgres_changes", { event: "*", schema: "public", table: "friend_requests" }, () =>
        load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me.id]);

  const send = async () => {
    const id = targetId.trim();
    if (!id) return;
    if (id === me.id) {
      toast.error("That's your own ID");
      return;
    }
    setBusy(true);
    try {
      const { data: prof } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (!prof) {
        toast.error("No user with that ID");
        return;
      }
      const { error } = await supabase
        .from("friend_requests")
        .insert({ from_user: me.id, to_user: id });
      if (error) {
        if (error.code === "23505") toast.error("Request already exists");
        else toast.error(error.message);
        return;
      }
      setTargetId("");
      toast.success("Friend request sent ✨");
    } finally {
      setBusy(false);
    }
  };

  const respond = async (req: Req, status: "accepted" | "rejected" | "blocked") => {
    const { error } = await supabase.from("friend_requests").update({ status }).eq("id", req.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    if (status === "accepted") {
      toast.success(`You're now connected with ${req.profile?.display_name ?? "them"}`);
      await ensureChat(me.id, req.from_user, onChatCreated);
    } else if (status === "blocked") {
      toast.success("User blocked");
    } else {
      toast.success("Request declined");
    }
  };

  const incoming = requests.filter((r) => r.to_user === me.id && r.status === "pending");
  const blocked = requests.filter((r) => r.status === "blocked");
  const accepted = requests.filter((r) => r.status === "accepted");
  const pendingOut = requests.filter((r) => r.from_user === me.id && r.status === "pending");

  return (
    <div className="p-4 space-y-6">
      <section className="rounded-2xl p-4 animated-gradient text-primary-foreground glow-ring">
        <div className="text-xs uppercase tracking-wider opacity-90 mb-2 font-semibold">
          Add by AirHub ID
        </div>
        <div className="flex gap-2">
          <Input
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            placeholder="Paste user UID…"
            className="bg-background/95 text-foreground border-0"
          />
          <Button onClick={send} disabled={busy} variant="secondary" size="icon">
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </section>

      {incoming.length > 0 && (
        <Section title="Incoming requests" count={incoming.length}>
          {incoming.map((r) => (
            <Row key={r.id} profile={r.profile}>
              <Button
                size="sm"
                onClick={() => respond(r, "accepted")}
                className="gradient-brand text-primary-foreground"
              >
                <Check className="w-4 h-4 mr-1" /> Accept
              </Button>
              <Button size="sm" variant="outline" onClick={() => respond(r, "rejected")}>
                <X className="w-4 h-4" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => respond(r, "blocked")}
                title="Block"
              >
                <Ban className="w-4 h-4 text-destructive" />
              </Button>
            </Row>
          ))}
        </Section>
      )}

      {pendingOut.length > 0 && (
        <Section title="Sent — waiting" count={pendingOut.length}>
          {pendingOut.map((r) => (
            <Row key={r.id} profile={r.profile}>
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock className="w-3 h-3" /> Pending
              </span>
            </Row>
          ))}
        </Section>
      )}

      <Section title="My contacts" count={accepted.length}>
        {accepted.length === 0 ? (
          <div className="text-sm text-muted-foreground flex items-center gap-2 px-2">
            <UserPlus className="w-4 h-4" /> No contacts yet — share your ID to get connected.
          </div>
        ) : (
          accepted.map((r) => {
            const otherId = r.from_user === me.id ? r.to_user : r.from_user;
            return (
              <Row key={r.id} profile={r.profile}>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => ensureChat(me.id, otherId, onChatCreated)}
                >
                  <MessageCircle className="w-4 h-4 mr-1" /> Chat
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => respond(r, "blocked")}
                  title="Block"
                >
                  <Ban className="w-4 h-4 text-destructive" />
                </Button>
              </Row>
            );
          })
        )}
      </Section>

      {blocked.length > 0 && (
        <Section title="Blocked" count={blocked.length}>
          {blocked.map((r) => (
            <Row key={r.id} profile={r.profile}>
              <Button size="sm" variant="outline" onClick={() => respond(r, "rejected")}>
                <ShieldOff className="w-4 h-4 mr-1" /> Unblock
              </Button>
            </Row>
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-2">
        {title}{" "}
        {count !== undefined && (
          <span className="bg-secondary px-1.5 py-0.5 rounded text-[10px]">{count}</span>
        )}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function Row({ profile, children }: { profile?: Profile; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-secondary/50 hover:bg-secondary transition-colors">
      <Avatar className="w-10 h-10 ring-2 ring-primary/20">
        <AvatarFallback className="gradient-brand text-primary-foreground font-semibold">
          {profile?.display_name?.charAt(0).toUpperCase() ?? "?"}
        </AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0 text-sm font-medium truncate">
        {profile?.display_name ?? "Unknown"}
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  );
}

async function ensureChat(meId: string, otherId: string, cb: (id: string) => void) {
  const { data: mine } = await supabase.from("chat_members").select("chat_id").eq("user_id", meId);
  const myIds = (mine ?? []).map((r) => r.chat_id);
  if (myIds.length) {
    const { data: shared } = await supabase
      .from("chat_members")
      .select("chat_id")
      .eq("user_id", otherId)
      .in("chat_id", myIds);
    if (shared && shared.length) {
      cb(shared[0].chat_id);
      return;
    }
  }
  const chatId = crypto.randomUUID();
  const { error } = await supabase.from("chats").insert({ id: chatId, is_group: false });
  if (error) {
    toast.error("Failed to create chat: " + error.message);
    return;
  }
  const { error: memErr } = await supabase.from("chat_members").insert([
    { chat_id: chatId, user_id: meId },
    { chat_id: chatId, user_id: otherId },
  ]);
  if (memErr) {
    toast.error("Failed to add members: " + memErr.message);
    return;
  }
  cb(chatId);
}
