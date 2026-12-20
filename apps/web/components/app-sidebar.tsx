"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ProjectSummary } from "@mini-langfuse/shared/api";
import {
  ChevronsUpDown,
  LayoutDashboard,
  ListTree,
  LogOut,
  MessagesSquare,
  Plus,
  Settings,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { logoutAction } from "@/app/actions";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const nav = [
  { href: "", label: "Overview", Icon: LayoutDashboard, exact: true },
  { href: "/traces", label: "Traces", Icon: ListTree },
  { href: "/sessions", label: "Sessions", Icon: MessagesSquare },
  { href: "/users", label: "Users", Icon: Users },
  { href: "/settings", label: "Settings", Icon: Settings },
];

export function AppSidebar({
  project,
  projects,
}: {
  project: ProjectSummary;
  projects: ProjectSummary[];
}) {
  const pathname = usePathname();
  const base = `/p/${project.id}`;

  // Remember the last project so "/" can return to it.
  useEffect(() => {
    document.cookie = `ml_project=${project.id}; path=/; max-age=31536000; samesite=lax`;
  }, [project.id]);

  return (
    <aside className="flex shrink-0 flex-col gap-4 border-b bg-muted/30 p-3 md:sticky md:top-0 md:h-screen md:w-56 md:border-r md:border-b-0">
      <Link href="/" className="px-2 pt-1">
        <Logo />
      </Link>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="w-full justify-between font-normal">
            <span className="truncate">{project.name}</span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          <DropdownMenuLabel>Projects</DropdownMenuLabel>
          {projects.map((p) => (
            <DropdownMenuItem key={p.id} asChild>
              <Link href={`/p/${p.id}`} className={cn(p.id === project.id && "font-medium")}>
                <span className="truncate">{p.name}</span>
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/projects">
              <Plus /> New project
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav className="flex gap-1 overflow-x-auto md:flex-col">
        {nav.map(({ href, label, Icon, exact }) => {
          const target = `${base}${href}`;
          const active = exact ? pathname === target : pathname.startsWith(target);
          return (
            <Link
              key={label}
              href={target}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                active && "bg-accent font-medium text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="flex items-center justify-between gap-2 md:mt-auto">
        <ThemeToggle />
        <form action={logoutAction}>
          <Button
            type="submit"
            variant="ghost"
            size="icon-sm"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut />
          </Button>
        </form>
      </div>
    </aside>
  );
}
