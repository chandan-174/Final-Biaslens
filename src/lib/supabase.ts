import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as client } from "@/integrations/supabase/client";

// Keep existing dynamic blog-table consumers on the same auth/session instance.
export const supabase = client as unknown as SupabaseClient;
