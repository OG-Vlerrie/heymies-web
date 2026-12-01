import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";

const roleLabels = {
  agent: "agent",
  buyer: "buyer",
  seller: "private seller",
} as const;

type SignupRole = keyof typeof roleLabels;

function isSignupRole(value: unknown): value is SignupRole {
  return typeof value === "string" && Object.hasOwn(roleLabels, value);
}

async function sendSignupAlert(
  userId: string,
  email: string,
  role: SignupRole,
  metadata: Record<string, unknown>
) {
  // Reuse the configured production inbox for all signup alerts.
  const to = process.env.AGENT_SIGNUP_NOTIFY_TO?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  const key = process.env.RESEND_API_KEY?.trim();
  const roleLabel = roleLabels[role];

  if (!to || !from || !key) {
    console.warn("Signup notification is not configured.", { role });
    return;
  }

  const details = [`Name: ${String(metadata.full_name ?? "").slice(0, 200)}`];
  if (role === "agent") {
    details.push(`Agency: ${String(metadata.agency_name ?? "").slice(0, 200)}`);
  }
  details.push(`Email: ${email}`, `The ${roleLabel} may still need to confirm their email address.`);

  try {
    const result = await new Resend(key).emails.send(
      {
        from,
        to: [to],
        subject: `New HeyMies ${roleLabel} signup`,
        text: details.join("\n"),
      },
      { idempotencyKey: `signup-alert/${userId}` }
    );
    if (result.error) {
      console.error("Signup notification failed.", { role, error: result.error.name });
    }
  } catch (error) {
    // Notification failures must not change the result of a successful signup.
    console.error("Signup notification failed.", {
      role,
      error: error instanceof Error ? error.name : "Unknown error",
    });
  }
}

export async function handleSignup(req: NextRequest, requiredRole?: SignupRole) {
  try {
    const body = await req.json();
    const email = String(body?.email ?? "").trim().toLowerCase();
    const password = String(body?.password ?? "");
    const metadata = body?.data;
    const role = metadata?.role;

    if (!email.includes("@") || password.length < 6 || !isSignupRole(role) ||
        (requiredRole && role !== requiredRole)) {
      const error = requiredRole
        ? `Invalid ${roleLabels[requiredRole]} signup details.`
        : "Invalid signup details.";
      return NextResponse.json({ error }, { status: 400 });
    }

    const redirect = new URL(String(body?.emailRedirectTo ?? ""));
    if (redirect.origin !== req.nextUrl.origin || redirect.pathname !== "/login") {
      return NextResponse.json({ error: "Invalid confirmation redirect." }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) {
      return NextResponse.json({ error: "Signup is temporarily unavailable." }, { status: 503 });
    }

    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirect.toString(), data: metadata },
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    // Supabase returns no identities for existing accounts in obfuscated signup responses.
    if (data.user?.identities?.length) {
      await sendSignupAlert(data.user.id, email, role, metadata);
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not create account. Please try again." }, { status: 400 });
  }
}
