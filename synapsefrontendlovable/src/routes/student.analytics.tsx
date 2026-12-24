import { createFileRoute, Link } from "@tanstack/react-router";
import { meta } from "@/lib/meta";
import { PageHeader, MasteryBar, Trend, StateBadge } from "@/components/synapse/ui";
import { InkLine, InkRadar } from "@/components/synapse/charts";
import {
  useMastery,
  useOverallMastery,
  useScoreHistory,
  useRecommendations,
} from "@/services/synapse";
import { useDemo } from "@/stores/demo-store";

export const Route = createFileRoute("/student/analytics")({
  head: () =>
    meta("Learning notebook", "Your personal record of mastery, test performance and growth."),
  component: Notebook,
});

function summarize(count: number, strong: { name: string }[], weak: { name: string }[]) {
  const names = (list: { name: string }[]) =>
    list
      .slice(0, 2)
      .map((c) => c.name)
      .join(" and ");
  const lead = `Across ${count} assessed ${count === 1 ? "concept" : "concepts"}, ${names(strong)} ${strong.length > 1 ? "lead" : "leads"} the way`;
  if (weak.length === 0) return `${lead}.`;
  return `${lead}, while ${names(weak)} ${weak.length > 1 ? "are" : "is"} where the next gains will come from.`;
}

function Notebook() {
  const user = useDemo((s) => s.user);
  const studentName = user?.name || "Student";
  const m = useMastery();
  const overall = useOverallMastery();
  const history = useScoreHistory();
  const recs = useRecommendations();
  const assessed = m.filter((c) => c.mastery != null);
  const ranked = [...assessed].sort((a, b) => b.mastery! - a.mastery!);
  // Split in the middle, so that a student with few concepts does not see the same one in both lists
  const middle = Math.ceil(ranked.length / 2);
  const strong = ranked.slice(0, middle).slice(0, 5);
  const weak = ranked.slice(middle).reverse().slice(0, 5);
  const improving = assessed
    .filter((c) => c.trend > 0)
    .sort((a, b) => b.trend - a.trend)
    .slice(0, 4);

  const categories = [...new Set(assessed.map((c) => c.category))].map((name) => {
    const xs = assessed.filter((c) => c.category === name);
    return { name, v: Math.round(xs.reduce((a, c) => a + c.mastery!, 0) / xs.length) };
  });
  // The chart needs three axes or more, and a real class is a single category
  const byCategory = categories.length >= 3;
  const shape = byCategory
    ? categories
    : [...strong, ...weak].map((c) => ({ name: c.name, v: Math.round(c.mastery!) }));

  return (
    <>
      <PageHeader
        eyebrow={`Personal notebook · ${studentName}`}
        title="How your understanding is growing"
      />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-12">
          <section aria-labelledby="entry-1">
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Entry I</p>
            <h2 id="entry-1" className="mt-1 text-3xl">
              {overall == null ? (
                "Nothing assessed yet."
              ) : (
                <>
                  Overall, you are at <em>{overall}%</em>.
                </>
              )}
            </h2>
            <p className="mt-3 max-w-prose text-lg leading-8 text-muted-foreground">
              {assessed.length === 0
                ? "Across your concepts, your foundations will take shape as you complete tests and assignments."
                : summarize(assessed.length, strong, weak)}
            </p>
          </section>

          <section aria-labelledby="entry-2">
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Entry II</p>
            <h2 id="entry-2" className="mt-1 text-3xl">
              Test performance
            </h2>
            {history.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No test scores recorded yet.</p>
            ) : (
              <>
                <div className="mt-4">
                  <InkLine data={history} x="date" y="score" label="Your test scores over time" />
                </div>
                <ul className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                  {history.map((h) => (
                    <li key={h.id}>
                      {h.date} — {h.label}: <span className="text-foreground">{h.score}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="entry-3">
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Entry III</p>
            <h2 id="entry-3" className="mt-1 text-3xl">
              Shape of your knowledge
            </h2>
            {shape.length < 3 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                This takes shape once three concepts have been assessed.
              </p>
            ) : (
              <InkRadar data={shape} label={`Mastery by ${byCategory ? "category" : "concept"}`} />
            )}
          </section>

          <section aria-labelledby="entry-4">
            <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">Entry IV</p>
            <h2 id="entry-4" className="mt-1 text-3xl">
              Every concept
            </h2>
            {assessed.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                No assessed concepts yet. Complete your first test to reveal your concept breakdown.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {assessed.map((c) => (
                  <li
                    key={c.id}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[12rem_1fr_6rem_6rem]"
                  >
                    <Link
                      to="/student/graph"
                      search={{ focus: c.id }}
                      className="font-display text-lg hover:underline"
                    >
                      {c.name}
                    </Link>
                    <div className="col-span-2 sm:col-span-1 sm:order-none">
                      <MasteryBar value={c.mastery} label={c.name} />
                    </div>
                    <StateBadge value={c.mastery} />
                    <Trend value={c.trend} directionOnly={!!user} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-8 xl:sticky xl:top-10 xl:self-start" aria-label="Margin notes">
          <div className="ink-card p-5">
            <h3 className="text-lg">Strongest</h3>
            {strong.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No data yet</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {strong.map((c) => (
                  <li key={c.id} className="flex justify-between">
                    <span>{c.name}</span>
                    <span className="tabular-nums">{c.mastery}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ink-card p-5">
            <h3 className="text-lg">Weakest</h3>
            {weak.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No data yet</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {weak.map((c) => (
                  <li key={c.id} className="flex justify-between">
                    <span>{c.name}</span>
                    <span className="tabular-nums">{c.mastery}%</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ink-card p-5">
            <h3 className="text-lg">Improving fastest</h3>
            {improving.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No data yet</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {improving.map((c) => (
                  <li key={c.id} className="flex justify-between">
                    <span>{c.name}</span>
                    <Trend value={c.trend} directionOnly={!!user} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ink-card p-5">
            <h3 className="text-lg">Recommended next</h3>
            {recs.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No recommendations yet</p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {recs.slice(0, 3).map((r) => (
                  <li key={r.concept.id}>
                    <Link
                      to="/student/brain"
                      search={{ c: r.concept.id }}
                      className="hover:underline"
                    >
                      {r.concept.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}
