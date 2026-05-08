import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Button } from "./ui/button";
import { Settings, Download, Upload, KeyRound, ShieldCheck, Copy } from "lucide-react";
import { exportKeyBackup, importKeyBackup } from "@/lib/crypto";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Profile } from "./AppShell";

export function SettingsDialog({ me, trigger }: { me: Profile; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  const exportKey = async () => {
    try {
      const json = await exportKeyBackup(me.id);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `airhub-key-${me.display_name}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Key backup downloaded — store it safely!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  const importKey = async () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const json = await file.text();
        const pub = await importKeyBackup(me.id, json);
        await supabase.from("profiles").update({ public_key: pub }).eq("id", me.id);
        toast.success("Key restored — your encrypted history is unlocked");
        setTimeout(() => location.reload(), 800);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Import failed");
      }
    };
    input.click();
  };

  const copyId = () => { navigator.clipboard.writeText(me.id); toast.success("AirHub ID copied"); };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button variant="ghost" size="icon"><Settings className="w-4 h-4" /></Button>}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-primary" /> Security & Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <section className="rounded-xl border border-border p-4 bg-secondary/40">
            <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Your AirHub ID</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs bg-background rounded-md p-2 truncate">{me.id}</code>
              <Button size="icon" variant="outline" onClick={copyId}><Copy className="w-4 h-4" /></Button>
            </div>
          </section>

          <section className="rounded-xl border border-border p-4 space-y-3">
            <div className="flex items-start gap-3">
              <KeyRound className="w-5 h-5 text-primary mt-0.5" />
              <div className="flex-1">
                <div className="font-semibold">E2EE Key Backup</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Your private key lives only on this device. Export a backup to use AirHub on another device or recover after clearing browser data. Anyone with this file can read your messages — keep it secret.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button onClick={exportKey} className="flex-1 gradient-brand text-primary-foreground">
                <Download className="w-4 h-4 mr-2" /> Export
              </Button>
              <Button onClick={importKey} variant="outline" className="flex-1">
                <Upload className="w-4 h-4 mr-2" /> Import
              </Button>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
