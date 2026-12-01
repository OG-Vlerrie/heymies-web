"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BUYER_FINANCE_OPTIONS, financeReadinessScore, isStrongFinanceStatus } from "@/lib/buyer-finance";
import { buyerProfileStrengthLabel } from "@/lib/match-labels";
import { locationLabel, searchSouthAfricanLocations } from "@/lib/south-african-locations";
import {
  clearSignupDraft,
  getSignupDraftSessionId,
  loadSignupDraftFromKeys,
  saveSignupDraft,
} from "@/lib/signup-drafts";
import { supabaseBrowser } from "@/lib/supabase/browser";

type FormState = {
  full_name: string;
  phone: string;

  budget_min: string;
  budget_max: string;
  property_types: string[];
  areas: string[];
  bedrooms_min: string;
  bathrooms_min: string;

  preapproved: string;
  timeline: string;
  selling_property: string;
  popia_consent: boolean;

  email: string;
  password: string;
  confirm: string;
};

const STEPS = ["Details", "Property", "Qualification"] as const;
const DRAFT_KEY = "heymies_signup_draft_buyer";

const PROPERTY_TYPE_OPTIONS = ["House", "Apartment", "Townhouse", "Land"] as const;

const PLUS_OPTIONS = ["", "1+", "2+", "3+", "4+", "5+", "6+"] as const;

const PREAPPROVAL_URL = "https://www.ooba.co.za/home-loans/pre-approval/";

const INITIAL_FORM: FormState = {
  full_name: "",
  phone: "",

  budget_min: "",
  budget_max: "",
  property_types: [],
  areas: [],
  bedrooms_min: "",
  bathrooms_min: "",

  preapproved: "",
  timeline: "",
  selling_property: "",
  popia_consent: false,

  email: "",
  password: "",
  confirm: "",
};

export default function BuyerSignupPage() {
  return (
    <Suspense fallback={<main className="mx-auto max-w-3xl p-6">Loading...</main>}>
      <BuyerSignupClient />
    </Suspense>
  );
}

