import { AdminShell } from "@/components/shell/AdminShell";
import { Shimmer } from "@/components/common";
import { LoadingWatchdog } from "@/components/common/LoadingWatchdog";

/**
 * Fallback for Shop access: the same shape as the page (header, four counts,
 * list tabs, search, shop rows with two buttons), so nothing jumps when the
 * lists arrive on a slow phone connection.
 */
export default function AdminAccessLoading() {
  return (
    <AdminShell title="Shop access">
      <div className="space-y-6" aria-busy>
        <LoadingWatchdog label="Loading shop access…" />

        <div className="space-y-2">
          <Shimmer className="h-7 w-40" />
          <Shimmer className="h-4 w-72 max-w-full" />
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Shimmer key={i} className="h-20 rounded-xl" />
          ))}
        </div>

        <div className="space-y-4">
          <div className="-mx-4 flex gap-2 overflow-hidden px-4 md:mx-0 md:px-0">
            {Array.from({ length: 5 }, (_, i) => (
              <Shimmer key={i} className="h-10 w-28 shrink-0 rounded-full" />
            ))}
          </div>
          <div className="flex gap-2">
            <Shimmer className="h-10 flex-1 rounded-lg" />
            <Shimmer className="h-10 w-40 rounded-lg" />
          </div>
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
                <div className="flex-1 space-y-2">
                  <Shimmer className="h-4 w-48 max-w-full" />
                  <Shimmer className="h-3 w-64 max-w-full" />
                  <Shimmer className="h-3 w-40" />
                </div>
                <div className="flex gap-2">
                  <Shimmer className="h-10 flex-1 rounded-lg sm:w-28 sm:flex-none" />
                  <Shimmer className="h-10 flex-1 rounded-lg sm:w-28 sm:flex-none" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
