"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function BrandLink() {
  const pathname = usePathname();
  return <Link href={pathname === "/v1" || pathname.startsWith("/v1/") ? "/v1" : "/"} className="brand">Agent Viz</Link>;
}
