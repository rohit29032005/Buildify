"use client";

import { useEffect, useState } from "react";

const dateOptions = { month: "short", day: "2-digit", year: "numeric" } as const;
const serverFormatter = new Intl.DateTimeFormat("en-US", { ...dateOptions, timeZone: "UTC" });

export default function ProjectCreatedDate({ value }: { value: Date | string }) {
  const [localFormatter, setLocalFormatter] = useState<Intl.DateTimeFormat | null>(null);

  useEffect(() => {
    setLocalFormatter(new Intl.DateTimeFormat("en-US", dateOptions));
  }, []);

  const date = new Date(value);
  // The server and first client render agree. After hydration, retain the
  // dashboard's existing behavior of displaying the browser's local date.
  return <time dateTime={date.toISOString()}>{(localFormatter ?? serverFormatter).format(date)}</time>;
}
