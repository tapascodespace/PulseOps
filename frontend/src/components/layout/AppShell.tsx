"use client";

import type { ReactNode } from "react";
import { TopBar } from "./TopBar";
import { CopilotPanel } from "./CopilotPanel";
import { AmbientParticles } from "@/components/shared/AmbientParticles";
import { useDecision } from "@/hooks/useDecision";

type AppShellProps = {
  children: ReactNode;
};

export function AppShell({ children }: AppShellProps) {
  useDecision();

  return (
    <div className="flex flex-col h-[calc(100vh-1rem)] overflow-hidden relative shell-glow rounded-[20px] m-2">
      <AmbientParticles />
      <TopBar />
      <div className="flex flex-1 overflow-hidden relative z-10">
        <main className="flex-1 overflow-y-auto">{children}</main>
        <CopilotPanel />
      </div>
    </div>
  );
}
