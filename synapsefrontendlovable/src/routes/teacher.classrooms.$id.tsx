import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { Copy, Plus, Pencil } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { meta } from "@/lib/meta";
import { plural } from "@/lib/plural";
import { PageHeader, Section, Stat, MasteryBar, Trend, ConceptChip } from "@/components/synapse/ui";
import { NotesManager } from "@/components/synapse/NotesManager";
import { PublishTestButton } from "@/components/synapse/PublishTestButton";
import { InkBars, InkLine } from "@/components/synapse/charts";
import {
  useClassroom,
  useClassroomConcepts,
  useClassroomStudents,
  useTests,
  useSubmissions,
  useNotes,
  classAverageMastery,
  demoConceptMastery,
  studentsIn,
  useTeacherAnalyticsDashboard,
  apiUpdateClassroom,
  invalidateQueries,
} from "@/services/synapse";
import { useDemo } from "@/stores/demo-store";
import { getToken } from "@/api/client";
import { edges } from "@/demo/concepts";
import { conceptLabel } from "@/lib/concept-label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatDeadline, formatTimeAgo } from "@/lib/deadlines";

export const Route = createFileRoute("/teacher/classrooms/$id")({
  head: () => meta("Classroom", "Students, notes, tests and analytics for this classroom."),
  component: ClassroomPage,
});

interface ConceptScore {
  id: string;
  name: string;
  /** 0–100, or null when no student result covers it yet */
  mastery: number | null;
}

interface RosterStudent {
  id: string;
  name: string;
  testsCompleted: number;
  avgScore: number | null;
  mastery: number | null;
  trend: number[];
  concepts: ConceptScore[];
}

const average = (values: number[]) =>
  values.length ? Math.round(values.reduce((a, v) => a + v, 0) / values.length) : null;

const assessed = (list: ConceptScore[]) =>
  list
    .filter((x): x is ConceptScore & { mastery: number } => x.mastery != null)
    .sort((x, y) => x.mastery - y.mastery);

