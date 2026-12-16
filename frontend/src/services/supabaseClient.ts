/// <reference types="vite/client" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL?.trim() || '').replace(
  /\/+$/,
  ''
);
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || '';

export function isSupabaseConfigured(): boolean {
  return Boolean(rawUrl && rawAnonKey);
}

export function getSupabaseUrl(): string {
  return rawUrl;
}

export function getSupabaseAnonKey(): string {
  return rawAnonKey;
}

export function getConfiguredAdminEmails(): string[] {
  const raw = import.meta.env.VITE_ADMIN_EMAIL?.trim() || '';
  if (!raw) return [];
  return raw
    .split(',')
    .map((e: string) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function getConfiguredAdminEmail(): string {
  return getConfiguredAdminEmails().join(', ');
}

export function getGoogleMapsApiKey(): string {
  return import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
}

export function getGoogleWebClientId(): string {
  return import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID?.trim() || '';
}

export function getEnvDiagnostics(): {
  hasSupabaseUrl: boolean;
  hasSupabaseAnonKey: boolean;
  hasAdminEmail: boolean;
  hasGoogleMapsKey: boolean;
  hasGoogleWebClientId: boolean;
} {
  return {
    hasSupabaseUrl: Boolean(rawUrl),
    hasSupabaseAnonKey: Boolean(rawAnonKey),
    hasAdminEmail: getConfiguredAdminEmails().length > 0,
    hasGoogleMapsKey: Boolean(getGoogleMapsApiKey()),
    hasGoogleWebClientId: Boolean(getGoogleWebClientId()),
  };
}

class NoopWebSocket {
  close(): void {}
  send(): void {}
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: !Capacitor.isNativePlatform(),
        flowType: 'pkce',
      },
      ...(typeof globalThis.WebSocket === 'undefined'
        ? { realtime: { transport: NoopWebSocket as unknown as typeof WebSocket } }
        : {}),
    })
  : null;
