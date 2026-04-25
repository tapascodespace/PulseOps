"use client";

import { OperationsMap3D } from "@/components/map/OperationsMap3D";

export default function LiveOperationsPage() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 relative">
        <OperationsMap3D />
      </div>
    </div>
  );
}
