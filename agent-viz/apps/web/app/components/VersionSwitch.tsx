"use client";

import { usePathname } from "next/navigation";

export default function VersionSwitch() {
  const pathname = usePathname();
  const isV1 = pathname === "/v1" || pathname.startsWith("/v1/");
  const switchTo = (version: 1 | 2) => {
    if ((version === 1) === isV1) return;
    const base = isV1 ? pathname.slice(3) || "/" : pathname;
    const target = version === 1 ? `/v1${base === "/" ? "" : base}` : base;
    window.location.assign(`${target}${window.location.search}`);
  };
  return <div className="version-switch" role="group" aria-label="Interface version">
    <button type="button" aria-pressed={isV1} onClick={() => switchTo(1)}>Version 1</button>
    <button type="button" aria-pressed={!isV1} onClick={() => switchTo(2)}>Version 2</button>
  </div>;
}
