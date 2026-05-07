import { useAuth } from "@/hooks/useAuth";
import { Code2, Upload, History, BarChart3, Users, LogOut, GraduationCap, FolderUp } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";

const studentLinks = [
  { to: "/submit", label: "Submit Code", icon: Upload },
  { to: "/history", label: "My Submissions", icon: History },
];

const facultyLinks = [
  { to: "/bulk-upload", label: "Bulk Upload", icon: FolderUp },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/students", label: "All Submissions", icon: Users },
];

export default function AppSidebar() {
  const { user, role, signOut } = useAuth();
  const location = useLocation();

  const links = role === "faculty" ? [...studentLinks, ...facultyLinks] : studentLinks;

  return (
    <aside className="flex h-screen w-64 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2 px-5 py-5 border-b border-sidebar-border">
        <div className="flex items-center gap-1.5 rounded-lg bg-sidebar-primary/20 p-1.5">
          <Code2 className="h-5 w-5 text-sidebar-primary" />
        </div>
        <div>
          <h2 className="text-sm font-bold text-sidebar-primary-foreground">CodeGrade AI</h2>
          <p className="text-xs text-sidebar-foreground/60 capitalize">{role} Dashboard</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              location.pathname === link.to
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
            )}
          >
            <link.icon className="h-4 w-4" />
            {link.label}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 rounded-lg px-3 py-2 mb-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground text-xs font-bold">
            {user?.email?.[0]?.toUpperCase() ?? "U"}
          </div>
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm font-medium text-sidebar-foreground">{user?.email}</p>
            <p className="text-xs text-sidebar-foreground/60 capitalize flex items-center gap-1">
              <GraduationCap className="h-3 w-3" />
              {role}
            </p>
          </div>
        </div>
        <button
          onClick={signOut}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
