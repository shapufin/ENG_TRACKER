import { Layers } from "lucide-react";
import { SegmentedSwitch } from "@/components/ui/SegmentedSwitch";

interface TeamGroupControlProps<V extends string> {
  options: { value: V; label: string }[];
  selected: V;
  onChange: (value: V) => void;
}

/** Row grouping of the team table: the shared segmented control with its "Group" caption. */
export function TeamGroupControl<V extends string>({
  options,
  selected,
  onChange,
}: TeamGroupControlProps<V>) {
  return (
    <SegmentedSwitch<V>
      ariaLabel="Row grouping"
      tone="view"
      prefix={
        <>
          <Layers className="h-3 w-3" aria-hidden="true" />
          Group
        </>
      }
      className="max-w-full overflow-x-auto"
      options={options}
      value={selected}
      onChange={onChange}
    />
  );
}
