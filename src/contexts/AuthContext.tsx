import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { ensureKeyPair } from "@/lib/crypto";

type Ctx = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthCtx = createContext<Ctx>({ user: null, session: null, loading: true, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s?.user) {
        setTimeout(async () => {
          try {
            // Ensure profile row exists (handles race / OAuth)
            const { data: prof } = await supabase.from("profiles").select("id").eq("id", s.user.id).maybeSingle();
            if (!prof) {
              const name = (s.user.user_metadata as Record<string, unknown>)?.display_name as string
                ?? (s.user.user_metadata as Record<string, unknown>)?.full_name as string
                ?? s.user.email?.split("@")[0] ?? "AirHub user";
              await supabase.from("profiles").insert({ id: s.user.id, display_name: name });
            }
            const pub = await ensureKeyPair(s.user.id);
            await supabase.from("profiles").update({ public_key: pub }).eq("id", s.user.id);
          } catch (e) {
            console.error("key publish failed", e);
          }
        }, 0);
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <AuthCtx.Provider
      value={{
        user: session?.user ?? null,
        session,
        loading,
        signOut: async () => { await supabase.auth.signOut(); },
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
