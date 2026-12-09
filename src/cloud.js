/* ============================================================
   Supabase cloud sync
   Each browser signs in anonymously and keeps its whole workspace
   in one row of public.flowlane_state (RLS: a user sees only their row).
   ============================================================ */
import { createClient } from '@supabase/supabase-js';

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const TABLE = 'flowlane_state';

export const supabase = URL && KEY ? createClient(URL, KEY) : null;

let userId = null;
let inflight = null;   // the upsert currently running
let pending = null;    // latest state waiting behind it

async function ensureUser(){
  if (userId) return userId;
  const { data: { session } } = await supabase.auth.getSession();
  if (session) return (userId = session.user.id);
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return (userId = data.user.id);
}

async function flush(){
  while (pending){
    const data = pending; pending = null;
    const { error } = await supabase.from(TABLE).upsert({ user_id: userId, data });
    if (error){ Cloud.status = 'error'; console.warn('Flowlane: cloud save failed', error.message); }
    else Cloud.status = 'synced';
  }
  inflight = null;
}

export const Cloud = {
  /** 'off' (not configured) | 'offline' (sign-in or load failed) | 'synced' | 'error' (last save failed) */
  status: supabase ? 'offline' : 'off',
  reason: '',

  /** Returns the stored workspace, null when this user has none yet, or throws when unreachable. */
  async load(){
    if (!supabase) return null;
    try {
      await ensureUser();
      const { data, error } = await supabase.from(TABLE).select('data').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      Cloud.status = 'synced';
      return data ? data.data : null;
    } catch (err){
      Cloud.status = 'offline';
      Cloud.reason = err.message || String(err);
      throw err;
    }
  },

  /** Queues a save; overlapping calls collapse so only the newest state is sent. */
  save(obj){
    if (!supabase || !userId) return;
    pending = obj;
    if (!inflight) inflight = flush();
  }
};
