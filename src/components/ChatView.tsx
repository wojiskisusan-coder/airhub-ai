import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Profile } from "./AppShell";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { ArrowLeft, Send, Phone, Video, Lock, ShieldAlert, Paperclip, Mic, Square, Image as ImageIcon, FileIcon, Download, Play, Pause, Check, CheckCheck, Film } from "lucide-react";
import {
  encryptForRecipients, decryptFromSender, encryptBytesForRecipients, decryptBytes,
  type EncryptedPayload,
} from "@/lib/crypto";
import { toast } from "sonner";
import { useCall } from "@/contexts/CallContext";

type AttachmentMeta = {
  kind: "image" | "video" | "audio" | "file";
  name: string;
  mime: string;
  size: number;
  files: Record<string, { path: string; iv: string }>;
};

type Msg = {
  id: string;
  sender_id: string;
  content_type: string;
  payload: EncryptedPayload | AttachmentMeta;
  created_at: string;
  text?: string;
  blobUrl?: string;
  attachment?: AttachmentMeta;
  failed?: boolean;
};

export function ChatView({ chatId, me, onBack }: { chatId: string; me: Profile; onBack: () => void }) {
  const [other, setOther] = useState<Profile | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [readSet, setReadSet] = useState<Set<string>>(new Set()); // message ids the OTHER user has read
  const [text, setText] = useState("");
  const [typingFromOther, setTypingFromOther] = useState(false);
  const [presence, setPresence] = useState(false);
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const broadcastChRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunks = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const { startCall } = useCall();

  useEffect(() => {
    (async () => {
      const { data: mems } = await supabase.from("chat_members").select("user_id").eq("chat_id", chatId);
      const otherId = (mems ?? []).map((m) => m.user_id).find((id) => id !== me.id);
      if (!otherId) return;
      const { data: p } = await supabase.from("profiles").select("*").eq("id", otherId).single();
      setOther(p as Profile);
    })();
  }, [chatId, me.id]);

  const getMyPub = async () => {
    const { data } = await supabase.from("profiles").select("public_key").eq("id", me.id).single();
    return data?.public_key as string;
  };

  const decryptMsg = async (m: Msg, otherKey: string): Promise<Msg> => {
    try {
      const senderKey = m.sender_id === me.id ? (await getMyPub()) : otherKey;
      if (m.content_type === "attachment") {
        return { ...m, attachment: m.payload as AttachmentMeta };
      }
      const text = await decryptFromSender(me.id, senderKey, m.payload as EncryptedPayload);
      return { ...m, text };
    } catch {
      return { ...m, text: "[Unable to decrypt]", failed: true };
    }
  };

  useEffect(() => {
    if (!other?.public_key) return;
    let mounted = true;
    (async () => {
      const { data } = await supabase.from("messages").select("*").eq("chat_id", chatId)
        .order("created_at", { ascending: true }).limit(200);
      const decrypted = await Promise.all((data ?? []).map((m) => decryptMsg(m as unknown as Msg, other.public_key!)));
      if (!mounted) return;
      setMessages(decrypted);
      const myMsgIds = decrypted.filter((m) => m.sender_id === me.id).map((m) => m.id);
      if (myMsgIds.length) {
        const { data: reads } = await supabase.from("message_reads")
          .select("message_id").in("message_id", myMsgIds).eq("user_id", other.id);
        if (mounted) setReadSet(new Set((reads ?? []).map((r) => r.message_id)));
      }
    })();

    const ch = supabase
      .channel(`chat:${chatId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `chat_id=eq.${chatId}` },
        async (payload) => {
          const m = payload.new as unknown as Msg;
          const dec = await decryptMsg(m, other.public_key!);
          setMessages((prev) => prev.find((x) => x.id === m.id) ? prev : [...prev, dec]);
        })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_reads" },
        (payload) => {
          const r = payload.new as { message_id: string; user_id: string };
          if (r.user_id === other.id) {
            setReadSet((prev) => { const n = new Set(prev); n.add(r.message_id); return n; });
          }
        })
      .on("broadcast", { event: "typing" }, (p) => {
        if (p.payload?.userId && p.payload.userId !== me.id) {
          setTypingFromOther(true);
          if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
          typingTimerRef.current = setTimeout(() => setTypingFromOther(false), 2500);
        }
      })
      .on("presence", { event: "sync" }, () => {
        const state = ch.presenceState() as Record<string, Array<{ userId?: string }>>;
        const others = Object.values(state).flat().some((p) => p.userId && p.userId !== me.id);
        setPresence(others);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") await ch.track({ userId: me.id, at: Date.now() });
      });
    broadcastChRef.current = ch;

    return () => { mounted = false; supabase.removeChannel(ch); };
  }, [chatId, other?.public_key, other?.id, me.id]);

  // Mark incoming messages as read
  useEffect(() => {
    const unread = messages.filter((m) => m.sender_id !== me.id);
    if (!unread.length) return;
    const rows = unread.map((m) => ({ message_id: m.id, user_id: me.id }));
    supabase.from("message_reads").upsert(rows, { onConflict: "message_id,user_id", ignoreDuplicates: true }).then(() => {});
  }, [messages, me.id]);


  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, typingFromOther]);

  const handleType = (val: string) => {
    setText(val);
    broadcastChRef.current?.send({
      type: "broadcast", event: "typing", payload: { userId: me.id },
    }).catch(() => {});
  };

  const send = async () => {
    const t = text.trim();
    if (!t || !other?.public_key) return;
    setText("");
    try {
      const payload = await encryptForRecipients(me.id, t, [
        { userId: other.id, publicKey: other.public_key },
        { userId: me.id, publicKey: (await getMyPub()) },
      ]);
      const { error } = await supabase.from("messages").insert({
        chat_id: chatId, sender_id: me.id, payload, content_type: "text",
      });
      if (error) toast.error(error.message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Encryption failed");
    }
  };

  const sendFile = async (file: File, kind: "image" | "video" | "audio" | "file") => {
    if (!other?.public_key) return;
    setUploading(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const recipients = [
        { userId: other.id, publicKey: other.public_key },
        { userId: me.id, publicKey: await getMyPub() },
      ];
      const { ciphertexts, ivs } = await encryptBytesForRecipients(me.id, buf, recipients);
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const files: AttachmentMeta["files"] = {};
      for (const r of recipients) {
        const path = `${chatId}/${stamp}-${r.userId}.bin`;
        const { error } = await supabase.storage.from("chat-attachments")
          .upload(path, ciphertexts[r.userId], { contentType: "application/octet-stream", upsert: false });
        if (error) throw error;
        files[r.userId] = { path, iv: ivs[r.userId] };
      }
      const meta: AttachmentMeta = { kind, name: file.name, mime: file.type || "application/octet-stream", size: file.size, files };
      const { error } = await supabase.from("messages").insert({
        chat_id: chatId, sender_id: me.id, payload: meta, content_type: "attachment",
      });
      if (error) throw error;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally { setUploading(false); }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordedChunks.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) recordedChunks.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunks.current, { type: rec.mimeType || "audio/webm" });
        const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type });
        await sendFile(file, "audio");
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch (e) {
      toast.error("Microphone unavailable");
    }
  };
  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  if (!other) return <div className="flex-1 grid place-items-center text-muted-foreground">Loading…</div>;
  const noKey = !other.public_key;

  const theme = me.theme || "default";

  return (
    <div data-chat-theme={theme} className="flex-1 flex flex-col min-w-0 chat-surface">
      <header className="px-3 py-3 border-b border-border bg-card/70 backdrop-blur flex items-center gap-3">
        <Button size="icon" variant="ghost" className="md:hidden" onClick={onBack}><ArrowLeft className="w-5 h-5" /></Button>
        <Avatar className="w-10 h-10 ring-2 ring-primary/30">
          <AvatarFallback className="gradient-brand text-primary-foreground font-semibold">{other.display_name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{other.display_name}</div>
          <div className="text-xs text-muted-foreground flex items-center gap-1">
            <span className={`w-1.5 h-1.5 rounded-full ${presence ? "bg-success" : "bg-muted-foreground/40"}`} />
            {presence ? "online" : "offline"} · <Lock className="w-3 h-3" /> E2EE
          </div>
        </div>
        <Button size="icon" variant="ghost" disabled={noKey} onClick={() => startCall(chatId, other, "audio")}><Phone className="w-5 h-5" /></Button>
        <Button size="icon" variant="ghost" disabled={noKey} onClick={() => startCall(chatId, other, "video")}><Video className="w-5 h-5" /></Button>
      </header>

      {noKey && (
        <div className="m-3 p-3 rounded-lg bg-destructive/10 text-destructive text-sm flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 mt-0.5" />
          <span>This contact hasn't published an encryption key yet. Ask them to open AirHub once.</span>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-3 py-4 space-y-1.5">
        {messages.map((m, i) => {
          const mine = m.sender_id === me.id;
          const prev = messages[i - 1];
          const grouped = prev && prev.sender_id === m.sender_id;
          const seen = mine && readSet.has(m.id);
          return (
            <div key={m.id} className={`msg-enter flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                style={{
                  background: mine ? "var(--bubble-out)" : "var(--bubble-in)",
                  color: mine ? "var(--bubble-out-foreground)" : "var(--bubble-in-foreground)",
                }}
                className={`max-w-[78%] px-3 py-2 rounded-2xl text-[15px] leading-snug shadow-sm
                ${mine ? "rounded-br-md" : "rounded-bl-md border border-border/60"}
                ${grouped ? "mt-0.5" : "mt-2"}
                ${m.failed ? "italic opacity-70" : ""}`}>
                {m.attachment ? (
                  <AttachmentBubble msg={m} attachment={m.attachment} mine={mine} me={me} senderKey={mine ? undefined : other.public_key!} />
                ) : (m.text ?? "…")}
                <div className={`text-[10px] mt-0.5 opacity-70 flex items-center gap-1 ${mine ? "justify-end" : ""}`}>
                  <span>{new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  {mine && (seen ? <CheckCheck className="w-3.5 h-3.5 read-tick" /> : <Check className="w-3.5 h-3.5 opacity-70" />)}
                </div>
              </div>
            </div>
          );
        })}
        {typingFromOther && (
          <div className="flex items-center gap-1.5 px-3 py-2 w-fit rounded-2xl bg-bubble-in border border-border/60">
            <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
          </div>
        )}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="p-3 border-t border-border bg-card/70 backdrop-blur flex items-center gap-2">
        <input ref={imageInputRef} type="file" accept="image/*" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) sendFile(f, "image"); e.target.value = ""; }} />
        <input ref={videoInputRef} type="file" accept="video/*" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) sendFile(f, "video"); e.target.value = ""; }} />
        <input ref={fileInputRef} type="file" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) sendFile(f, "file"); e.target.value = ""; }} />

        <Button type="button" size="icon" variant="ghost" disabled={noKey || uploading} onClick={() => imageInputRef.current?.click()} title="Send image">
          <ImageIcon className="w-5 h-5" />
        </Button>
        <Button type="button" size="icon" variant="ghost" disabled={noKey || uploading} onClick={() => videoInputRef.current?.click()} title="Send video">
          <Film className="w-5 h-5" />
        </Button>
        <Button type="button" size="icon" variant="ghost" disabled={noKey || uploading} onClick={() => fileInputRef.current?.click()} title="Send file">
          <Paperclip className="w-5 h-5" />
        </Button>

        {recording ? (
          <div className="flex-1 flex items-center gap-3 px-4 rounded-full bg-destructive/10 border border-destructive/30">
            <span className="recording-dot" />
            <span className="text-sm font-medium">Recording…</span>
            <Button type="button" size="icon" variant="ghost" onClick={stopRecording} className="ml-auto">
              <Square className="w-4 h-4 text-destructive" />
            </Button>
          </div>
        ) : (
          <Input
            value={text}
            onChange={(e) => handleType(e.target.value)}
            placeholder={noKey ? "Waiting for contact's key…" : "Type a message"}
            disabled={noKey}
            className="rounded-full bg-card/80"
          />
        )}

        {text.trim() ? (
          <Button type="submit" size="icon" className="rounded-full gradient-brand text-primary-foreground" disabled={noKey}>
            <Send className="w-4 h-4" />
          </Button>
        ) : !recording ? (
          <Button type="button" size="icon" variant="ghost" disabled={noKey} onClick={startRecording} title="Record voice note">
            <Mic className="w-5 h-5" />
          </Button>
        ) : null}
      </form>
    </div>
  );
}

