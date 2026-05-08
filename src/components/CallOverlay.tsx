import { useEffect, useRef } from "react";
import { useCall } from "@/contexts/CallContext";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, SwitchCamera } from "lucide-react";

export function CallOverlay() {
  const { incoming, active, acceptCall, rejectCall, endCall, toggleMute, toggleCam, muted, camOff, upgradeToVideo, downgradeToAudio, switchCamera } = useCall();
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (active) {
      if (localRef.current) localRef.current.srcObject = active.localStream;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = active.remoteStream;
      if (remoteAudioRef.current) remoteAudioRef.current.srcObject = active.remoteStream;
    }
  }, [active]);

  if (active) {
    return (
      <div className="fixed inset-0 z-50 animated-gradient flex flex-col">
        <div className="flex-1 relative">
          {active.kind === "video" ? (
            <>
              <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover bg-black/60" />
              <video ref={localRef} autoPlay playsInline muted className="absolute top-4 right-4 w-32 h-44 object-cover rounded-2xl border-2 border-white/40 shadow-2xl" />
            </>
          ) : (
            <div className="absolute inset-0 grid place-items-center text-primary-foreground">
              <div className="text-center">
                <div className="relative inline-block">
                  <Avatar className="w-36 h-36 ring-4 ring-white/40 shadow-2xl">
                    <AvatarFallback className="text-5xl bg-white/20 backdrop-blur text-primary-foreground">
                      {active.peer.display_name.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="absolute inset-0 rounded-full pulse-ring" />
                </div>
                <h2 className="text-3xl font-bold mt-6">{active.peer.display_name}</h2>
                <p className="opacity-80 mt-1">Voice call · End-to-end encrypted</p>
                <audio ref={remoteAudioRef} autoPlay />
              </div>
            </div>
          )}
        </div>
        <div className="p-6 pb-10 flex flex-wrap justify-center gap-3 bg-black/30 backdrop-blur-xl">
          <Button size="icon" variant={muted ? "default" : "secondary"} onClick={toggleMute} className="w-14 h-14 rounded-full" title={muted ? "Unmute" : "Mute"}>
            {muted ? <MicOff /> : <Mic />}
          </Button>
          {active.kind === "video" ? (
            <>
              <Button size="icon" variant={camOff ? "default" : "secondary"} onClick={toggleCam} className="w-14 h-14 rounded-full" title="Camera">
                {camOff ? <VideoOff /> : <Video />}
              </Button>
              <Button size="icon" variant="secondary" onClick={switchCamera} className="w-14 h-14 rounded-full" title="Switch camera">
                <SwitchCamera />
              </Button>
              <Button size="icon" variant="secondary" onClick={downgradeToAudio} className="w-14 h-14 rounded-full" title="Switch to voice">
                <Phone />
              </Button>
            </>
          ) : (
            <Button size="icon" variant="secondary" onClick={upgradeToVideo} className="w-14 h-14 rounded-full" title="Switch to video">
              <Video />
            </Button>
          )}
          <Button size="icon" onClick={endCall} className="w-14 h-14 rounded-full bg-destructive hover:bg-destructive/90" title="End call">
            <PhoneOff />
          </Button>
        </div>
      </div>
    );
  }

  if (incoming) {
    return (
      <div className="fixed inset-0 z-50 animated-gradient grid place-items-center text-primary-foreground">
        <div className="text-center p-8">
          <div className="relative inline-block">
            <Avatar className="w-36 h-36 ring-4 ring-white/40 shadow-2xl">
              <AvatarFallback className="text-5xl bg-white/20 backdrop-blur text-primary-foreground">
                {incoming.from.display_name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="absolute inset-0 rounded-full pulse-ring" />
          </div>
          <h2 className="text-3xl font-bold mt-6">{incoming.from.display_name}</h2>
          <p className="opacity-90 mt-1">Incoming {incoming.kind} call…</p>
          <div className="flex gap-8 mt-10 justify-center">
            <Button size="icon" onClick={rejectCall} className="w-16 h-16 rounded-full bg-destructive hover:bg-destructive/90 shadow-xl">
              <PhoneOff />
            </Button>
            <Button size="icon" onClick={acceptCall} className="w-16 h-16 rounded-full bg-success hover:opacity-90 shadow-xl">
              <Phone />
            </Button>
          </div>
        </div>
      </div>
    );
  }
  return null;
}
