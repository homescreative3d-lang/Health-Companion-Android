import { Moon, Sun, Sunrise, Sunset } from "lucide-react";
import type { DayPart } from "../../lib/dates";

const ICONS = { Morning: Sunrise, Afternoon: Sun, Evening: Sunset, Night: Moon };
export function PartIcon({ part, size = 18 }: { part: DayPart; size?: number }) {
  const Icon = ICONS[part];
  return <Icon size={size} aria-hidden="true" />;
}
