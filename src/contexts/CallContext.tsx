import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./AuthContext";
import type { Profile } from "@/components/AppShell";
import { toast } from "sonner";

type CallKind = "audio" | "video";
type IncomingCall = { chatId: string; from: Profile; kind: CallKind; offer: RTCSessionDescriptionInit };

type Active = {
  chatId: string;
  peer: Profile;
  kind: CallKind;
  pc: RTCPeerConnection;
  localStream: MediaStream;
  remoteStream: MediaStream;
  isCaller: boolean;
};

type Ctx = {
  incoming: IncomingCall | null;
  active: Active | null;
  startCall: (chatId: string, peer: Profile, kind: CallKind) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCam: () => void;
  upgradeToVideo: () => Promise<void>;
  downgradeToAudio: () => Promise<void>;
  switchCamera: () => Promise<void>;
  muted: boolean;
  camOff: boolean;
};

const CallCtx = createContext<Ctx | null>(null);
export const useCall = () => {
  const c = useContext(CallCtx);
  if (!c) throw new Error("CallProvider missing");
  return c;
};

const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [incoming, setIncoming] = useState<IncomingCall | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const activeRef = useRef<Active | null>(null);
  activeRef.current = active;
  const facingRef = useRef<"user" | "environment">("user");

  useEffect(() => {
    if (!user) return;
    const ch = supabase
      .channel(`signal:${user.id}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "signaling", filter: `to_user=eq.${user.id}`,
      }, async (payload) => {
        const row = payload.new as { id: string; chat_id: string; from_user: string; kind: string; payload: any };
        try {
          if (row.kind === "offer") {
            // If we already have an active call with this peer → treat as renegotiation
            if (activeRef.current && activeRef.current.peer.id === row.from_user) {
              await activeRef.current.pc.setRemoteDescription(row.payload.sdp);
              const ans = await activeRef.current.pc.createAnswer();
              await activeRef.current.pc.setLocalDescription(ans);
              await sendSignal(row.chat_id, row.from_user, "answer", ans);
              if (row.payload.kind && row.payload.kind !== activeRef.current.kind) {
                setActive((a) => a ? { ...a, kind: row.payload.kind } : a);
              }
            } else {
              const { data: prof } = await supabase.from("profiles").select("*").eq("id", row.from_user).single();
              setIncoming({
                chatId: row.chat_id,
                from: prof as Profile,
                kind: row.payload.kind as CallKind,
                offer: row.payload.sdp,
              });
            }
          } else if (row.kind === "answer" && activeRef.current) {
            await activeRef.current.pc.setRemoteDescription(row.payload);
          } else if (row.kind === "ice" && activeRef.current) {
            try { await activeRef.current.pc.addIceCandidate(row.payload); } catch {}
          } else if (row.kind === "hangup") {
            cleanup();
            setIncoming(null);
            toast.info("Call ended");
          }
          await supabase.from("signaling").delete().eq("id", row.id);
        } catch (e) {
          console.error(e);
        }
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [user?.id]);

  const sendSignal = async (chatId: string, toUser: string, kind: string, payload: any) => {
    if (!user) return;
    await supabase.from("signaling").insert({
      chat_id: chatId, from_user: user.id, to_user: toUser, kind, payload,
    });
  };

  const buildPC = (chatId: string, peerId: string, remoteStream: MediaStream) => {
    const pc = new RTCPeerConnection(ICE);
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal(chatId, peerId, "ice", e.candidate.toJSON()); };
    pc.ontrack = (e) => { e.streams[0].getTracks().forEach((t) => {
      if (!remoteStream.getTracks().find((x) => x.id === t.id)) remoteStream.addTrack(t);
    }); };
    pc.onnegotiationneeded = async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const a = activeRef.current;
        await sendSignal(chatId, peerId, "offer", { kind: a?.kind ?? "audio", sdp: offer });
      } catch (e) { console.error(e); }
    };
    return pc;
  };

  const startCall = async (chatId: string, peer: Profile, kind: CallKind) => {
    if (!user) return;
    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: true, video: kind === "video" ? { facingMode: facingRef.current } : false,
      });
      const remoteStream = new MediaStream();
      const pc = buildPC(chatId, peer.id, remoteStream);
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal(chatId, peer.id, "offer", { kind, sdp: offer });
      setActive({ chatId, peer, kind, pc, localStream, remoteStream, isCaller: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not start call");
    }
  };

  const acceptCall = async () => {
    if (!incoming || !user) return;
    try {
      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: true, video: incoming.kind === "video" ? { facingMode: facingRef.current } : false,
      });
      const remoteStream = new MediaStream();
      const pc = buildPC(incoming.chatId, incoming.from.id, remoteStream);
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      await pc.setRemoteDescription(incoming.offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendSignal(incoming.chatId, incoming.from.id, "answer", answer);
      setActive({
        chatId: incoming.chatId, peer: incoming.from, kind: incoming.kind,
        pc, localStream, remoteStream, isCaller: false,
      });
      setIncoming(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not accept call");
    }
  };

  const rejectCall = async () => {
    if (!incoming) return;
    await sendSignal(incoming.chatId, incoming.from.id, "hangup", {});
    setIncoming(null);
  };

  const cleanup = () => {
    const a = activeRef.current;
    if (a) {
      a.localStream.getTracks().forEach((t) => t.stop());
      a.pc.close();
    }
    setActive(null);
    setMuted(false);
    setCamOff(false);
  };

  const endCall = async () => {
    const a = activeRef.current;
    if (a) await sendSignal(a.chatId, a.peer.id, "hangup", {});
    cleanup();
  };

  const toggleMute = () => {
    const a = activeRef.current; if (!a) return;
    const next = !muted;
    a.localStream.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };
  const toggleCam = () => {
    const a = activeRef.current; if (!a) return;
    const next = !camOff;
    a.localStream.getVideoTracks().forEach((t) => (t.enabled = !next));
    setCamOff(next);
  };

  const upgradeToVideo = async () => {
    const a = activeRef.current; if (!a) return;
    if (a.kind === "video") return;
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facingRef.current } });
      const track = cam.getVideoTracks()[0];
      a.localStream.addTrack(track);
      a.pc.addTrack(track, a.localStream);
      setActive({ ...a, kind: "video" });
      toast.success("Video enabled");
    } catch (e) {
      toast.error("Camera unavailable");
    }
  };

  const downgradeToAudio = async () => {
    const a = activeRef.current; if (!a) return;
    if (a.kind === "audio") return;
    a.localStream.getVideoTracks().forEach((t) => { t.stop(); a.localStream.removeTrack(t); });
    const senders = a.pc.getSenders().filter((s) => s.track?.kind === "video");
    for (const s of senders) await s.replaceTrack(null);
    setActive({ ...a, kind: "audio" });
    toast.success("Switched to voice");
  };

  const switchCamera = async () => {
    const a = activeRef.current; if (!a || a.kind !== "video") return;
    facingRef.current = facingRef.current === "user" ? "environment" : "user";
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facingRef.current } });
      const newTrack = cam.getVideoTracks()[0];
      const sender = a.pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(newTrack);
      a.localStream.getVideoTracks().forEach((t) => { t.stop(); a.localStream.removeTrack(t); });
      a.localStream.addTrack(newTrack);
      setActive({ ...a });
    } catch {
      toast.error("Cannot switch camera");
    }
  };

  return (
    <CallCtx.Provider value={{ incoming, active, startCall, acceptCall, rejectCall, endCall, toggleMute, toggleCam, upgradeToVideo, downgradeToAudio, switchCamera, muted, camOff }}>
      {children}
    </CallCtx.Provider>
  );
}
