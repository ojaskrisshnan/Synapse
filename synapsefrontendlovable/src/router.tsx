import { QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import type { ApiError } from "@/api/client";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    queryCache: new QueryCache({
      // Pages show missing data as "none yet", so say so when it is only missing because loading failed.
      // An expired session, a missing item and the classrooms have messages of their own.
      onError: (error, query) => {
        const { status } = error as Partial<ApiError>;
        if (query.state.data !== undefined || query.meta?.["showsOwnError"]) return;
        if (status === 401 || status === 404) return;
        toast.error("Some of this page couldn't be loaded", {
          id: "loading-failed",
          description: error.message,
          action: {
            label: "Try again",
            onClick: () =>
              queryClient.refetchQueries({ predicate: (q) => q.state.status === "error" }),
          },
        });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 0,
        refetchInterval: 60000,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
        retry: (failureCount, error) => {
          if (error && typeof error === "object" && "status" in error) {
            const status = (error as { status?: number }).status;
            if (status && status >= 400 && status < 500) return false;
          }
          return failureCount < 2;
        },
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    notFoundMode: "root", // the 404 page is defined there
    defaultPreloadStaleTime: 0,
  });

  return router;
};
