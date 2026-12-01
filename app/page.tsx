import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { ListingCard, type PublicListing } from "./listings/ListingsClient";
import { TechCard, TechFooter } from "@/components/TechPage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const paths = [
  {
    title: "Buying a home?",
    body: "Save favourites, compare properties, and get guidance based on your search.",
    href: "/for-buyers",
    label: "How HeyMies helps buyers",
  },
  {
    title: "Selling privately?",
    body: "Create your listing and connect with buyers who are ready to take the next step.",
    href: "/for-private-sellers",
    label: "List your property",
  },
  {
    title: "Working in property?",
    body: "Turn property enquiries into better-qualified, better-timed conversations.",
    href: "/for-agents",
    label: "HeyMies for real estate agents",
  },
];

const journey = [
  {
    title: "Mia follows up",
    body: "Mia learns what the buyer needs, what they can spend and when they want to move. If they’re still exploring, she keeps the conversation going.",
  },
  {
    title: "HeyMies qualifies the enquiry",
    body: "HeyMies checks how well the buyer’s needs and budget fit the specific property they enquired about and whether they’re ready for the next step.",
  },
  {
    title: "The real estate agent takes over",
    body: "With the buyer’s agreement, the real estate agent receives the enquiry and the relevant details so they can speak to the buyer, arrange a viewing and take the sale forward.",
  },
];

function supabasePublic() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  return createClient(url, key, { auth: { persistSession: false } });
}

export default async function HomePage() {
  let listings: PublicListing[] = [];

  try {
    const { data, error: loadError } = await supabasePublic()
      .from("listings")
      .select(
        "id, title, suburb, city, price, price_per_month, sale_type, listing_type, bedrooms, bathrooms, parking, cover_image, images, status, created_at"
      )
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(3);

    if (!loadError) listings = (data ?? []) as PublicListing[];
  } catch {
    // The enquiry journey remains available if the listing preview cannot load.
  }

  return (
    <main className="tech-page">
      <section className="tech-hero border-b border-white/10">
        <div className="mx-auto max-w-6xl px-4 py-10 text-center md:py-12">
          <h1 className="mx-auto max-w-3xl text-3xl font-semibold leading-tight text-white sm:text-4xl md:text-5xl">
            From property enquiry to a real estate agent.
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-base leading-7 text-slate-300 md:text-lg">
            Mia follows up with buyers to understand what they’re looking for, their budget and when they want to move. HeyMies uses that information to qualify the enquiry for the property they asked about. When the buyer is ready and agrees to share their details, the real estate agent takes over.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="#enquiry-journey" className="tech-button-primary rounded-xl px-5 py-3 text-sm font-semibold">
              See how it works
            </Link>
            <Link href="/listings" className="rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/15">
              Browse listings
            </Link>
          </div>
        </div>
      </section>

      <section id="enquiry-journey" className="tech-section-alt scroll-mt-24">
        <div className="mx-auto max-w-6xl px-4 py-8 md:py-10">
          <h2 className="text-2xl font-semibold text-slate-950">What happens after you click Enquire?</h2>
          <ol className="mt-5 grid gap-4 md:grid-cols-3">
            {journey.map((step, index) => (
              <li key={step.title}>
                <TechCard>
                  <p className="tech-kicker">Step {index + 1}</p>
                  <h3 className="mt-2 text-lg font-semibold text-slate-950">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{step.body}</p>
                </TechCard>
              </li>
            ))}
          </ol>
          <Link href="/for-agents" className="mt-5 inline-flex text-sm font-semibold text-emerald-700 hover:text-emerald-800">
            See how it works for real estate agents
          </Link>
        </div>
      </section>

      {listings.length > 0 && (
        <section className="tech-section">
          <div className="mx-auto max-w-6xl px-4 py-8 md:py-10">
            <h2 className="text-2xl font-semibold text-slate-950">Available properties on HeyMies</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {listings.map((listing) => <ListingCard key={listing.id} listing={listing} />)}
            </div>
            <Link href="/listings" className="mt-5 inline-flex text-sm font-semibold text-emerald-700 hover:text-emerald-800">
              View all listings
            </Link>
          </div>
        </section>
      )}

      <section className="tech-section">
        <div className="mx-auto max-w-6xl px-4 py-14 md:py-16">
          <div className="max-w-2xl">
            <p className="tech-kicker">More than a property search</p>
            <h2 className="mt-3 text-3xl font-semibold text-slate-950">
              A smoother way from browsing to moving.
            </h2>
            <p className="mt-4 leading-7 text-slate-700">
              HeyMies helps buyers find the right fit, sellers present their homes,
              and real estate agents focus on the conversations that matter.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {paths.map((path) => (
              <TechCard key={path.title}>
                <h3 className="text-xl font-semibold text-slate-950">{path.title}</h3>
                <p className="mt-3 text-sm leading-6 text-slate-700">{path.body}</p>
                <Link href={path.href} className="mt-5 inline-flex text-sm font-semibold text-emerald-700 hover:text-emerald-800">
                  {path.label} <span aria-hidden className="ml-1">→</span>
                </Link>
              </TechCard>
            ))}
          </div>
        </div>
      </section>

      <TechFooter />
    </main>
  );
}