function BuyerSignupClient() {
  const router = useRouter();
  const search = useSearchParams();
  const nextUrl = search.get("next");
  const supabase = useMemo(() => supabaseBrowser(), []);

  const [draftSessionId] = useState(() => getSignupDraftSessionId("buyer"));
  const [step, setStep] = useState(() => {
    if (typeof window === "undefined") return 0;

    const saved = window.localStorage.getItem(`${DRAFT_KEY}:step:${getSignupDraftSessionId("buyer")}`);
    const parsed = saved ? Number(saved) : 0;
    return Number.isInteger(parsed) ? Math.max(0, Math.min(STEPS.length - 1, parsed)) : 0;
  });
  const [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [areaQuery, setAreaQuery] = useState("");

  const [form, setForm] = useState<FormState>(() =>
    loadSignupDraftFromKeys(
      [DRAFT_KEY, `${DRAFT_KEY}:session:${getSignupDraftSessionId("buyer")}`],
      INITIAL_FORM
    )
  );

  const draftKeys = useMemo(() => {
    const keys = [DRAFT_KEY, `${DRAFT_KEY}:session:${draftSessionId}`];
    const email = form.email.trim().toLowerCase();

    if (email) keys.push(`${DRAFT_KEY}:email:${email}`);
    if (authenticatedUserId) keys.push(`${DRAFT_KEY}:user:${authenticatedUserId}`);

    return keys;
  }, [authenticatedUserId, draftSessionId, form.email]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  useEffect(() => {
    draftKeys.forEach((key) => saveSignupDraft(key, form));
  }, [draftKeys, form]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(`${DRAFT_KEY}:step:${draftSessionId}`, String(step));
  }, [draftSessionId, step]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const { data } = await supabase.auth.getUser();
      const user = data.user;

      if (!user || cancelled) return;

      setAuthenticatedUserId(user.id);

      if (!form.email.trim() && user.email) {
        setField("email", user.email);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Only run this once on mount; form updates are handled by the sync effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const progress = useMemo(() => {
    return Math.round(((step + 1) / STEPS.length) * 100);
  }, [step]);

  function sanitizePhone(value: string) {
    return value.replace(/[^\d+]/g, "");
  }

  function parseOptionalNumber(value: string): number | null {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function parsePlusToNumber(value: string): number | null {
    if (!value) return null;

    const parsed = Number(value.replace("+", ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function buyerPayload() {
    return {
      user_id: authenticatedUserId,
      email: form.email.trim() || null,
      full_name: form.full_name.trim(),
      phone: sanitizePhone(form.phone),
      budget_min: parseOptionalNumber(form.budget_min),
      budget_max: parseOptionalNumber(form.budget_max),
      property_types: form.property_types,
      areas: form.areas,
      areas_multi: form.areas,
      bedrooms_min: parsePlusToNumber(form.bedrooms_min),
      bathrooms_min: parsePlusToNumber(form.bathrooms_min),
      preapproved: form.preapproved || null,
      timeline: form.timeline || null,
      selling_property: form.selling_property || null,
      popia_consent: form.popia_consent,
      lead_score: computeLeadScore(),
    };
  }

  useEffect(() => {
    if (!authenticatedUserId) return;

    const timeout = window.setTimeout(async () => {
      try {
        await supabase
          .from("buyers")
          .upsert(buyerPayload(), {
            onConflict: "user_id",
          })
          .throwOnError();
      } catch {
        // Local draft persistence remains the source of truth if background sync is unavailable.
      }
    }, 800);

    return () => window.clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticatedUserId, form, supabase]);

  function computeLeadScore() {
    let score = 0;

    const min = parseOptionalNumber(form.budget_min);
    const max = parseOptionalNumber(form.budget_max);

    if (min !== null || max !== null) score += 10;

    score += financeReadinessScore(form.preapproved);

    if (form.timeline === "0-3 months") score += 25;
    else if (form.timeline === "3-6 months") score += 15;
    else if (form.timeline === "6-12 months") score += 8;

    if (form.areas.length > 0) score += 10;
    if (form.property_types.length > 0) score += 5;

    if (parsePlusToNumber(form.bedrooms_min) !== null) score += 5;
    if (parsePlusToNumber(form.bathrooms_min) !== null) score += 5;

    if (form.selling_property === "Yes") score -= 5;

    return Math.max(0, Math.min(100, score));
  }

  function validateStep(currentStep: number): string | null {
    if (currentStep === 0) {
      if (form.full_name.trim().length < 2) {
        return "Please enter your full name.";
      }

      const phone = sanitizePhone(form.phone);
      if (phone.length < 9) {
        return "Please enter a valid phone number.";
      }

      if (!form.email.includes("@")) {
        return "Please enter a valid email address.";
      }

      if (form.password.length < 6) {
        return "Password must be at least 6 characters.";
      }

      if (form.password !== form.confirm) {
        return "Passwords do not match.";
      }

      return null;
    }

    if (currentStep === 1) {
      const min = parseOptionalNumber(form.budget_min);
      const max = parseOptionalNumber(form.budget_max);

      if (min !== null && max !== null && min > max) {
        return "Budget Min cannot be higher than Budget Max.";
      }

      if (form.property_types.length === 0) {
        return "Please select at least one property type.";
      }

      return null;
    }

    if (currentStep === 2) {
      if (!form.preapproved) {
        return "Please select your finance status.";
      }

      if (!form.timeline) {
        return "Please select your buying timeline.";
      }

      if (!form.selling_property) {
        return "Please tell us if you need to sell first.";
      }

      if (!form.popia_consent) {
        return "You must accept POPIA consent to continue.";
      }

      return null;
    }

    return null;
  }

  function goNext() {
    setError(null);

    const validationError = validateStep(step);
    if (validationError) {
      setError(validationError);
      return;
    }

    setStep((prev) => Math.min(STEPS.length - 1, prev + 1));
  }

  function goBack() {
    setError(null);
    setStep((prev) => Math.max(0, prev - 1));
  }

  function toggleArrayValue(key: "property_types" | "areas", value: string) {
    setForm((prev) => {
      const values = new Set(prev[key]);

      if (values.has(value)) {
        values.delete(value);
      } else {
        values.add(value);
      }

      return {
        ...prev,
        [key]: Array.from(values),
      };
    });
  }

  function removeChip(key: "property_types" | "areas", value: string) {
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].filter((item) => item !== value),
    }));
  }

  const filteredAreas = useMemo(() => {
    return searchSouthAfricanLocations(areaQuery, 12);
  }, [areaQuery]);

  function confirmationRedirect() {
    const next = nextUrl || "/dashboard/buyer";
    return `${window.location.origin}/login?next=${encodeURIComponent(next)}`;
  }

  function selectedAreaValue(label: string, suburb: string) {
    const normalizedSuburb = suburb.toLowerCase();
    return (
      form.areas.find(
        (area) => area === label || area.trim().toLowerCase() === normalizedSuburb
      ) ?? null
    );
  }

  function toggleArea(label: string, suburb: string) {
    const selected = selectedAreaValue(label, suburb);

    if (selected) {
      removeChip("areas", selected);
      return;
    }

    toggleArrayValue("areas", label);
  }

  async function submit() {
    setError(null);

    for (let s = 0; s < STEPS.length; s++) {
      const validationError = validateStep(s);
      if (validationError) {
        setStep(s);
        setError(validationError);
        return;
      }
    }

    setLoading(true);

    try {
      const payload = {
        role: "buyer",
        full_name: form.full_name.trim(),
        phone: sanitizePhone(form.phone),
        lead_score_estimate: computeLeadScore(),
        property_types: form.property_types,
        areas: form.areas,
        areas_multi: form.areas,
        bedrooms_min: parsePlusToNumber(form.bedrooms_min),
        bathrooms_min: parsePlusToNumber(form.bathrooms_min),
        preapproved: form.preapproved,
        timeline: form.timeline,
        selling_property: form.selling_property,
        popia_consent: form.popia_consent,
        budget_min: parseOptionalNumber(form.budget_min),
        budget_max: parseOptionalNumber(form.budget_max),
      };

      const response = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.email.trim(),
          password: form.password,
          emailRedirectTo: confirmationRedirect(),
          data: payload,
        }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Could not create account.");
      }

      clearSignupDraft([...draftKeys, `${DRAFT_KEY}:step:${draftSessionId}`]);

      router.push(
        `/signup/check-email?role=buyer&email=${encodeURIComponent(
          form.email.trim()
        )}&next=${encodeURIComponent(nextUrl || "/dashboard/buyer")}`
      );
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="tech-page text-slate-900">
      <div className="mx-auto max-w-2xl px-4 py-12">
        <h1 className="text-3xl font-semibold">Buyer Signup</h1>
        <p className="mt-2 text-slate-600">
          Create your profile so HeyMies can qualify and match you faster.
        </p>

        <div className="mt-8">
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>
              Step {step + 1} of {STEPS.length}:{" "}
              <span className="font-medium text-slate-800">{STEPS[step]}</span>
            </span>
            <span>{progress}%</span>
          </div>

          <div className="mt-2 h-2 w-full rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full bg-emerald-600"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        <div className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
          {step === 0 && (
            <div className="space-y-4">
              <h2 className="text-xl font-semibold">Your Details</h2>

              <Field label="Full name">
                <input
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.full_name}
                  onChange={(e) => setField("full_name", e.target.value)}
                  placeholder="e.g. John Smith"
                />
              </Field>

              <Field label="Phone number">
                <input
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.phone}
                  onChange={(e) => setField("phone", e.target.value)}
                  placeholder="e.g. +27..."
                />
              </Field>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Email">
                  <input
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.email}
                    onChange={(e) => setField("email", e.target.value)}
                    placeholder="you@email.com"
                  />
                </Field>

                <Field label="Password">
                  <input
                    type="password"
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.password}
                    onChange={(e) => setField("password", e.target.value)}
                    placeholder="Min 6 characters"
                  />
                </Field>
              </div>

              <Field label="Confirm password">
                <input
                  type="password"
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.confirm}
                  onChange={(e) => setField("confirm", e.target.value)}
                />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-xl font-semibold">What are you looking for?</h2>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Budget min (ZAR)">
                  <input
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.budget_min}
                    onChange={(e) => setField("budget_min", e.target.value)}
                    placeholder="e.g. 1500000"
                    inputMode="numeric"
                  />
                </Field>

                <Field label="Budget max (ZAR)">
                  <input
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.budget_max}
                    onChange={(e) => setField("budget_max", e.target.value)}
                    placeholder="e.g. 2500000"
                    inputMode="numeric"
                  />
                </Field>
              </div>

              <div>
                <div className="mb-2 block text-sm font-medium text-slate-700">
                  Property type (select all that apply)
                </div>

                <div className="flex flex-wrap gap-2">
                  {PROPERTY_TYPE_OPTIONS.map((type) => {
                    const active = form.property_types.includes(type);

                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => toggleArrayValue("property_types", type)}
                        className={[
                          "rounded-full border px-4 py-2 text-sm",
                          active
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                        ].join(" ")}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>

                {form.property_types.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {form.property_types.map((type) => (
                      <Chip
                        key={type}
                        text={type}
                        onRemove={() => removeChip("property_types", type)}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 block text-sm font-medium text-slate-700">
                  Preferred areas (search and add)
                </div>

                <input
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  placeholder="Search areas… e.g. Sandton"
                />

                <div className="mt-2 rounded-2xl border border-slate-200 bg-white p-2">
                  <div className="flex flex-wrap gap-2">
                    {filteredAreas.map((area) => {
                      const label = locationLabel(area);
                      const active = Boolean(selectedAreaValue(label, area.suburb));

                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => toggleArea(label, area.suburb)}
                          className={[
                            "rounded-full border px-3 py-1.5 text-sm",
                            active
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                          ].join(" ")}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <p className="mt-2 text-xs text-slate-500">
                    Tip: start typing to filter, then click to add.
                  </p>
                </div>

                {form.areas.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {form.areas.map((area) => (
                      <Chip
                        key={area}
                        text={area}
                        onRemove={() => removeChip("areas", area)}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Bedrooms (minimum)">
                  <select
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.bedrooms_min}
                    onChange={(e) => setField("bedrooms_min", e.target.value)}
                  >
                    {PLUS_OPTIONS.map((option) => (
                      <option key={option || "none"} value={option}>
                        {option || "Select…"}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Bathrooms (minimum)">
                  <select
                    className="w-full rounded-xl border border-slate-200 px-4 py-3"
                    value={form.bathrooms_min}
                    onChange={(e) => setField("bathrooms_min", e.target.value)}
                  >
                    {PLUS_OPTIONS.map((option) => (
                      <option key={option || "none"} value={option}>
                        {option || "Select…"}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-xl font-semibold">Qualification</h2>

              <Field label="Finance / deposit status">
                <select
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.preapproved}
                  onChange={(e) => setField("preapproved", e.target.value)}
                >
                  <option value="">Select…</option>
                  {BUYER_FINANCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>

                {!isStrongFinanceStatus(form.preapproved) && (
                  <div className="mt-2 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm">
                    <span className="text-slate-700">Need pre-approval?</span>
                    <a
                      href={PREAPPROVAL_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"
                    >
                      Do pre-approval
                    </a>
                  </div>
                )}
              </Field>

              <Field label="Buying timeline">
                <select
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.timeline}
                  onChange={(e) => setField("timeline", e.target.value)}
                >
                  <option value="">Select…</option>
                  <option value="0-3 months">0–3 months</option>
                  <option value="3-6 months">3–6 months</option>
                  <option value="6-12 months">6–12 months</option>
                  <option value="Browsing">Just browsing</option>
                </select>
              </Field>

              <Field label="Do you need to sell a property first?">
                <select
                  className="w-full rounded-xl border border-slate-200 px-4 py-3"
                  value={form.selling_property}
                  onChange={(e) => setField("selling_property", e.target.value)}
                >
                  <option value="">Select…</option>
                  <option value="No">No</option>
                  <option value="Yes">Yes</option>
                </select>
              </Field>

              <label className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={form.popia_consent}
                  onChange={(e) => setField("popia_consent", e.target.checked)}
                />
                <span className="text-sm text-slate-700">
                  I consent to HeyMies processing my information to qualify my
                  request and connect me with real estate professionals, in line
                  with POPIA.
                </span>
              </label>

              <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
                <div className="flex items-center justify-between">
                  <span>Profile strength</span>
                  <span className="font-semibold">{buyerProfileStrengthLabel(computeLeadScore())}</span>
                </div>
                <p className="mt-2 text-slate-600">
                  This helps Mia understand your search without turning your profile into a scorecard.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="mt-8 flex items-center justify-between">
            <button
              type="button"
              onClick={goBack}
              disabled={step === 0 || loading}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm disabled:opacity-50"
            >
              Back
            </button>

            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={goNext}
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={loading}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {loading ? "Creating account..." : "Create account"}
              </button>
            )}
          </div>
        </div>

        <p className="mt-6 text-sm text-slate-600">
          Already have an account?{" "}
          <a className="text-emerald-700 underline" href="/login">
            Log in
          </a>
        </p>
      </div>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-slate-700">
        {label}
      </span>
      {children}
    </label>
  );
}

function Chip({
  text,
  onRemove,
}: {
  text: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700">
      {text}
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs hover:bg-slate-100"
        aria-label={`Remove ${text}`}
      >
        ×
      </button>
    </span>
  );
}