function ClassroomPage() {
  const { id } = Route.useParams();
  const { classroom: c, isLoading } = useClassroom(id);
  const tests = useTests(id);
  const subs = useSubmissions();
  const notes = useNotes(id);
  const { data: serverStudents } = useClassroomStudents(id);
  const { data: dashboard, isLoading: isDashboardLoading } = useTeacherAnalyticsDashboard(id);
  const { data: serverConcepts = [] } = useClassroomConcepts(id);
  const token = getToken();
  const queryClient = useQueryClient();
  const updateStoreName = useDemo((s) => s.updateClassroomName);
  const [sel, setSel] = useState<RosterStudent | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState("");
  const [isSavingName, setIsSavingName] = useState(false);

  const handleOpenEdit = () => {
    if (!c) return;
    setEditNameValue(c.name);
    setIsEditingName(true);
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = editNameValue.trim();
    if (!trimmed) {
      toast.error("Classroom name cannot be empty");
      return;
    }
    setIsSavingName(true);
    try {
      if (token) {
        await apiUpdateClassroom(id, { name: trimmed });
        await invalidateQueries.classroomUpdated(queryClient, id);
      } else {
        updateStoreName(id, trimmed);
      }
      toast.success("Classroom name updated");
      setIsEditingName(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update classroom name";
      toast.error(msg);
    } finally {
      setIsSavingName(false);
    }
  };

  if (isLoading || isDashboardLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-muted-foreground">Loading classroom…</p>
      </div>
    );
  }
  if (!c) throw notFound();

  const classMetric = dashboard?.classrooms.find((cm) => cm.id === id);
  const testIds = new Set(tests.map((t) => t.id));
  const classSubs = subs.filter((s) => testIds.has(s.testId));

  const roster: RosterStudent[] = token
    ? (serverStudents ?? []).map((s) => {
        const own = classSubs.filter((sub) => sub.studentId === s.id);
        const scores = own.map((sub) => sub.score);
        const metric = dashboard?.students?.find((m) => m.id === s.id);
        return {
          id: s.id,
          name: s.name,
          testsCompleted: new Set(own.map((sub) => sub.testId)).size,
          avgScore: average(scores),
          mastery: metric?.avgMastery != null ? Math.round(metric.avgMastery) : null,
          trend: scores,
          concepts: (dashboard?.concepts ?? []).map((con) => {
            const result = con.students?.find((x) => x.id === s.id);
            return {
              id: con.id,
              name: con.name,
              mastery: result ? Math.round(result.mastery) : null,
            };
          }),
        };
      })
    : studentsIn(c.studentIds).map((s) => ({
        ...s,
        concepts: c.conceptIds.map((cid) => ({
          id: cid,
          name: conceptLabel(cid),
          mastery: demoConceptMastery(s, cid),
        })),
      }));

  const conceptStats: ConceptScore[] = token
    ? (dashboard?.concepts ?? []).map((con) => ({
        id: con.id,
        name: con.name,
        mastery: con.avgMastery != null ? Math.round(con.avgMastery) : null,
      }))
    : c.conceptIds.map((cid) => ({
        id: cid,
        name: conceptLabel(cid),
        mastery: average(
          roster.flatMap((s) => s.concepts.find((x) => x.id === cid)?.mastery ?? []),
        ),
      }));
  const assessedConcepts = assessed(conceptStats);
  const weakest = assessedConcepts.slice(0, 4);

  const masteries = roster.flatMap((s) => s.mastery ?? []);
  const bands: [string, number, number][] = [
    ["<40", 0, 40],
    ["40–55", 40, 55],
    ["55–70", 55, 70],
    ["70–85", 70, 85],
    ["85+", 85, 101],
  ];
  const dist = bands.map(([band, lo, hi]) => ({
    band,
    share: masteries.length
      ? Math.round((masteries.filter((m) => m >= lo && m < hi).length / masteries.length) * 100)
      : 0,
  }));

  const testPerf = tests.flatMap((t) => {
    const avg = average(classSubs.filter((s) => s.testId === t.id).map((s) => s.score));
    return avg == null ? [] : [{ name: t.title.split(" ").slice(0, 2).join(" "), avg }];
  });

  const conceptNames = new Map(serverConcepts.map((x) => [x.id, x.name]));
  const rel: [string, string][] = token
    ? serverConcepts.flatMap((x) =>
        x.relatedConceptIds
          // Links are often stored in both directions; list each pair once.
          .filter(
            (r) =>
              conceptNames.has(r) &&
              (x.id < r ||
                !serverConcepts.find((y) => y.id === r)?.relatedConceptIds.includes(x.id)),
          )
          .map((r): [string, string] => [x.id, r]),
      )
    : edges.filter(([a, b]) => c.conceptIds.includes(a) && c.conceptIds.includes(b));
  const relName = (cid: string) => conceptNames.get(cid) ?? conceptLabel(cid);

  const classActivity = token
    ? (dashboard?.recentActivity ?? []).map((a) => ({
        ...a,
        when: a.timestamp ? formatTimeAgo(a.timestamp) : "Recently",
      }))
    : c.activity;

  const selWeakest = sel ? assessed(sel.concepts)[0] : undefined;

  return (
    <>
      <p className="mb-4 text-sm">
        <Link to="/teacher/classrooms" className="text-muted-foreground hover:text-foreground">
          ← Classrooms
        </Link>
      </p>
      <PageHeader
        eyebrow={c.subject}
        title={c.name}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleOpenEdit}
              className="gap-1.5 text-xs"
            >
              <Pencil className="size-3.5" aria-hidden="true" /> Edit Name
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                navigator.clipboard?.writeText(c.joinCode);
                toast("Join code copied", { description: c.joinCode });
              }}
            >
              <Copy className="size-3.5" aria-hidden="true" />{" "}
              <span className="font-mono tracking-widest">{c.joinCode}</span>
            </Button>
          </div>
        }
      >
        {c.description}
      </PageHeader>

      <Tabs defaultValue="overview">
        <TabsList className="mb-6 flex-wrap h-auto">
          {["overview", "students", "notes", "tests", "analytics"].map((t) => (
            <TabsTrigger key={t} value={t} className="capitalize">
              {t}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Students" value={roster.length} />
            <Stat
              label="Avg. mastery"
              value={
                token
                  ? classMetric?.averageMastery != null
                    ? `${Math.round(classMetric.averageMastery)}%`
                    : "—"
                  : roster.length
                    ? `${classAverageMastery(c.studentIds)}%`
                    : "—"
              }
            />
            <Stat label="Published notes" value={notes.filter((n) => n.published).length} />
            <Stat
              label="Upcoming tests"
              value={tests.filter((t) => t.status === "published").length}
            />
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <Section title="Recent activity" className="lg:col-span-2">
              {classActivity.length > 0 ? (
                <ul className="space-y-3">
                  {classActivity.map((a) => (
                    <li key={a.id} className="flex justify-between gap-4 text-sm">
                      <span>
                        <span className="font-medium text-foreground">{a.who}</span>{" "}
                        <span className="text-muted-foreground">{a.what}</span>
                      </span>
                      <span className="shrink-0 text-muted-foreground">{a.when}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No recent activity recorded.</p>
              )}
            </Section>
            <Section title="Weakest concepts">
              {weakest.length > 0 ? (
                <ul className="space-y-3">
                  {weakest.map((w) => (
                    <li key={w.id}>
                      <p className="mb-1 text-sm">{w.name}</p>
                      <MasteryBar value={w.mastery} label={w.name} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No concept data available yet.</p>
              )}
            </Section>
          </div>
          <Section title="Recent submissions">
            {classSubs.length > 0 ? (
              <ul className="divide-y divide-border text-sm">
                {classSubs
                  .slice(-6)
                  .reverse()
                  .map((s, i) => (
                    <li key={i} className="flex justify-between py-2">
                      <span>
                        {roster.find((r) => r.id === s.studentId)?.name ?? "Student"} ·{" "}
                        <span className="text-muted-foreground">
                          {tests.find((t) => t.id === s.testId)?.title}
                        </span>
                      </span>
                      <span className="tabular-nums">{s.score}%</span>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No student submissions yet.</p>
            )}
          </Section>
        </TabsContent>

        <TabsContent value="students">
          {roster.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-12 text-center">
              <h3 className="font-display text-lg">No students enrolled yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Invite students to join using code{" "}
                <span className="font-mono font-medium text-foreground">{c.joinCode}</span>.
              </p>
            </div>
          ) : (
            <div className="ink-card overflow-x-auto">
              <Table>
                <caption className="sr-only">Students in {c.name}</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Tests</TableHead>
                    <TableHead>Avg. score</TableHead>
                    <TableHead className="w-40">Mastery</TableHead>
                    <TableHead>Strongest</TableHead>
                    <TableHead>Weakest</TableHead>
                    <TableHead>Trend</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roster.map((s) => (
                    <TableRow key={s.id} className="cursor-pointer" onClick={() => setSel(s)}>
                      <TableCell>
                        <button
                          type="button"
                          className="text-left underline-offset-4 hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSel(s);
                          }}
                        >
                          {s.name}
                        </button>
                      </TableCell>
                      <TableCell>{s.testsCompleted}</TableCell>
                      <TableCell className="tabular-nums">
                        {s.avgScore == null ? "—" : `${s.avgScore}%`}
                      </TableCell>
                      <TableCell>
                        <MasteryBar value={s.mastery} label={s.name} />
                      </TableCell>
                      <TableCell>{assessed(s.concepts).at(-1)?.name ?? "—"}</TableCell>
                      <TableCell>{assessed(s.concepts)[0]?.name ?? "—"}</TableCell>
                      <TableCell>
                        <Trend
                          value={
                            s.trend.length > 1 ? Math.round(s.trend.at(-1)! - s.trend.at(-2)!) : 0
                          }
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="notes">
          <NotesManager classroomId={c.id} />
        </TabsContent>

        <TabsContent value="tests">
          <div className="mb-4">
            <Button asChild>
              <Link to="/teacher/tests/new" search={{ classroom: c.id }}>
                <Plus className="size-4" aria-hidden="true" /> New test
              </Link>
            </Button>
          </div>
          {tests.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center">
              <p className="text-sm text-muted-foreground">
                No tests created yet for this classroom.
              </p>
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {tests.map((t) => {
                const ss = subs.filter((s) => s.testId === t.id);
                return (
                  <li key={t.id} className="ink-card p-4">
                    <div className="flex justify-between gap-2">
                      <h3 className="text-lg">{t.title}</h3>
                      <span className="text-xs uppercase tracking-wider text-muted-foreground">
                        {t.status}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {plural(t.questions.length, "question")} · {t.durationMin} min ·{" "}
                      {formatDeadline(t.due, t.dueAt).formatted}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {t.conceptIds.map((id) => (
                        <ConceptChip key={id} id={id} to="none" />
                      ))}
                    </div>
                    <p className="mt-3 text-sm">
                      {plural(ss.length, "submission")}
                      {ss.length > 0 &&
                        ` · avg ${Math.round(ss.reduce((a, s) => a + s.score, 0) / ss.length)}%`}
                    </p>
                    <div className="mt-3 empty:hidden">
                      <PublishTestButton test={t} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="analytics" className="grid gap-6 lg:grid-cols-2">
          {roster.length === 0 ? (
            <div className="col-span-2 rounded-lg border border-dashed border-border p-12 text-center">
              <h3 className="font-display text-lg">No analytics data yet</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Analytics will appear as students join and take tests.
              </p>
            </div>
          ) : (
            <>
              <Section title="Concept mastery">
                <InkBars
                  data={assessedConcepts.map(({ name, mastery }) => ({ name, mastery }))}
                  x="name"
                  y="mastery"
                  label="Class concept mastery"
                />
              </Section>
              <Section title="Mastery distribution">
                <InkBars
                  data={dist}
                  x="band"
                  y="share"
                  label="Percentage of assessed students per mastery band"
                />
              </Section>
              <Section title="Test performance">
                <InkLine data={testPerf} x="name" y="avg" label="Average score per test" />
              </Section>
              <Section title="Student performance">
                <ul className="space-y-2">
                  {[...roster]
                    .sort((a, b) => (b.avgScore ?? -1) - (a.avgScore ?? -1))
                    .map((s) => (
                      <li key={s.id}>
                        <p className="text-sm">{s.name}</p>
                        <MasteryBar value={s.avgScore} label={s.name} />
                      </li>
                    ))}
                </ul>
              </Section>
              <Section title="Concept relationships" className="lg:col-span-2">
                <ul className="flex flex-wrap gap-2 text-sm">
                  {rel.map(([a, b]) => (
                    <li key={a + b} className="rounded-full border border-border px-3 py-1">
                      {relName(a)}{" "}
                      <span aria-label="leads to" className="text-muted-foreground">
                        →
                      </span>{" "}
                      {relName(b)}
                    </li>
                  ))}
                </ul>
              </Section>
            </>
          )}
        </TabsContent>
      </Tabs>

      <Sheet open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {sel && (
            <>
              <SheetHeader>
                <SheetTitle className="font-display text-3xl font-normal">{sel.name}</SheetTitle>
                <SheetDescription>
                  {plural(sel.testsCompleted, "test")} · average{" "}
                  {sel.avgScore == null ? "—" : `${sel.avgScore}%`} · mastery{" "}
                  {sel.mastery == null ? "—" : `${sel.mastery}%`}
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-6 px-4 pb-6">
                <div>
                  <h3 className="mb-2 text-lg">Score trend</h3>
                  <InkLine
                    data={sel.trend.map((v, i) => ({ w: `#${i + 1}`, v }))}
                    x="w"
                    y="v"
                    label={`${sel.name} score trend`}
                  />
                </div>
                <div>
                  <h3 className="mb-2 text-lg">Concept breakdown</h3>
                  <ul className="space-y-2">
                    {sel.concepts.map((x) => (
                      <li key={x.id}>
                        <p className="text-sm">{x.name}</p>
                        <MasteryBar value={x.mastery} label={x.name} />
                      </li>
                    ))}
                  </ul>
                </div>
                {selWeakest && (
                  <p className="text-sm text-muted-foreground">
                    Suggested intervention: pair {sel.name.split(" ")[0]} with a short revision set
                    on {selWeakest.name} before the next checkpoint.
                  </p>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={isEditingName} onOpenChange={setIsEditingName}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSaveName}>
            <DialogHeader>
              <DialogTitle className="font-display">Edit classroom name</DialogTitle>
              <DialogDescription>
                Change the name of this classroom. The join code will remain unchanged.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-2">
              <Label htmlFor="edit-classroom-name">Classroom Name</Label>
              <Input
                id="edit-classroom-name"
                value={editNameValue}
                onChange={(e) => setEditNameValue(e.target.value)}
                placeholder="e.g. Data Structures & Algorithms"
                autoFocus
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setIsEditingName(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingName || !editNameValue.trim()}>
                {isSavingName ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
