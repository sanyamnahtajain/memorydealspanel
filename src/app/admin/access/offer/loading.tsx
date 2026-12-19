import { AdminShell } from "@/components/shell/AdminShell";
import { Shimmer } from "@/components/common";
import { LoadingWatchdog } from "@/components/common/LoadingWatchdog";

export default function AdminOfferLoading() {
  return (
    <AdminShell title="Price offer">
      <div className="space-y-6" aria-busy>
        <LoadingWatchdog label="Loading the offer…" />
        <div className="space-y-2">
          <Shimmer className="h-7 w-48" />
          <Shimmer className="h-4 w-80 max-w-full" />
        </div>
        <Shimmer className="h-32 rounded-xl" />
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Shimmer key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </div>
    </AdminShell>
  );
}
