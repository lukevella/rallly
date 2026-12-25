import { toast } from "@rallly/ui/sonner";

// `toast.promise` can't tell a refused write, which resolves with
// `success: false`, from a server error that useSafeAction already reported.
export async function toastCalendarAction(
  action: Promise<{ success: boolean }>,
  messages: { loading: string; success: string; error: string },
) {
  const id = toast.loading(messages.loading);
  try {
    const result = await action;
    if (result.success) {
      toast.success(messages.success, { id });
    } else {
      toast.error(messages.error, { id });
    }
  } catch {
    toast.dismiss(id);
  }
}
