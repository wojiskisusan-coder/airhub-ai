import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Button } from "./ui/button";
import { Settings, Download, Upload, KeyRound, ShieldCheck, Copy, Palette, Check } from "lucide-react";
import { exportKeyBackup, importKeyBackup } from "@/lib/crypto";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { Profile } from "./AppShell";

const THEMES: { id: string; label: string; preview: string }[] = [
  { id: "default", label: "Default", preview: "linear-gradient(135deg,#f6fffb,#e6f5ee)" },
  { id: "emerald", label: "Emerald", preview: "linear-gradient(135deg,#d8f5e6,#bfe9d9)" },
  { id: "ocean", label: "Ocean", preview: "linear-gradient(135deg,#d6e7fb,#b9d2f5)" },
  { id: "sunset", label: "Sunset", preview: "linear-gradient(135deg,#fde4cc,#f6c6b4)" },
  { id: "midnight", label: "Midnight", preview: "linear-gradient(135deg,#1f1f3a,#3a2960)" },
  { id: "rose", label: "Rose", preview: "linear-gradient(135deg,#fde0e6,#f6c6d3)" },
];

export function SettingsDialog({ me, trigger, onUpdated }: { me: Profile; trigger?: React.ReactNode; onUpdated?: (p: Partial<Profile>) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(me.display_name);
  const [theme, setTheme] = useState(me.theme || "default");
  const [saving, setSaving] = useState(false);

  const exportKey = async () => {
    try {
      const json = await exportKeyBackup(me.id);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `airhub-key-${me.display_name}.json`; a.click();
      URL.revokeObjectURL(url);
      toast.success("Key backup downloaded — store it safely!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  const importKey = async () => {
    const input = document.createElement("input");
    input.type = "file"; input.accept = "application/json,.json";
    input.onchange = async () => {
      const file = input.files?.[0]; if (!file) return;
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

  const saveProfile = async () => {
    setSaving(true);
    try {
      const update = { display_name: name.trim() || me.display_name, theme };
      const { error } = await supabase.from("profiles").update(update).eq("id", me.id);
      if (error) throw error;
      toast.success("Profile updated");
      onUpdated?.(update);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? <Button variant="ghost" size="icon"><Settings className="w-4 h-4" /></Button>}
      </DialogTrigger>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-primary" /> Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <section className="rounded-xl border border-border p-4 space-y-3">
            <div className="text-xs uppercase tracking-wider text-muted-foreground">Profile</div>
            <input
              className="w-full bg-background rounded-md border border-border p-2 text-sm"
              value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name"
            />
            <Button className="w-full gradient-brand text-primary-foreground" disabled={saving} onClick={saveProfile}>
              Save changes
            </Button>
          </section>

          <section className="rounded-xl border border-border p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold"><Palette className="w-4 h-4 text-primary" /> Chat theme</div>
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((t) => (
                <button
                  key={t.id} type="button" onClick={() => setTheme(t.id)}
                  className={`relative h-16 rounded-lg border-2 transition ${theme === t.id ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/50"}`}
                  style={{ background: t.preview }}
                  title={t.label}
                >
                  {theme === t.id && (
                    <span className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                  <span className="absolute bottom-1 left-2 text-[10px] font-medium text-foreground/80 bg-background/70 px-1.5 rounded">{t.label}</span>
                </button>
              ))}
            </div>
          </section>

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
