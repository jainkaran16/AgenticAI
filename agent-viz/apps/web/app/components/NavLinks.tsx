"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Route } from "next";

const LINKS = [
  { href: "/", label: "Runs" },
  { href: "/compare", label: "Compare" },
  { href: "/experiments", label: "Experiments" },
  { href: "/analytics", label: "Analytics" },
  { href: "/case-studies", label: "Case Studies" },
];

export default function NavLinks() {
  const path = usePathname();
  const isV1 = path === "/v1" || path.startsWith("/v1/");
  return <div className="nav-cluster">{LINKS.map(({ href, label }) => {
    const target = isV1 && href === "/experiments"
      ? "/v1/experiments/de_retrieval_sensitivity_conveyor_001"
      : `${isV1 ? "/v1" : ""}${href === "/" && isV1 ? "" : href}`;
    const active = href === "/" ? path === target : path.startsWith(target.split("/").slice(0, isV1 ? 3 : 2).join("/"));
    return <Link key={href} href={target as Route} className={`nav-link${active ? " nav-link-active" : ""}`} aria-current={active ? "page" : undefined}>{label}</Link>;
  })}</div>;
}
