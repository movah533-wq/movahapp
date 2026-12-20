import SocialApp from "@/components/SocialApp";
import SetupNotice from "@/components/SetupNotice";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function HomePage() {
  if (!isSupabaseConfigured) return <SetupNotice />;
  return <SocialApp />;
}
