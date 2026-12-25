import { Link } from "@tanstack/react-router";
import { useStudentTests } from "@/services/synapse";
import { Button } from "@/components/ui/button";

export function PracticeButton({ conceptId }: { conceptId: string }) {
  const { upcoming, completed } = useStudentTests();
  const next = upcoming.find((t) => t.conceptIds.includes(conceptId));
  // Each test can be taken once; after that its answers can still be reviewed
  const test = next ?? completed.filter((c) => c.test.conceptIds.includes(conceptId)).at(-1)?.test;
  if (!test) return <Button disabled>No practice set yet</Button>;
  return (
    <Button asChild>
      <Link to="/student/tests/$id" params={{ id: test.id }}>
        {next ? "Practice concept" : "Review test"}
      </Link>
    </Button>
  );
}
