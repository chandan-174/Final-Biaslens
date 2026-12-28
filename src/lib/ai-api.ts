import { supabase } from "@/integrations/supabase/client";

const baseUrl = (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
  (import.meta.env.PROD ? "" : "http://localhost:5000");

export async function aiRequest(endpoint: "chat" | "scan-document", body: unknown, expectedUserId: string): Promise<Response> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token || data.session?.user.id !== expectedUserId) throw new Error("Please sign in again to use AI.");
  return fetch(`${baseUrl}/api/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(65000),
  });
}
