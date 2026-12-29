import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { downloadBlobResponse, exportErrorMessage } from "@/lib/download";

/**
 * One download of the minutes, with its progress on screen: the menu that starts it closes at
 * once, so without a message a slow file looks like a click that did nothing.
 */
export const useMinutesDownload = <TVariables>(
  kind: "Word" | "PDF",
  load: (variables: TVariables) => Promise<{ blob: Blob; filename: string }>
) => {
  // One id: each message replaces the one before it, description included.
  const id = `minutes-${kind.toLowerCase()}`;
  return useMutation({
    mutationFn: load,
    onMutate: () => {
      toast.loading(`Preparing the ${kind} file…`, { id, description: undefined });
    },
    onSuccess: ({ blob, filename }) => {
      downloadBlobResponse(blob, filename);
      toast.success(`${kind} file downloaded`, { id, description: undefined });
    },
    onError: (error) =>
      toast.error(`${kind} export failed`, {
        id,
        description: exportErrorMessage(
          error,
          `Could not create the ${kind} file. Please try again.`
        ),
      }),
    meta: { silentError: true },
  });
};
