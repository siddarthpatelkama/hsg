/// <reference types="vite/client" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL?.trim() || '').replace(
  /\/+$/,
  ''
);
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

export function isSupabaseConfigured(): boolean {
  return Boolean(rawUrl && rawAnonKey);
}

export function getConfiguredAdminEmail(): string {
  return import.meta.env.VITE_ADMIN_EMAIL?.trim().toLowerCase() || '';
}

export function getGoogleMapsApiKey(): string {
  return import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
}

export function getEnvDiagnostics(): {
  hasSupabaseUrl: boolean;
  hasSupabaseAnonKey: boolean;
  hasAdminEmail: boolean;
  hasGoogleMapsKey: boolean;
} {
  return {
    hasSupabaseUrl: Boolean(rawUrl),
    hasSupabaseAnonKey: Boolean(rawAnonKey),
    hasAdminEmail: Boolean(getConfiguredAdminEmail()),
    hasGoogleMapsKey: Boolean(getGoogleMapsApiKey()),
  };
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