function AttachmentBubble({
  msg, attachment, mine, me, senderKey,
}: {
  msg: Msg; attachment: AttachmentMeta; mine: boolean; me: Profile; senderKey?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  const load = async () => {
    if (url) return url;
    setLoading(true);
    try {
      const myFile = attachment.files[me.id];
      if (!myFile) throw new Error("No file for this user");
      const { data, error } = await supabase.storage.from("chat-attachments").download(myFile.path);
      if (error) throw error;
      const sender = mine ? (await (async () => {
        const { data } = await supabase.from("profiles").select("public_key").eq("id", me.id).single();
        return data?.public_key as string;
      })()) : senderKey!;
      const cipher = new Uint8Array(await data.arrayBuffer());
      const plain = await decryptBytes(me.id, sender, cipher, myFile.iv);
      const blob = new Blob([new Uint8Array(plain)], { type: attachment.mime });
      const u = URL.createObjectURL(blob);
      setUrl(u);
      return u;
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
      return null;
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (attachment.kind === "image" || attachment.kind === "audio" || attachment.kind === "video") { void load(); }
  }, [msg.id]);

  const downloadFile = async () => {
    const u = url ?? (await load());
    if (!u) return;
    const a = document.createElement("a"); a.href = u; a.download = attachment.name; a.click();
  };

  if (err) return <div className="text-xs italic opacity-70">⚠ {err}</div>;

  if (attachment.kind === "image") {
    return url ? (
      <div className="relative group">
        <img src={url} alt={attachment.name} className="rounded-lg max-w-full max-h-72 object-cover" />
        <Button size="icon" variant="secondary" className="absolute top-1 right-1 w-7 h-7 opacity-80" onClick={downloadFile} title="Download">
          <Download className="w-3.5 h-3.5" />
        </Button>
      </div>
    ) : <div className="text-xs opacity-70">Decrypting image…</div>;
  }

  if (attachment.kind === "video") {
    return url ? (
      <div className="relative group">
        <video src={url} controls className="rounded-lg max-w-full max-h-72" />
        <Button size="icon" variant="secondary" className="absolute top-1 right-1 w-7 h-7 opacity-80" onClick={downloadFile} title="Download">
          <Download className="w-3.5 h-3.5" />
        </Button>
      </div>
    ) : <div className="text-xs opacity-70">Decrypting video…</div>;
  }

  if (attachment.kind === "audio") {
    return (
      <div className="flex items-center gap-2 min-w-[180px]">
        <Button size="icon" variant={mine ? "secondary" : "outline"} className="w-8 h-8 rounded-full" onClick={() => {
          if (!audioRef.current) return;
          if (playing) { audioRef.current.pause(); } else { audioRef.current.play(); }
        }}>
          {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </Button>
        <div className="text-xs flex-1 opacity-80">Voice note</div>
        {url && (
          <audio ref={audioRef} src={url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 min-w-[200px]">
      <FileIcon className="w-6 h-6 opacity-80" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium truncate">{attachment.name}</div>
        <div className="text-[10px] opacity-70">{(attachment.size / 1024).toFixed(1)} KB</div>
      </div>
      <Button size="icon" variant={mine ? "secondary" : "outline"} className="w-8 h-8" disabled={loading} onClick={async () => {
        const u = url ?? (await load());
        if (!u) return;
        const a = document.createElement("a"); a.href = u; a.download = attachment.name; a.click();
      }}>
        <Download className="w-4 h-4" />
      </Button>
    </div>
  );
}
