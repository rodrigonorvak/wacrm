"use client";

import * as React from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";

import { cn } from "@/lib/utils";
import { SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from "@/components/ui/select";

/**
 * Drop-in replacement for a native <select>: takes the same <option> and
 * <optgroup> children, but opens the CRM's own styled menu instead of the
 * browser's list. onChange receives the value directly.
 */
type Option = { value: string; label: React.ReactNode; text: string; disabled: boolean };
type Group = { label: string | null; options: Option[] };

const EMPTY = "__app_select_empty__";

function nodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

function collect(children: React.ReactNode, groups: Group[], current: Group) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      collect((child.props as { children?: React.ReactNode }).children, groups, current);
      return;
    }
    if (child.type === "optgroup") {
      const props = child.props as { label?: string; children?: React.ReactNode };
      const group: Group = { label: props.label ?? null, options: [] };
      groups.push(group);
      collect(props.children, groups, group);
      return;
    }
    if (child.type === "option") {
      const props = child.props as { value?: string | number; children?: React.ReactNode; disabled?: boolean };
      const text = nodeText(props.children);
      current.options.push({
        value: props.value === undefined ? text : String(props.value),
        label: props.children,
        text,
        disabled: Boolean(props.disabled),
      });
    }
  });
}

export type AppSelectProps = {
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  children: React.ReactNode;
  id?: string;
  className?: string;
  contentClassName?: string;
  disabled?: boolean;
  placeholder?: string;
  size?: "sm" | "default";
  "aria-label"?: string;
  title?: string;
};

export function AppSelect({
  value,
  onChange,
  children,
  id,
  className,
  contentClassName,
  disabled,
  placeholder = "Selecione",
  size = "default",
  "aria-label": ariaLabel,
  title,
}: AppSelectProps) {
  const groups = React.useMemo(() => {
    const root: Group = { label: null, options: [] };
    const list: Group[] = [root];
    collect(children, list, root);
    return list.filter((group) => group.options.length > 0);
  }, [children]);

  const all = groups.flatMap((group) => group.options);
  const current = value === null || value === undefined ? "" : String(value);
  const selected = all.find((option) => option.value === current);
  const toInternal = (v: string) => (v === "" ? EMPTY : v);

  return (
    <SelectPrimitive.Root
      value={toInternal(current)}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next !== "string") return;
        onChange(next === EMPTY ? "" : next);
      }}
    >
      <SelectTrigger
        id={id}
        size={size}
        aria-label={ariaLabel}
        title={title}
        className={cn(
          "h-9 w-full min-w-0 bg-background hover:bg-muted/60 data-[popup-open]:border-ring data-[size=sm]:h-8",
          className,
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate text-left", !selected && "text-muted-foreground")}>
          {selected ? selected.label : placeholder}
        </span>
      </SelectTrigger>
      <SelectContent className={cn("max-h-72 p-1", contentClassName)}>
        {groups.map((group, index) => (
          <SelectGroup key={`${group.label ?? "root"}-${index}`} className="p-0">
            {group.label && <SelectLabel className="px-2 pt-2">{group.label}</SelectLabel>}
            {group.options.map((option) => (
              <SelectItem
                key={option.value}
                value={toInternal(option.value)}
                disabled={option.disabled}
                className="rounded-md py-1.5 pl-2"
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </SelectPrimitive.Root>
  );
}
