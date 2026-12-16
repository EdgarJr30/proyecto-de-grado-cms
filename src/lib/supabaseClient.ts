import { createClient } from '@supabase/supabase-js';

// 'mismo-origen': el servidor propio (deploy/) atiende la app y los datos en el mismo dominio.
const configuredUrl = import.meta.env.VITE_SUPABASE_URL;
export const supabaseUrl =
  configuredUrl === 'mismo-origen' ? window.location.origin : configuredUrl;
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase URL or anon key');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
