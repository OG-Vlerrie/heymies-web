import { NextRequest } from "next/server";
import { handleSignup } from "@/lib/supabase/handle-signup";

export async function POST(req: NextRequest) {
  return handleSignup(req, "agent");
}
