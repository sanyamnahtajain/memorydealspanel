import { AdminShell } from "@/components/shell/AdminShell";
import { Shimmer } from "@/components/common";
import { LoadingWatchdog } from "@/components/common/LoadingWatchdog";

/** Same shape as the Feedback page (header, two tabs, shop rows). */
export default function AdminFeedbackLoading() {
  return (
    <AdminShell title="Feedback">
      <div className="space-y-6" aria-busy>
        <LoadingWatchdog label="Loading feedback…" />
        <div className="space-y-2">
          <Shimmer className="h-7 w-32" />
          <Shimmer className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Shimmer className="h-10 w-24 rounded-full" />
          <Shimmer className="h-10 w-24 rounded-full" />
        </div>
        <div className="space-y-px overflow-hidden rounded-xl border">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex gap-3 p-4">
              <div className="flex-1 space-y-2">
                <Shimmer className="h-4 w-48" />
                <Shimmer className="h-3 w-64 max-w-full" />
              </div>
              <Shimmer className="h-10 w-28 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </AdminShell>
  );
}
