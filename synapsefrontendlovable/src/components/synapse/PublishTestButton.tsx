import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getToken } from "@/api/client";
import { updateTestStatus } from "@/api/tests";
import { Button } from "@/components/ui/button";
import type { Test } from "@/demo/data";
import { invalidateQueries } from "@/services/synapse";
import { useDemo } from "@/stores/demo-store";

/** Publishes a draft. Renders nothing for a test that is already published. */
export function PublishTestButton({ test }: { test: Test }) {
  const queryClient = useQueryClient();
  const save = useDemo((s) => s.saveTest);
  const [busy, setBusy] = useState(false);
  if (test.status === "published") return null;

  const publish = async () => {
    setBusy(true);
    try {
      if (getToken()) {
        await updateTestStatus(test.id, "published");
        await invalidateQueries.testCreated(queryClient);
      } else {
        save({ ...test, status: "published" });
      }
      toast.success(`Published “${test.title}”`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to publish test");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy || test.questions.length === 0}
      onClick={publish}
      aria-label={`Publish ${test.title}`}
    >
      Publish
    </Button>
  );
}
