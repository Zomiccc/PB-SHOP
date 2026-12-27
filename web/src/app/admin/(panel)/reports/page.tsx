import { redirect } from "next/navigation";

/** Reports is now the Back Office (27 Dec 2026); old links and bookmarks still work. */
export default function ReportsPage() {
  redirect("/admin/back-office");
}
